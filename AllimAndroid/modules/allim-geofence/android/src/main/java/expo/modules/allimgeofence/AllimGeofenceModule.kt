package expo.modules.allimgeofence

import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * JS entry point. JS owns finding the stores and their branches (Firestore
 * listeners, the cached Places lookup); native owns the geofences and
 * everything that has to happen while the app is closed.
 */
class AllimGeofenceModule : Module() {
  private val context
    get() = requireNotNull(appContext.reactContext) { "React context is not available" }

  override fun definition() = ModuleDefinition {
    Name("AllimGeofence")

    /**
     * Replace the monitored stores and their candidate branches, then register
     * fences ranked from `reference`. Resolves to a GeofenceRegistrar STATUS_.
     */
    AsyncFunction("setPool") { poolJson: String, promise: Promise ->
      if (!GeofenceStore.savePool(context, poolJson)) {
        promise.reject(CodedException("ERR_BAD_POOL", "Geofence pool is not valid JSON", null))
        return@AsyncFunction
      }
      GeofenceRegistrar.restore(context).addOnCompleteListener { task ->
        promise.resolve(if (task.isSuccessful) task.result else GeofenceRegistrar.STATUS_ERROR)
      }
    }

    /** Stop monitoring and forget the account's stores (sign-out). */
    AsyncFunction("clear") { promise: Promise ->
      GeofenceRegistrar.clear(context).addOnCompleteListener { promise.resolve(null) }
    }

    /** What would stop geofences working right now, or null if nothing. */
    Function("permissionProblem") {
      GeofenceRegistrar.permissionProblem(context)
    }

    // ─── Debug tab (src/screens/debug) ─────────────────────────────────────
    // Only the dev build shows that tab; these stay harmless if called anyway.

    /** What the geofences are working from right now. */
    Function("debugStatus") {
      val app = context.applicationContext
      val reference = GeofenceStore.reference(app)
      mapOf(
        "notificationsEnabled" to NotificationManagerCompat.from(app).areNotificationsEnabled(),
        "permissionProblem" to GeofenceRegistrar.permissionProblem(app),
        "fenceCount" to GeofenceStore.fenceCount(app),
        "referenceLatitude" to reference?.first,
        "referenceLongitude" to reference?.second,
        "stores" to GeofenceStore.stores(app).values.sortedBy { it.name.lowercase() }.map { store ->
          mapOf(
            "key" to store.key,
            "name" to store.name,
            "cachedCount" to store.cachedCount,
            "listCount" to store.reminderStoreIds.size,
            "lastNotified" to GeofenceStore.lastNotified(app, store.key).toDouble(),
          )
        },
      )
    }

    /**
     * Post the arrival notification for a typed-in store after [delaySeconds],
     * long enough to leave the app or lock the phone first.
     */
    AsyncFunction("debugPostTestNotification") { storeName: String, count: Int, delaySeconds: Double, promise: Promise ->
      val app = context.applicationContext
      Handler(Looper.getMainLooper()).postDelayed(
        { ProximityNotifier.postTest(app, storeName, count) },
        (delaySeconds * 1000).toLong().coerceAtLeast(0),
      )
      promise.resolve(null)
    }

    /**
     * Run the real arrival path for a monitored store after [delaySeconds]:
     * the live reminder count from Firestore, the notification check and the
     * post. Resolves to a ProximityNotifier OUTCOME_ value once it has run.
     */
    AsyncFunction("debugSimulateArrival") { storeKey: String, ignoreCooldown: Boolean, delaySeconds: Double, promise: Promise ->
      val app = context.applicationContext
      Thread {
        try {
          Thread.sleep((delaySeconds * 1000).toLong().coerceAtLeast(0))
          promise.resolve(ProximityNotifier.handleArrival(app, storeKey, ignoreCooldown))
        } catch (e: Exception) {
          promise.reject(CodedException("ERR_SIMULATE", e.message ?: "Simulated arrival failed", e))
        }
      }.start()
    }

    /** Let every store notify again without waiting out the hour. */
    Function("debugResetCooldowns") {
      GeofenceStore.clearCooldowns(context.applicationContext)
    }
  }
}
