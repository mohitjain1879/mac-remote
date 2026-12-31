const { withMainActivity } = require("expo/config-plugins");

const MARK = "macRemoteShared";
const HOST = "mac-remote-share";

const IMPORTS = [
  "import android.content.Intent",
  "import android.net.Uri",
  "import android.os.Bundle",
  "import android.provider.OpenableColumns",
  "import org.json.JSONArray",
  "import org.json.JSONObject",
];

const methods = (scheme) => `
  // Mac Remote: files another app shares to this one are turned into an app link
  // ("${scheme}://${HOST}?items=...") carrying each file's address, name and size, which
  // app/+native-intent.ts reads. No file is copied; the sharing app's read grant stays with this app.
  private fun ${MARK}(intent: Intent?): Intent? {
    val action = intent?.action
    if (intent == null || (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE)) return intent
    // Reopened from the recent-apps list: the same share must not be sent a second time.
    if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return intent
    val uris = ArrayList<Uri>()
    try {
      if (action == Intent.ACTION_SEND) {
        intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.add(it) }
      } else {
        intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.addAll(it) }
      }
      val clip = intent.clipData
      if (uris.isEmpty() && clip != null) {
        for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let { uris.add(it) }
      }
    } catch (e: Exception) {
      // An extra this app cannot read counts as nothing shared.
    }
    val items = JSONArray()
    for (uri in uris) {
      var name: String? = null
      var size = -1L
      try {
        contentResolver.query(uri, null, null, null, null)?.use { row ->
          if (row.moveToFirst()) {
            val nameAt = row.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (nameAt >= 0 && !row.isNull(nameAt)) name = row.getString(nameAt)
            val sizeAt = row.getColumnIndex(OpenableColumns.SIZE)
            if (sizeAt >= 0 && !row.isNull(sizeAt)) size = row.getLong(sizeAt)
          }
        }
      } catch (e: Exception) {
        // The sharing app did not say; the last part of the address is used instead.
      }
      items.put(JSONObject().put("uri", uri.toString()).put("name", name ?: uri.lastPathSegment ?: "file").put("size", size))
    }
    val link = "${scheme}://${HOST}?id=" + System.nanoTime() + "&items=" + Uri.encode(items.toString())
    return Intent(Intent.ACTION_VIEW, Uri.parse(link))
  }

  override fun onNewIntent(intent: Intent) {
    val incoming = ${MARK}(intent) ?: intent
    setIntent(incoming)
    super.onNewIntent(incoming)
  }
`;

const ON_CREATE = /override fun onCreate\(savedInstanceState: Bundle\?\) \{\n/;

/** Adds the share handling to MainActivity.kt; running it twice changes nothing. */
function addSharedFiles(source, scheme) {
  if (source.includes(MARK)) return source;
  const packageLine = /^package .*$/m.exec(source);
  const end = source.lastIndexOf("}");
  if (!packageLine || end < 0 || !ON_CREATE.test(source) || source.includes("fun onNewIntent")) {
    throw new Error("receive-shared-files: MainActivity.kt has an unexpected shape");
  }
  // A share that starts the app is read before React Native looks at the launch intent.
  // An activity Android is restoring has already handled its share.
  const created = source.replace(ON_CREATE, (line) => `${line}    if (savedInstanceState == null) ${MARK}(intent)?.let { setIntent(it) }\n`);
  const last = created.lastIndexOf("}");
  const body = created.slice(0, last) + methods(scheme) + created.slice(last);
  const at = packageLine.index + packageLine[0].length;
  const missing = IMPORTS.filter((line) => !body.includes(line));
  return body.slice(0, at) + "\n\n" + missing.join("\n") + body.slice(at);
}

module.exports = function withSharedFiles(config) {
  const scheme = Array.isArray(config.scheme) ? config.scheme[0] : config.scheme;
  if (!scheme) throw new Error("receive-shared-files: app.json needs a scheme");
  return withMainActivity(config, (config) => {
    if (config.modResults.language !== "kt") throw new Error("receive-shared-files: MainActivity must be Kotlin");
    config.modResults.contents = addSharedFiles(config.modResults.contents, scheme);
    return config;
  });
};
module.exports.addSharedFiles = addSharedFiles;
