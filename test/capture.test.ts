import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, stat, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Capture } from "../src/capture.ts";
import { TraceWriter } from "../src/writer.ts";
import { makeResponse, snapshot, type FinalMessage } from "../src/format.ts";
import { resolveConfig } from "../src/config.ts";

const model = { id: "deepseek-flash", provider: "local-fixture", api: "openai-completions" };
const message: FinalMessage = { ...model, model: model.id, content: [{ type: "text", text: "fixture answer" }, { type: "toolCall", id: "call_fixture", name: "read_file", arguments: { path: "fixture.txt" } }], stopReason: "toolUse", usage: { input: 10, output: 3, cacheRead: 90, cacheWrite: 2, totalTokens: 105 } };
const identity = (conversationId: number, taskId: number) => ({ conversationId, taskId });

test("default off, absolute destination, instance override", () => {
  assert.equal(resolveConfig({}, {}).enabled, false);
  assert.equal(resolveConfig({ enabled: true, directory: "relative" }, {}).enabled, false);
  assert.equal(resolveConfig({ enabled: true, directory: "/tmp/example" }, {}).enabled, true);
  assert.equal(resolveConfig({ enabled: true, directory: "/tmp/example" }, { enabled: false }).enabled, false);
});
test("credential fields redacted and snapshot does not mutate source", () => {
  const data = { messages: ["fixture"], api_key: "sensitive", nested: { authorization: "Bearer secret" } };
  assert.deepEqual(snapshot(data), { messages: ["fixture"], api_key: "[REDACTED]", nested: { authorization: "[REDACTED]" } });
  assert.equal(data.api_key, "sensitive");
});
test("response exports actual separate token buckets and tool calls", () => {
  const body = makeResponse(message);
  assert.deepEqual(body.usage, { input_tokens: 10, output_tokens: 3, cache_read_input_tokens: 90, cache_creation_input_tokens: 2, total_tokens: 105, cache_read_in_input: false });
  assert.match(JSON.stringify(body.choices), /call_fixture/);
  assert.match(JSON.stringify(makeResponse({ ...message, api: "anthropic-messages" }).content), /tool_use/);
  assert.match(JSON.stringify(makeResponse({ ...message, api: "openai-responses" }).output), /function_call/);
});
test("parallel conversations, attempts, mutation isolation, incomplete record; files private and closed", async t => {
  const dir = await mkdtemp(join(tmpdir(), "roamtap-unit-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const capture = new Capture("fixture-session", new TraceWriter(dir));
  const request = { model, payload: { model: model.id, messages: [{ role: "user", content: "first" }] } };
  capture.beforeProviderRequest(request, identity(1, 10));
  request.payload.messages[0]!.content = "mutated";
  capture.beforeProviderRequest(request, identity(2, 11));
  capture.afterResponse(message, identity(2, 11));
  capture.beforeProviderRequest(request, identity(1, 10)); // rebuilt payload
  capture.afterResponse(message, identity(1, 10));
  capture.beforeProviderRequest(request, identity(1, 12)); // interrupted
  capture.onRunEnd(identity(1, 12));
  await capture.close(); await capture.close();
  const files = (await readdir(dir)).sort(); assert.equal(files.length, 2);
  const records = (await Promise.all(files.map(async f => {
    const path = join(dir, f); assert.equal((await stat(path)).mode & 0o777, 0o600);
    return (await readFile(path, "utf8")).trim().split("\n").map(s => JSON.parse(s));
  }))).flat();
  const one = records.filter(r => r.capture.conversation_id === 1);
  assert.deepEqual(one.map(r => r.turn), [1, 2, 3]);
  assert.equal(one[0].request.body.messages[0].content, "first");
  assert.equal(one[0].capture.outcome, "payload-rebuilt-or-retried");
  assert.equal(one[1].response.body.usage.cache_read_input_tokens, 90);
  assert.equal(one[2].capture.outcome, "run-ended-without-response");
  assert.ok(!("status" in one[1].response));
  assert.ok(!("sse_events" in one[1].response));
  assert.equal(records.filter(r => r.capture.conversation_id === 2).length, 1);
});
test("public destination refuses writes; capture failures remain nonfatal", async t => {
  const dir = await mkdtemp(join(tmpdir(), "roamtap-public-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await chmod(dir, 0o755);
  const capture = new Capture("fixture", new TraceWriter(dir));
  capture.beforeProviderRequest({ model, payload: {} }, identity(1, 1)); capture.afterResponse(message, identity(1, 1));
  await capture.close(); assert.deepEqual(await readdir(dir), []);
});
test("unrecognized API is not captured; unmatched response not attributed", async () => {
  const records: unknown[] = [];
  const capture = new Capture("fixture", { enqueue: (_c, r) => { records.push(r); }, warn() {}, async close() {} });
  capture.beforeProviderRequest({ model: { ...model, api: "google-generative-ai" }, payload: {} }, identity(1, 1));
  capture.afterResponse(message, identity(1, 1));
  await capture.close(); assert.deepEqual(records, []);
});
