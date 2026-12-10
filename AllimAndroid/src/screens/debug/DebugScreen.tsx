import React, {useCallback, useState} from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useFocusEffect} from '@react-navigation/native';

import GradientBackground from '../../components/GradientBackground';
import {
  allimGeofence,
  GeofenceDebugStatus,
} from '../../../modules/allim-geofence';
import {proximityMonitor} from '../../services/proximityMonitor';
import {tutorial} from '../../tutorial/tutorialManager';
import {
  Colors,
  cardStyle,
  inputStyle,
  textPrimary,
  textSecondary,
} from '../../theme/AppTheme';

/**
 * Port of the iOS NotificationDebugTab (HomeView.swift), for testing the
 * "You're near <store>" notification without driving to a store. Only the dev
 * build shows this tab (AppNavigator gates it on __DEV__), as iOS keeps it
 * behind #if DEBUG.
 */

/**
 * Long enough to background the app or lock the phone before it lands, as on
 * iOS — a notification that arrives while Allim is open proves less.
 */
const TEST_FIRE_DELAY_SECONDS = 12;

const OUTCOME_TEXT: Record<string, string> = {
  notMonitored: 'That store is no longer monitored.',
  cooldown: 'In the one-hour cooldown. Turn on "Ignore cooldown" or reset it.',
  noReminders: 'No reminders waiting there, so a real arrival stays silent too.',
  inFlight: 'A check for that store was already running.',
  signedOut: 'Nobody is signed in, so nothing was sent.',
  notificationsOff: 'Notifications are off for Allim.',
};

function describeOutcome(outcome: string | null): string {
  if (!outcome) {
    return 'The native geofence module is not in this build.';
  }
  if (outcome.startsWith('notified:')) {
    const count = outcome.split(':')[1];
    return `Notified, with ${count} reminder(s) counted live.`;
  }
  return OUTCOME_TEXT[outcome] ?? outcome;
}

function permissionText(problem: string | null): string {
  switch (problem) {
    case null:
      return '✅ All the time';
    case 'needsFineLocation':
      return '❌ No precise location';
    case 'needsBackgroundLocation':
      return '⚠️ Not "all the time"';
    default:
      return problem;
  }
}

export default function DebugScreen() {
  const scheme = useColorScheme();
  const [status, setStatus] = useState<GeofenceDebugStatus | null>(null);
  const [storeName, setStoreName] = useState('Target');
  const [reminderCount, setReminderCount] = useState(3);
  const [ignoreCooldown, setIgnoreCooldown] = useState(true);
  const [lastResult, setLastResult] = useState<string | null>(null);

  const reload = useCallback(() => {
    setStatus(allimGeofence.debugStatus());
  }, []);

  useFocusEffect(reload);

  const primary = textPrimary(scheme);
  const secondary = textSecondary(scheme);

  const sendTest = async () => {
    await allimGeofence.debugPostTestNotification(
      storeName,
      reminderCount,
      TEST_FIRE_DELAY_SECONDS,
    );
    setLastResult(
      `Test notification for "${storeName.trim() || 'Test store'}" lands in ${TEST_FIRE_DELAY_SECONDS}s.`,
    );
  };

  const simulate = async (key: string, name: string) => {
    setLastResult(`Arriving at ${name} in ${TEST_FIRE_DELAY_SECONDS}s…`);
    try {
      const outcome = await allimGeofence.debugSimulateArrival(
        key,
        ignoreCooldown,
        TEST_FIRE_DELAY_SECONDS,
      );
      setLastResult(`${name}: ${describeOutcome(outcome)}`);
    } catch (e) {
      setLastResult(`${name}: failed — ${String(e)}`);
    }
    reload();
  };

  const resetCooldowns = () => {
    allimGeofence.debugResetCooldowns();
    reload();
    Alert.alert('Cooldowns reset', 'Every store can notify again right away.');
  };

  const resync = () => {
    proximityMonitor.refresh();
    // The sync waits a couple of seconds to fold updates together.
    setTimeout(reload, 4000);
    setLastResult('Re-syncing geofences…');
  };

  return (
    <View style={{flex: 1}}>
      <GradientBackground />
      <SafeAreaView style={{flex: 1}} edges={['top', 'left', 'right']}>
        <Text style={[styles.title, {color: primary}]}>🔧 Notification Debug</Text>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Section title="Status" scheme={scheme}>
            {!allimGeofence.isAvailable ? (
              <Text style={{color: Colors.red}}>
                The native geofence module is not in this build.
              </Text>
            ) : (
              <>
                <Row
                  label="Notifications"
                  value={status?.notificationsEnabled ? '✅' : '❌'}
                  color={primary}
                />
                <Row
                  label="Location"
                  value={permissionText(status?.permissionProblem ?? null)}
                  color={primary}
                />
                <Row
                  label="Store geofences"
                  value={String(status?.fenceCount ?? 0)}
                  color={primary}
                />
                <Row
                  label="Monitored stores"
                  value={String(status?.stores.length ?? 0)}
                  color={primary}
                />
                <View style={styles.buttonRow}>
                  <SmallButton title="Refresh" onPress={reload} />
                  <SmallButton title="Re-sync geofences" onPress={resync} />
                </View>
              </>
            )}
          </Section>

          <Section
            title="Test notification"
            scheme={scheme}
            footer={`Fires after ${TEST_FIRE_DELAY_SECONDS}s with the real notification's look. Leave the app or lock the phone before it lands.`}>
            <TextInput
              value={storeName}
              onChangeText={setStoreName}
              placeholder="Store name"
              placeholderTextColor={secondary}
              style={[inputStyle(scheme), styles.input]}
            />
            <View style={styles.stepper}>
              <Text style={{color: primary, flex: 1}}>Reminders: {reminderCount}</Text>
              <SmallButton
                title="−"
                onPress={() => setReminderCount(c => Math.max(1, c - 1))}
              />
              <SmallButton
                title="+"
                onPress={() => setReminderCount(c => Math.min(10, c + 1))}
              />
            </View>
            <BigButton title="Send test notification" onPress={sendTest} />
          </Section>

          <Section
            title="Simulate arriving at a saved store"
            scheme={scheme}
            footer="Runs the real arrival path a geofence triggers: the live reminder count from Firestore, the notification check and the post. A store with nothing left to buy stays silent, as it would on the road.">
            <View style={styles.stepper}>
              <Text style={{color: primary, flex: 1}}>Ignore cooldown</Text>
              <Switch value={ignoreCooldown} onValueChange={setIgnoreCooldown} />
            </View>
            {(status?.stores ?? []).length === 0 ? (
              <Text style={{color: secondary}}>
                No stores are monitored yet. Add a store with reminders, then tap
                Re-sync geofences.
              </Text>
            ) : (
              status!.stores.map(store => (
                <Pressable
                  key={store.key}
                  onPress={() => simulate(store.key, store.name)}
                  style={({pressed}) => [styles.storeRow, pressed && {opacity: 0.5}]}>
                  <View style={{flex: 1}}>
                    <Text style={{color: primary, fontWeight: '600'}}>{store.name}</Text>
                    <Text style={{color: secondary, fontSize: 12}}>
                      {store.cachedCount} cached · {store.listCount} list(s)
                      {store.lastNotified > 0
                        ? ` · last notified ${new Date(store.lastNotified).toLocaleString()}`
                        : ''}
                    </Text>
                  </View>
                  <Text style={{color: Colors.blue, fontWeight: '600'}}>Arrive</Text>
                </Pressable>
              ))
            )}
          </Section>

          <Section title="Debug actions" scheme={scheme}>
            <Pressable onPress={resetCooldowns}>
              <Text style={{color: Colors.red, fontWeight: '600'}}>Reset all cooldowns</Text>
            </Pressable>
            <Pressable onPress={tutorial.replay} style={{marginTop: 14}}>
              <Text style={{color: Colors.blue, fontWeight: '600'}}>Replay the tutorial</Text>
            </Pressable>
          </Section>

          {lastResult ? (
            <Section title="Last result" scheme={scheme}>
              <Text style={[styles.mono, {color: primary}]}>{lastResult}</Text>
            </Section>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function Section({
  title,
  footer,
  scheme,
  children,
}: {
  title: string;
  footer?: string;
  scheme: ReturnType<typeof useColorScheme>;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, {color: textSecondary(scheme)}]}>
        {title.toUpperCase()}
      </Text>
      <View style={[cardStyle(scheme), styles.card]}>{children}</View>
      {footer ? (
        <Text style={[styles.footer, {color: textSecondary(scheme)}]}>{footer}</Text>
      ) : null}
    </View>
  );
}

function Row({label, value, color}: {label: string; value: string; color: string}) {
  return (
    <View style={styles.row}>
      <Text style={{color, flex: 1}}>{label}</Text>
      <Text style={{color}}>{value}</Text>
    </View>
  );
}

function SmallButton({title, onPress}: {title: string; onPress: () => void}) {
  return (
    <Pressable
      onPress={onPress}
      style={({pressed}) => [styles.smallButton, pressed && {opacity: 0.5}]}>
      <Text style={styles.smallButtonText}>{title}</Text>
    </Pressable>
  );
}

function BigButton({title, onPress}: {title: string; onPress: () => void}) {
  return (
    <Pressable
      onPress={onPress}
      style={({pressed}) => [styles.bigButton, pressed && {opacity: 0.7}]}>
      <Text style={styles.bigButtonText}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
    paddingVertical: 12,
  },
  scroll: {paddingHorizontal: 16, paddingBottom: 40},
  section: {marginBottom: 20},
  sectionTitle: {fontSize: 12, fontWeight: '600', marginBottom: 6, marginLeft: 4},
  card: {padding: 14, gap: 10},
  footer: {fontSize: 12, marginTop: 6, marginHorizontal: 4},
  row: {flexDirection: 'row', alignItems: 'center'},
  buttonRow: {flexDirection: 'row', gap: 8, marginTop: 4},
  stepper: {flexDirection: 'row', alignItems: 'center', gap: 8},
  input: {marginBottom: 0},
  storeRow: {flexDirection: 'row', alignItems: 'center', paddingVertical: 6},
  smallButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(11,114,133,0.12)',
  },
  smallButtonText: {color: Colors.blue, fontWeight: '600'},
  bigButton: {
    backgroundColor: Colors.blue,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  bigButtonText: {color: '#FFFFFF', fontWeight: '600'},
  mono: {fontFamily: 'monospace', fontSize: 12},
});
