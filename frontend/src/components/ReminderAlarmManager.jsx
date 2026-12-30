import { useState, useEffect, useCallback, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, Phone, Clock, X, Volume2, ExternalLink, AlarmClock } from 'lucide-react';
import { LocalNotifications } from '@capacitor/local-notifications';
import { AuthContext } from '../context/AuthContext';
import { getLeads, getCachedLeads } from '../api/apiClient';
import {
  isNativeCapacitor,
  getAlarmSettings,
  getNotificationPermissionStatus,
  requestRealNotificationPermission,
  syncNativeLeadNotifications,
  findDueActiveReminder,
  markReminderFired,
  snoozeReminder,
  triggerImmediateReminderNotification,
  getLeadReminderDateTime,
  playShortAlarmSound,
  isImportantLeadReminder,
} from '../utils/notificationAlarmService';
import { extractMobileNumbers, formatReminderTimeDisplay, getCleanOwnerName, buildTelUrl, dialPhoneNumber } from '../utils/contactUtils';

export function ReminderBellControl() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [permStatus, setPermStatus] = useState(() => getNotificationPermissionStatus());
  const [upcomingList, setUpcomingList] = useState([]);

  const refreshUpcoming = useCallback(() => {
    const cached = getCachedLeads() || [];
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const list = cached
      .filter((l) => {
        const s = String(l?.status || '').toLowerCase();
        return l?.followupDate && s !== 'won' && s !== 'lost' && s !== 'permanently lost';
      })
      .map((l) => ({
        lead: l,
        dt: getLeadReminderDateTime(l),
      }))
      .filter((item) => item.dt && item.dt >= todayStart)
      .sort((a, b) => Number(isImportantLeadReminder(b.lead)) - Number(isImportantLeadReminder(a.lead)) || a.dt - b.dt)
      .slice(0, 8);

    setUpcomingList(list);
    setPermStatus(getNotificationPermissionStatus());
  }, []);

  useEffect(() => {
    refreshUpcoming();
    const id = setInterval(refreshUpcoming, 15000);
    return () => clearInterval(id);
  }, [refreshUpcoming]);

  const importantCount = upcomingList.filter((i) => isImportantLeadReminder(i.lead)).length;
  const badgeCount = importantCount > 0 ? importantCount : upcomingList.length;

  const handleEnableNotifications = async () => {
    const res = await requestRealNotificationPermission();
    setPermStatus(res);
    if (res === 'granted' || res === 'native') {
      const cached = getCachedLeads() || [];
      syncNativeLeadNotifications(cached);
      await triggerImmediateReminderNotification(
        '🔔 Webiox Alerts Active!',
        'You will get real notifications & short alarms for your scheduled calls and meetings.',
        { important: true }
      );
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          refreshUpcoming();
          setOpen((prev) => !prev);
        }}
        title="Reminders & Alarm Alerts"
        className={`relative p-2 rounded-xl border transition-colors ${
          importantCount > 0
            ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
        }`}
      >
        {importantCount > 0 ? <BellRing size={18} className="animate-pulse" /> : <Bell size={18} />}
        {badgeCount > 0 && (
          <span className={`absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold text-white flex items-center justify-center ${
            importantCount > 0 ? 'bg-amber-600' : 'bg-indigo-600'
          }`}>
            {badgeCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="fixed md:absolute right-3 left-3 md:left-auto md:right-0 top-16 md:top-12 md:w-88 z-50 bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            <div className="p-3.5 bg-slate-900 text-white flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                  <AlarmClock size={14} className="text-amber-400" />
                  Reminders & Meeting Alarms
                </h4>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Alarms ring only for Meetings & Important work. Follow-ups notify quietly.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => playShortAlarmSound()}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-amber-300 flex items-center gap-1"
                  title="Test short alarm chime"
                >
                  <Volume2 size={12} /> Test
                </button>
                <button type="button" onClick={() => setOpen(false)} className="text-slate-400 hover:text-white p-1">
                  <X size={15} />
                </button>
              </div>
            </div>

            {permStatus !== 'granted' && permStatus !== 'native' && permStatus !== 'unsupported' && (
              <div className="p-3 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-900">Allow alerts so calls don't miss!</span>
                <button
                  type="button"
                  onClick={handleEnableNotifications}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
                >
                  Enable
                </button>
              </div>
            )}

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {upcomingList.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No upcoming timed calls or meetings scheduled.
                </div>
              ) : (
                upcomingList.map(({ lead, dt }) => {
                  const id = String(lead._id || lead.id || '');
                  const timeStr = lead.followupTime ? formatReminderTimeDisplay(lead.followupTime) : '10:00 AM';
                  const dateLabel = dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        navigate(`/leads/${id}`);
                      }}
                      className="w-full text-left p-3 hover:bg-slate-50 transition-colors flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isImportantLeadReminder(lead) ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-extrabold border border-amber-200">
                              🔔 ALARM
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold border border-slate-200">
                              Notify Only
                            </span>
                          )}
                          <span className="text-xs font-bold text-slate-900 truncate">{lead.name}</span>
                        </div>
                        <p className="text-[11px] font-semibold text-indigo-600 mt-0.5 truncate">
                          {lead.followupLabel || 'Scheduled Follow-up'}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                          <Clock size={11} /> {dateLabel} at {timeStr}
                        </p>
                      </div>
                      <ExternalLink size={13} className="text-slate-300 shrink-0 mt-1" />
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function ReminderAlarmManager() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const [activeAlert, setActiveAlert] = useState(null);

  const checkDueReminders = useCallback(async () => {
    if (!user || user.role === 'linkedin' || user.role === 'google') return;
    const settings = getAlarmSettings();
    if (!settings.enabled) return;

    let list = getCachedLeads();
    if (!Array.isArray(list) || list.length === 0) {
      try {
        const res = await getLeads();
        list = Array.isArray(res.data) ? res.data : (res.data?.leads || []);
      } catch {
        return;
      }
    }

    syncNativeLeadNotifications(list);

    const due = findDueActiveReminder(list);
    if (!due) return;

    if (Array.isArray(due.groupedItems) && due.groupedItems.length > 1) {
      due.groupedItems.forEach((item) => markReminderFired(item.key));
    } else {
      markReminderFired(due.key);
    }
    setActiveAlert(due);

    const timeLabel = due.lead.followupTime ? formatReminderTimeDisplay(due.lead.followupTime) : '10:00 AM';
    const owner = getCleanOwnerName(due.lead.ownerName);

    if (Array.isArray(due.groupedItems) && due.groupedItems.length > 1) {
      const namesPreview = due.groupedItems.slice(0, 3).map((i) => i.lead.name).join(', ');
      const extraCount = due.groupedItems.length > 3 ? ` +${due.groupedItems.length - 3} more` : '';
      await triggerImmediateReminderNotification(
        `📋 ${due.groupedItems.length} Follow-ups Due (${timeLabel})`,
        `${namesPreview}${extraCount}`,
        { important: false }
      );
      return;
    }

    const title = due.isImportant
      ? `🚨 MEETING / IMPORTANT ALARM (${timeLabel}): ${due.lead.name}`
      : `📋 Follow-up Notification (${timeLabel}): ${due.lead.name}`;
    const body = [
      due.lead.followupLabel || (due.isImportant ? 'Important meeting / urgent call' : 'Scheduled follow-up'),
      owner ? `Contact: ${owner}` : '',
      due.lead.city || '',
    ].filter(Boolean).join(' • ');

    await triggerImmediateReminderNotification(title, body, {
      important: due.isImportant,
      leadId: String(due.lead._id || due.lead.id || ''),
    });
  }, [user]);

  useEffect(() => {
    if (!user || user.role === 'linkedin' || user.role === 'google') return;

    let listenerHandle = null;
    if (isNativeCapacitor()) {
      requestRealNotificationPermission().catch(() => {});
      LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const leadId = event?.notification?.extra?.leadId;
        const route = event?.notification?.extra?.route;
        if (leadId) {
          navigate(`/leads/${leadId}`);
        } else if (route) {
          navigate(route);
        }
      }).then((handle) => {
        listenerHandle = handle;
      }).catch(() => {});
    }

    const initialTimer = setTimeout(checkDueReminders, 2500);
    const intervalId = setInterval(checkDueReminders, 20000);
    const onFocus = () => checkDueReminders();
    window.addEventListener('focus', onFocus);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      if (listenerHandle?.remove) listenerHandle.remove();
    };
  }, [user, navigate, checkDueReminders]);

  if (!activeAlert?.lead) return null;

  const lead = activeAlert.lead;
  const leadId = String(lead._id || lead.id || '');
  const numbers = extractMobileNumbers(lead.mobile);
  const timeDisplay = lead.followupTime ? formatReminderTimeDisplay(lead.followupTime) : '10:00 AM';
  const isGroupedFollowup = Array.isArray(activeAlert.groupedItems) && activeAlert.groupedItems.length > 1;

  return (
    <div className="fixed top-4 right-3 left-3 sm:left-auto sm:right-4 sm:w-96 z-[80] animate-in slide-in-from-top-4">
      <div className={`rounded-2xl shadow-2xl border-2 p-4 ${
        activeAlert.isImportant
          ? 'bg-slate-900 border-amber-400 text-white'
          : 'bg-white border-indigo-200 text-slate-900'
      }`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              activeAlert.isImportant ? 'bg-amber-500 text-slate-950' : 'bg-indigo-50 text-indigo-700'
            }`}>
              {activeAlert.isImportant ? <BellRing size={20} className="animate-bounce" /> : <Bell size={20} />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                  activeAlert.isImportant ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40' : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                }`}>
                  {activeAlert.isImportant ? 'Meeting / Important Alarm 🔔' : 'Follow-up Notification'} • {timeDisplay}
                </span>
              </div>
              {isGroupedFollowup ? (
                <>
                  <h4 className="font-extrabold text-sm mt-1">
                    {activeAlert.groupedItems.length} Follow-ups Scheduled Today
                  </h4>
                  <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">
                    {activeAlert.groupedItems.slice(0, 3).map((i) => i.lead.name).join(', ')}
                    {activeAlert.groupedItems.length > 3 ? ` +${activeAlert.groupedItems.length - 3} more` : ''}
                  </p>
                </>
              ) : (
                <>
                  <h4 className="font-extrabold text-sm mt-1 truncate">{lead.name}</h4>
                  <p className={`text-xs font-semibold mt-0.5 ${activeAlert.isImportant ? 'text-amber-300' : 'text-indigo-600'}`}>
                    {lead.followupLabel || (activeAlert.isImportant ? 'Important scheduled meeting / call' : 'Scheduled follow-up')}
                  </p>
                  {getCleanOwnerName(lead.ownerName) && (
                    <p className={`text-[11px] mt-0.5 ${activeAlert.isImportant ? 'text-slate-300' : 'text-slate-500'}`}>
                      Owner: {getCleanOwnerName(lead.ownerName)}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveAlert(null)}
            className={`p-1 rounded-lg ${activeAlert.isImportant ? 'text-slate-400 hover:text-white' : 'text-slate-400 hover:text-slate-700'}`}
          >
            <X size={16} />
          </button>
        </div>

        {isGroupedFollowup ? (
          <div className="grid grid-cols-2 gap-2 mt-3.5">
            <button
              type="button"
              onClick={() => {
                setActiveAlert(null);
                navigate('/followups');
              }}
              className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-colors"
            >
              <ExternalLink size={13} /> Open Follow-ups
            </button>
            <button
              type="button"
              onClick={() => setActiveAlert(null)}
              className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl text-xs font-bold border bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700 transition-colors"
            >
              Dismiss
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2 mt-3.5">
          {numbers.length > 0 && (
            <a
              href={buildTelUrl(numbers[0]) || '#'}
              onClick={(e) => {
                e.preventDefault();
                setActiveAlert(null);
                dialPhoneNumber(numbers[0]);
              }}
              className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
            >
              <Phone size={13} /> Call
            </a>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveAlert(null);
              navigate(`/leads/${leadId}`);
            }}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-colors"
          >
            <ExternalLink size={13} /> Open
          </button>
          <button
            type="button"
            onClick={() => {
              snoozeReminder(activeAlert.key, 15);
              setActiveAlert(null);
            }}
            className={`flex items-center justify-center gap-1 py-2 px-2 rounded-xl text-xs font-bold border transition-colors ${
              activeAlert.isImportant
                ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
            }`}
          >
            <Clock size={12} /> 15m
          </button>
        </div>
        )}
      </div>
    </div>
  );
}
