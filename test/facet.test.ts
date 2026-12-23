import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { testPlugin } from "@earendil-works/pi-roam/v1/testing";
import { ConfigFiles } from "@earendil-works/pi-roam/v1/server";
import { stagePlugin } from "./stage.ts";

test("real Roam builds and loads the server facet", { timeout: 15000 }, async t => {
  const plugin = await testPlugin(await stagePlugin(t), { kind: "server" }, context);
  try {
    // The production server base already serves ConfigFiles; the test checks the composed registry.
    const registry = await plugin.host.registry(ConfigFiles, context);
    assert.ok(registry.value.has("allen.roamtap.json"));
    assert.deepEqual(plugin.errors, []);
  } finally { await plugin.close(context); }
});
