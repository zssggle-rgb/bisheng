import { Button, Dropdown, DropdownItem, Input } from "@bisheng/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { hostApi, type Host } from "@/controllers/API/forgemind";
import { Failure, hostState, Seen } from "./HostFields";
import { RetirementDialog } from "./RetirementDialog";
import type { RetirementAction } from "@/controllers/API/forgemind";

interface Props { host: Host; scope: string; refresh: () => void }
export function HostDetails({ host, scope, refresh }: Props) {
  const { t } = useTranslation();
  const [title, setTitle] = useState<string | null>(null);
  const [action, setAction] = useState<RetirementAction | null>(null);
  const details = useQuery(["fm", scope, "detail", host.name], () => hostApi.detail(host.name), { retry: false, enabled: !host.retirement });
  const vm = details.data;
  const op = useMutation(async (action: "rename" | "connect" | "check") => {
    if (!vm) return;
    if (action === "rename") await hostApi.rename(host.name, vm.uuid, title?.trim() ?? "");
    else await hostApi.check(host.name, vm.uuid, action);
  }, { onSuccess: (_, operation) => { if (operation === "rename") setTitle(null); refresh(); } });
  function row(label: string, value: React.ReactNode) {
    return <div className="min-w-0"><dt className="mb-1 text-xs text-text-2">{t("hosts." + label)}</dt><dd>{value}</dd></div>;
  }
  const lifecycle = !host.retirement || host.retirement === "pending" ? "retireHost" :
    host.disposable && host.retirement === "retired" ? "destroy" :
    host.disposable && host.retirement === "destroyed" ? "purge" : null;
  const state = hostState(host);
  return <div className="fm-workflow grid gap-4 text-sm">
    <section className="fm-panel">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{t("hosts.hubConnection")}</h2>
        {lifecycle && <Dropdown align="end" menu={<DropdownItem danger onSelect={() => setAction(lifecycle)}>{t("fmTeam." + lifecycle)}</DropdownItem>}>
          <Button variant="text" aria-label={t("hosts.hostActions")}><MoreHorizontal size={16}/>{t("more")}</Button></Dropdown>}
      </div>
      <dl className="fm-host-facts">{row("status", <span className="inline-flex items-center gap-2 font-medium">
        <i aria-hidden className={"size-2 rounded-full " + (state === "online" ? "bg-green-600" : "bg-gray-400")} />{t("hosts." + state)}</span>)}
        {row("registration", host.name)}{row("lastSeen", <Seen value={host.seen} />)}{row("registeredAt", <Seen value={host.created} />)}</dl>
    </section>
    {details.isInitialLoading && <p role="status">{t("hosts.loading")}</p>}
    {details.isError && <Failure retry={() => void details.refetch()} />}
    {!host.retirement && details.isSuccess && (vm ? <>
      <div className="fm-host-grid grid gap-4">
        <section className="fm-panel"><h2 className="mb-5 text-base font-semibold">{t("hosts.instance")}</h2>
          <dl className="fm-host-facts">{row("power", t("hosts.powerStates." + vm.power, { defaultValue: vm.power }))}
            {row("image", vm.image || t("hosts.noRecord"))}{row("cpu", t("hosts.cores", { count: vm.cpus }))}
            {row("memory", vm.memory + " GiB")}{row("disk", vm.disk === null ? t("hosts.noRecord") : vm.disk + " GiB")}</dl>
          {vm.mutable && <div className="mt-4 border-t border-border pt-3">
            {title === null ? <Button variant="text" onClick={() => { op.reset(); setTitle(vm.title); }}>{t("hosts.renameTitle")}</Button> :
              <form className="grid gap-2" onSubmit={e => { e.preventDefault(); if (title.trim() && title.trim() !== vm.title) op.mutate("rename"); }}>
                <label className="grid gap-1.5">{t("hosts.displayName")}<Input autoFocus maxLength={80} value={title} onChange={e => setTitle(e.target.value)} /></label>
                <div className="flex flex-wrap gap-2"><Button type="submit" disabled={!title.trim() || title.trim() === vm.title || op.isLoading}>{t("hosts.save")}</Button>
                  <Button type="button" variant="text" disabled={op.isLoading} onClick={() => { setTitle(null); op.reset(); }}>{t("hosts.cancel")}</Button></div>
              </form>}
          </div>}
        </section>
        <section className="fm-panel"><h2 className="mb-5 text-base font-semibold">{t("hosts.networkAccess")}</h2>
          <dl className="fm-host-facts">{row("userIp", vm.user_ip || t("hosts.unconfigured"))}{row("platformIp", vm.platform_ip || t("hosts.noAddress"))}</dl>
          {vm.connection && <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
            <Button variant="outlined" disabled={op.isLoading} onClick={() => op.mutate("check")}>{t("hosts.check")}</Button>
            {host.online !== true && <Button variant="outlined" disabled={op.isLoading} onClick={() => op.mutate("connect")}>{t("hosts.reconnect")}</Button>}</div>}
        </section>
      </div>
      {op.isSuccess && <p role="status">{t(op.variables === "check" ? "hosts.connected" : "hosts.saved")}</p>}
      {op.isError && <p role="alert">{t("hosts." + (op.error as Error)?.message, { defaultValue: t("hosts.operation_failed") })}</p>}
    </> : <p className="fm-panel text-text-2">{t("hosts.no_instance")}</p>)}
    {action && <RetirementDialog key={action} action={action} id={host.name} label={host.name} scope={scope}
      close={() => { setAction(null); refresh(); }} updated={refresh} />}
  </div>;
}
