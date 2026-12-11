# Game Studio Control Plane

This guide is for contributors to the control plane. The Next.js studio sends requests to an Express API. The API runs game-production workflows, invokes agents, and sends progress to the studio over WebSocket. To change what a game-development agent does, start with its registry entry and runtime prompt.

**Git approval.** Commit or push only when the user explicitly requests that action. If approval is outstanding at handoff, ask “ต้องการ commit/push ไหมครับ” and wait for an answer.

<!-- codebase-memory-mcp:start -->
## Explore the codebase

Use the codebase-memory-mcp graph first for structural questions. At session start and after a context reset, confirm the project root and index generation with `list_projects` or `index_status`.

1. Find symbols with `search_graph`. Trace relevant callers and callees with `trace_path`, then read material implementations with `get_code_snippet`.
2. Once you know the evidence paths, pass them together to `check_index_coverage`. Include directory scopes for claims about the absence of code or completeness of a search. Read affected source ranges or search the scope directly for stale, partial, skipped, excluded, pending, or unknown coverage. Treat a clean result as best-effort coverage.
3. Use `query_graph` for multi-hop relationships and `get_architecture` for orientation. Use `rg` directly for literals, configuration, non-code files, and unresolved graph searches.

Use **Verify** by default. Follow relevant trace directions, read exact snippets, and finish relevant pagination. Use **Scout** for a provisional positive lookup. Use **Auditor** for a bounded exhaustive review. Check the current generation, both call directions, broader relationships where relevant, every results page, and scope limitations.

Before delegating code discovery, query the graph and check coverage in the parent session. Pass the tier, project, generation, scope, queries, pagination, symbols, paths, call chains, coverage gaps, source checks, and open questions. A child without graph access should verify the supplied evidence against source.
<!-- codebase-memory-mcp:end -->

## Find the code for a change

| Change | Start here |
| --- | --- |
| API endpoint or live event | [API entry point](apps/api/src/index.ts) mounts the routers. For a WebSocket event, follow the [shared event types](packages/types/src/api.ts), [API broadcaster](apps/api/src/services/websocket.ts), and [web hooks](apps/web/src/hooks/). |
| Studio page or Board Room | Open the [studio routes](<apps/web/src/app/(studio)/>). Board Room state lives in [useCommandRoom](apps/web/src/hooks/useCommandRoom.ts). Use the [web API client](apps/web/src/lib/api.ts) for authenticated requests. |
| Agent, skill, or model | Start with the [agent registry](packages/agents/src/index.ts), [skill registry](packages/skills/src/index.ts), and [shared types](packages/types/src/). Runtime role prompts live in [workspace/.claude/agents](workspace/.claude/agents/). The [prompt loader](apps/api/src/prompts/agent-prompt-loader.ts) caches them for the API process. Restart the API to pick up prompt edits. See [model mapping](apps/api/src/config/model-mapping.ts) for provider selection. |
| Production workflow | Follow the [pipeline router](apps/api/src/routes/pipeline.ts) into the [pipeline service](apps/api/src/services/pipeline-service.ts). The [autonomous loop](apps/api/src/routes/autonomous.ts) handles autonomous production. For agent-created tickets, trace the transition through [Quest Bridge](apps/api/src/services/quest-bridge.ts) and [verification](apps/api/src/services/verification-service.ts). |
| State, schemas, or templates | Use the [session store](packages/state/src/session-store.ts) for session checkpoints and [shared config](packages/config/src/) for schemas and design templates. For concurrent JSON edits use `updateData` in the [data store](apps/api/src/services/data-store.ts). For Kanban updates use `updateTicketsBoard` in the [ticket board service](apps/api/src/services/ticket-board.ts). |
| Game files or generated assets | Resolve project paths with [resolveProjectWorkspace](apps/api/src/utils/workspace.ts). The [workspace](workspace/) contains tracked prompts and design examples alongside local game output. The [asset pipeline](scripts/asset-pipeline/) and [headless Godot helper](scripts/godot/run_godot_headless.py) live outside the writable game projects. |
| Engine integration or mobile builds | Start with the API's [Godot MCP service](apps/api/src/services/godot-mcp-service.ts) or [ShipThis service](apps/api/src/services/shipthis-service.ts). The bundled [Godot MCP server](godot-mcp-pro-v1.11.0/server/package.json) and [ShipThis CLI](cli-main/package.json) have their own package scripts outside the root pnpm workspace. Follow the [Godot tool instructions](godot-mcp-pro-v1.11.0/AGENTS.md) when working with the editor. |

## Run the studio locally

1. Use Node.js 20 or later and the pnpm version pinned in [package.json](package.json). From the repository root, run `pnpm install --frozen-lockfile`.
2. For the filtered API dev command, use [apps/api/.env.example](apps/api/.env.example) as the template for `apps/api/.env`. Set `API_SECRET` to at least 16 characters and configure `ZAI_API_KEY` or `KIMI_API_KEY`. Use `WORKSPACE_DIR=../../workspace` to load the tracked prompts when launching from the API package.
3. Set `NEXT_PUBLIC_API_KEY` in `apps/web/.env.local` to the same local value as `API_SECRET`. Keep provider keys in the API environment.
4. Run `pnpm --filter @game-studio/api dev` and `pnpm --filter @game-studio/web dev` in separate terminals. The studio defaults to port 3000 and the API to port 3001.

See the [README](README.md) for the studio walkthrough and the [deployment guide](DEPLOYMENT.md) for service configuration. For engine work, see the [Godot MCP setup](godot-mcp-pro-v1.11.0/INSTALL.md), [Godot specialist rules](workspace/.claude/agents/godot-specialist.md), and [ShipThis CLI guide](cli-main/README.md).

## Verify a change

Run commands from the repository root. Choose the check that covers the change.

| Check | Command |
| --- | --- |
| Agent and skill registry validation | `pnpm generate` |
| Shared types and workspace packages | `pnpm typecheck` |
| API unit tests | `pnpm --filter @game-studio/api test` |
| Workspace build and package tests | `pnpm build` followed by `pnpm test` |
| Browser workflows | Install Chromium with `pnpm --filter @game-studio/web exec playwright install chromium`, then run `pnpm --filter @game-studio/web test:e2e`. |

[CI](.github/workflows/ci.yml) runs browser tests in a separate job. The [Playwright configuration](apps/web/playwright.config.ts) starts or reuses the web and API servers. Set `E2E_API_KEY` in the test shell to match the test server's `API_SECRET`. Use a local test workspace and data directory for workflows that create projects or change tickets.
