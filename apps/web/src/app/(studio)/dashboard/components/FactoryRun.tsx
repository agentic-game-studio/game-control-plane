"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CreateProjectRequest, FactoryPublication, FactoryRunResult, Project } from "@game-studio/types";
import { Modal } from "@/components/Modal";
import { prepareCharacterImage } from "@/lib/factory-character";
import { apiDownload, apiFetch } from "@/lib/api";

type PublicationState = { publishing: boolean; publication?: FactoryPublication; error?: string };

export function useFactoryPublishing() {
  const [runs, setRuns] = useState<Record<string, PublicationState>>({});
  async function publish(result: FactoryRunResult) {
    const key = publicationKey(result);
    setRuns(previous => ({ ...previous, [key]: { publishing: true } }));
    try {
      const publication = await apiFetch<FactoryPublication>(`/api/factory/runs/${key}/publish`, { method: "POST" }, 600_000);
      setRuns(previous => ({ ...previous, [key]: { publishing: false, publication } }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not publish this run.";
      setRuns(previous => ({ ...previous, [key]: { publishing: false, error: message } }));
    }
  }
  return { runs, publish };
}

function publicationKey(result: FactoryRunResult) {
  return `${encodeURIComponent(result.projectId)}/${encodeURIComponent(result.runId)}`;
}

type PublishingProps = { publisher: ReturnType<typeof useFactoryPublishing> };

function RunEvidence({ result, publisher }: { result: FactoryRunResult } & PublishingProps) {
  const state = publisher.runs[publicationKey(result)];
  const publication = state?.publication ?? result.publication;
  const publishing = state?.publishing;
  const publishError = state?.error;
  const [downloading, setDownloading] = useState<"html5" | "godot" | "mraid" | null>(null);
  const [downloadError, setDownloadError] = useState("");
  const [clickUrl, setClickUrl] = useState(result.publication?.url ?? "");
  async function download(format: "html5" | "godot" | "mraid") {
    setDownloading(format);
    setDownloadError("");
    try {
      const query = format === "mraid" ? "?" + new URLSearchParams({ clickUrl }) : "";
      const blob = await apiDownload(`/api/factory/runs/${encodeURIComponent(result.projectId)}/${encodeURIComponent(result.runId)}/downloads/${format}${query}`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${result.projectId}-${format}.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : "Could not download this run.");
    } finally {
      setDownloading(null);
    }
  }
  return (
    <section aria-label="Factory run result" className="flex flex-col gap-3 border-2 border-black bg-white p-4">
      <h3 className={`text-lg font-bold ${result.passed ? "text-green-800" : "text-red-800"}`}>
        {result.passed ? "Verified prototype" : "Prototype failed verification"}
      </h3>
      <ol className="flex flex-col gap-2">
        {result.attempts.map(({ report, patch }) => (
          <li key={report.attempt} className="border-l-2 border-gray-400 pl-3 text-sm">
            <strong>Attempt {report.attempt} · {report.passed ? "Passed" : "Failed"}</strong>
            {report.failureType && <span> · {report.failureType}</span>}
            <p>{report.telemetrySummary}</p>
            {result.failureFrames?.[report.attempt] && (
              <img src={result.failureFrames[report.attempt]} alt={`Failure frame from attempt ${report.attempt}`}
                className="my-2 w-full max-w-lg border-2 border-red-700" />
            )}
            {result.repairFrames?.[report.attempt] && <figure>
              <img src={result.repairFrames[report.attempt]} alt={`After repair of attempt ${report.attempt}`}
                className="my-2 w-full max-w-lg border-2 border-green-700" />
              <figcaption>After repair · same camera and physics step</figcaption>
            </figure>}
            {patch && <p>Repair applied · {patch.description}</p>}
          </li>
        ))}
      </ol>
      <div className="border-t pt-2 text-sm">
        <strong>Editable Godot project on the API host</strong>
        <code className="block break-all select-all">{result.projectPath}</code>
      </div>
      {result.passed && (
        <div className="flex flex-wrap gap-4 text-sm">
          {(["html5", "godot"] as const).map(format => (
            <button key={format} type="button" className="underline" disabled={downloading !== null} onClick={() => download(format)}>
              {downloading === format ? "Preparing download…" : format === "html5" ? "Download HTML5 ZIP" : "Download editable Godot project ZIP"}
            </button>
          ))}
        </div>
      )}
      {result.passed && (
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label>Ad click-through URL
            <input type="url" placeholder="https://" value={clickUrl}
              onChange={event => setClickUrl(event.target.value)} className="block border border-black p-2" />
          </label>
          <button type="button" className="underline" disabled={downloading !== null || !clickUrl.startsWith("https://")} onClick={() => download("mraid")}>
            {downloading === "mraid" ? "Preparing ad…" : "Download MRAID ad ZIP"}
          </button>
        </div>
      )}
      {downloadError && <p role="alert" className="text-red-800">{downloadError}</p>}
      {publication ? (
        <div className="border-t pt-3">
          <a className="underline" href={publication.url} target="_blank" rel="noreferrer">Open playable game</a>
          <img src={publication.qrDataUrl} alt="Scan to play this game on your phone" width={160} height={160} />
          <a className="text-sm underline" href={publication.qrDataUrl} download="play-on-mobile.png">Download QR code</a>
        </div>
      ) : result.passed && (
        <button type="button" className="self-start border-2 border-black px-4 py-2 font-bold" disabled={publishing} onClick={() => publisher.publish(result)}>
          {publishing ? "Exporting and publishing…" : "Publish game to Cloudflare"}
        </button>
      )}
      {publishError && <p role="alert" className="text-red-800">{publishError}</p>}
    </section>
  );
}

export function LatestFactoryRun({ projectId, publisher }: { projectId: string } & PublishingProps) {
  const [result, setResult] = useState<FactoryRunResult | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    apiFetch<FactoryRunResult | null>(`/api/factory/projects/${encodeURIComponent(projectId)}/latest`, {
      signal: controller.signal,
    }).then(setResult).catch((err) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load factory run");
    });
    return () => controller.abort();
  }, [projectId]);
  if (error) return <p role="alert">Could not load the latest factory run. {error}</p>;
  return result ? <RunEvidence publisher={publisher} key={result.runId} result={result} /> : null;
}

interface FactoryModalProps extends PublishingProps {
  createProject: (request: CreateProjectRequest) => Promise<Project>;
  onClose: () => void;
  onManual: () => void;
  onComplete: (projectId: string) => void;
}

const THEMES = { cyberpunk: "Cyberpunk", dungeon: "Dungeon", space: "Space", brand_custom: "Custom brand" };
const fieldClass = "mt-1 w-full border-2 border-black bg-[#faf8ff] p-2 text-sm";

export function FactoryModal({ createProject, onClose, onManual, onComplete, publisher }: FactoryModalProps) {
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("platformer_2d");
  const [brandColor, setBrandColor] = useState("#899cef");
  const [theme, setTheme] = useState("cyberpunk");
  const [characterMode, setCharacterMode] = useState("default");
  const [characterFile, setCharacterFile] = useState<File | null>(null);
  const [characterPrompt, setCharacterPrompt] = useState("");
  const [injectDemoBug, setInjectDemoBug] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<FactoryRunResult | null>(null);
  const projectRef = useRef<Project | null>(null);
  const inFlight = useRef(false);
  const close = useCallback(() => {
    if (!inFlight.current) onClose();
  }, [onClose]);
  const ready = name.trim() && (characterMode === "default"
    || (characterMode === "upload" && characterFile !== null)
    || (characterMode === "prompt" && characterPrompt.trim()));
  async function run() {
    if (inFlight.current || !ready) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const characterInput: { characterImage?: string; characterPrompt?: string } = {};
      if (characterMode === "upload" && characterFile) {
        characterInput.characterImage = await prepareCharacterImage(characterFile);
      } else if (characterMode === "prompt") {
        characterInput.characterPrompt = characterPrompt.trim();
      }
      const project = projectRef.current ?? await createProject({
        name: name.trim(), engine: "godot", icon: "sports_esports",
        workflow: "playable-factory", workspacePath: null,
      });
      projectRef.current = project;
      const runResult = await apiFetch<FactoryRunResult>("/api/factory/runs", {
        method: "POST",
        body: JSON.stringify({ projectId: project.id, template, theme, brandColor: theme === "brand_custom" ? brandColor : undefined, injectDemoBug, ...characterInput }),
      }, 180_000);
      setResult(runResult);
      onComplete(project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not run Playable Factory");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal isOpen onClose={close} title="Playable Factory"
      onSubmit={result ? undefined : run} submitLabel={busy ? "Building and testing…" : "Build and verify"}
      submitDisabled={busy || !ready} cancelLabel={result ? "Done" : "Cancel"}>
      {result ? <RunEvidence publisher={publisher} key={result.runId} result={result} /> : (
        <div className="flex flex-col gap-4">
          <p>Build a Godot game and verify it with an automated playthrough.</p>
          <label className="font-bold">Project name
            <input className={fieldClass} maxLength={100} value={name} disabled={busy || !!projectRef.current}
              onChange={(event) => setName(event.target.value)} placeholder="Enter project name..." />
          </label>
          <label className="font-bold">Game template
            <select className={fieldClass} value={template} disabled={busy} onChange={event => setTemplate(event.target.value)}>
              <option value="platformer_2d">2D platformer</option>
              <option value="endless_runner">Endless runner</option>
            </select>
          </label>
          <label className="font-bold">Theme
            <select aria-label="Theme" className={fieldClass} value={theme} disabled={busy} onChange={(event) => setTheme(event.target.value)}>
              {Object.entries(THEMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
            {theme === "brand_custom" && <label>Brand accent color
              <input type="color" value={brandColor} aria-label="Brand accent color" disabled={busy}
                onChange={event => setBrandColor(event.target.value)} />
            </label>}
          <label className="font-bold">Player character
            <select aria-label="Player character" className={fieldClass} value={characterMode} disabled={busy} onChange={(event) => {
              setCharacterMode(event.target.value);
              setCharacterFile(null);
              setError("");
            }}>
              <option value="default">Use the preset character</option>
              <option value="upload">Upload an image</option>
              <option value="prompt">Generate from a description</option>
            </select>
          </label>
          {characterMode === "upload" && (
            <label className="text-sm">Character image (PNG or JPEG)
              <input className={fieldClass} type="file" accept="image/png,image/jpeg" disabled={busy}
                onChange={(event) => { setCharacterFile(event.target.files?.[0] ?? null); setError(""); }} />
              <span className="mt-1 block text-gray-600">Large photos are resized in your browser before upload.</span>
            </label>
          )}
          {characterMode === "prompt" && (
            <label className="text-sm">Character description
              <textarea className={fieldClass} rows={2} maxLength={500} value={characterPrompt} disabled={busy}
                onChange={(event) => setCharacterPrompt(event.target.value)}
                placeholder="A moon explorer in a yellow spacesuit" />
              <span className="mt-1 block text-gray-600">The configured image provider generates this character.</span>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={injectDemoBug} disabled={busy} onChange={(event) => setInjectDemoBug(event.target.checked)} />
            Demonstrate a failed test and automatic repair
          </label>
          {busy && <p role="status">Building the level and running Godot verification…</p>}
          {error && <p role="alert" className="text-red-800">{error}</p>}
          {!projectRef.current && !busy && <button className="self-start text-sm underline" onClick={onManual}>Set up a workspace manually</button>}
        </div>
      )}
    </Modal>
  );
}
