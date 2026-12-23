import { randomUUID } from "node:crypto";
import { makeRequest, makeResponse, snapshot, supported, type FinalMessage, type ProviderRequest } from "./format.ts";

type Identity = { readonly conversationId: number; readonly taskId: number };
type Sink = { enqueue(conversationId: number, record: unknown): void; warn(): void; close(): Promise<void> };
type Pending = { id: string; started: number; turn: number; request: ReturnType<typeof makeRequest>; provider: string; api: string; model: string; taskId: number; bytes: number };
const MAX_PENDING = 128;
const MAX_PAYLOAD = 16 * 1024 * 1024;
const MAX_PENDING_BYTES = 32 * 1024 * 1024;

/** Each provider payload observation gets a unique attempt ID; unpaired attempts remain explicitly incomplete. */
export class Capture {
  readonly #session: string;
  readonly #sink: Sink;
  readonly #pending = new Map<number, Pending>();
  readonly #turns = new Map<number, number>();
  #closed = false;
  #pendingBytes = 0;
  constructor(session: string, sink: Sink) { this.#session = session; this.#sink = sink; }
  beforeProviderRequest(req: ProviderRequest, api: Identity): void {
    if (this.#closed) return;
    const previous = this.#pending.get(api.conversationId);
    if (previous) this.#finish(api.conversationId, previous, "payload-rebuilt-or-retried");
    if (!supported(req.model.api)) return;
    if (this.#pending.size >= MAX_PENDING || (!this.#turns.has(api.conversationId) && this.#turns.size >= MAX_PENDING)) { this.#sink.warn(); return; }
    try {
      // Snapshot here, not at response time, so later mutations cannot alter captured history.
      const request = makeRequest(req);
      const bytes = Buffer.byteLength(JSON.stringify(request));
      if (bytes > MAX_PAYLOAD || this.#pendingBytes + bytes > MAX_PENDING_BYTES) { this.#sink.warn(); return; }
      const turn = (this.#turns.get(api.conversationId) ?? 0) + 1;
      this.#turns.set(api.conversationId, turn);
      this.#pending.set(api.conversationId, { id: randomUUID(), started: Date.now(), turn, request,
        provider: req.model.provider, api: req.model.api, model: req.model.id, taskId: api.taskId, bytes });
      this.#pendingBytes += bytes;
    } catch { this.#sink.warn(); }
  }
  afterResponse(message: FinalMessage, api: Identity): void {
    const pending = this.#pending.get(api.conversationId);
    if (!pending || pending.taskId !== api.taskId) return;
    this.#finish(api.conversationId, pending, "response-observed", message);
  }
  onRunEnd(api: { readonly conversationId: number }): void {
    const pending = this.#pending.get(api.conversationId);
    if (pending) this.#finish(api.conversationId, pending, "run-ended-without-response");
  }
  #finish(conversation: number, attempt: Pending, outcome: string, message?: FinalMessage): void {
    this.#pending.delete(conversation);
    this.#pendingBytes -= attempt.bytes;
    try {
      this.#sink.enqueue(conversation, {
        turn: attempt.turn, timestamp: new Date(attempt.started).toISOString(), duration_ms: Math.max(0, Date.now() - attempt.started),
        request: attempt.request,
        ...(message ? { response: { body: snapshot(makeResponse(message)) } } : { response: { body: {}, error: "No matching response hook observed" } }),
        capture: { client: "pi-roam", proxy_mode: "native-hook", session_id: this.#session, conversation_id: conversation,
          task_id: attempt.taskId, attempt_id: attempt.id, provider: attempt.provider, model: attempt.model, api: attempt.api,
          outcome, request_source: "beforeProviderRequest", response_source: message ? "normalized-assistant-message" : "none",
          inferred_path: true, hook_duration_not_network_latency: true, ...(message ? { stop_reason: message.stopReason } : {}) },
      });
    } catch { this.#sink.warn(); }
  }
  close(): Promise<void> {
    if (!this.#closed) {
      this.#closed = true;
      for (const [conversation, pending] of this.#pending) this.#finish(conversation, pending, "worker-ended-without-response");
    }
    return this.#sink.close();
  }
}
