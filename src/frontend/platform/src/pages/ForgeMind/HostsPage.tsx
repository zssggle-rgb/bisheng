import { Button, Input, Select } from "@bisheng/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Plus, RefreshCw, Search, Server } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ManagementDetail } from "./ManagementDetail";
import { hostApi, useHostAccess, type Machine } from "@/controllers/API/forgemind";
import { CreateHost } from "./CreateHost";
import { HostDetails } from "./HostDetails";
import { Failure, hostState, Seen } from "./HostFields";
export function HostsPage() {
  const { access, scope } = useHostAccess();
  if (access.isError) return <Failure retry={() => void access.refetch()} />;
  if (!access.isSuccess) return null;
  return access.data ? <Directory key={scope} scope={scope} /> : <Navigate to="/403" replace />;
}
interface MachineProps { machine: Machine }

function amount(value?: number | null) {
  return value == null ? "—" : Number(value.toFixed(2)).toLocaleString();
}

function MachineCard({ machine: h }: MachineProps) {
  const { t } = useTranslation();
  const running = h.power === "running";
  return <article className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-background-main-content p-5 text-sm">
    <div className="flex items-center justify-between gap-2 text-xs text-text-2">
      <span className="inline-flex items-center gap-2"><Server size={16} />{t("hosts.kind_" + h.kind)}</span>
      {h.kind === "vm" && <span className="inline-flex items-center gap-1.5">
        <i className={`size-2 rounded-full ${running ? "bg-green-600" : "bg-gray-400"}`} />
        {running ? t("hosts.powerOn") : h.power === "shut off" ? t("hosts.powerOff") : h.power || t("hosts.unknown")}
      </span>}
    </div>
    <h2 className="break-all text-base font-semibold">{h.title || h.name}</h2>
    {h.title && h.title !== h.name && <span className="break-all text-xs text-text-2">{h.name}</span>}
    {h.user_ip && <span>{t("hosts.userIp")} · {h.user_ip}</span>}
    {h.kind === "vm" && <div className="text-text-2">
      <p>{amount(h.cpus)} vCPU · {amount(h.memory)} GiB {t("hosts.ram")}</p>
      <p>{t("hosts.systemDisk")} · {amount(h.allocated)} / {amount(h.disk)} GiB</p>
    </div>}
    <div className="border-t border-border pt-2">
      <strong>{t("hosts.usage_" + h.usage)}</strong>
      {h.projects.map(p => <p key={p.name + p.role} className="break-words">{p.name} · {t("hosts.role_" + p.role)}</p>)}
      <p>{t("hosts.rulesAndTasks", { rules: h.ruleCount ?? "—", tasks: h.tasks30d ?? "—" })}</p>
      <p className="text-xs text-text-2">{t("hosts.lastTask")} · {h.lastTask ? <Seen value={h.lastTask} /> :
        h.tasks30d == null ? "—" : t("hosts.noTask")}</p>
      {!!h.agents.length && !h.ruleCount && <p className="break-all text-xs text-text-2">{t("hosts.agentRefs")} · {h.agents.join(", ")}</p>}
    </div>
    <div className="mt-auto border-t border-border pt-2">
      <p className="text-xs text-text-2">{t("hosts.executors")} · {h.executors.length}</p>
      {h.executors.map(w => <Link key={w.name} to={"/forgemind/hosts/view/" + encodeURIComponent(w.name)}
        className="flex items-center justify-between gap-2 py-1 hover:text-primary">
        <span className="break-all">{w.name}</span>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs">{t("hosts." + hostState(w))}<ArrowRight size={13}/></span>
      </Link>)}
    </div>
  </article>;
}

interface DirectoryProps { scope: string }
function Directory({ scope }: DirectoryProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { section, record } = useParams();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [filter, setFilter] = useState("all");
  const list = useQuery(["fm", scope, "list"], hostApi.list, { enabled: section === "view", retry: false });
  const inventory = useQuery(["fm", scope, "inventory"], hostApi.inventory, {
    enabled: !section, refetchInterval: 60000, retry: false,
  });
  const refresh = () => void client.invalidateQueries(["fm", scope]);
  const matches = (s?: string | null) => s?.toLowerCase().includes(text.trim().toLowerCase());
  const data = inventory.data, totals = data?.totals;
  const visible = (data?.hosts ?? []).filter(h =>
    (filter === "all" || filter === h.kind || filter === h.usage ||
      h.executors.some(w => filter === hostState(w))) &&
    [h.name, h.title, h.user_ip, ...h.registrations, ...h.projects.map(p => p.name)].some(matches));
  const history = filter === "history" ? (data?.history ?? []).filter(h => matches(h.name)) : [];
  const unresolved = filter === "unresolved" ? (data?.unresolved ?? []).filter(matches) : [];
  if (section) {
    const creating = section === "new" && !record;
    const selected = section === "view" && list.data?.find(h => h.name === record);
    const machine = data?.hosts.find(h => h.executors.some(w => w.name === record));
    return <ManagementDetail directory="hosts" title={creating ? t("hosts.create") : machine?.title || record || t("hosts.detail")}
      subtitle={machine && machine.name !== record ? record : undefined}>
      {creating ? <CreateHost scope={scope} refresh={refresh} close={() => navigate("/forgemind/hosts", { replace: true })} /> :
        list.isError ? <Failure retry={refresh} /> : list.isLoading ? <p role="status">{t("hosts.loading")}</p> :
          selected ? <HostDetails key={selected.name} host={selected} scope={scope} refresh={refresh} /> : <p role="status">{t("hosts.not_registered")}</p>}
    </ManagementDetail>;
  }
  return <main className="h-full overflow-auto bg-[#f8f8f8] px-6 py-8 dark:bg-background-main lg:px-10">
    <div className="mx-auto max-w-screen-2xl">
      <header className="mb-6 flex items-center gap-3"><h1 className="text-xl font-semibold">{t("hosts.heading")}</h1>
        {totals && <span className="text-sm text-text-2">{t("hosts.count", { count: totals.machines })}</span>}
        <Button className="ml-auto" variant="text" onClick={refresh} aria-label={t("hosts.refresh")}><RefreshCw size={16} /></Button>
      </header>
      {totals && <section className="mb-5 rounded-xl border border-border bg-background-main-content p-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
          {Object.entries({ vmCount: totals.vms, deviceCount: totals.devices, executors: totals.executors,
            cpuTotal: amount(totals.cpus), ram: amount(totals.memory) + " GiB",
            systemDisk: amount(totals.allocated) + " / " + amount(totals.disk) + " GiB" }).map(([label, value]) =>
              <div key={label}><dt className="mb-1 text-xs text-text-2">{t("hosts." + label)}</dt>
                <dd className="font-semibold">{value}</dd></div>)}
        </dl>
        <p className="mt-3 text-xs text-text-2">{t("hosts.inventoryHint", { running: totals.running, review: totals.review })}</p>
        {!!data?.warnings.length && <p role="alert" className="mt-2 text-sm">{t("hosts.incomplete")} {data.warnings.map(k => t("hosts.gap_" + k)).join(" · ")}</p>}
      </section>}
      <div className="mb-5 grid max-w-xl gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <Input prefix={<Search size={16} />} aria-label={t("hosts.search")} placeholder={t("hosts.search")} value={text} onChange={e => setText(e.target.value)} />
        <Select aria-label={t("hosts.filter")} value={filter} onChange={v => setFilter(String(v || "all"))}
          options={["all", "vm", "device", "busy", "reserved", "recent", "review", "online", "offline", "never", "unknown", "unresolved", "history"].map(k => {
            const prefix = ["vm", "device"].includes(k) ? "kind_" : ["busy", "reserved", "recent", "review"].includes(k) ? "usage_" : "";
            const count = k === "history" ? data?.history.length : k === "unresolved" ? data?.unresolved.length : undefined;
            return { value: k, label: t("hosts." + prefix + k) + (count == null ? "" : " (" + count + ")") };
          })} />
      </div>
      {inventory.isError ? <Failure retry={refresh} /> : inventory.isLoading ? <p role="status">{t("hosts.loading")}</p> :
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,310px),1fr))] gap-4">
          <Link to="/forgemind/hosts/new" className="flex min-h-52 flex-col items-start rounded-xl border border-dashed border-border bg-background-main-content p-5 text-left hover:border-primary focus-visible:outline-primary">
            <Plus className="mb-5" size={24} /><strong>{t("hosts.create")}</strong>
            <span className="mt-2 text-sm text-text-2">{t("hosts.createHint")}</span><ArrowRight className="mt-auto self-end" size={18} />
          </Link>
          {visible.map(h => <MachineCard key={h.kind + (h.uuid || h.name)} machine={h} />)}
          {[...history, ...unresolved.map(name => ({name, retirement: undefined}))].map(h =>
            <Link key={h.name} to={"/forgemind/hosts/view/" + encodeURIComponent(h.name)}
              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background-main-content p-5">
              <strong className="break-all">{h.name}</strong><span>{t("hosts." + (h.retirement || "unresolved"))}</span><ArrowRight size={16}/>
            </Link>)}
        </div>}
      {inventory.isSuccess && !visible.length && !history.length && !unresolved.length &&
        <p className="py-4 text-sm text-text-2">{t(text || filter !== "all" ? "hosts.noMatch" : "hosts.empty")}</p>}
    </div>
  </main>;
}
