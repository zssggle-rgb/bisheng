import { ChevronLeft, Folder, Server, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import "./management-detail.css";

type Directory = "hosts" | "members" | "projects";
const icons = { hosts: Server, members: Users, projects: Folder };

export function ManagementDetail({ directory, title, subtitle, actions, children }: {
  directory: Directory; title: string; subtitle?: string; actions?: ReactNode; children: ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const Icon = icons[directory];
  return <main className="h-full min-w-0 overflow-y-auto bg-background-main-content">
    <div className="fm-management w-full max-w-screen-xl px-4 py-5 sm:px-8 sm:py-6 lg:px-10">
      <button className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-sm text-text-2 hover:text-primary focus-visible:outline-primary"
        aria-label={t("fmTeam.backDirectory")} onClick={() => navigate("/forgemind/" + directory, { replace: true })}>
        <ChevronLeft size={16} />{t(directory === "hosts" ? "hosts.heading" : "fmTeam." + directory)}</button>
      <header className={(directory === "members" ? "" : "fm-workflow ") + "mb-6 flex min-w-0 items-center gap-3 border-b border-border pb-5"}>
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-lg font-semibold text-primary" aria-hidden>
          {directory === "members" && subtitle ? Array.from(title)[0] : <Icon size={21} />}</span>
        <div className="min-w-0"><h1 className="break-words text-2xl font-semibold leading-tight">{title}</h1>
          {subtitle && <p className="mt-1 break-all text-sm text-text-2">{directory === "members" && t("fmTeam.account") + " · "}{subtitle}</p>}</div>
        {actions && <div className="ml-auto shrink-0">{actions}</div>}
      </header>
      {children}
    </div>
  </main>;
}
