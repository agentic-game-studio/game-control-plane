"use client";

import { useRef, useState, type FormEvent } from "react";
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

export default function BoothPage() {
  const { state, accept, invalidate, connectionError } = useBooth();
  const [theme, setTheme] = useState("space");
  const [demo, setDemo] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const busy = sending || state?.phase === "building" || state?.phase === "publishing";
  const locked = busy || !state || !!connectionError;
  const publication = !sending && !connectionError && state?.phase === "ready" ? state.active : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || locked) return;
    submitting.current = true;
    setSending(true);
    setError("");
    try {
      const file = fileInput.current?.files?.[0];
      const characterImage = file ? await prepareCharacterImage(file) : undefined;
      const result = await apiFetch<BoothState>("/api/factory/booth/runs", {
        method: "POST", body: JSON.stringify({ theme, injectDemoBug: demo, characterImage, share: true }),
      });
      accept(result);
      if (fileInput.current) fileInput.current.value = "";
      setDemo(false);
    } catch (err) {
      invalidate();
      setError(err instanceof Error ? err.message : "Could not start this run.");
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  return <main className={styles.booth}>
    <nav className={styles.bar} aria-label="Booth navigation">
      <Link href="/dashboard">← Studio</Link>
      <a href="/arena" target="studio-game-arena">Open arena display ↗</a>
    </nav>
    <div className={styles.content}>
      <header className={styles.heading}><h1>Playable Factory<span>.</span></h1><p>Choose a world. Build a platformer. Play it on the arena screen.</p></header>
      <div className={styles.columns}>
        <form onSubmit={submit} className={styles.panel}>
          <h2>Visitor station</h2>
          <fieldset disabled={locked} className={styles.fields}>
            <legend className="sr-only">Customize your game</legend>
            <fieldset><legend>World theme</legend>
              <div className={styles.themes}>
                {["space", "cyberpunk", "dungeon", "brand_custom"].map(value => <label key={value}>
                  <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => setTheme(value)} />
                  {value === "brand_custom" ? "Custom brand" : value}
                </label>)}
              </div>
            </fieldset>
            <label className={styles.upload}>Character photo <small>optional · PNG or JPEG</small>
              <input type="file" ref={fileInput} accept="image/png,image/jpeg" />
            </label>
            <label className={styles.demo}><input type="checkbox" checked={demo} onChange={event => setDemo(event.target.checked)} /> Inject a deliberate demo fault to show automatic repair</label>
            <p className={styles.disclosure} id="public-share">Your game will be public. If you upload a photo, anyone with the link can see the character made from it.</p>
            <button className={styles.build} aria-describedby="public-share" type="submit">Build and share my game</button>
          </fieldset>
          {error && <p role="alert" className={styles.error}>{error}</p>}
        </form>
        <section className={styles.monitor} aria-label="Live build">
          <h2>Live build</h2>
          <p role="status" className={styles.phase}>{sending ? "Starting build…" : state ? phases[state.phase] : "Connecting…"}</p>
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
            {patch && <p className={styles.patch}>Repair · {patch.description}</p>}
          </li>)}</ol>}
          {publication && <div className={styles.share}>
            <img src={publication.qrDataUrl} alt="Scan to play this game" width={144} height={144} />
            <div><h3>Take your game with you</h3><a href={publication.url} target="_blank" rel="noreferrer">Open playable game ↗</a></div>
          </div>}
        </section>
      </div>
    </div>
  </main>;
}
