# Pi Roam Tap

**Experimental native request capture for Pi Roam.** Inspect context changes and provider-reported token/cache usage in the existing [claude-tap](https://github.com/liaohch3/claude-tap) HTML viewer. No TLS interception, proxy setting changes, credentials handling, external endpoint, or custom viewer.

## Install and opt in

Requires Pi Roam 1.11.x and Node 26.15.1+ for CLI installation. From an isolated or trusted Pi instance:

```sh
pi-roam plugin check ./pi-roam-tap
pi-roam plugin install ./pi-roam-tap --yes
pi-roam paths
```

Install from a clean source folder without `node_modules` (Roam refuses a folder containing its bundled plugin roots). To install a development checkout after `npm ci`, run `npm pack --ignore-scripts`, extract the resulting archive into a separate directory, and install its `package/` folder instead.

Use the **config directory** printed by `pi-roam paths`. Create `allen.roamtap.json` there with private permissions, containing:

```json
{
  "enabled": true,
  "directory": "/absolute/path/to/private-roam-traces",
  "sessionId": ""
}
```

`directory` must be a local absolute directory, owned/controlled by the user and not readable or writable by other users (mode `0700` on Unix); if absent it is created. `sessionId` optionally restricts capture to one Roam session; a blank or missing value captures all sessions of that Pi, including subagent conversations. The plugin starts disabled and requires BOTH an explicit `enabled: true` and a destination. Restart the Pi to apply changes to all workers. To stop capturing, set `enabled: false` and restart; alternatively `pi-roam plugin off allen.roamtap`. Existing trace files remain on disk.

Each worker activation produces independent JSONL files per conversation. Reopening a worker creates another file. Export a trace using claude-tap (install it separately):

```sh
claude-tap export /path/to/roam-<worker>-<conversation>.jsonl --format html -o report.html
```

Open the HTML locally. Request bodies retain provider-specific structure, while response bodies are reconstructed from Pi's normalized response (not raw HTTP). The capture metadata labels the difference. Duration is time observed at hook boundaries, not network timing or TTFT.

## Scope and limits

- OpenAI Chat Completions, OpenAI Responses, Codex Responses, and Anthropic Messages request formats are recognized. Other APIs are not captured in this release.
- Hooks run for generation attempts. Compaction, background cache warming and model requests outside these hooks are not covered. Provider retries/rebuilt payloads can create incomplete entries; an absent response is recorded as such. Another later hook may modify the captured payload before it reaches the network. No HTTP status codes, raw SSE chunks, or network headers are fabricated or recorded.
- Pi's normalized usage is kept as separate fresh input, cache-read, cache-write and output buckets. A structurally stable prefix is not proof of a provider cache hit. Use actual usage alongside the diff.
- Capture is sensitive. Prompt text, tool arguments/results, files, and returned text may contain secrets. Common credential-shaped JSON keys are redacted, but arbitrary content is **not** guaranteed free of sensitive data; do not publish raw traces or HTML reports. Redaction can obscure differences in those fields. The plugin makes no network requests. Trace files are mode `0600` and written only to a private directory. Users who can read the host's files can read traces.
- A bounded asynchronous write queue limits per-worker queued data to 32 MiB / 64 records. Requests over 16 MiB are skipped rather than truncating their content. File/queue failures drop records and emit a fixed warning without changing the model request. Close attempts to flush pending writes; abrupt termination can lose them. There is no automatic retention cleanup in this prototype.

## Development

```sh
npm install --ignore-scripts
npm run check
npm test
pi-roam plugin check .
```

No live model API or credentials are needed for unit tests. See `test/` for synthetic requests/responses and local-only integration tests. This project is independent of Pi Roam and claude-tap; names refer to interoperability, not endorsement.

### Validation status

On Pi Roam 1.11.0 / Node 26.15.1, TypeScript, `plugin check`, six core tests, the actual compiled server facet and the actual compiled worker-facet test pass. The latter installs the extension contributed by the built Roam worker into a real Durable harness and sends three requests (including a tool round) to a loopback SSE fixture using Pi AI's real Chat Completions adapter. Every captured request is compared to the endpoint's received JSON; token/cache fields and tool output are asserted. A real claude-tap export renders the trace in its HTML viewer. No real model credentials are used. A full Roam server/worker integration test is included as `npm run test:full-roam`; it could not run on the development cloud because Unix-domain socket binding was denied (`EPERM`). Desktop app installation and live accounts have not been tested. The OpenAI Responses and Anthropic output mappings have unit coverage, not live-provider coverage.

Configuration/facet wiring follows the public Roam extension APIs and the independently developed [pi-roam-otel](https://github.com/nicabarnimble/pi-roam-otel) example (MIT; see `THIRD_PARTY_NOTICES`). Neither project is bundled into this plugin. The separate demo viewer is generated by claude-tap under its MIT license.

For the desktop bundle on macOS, if `pi-roam` is not on `PATH`, use its bundled CLI (assuming the standard app location):

```sh
runtime='/Applications/Pi Roam.app/Contents/Resources/runtime'
"$runtime/node/bin/node" "$runtime/pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js" plugin install /absolute/path/to/pi-roam-tap --yes
```

The same executable accepts `paths`, `plugin check` and `plugin list`. This path is version/layout dependent. Check the installed version first. The generated viewer's request URL and timing are observational labels; do not replay its cURL output as if it were a recorded authenticated network request.
