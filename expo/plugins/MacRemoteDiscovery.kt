package __PACKAGE__

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import java.net.Inet4Address
import java.util.ArrayDeque

class MacRemoteDiscoveryPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(MacRemoteDiscovery(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

@Suppress("DEPRECATION")
class MacRemoteDiscovery(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context), LifecycleEventListener {
  private val main = Handler(Looper.getMainLooper())
  private val nsd = context.getSystemService(android.content.Context.NSD_SERVICE) as NsdManager
  private var scan: String? = null
  private var listener: NsdManager.DiscoveryListener? = null
  private val pending = ArrayDeque<NsdServiceInfo>()
  private val present = mutableSetOf<String>()
  private val attempts = mutableMapOf<String, Int>()
  private var resolving = false
  private var generation = 0
  private var resolveTimer: Runnable? = null
  init { context.addLifecycleEventListener(this) }
  override fun getName() = "MacRemoteDiscovery"
  @ReactMethod fun needsPermission(promise: Promise) {
    promise.resolve(Build.VERSION.SDK_INT >= 37 && context.applicationInfo.targetSdkVersion >= 37)
  }
  // Android reports the type as "_x._tcp.", "._x._tcp" or "_x._tcp" depending on its version, so the name alone is the key.
  private fun key(info: NsdServiceInfo) = info.serviceName
  private fun event(token: String, kind: String, fill: (WritableMap) -> Unit = {}) {
    if (scan != token) return
    val value = Arguments.createMap().apply { putString("scan", token); putString("kind", kind); fill(this) }
    context.emitDeviceEvent("macRemoteDiscovery", value)
  }
  @ReactMethod fun start(token: String, promise: Promise) { main.post {
    stopCurrent()
    scan = token
    val current = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(type: String) {}
      override fun onDiscoveryStopped(type: String) {}
      override fun onStartDiscoveryFailed(type: String, error: Int) { main.post {
        if (scan == token) { event(token, "error") { it.putString("reason", "failed") }; stopCurrent() }
      } }
      override fun onStopDiscoveryFailed(type: String, error: Int) {}
      override fun onServiceFound(info: NsdServiceInfo) { main.post {
        if (scan != token) return@post
        if (present.add(key(info)) && pending.size < 64) { pending.add(info); resolveNext(token) }
      } }
      override fun onServiceLost(info: NsdServiceInfo) { main.post {
        if (scan != token) return@post
        present.remove(key(info)); pending.removeAll { key(it) == key(info) }
        event(token, "lost") { it.putString("id", key(info)) }
      } }
    }
    listener = current
    try { nsd.discoverServices("_macremote._tcp", NsdManager.PROTOCOL_DNS_SD, current); promise.resolve(null) }
    catch (error: SecurityException) { stopCurrent(); promise.reject("denied", "Local network access is not allowed", error) }
    catch (error: Exception) { stopCurrent(); promise.reject("failed", "Could not start discovery", error) }
  } }
  private fun resolveNext(token: String) {
    if (scan != token || resolving || pending.isEmpty()) return
    val info = pending.removeFirst()
    resolving = true
    val revision = generation
    var finished = false
    val id = key(info)
    // One unanswered or busy resolve is tried again a little later; it never ends the scan.
    fun again() {
      val tries = (attempts[id] ?: 0) + 1
      attempts[id] = tries
      if (tries >= 3) return
      main.postDelayed({
        if (scan == token && generation == revision && present.contains(id)) { pending.add(info); resolveNext(token) }
      }, 700)
    }
    fun finish(retry: Boolean) {
      if (finished) return
      finished = true
      if (scan != token || generation != revision) return
      resolveTimer?.let { main.removeCallbacks(it) }; resolveTimer = null
      if (retry) again()
      resolving = false; resolveNext(token)
    }
    val timeout = Runnable { finish(true) }
    resolveTimer = timeout; main.postDelayed(timeout, 4000)
    try { nsd.resolveService(info, object : NsdManager.ResolveListener {
      override fun onResolveFailed(service: NsdServiceInfo, error: Int) { main.post { finish(true) } }
      override fun onServiceResolved(service: NsdServiceInfo) { main.post {
        var sent = false
        if (!finished && scan == token && generation == revision && present.contains(id)) {
          // A Mac announces IPv4 and IPv6; newer Android lists every address, so pick the IPv4 one.
          val hosts = if (Build.VERSION.SDK_INT >= 34) service.hostAddresses else listOfNotNull(service.host)
          val host = hosts.firstOrNull { it is Inet4Address }
          if (host != null && service.port in 1..65535) {
            val device = Arguments.createMap().apply {
              putString("id", id); putString("name", info.serviceName)
              putString("host", host.hostAddress); putInt("port", service.port)
            }
            event(token, "found") { it.putMap("device", device) }
            sent = true
          }
        }
        finish(!sent)
      } }
    }) } catch (error: Exception) { finish(true) }
  }
  @ReactMethod fun stop(token: String) { main.post { if (scan == token) stopCurrent() } }
  private fun stopCurrent() {
    scan = null; generation++
    resolveTimer?.let { main.removeCallbacks(it) }; resolveTimer = null
    listener?.let { try { nsd.stopServiceDiscovery(it) } catch (_: Exception) {} }
    listener = null; pending.clear(); present.clear(); attempts.clear(); resolving = false
  }
  override fun onHostPause() { main.post { stopCurrent() } }
  override fun onHostResume() {}
  override fun onHostDestroy() { main.post { stopCurrent() } }
  override fun invalidate() { context.removeLifecycleEventListener(this); main.post { stopCurrent() }; super.invalidate() }
}
