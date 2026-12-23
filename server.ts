import { allow, constant, contribute, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { configFile, ConfigFiles, defineConfigFile, type LayerRead } from "@earendil-works/pi-roam/v1/server";
import { TapFile, TapSettings } from "./contract.ts";
import { roamTap } from "./plugin.ts";
import { resolveConfig, type FileConfig } from "./src/config.ts";

const reporter = roamTap.id("config-report");
const file = defineConfigFile({ name: "allen.roamtap.json", format: "jsonc", schema: TapFile, display: {}, reporters: [reporter] });
function read(layer: LayerRead<FileConfig>): FileConfig {
  return (layer.kind === "read" ? layer.value : layer.kind === "unreadable" ? { enabled: false } : undefined) ?? {};
}
export default defineFacet((host, self) => {
  self.contribute(ConfigFiles, [file]);
  contribute(host, reporter, (own) => {
    const config = configFile(own, file);
    own.on(own.follow(config.attach), ({ value }) => { config.report({ generation: value.generation, reporter, entries: [] }); });
  });
  host.serve(TapSettings, (_params, _principal, _admitted, own) => {
    const state = own.follow(configFile(own, file).attach);
    return { config: own.derive([state], ([value]) => resolveConfig(read(value.layers.admin), read(value.layers.pi))) };
  }, { admit: (_params, principal) => constant(principal.kind === "worker" ? allow({}) : deny("worker only")) });
});
