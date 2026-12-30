import { useState, useEffect, useContext, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Laptop, Smartphone, Phone, ExternalLink, X, Bluetooth } from 'lucide-react';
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
import { triggerImmediateReminderNotification } from '../utils/notificationAlarmService';

const LAST_HANDLED_CALL_KEY = 'webiox_last_handled_remote_call_v1';

export function CallDeviceSwitcher() {
  const [deviceRole, setDeviceRole] = useState(() => getThisDeviceRole());
  const [callTarget, setCallTarget] = useState(() => getCallTargetDevice());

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
        title="This mobile dials directly & receives call handoffs from your laptop"
      >
        <Smartphone size={13} className="shrink-0" />
        <span className="hidden xs:inline">Mobile Dialer</span>
      </div>
    );
  }

  return (
    <div
      className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 shadow-xs"
      title="Choose which device places & talks on calls when you click Call on laptop"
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
      </button>
    </div>
  );
}

export default function RemoteCallManager() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const [sentToast, setSentToast] = useState(null);
  const [incomingCall, setIncomingCall] = useState(null);

  // Listen on Laptop for outgoing remote call dispatches
  useEffect(() => {
    const onDispatch = async (e) => {
      const detail = e?.detail || {};
      if (!detail.phone) return;
      setSentToast({
        status: 'sending',
        phone: detail.phone,
        leadName: detail.leadName || 'Lead',
        leadId: detail.leadId || '',
      });
      try {
        await sendRemoteCallHandoff({
          phone: detail.phone,
          leadName: detail.leadName || '',
          leadId: detail.leadId || '',
          targetDevice: 'mobile',
        });
        setSentToast({
          status: 'sent',
          phone: detail.phone,
          leadName: detail.leadName || 'Lead',
          leadId: detail.leadId || '',
        });
      } catch {
        setSentToast({
          status: 'error',
          phone: detail.phone,
          leadName: detail.leadName || 'Lead',
          leadId: detail.leadId || '',
        });
      }
    };

    window.addEventListener('webiox:remote-call-dispatch', onDispatch);
    return () => window.removeEventListener('webiox:remote-call-dispatch', onDispatch);
  }, []);

  // Auto-hide Laptop sent toast after 10s
  useEffect(() => {
    if (!sentToast) return;
    const t = setTimeout(() => setSentToast(null), 10000);
    return () => clearTimeout(t);
  }, [sentToast]);

  // Listen on Mobile for incoming call handoffs from Laptop
  const checkIncomingCall = useCallback(async () => {
    if (!user || getThisDeviceRole() !== 'mobile') return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    try {
      const { data } = await fetchRemoteCallHandoff();
      const rc = data?.remoteCall;
      if (!rc?.callId || !rc?.phone || rc.targetDevice !== 'mobile') return;

      const lastId = localStorage.getItem(LAST_HANDLED_CALL_KEY);
      if (lastId === rc.callId) return;

      localStorage.setItem(LAST_HANDLED_CALL_KEY, rc.callId);
      clearRemoteCallHandoff(rc.callId).catch(() => {});

      setIncomingCall(rc);
      dialPhoneNumber(rc.phone, { forceLocal: true, leadName: rc.leadName, leadId: rc.leadId });
      triggerImmediateReminderNotification(
        `📲 Call from Laptop: ${rc.leadName || rc.phone}`,
        `Tap to dial ${rc.phone} on your mobile`,
        { important: false, leadId: rc.leadId || '' }
      ).catch(() => {});
    } catch {
      // silent polling error
    }
  }, [user]);

  useEffect(() => {
    if (!user || getThisDeviceRole() !== 'mobile') return;
    const t = setTimeout(checkIncomingCall, 600);
    const intervalId = setInterval(checkIncomingCall, 2500);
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
      {sentToast && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-[85] bg-slate-900 text-white border border-emerald-500/40 rounded-2xl shadow-2xl p-3.5 animate-in slide-in-from-bottom-4">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <Smartphone size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-emerald-300">
                  {sentToast.status === 'sending'
                    ? 'Sending call to your Mobile...'
                    : sentToast.status === 'error'
                    ? 'Could not reach Mobile — dial on Laptop'
                    : '📲 Sent to Your Mobile CRM!'}
                </p>
                <p className="text-sm font-bold text-white truncate mt-0.5">{sentToast.leadName}</p>
                <p className="text-xs text-slate-300 font-mono">{sentToast.phone}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSentToast(null)}
              className="p-1 text-slate-400 hover:text-white rounded-lg"
            >
              <X size={15} />
            </button>
          </div>
          <div className="flex items-center gap-2 mt-3">
            <button
              type="button"
              onClick={() => {
                dialPhoneNumber(sentToast.phone, { forceLocal: true });
                setSentToast(null);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors"
            >
              <Bluetooth size={13} /> Dial on Laptop Instead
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
