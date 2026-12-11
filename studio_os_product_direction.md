# Studio_OS — Product Direction (2026–2027)

## 1. Vision & Positioning
**One-Liner:** Studio_OS is the **Autonomous Playable Factory**—the first executable world compiler that transforms prompts, sketches, or brand assets into deterministic, production-ready games and HTML5 Playable Ads in minutes.

**Category:** Gaming / XR & Working AI (Executable World Compiler)

**The 2027 Paradigm Shift:**
The first wave of AI in gaming produced two dead ends:
1. **Static Asset Generators** (images/3D meshes) that leave studios with fragmented files requiring weeks of manual engine integration.
2. **AI World Models** (real-time video frame generation) that suffer from pixel hallucinations, zero human editability, and prohibitive runtime GPU costs.

Studio_OS takes the **Executable World Compiler** approach: **Real Code. Real Physics. Zero Hallucinations. Zero Runtime AI Cost.** Every output compiles into deterministic, 60 FPS native **Godot Engine** projects and lightweight **<5MB HTML5/WASM** builds.

---

## 2. Strategic Wedge & Go-To-Market (GTM)

To avoid the "AI toy" trap and generate immediate, high-margin B2B revenue, Studio_OS executes a **Dual-Wedge Strategy**:

### Wedge 1: AI Playable Ads Factory (Immediate Cashflow & High ROI)
* **Target Customers:** Mobile game publishers, User Acquisition (UA) teams, and creative agencies advertising on AppLovin, Unity Ads, Meta, and TikTok.
* **The Pain:** Producing a single HTML5 Playable Ad costs **$5,000–$15,000** and takes **2–3 weeks**, severely bottlenecking creative A/B testing and ROAS.
* **The Studio_OS Solution:** Turn one game concept or brand asset into **50 verified, MRAID-compliant HTML5 playable variants (<5MB) in 1 day**.
* **Pricing Model:** B2B SaaS ($499–$1,999/mo) + usage-based variant generation.

### Wedge 2: Rapid Prototyping & Automated QA (Long-Term Platform Expansion)
* **Target Customers:** Indie and AA game studios migrating to the rapidly growing **Godot Engine** ecosystem (3,000+ Steam releases/year), plus interactive brand/OpenXR simulation creators.
* **The Pain:** Burning 3–6 months just to reach a playable vertical slice, followed by manual QA cycles.
* **The Studio_OS Solution:** Spec-driven vertical slice compilation + autonomous closed-loop playtesting that slashes prototyping costs by up to 80%.
* **Pricing Model:** Indie/Creator Tier ($49/mo) + Studio/Enterprise Private Deployment.

---

## 3. Core Product Pillars & Unfair Advantage (The Moat)

Why general coding agents (e.g., Claude Code / Codex + MCP) and World Models cannot replicate Studio_OS:

1. **Constrained Spec-Driven Compilation (`GameSpecIR`):**
   * Instead of letting LLMs write fragile, ad-hoc code that drifts across scenes, Studio_OS compiles intent into a strict **Intermediate Representation (`GameSpecIR`)** and renders it through battle-tested Godot 4 templates.
2. **Asset-to-Physics Cohesion (Snap-to-Playable):**
   * General coding agents are blind to visual assets. Studio_OS tightly couples sprite-sheet generation with automated alpha-channel **AABB Hitbox extraction**, guaranteeing sprites, animations, and physics colliders align automatically.
3. **Closed-Loop Multimodal Self-Healing QA:**
   * A game can compile with zero syntax errors and still be completely unplayable. Studio_OS runs an autonomous **QA Bot** at 5x speed in headless/rendered mode to verify reachability, detect soft-locks or broken hitboxes, capture failure frames, and **automatically patch the level spec** until the build is 100% playable.
4. **Zero-Runtime-Cost Edge Distribution:**
   * Single-threaded HTML5/WASM exports deploy instantly to Cloudflare Edge (R2/Pages) for immediate mobile play via QR code, alongside MRAID ad-network bundles and editable Godot project zips.

---

## 4. Product Scope & Non-Goals

### In Scope (Phase 1 — CES 2027 Launch)
* **Templates:** 2D Platformer (`platformer_2d`) and Endless Runner (`endless_runner`).
* **Inputs:** Text prompt, uploaded selfie/photo, or brand logo + theme selection.
* **QA Loop:** Automated reachability/soft-lock detection + JSON spec self-healing (up to 3 retries) with visual bug diffing.
* **Outputs:** Instant mobile-playable URL + QR code, MRAID-compliant Playable Ad bundle, and editable Godot 4 `.zip`.

### Strict Non-Goals (Phase 1)
* **No open-ended "generate any 3D AAA game" promises**—reliability and commercial usability beat breadth.
* **No arbitrary raw GDScript generation from scratch**—all code generation must stay within deterministic compiler templates.
* **No runtime AI inference dependencies**—exported games must run offline/client-side at 60 FPS.

---

## 5. CES 2027 Flagship Experience: "Zero-Hallucination Live Arena"

The CES 2027 booth is engineered to stop foot traffic in 5 seconds and convert US publishers, agencies, and press:

* **Interactive Hook (Snap-to-Playable):** Visitors snap a selfie or pick a theme on an iPad.
* **Dual-Screen Live Proof:**
  * **Screen 1 (Orchestrator & Self-Healing):** Shows the live agent pipeline compiling the game, deliberately catching a physics/gap bug at 5x speed with the QA Bot, highlighting the failure frame in red, auto-patching the spec, and turning green (`100% VERIFIED PLAYABLE`).
  * **Screen 2 (Playable Arena):** Connected to a physical Gamepad so visitors immediately play the freshly compiled game.
* **Viral Takeaway:** Every visitor scans a QR code to play their custom game on their own smartphone and share it on social media.

---

## 6. Execution Roadmap

| Phase | Timeline | Key Deliverables & Success Metrics |
| :--- | :--- | :--- |
| **Phase 1: CES MVP & Live Demo** | Dec 2026 – Jan 2027 | `GameSpecIR` schema, `platformer_2d` Godot template, Headless QA Self-Healing loop, Snap-to-Playable sprite/hitbox pipeline, Cloudflare R2 instant QR deploy, Dual-Screen CES UI. |
| **Phase 2: Playable Ads Beta** | Q1 2027 | MRAID 2.0/3.0 strict packager (<5MB), batch variant generator (10–50 variants/run), brand style-locking, onboard **20+ US pilot publishers/agencies** from CES leads. |
| **Phase 3: Studio & Spatial Expansion** | Q2–Q4 2027 | Expand template library (Top-Down Action, Puzzle/Match-3), Local/Private Enterprise deployment (MLX/on-prem for IP security), and **OpenXR / LibGodot** spatial simulation exports. |

---

## 7. North Star Metrics
* **Build Reliability:** `>98%` of generated builds pass automated QA and reach a verified playable state within 3 self-healing loops.
* **Time-to-Playable:** `<3 minutes` from initial input (prompt/photo) to live mobile-playable QR code.
* **Commercial Efficiency:** `<5MB` compressed HTML5 bundle size with `0` runtime AI inference cost.
* **CES 2027 GTM Target:** `20+` qualified US mobile studio / UA agency pilot sign-ups.