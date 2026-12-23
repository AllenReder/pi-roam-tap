import { defineExtension, GenerationTask, hook } from "@earendil-works/pi-roam/v1/worker";
import type { Capture } from "./capture.ts";

/** Reuse the exact generation hooks in both the Roam facet and offline Durable test. */
export function traceExtension(name: string, current: () => Capture | undefined) {
  return defineExtension({ name, hooks: [hook(GenerationTask, {
    beforeProviderRequest: (request, api) => { current()?.beforeProviderRequest(request, api); },
    afterResponse: (message, api) => { current()?.afterResponse(message, api); },
    onRunEnd: (_end, api) => { current()?.onRunEnd(api); },
  })] });
}
