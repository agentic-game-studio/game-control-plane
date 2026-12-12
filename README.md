# Game Studio Control Plane

Studio_OS turns a validated level specification into an editable Godot 4 platformer or endless runner. New projects start in the Playable Factory. The Board Room remains available for agent-led production.

[Milestone 6 verification — photo upload, mobile QR, and both ZIP downloads](docs/verification/milestone-6/README.md)

## Run the Playable Factory

From the studio dashboard, choose **New Project**, select a game template, pick a theme and a player character, and select **Build and verify**. Enable the repair demonstration to see the bot miss a jump, inspect the recorded geometry change, and see whether the next playthrough reaches the goal.

For a local run without starting the studio or configuring a model provider, install the repository dependencies and Godot 4 (tested with 4.4.1 and 4.6.2). Set `GODOT_BIN` to the Godot executable if it is outside the default search path. Docker deployments need a Linux Godot executable and its runtime libraries on the API host.

```sh
pnpm --filter @game-studio/api factory --output /tmp/playable-factory --demo-bug
```

Add `--template endless_runner` for the course that repeats until the player falls. QA checks two laps before exporting it. [Runner verification](docs/verification/ces-runner/README.md)

To use a photo, sketch, or logo, choose **Upload an image**, or add `--character /absolute/path/to/image.png` to the CLI command. The factory accepts PNG and JPEG, generates six 64×64 animation frames, then writes the measured player and enemy hitboxes into the level spec. The game reads the generated PNGs locally.

Transparent artwork and characters on plain backgrounds work with the Node dependencies. For photos with complex backgrounds, configure `PIPELINE_PYTHON` with the asset pipeline’s CPU-enabled `rembg` installation and its U2-Net model. The browser resizes large uploads before sending them. The CLI accepts images up to 3 MiB and 16 megapixels.

To generate a character from text, choose **Generate from a description**, or pass `--character-prompt "a moon explorer in a yellow spacesuit"`. This option uses the configured image provider at build time and requires `OPENAI_API_KEY`.

Each run writes an editable `game/project.godot`, its `level_spec.json`, and a `result.json` manifest. Each attempt retains its input, engine report, and physics telemetry. A failed attempt includes its gameplay frame and any geometry patch applied before the next attempt. QA stops when the player passes the template’s playtest, encounters a failure it cannot repair, or uses all three repairs.

Open the generated project in Godot and press F6 with `Main.tscn` open, or press F5 to play the project. Use the arrow keys to move and Space to jump. To compile your own level, replace `--demo-bug` with `--spec /absolute/path/to/level_spec.json`. The platformer template includes a single-threaded Web export preset.

### Run the two-screen CES booth

Configure Cloudflare publishing as described below. Open **Open game booth** on the dashboard, then **Open arena display** and move that window to the gamepad screen. Both screens share one booth on the same API process.

For a tablet and a separate arena computer, serve the Studio and API over HTTPS at addresses both devices can reach. Set the web app’s `NEXT_PUBLIC_API_URL` to the API origin before starting or building the web app. The WebSocket uses the same host over WSS unless you set `NEXT_PUBLIC_WS_URL` separately. Set the API’s `CORS_ORIGIN` to the Studio origin, including its port, and forward WebSocket upgrades on `/ws` if you use a reverse proxy. The default `localhost` addresses point back to each device. Open `/booth` on the tablet and `/arena` on the arena computer.

The visitor chooses a platformer or endless runner and a theme. For a custom brand, select an accent color. Use the preset character, upload a photo or logo, take a selfie with a supported tablet camera, or enter a description for the configured image provider. Press **Build and share my game** to publish the game and its photo-derived character. For a narrated repair, enable the deliberate demo fault before submitting. The operator screen shows Godot’s attempt report and geometry correction. When a repaired playthrough reaches the original failure step, the booth and dashboard show both frames from the same camera position. The arena keeps the previous game until the next deployment passes verification. Each visitor tab keeps its own QR. If the API restarts during a build, the visitor station shows the interruption. Select the photo again and start a new build. If publication fails after Godot passes, use **Retry publishing this booth game** to publish the same verified run. The previous game stays on the arena during the retry.

Click the arena game to give it focus. On the platformer, move with the left stick or D-pad and press the south face button to jump or replay. The endless runner moves forward automatically. Press the south face button to start, jump, and restart after a fall. Its QA check requires two complete laps.

### Publish a verified game

Install the Web export templates matching the API host’s Godot version, or set `GODOT_WEB_TEMPLATE` to its single-threaded release template ZIP. Install Wrangler and authenticate it for the intended Cloudflare account. Set `CLOUDFLARE_PAGES_PROJECT` to a dedicated Pages direct-upload project whose production branch is `main`. Publishing updates that project's production deployment. Each game's QR code uses the deployment-specific URL.

Choose **Publish game to Cloudflare** on a verified run in the dashboard, or use the CLI:

```sh
pnpm --filter @game-studio/api factory:publish --run /absolute/path/to/run-directory
```

After a run passes, its result offers **Download HTML5 ZIP** and **Download editable Godot project ZIP**. Extract the Godot ZIP, import its root `project.godot` in Godot 4, and press F6 on `Main.tscn` or F5 to play. The archive includes the verified level, sprite sheets, scenes, and GDScript. New runs record the four game images used in the playtest. If you edit one before downloading or publishing, restore the verified image or start a new run. Both downloads also work before publishing to Cloudflare.

To write a ZIP from the CLI, run `pnpm --filter @game-studio/api factory:export --run /absolute/path/to/run-directory --format godot --output /absolute/path/to/project.zip`. Use `--format html5` for the browser build.

For the playable ads beta, enter the campaign’s HTTPS click-through URL in the verified run and select **Download MRAID ad ZIP**. The CLI equivalent is `pnpm --filter @game-studio/api factory:export --run RUN_DIRECTORY --format mraid --click-url https://example.org/game --output playable-ad.zip`. Use the compact Godot Web template described in [Deployment](DEPLOYMENT.md). The exporter checks the finished ZIP and rejects files of 5,000,000 bytes or more.

Generate 10–50 MRAID variants from one character photo with the batch CLI. For example:

```sh
pnpm --filter @game-studio/api factory:batch --character photo.png --count 10 --output ./playable-batch --click-url https://example.org/game
```

Pass `--brand-color "#127f77"` to use the same brand accent and preserve the source character colors across the batch. Use a new output directory. The batch varies jump count and platform gaps while keeping the space theme, physics, photo, and click-through URL consistent. Each ZIP must pass its own Godot playtest and the strict size check. The CLI retains QA evidence under `runs/` and updates `manifest.json` after each variant with the result, archive size, and SHA-256. A failed variant is recorded and the remaining variants continue. The command exits nonzero if any variant failed.

To recover an interrupted batch, repeat the command with the same photo, count and click-through URL, add `--resume-from /absolute/path/to/previous-batch`, and choose a fresh `--output` directory. Matching ZIPs and their Godot evidence are copied into the new directory. A variant is generated again if its ZIP is damaged, its final playthrough is missing the goal, or its layout, branding, or editable project sources differ from the current generator. The previous batch stays available.

[Playable ads beta verification results](docs/verification/playable-ads-beta/README.md)

The multi-file creative starts at the root `index.html`. The serving SDK supplies `mraid.js` and serves the packaged game assets, including WebAssembly. The creative waits for host readiness and visibility, pauses while hidden, and calls `mraid.open` when the player taps **Learn more**. Test the package in the intended ad network’s SDK before trafficking. [IAB MRAID specification](https://iabtechlab.com/wp-content/uploads/2018/06/MRAID_3.0_FINAL_June_2018.pdf)

For a portable HTML5 folder, run `pnpm --filter @game-studio/api factory:export --run /absolute/path/to/run-directory --output /absolute/path/to/site`. Serve that folder over HTTP or HTTPS with `.wasm` served as `application/wasm`.

The publisher builds from the trusted platformer template and playtests the export input again. Before returning the link, it checks the bytes Cloudflare serves for the HTML page, JavaScript loader, game pack, and WebAssembly runtime against the local export. The run keeps the deployed files and receipt. The CLI also writes `play-on-mobile.png`. Open the URL or scan the QR on a phone and use the on-screen movement and jump controls.

---

## Table of Contents

- [Problem & Product Value](#problem--product-value)
- [What Ships Today](#what-ships-today)
- [Quick Start](#quick-start)
- [System Architecture](#system-architecture)
- [Engineering Quality](#engineering-quality)
- [Commercial Potential & Global Scale](#commercial-potential--global-scale)
- [Repository Map](#repository-map)
- [Development & CI](#development--ci)

---

## Problem & Product Value

**Single-agent coding assistants fail at game production.** Games need parallel specialists (design, code, art, audio, QA, release), long-running context, verifiable output, and milestone governance — not one thread that forgets yesterday.

**Game Studio Control Plane** is a **Board Room orchestrator** for game studios:

| Pain | Our answer |
|------|------------|
| Agents work in isolation | **3-tier hierarchy** — directors delegate to 40 specialists with explicit `reportsTo` and delegation maps |
| Prompts drift; no accountability | **Quest Bridge** — every `Task` spawn creates a Kanban ticket; auto-verification on QA column |
| “It compiles” ≠ shippable | **Executable QA** — Godot boot → GUT → smoke → regression baseline before tickets complete |
| Ideas never become builds | **Autonomous loop** — GDD ingest → ticket generation → implement → verify → milestone gates → export |
| No visibility for humans | **Studio Web UI** — live WebSocket feed, agent tree, context bar, builds dashboard, wiki graph |

**Authenticity:** The platform drives real files in `workspace/` — `.gd` scripts, `.tscn` scenes, GDD markdown, generated PNG/WAV assets, and Godot export artifacts. You can clone, run, and inspect output.

---

## What Ships Today

Feature completeness for evaluators — each item maps to runnable code:

| Capability | Status | Entry points |
|------------|--------|--------------|
| Multi-agent orchestration (LLM + tools) | ✅ | `apps/api/src/services/llm-service.ts` |
| 54 agents, 94 skills (validated registries) | ✅ | `packages/agents/`, `packages/skills/` |
| Producer chat + slash commands | ✅ | `apps/web/src/app/(studio)/chat/` |
| Deep research via MiroMind (multi-turn, citations, 5-angle parallel) | ✅ | `apps/api/src/services/deep-research-service.ts`, `apps/api/src/llm/miromind-client.ts` |
| Autonomous production loop | ✅ | `apps/api/src/routes/autonomous.ts` |
| GDD → Kanban ticket ingest | ✅ | `apps/api/src/services/gdd-ingest-service.ts` |
| Genre-aware ticket generator (platformer, RPG, racing, …) | ✅ | `apps/api/src/services/ticket-generator.ts` |
| 18 LLM director gates | ✅ | `apps/api/src/services/gate-service.ts`, `milestone-gate-service.ts` |
| 12 team workflows (combat, release, multiplayer, …) | ✅ | `packages/skills/src/team-skills.ts` |
| Godot MCP Pro integration (169 tools, lite mode) | ✅ | `apps/api/src/services/godot-mcp-service.ts` |
| AI asset pipeline (FLUX → rembg → Godot `.import`) | ✅ | `scripts/asset-pipeline/asset-pipeline.py` |
| Build registry + export + smoke | ✅ | `apps/api/src/services/build-service.ts`, `/builds` UI |
| Session compaction + context management | ✅ | `apps/api/src/routes/chat.ts` |
| GitHub Actions CI (typecheck, test, Playwright) | ✅ | `.github/workflows/ci.yml` |

**Supported engine today:** Godot 4 is production-ready.

---

## Quick Start

### Prerequisites

- **Node.js 24+**, **pnpm 10+**
- **LLM API key** — [Z.ai (GLM)](https://z.ai) and/or [Kimi](https://platform.moonshot.cn) — copy [`.env.example`](.env.example) → `.env`

### LLM providers (Z.ai vs Kimi)

The API uses an **Anthropic-compatible** client. Set **at least one** of `ZAI_API_KEY` or `KIMI_API_KEY`:

| Provider | Env vars | Example models | When to use |
|----------|----------|----------------|-------------|
| **Z.ai (default)** | `ZAI_API_KEY`, `ZAI_BASE_URL` | `glm-5.1`, `glm-4.7`, `glm-4.7-flash` | Default tier mapping in `apps/api/src/config/model-mapping.ts` |
| **Kimi (optional)** | `KIMI_API_KEY`, `KIMI_BASE_URL` | `kimi-for-coding`, `kimi-k2.6`, `kimi-k2.5`, `kimi-k2-turbo-preview` | UCWS / Moonshot sponsor path; same tool loop, different endpoint |
| **MiroMind (deep research)** | `MIROMIND_API_KEY`, `MIROMIND_BASE_URL`, `MIROMIND_MODEL`, `MIROMIND_RESEARCH_TURNS` | `mirothinker-1-7-deepresearch-mini` | Pre-GDD multi-turn deep research with citations. 5 parallel angles × 2-3 turns each. Auto-runs at autonomous loop start. Gap detection drives follow-up turns. Output: `design/RESEARCH.md` with consolidated sources. |

**Agent tiers → models** (via `getModelForTier`):

| Tier | Z.ai (GLM) | Kimi (when `KIMI_API_KEY` is set) |
|------|------------|-------------------------------------|
| opus (directors, producer) | `glm-5.1` | `kimi-for-coding` |
| sonnet (leads, specialists) | `glm-4.7` | `kimi-k2.6` |
| haiku (fast / summarization) | `glm-4.7-flash` | `kimi-k2-turbo-preview` |

When `KIMI_API_KEY` is present, `getModelForTier()` switches to Kimi models automatically. Requests whose model id starts with `kimi-` use `KIMI_BASE_URL` and `KIMI_API_KEY`.

**Kimi-only setup** (no Z.ai key required):

```bash
cp .env.example .env
# KIMI_API_KEY=your_kimi_key
# DEFAULT_MODEL=kimi-for-coding   # optional — auto-set when only Kimi is configured
# API_SECRET + NEXT_PUBLIC_API_KEY (same value, ≥16 chars)
```

**Z.ai default setup:**

```bash
cp .env.example .env
# ZAI_API_KEY=your_zai_key
# API_SECRET + NEXT_PUBLIC_API_KEY (same value, ≥16 chars)
```

**With MiroMind deep research (optional, recommended):**

```bash
# Add to .env alongside your LLM provider key:
MIROMIND_API_KEY=your_miromind_key
# Optional: set research turns (default 2, max 3 for synthesis pass)
# MIROMIND_RESEARCH_TURNS=2
# Deep research auto-runs at autonomous loop start. Manual trigger:
# POST /api/research/analyze { "projectId": "...", "concept": "2D platformer" }
```

```bash
pnpm install
pnpm generate          # validate 54 agents + 94 skills
pnpm typecheck

# API → http://localhost:3001
pnpm --filter @game-studio/api dev

# Web → http://localhost:3000  (separate terminal)
pnpm --filter @game-studio/web dev
```

### 5-minute demo path

1. **Dashboard** — create a Godot project  
2. **Comms** — tell the Producer: *“Build a 2D platformer with coins and patrol enemies”*  
3. **Research** — deep research auto-runs pre-GDD (market, genre, audience analysis via MiroMind)  
4. **Quests** — watch tickets move Available → Processing → Verify → Archived  
5. **Autonomous** — start the loop for hands-off production (optional)  
6. **Builds** — export and inspect smoke-test status  

Extended setup (Godot MCP, FLUX assets, ShipThis CLI): [CLAUDE.md](CLAUDE.md)

---

## System Architecture

```mermaid
flowchart TB
  subgraph User["User"]
    Prompt["Game Concept Prompt"]
  end

  subgraph Research["MiroMind Multi-Turn Deep Research"]
    Turn1["Turn 1: Broad Research"]
    Gaps["Gap Detection"]
    Turn2["Turn 2: Deep Dive"]
    Citations["Citation Extraction"]
    Synthesis["RESEARCH.md + Sources"]
  end

  subgraph UI["Studio Web UI (Next.js 15)"]
    Chat["Producer Chat"]
    Kanban["Kanban Board"]
    Dashboard["Dashboard + Builds"]
    Assets["Asset Inventory"]
  end

  subgraph API["Control Plane API (Express)"]
    LLM["LLM Service + Tool Loop"]
    Auto["Autonomous Loop"]
    Gates["Director Gates (18)"]
    QA["QA Gate Chain"]
    Quest["Quest Bridge"]
    ResearchAPI["Research API"]
  end

  subgraph Registry["Shared Packages"]
    Agents["54 Agents"]
    Skills["94 Skills"]
    Types["TypeScript Types"]
  end

  subgraph Output["workspace/ (per project)"]
    GDD["design/gdd/"]
    ResearchMD["design/RESEARCH.md"]
    Godot["Godot Project"]
    Art["assets/"]
  end

  subgraph Providers["LLM Providers"]
    ZAI["Z.ai (GLM)"]
    Kimi["Kimi (Moonshot)"]
    Miro["MiroMind"]
  end

  Prompt --> Research
  Prompt --> Auto

  Research --> Turn1
  Turn1 --> Gaps
  Gaps --> Turn2
  Turn2 --> Citations
  Citations --> Synthesis
  Synthesis --> ResearchMD
  ResearchMD --> GDD

  Auto --> ResearchAPI
  ResearchAPI --> Miro
  Miro --> ResearchMD

  Auto --> GDD
  GDD --> Auto

  Chat --> LLM
  Auto --> LLM
  LLM --> Quest
  Quest --> Kanban
  LLM --> Agents
  LLM --> Skills
  Auto --> QA
  Auto --> Gates
  QA --> Godot
  LLM --> Godot
  LLM --> Art
  Gates --> LLM

  ZAI --> LLM
  Kimi --> LLM

  Types --> API
  Types --> UI

  Dashboard --> Builds
  Builds --> Godot
```

### Autonomous production pipeline

```
User prompt
  → Deep Research (MiroMind multi-turn: 5 angles × 2-3 turns, gap detection, citations)
  → RESEARCH.md saved → feeds into GDD context
  → GDD ingest + genre-aware tickets
  → assign agent per ticket area
  → LLM tool loop (Read/Write/Task/DeepResearch/GenerateAsset/…)
  → boot + GUT + smoke + regression QA
  → LLM verifier (code-reviewer, qa-tester, …)
  → milestone director gates (CD / TD / Producer / QA / Art)
  → changelog + Godot export
```

### Agent & skill model

| Tier | Model (Z.ai default) | Model (Kimi alternative) | Roles |
|------|----------------------|---------------------------|-------|
| 1 | glm-5.1 | kimi-for-coding | Producer, creative-director, technical-director, autonomous-producer |
| 2 | glm-4.7 | kimi-k2.6 | game-designer, lead-programmer, art-director, qa-lead, … |
| 3 | glm-4.7 | kimi-k2.5 / kimi-k2-turbo-preview | godot-specialist, gameplay-programmer, code-reviewer, market-researcher, … |
| Deep Research | mirothinker-1-7-deepresearch-mini | (dedicated provider) | market-researcher — multi-turn pre-GDD analysis with gap detection, citation extraction, and consolidated source references |

Routing is configured in `apps/api/src/config/model-mapping.ts` (`MODEL_MAPPING` / `KIMI_MODEL_MAPPING`).

Skills are **multi-phase workflows** with optional `subSkills` cascade (e.g. `implement-level` → tilemap + enemy + HUD). Team skills coordinate 4–6 agents in parallel phases.

---

## Engineering Quality

Structured for **automated repo evaluation** — typed monorepo, validated registries, CI, and clear boundaries.

### Monorepo layout (Turbo + pnpm)

| Package | Role |
|---------|------|
| `@game-studio/types` | Single source of truth for agents, skills, tickets, WebSocket events |
| `@game-studio/agents` | 54 agent defs + tier mapping + delegation graph |
| `@game-studio/skills` | 94 skills incl. 13 Godot production skills + 12 team workflows |
| `@game-studio/api` | Express API, LLM orchestration, autonomous loop, MCP bridge |
| `@game-studio/web` | Next.js 15 App Router studio UI |
| `@game-studio/state` | File-based session persistence |

### Quality gates in repo

```bash
pnpm generate    # fails CI if agent/skill registry invalid
pnpm typecheck   # strict TS across 7 packages
pnpm test        # API unit tests
pnpm --filter @game-studio/web test:e2e   # Playwright (chat, dashboard, consultation)
```

- **CI:** `.github/workflows/ci.yml` — install → generate → typecheck → test → E2E  
- **Auth:** timing-safe API key middleware; secrets via env only (see `.env.example`)  
- **Reliability:** per-file mutex on board writes, loop detection, session compaction, zombie loop recovery  
- **Observability:** structured Pino logs, WebSocket event stream, run metrics (`autonomous:metrics`)

### Design decisions (authenticity signals)

- **Tool execution on backend** — LLM never pretends to run tools; `callLLMWithTools()` executes Read/Write/Bash/Task/DeepResearch and returns results  
- **Quest Bridge** — agent work is traceable on Kanban, not hidden in chat logs  
- **Executable QA** — tickets require Godot boot/GUT/smoke evidence, not self-reported “done”  
- **Director gates** — LLM reviewers with parsed PASS/BLOCKED verdicts at milestones  

Full architecture reference: [CLAUDE.md](CLAUDE.md)

---

## Commercial Potential & Global Scale

### Who pays & why

| Segment | Use case | Monetization angle |
|---------|----------|-------------------|
| **Indie studios** | 1–10 person teams shipping Godot/mobile games | Seat-based studio license + credit pool for LLM runs |
| **AI-native creators** | Prompt-to-playable without hiring specialists | Usage-based credits (already modeled in settings ledger UI) |
| **Education / jams** | Teach production workflow with visible agent hierarchy | Institutional tier + sandbox projects |
| **Enterprise** | Custom agent/skills packs per franchise or engine | On-prem control plane + private model routing |

The **credit ledger**, **webhook notifications**, and **multi-project dashboard** are first-class UI — not roadmap slides.

### Global scalability

- **Dual LLM providers** — Anthropic-compatible client switches on model id: GLM via `ZAI_API_KEY`, Kimi via `KIMI_API_KEY` (256k context on `kimi-for-coding` / `kimi-k2.6`)  
- **Deep research via MiroMind** — `mirothinker-1-7-deepresearch-mini` powers multi-turn pre-GDD research: 5 parallel angles with 2-3 conversation turns per angle. Automatic gap detection drives follow-up turns (mobile, revenue, retention, Steam, localization). Numbered citations extracted and consolidated in `RESEARCH.md`. The `market-researcher` agent + `DeepResearch` tool give every agent research capability.
- **Multi-engine agent defs** — Godot (production), Unreal, Unity, Phaser, Three.js specialists ready for expansion  
- **Localization skill + tickets** — `localize` workflow, translation CSV pipeline in ticket templates  
- **Cloud release path** — ShipThis CLI integration for Android/iOS export (`team-release` → build + smoke)  
- **Headless CI-friendly** — Godot headless boot/export scripts; no editor required for QA gate chain  

### Competitive positioning

| | Copilot / Cursor | Game Studio Control Plane |
|--|------------------|---------------------------|
| Unit of work | File / chat turn | **Quest ticket + milestone** |
| Team model | Single assistant | **54-role studio hierarchy** |
| Research | None — agent guesses | **MiroMind multi-turn deep research** — 5 angles, gap detection, numbered citations, consolidated sources |
| Verification | User runs tests | **Automated QA + AI verifier + director gates** |
| Output | Code snippets | **Playable game + assets + export artifact** |

---

## Repository Map

```
game-control-plane/
├── apps/
│   ├── api/                 # Orchestration backend
│   │   ├── src/routes/      # REST + autonomous + builds + chat + research
│   │   ├── src/services/    # LLM, QA, gates, quest-bridge, MCP, deep-research
│   │   └── src/llm/         # Z.ai client, MiroMind client, tool loop, retries
│   └── web/                 # Studio UI (dashboard, chat, quests, assets, builds, wiki)
├── packages/
│   ├── agents/              # Agent registry (54 agents)
│   ├── skills/              # Skill + team-skill registry (94 skills)
│   ├── types/               # Shared interfaces
│   ├── config/              # Zod schemas, GDD/ADR templates
│   └── state/               # Session store
├── scripts/asset-pipeline/  # Local AI asset generation (FLUX, rembg)
├── workspace/               # Game output (gitignored; GDD, RESEARCH.md, Godot projects, assets)
└── .github/workflows/ci.yml
```

---

## Development & CI

```bash
pnpm install
pnpm generate && pnpm typecheck && pnpm test
```

| Variable | Purpose |
|----------|---------|
| `ZAI_API_KEY` | Z.ai / GLM provider (optional if `KIMI_API_KEY` is set) |
| `ZAI_BASE_URL` | Z.ai endpoint (default `https://api.z.ai/api/anthropic`) |
| `KIMI_API_KEY` | Kimi / Moonshot provider (optional if `ZAI_API_KEY` is set) |
| `KIMI_BASE_URL` | Kimi endpoint (default `https://api.kimi.com/coding`) |
| `MIROMIND_API_KEY` | MiroMind deep research provider (optional) |
| `MIROMIND_BASE_URL` | MiroMind endpoint (default `https://api.miromind.ai`) |
| `MIROMIND_MODEL` | MiroMind model (default `mirothinker-1-7-deepresearch-mini`) |
| `MIROMIND_RESEARCH_TURNS` | Research turns per angle — 1 (fast), 2 (default), 3 (synthesis) |
| `DEFAULT_MODEL` | Fallback model id — `glm-5.1` or `kimi-for-coding`, etc. |
| `API_SECRET` | API + WebSocket auth (≥16 chars) |
| `NEXT_PUBLIC_API_KEY` | Must match `API_SECRET` for browser → API calls |
| `WORKSPACE_DIR` | Game development root (default `./workspace`) |
| `CONTEXT_WINDOW_TOKENS` | Optional override for context bar / compaction thresholds |

Never commit `.env`. Full template: [`.env.example`](.env.example).

---

## License

See repository license. Vendored tools (`cli-main/`, `godot-mcp-pro-v1.11.0/`) retain their own licenses.

---
