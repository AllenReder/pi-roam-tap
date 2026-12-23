import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, constant, allow, obj } from "@earendil-works/pi-roam/v1";
import { createModels, createProvider, createRegistry, defineTool, defineExtension, Harness, MemoryStorage, openAICompletionsApi, type Model } from "@earendil-works/pi-roam/v1/worker";
import { testPlugin, ids } from "@earendil-works/pi-roam/v1/testing";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { TapSettings } from "../contract.ts";
import { stagePlugin } from "./stage.ts";

test("built Roam worker facet and real Durable generation hooks capture Pi AI payloads against loopback SSE fixture", { timeout: 20000 }, async t => {
  const received: unknown[] = [];
  const server = createServer(async (req, res) => {
    const parts: Buffer[] = []; for await (const chunk of req) parts.push(Buffer.from(chunk));
    received.push(JSON.parse(Buffer.concat(parts).toString()));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    const base = { id: `fixture-${received.length}`, object: "chat.completion.chunk", created: 1, model: "fixture-model" };
    if (received.length === 1) {
      send({ ...base, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "call_fixture", type: "function", function: { name: "fixture_lookup", arguments: "{}" } }] }, finish_reason: null }] });
      send({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
    } else {
      send({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "fixture answer" }, finish_reason: null }] });
      send({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
    }
    send({ ...base, choices: [], usage: { prompt_tokens: 20, completion_tokens: 2, total_tokens: 22, prompt_tokens_details: { cached_tokens: 12 } } });
    res.end("data: [DONE]\n\n");
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const rootDir = await mkdtemp(join(tmpdir(), "roamtap-durable-"));
  t.after(() => rm(rootDir, { recursive: true, force: true }));
  const model: Model<"openai-completions"> = {
    id: "fixture-model", name: "Fixture", api: "openai-completions", provider: "fixture", baseUrl: `http://127.0.0.1:${address.port}/v1`, reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 32000, maxTokens: 1000,
  };
  const models = createModels();
  models.setProvider(createProvider({ id: "fixture", name: "Fixture", baseUrl: model.baseUrl,
    auth: { apiKey: { name: "Fixture", resolve: async () => ({ auth: { apiKey: "fixture-key-not-secret" } }) } },
    models: [model], api: openAICompletionsApi() }));
  const registry = createRegistry();
  registry.install(defineExtension({ name: "fixture.tool", tools: [defineTool({ name: "fixture_lookup", description: "Return a harmless fixture", parameters: obj({}), execute: async () => ({ output: [{ type: "text", text: "fixture tool result" }] }) })] }));
  const stub = defineFacet(host => { host.serve(TapSettings, () => ({ config: constant({ enabled: true, directory: rootDir, sessionId: "" }) }), { admit: () => constant(allow({})) }); });
  const worker = await testPlugin(await stagePlugin(t), { kind: "worker", session: ids.session("fixture-session"), server: [{ name: "test.stub", facet: stub }] }, context);
  const extensions = worker.contributions(HarnessPlugins).flatMap(entry => entry.value);
  assert.equal(extensions.length, 1);
  for (const extension of extensions) registry.install(extension);
  const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
  try {
    const root = await harness.root(context, { agent: { model: { provider: "fixture", modelId: "fixture-model" } } });
    for (const text of ["first fixture", "second fixture"]) {
      const submission = await root.submit({ type: "input", content: text }, context);
      const result = await submission.wait(context);
      assert.equal(result.status, "done", JSON.stringify(result));
    }
  } finally { await harness.close(context); await worker.close(context); }
  assert.equal(received.length, 3);
  const files = await readdir(rootDir); assert.equal(files.length, 1);
  const jsonl = await readFile(join(rootDir, files[0]!), "utf8");
  const records = jsonl.trim().split("\n").map(s => JSON.parse(s));
  assert.equal(records.length, 3);
  assert.match(JSON.stringify(records[0].response.body), /call_fixture/);
  assert.match(JSON.stringify(records[1].request.body), /fixture tool result/);
  for (let i = 0; i < records.length; i++) {
    assert.deepEqual(records[i].request.body, received[i]);
    assert.equal(records[i].capture.outcome, "response-observed");
    assert.equal(records[i].response.body.usage.input_tokens, 8);
    assert.equal(records[i].response.body.usage.cache_read_input_tokens, 12);
    assert.equal(records[i].response.body.usage.output_tokens, 2);
  }
  assert.doesNotMatch(jsonl, /fixture-key-not-secret/);
  const save = process.env.ROAM_TAP_DEMO;
  if (save) { const { writeFile } = await import("node:fs/promises"); await writeFile(save, jsonl, { mode: 0o600 }); }
});
