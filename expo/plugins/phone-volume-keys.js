const { withMainActivity } = require("expo/config-plugins");

const EVENT = "macRemoteVolumeKey";

const IMPORTS = ["import android.view.KeyEvent", "import com.facebook.react.ReactApplication"];

const METHOD = `
  // Mac Remote: while the app is open, the phone's volume buttons are handed to the app
  // (as "${EVENT}" events) instead of changing the phone's own volume.
  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    val key = when (event.keyCode) {
      KeyEvent.KEYCODE_VOLUME_UP -> "up"
      KeyEvent.KEYCODE_VOLUME_DOWN -> "down"
      else -> null
    }
    val context = (application as? ReactApplication)?.reactHost?.currentReactContext
    if (key == null || context == null) return super.dispatchKeyEvent(event)
    if (event.action == KeyEvent.ACTION_DOWN) context.emitDeviceEvent("${EVENT}", key)
    return true
  }
`;

/** Adds the volume-button handler to MainActivity.kt; running it twice changes nothing. */
function addVolumeKeys(source) {
  if (source.includes(EVENT)) return source;
  const packageLine = /^package .*$/m.exec(source);
  const end = source.lastIndexOf("}");
  if (!packageLine || end < 0) throw new Error("phone-volume-keys: MainActivity.kt has an unexpected shape");
  const body = source.slice(0, end) + METHOD + source.slice(end);
  const at = packageLine.index + packageLine[0].length;
  const missing = IMPORTS.filter((line) => !body.includes(line));
  return body.slice(0, at) + "\n\n" + missing.join("\n") + body.slice(at);
}

module.exports = function withPhoneVolumeKeys(config) {
  return withMainActivity(config, (config) => {
    if (config.modResults.language !== "kt") throw new Error("phone-volume-keys: MainActivity must be Kotlin");
    config.modResults.contents = addVolumeKeys(config.modResults.contents);
    return config;
  });
};
module.exports.addVolumeKeys = addVolumeKeys;
