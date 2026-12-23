import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testHarness, testServer, type TestHarness, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { stagePlugin } from "./stage.ts";

// Faux models intentionally bypass provider serialization. This checks the actual Roam server + worker facet loading/config, not fake payload capture.
test("installed Roam server and worker facets load; faux model continues without unsupported synthetic traces", { timeout: 45000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), "pi-roamtap-facet-"));
  const admin = join(root, "admin"); const dir = join(root, "traces");
  await mkdir(admin, { mode: 0o700 }); await mkdir(dir, { mode: 0o700 });
  await writeFile(join(admin, "allen.roamtap.json"), JSON.stringify({ enabled: true, directory: dir }), { mode: 0o600 });
  const plugin = await stagePlugin(t);
  let server: TestServer | undefined; let harness: TestHarness | undefined;
  t.after(async () => { try { await harness?.close(context); } finally { try { await server?.close(context); } finally { await rm(root, { recursive: true, force: true }); } } });
  server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER], bases: "installed", admin: { folder: admin } }, context);
  harness = await testHarness(server, { plugins: [plugin] }, context);
  harness.respond([fauxAssistantMessage([fauxText("fixture answer")])]);
  const result = await harness.ask("hello fixture", context);
  assert.equal(result.status, "done");
  assert.deepEqual(harness.errors, []);
  await harness.close(context);
  assert.deepEqual(await readdir(dir), []);
});
