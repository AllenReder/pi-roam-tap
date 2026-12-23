import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { TestContext } from "node:test";

/** Exercise the published source layout, without nested node_modules that Roam rejects as plugin roots. */
export async function stagePlugin(t: TestContext): Promise<string> {
  const root = resolve(import.meta.dirname, "..");
  const dir = await mkdtemp(join(tmpdir(), "roamtap-source-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as { files: string[] };
  for (const entry of ["package.json", ...manifest.files]) {
    await cp(join(root, entry), join(dir, entry), { recursive: true });
  }
  return dir;
}
