import {requireOptionalNativeModule} from 'expo-modules-core';

/**
 * Native geofencing for store-proximity notifications (android/src/main/java).
 * Optional so Jest and any build without the native module simply skip it.
 */

export type GeofenceStatus =
  | 'registered'
  | 'noStores'
  | 'needsFineLocation'
  | 'needsBackgroundLocation'
  | 'error';

export interface GeofenceStoreEntry {
  key: string; // normalized store name
  name: string; // shown in the notification
  reminderStoreIds: string[]; // every list behind the name
  cachedCount: number; // ranking, and the fallback when the live count fails
}

export interface GeofenceCandidateEntry {
  key: string;
  latitude: number;
  longitude: number;
}

export interface GeofencePool {
  stores: GeofenceStoreEntry[];
  candidates: GeofenceCandidateEntry[];
  reference: {latitude: number; longitude: number};
}

/** What the Debug tab shows about the native side. */
export interface GeofenceDebugStatus {
  notificationsEnabled: boolean;
  permissionProblem: GeofenceStatus | null;
  fenceCount: number;
  referenceLatitude: number | null;
  referenceLongitude: number | null;
  stores: {
    key: string;
    name: string;
    cachedCount: number;
    listCount: number;
    lastNotified: number; // epoch ms, 0 if never
  }[];
}

/**
 * How a simulated arrival ended: "notified:<count>", or why it didn't notify.
 * The same checks a real geofence arrival runs (ProximityNotifier.kt).
 */
export type SimulatedArrivalOutcome =
  | `notified:${number}`
  | 'notMonitored'
  | 'cooldown'
  | 'noReminders'
  | 'inFlight'
  | 'signedOut'
  | 'notificationsOff';

interface NativeModule {
  setPool(poolJson: string): Promise<GeofenceStatus>;
  clear(): Promise<void>;
  permissionProblem(): GeofenceStatus | null;
  debugStatus(): GeofenceDebugStatus;
  debugPostTestNotification(
    storeName: string,
    count: number,
    delaySeconds: number,
  ): Promise<void>;
  debugSimulateArrival(
    storeKey: string,
    ignoreCooldown: boolean,
    delaySeconds: number,
  ): Promise<SimulatedArrivalOutcome>;
  debugResetCooldowns(): void;
}

const native = requireOptionalNativeModule<NativeModule>('AllimGeofence');

export const allimGeofence = {
  isAvailable: native != null,

  async setPool(pool: GeofencePool): Promise<GeofenceStatus> {
    if (!native) {
      return 'error';
    }
    return native.setPool(JSON.stringify(pool));
  },

  async clear(): Promise<void> {
    await native?.clear();
  },

  permissionProblem(): GeofenceStatus | null {
    return native ? native.permissionProblem() : null;
  },

  // ─── Debug tab only (src/screens/debug/DebugScreen.tsx) ────────────────────

  debugStatus(): GeofenceDebugStatus | null {
    return native ? native.debugStatus() : null;
  },

  async debugPostTestNotification(
    storeName: string,
    count: number,
    delaySeconds: number,
  ): Promise<void> {
    await native?.debugPostTestNotification(storeName, count, delaySeconds);
  },

  async debugSimulateArrival(
    storeKey: string,
    ignoreCooldown: boolean,
    delaySeconds: number,
  ): Promise<SimulatedArrivalOutcome | null> {
    return native
      ? native.debugSimulateArrival(storeKey, ignoreCooldown, delaySeconds)
      : null;
  },

  debugResetCooldowns(): void {
    native?.debugResetCooldowns();
  },
};
