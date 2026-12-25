import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

const IMPORTANT_CHANNEL_ID = 'webiox-important-alarms';
const FOLLOWUP_CHANNEL_ID = 'webiox-followups';
const SETTINGS_KEY = 'webiox_alarm_settings_v1';
const FIRED_REMINDERS_KEY = 'webiox_fired_reminders_v1';
const SNOOZED_REMINDERS_KEY = 'webiox_snoozed_reminders_v1';

let channelsInitialized = false;
let audioCtx = null;

export function isNativeCapacitor() {
  try {
    return Boolean(Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export function getAlarmSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        enabled: parsed.enabled !== false,
        alarmSoundEnabled: parsed.alarmSoundEnabled !== false,
        importantOnlyAlarm: Boolean(parsed.importantOnlyAlarm),
      };
    }
  } catch {
    // ignore storage errors
  }
  return { enabled: true, alarmSoundEnabled: true, importantOnlyAlarm: false };
}

export function saveAlarmSettings(nextSettings) {
  const merged = { ...getAlarmSettings(), ...nextSettings };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }
  return merged;
}

export function getLeadReminderDateTime(lead) {
  if (!lead?.followupDate) return null;
  const base = new Date(lead.followupDate);
  if (isNaN(base.getTime())) return null;

  const year = base.getFullYear();
  const month = base.getMonth();
  const day = base.getDate();

  let hours = 10;
  let minutes = 0;
  const timeStr = String(lead.followupTime || '').trim();
  const match = timeStr.match(/^(\d{1,2}):(\d{2})$/);
  if (match) {
    hours = Math.min(23, Math.max(0, parseInt(match[1], 10)));
    minutes = Math.min(59, Math.max(0, parseInt(match[2], 10)));
  }

  return new Date(year, month, day, hours, minutes, 0, 0);
}

export function getLeadReminderKey(lead) {
  const id = String(lead?._id || lead?.id || '');
  const dt = getLeadReminderDateTime(lead);
  if (!id || !dt) return '';
  return `${id}:${dt.toISOString()}`;
}

export function getNotificationPermissionStatus() {
  if (isNativeCapacitor()) return 'native';
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestRealNotificationPermission() {
  if (isNativeCapacitor()) {
    try {
      const perm = await LocalNotifications.requestPermissions();
      await ensureAndroidNotificationChannels();
      return perm?.display === 'granted' ? 'granted' : (perm?.display || 'denied');
    } catch (err) {
      console.warn('Capacitor permission check error:', err);
      return 'denied';
    }
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export async function ensureAndroidNotificationChannels() {
  if (!isNativeCapacitor() || channelsInitialized) return;
  try {
    await LocalNotifications.createChannel({
      id: IMPORTANT_CHANNEL_ID,
      name: 'Important Call & Meeting Alarms',
      description: 'High-priority reminders with short alarm tone for important calls and meetings.',
      importance: 5,
      visibility: 1,
      vibration: true,
      sound: 'webiox_alarm',
    });
    await LocalNotifications.createChannel({
      id: FOLLOWUP_CHANNEL_ID,
      name: 'Follow-up Reminders',
      description: 'Scheduled CRM follow-up alerts.',
      importance: 4,
      visibility: 1,
      vibration: true,
    });
    channelsInitialized = true;
  } catch (err) {
    console.warn('Failed to create Android notification channels:', err);
  }
}

/**
 * Plays a clean, pleasant ~3.2 second multi-chime short alarm via Web Audio API
 * (works 100% offline in Capacitor WebView and browsers without external audio downloads).
 */
export async function playShortAlarmSound() {
  try {
    if (isNativeCapacitor()) {
      Haptics.impact({ style: ImpactStyle.Heavy }).catch(() => {});
      setTimeout(() => Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {}), 350);
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([180, 90, 180, 90, 240]);
    }
  } catch {
    // ignore vibration errors
  }

  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    const now = audioCtx.currentTime;
    // Two repeating 3-note chimes for ~3.2s short alarm feel
    const pattern = [
      { offset: 0.0, freq: 880, dur: 0.14 },
      { offset: 0.18, freq: 1174.66, dur: 0.14 },
      { offset: 0.36, freq: 1567.98, dur: 0.28 },
      { offset: 0.95, freq: 880, dur: 0.14 },
      { offset: 1.13, freq: 1174.66, dur: 0.14 },
      { offset: 1.31, freq: 1567.98, dur: 0.28 },
      { offset: 1.95, freq: 987.77, dur: 0.15 },
      { offset: 2.15, freq: 1318.51, dur: 0.15 },
      { offset: 2.35, freq: 1760, dur: 0.4 },
    ];

    pattern.forEach(({ offset, freq, dur }) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + offset);

      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.24, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.03);
    });
    return true;
  } catch (err) {
    console.warn('Audio playback skipped (waiting for user gesture):', err);
    return false;
  }
}

function stableNotificationId(keyStr) {
  let hash = 0;
  for (let i = 0; i < keyStr.length; i++) {
    hash = ((hash << 5) - hash) + keyStr.charCodeAt(i);
    hash |= 0;
  }
  return (Math.abs(hash) % 2000000000) + 100;
}

export async function triggerImmediateReminderNotification(title, body, { important = true, leadId = '' } = {}) {
  const settings = getAlarmSettings();
  if (settings.alarmSoundEnabled && (important || !settings.importantOnlyAlarm)) {
    playShortAlarmSound();
  }

  if (isNativeCapacitor()) {
    try {
      await ensureAndroidNotificationChannels();
      const perm = await LocalNotifications.checkPermissions();
      if (perm?.display === 'granted') {
        await LocalNotifications.schedule({
          notifications: [
            {
              id: stableNotificationId(`now:${leadId || title}:${Date.now()}`),
              title,
              body,
              channelId: important ? IMPORTANT_CHANNEL_ID : FOLLOWUP_CHANNEL_ID,
              sound: important ? 'webiox_alarm' : undefined,
              extra: leadId ? { leadId } : undefined,
              schedule: { at: new Date(Date.now() + 250) },
            },
          ],
        });
      }
    } catch (err) {
      console.warn('Native notification trigger failed:', err);
    }
    return;
  }

  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    try {
      const notif = new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: leadId ? `webiox-lead-${leadId}` : 'webiox-reminder',
        requireInteraction: Boolean(important),
      });
      notif.onclick = () => {
        window.focus();
        if (leadId) {
          window.location.href = `/leads/${leadId}`;
        }
        notif.close();
      };
    } catch (err) {
      console.warn('Browser notification trigger failed:', err);
    }
  }
}

export async function syncNativeLeadNotifications(leads = []) {
  if (!isNativeCapacitor() || !Array.isArray(leads)) return;
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm?.display !== 'granted') return;
    await ensureAndroidNotificationChannels();

    const pending = await LocalNotifications.getPending();
    if (pending?.notifications?.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    }

    const nowMs = Date.now();
    const maxFutureMs = nowMs + 14 * 24 * 60 * 60 * 1000;
    const toSchedule = [];

    for (const lead of leads) {
      const statusLower = String(lead?.status || '').toLowerCase();
      if (!lead?.followupDate || statusLower === 'won' || statusLower === 'lost' || statusLower === 'permanently lost') {
        continue;
      }
      const remindAt = getLeadReminderDateTime(lead);
      if (!remindAt) continue;
      const ms = remindAt.getTime();
      if (ms <= nowMs + 5000 || ms > maxFutureMs) continue;

      const leadId = String(lead._id || lead.id || '');
      const important = Boolean(lead.followupImportant);
      const label = (lead.followupLabel || '').trim();
      const timeStr = remindAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const title = important
        ? `🔔 IMPORTANT (${timeStr}): ${lead.name}`
        : `📞 Follow-up (${timeStr}): ${lead.name}`;
      const body = [
        label ? `Reminder: ${label}` : 'Scheduled follow-up call',
        lead.ownerName ? `Owner: ${lead.ownerName}` : '',
        lead.city || '',
      ].filter(Boolean).join(' • ');

      toSchedule.push({
        id: stableNotificationId(`main:${leadId}:${ms}`),
        title,
        body,
        channelId: important ? IMPORTANT_CHANNEL_ID : FOLLOWUP_CHANNEL_ID,
        sound: important ? 'webiox_alarm' : undefined,
        extra: { leadId },
        schedule: { at: remindAt, allowWhileIdle: true },
      });

      // Early 5-minute heads-up for important calls & meetings (e.g. 10am call / Monday meeting)
      const earlyMs = ms - 5 * 60 * 1000;
      if (important && earlyMs > nowMs + 5000) {
        toSchedule.push({
          id: stableNotificationId(`early:${leadId}:${ms}`),
          title: `⏰ In 5 mins: ${label || lead.name}`,
          body: `${lead.name}${lead.ownerName ? ` (${lead.ownerName})` : ''} at ${timeStr}`,
          channelId: FOLLOWUP_CHANNEL_ID,
          extra: { leadId },
          schedule: { at: new Date(earlyMs), allowWhileIdle: true },
        });
      }
    }

    if (toSchedule.length > 0) {
      await LocalNotifications.schedule({ notifications: toSchedule.slice(0, 60) });
    }
  } catch (err) {
    console.warn('syncNativeLeadNotifications failed:', err);
  }
}

export function getFiredRemindersMap() {
  try {
    return JSON.parse(localStorage.getItem(FIRED_REMINDERS_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function markReminderFired(key) {
  if (!key) return;
  try {
    const map = getFiredRemindersMap();
    map[key] = Date.now();
    // Prune entries older than 7 days
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const k of Object.keys(map)) {
      if (map[k] < cutoff) delete map[k];
    }
    localStorage.setItem(FIRED_REMINDERS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getSnoozedRemindersMap() {
  try {
    return JSON.parse(localStorage.getItem(SNOOZED_REMINDERS_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function snoozeReminder(key, minutes = 15) {
  if (!key) return;
  try {
    const map = getSnoozedRemindersMap();
    map[key] = Date.now() + minutes * 60 * 1000;
    localStorage.setItem(SNOOZED_REMINDERS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function findDueActiveReminder(leads = []) {
  if (!Array.isArray(leads) || leads.length === 0) return null;
  const now = Date.now();
  const firedMap = getFiredRemindersMap();
  const snoozedMap = getSnoozedRemindersMap();

  const dueList = [];
  for (const lead of leads) {
    const statusLower = String(lead?.status || '').toLowerCase();
    if (!lead?.followupDate || statusLower === 'won' || statusLower === 'lost' || statusLower === 'permanently lost') {
      continue;
    }
    const dt = getLeadReminderDateTime(lead);
    if (!dt) continue;
    const remindMs = dt.getTime();
    const diffMs = now - remindMs;
    // Trigger if due within the last 2 hours OR snooze expired
    const key = getLeadReminderKey(lead);
    const snoozeUntil = snoozedMap[key];
    const isSnoozedStill = snoozeUntil && now < snoozeUntil;
    if (isSnoozedStill) continue;

    const alreadyFired = Boolean(firedMap[key]);
    if (snoozeUntil && now >= snoozeUntil) {
      // Snoozed reminder just woke back up!
      dueList.push({ lead, remindAt: dt, key, isImportant: Boolean(lead.followupImportant), viaSnooze: true });
      continue;
    }

    if (!alreadyFired && diffMs >= -30000 && diffMs <= 2 * 60 * 60 * 1000) {
      dueList.push({ lead, remindAt: dt, key, isImportant: Boolean(lead.followupImportant), viaSnooze: false });
    }
  }

  if (dueList.length === 0) return null;
  dueList.sort((a, b) => Number(b.isImportant) - Number(a.isImportant) || a.remindAt - b.remindAt);
  return dueList[0];
}
