/** Logical provider payloads, not captured HTTP exchanges. */
export type JsonObject = Record<string, unknown>;
export type Block = { type: string; text?: string; thinking?: string; id?: string; name?: string; arguments?: unknown };
export type FinalMessage = {
  model: string; responseModel?: string; provider: string; api: string; stopReason: string;
  content: readonly Block[]; usage: { input: number; output: number; cacheRead: number; cacheWrite: number; totalTokens: number };
};
export type ProviderRequest = { model: { id: string; provider: string; api: string }; payload: unknown };
const paths: Record<string, string> = {
  "openai-completions": "/v1/chat/completions", "openai-responses": "/v1/responses",
  "openai-codex-responses": "/backend-api/codex/responses", "anthropic-messages": "/v1/messages",
};
export function supported(api: string): boolean { return Object.hasOwn(paths, api); }

/** Redact common credential fields. Arbitrary text can still contain secrets. */
export function snapshot(value: unknown): unknown {
  const json = JSON.stringify(value, (key, item) => /^(authorization|proxy.authorization|api[-_]?key|access[-_]?token|refresh[-_]?token|password|client[-_]?secret|cookie|set-cookie)$/i.test(key) ? "[REDACTED]" : item);
  if (json === undefined) throw new Error("Non-JSON payload");
  return JSON.parse(json);
}
export function makeRequest(req: ProviderRequest): { path: string; body: unknown } {
  return { path: paths[req.model.api] ?? "", body: snapshot(req.payload) };
}

/** Build a viewer-compatible response from Pi's normalized message without inventing HTTP metadata. */
export function makeResponse(message: FinalMessage): JsonObject {
  const { usage: u, content, stopReason, api } = message;
  // Durable reports fresh input, cache read and cache write as separate buckets.
  const usage = { input_tokens: u.input, output_tokens: u.output, cache_read_input_tokens: u.cacheRead,
    cache_creation_input_tokens: u.cacheWrite, total_tokens: u.totalTokens, cache_read_in_input: false };
  const model = message.responseModel ?? message.model;
  const texts = content.filter(b => b.type === "text").map(b => b.text ?? "");
  const thoughts = content.filter(b => b.type === "thinking").map(b => b.thinking ?? "");
  const tools = content.filter(b => b.type === "toolCall");
  if (api === "anthropic-messages") {
    return { model, role: "assistant", stop_reason: stopReason, usage, content: content.flatMap<JsonObject>(b => {
      if (b.type === "text") return [{ type: "text", text: b.text ?? "" }];
      if (b.type === "thinking") return [{ type: "thinking", thinking: b.thinking ?? "" }];
      if (b.type === "toolCall") return [{ type: "tool_use", id: b.id, name: b.name, input: b.arguments }];
      return [];
    }) };
  }
  if (api === "openai-responses" || api === "openai-codex-responses") {
    return { model, usage, output: content.flatMap<JsonObject>(b => {
      if (b.type === "text") return [{ type: "message", role: "assistant", content: [{ type: "output_text", text: b.text ?? "" }] }];
      if (b.type === "thinking") return [{ type: "reasoning", summary: [{ type: "summary_text", text: b.thinking ?? "" }] }];
      if (b.type === "toolCall") return [{ type: "function_call", call_id: b.id, name: b.name, arguments: JSON.stringify(b.arguments ?? {}) }];
      return [];
    }) };
  }
  return { model, usage, choices: [{ finish_reason: stopReason, message: { role: "assistant", content: texts.join("\n"),
    ...(thoughts.length ? { reasoning_content: thoughts.join("\n") } : {}),
    ...(tools.length ? { tool_calls: tools.map(b => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.arguments ?? {}) } })) } : {}),
  } }] };
}
