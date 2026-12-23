import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { TapSettings } from "./contract.ts";
import { roamTap } from "./plugin.ts";
import { Capture } from "./src/capture.ts";
import { TraceWriter } from "./src/writer.ts";
import { traceExtension } from "./src/hook.ts";

export default defineFacet(host => {
  contribute(host, roamTap.id("capture"), own => {
    const runtime = own.registry(WorkerRuntime);
    const settings = own.get(TapSettings, {});
    let active: Capture | undefined;
    own.open(async () => {
      const worker = runtime.value;
      const config = settings.config.value;
      if (!config.enabled || (config.sessionId && config.sessionId !== worker.session)) return undefined;
      const capture = new Capture(worker.session, new TraceWriter(config.directory));
      active = capture;
      const stop = () => capture.close();
      const unregister = worker.atEnd(stop);
      if (worker.ending) void stop();
      return { stop, unregister };
    }, async value => {
      active = undefined;
      if (value) { try { await value.stop(); } finally { value.unregister(); } }
    });
    own.contribute(HarnessPlugins, [traceExtension(roamTap.id("traces"), () => active)]);
  });
});
