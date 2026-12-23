import { isAbsolute } from "node:path";
export type FileConfig = { enabled?: boolean; directory?: string; sessionId?: string };
export type TapConfig = { enabled: boolean; directory: string; sessionId: string };

/** Capture is opt-in and requires an explicit absolute local destination. */
export function resolveConfig(admin: FileConfig, pi: FileConfig): TapConfig {
  const merged = { ...admin, ...pi };
  const directory = merged.directory ?? "";
  return {
    enabled: merged.enabled === true && isAbsolute(directory) && directory.length > 1,
    directory,
    sessionId: merged.sessionId ?? "",
  };
}
