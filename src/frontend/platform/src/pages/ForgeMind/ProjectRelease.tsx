import { Button, Input } from "@bisheng/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { teamApi, type ManagedProject, type ReleaseResult } from "@/controllers/API/forgemind";

export function ProjectRelease({project, dirty}: {project: ManagedProject; dirty: boolean}) {
  const {t} = useTranslation("bs");
  const [ref, setRef] = useState("");
  const [result, setResult] = useState<ReleaseResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = async (operation: "preview" | "authorize" | "status") => {
    setBusy(true);
    setError("");
    const pr = ref.match(/^#([1-9]\d{0,9})$/);
    try {
      setResult(await teamApi.release(project, operation, pr ? Number(pr[1]) : 0,
        operation === "authorize" ? result?.candidate : pr ? "" : ref, result?.confirmation));
    } catch (e) {
      setResult(undefined);
      const code = e instanceof Error ? e.message : "";
      setError(t("fmTeam." + code, {defaultValue: code || t("fmTeam.releaseError")}));
    } finally { setBusy(false); }
  };
  const state = project.releaseSetup?.state || "waiting_target";
  return <div className="mt-3 grid gap-2" aria-live="polite">
    <div>{t("fmTeam.releaseHooks")} · {t("fmTeam.qa_" + state, {defaultValue: t("fmTeam.release_" + state)})}
      {project.releaseSetup?.entries?.filter(Boolean).map(p => <code key={p} className="ml-2">{p}</code>)}</div>
    {project.releaseWorker && ["managed", "repository"].includes(state) && <>
      <label>{t("fmTeam.releaseRef")}<Input value={ref} onChange={e => { setRef(e.target.value.trim()); setResult(undefined); }} /></label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outlined" disabled={dirty || busy || !/^(?:[a-f0-9]{40}|#[1-9]\d{0,9})$/.test(ref)}
          onClick={() => request("preview")}>{t("fmTeam.releasePreview")}</Button>
        {result?.phase === "preview" && result.credentialReady && <Button type="button" disabled={dirty || busy}
          onClick={() => request("authorize")}>{t("fmTeam.releaseConfirm")}</Button>}
        <Button type="button" variant="text" disabled={dirty || busy} onClick={() => request("status")}>{t("fmTeam.releaseStatus")}</Button>
      </div>
      {result && <div className="break-all">{t("fmTeam.phase_" + result.phase)} · {result.target} {result.url} {result.worker}
        <div>{result.pr ? "#" + result.pr + " · " : ""}{result.candidate}</div>
        {result.credentialReady === false && <p>{t("fmTeam.releaseCredentialMissing")}</p>}
        {result.observed && <div>{t("fmTeam.releaseObserved")} · {result.observed}</div>}
        {result.runs?.map(r => <div key={r.id}>{r.stage} #{r.id} · {r.state}</div>)}</div>}
      {error && <p role="alert">{error}</p>}
    </>}
  </div>;
}
