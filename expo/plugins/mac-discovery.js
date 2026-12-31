const fs = require('fs');
const path = require('path');
const { withDangerousMod, withMainApplication, withAndroidManifest } = require('expo/config-plugins');

function registerPackage(source) {
  if (source.includes('add(MacRemoteDiscoveryPackage())')) return source;
  const marker = 'PackageList(this).packages.apply {';
  if (!source.includes(marker)) throw new Error('mac-discovery: MainApplication package list has an unexpected shape');
  return source.replace(marker, `${marker}\n              add(MacRemoteDiscoveryPackage())`);
}
module.exports = function withMacDiscovery(config) {
  config = withMainApplication(config, (c) => {
    c.modResults.contents = registerPackage(c.modResults.contents);
    return c;
  });
  config = withAndroidManifest(config, (c) => {
    // SDK 58's generated target is 36: no local-network runtime permission is required.
    // If the target is raised to 37+, add ACCESS_LOCAL_NETWORK together with the target change.
    const list = c.modResults.manifest['uses-permission'] ||= [];
    for (const name of ['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE']) {
      if (!list.some((p) => p.$['android:name'] === name)) list.push({ $: { 'android:name': name } });
    }
    return c;
  });
  return withDangerousMod(config, ['android', (c) => {
    const pkg = c.android.package;
    const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/java', ...pkg.split('.'));
    fs.mkdirSync(dir, { recursive: true });
    const template = fs.readFileSync(path.join(__dirname, 'MacRemoteDiscovery.kt'), 'utf8');
    fs.writeFileSync(path.join(dir, 'MacRemoteDiscovery.kt'), template.replace('__PACKAGE__', pkg));
    return c;
  }]);
};
module.exports.registerPackage = registerPackage;
