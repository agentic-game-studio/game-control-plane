"use client";

import { useBooth } from "@/hooks/useBooth";
import styles from "../booth/booth.module.css";

export default function ArenaPage() {
  const { state, connectionError } = useBooth();
  const active = state?.active;
  return <main className={styles.arena}>
    <header className={styles.arenaBar}><h1>Factory Arena<span>.</span></h1>
      <p role="status">{connectionError || (active ? "Now playing" : "On standby")}</p>
    </header>
    {active ? <div className={styles.stage}>
      <iframe key={active.runId} title="Playable arena game" src={active.url}
        allow="autoplay; fullscreen; gamepad" allowFullScreen tabIndex={0}
        onLoad={event => event.currentTarget.contentWindow?.focus()} />
      <aside className={styles.arenaShare}>
        <p>Click the game to focus. Press A to jump or replay. In the platformer, move with the left stick or D-pad. The endless runner moves automatically.</p>
        <img src={active.qrDataUrl} alt="Scan to play the game on this screen" width={128} height={128} />
        <a href={active.url} target="_blank" rel="noreferrer">Play on your phone ↗</a>
      </aside>
    </div> : <div className={styles.standby}><h2>Waiting for the first game<span>.</span></h2>
      <p>Build and share a game at the visitor station to play it here.</p></div>}
  </main>;
}
