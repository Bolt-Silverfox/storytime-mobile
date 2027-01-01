import appJson from "../app.json";

type ExpoConfig = typeof appJson.expo;
type IosOptions = { useFrameworks?: string; disableSPM?: boolean };
type PluginEntry = string | [string, { ios?: IosOptions }?];

const withDynamicConfig = require("../app.config.js").default as (ctx: {
  config: ExpoConfig;
}) => ExpoConfig;

const plugins = withDynamicConfig({ config: appJson.expo })
  .plugins as PluginEntry[];

const iosOptions = (name: string): IosOptions | undefined => {
  const entry = plugins.find((p) => Array.isArray(p) && p[0] === name);
  return Array.isArray(entry) ? entry[1]?.ios : undefined;
};

describe("Firebase iOS linkage", () => {
  it("opts Firebase out of Swift Package Manager while pods link as static frameworks", () => {
    expect(iosOptions("expo-build-properties")?.useFrameworks).toBe("static");
    expect(iosOptions("@react-native-firebase/app")?.disableSPM).toBe(true);
  });
});
