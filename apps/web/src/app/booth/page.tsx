"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { BoothState } from "@game-studio/types";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { prepareCharacterImage } from "@/lib/factory-character";
import { useBooth } from "@/hooks/useBooth";
import styles from "./booth.module.css";

const phases = {
  idle: "Waiting for a visitor", building: "Building and testing", publishing: "Publishing game",
  failed: "Run stopped", ready: "Verified playable · ready to play",
};

type Publication = NonNullable<BoothState["active"]>;
type VisitorReceipt = { requestId: string; publication?: Publication };
const receiptKey = "factory-booth-visitor";

function createRequestId() {
  // Booth tablets may use LAN HTTP, where crypto.randomUUID is unavailable.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

function saveReceipt(receipt: VisitorReceipt | null) {
  try {
    if (receipt) sessionStorage.setItem(receiptKey, JSON.stringify(receipt));
    else sessionStorage.removeItem(receiptKey);
  } catch { /* Storage may be disabled. */ }
}

export default function BoothPage() {
  const { state, accept, invalidate, connectionError } = useBooth();
  const [template, setTemplate] = useState("platformer_2d");
  const [characterMode, setCharacterMode] = useState("photo");
  const [characterPrompt, setCharacterPrompt] = useState("");
  const [brandColor, setBrandColor] = useState("#899cef");
  const [theme, setTheme] = useState("space");
  const [demo, setDemo] = useState(false);
  const [sending, setSending] = useState<"start" | "retry" | null>(null);
  const [receipt, setReceipt] = useState<VisitorReceipt | null>(null);
  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(receiptKey);
      if (stored) setReceipt(JSON.parse(stored));
    } catch { /* A fresh station can still submit without storage. */ }
  }, []);
  const [error, setError] = useState("");
  const [retryError, setRetryError] = useState("");
  const [lookupErrorId, setLookupErrorId] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const busy = !!sending || state?.phase === "building" || state?.phase === "publishing";
  const locked = busy || !state || !!connectionError;
  const active = state?.active;
  useEffect(() => {
    if (!receipt || !active || active.requestId !== receipt.requestId || receipt.publication?.runId === active.runId) return;
    setReceipt({ ...receipt, publication: active });
  }, [active, receipt]);
  const publication = receipt?.publication;
  useEffect(() => {
    if (receipt?.publication) saveReceipt(receipt);
  }, [receipt]);

  const missingRequestId = receipt && !publication && !sending && state && !connectionError
    && state.requestId !== receipt.requestId && active?.requestId !== receipt.requestId ? receipt.requestId : undefined;
  const activeRunId = active?.runId;
  useEffect(() => {
    if (!missingRequestId) return;
    const controller = new AbortController();
    const requestId = missingRequestId;
    async function recoverPublication() {
      try {
        const found = await apiFetch<Publication | null>(`/api/factory/booth/publications/${requestId}`, {
          signal: controller.signal, cache: "no-store",
        }, 5_000);
        if (controller.signal.aborted) return;
        setLookupErrorId("");
        if (found?.requestId === requestId) {
          setReceipt(current => current?.requestId === requestId ? { ...current, publication: found } : current);
        }
      } catch {
        if (!controller.signal.aborted) setLookupErrorId(requestId);
      }
    }
    void recoverPublication();
    return () => controller.abort();
  }, [missingRequestId, activeRunId]);

  const clearedRequestId = useRef<string | undefined>(undefined);
  const acceptedRequestId = receipt && (state?.requestId === receipt.requestId || publication?.requestId === receipt.requestId)
    ? receipt.requestId : undefined;
  useEffect(() => {
    if (!acceptedRequestId || clearedRequestId.current === acceptedRequestId) return;
    clearedRequestId.current = acceptedRequestId;
    setError("");
    if (fileInput.current) fileInput.current.value = "";
    setCharacterPrompt("");
    setCharacterMode("photo");
    setDemo(false);
  }, [acceptedRequestId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || locked) return;
    submitting.current = true;
    setSending("start");
    setReceipt(null);
    saveReceipt(null);
    setRetryError("");
    setError("");
    try {
      const file = fileInput.current?.files?.[0];
      const characterImage = file ? await prepareCharacterImage(file) : undefined;
      const requestId = createRequestId();
      const nextReceipt = { requestId };
      setReceipt(nextReceipt);
      saveReceipt(nextReceipt);
      const result = await apiFetch<BoothState>("/api/factory/booth/runs", {
        method: "POST", body: JSON.stringify({ requestId, template, theme, brandColor: theme === "brand_custom" ? brandColor : undefined, injectDemoBug: demo, characterImage,
          characterPrompt: characterMode === "prompt" ? characterPrompt.trim() : undefined, share: true }),
      });
      accept(result);
    } catch (err) {
      invalidate();
      setError(err instanceof Error ? err.message : "Could not start this run.");
    } finally {
      submitting.current = false;
      setSending(null);
    }
  }

  async function retryPublication() {
    if (submitting.current || locked || !state?.pendingRunId) return;
    submitting.current = true;
    setSending("retry");
    setRetryError("");
    try {
      const result = await apiFetch<BoothState>("/api/factory/booth/retry", {
        method: "POST", body: JSON.stringify({ runId: state.pendingRunId }),
      });
      accept(result);
    } catch (err) {
      invalidate();
      setRetryError(err instanceof Error ? err.message : "Could not retry publication.");
    } finally {
      submitting.current = false;
      setSending(null);
    }
  }

  return <main className={styles.booth}>
    <nav className={styles.bar} aria-label="Booth navigation">
      <Link href="/dashboard">← Studio</Link>
      <a href="/arena" target="studio-game-arena">Open arena display ↗</a>
    </nav>
    <div className={styles.content}>
      <header className={styles.heading}><h1>Playable Factory<span>.</span></h1><p>Choose your game and character, then play on the arena screen.</p></header>
      <div className={styles.columns}>
        <form onSubmit={submit} className={styles.panel}>
          <h2>Visitor station</h2>
          <fieldset disabled={locked} className={styles.fields}>
            <legend className="sr-only">Customize your game</legend>
            <label className={styles.choice}>Game template
              <select value={template} onChange={event => setTemplate(event.target.value)}>
                <option value="platformer_2d">2D platformer</option>
                <option value="endless_runner">Endless runner</option>
              </select>
            </label>
            <fieldset><legend>World theme</legend>
              <div className={styles.themes}>
                {["space", "cyberpunk", "dungeon", "brand_custom"].map(value => <label key={value}>
                  <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => setTheme(value)} />
                  {value === "brand_custom" ? "Custom brand" : value}
                </label>)}
              </div>
            </fieldset>
            {theme === "brand_custom" && <label>Brand accent color
              <input type="color" value={brandColor} aria-label="Brand accent color" disabled={busy}
                onChange={event => setBrandColor(event.target.value)} />
            </label>}
            <label className={styles.choice}>Player character
              <select value={characterMode} onChange={event => { setCharacterMode(event.target.value); setError(""); }}>
                <option value="photo">Use the preset or upload artwork</option>
                <option value="selfie">Take a selfie</option>
                <option value="prompt">Generate from a description</option>
              </select>
            </label>
            {characterMode === "prompt" ? (
              <label className={styles.choice}>Character description
                <textarea required maxLength={500} rows={2} value={characterPrompt}
                  onChange={event => setCharacterPrompt(event.target.value)} placeholder="A fox in a silver flight suit" />
              </label>
            ) : (
              <label className={styles.upload}>
                {characterMode === "selfie" ? "Selfie" : "Character photo or logo"}
                <small>{characterMode === "selfie" ? " · use your front camera" : " · optional PNG or JPEG"}</small>
                <input key={characterMode} type="file" ref={fileInput} required={characterMode === "selfie"}
                  capture={characterMode === "selfie" ? "user" : undefined} accept="image/png,image/jpeg" />
              </label>
            )}
            <label className={styles.demo}><input type="checkbox" checked={demo} onChange={event => setDemo(event.target.checked)} /> Inject a deliberate demo fault to show automatic repair</label>
            <p className={styles.disclosure} id="public-share">Your game will be public. If you upload a photo, anyone with the link can see the character made from it.</p>
            <button className={styles.build} aria-describedby="public-share" type="submit" disabled={characterMode === "prompt" && !characterPrompt.trim()}>Build and share my game</button>
          </fieldset>
          {publication && <div className={styles.share}>
            <img src={publication.qrDataUrl} alt="Scan to play this game" width={144} height={144} />
            <div><h3>Take your game with you</h3><a href={publication.url} target="_blank" rel="noreferrer">Open playable game ↗</a></div>
          </div>}
          {lookupErrorId && lookupErrorId === missingRequestId && <p role="alert" className={styles.error}>Could not retrieve your published game. Reload to try again.</p>}
          {error && <p role="alert" className={styles.error}>{error}</p>}
        </form>
        <section className={styles.monitor} aria-labelledby="shared-booth-build">
          <h2 id="shared-booth-build">Shared booth build</h2>
          <p role="status" className={styles.phase}>{sending === "start" ? "Starting build…" : sending === "retry" ? "Retrying publication…" : state ? phases[state.phase] : "Connecting…"}</p>
          {connectionError && <p role="status">{connectionError}</p>}
          {state?.demo && <p className={styles.notice}>Demo mode · deliberate fault enabled</p>}
          {state?.error && <p role="alert" className={styles.error}>{state.error}</p>}
          {!sending && state && <ol className={styles.log}>{state.attempts.map(({ report, patch }) => <li key={report.attempt} data-outcome={report.passed ? "passed" : "failed"}>
            <strong>Attempt {report.attempt} · {report.passed ? "Passed" : "Failed"}</strong>
            {report.failureType && <p>{report.failureType}</p>}
            <p>{report.telemetrySummary}</p>
            {state.failureFrames[report.attempt] && <figure>
              <img src={state.failureFrames[report.attempt]} alt={`Failure frame from attempt ${report.attempt}`} />
              <figcaption>Captured failure frame · attempt {report.attempt}</figcaption>
            </figure>}
            {state.repairFrames?.[report.attempt] && <figure className={styles.comparison}>
              <img src={state.repairFrames[report.attempt]} alt={`After repair of attempt ${report.attempt}`} />
              <figcaption>After repair · same camera and physics step</figcaption>
            </figure>}
            {patch && <p className={styles.patch}>Repair · {patch.description}</p>}
          </li>)}</ol>}
          {retryError && <p role="alert" className={styles.error}>{retryError}</p>}
          {state?.phase === "failed" && state.pendingRunId && <button type="button" className={styles.build} disabled={locked} onClick={retryPublication}>Retry publishing this booth game</button>}
        </section>
      </div>
    </div>
  </main>;
}
