const { withAndroidManifest } = require("expo/config-plugins");

/** Lets the app talk to the Mac helper over plain http on the home Wi-Fi; Android blocks that by default. */
module.exports = function withLocalNetwork(config) {
  return withAndroidManifest(config, (config) => {
    const app = config.modResults.manifest.application?.[0];
    if (app) app.$["android:usesCleartextTraffic"] = "true";
    return config;
  });
};
