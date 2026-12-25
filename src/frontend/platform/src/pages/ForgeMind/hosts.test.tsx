import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { hostApi, type Host } from "@/controllers/API/forgemind";
import { HostDetails } from "./HostDetails";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hostState } from "./HostFields";
import { HostsPage } from "./HostsPage";
import { CreateHost, inUserNetwork } from "./CreateHost";

vi.mock("@/controllers/API/forgemind", () => ({
  useHostAccess: () => ({scope: "test", access: {isSuccess: true, data: true}}),
  hostApi: {
  inventory: vi.fn(), list: vi.fn(),
  options: vi.fn(), create: vi.fn(), progress: vi.fn(), detail: vi.fn(), rename: vi.fn(), check: vi.fn(),
} }));
afterEach(() => { cleanup(); sessionStorage.clear(); vi.resetAllMocks(); });

function openPage(node: React.ReactElement) {
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  return render(<QueryClientProvider client={client}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
}

it("shows one physical card for shared workers, separates power, and searches by project or executor", async () => {
  const workers = ["chat-owner", "chat-team", "intake"].map(name =>
    ({ name, created: "2026-12-01", seen: "2026-12-03", online: false }));
  vi.mocked(hostApi.inventory).mockResolvedValue({
    totals: { machines: 1, vms: 1, devices: 0, running: 1, executors: 3, review: 0,
      cpus: 4, memory: 4, allocated: null, disk: 60 },
    hosts: [{ name: "control", kind: "vm", power: "running", cpus: 4, memory: 4, disk: 60, allocated: null,
      executors: workers, agents: [], registrations: workers.map(w => w.name), projects: [{name: "Example", role: "test"}],
      ruleCount: 0, tasks30d: 0, lastTask: null, active: 0, usage: "reserved" }],
    history: [{...workers[0], name: "historical", retirement: "purged"}], unresolved: ["unplaced"], warnings: ["locations"],
  });
  openPage(<HostsPage />);
  expect(await screen.findByText("control")).toBeVisible();
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.getByText("hosts.powerOn")).toBeVisible();
  expect(screen.getAllByText("hosts.offline")).toHaveLength(3);
  expect(screen.getByText("hosts.usage_reserved")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("hosts.gap_locations");
  expect(screen.getByText("chat-team").closest("a")).toHaveAttribute("href", "/forgemind/hosts/view/chat-team");
  expect(screen.queryByText("historical")).toBeNull();
  const search = screen.getByLabelText("hosts.search");
  fireEvent.change(search, { target: { value: "missing" } });
  expect(screen.queryByText("control")).toBeNull();
  for (const value of ["INTAKE", "example"]) {
    fireEvent.change(search, { target: { value } });
    expect(screen.getByText("control")).toBeVisible();
  }
  expect(hostApi.list).not.toHaveBeenCalled();
});

it("reports an unavailable directory instead of an empty inventory", async () => {
  vi.mocked(hostApi.inventory).mockRejectedValue(new Error("unavailable"));
  openPage(<HostsPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("hosts.loadFailed");
  expect(screen.queryByText("hosts.empty")).toBeNull();
});

it("creates with the image minimum and an optional user IP, then links to the registered host", async () => {
  vi.mocked(hostApi.options).mockResolvedValue({images:[{id:"dev", label:"Development", minimum:64}], networks:["192.0.2.0/24"]});
  const job = {request_id:"request", name:"check-host", phase:"done", error:null};
  vi.mocked(hostApi.create).mockResolvedValue(job);
  vi.mocked(hostApi.progress).mockResolvedValue(job);
  openPage(<CreateHost scope="test" refresh={vi.fn()} close={vi.fn()}/>);
  fireEvent.change(await screen.findByLabelText("hosts.name"), {target:{value:job.name}});
  expect(screen.getByLabelText("hosts.diskGib")).toHaveValue(64);
  const create = screen.getByRole("button", {name:"hosts.create"});
  fireEvent.change(screen.getByLabelText("hosts.optionalUserIp"), {target:{value:"192.0.2.255"}});
  expect(create).toBeDisabled();
  fireEvent.change(screen.getByLabelText("hosts.optionalUserIp"), {target:{value:""}});
  fireEvent.change(screen.getByLabelText("hosts.diskGib"), {target:{value:"63"}});
  expect(create).toBeDisabled();
  fireEvent.change(screen.getByLabelText("hosts.diskGib"), {target:{value:"64"}});
  fireEvent.click(create);
  expect(await screen.findByRole("link", {name:"hosts.viewHost"})).toHaveAttribute("href","/forgemind/hosts/view/check-host");
  expect(hostApi.create).toHaveBeenCalledWith(expect.objectContaining({name:job.name, user_ip:null, image:"dev", disk:64}));
});

const host: Host = {name:"dev-01",online:true,created:"2026-01-02",seen:"2026-01-02"};
it("keeps access checks, display-name changes and retirement separate", async () => {
  const vm = {uuid:"instance",title:"Worker",power:"running",cpus:2,memory:4,disk:48,user_ip:null,platform_ip:"192.0.2.1",image:null,mutable:true,connection:true};
  vi.mocked(hostApi.detail).mockResolvedValue(vm);
  vi.mocked(hostApi.rename).mockResolvedValue(vm);
  openPage(<HostDetails scope="test" host={host} refresh={vi.fn()}/>);
  await userEvent.click(await screen.findByRole("button",{name:"hosts.renameTitle"}));
  fireEvent.change(screen.getByLabelText("hosts.displayName"), {target:{value:"Alias"}});
  await userEvent.click(screen.getByRole("button",{name:"hosts.cancel"}));
  expect(hostApi.rename).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button",{name:"hosts.check"}));
  await waitFor(() => expect(hostApi.check).toHaveBeenCalledWith(host.name,vm.uuid,"check"));
  expect(screen.queryByRole("button",{name:"hosts.reconnect"})).toBeNull();
  await userEvent.click(screen.getByRole("button",{name:"hosts.hostActions"}));
  expect(await screen.findByRole("menuitem",{name:"fmTeam.retireHost"})).toBeVisible();
});

it("shows only the applicable lifecycle operation on a retired disposable host", async () => {
  openPage(<HostDetails scope="test" host={{...host,retirement:"retired",disposable:true}} refresh={vi.fn()}/>);
  await userEvent.click(screen.getByRole("button",{name:"hosts.hostActions"}));
  expect(await screen.findByRole("menuitem",{name:"fmTeam.destroy"})).toBeVisible();
  expect(screen.queryByRole("menuitem",{name:"fmTeam.purge"})).toBeNull();
  expect(hostApi.detail).not.toHaveBeenCalled();
});

describe("host directory", () => {
  const host = { name: "test-host", created: "", seen: "2026-01-02", online: true };
  it("keeps registration, missing heartbeat and unavailable online status distinct", () => {
    expect(hostState(host)).toBe("online");
    expect(hostState({ ...host, online: false })).toBe("offline");
    expect(hostState({ ...host, online: null })).toBe("unknown");
    expect(hostState({ ...host, online: null, seen: null })).toBe("never");
    expect(hostState({ ...host, retirement: "retired" })).toBe("retired");
  });
  it("checks an assigned IPv4 against the advertised user networks", () => {
    const networks = ["198.51.100.128/25", "192.0.2.0/24"];
    expect(inUserNetwork("198.51.100.129", networks)).toBe(true);
    expect(inUserNetwork("192.0.2.254", networks)).toBe(true);
    for (const value of ["", "198.51.100.128", "198.51.100.255", "198.51.100.7", "192.0.2.257", "01.1.1.1", "::1"]) {
      expect(inUserNetwork(value, networks)).toBe(false);
    }
    expect(inUserNetwork("192.0.2.1", [])).toBe(false);
  });
});
