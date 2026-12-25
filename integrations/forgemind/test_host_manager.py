import json
from contextlib import nullcontext
from pathlib import Path
import sqlite3
import subprocess
import time
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
from uuid import uuid4
from xml.etree import ElementTree as ET

from host_manager import Manager, Problem


class HostManagerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.name = "build-a"
        self.uid = str(uuid4())
        self.db = self.base / "hub.db"
        with sqlite3.connect(self.db) as db:
            db.executescript("""
                CREATE TABLE keys(kind,name,created_at);
                CREATE TABLE seen(kind,name,seen_at);
                INSERT INTO keys VALUES ('worker','build-a','then'),('worker','external','then'),('source','other','then');
                INSERT INTO seen VALUES ('worker','build-a','now'),('source','external','wrong');
            """)
        self.m = Manager(dict(state=str(self.base), hub_db=str(self.db), status_cli=["autoloop"],
                              bindings={self.name: {"uuid": self.uid, "ssh_config": "profile"}}))
        self.xml = f"""<domain><name>{self.name}</name><uuid>{self.uid}</uuid><vcpu>4</vcpu>
            <memory unit="KiB">8388608</memory><devices><disk device="disk"><target dev="vda"/></disk>
            <interface><mac address="00:11:22:33:44:55"/><source network="default"/></interface></devices></domain>"""

    def virsh(self, command, *args, **kwargs):
        return {"list": self.uid if "--uuid" in args else self.name, "dumpxml": self.xml,
                "domstate": "running", "domblkinfo": "Capacity: 51539607552",
                "net-dhcp-leases": "lease mac ipv4 192.0.2.78/24", "desc": ""}[command]

    def test_inventory_verifies_identity_and_separates_capacity_from_allocation(self):
        xml = self.xml.replace("<domain>", "<domain><name>guest</name>")
        def read(command, *args, timeout):
            self.assertLessEqual(timeout, 8)
            if command == "domblkinfo":
                return "Capacity: 51539607552\nAllocation: 1073741824"
            return xml if command == "dumpxml" else self.virsh(command, *args)
        with patch.object(self.m, "virsh", side_effect=read):
            self.assertIsNone(self.m.inventory_guest(str(uuid4()), time.monotonic() + 20))
            result = self.m.inventory_guest(self.uid, time.monotonic() + 20)
            self.assertEqual((result["name"], result["disk"], result["allocated"]), ("guest", 48, 1))
            self.assertEqual((result["power"], result["memory"]), ("running", 8))
            self.assertNotIn("ssh_config", result)

    def test_expired_inventory_budget_never_starts_ssh(self):
        with patch.object(self.m, "remote") as remote, self.assertRaises(TimeoutError):
            self.m.inventory_guest(self.uid, 0)
        remote.assert_not_called()
        with patch.object(self.m, "binding", side_effect=Problem("identity_changed")), self.assertRaises(ValueError):
            self.m.inventory_binding(self.name)

    def test_enroll_uses_the_site_node_in_a_noninteractive_session(self):
        self.m.cfg.update(connect_script="connect.py", hub_address="hub.example", enroll_cli="/site/bin/cli.ts",
                          status_cli=["/runtime/bin/node", "/site/bin/cli.ts"])
        with patch.dict("os.environ", {"PATH": "/usr/bin"}), patch("host_manager.run") as execute:
            self.m.enroll("qa", "/project/ssh_config")
        self.assertEqual(execute.call_args.kwargs["env"]["PATH"], "/runtime/bin:/usr/bin")
        self.assertEqual(execute.call_args.args[0][-2:], ["--cli", "/site/bin/cli.ts"])

    def test_source_filter_left_join_and_native_status(self):
        with patch("host_manager.run", return_value='{"agents":[{"worker":"build-a","online":true}]}'):
            a, b = self.m.dispatch({"action":"list"})
        self.assertEqual((a["name"], a["online"]), (self.name, True))
        self.assertEqual((b["name"], b["seen"], b["online"]), ("external", None, None))
        with patch("host_manager.run", side_effect=OSError):
            self.assertEqual(len(self.m.listing()), 2)

    def test_ruleless_worker_uses_the_native_heartbeat_window(self):
        with sqlite3.connect(self.db) as db:
            db.execute("UPDATE seen SET seen_at='1970-01-01T00:01:00.000Z' WHERE kind='worker'")
        with patch("host_manager.run", return_value='{"agents":[]}'):
            for now, expected in [(240, True), (241, False)]:
                with self.subTest(now=now), patch("host_manager.time.time", return_value=now):
                    row, external = self.m.listing()
                    self.assertIs(row["online"], expected)
                    self.assertIsNone(external["online"])

    def test_persistent_configuration_and_live_fields(self):
        with patch.object(self.m, "virsh", side_effect=self.virsh):
            data = self.m.dispatch({"action":"detail", "name":self.name})
            self.assertEqual((data["cpus"], data["memory"], data["disk"]), (4, 8, 48))
            self.assertEqual((data["user_ip"], data["platform_ip"]), (None, "192.0.2.78"))
            root = ET.fromstring(self.xml)
            ET.SubElement(ET.SubElement(root, "metadata"), "{urn:forgemind:worker:network:1}user-network", address="198.51.100.7")
            self.xml = ET.tostring(root, encoding="unicode")
            self.assertEqual(self.m.details(self.name)["user_ip"], "198.51.100.7")
            self.assertIsNone(self.m.details("external"))
            with self.assertRaisesRegex(Problem, "not_registered"):
                self.m.details("other")

    def test_maintenance_requires_pinned_uuid(self):
        with patch.object(self.m, "virsh", side_effect=self.virsh), patch("host_manager.run", return_value=self.name):
            req = dict(name=self.name, uuid=self.uid, title="Development")
            self.assertTrue(self.m.maintain("check", req)["ok"])
            self.assertEqual(self.m.maintain("rename", req)["uuid"], self.uid)
            with self.assertRaisesRegex(Problem, "identity_changed"):
                self.m.maintain("rename", dict(req, uuid=str(uuid4())))
            with self.assertRaisesRegex(Problem, "invalid"):
                self.m.maintain("rename", dict(req, title=" "))
            self.m.cfg["bindings"] = {}
            with self.assertRaisesRegex(Problem, "identity_changed"):
                self.m.maintain("rename", req)

    def test_existing_receipt_binds_only_its_recorded_worker(self):
        path = self.base / "acceptance.json"
        path.write_text(json.dumps({"vm":{"uuid":self.uid,"domain":self.name},
                                    "hub_worker":self.name,"image":"/templates/worker.qcow2"}))
        self.m.cfg["bindings"] = {n:{"receipt":str(path)} for n in (self.name,"external")}
        binding = self.m.binding(self.name)
        self.assertEqual((binding["uuid"],binding["image"]), (self.uid,"worker.qcow2"))
        with self.assertRaisesRegex(Problem,"identity_changed"):
            self.m.binding("external")

    def test_create_idempotency_and_validation(self):
        req = dict(name="build-new", request_id=str(uuid4()), cpus=4, memory=8, disk=48,
                   image="worker.qcow2", user_ip="198.51.100.7")
        options = dict(images=[dict(id="worker.qcow2", minimum=48)], networks=["198.51.100.0/24"])
        with patch.object(self.m, "virsh", return_value=""), patch.object(self.m, "options", return_value=options), patch("host_manager.subprocess.Popen") as spawn:
            for overrides, reason in [({"name":self.name},"conflict"), ({"disk":47},"invalid"),
                                      ({"user_ip":"192.0.2.7"},"invalid_address")]:
                with self.assertRaisesRegex(Problem, reason):
                    self.m.start(dict(req, **overrides))
            self.assertEqual(self.m.start(req)["phase"], "starting")
            self.assertEqual(self.m.start(req)["request_id"], req["request_id"])
            spawn.assert_called_once()
            with self.assertRaisesRegex(Problem, "conflict"):
                self.m.start(dict(req, user_ip="198.51.100.8"))
            internal = {k: v for k, v in req.items() if k != "user_ip"}
            internal.update(request_id=str(uuid4()), name="internal-host")
            self.assertEqual(self.m.start(internal)["phase"], "starting")
            self.assertEqual(self.m.start(dict(internal, user_ip=None))["phase"], "starting")
            self.assertEqual(spawn.call_count, 2)
            with self.assertRaisesRegex(Problem, "missing_request"):
                self.m.progress(str(uuid4()))

    def test_partial_create_resumes_same_instance_and_pins_host(self):
        for user_ip in (None, "198.51.100.7"):
            with self.subTest(user_ip=user_ip):
                self.check_partial_create(user_ip)

    def check_partial_create(self, user_ip):
        name, rid = ("build-public" if user_ip else "build-internal"), str(uuid4())
        job = dict(name=name, request_id=rid, image="worker.qcow2", user_ip=user_ip, cpus=2, memory=8, disk=48, phase="starting")
        self.m.job_path(rid).write_text(json.dumps(job))
        self.m.cfg.update(create_script="/opt/create", pool="images", hypervisor_public_key="/public",
                          management_identity="/key", uplink="lan0")
        def remote(*cmd, **kwargs):
            return f"{name} 192.0.2.78 ssh-ed25519 AQAB" if "--access" in cmd else ""
        with patch.object(self.m, "virsh", side_effect=lambda cmd,*args: {"list":"", "vol-path":"/images/a", "domuuid":self.uid}[cmd]), \
                patch.object(self.m, "remote", side_effect=remote) as commands, \
                patch.object(self.m,"workers",side_effect=lambda n: [] if not self.m.binding(n) else [{"seen":"2099-01-01T00:00:00Z"}]), \
                patch.object(self.m,"reserve_platform_address"), patch.object(self.m,"enroll",side_effect=[OSError(), None]):
            self.m.build(rid)
            self.assertEqual(self.m.progress(rid)["phase"], "failed")
            self.assertEqual(self.m.binding(name)["uuid"], self.uid)
            self.m.build(rid)
            self.assertEqual(self.m.progress(rid)["phase"], "done")
            create, = [c.args for c in commands.call_args_list if "FM_CPUS=2" in c.args]
            self.assertEqual(create[create.index("/public") + 1:], ("--user-ip", user_ip, "--user-uplink", "lan0") if user_ip else ())
            self.assertIn("StrictHostKeyChecking yes", (self.base/rid/"ssh_config").read_text())

    def test_network_reservation_updates_only_missing_view(self):
        entry = '<network><ip><dhcp><host mac="00:11:22:33:44:55" ip="192.0.2.78"/></dhcp></ip></network>'
        def virsh(cmd, *args, **kwargs):
            if cmd == "dumpxml":
                return self.xml
            if cmd == "net-dumpxml":
                return entry if "--inactive" in args else "<network/>"
            return ""
        with patch.object(self.m, "virsh", side_effect=virsh) as calls:
            self.m.reserve_platform_address(self.uid,"192.0.2.78")
            update = next(c for c in calls.call_args_list if c.args[0] == "net-update")
            self.assertIn("--live",update.args)
            self.assertNotIn("--config",update.args)
            with self.assertRaisesRegex(Problem, "address_in_use"):
                self.m.reserve_platform_address(self.uid,"192.0.2.79")

    def test_detail_failure_distinct_from_external_and_bad_action(self):
        with patch.object(self.m, "virsh", side_effect=subprocess.TimeoutExpired("virsh", 5)):
            with self.assertRaises(subprocess.TimeoutExpired):
                self.m.details(self.name)
        with self.assertRaisesRegex(Problem, "invalid"):
            self.m.dispatch({"action":"shell"})

    def test_disposal_reconciles_remote_success_after_transport_failure(self):
        self.m.cfg["create_script"] = "/opt/create"
        path = self.m.retirement_path(self.name)
        path.parent.mkdir()
        path.write_text(json.dumps(dict(name=self.name, phase="retired", uuid=self.uid)))
        revision = "a"*64
        result = dict(phase="destroyed", volumes=["disk"], deleted=[], uuid=self.uid,
                      name=self.name, version=revision)
        req = dict(name=self.name, operation="destroy", actor=17, confirmation=self.name, version=revision)
        deps = {"project_console.administration": SimpleNamespace(Administration=Mock()),
                "project_console.retirement": SimpleNamespace(host_dependencies=lambda *_: []),
                "project_console.store": SimpleNamespace(locked=lambda *_: nullcontext())}
        with patch.dict("sys.modules", deps), patch.object(self.m, "workers", return_value=[]), \
                patch.object(self.m, "page_created", return_value=True), patch.object(self.m, "remote",
                    side_effect=[json.dumps(dict(result, phase="retired")), TimeoutError(), json.dumps(result)]) as remote:
            with self.assertRaisesRegex(Problem, "identity_changed"):
                self.m.disposal(dict(req, confirmation="other"))
            with self.assertRaises(TimeoutError):
                self.m.disposal(req)
            self.assertEqual(json.loads(path.read_bytes())["phase"], "retired")
            self.assertEqual(self.m.disposal(dict(name=self.name, operation="destroy-preview"))["phase"], "destroyed")
            record = json.loads(path.read_bytes())
            self.assertEqual((record["phase"], record["destroy"]["actor"], record["deleted"]), ("destroyed", 17, []))
            self.assertEqual([c.args[1] for c in remote.call_args_list], ["destroy-preview", "destroy", "destroy-preview"])


if __name__ == "__main__":
    unittest.main()
