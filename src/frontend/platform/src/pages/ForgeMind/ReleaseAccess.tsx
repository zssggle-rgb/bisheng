import { Button } from "@bisheng/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {teamApi, type ManagedProject, type ReleaseResult} from "@/controllers/API/forgemind";

export function ReleaseAccess({project, dirty}: {project: ManagedProject; dirty: boolean}) {
  const {t} = useTranslation();
  const saved = useQuery(["release-access", project.id, project.version], () => teamApi.release(project, "access-status"), {retry:false});
  const [current, setCurrent] = useState<ReleaseResult>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const result = dirty ? undefined : current || saved.data;
  const check = async (operation: "prepare-access" | "check-access") => {
    setBusy(true);
    setError("");
    try { setCurrent(await teamApi.release(project, operation)); }
    catch (e) { setError(e instanceof Error ? t("fmTeam." + e.message, {defaultValue:t("fmTeam.releaseError")}) : t("fmTeam.releaseError")); }
    finally { setBusy(false); }
  };
  return <div className="my-3 grid gap-2" aria-live="polite">
    <div className="flex gap-2">
      <Button type="button" variant="outlined" disabled={dirty || busy} onClick={() => check("prepare-access")}>{t("fmTeam.prepareAccess")}</Button>
      <Button type="button" variant="outlined" disabled={dirty || busy} onClick={() => check("check-access")}>{t("fmTeam.checkAccess")}</Button>
    </div>
    {result?.phase === "connection" && <div>
      {(["keyState","hostState","sshState","httpsState"] as const).map(key =>
        <p key={key}>{t("fmTeam." + key)} · {t("fmTeam.access_" + result[key])}</p>)}
      {result.checkedAt && <time>{new Date(result.checkedAt * 1000).toLocaleString()}</time>}
      {result.publicKey && <label className="block">{t("fmTeam.deployPublicKey")} · {result.fingerprint}
        <textarea readOnly className="w-full" value={result.publicKey} onFocus={e => e.target.select()}/></label>}
      {result.sshState === "unauthorized" && <p>{t("fmTeam.installKey")}</p>}
    </div>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
