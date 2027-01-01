import { useState, useEffect, useContext, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Laptop, Smartphone, Phone, ExternalLink, X, AlertTriangle, Bluetooth } from 'lucide-react';
import { AuthContext } from '../context/AuthContext';
import {
  sendRemoteCallHandoff,
  fetchRemoteCallHandoff,
  clearRemoteCallHandoff,
  updateSettings,
} from '../api/apiClient';
import {
  getThisDeviceRole,
  getCallTargetDevice,
  saveCallTargetDevice,
  dialPhoneNumber,
  buildTelUrl,
} from '../utils/contactUtils';
import { triggerImmediateReminderNotification, playShortAlarmSound } from '../utils/notificationAlarmService';

const LAST_HANDLED_CALL_KEY = 'webiox_last_handled_remote_call_v1';

export function CallDeviceSwitcher() {
  const [deviceRole, setDeviceRole] = useState(() => getThisDeviceRole());
  const [callTarget, setCallTarget] = useState(() => getCallTargetDevice());
  const [mobileOnline, setMobileOnline] = useState(false);

  useEffect(() => {
    const syncState = () => {
      setDeviceRole(getThisDeviceRole());
      setCallTarget(getCallTargetDevice());
    };
    window.addEventListener('webiox:call-device-changed', syncState);
    window.addEventListener('storage', syncState);
    return () => {
      window.removeEventListener('webiox:call-device-changed', syncState);
      window.removeEventListener('storage', syncState);
    };
  }, []);

  useEffect(() => {
    if (deviceRole !== 'laptop' || callTarget !== 'mobile') return;
    let active = true;
    const pollStatus = () => {
      fetchRemoteCallHandoff('laptop')
        .then((res) => {
          if (active) setMobileOnline(Boolean(res.data?.mobileOnline));
        })
        .catch(() => {});
    };
    pollStatus();
    const id = setInterval(pollStatus, 12000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [deviceRole, callTarget]);

  const handleSelectTarget = async (target) => {
    const next = saveCallTargetDevice(target);
    setCallTarget(next);
    try {
      await updateSettings({ activeCallDevice: next });
    } catch {
      // non-blocking sync
    }
  };

  if (deviceRole === 'mobile') {
    return (
      <div
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold"
        title="This mobile dials directly & listens for call handoffs from your laptop"
      >
        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
        <Smartphone size={13} className="shrink-0" />
        <span className="hidden xs:inline">Mobile Dialer Ready</span>
      </div>
    );
  }

  return (
    <div
      className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 shadow-xs"
      title={
        callTarget === 'laptop'
          ? 'Calling through Laptop Phone Link (Bluetooth)'
          : mobileOnline
          ? 'Mobile CRM is open & ready to dial from Laptop'
          : 'Mobile mode selected — keep Webiox CRM open on your phone'
      }
    >
      <button
        type="button"
        onClick={() => handleSelectTarget('laptop')}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
          callTarget === 'laptop'
            ? 'bg-slate-900 text-white shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <Laptop size={12} />
        <span>Laptop (BT)</span>
      </button>
      <button
        type="button"
        onClick={() => handleSelectTarget('mobile')}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
          callTarget === 'mobile'
            ? 'bg-emerald-600 text-white shadow-xs'
            : 'text-slate-600 hover:text-emerald-700'
        }`}
      >
        <Smartphone size={12} />
        <span>Mobile</span>
        {callTarget === 'mobile' && (
          <span
            className={`w-1.5 h-1.5 rounded-full ${mobileOnline ? 'bg-lime-300' : 'bg-amber-300'}`}
            title={mobileOnline ? 'Mobile CRM Online' : 'Open Webiox CRM on your phone'}
          />
        )}
      </button>
    </div>
  );
}

export default function RemoteCallManager() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const [incomingCall, setIncomingCall] = useState(null);
  const [offlineWarning, setOfflineWarning] = useState(null);

  // Handoff from Laptop -> Mobile when Mobile mode is active
  useEffect(() => {
    const onDispatch = async (e) => {
      const detail = e?.detail || {};
      if (!detail.phone) return;
      try {
        const res = await sendRemoteCallHandoff({
          phone: detail.phone,
          leadName: detail.leadName || '',
          leadId: detail.leadId || '',
          targetDevice: 'mobile',
        });
        if (!res.data?.mobileOnline) {
          setOfflineWarning({
            phone: detail.phone,
            leadName: detail.leadName || 'Lead',
            reason: 'Mobile CRM app is not open on your phone right now (or Phone Link Bluetooth is disconnected).',
          });
        } else {
          setOfflineWarning(null);
        }
      } catch {
        setOfflineWarning({
          phone: detail.phone,
          leadName: detail.leadName || 'Lead',
          reason: 'Could not reach Mobile CRM over internet — try dialing directly via Phone Link.',
        });
      }
    };

    window.addEventListener('webiox:remote-call-dispatch', onDispatch);
    return () => window.removeEventListener('webiox:remote-call-dispatch', onDispatch);
  }, []);

  useEffect(() => {
    if (!offlineWarning) return;
    const t = setTimeout(() => setOfflineWarning(null), 9000);
    return () => clearTimeout(t);
  }, [offlineWarning]);

  // Listen on Mobile for incoming call handoffs from Laptop
  const checkIncomingCall = useCallback(async () => {
    if (!user || getThisDeviceRole() !== 'mobile') return;
    try {
      const { data } = await fetchRemoteCallHandoff('mobile');
      const rc = data?.remoteCall;
      if (!rc?.callId || !rc?.phone || rc.targetDevice !== 'mobile') return;

      const lastId = localStorage.getItem(LAST_HANDLED_CALL_KEY);
      if (lastId === rc.callId) return;

      localStorage.setItem(LAST_HANDLED_CALL_KEY, rc.callId);
      clearRemoteCallHandoff(rc.callId).catch(() => {});

      setIncomingCall(rc);
      playShortAlarmSound().catch(() => {});
      dialPhoneNumber(rc.phone, { forceLocal: true, leadName: rc.leadName, leadId: rc.leadId });
      triggerImmediateReminderNotification(
        `📲 Call from Laptop: ${rc.leadName || rc.phone}`,
        `Tap to dial ${rc.phone} on your mobile`,
        { important: true, leadId: rc.leadId || '' }
      ).catch(() => {});
    } catch {
      // silent polling error
    }
  }, [user]);

  useEffect(() => {
    if (!user || getThisDeviceRole() !== 'mobile') return;
    const t = setTimeout(checkIncomingCall, 400);
    const intervalId = setInterval(() => {
      checkIncomingCall();
    }, 2200);
    window.addEventListener('focus', checkIncomingCall);
    document.addEventListener('visibilitychange', checkIncomingCall);

    return () => {
      clearTimeout(t);
      clearInterval(intervalId);
      window.removeEventListener('focus', checkIncomingCall);
      document.removeEventListener('visibilitychange', checkIncomingCall);
    };
  }, [user, checkIncomingCall]);

  return (
    <>
      {offlineWarning && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-[85] bg-amber-950 text-white border border-amber-400/50 rounded-2xl shadow-2xl p-3.5 animate-in slide-in-from-bottom-4">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center justify-center shrink-0">
                <AlertTriangle size={17} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-amber-300">Mobile CRM Not Open on Phone</p>
                <p className="text-[11px] text-amber-100/90 mt-0.5 leading-snug">{offlineWarning.reason}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOfflineWarning(null)}
              className="p-1 text-amber-300 hover:text-white rounded-lg"
            >
              <X size={15} />
            </button>
          </div>
          <div className="flex items-center gap-2 mt-3">
            <button
              type="button"
              onClick={() => {
                saveCallTargetDevice('laptop');
                dialPhoneNumber(offlineWarning.phone, { forceLocal: true });
                setOfflineWarning(null);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition-colors"
            >
              <Bluetooth size={13} /> Dial via Phone Link Now
            </button>
          </div>
        </div>
      )}

      {incomingCall && (
        <div className="fixed top-4 right-3 left-3 sm:left-auto sm:right-4 sm:w-96 z-[86] bg-emerald-950 text-white border-2 border-emerald-400 rounded-2xl shadow-2xl p-4 animate-in slide-in-from-top-4">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0">
                <Phone size={19} className="animate-bounce" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300 border border-emerald-400/40">
                  Call from Laptop
                </span>
                <h4 className="font-extrabold text-sm mt-1 truncate">
                  {incomingCall.leadName || 'Incoming Dial Request'}
                </h4>
                <p className="text-xs text-emerald-200 font-mono mt-0.5">{incomingCall.phone}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIncomingCall(null)}
              className="p-1 text-emerald-300 hover:text-white rounded-lg"
            >
              <X size={16} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <a
              href={buildTelUrl(incomingCall.phone) || '#'}
              onClick={() => setIncomingCall(null)}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition-colors"
            >
              <Phone size={14} /> Dial Now
            </a>
            {incomingCall.leadId ? (
              <button
                type="button"
                onClick={() => {
                  const lid = incomingCall.leadId;
                  setIncomingCall(null);
                  navigate(`/leads/${lid}`);
                }}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-colors"
              >
                <ExternalLink size={13} /> Open Lead
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIncomingCall(null)}
                className="flex items-center justify-center py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-colors"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
