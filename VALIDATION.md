# v0.1.0 validation — 2026-12-24 (UTC+8)

- Node 26.15.1, @earendil-works/pi-roam 1.11.0, TypeScript 7.1.2.
- `tsc --noEmit`: passed.
- `pi-roam plugin check .`: no findings.
- `npm test` equivalent: 8 passed, including built Roam server and worker facets; three actual HTTP requests against a local mock OpenAI Chat Completions SSE endpoint; one harmless tool invocation; request body equality and cache usage checks.
- Actual claude-tap checkout 9c62dc0: `export ... --format html` generated three turns. jsdom DOM smoke opened turn 2 and Diff with Prev; it displayed two new messages, one unchanged previous message, unchanged system prompt and tool definitions, and actual fixture cache hit rate of 60%. No JS errors. Fixture cache counts are simulated provider output, not benchmark results.
- A browser executable was unavailable, so this is DOM validation, not a visual screenshot or Mac app test.
- Full Roam daemon test: environment denied Unix socket binding (`EPERM`) including permitted escalation attempt. Test is opt-in with `npm run test:full-roam`. Not counted as passing.
- Responses and Anthropic output format conversions: unit coverage only; no live provider traffic, no credentials, no real user data. Cache warming and compaction are outside the observed generation hooks.
