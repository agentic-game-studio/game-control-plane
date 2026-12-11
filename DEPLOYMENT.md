# Hackathon Deployment

Recommended target: Railway for the live control plane, plus optional Cloudflare Pages for exported Godot web builds.

## Why Railway

- Handles long-running Node services and WebSockets.
- Supports pnpm monorepos with separate services.
- Supports GitHub autodeploys.
- Can attach a persistent volume for `WORKSPACE_DIR`.
- Requires less adaptation than Cloudflare Workers for this Express API.

Cloudflare Pages is still a good fit for static Godot HTML exports.

## Railway Services

Create one Railway project with two services from the same GitHub repo. Both services use Dockerfile-based builds (not the legacy `pnpm build:*` commands).

### API service

Configure the service to build from `Dockerfile.api`:

```txt
Builder:       Dockerfile
Dockerfile:    Dockerfile.api
```

Add a persistent volume mounted at:

```txt
/data
```

Environment variables (set as service variables, not build-time):

```txt
API_SECRET=<same-random-secret-as-web>
CORS_ORIGIN=https://<web-service-domain>
WORKSPACE_DIR=/data/workspace
ZAI_API_KEY=<optional-if-using-kimi>
KIMI_API_KEY=<optional-if-using-zai>
DEFAULT_MODEL=glm-5.1
REVIEW_MODE=lean
MAX_TOOL_CALLS=100
TOOL_CHECKPOINT_INTERVAL=30
API_TIMEOUT_MS=120000      # Per-LLM-call timeout (default 120s)
# BODY_LIMIT_MB=5          # Default 5MB for the global JSON parser. Asset
                           # upload routes attach their own higher-limit
                           # parser locally — do NOT raise this globally
                           # unless you actually need it everywhere; large
                           # global limits make the API easier to OOM with
                           # huge unauthenticated POSTs.
ENABLE_TEST_ENDPOINTS=false # Disable /api/chat/sessions/consultation/test-create in prod
```

Railway provides `PORT` automatically; the API reads `API_PORT ?? PORT` in
`config.ts`, so Railway's `PORT` takes effect. Do NOT set `API_PORT` on Railway.

### Web service

Configure the service to build from `Dockerfile.web`:

```txt
Builder:       Dockerfile
Dockerfile:    Dockerfile.web
```

Environment variables (these are passed as Docker build args — a redeploy is required after changing them):

```txt
NEXT_PUBLIC_API_URL=https://<api-service-domain>
NEXT_PUBLIC_WS_URL=wss://<api-service-domain>
NEXT_PUBLIC_API_KEY=<same-random-secret-as-api>
```

After both services have domains, update:

- API `CORS_ORIGIN` to the web service domain.
- Web `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` to the API service domain.

Redeploy both services.

## Publish verified platformers

The Playable Factory exports a verified run using the API host's Godot executable and matching single-threaded Web release template. Configure `GODOT_BIN`, an authenticated Wrangler CLI, and `CLOUDFLARE_PAGES_PROJECT` on that host. For noninteractive deployments, supply the Pages API token and account ID through the host's secret configuration. The public game requires no credentials.

For the compact platformer runtime, activate Emscripten SDK 4.0.20, install SCons 4.9.1, and run `scripts/godot/build_platformer_web_template.sh /path/to/godot-4.6.2-stable` against the Godot source tree. Set `GODOT_WEB_TEMPLATE` on the API host to the ZIP path printed by the script.

Publishing sends the verified HTML5 build to the dedicated Pages project. The dashboard returns the deployment link and downloadable QR code after checking the game data at the edge. [CLI and template setup](README.md#publish-a-verified-game)
