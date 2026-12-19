const { withAndroidManifest } = require("expo/config-plugins");

/**
 * Garante android:usesCleartextTraffic="true" no AndroidManifest.xml gerado pelo expo prebuild,
 * permitindo conexões http:// e ws:// locais na rede Wi-Fi (ex: ws://192.168.x.x:8765/ws).
 */
module.exports = function withCleartextTraffic(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app) {
      app.$["android:usesCleartextTraffic"] = "true";
    }
    return cfg;
  });
};
