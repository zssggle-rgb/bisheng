import { Button } from "@bisheng/ui";
import { ChevronLeft, Folder, Server, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

type Directory = "hosts" | "members" | "projects";
const icons = { hosts: Server, members: Users, projects: Folder };

export function ManagementDetail({ directory, title, subtitle, children }: {
  directory: Directory; title: string; subtitle?: string; children: ReactNode;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const Icon = icons[directory];
  return <main className="flex h-full min-h-0 w-full min-w-0 flex-col bg-background-main-content px-4 pt-4 sm:px-6">
    <header className="flex shrink-0 items-start gap-3 border-b border-border px-2 pb-4">
      <Button variant="outlined" className="mt-0.5 size-8 shrink-0 p-0" aria-label={t("fmTeam.backDirectory")}
        onClick={() => navigate("/forgemind/" + directory, { replace: true })}><ChevronLeft size={16} /></Button>
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"><Icon size={18} /></span>
      <div className="min-w-0"><h1 className="break-words text-lg font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 break-all text-sm text-muted-foreground">{subtitle}</p>}</div>
    </header>
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid w-full max-w-screen-xl gap-4 px-1 py-4 sm:px-3">{children}</div>
    </div>
  </main>;
}
