/**
 * Kitchen timers started from step chips (Phase 1). A small app-wide store:
 * several timers can run at once, they survive leaving the recipe (and an app
 * reload, via AsyncStorage), and each one rings through a local notification
 * scheduled for its end time, so it fires even with the phone locked.
 *
 * Timers are personal to this device; nothing is shared with the household.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

export interface KitchenTimer {
  id: string;
  /** What the timer is for, e.g. "Lomo saltado". */
  recipeTitle: string;
  recipeId: string | null;
  /** 1-based step number it was started from. */
  step: number;
  /** The chip text, e.g. "3 min". */
  label: string;
  durationSeconds: number;
  /** Epoch ms when it rings. */
  endsAt: number;
  /** Native notification id, so Stop can cancel it. */
  notificationId: string | null;
}

const STORAGE_KEY = 'mealy:kitchen-timers:v1';
/** A finished timer stays on screen (ringing) this long unless stopped. */
const KEEP_FINISHED_MS = 30 * 60 * 1000;

let timers: KitchenTimer[] = [];
const listeners = new Set<() => void>();
let loaded = false;

function emit() {
  for (const l of listeners) l();
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(timers)).catch(() => {});
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  void AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      if (!raw) return;
      const saved = JSON.parse(raw) as KitchenTimer[];
      const now = Date.now();
      const keep = saved.filter((t) => t.endsAt + KEEP_FINISHED_MS > now);
      // Started in this session before the load finished: keep those too.
      const ids = new Set(timers.map((t) => t.id));
      timers = [...timers, ...keep.filter((t) => !ids.has(t.id))];
      for (const t of timers) if (t.endsAt > now) scheduleWebAlert(t);
      for (const l of listeners) l();
    })
    .catch(() => {});
}

function subscribe(listener: () => void) {
  ensureLoaded();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => timers;

/** All timers, soonest first. */
export function useKitchenTimers(): KitchenTimer[] {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Epoch ms, re-rendering every second while `active`. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export interface TimerCopy {
  /** Notification title, e.g. "Time's up · 3 min". */
  doneTitle: string;
  /** Notification body, e.g. "Lomo saltado · step 3". */
  doneBody: string;
}

export async function startTimer(
  input: Omit<KitchenTimer, 'id' | 'endsAt' | 'notificationId'>,
  copy: TimerCopy
): Promise<KitchenTimer> {
  ensureLoaded();
  const timer: KitchenTimer = {
    ...input,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    endsAt: Date.now() + input.durationSeconds * 1000,
    notificationId: null,
  };
  timers = [...timers, timer].sort((a, b) => a.endsAt - b.endsAt);
  emit();
  timer.notificationId = await scheduleAlert(timer, copy);
  timers = timers.map((t) => (t.id === timer.id ? { ...t, notificationId: timer.notificationId } : t));
  emit();
  return timer;
}

export function addMinute(id: string, copy: TimerCopy) {
  const t = timers.find((x) => x.id === id);
  if (!t) return;
  void cancelAlert(t);
  const base = Math.max(t.endsAt, Date.now());
  const next: KitchenTimer = { ...t, endsAt: base + 60_000, durationSeconds: t.durationSeconds + 60, notificationId: null };
  timers = timers.map((x) => (x.id === id ? next : x)).sort((a, b) => a.endsAt - b.endsAt);
  emit();
  void scheduleAlert(next, copy).then((nid) => {
    timers = timers.map((x) => (x.id === id ? { ...x, notificationId: nid } : x));
    emit();
  });
}

export function stopTimer(id: string) {
  const t = timers.find((x) => x.id === id);
  if (t) void cancelAlert(t);
  timers = timers.filter((x) => x.id !== id);
  emit();
}

/** Drop finished timers older than the keep window (called by the tray). */
export function pruneTimers(now: number) {
  const keep = timers.filter((t) => t.endsAt + KEEP_FINISHED_MS > now);
  if (keep.length !== timers.length) {
    timers = keep;
    emit();
  }
}

// ---------------------------------------------------------------------------
// Alerts: expo-notifications on iOS/Android, the browser Notification API on web.

const webTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
const webCopy = new Map<string, TimerCopy>();

function scheduleWebAlert(t: KitchenTimer, copy?: TimerCopy) {
  if (Platform.OS !== 'web') return;
  if (copy) webCopy.set(t.id, copy);
  const c = webCopy.get(t.id);
  if (!c) return;
  clearTimeout(webTimeouts.get(t.id));
  webTimeouts.set(
    t.id,
    setTimeout(() => {
      try {
        const N = (globalThis as { Notification?: typeof Notification }).Notification;
        if (N && N.permission === 'granted') new N(c.doneTitle, { body: c.doneBody });
      } catch {
        // No notifications in this browser: the tray still shows "done".
      }
    }, Math.max(0, t.endsAt - Date.now()))
  );
}

let handlerSet = false;

async function scheduleAlert(t: KitchenTimer, copy: TimerCopy): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      const N = (globalThis as { Notification?: typeof Notification }).Notification;
      if (N && N.permission === 'default') await N.requestPermission();
    } catch {
      // ignore
    }
    scheduleWebAlert(t, copy);
    return null;
  }
  try {
    const Notifications = await import('expo-notifications');
    if (!handlerSet) {
      handlerSet = true;
      // Ring in the foreground too: the cook is usually in the app.
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldPlaySound: true,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      });
    }
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) {
      const asked = await Notifications.requestPermissionsAsync();
      if (!asked.granted) return null;
    }
    return await Notifications.scheduleNotificationAsync({
      content: { title: copy.doneTitle, body: copy.doneBody, sound: true },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: Math.max(1, Math.round((t.endsAt - Date.now()) / 1000)),
      },
    });
  } catch {
    // Notifications unavailable: the on-screen timer still counts down.
    return null;
  }
}

async function cancelAlert(t: KitchenTimer) {
  if (Platform.OS === 'web') {
    clearTimeout(webTimeouts.get(t.id));
    webTimeouts.delete(t.id);
    return;
  }
  if (!t.notificationId) return;
  try {
    const Notifications = await import('expo-notifications');
    await Notifications.cancelScheduledNotificationAsync(t.notificationId);
  } catch {
    // ignore
  }
}
