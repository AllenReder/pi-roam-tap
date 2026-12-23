import { randomUUID } from "node:crypto";
import { mkdir, lstat, open, type FileHandle } from "node:fs/promises";
import { join } from "node:path";

const MAX_QUEUED_BYTES = 32 * 1024 * 1024;
const MAX_QUEUED_RECORDS = 64;
const MAX_FILES = 128;

/** One private, exclusively-created file per conversation in a worker activation. */
export class TraceWriter {
  readonly #directory: string;
  readonly #prefix = randomUUID();
  readonly #handles = new Map<number, FileHandle>();
  #tail: Promise<void> = Promise.resolve();
  #bytes = 0;
  #queued = 0;
  #closing = false;
  #warned = false;
  #closePromise?: Promise<void>;
  constructor(directory: string) { this.#directory = directory; }
  warn(): void {
    if (this.#warned) return;
    this.#warned = true;
    console.warn("roam-tap: trace record dropped or local storage unavailable; model execution continues.");
  }
  enqueue(conversationId: number, record: unknown): void {
    if (this.#closing) return;
    let line: string;
    try { line = JSON.stringify(record) + "\n"; } catch { this.warn(); return; }
    const size = Buffer.byteLength(line);
    if (this.#queued >= MAX_QUEUED_RECORDS || this.#bytes + size > MAX_QUEUED_BYTES) { this.warn(); return; }
    this.#bytes += size;
    this.#queued += 1;
    this.#tail = this.#tail.then(async () => {
      try {
        let handle = this.#handles.get(conversationId);
        if (!handle) {
          if (this.#handles.size >= MAX_FILES) { this.warn(); return; }
          await mkdir(this.#directory, { recursive: true, mode: 0o700 });
          const stat = await lstat(this.#directory);
          if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) { this.warn(); return; }
          handle = await open(join(this.#directory, `roam-${this.#prefix}-${conversationId}.jsonl`), "wx", 0o600);
          this.#handles.set(conversationId, handle);
        }
        await handle.writeFile(line, "utf8");
      } catch { this.warn(); }
      finally { this.#queued -= 1; this.#bytes -= size; }
    });
  }
  close(): Promise<void> {
    if (this.#closePromise) return this.#closePromise;
    this.#closing = true;
    this.#closePromise = this.#tail.then(async () => {
      await Promise.allSettled([...this.#handles.values()].map(h => h.close()));
      this.#handles.clear();
    });
    return this.#closePromise;
  }
}
