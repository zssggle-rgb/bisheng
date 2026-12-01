import { Button } from "@bisheng/ui";
import { AlertCircle, Check, Folder, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ManagedProject, Member } from "@/controllers/API/forgemind";
import { availableHosts, Picker, ProjectTeamForm, workerLabel, type WorkerChoice } from "./ProjectTeamForm";
import "./member-projects.css";

export function MemberProjects({ member, projects, hosts, reload }: {
  member: Member; projects: ManagedProject[]; hosts: WorkerChoice[]; reload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  // Keep the opened version so a background refresh cannot replace a pending edit.
  const [editing, setEditing] = useState<ManagedProject | null>(null);
  const [adding, setAdding] = useState(false);
  const assignments = projects.flatMap(project => {
    const row = project.members.find(m => m.user === member.user);
    return row ? [{ project, row }] : [];
  });
  const available = projects.filter(p => !p.deletion && !p.members.some(m => m.user === member.user));
  const registered = new Map(hosts.map(h => [h.name, h]));
  const machine = (name: string, title?: string) => {
    const host = registered.get(name);
    return name ? workerLabel({ name, title: title || host?.title }) : t("fmTeam.unassigned");
  };
  const editor = editing && <ProjectTeamForm key={editing.id} initial={editing} user={member.user}
    users={[member]} hosts={availableHosts(hosts.filter(h => !h.retirement), projects, editing.id)} assistants={[]}
    cancel={() => setEditing(null)} saved={async () => { await reload(); setEditing(null); }} />;
  const choosing = !editing && available.length > 0 && (!assignments.length || adding);
  return <div className="fm-member-projects min-w-0 text-sm">
    <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-baseline gap-2 text-lg font-semibold">{t("fmTeam.memberProjects")}
        <span className="text-sm font-normal tabular-nums text-text-2">{assignments.length}</span></h2>
      {!editing && !choosing && available.length > 0 &&
        <Button color="primary" onClick={() => setAdding(true)}><Plus size={16} />{t("fmTeam.assignProject")}</Button>}
    </header>
    {choosing && <div className="mb-4 flex flex-wrap items-end gap-2 rounded-md border border-border p-4">
      <div className="w-full max-w-md"><Picker label={t("fmTeam.assignProject")} searchable value=""
        choices={available.map(p => ({ value: p.id, label: p.name }))}
        change={id => { setEditing(available.find(p => p.id === id) || null); setAdding(false); }} /></div>
      {adding && <Button variant="text" onClick={() => setAdding(false)}>{t("cancel")}</Button>}
    </div>}
    {editing && !assignments.some(a => a.project.id === editing.id) && <div className="mb-4">{editor}</div>}
    {assignments.length > 0 ? <div className="overflow-hidden rounded-lg border border-border">
      <div className="fm-member-columns fm-member-labels bg-muted/50 text-xs font-medium text-text-2" aria-hidden="true">
        {["projectName", "projectAccess", "environments", "binding", "actions"].map(k => <span key={k}>{t("fmTeam." + k)}</span>)}
      </div>
      {assignments.map(({project, row}) => <section key={project.id} aria-label={project.name} className="border-t border-border first-of-type:border-t-0">
        <div className="fm-member-columns fm-member-record">
          <div className="fm-member-project flex min-w-0 items-start gap-2.5">
            <Folder size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden />
            <div className="min-w-0"><h3 className="break-words font-semibold">{project.name}</h3>
              {project.repository && <p className="mt-1 break-all text-xs text-text-2">{project.repository}</p>}</div>
          </div>
          <div className="fm-member-access">
            <span className="fm-member-mobile-label">{t("fmTeam.projectAccess")}</span>
            <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-2 gap-y-2">
              {(["delegate", "read"] as const).map(feature => {
                const status = !row.features.includes(feature) ? "notGranted" : row.effective?.[feature] ? "active" : "pending";
                return <div key={feature} className="contents"><dt>{t("fmTeam." + feature)}</dt>
                  <dd className="inline-flex items-center gap-1.5 text-xs text-text-2">
                    <span className={"size-1.5 shrink-0 rounded-full " + (status === "active" ? "bg-emerald-600" : status === "pending" ? "bg-amber-600" : "bg-muted-foreground/50")} />
                    {t("fmTeam." + status)}</dd></div>;
              })}
            </dl>
          </div>
          <div className="fm-member-machines min-w-0">
            <span className="fm-member-mobile-label">{t("fmTeam.environments")}</span>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-2">
              <dt className="text-text-2">{t("fmTeam.dev")}</dt><dd className="break-all">{machine(row.dev)}</dd>
              <dt className="text-text-2">{t("fmTeam.test")}</dt><dd className="break-all">{machine(row.test, row.testTitle)}
                {row.paired && row.test && !registered.has(row.test) &&
                  <small className="mt-1 flex items-start gap-1 text-xs text-amber-800 dark:text-amber-400">
                    <AlertCircle size={13} className="mt-0.5 shrink-0" aria-hidden />{t("fmTeam.unregisteredQA")}</small>}
              </dd>
            </dl>
          </div>
          <div className="fm-member-binding">
            <span className="fm-member-mobile-label">{t("fmTeam.binding")}</span>
            <span className="inline-flex items-center gap-1.5">{row.bound && <Check size={15} className="text-emerald-600" aria-hidden />}
              {t(row.bound ? "fmTeam.bound" : "fmTeam.unbound")}</span>
            {row.feishuName && <p className="mt-1 break-all text-xs text-text-2">{row.feishuName}</p>}
          </div>
          <div className="fm-member-edit">{project.deletion ? <span role="status">{t("fmTeam.deletePhase_" + project.deletion.phase)}</span> :
            !editing && <Button variant="text" onClick={() => { setAdding(false); setEditing(project); }}>{t("fmTeam.edit")}</Button>}</div>
        </div>
        {row.error && <p role="status" className="px-4 pb-3 text-amber-800 dark:text-amber-400">
          {t("fmTeam." + row.error, { app: row.githubApp, repository: project.repository, defaultValue: t("fmTeam.pending") })}</p>}
        {!project.deletion && editing?.id === project.id && <div className="border-t border-border bg-muted/30 p-4">{editor}</div>}
      </section>)}
    </div> : !editing && <p className="py-5 text-text-2">{t(projects.length ? "fmTeam.noMembership" : "fmTeam.noProjects")}</p>}
  </div>;
}
