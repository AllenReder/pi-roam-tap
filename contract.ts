import { bool, obj, opt, Server, str } from "@earendil-works/pi-roam/v1";
import { roamTap } from "./plugin.ts";

export const TapFile = obj({ enabled: opt(bool()), directory: opt(str()), sessionId: opt(str()) });
export const TapSettings = roamTap.remote("settings", {
  version: 1, params: {}, hostAddress: () => Server(), admission: obj({}),
  state: { config: obj({ enabled: bool(), directory: str(), sessionId: str() }) },
});
