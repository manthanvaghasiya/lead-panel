import React, { useState, useEffect, useContext } from 'react';
import { getSettings, updateSettings } from '../api/apiClient';
import { AuthContext } from '../context/AuthContext';
import { DEFAULT_PORTFOLIO_LIBRARY, setCachedPortfolioLibrary } from '../utils/portfolioLibrary';
import { Settings as SettingsIcon, Save, Plus, Trash2, AlertCircle, KeyRound, Globe, ExternalLink, BellRing, Volume2, PhoneCall, Zap, Laptop, Smartphone } from 'lucide-react';
import {
  getWhatsAppOpenMode,
  saveWhatsAppOpenMode,
  getThisDeviceRole,
  saveThisDeviceRole,
  getCallTargetDevice,
  saveCallTargetDevice,
  dialPhoneNumber,
  openWhatsAppChat,
} from '../utils/contactUtils';
import {
  getAlarmSettings,
  saveAlarmSettings,
  getNotificationPermissionStatus,
  requestRealNotificationPermission,
  triggerImmediateReminderNotification,
  playShortAlarmSound,
  isNativeCapacitor,
} from '../utils/notificationAlarmService';

function Settings() {
  const { user } = useContext(AuthContext);
  const [keys, setKeys] = useState(['']);
  const [newAccessPin, setNewAccessPin] = useState('');
  const [hasAccessPin, setHasAccessPin] = useState(false);
  const [portfolioLibrary, setPortfolioLibrary] = useState(DEFAULT_PORTFOLIO_LIBRARY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [alarmSettings, setAlarmSettings] = useState(() => getAlarmSettings());
  const [notifPermission, setNotifPermission] = useState(() => getNotificationPermissionStatus());
  const [waMode, setWaMode] = useState(() => getWhatsAppOpenMode());
  const [deviceRole, setDeviceRole] = useState(() => getThisDeviceRole());
  const [callTargetDevice, setCallTargetDevice] = useState(() => getCallTargetDevice());

  const handleChangeWaMode = (mode) => {
    setWaMode(saveWhatsAppOpenMode(mode));
  };

  const handleChangeDeviceRole = (role) => {
    setDeviceRole(saveThisDeviceRole(role));
    window.dispatchEvent(new CustomEvent('webiox:call-device-changed', { detail: role }));
  };

  const handleChangeCallTarget = async (target) => {
    const saved = saveCallTargetDevice(target);
    setCallTargetDevice(saved);
    try {
      await updateSettings({ activeCallDevice: saved });
    } catch {
      // non-blocking
    }
  };

  const handleToggleAlarmSetting = (patch) => {
    const updated = saveAlarmSettings(patch);
    setAlarmSettings(updated);
  };

  const handleEnableNotificationsAndTest = async () => {
    const perm = await requestRealNotificationPermission();
    setNotifPermission(perm);
    await triggerImmediateReminderNotification(
      '🔔 Webiox Test Alarm & Notification',
      'Sample 10:00 AM Call / Monday Meeting reminder alert is working!',
      { important: true }
    );
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const { data } = await getSettings();
      if (data && data.geminiApiKeys && data.geminiApiKeys.length > 0) {
        setKeys(data.geminiApiKeys);
      } else {
        setKeys(['']);
      }
      setHasAccessPin(Boolean(data?.hasAccessPin));
      if (data?.portfolioLibrary?.categories?.length) {
        setPortfolioLibrary(data.portfolioLibrary);
        setCachedPortfolioLibrary(data.portfolioLibrary);
      }
    } catch (err) {
      console.error('Failed to fetch settings:', err);
      setMessage({ type: 'error', text: 'Failed to load settings.' });
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    const trimmedPin = newAccessPin.trim();
    if (trimmedPin && !/^\d{6}$/.test(trimmedPin)) {
      setMessage({ type: 'error', text: 'Access PIN must be exactly 6 digits.' });
      return;
    }

    try {
      setSaving(true);
      setMessage('');
      const validKeys = keys.filter((k) => k.trim().length > 0);
      const payload = {
        geminiApiKeys: validKeys,
        portfolioLibrary,
      };
      if (trimmedPin) {
        payload.newAccessPin = trimmedPin;
      }
      const { data } = await updateSettings(payload);
      setKeys(validKeys.length > 0 ? validKeys : ['']);
      if (data?.portfolioLibrary?.categories?.length) {
        setPortfolioLibrary(data.portfolioLibrary);
        setCachedPortfolioLibrary(data.portfolioLibrary);
      } else {
        setCachedPortfolioLibrary(portfolioLibrary);
      }
      if (trimmedPin) {
        setNewAccessPin('');
        setHasAccessPin(Boolean(data?.hasAccessPin ?? true));
      }
      setMessage({
        type: 'success',
        text: trimmedPin
          ? 'Settings, Portfolio Library, and 6-digit Access PIN saved successfully.'
          : 'Settings and Portfolio Library saved successfully.',
      });
    } catch (err) {
      console.error('Failed to save settings:', err);
      setMessage({ type: 'error', text: err.response?.data?.message || 'Failed to save settings.' });
    } finally {
      setSaving(false);
    }
  };

  const updateKey = (index, value) => {
    const newKeys = [...keys];
    newKeys[index] = value;
    setKeys(newKeys);
  };

  const addKey = () => {
    setKeys([...keys, '']);
  };

  const removeKey = (index) => {
    const newKeys = keys.filter((_, i) => i !== index);
    setKeys(newKeys.length > 0 ? newKeys : ['']);
  };

  const updateCategoryLink = (catIndex, linkIndex, field, value) => {
    setPortfolioLibrary((prev) => {
      const categories = prev.categories.map((cat, cIdx) => {
        if (cIdx !== catIndex) return cat;
        const links = (cat.links || []).map((lnk, lIdx) =>
          lIdx === linkIndex ? { ...lnk, [field]: value } : lnk
        );
        return { ...cat, links };
      });
      return { ...prev, categories };
    });
  };

  const addCategoryLink = (catIndex) => {
    setPortfolioLibrary((prev) => {
      const categories = prev.categories.map((cat, cIdx) => {
        if (cIdx !== catIndex) return cat;
        return {
          ...cat,
          links: [...(cat.links || []), { title: '', url: '', isOwn: true }],
        };
      });
      return { ...prev, categories };
    });
  };

  const removeCategoryLink = (catIndex, linkIndex) => {
    setPortfolioLibrary((prev) => {
      const categories = prev.categories.map((cat, cIdx) => {
        if (cIdx !== catIndex) return cat;
        return {
          ...cat,
          links: (cat.links || []).filter((_, lIdx) => lIdx !== linkIndex),
        };
      });
      return { ...prev, categories };
    });
  };

  if (loading) {
    return <div className="flex justify-center items-center h-64 text-slate-500">Loading Settings...</div>;
  }

  return (
    <div className="max-w-5xl mx-auto flex flex-col gap-6 pb-10">
      <div className="flex items-center gap-3 mb-2">
        <div className="p-3 bg-cyan-100 text-cyan-700 rounded-xl">
          <SettingsIcon size={24} />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">System Settings</h1>
          <p className="text-sm text-slate-500">Manage AI keys, Webiox Portfolio & Live Demo links, and login PIN.</p>
        </div>
      </div>

      {/* AI & PIN Configuration Card */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-100 flex flex-col gap-2">
          <h2 className="text-lg font-bold text-slate-800">AI Configuration</h2>
          <p className="text-sm text-slate-500">
            Configure your Gemini API keys here. The system automatically rotates keys and switches if one hits rate limits.
          </p>
        </div>

        <div className="p-6 flex flex-col gap-4">
          <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
            Gemini API Keys
          </label>

          <div className="flex flex-col gap-3">
            {keys.map((key, index) => (
              <div key={index} className="flex items-center gap-2">
                <div className="flex-1">
                  <input
                    type="text"
                    value={key}
                    onChange={(e) => updateKey(index, e.target.value)}
                    placeholder="e.g. AIzaSyB..."
                    className="w-full text-sm font-medium bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-500 transition-all text-slate-700 placeholder:text-slate-400 font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => removeKey(index)}
                  className="p-2.5 text-rose-500 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors border border-rose-100"
                  title="Remove Key"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-start mt-2">
            <button
              type="button"
              onClick={addKey}
              className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-cyan-600 bg-cyan-50 hover:bg-cyan-100 rounded-lg transition-colors border border-cyan-100"
            >
              <Plus size={16} />
              Add Another API Key
            </button>
          </div>
        </div>

        {user?.role === 'admin' && (
          <div className="p-6 border-t border-slate-100 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                <KeyRound size={15} className="text-indigo-600" />
                6-Digit Login Access PIN
              </label>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                {hasAccessPin ? 'Active PIN Configured' : 'Default PIN Active'}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Change the 6-digit PIN required on the Quick Department Access login screen. Leave blank to keep the existing PIN.
            </p>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={newAccessPin}
              onChange={(e) => setNewAccessPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Enter new 6-digit PIN"
              className="w-full sm:w-72 text-sm font-bold tracking-[0.3em] bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-800 placeholder:text-slate-400 placeholder:tracking-normal placeholder:font-normal font-mono"
            />
          </div>
        )}
      </div>

      {/* Real Notifications & Short Alarm Card */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <BellRing size={18} className="text-amber-500" />
              Real Notifications & Important Call Alarm
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Plays a short alarm chime and fires a real alert for scheduled calls (e.g. 10am Call, Monday Meeting).
            </p>
          </div>
          <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
            notifPermission === 'granted' || notifPermission === 'native'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-amber-50 text-amber-800 border-amber-200'
          }`}>
            {isNativeCapacitor()
              ? 'Android Capacitor Native'
              : notifPermission === 'granted'
              ? 'Alerts Enabled'
              : 'Permission Needed'}
          </span>
        </div>
        <div className="p-4 sm:p-6 flex flex-col gap-3">
          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <div>
              <span className="text-sm font-bold text-slate-800">Enable Scheduled Reminder Popups</span>
              <p className="text-xs text-slate-500">Show urgent popup cards when a lead follow-up time arrives</p>
            </div>
            <input
              type="checkbox"
              checked={alarmSettings.enabled}
              onChange={(e) => handleToggleAlarmSetting({ enabled: e.target.checked })}
              className="w-5 h-5 accent-indigo-600"
            />
          </label>
          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <div>
              <span className="text-sm font-bold text-slate-800">Play Short Alarm Sound on Due Calls</span>
              <p className="text-xs text-slate-500">Rings a 3-second chime & vibrates on phone when an alarm fires</p>
            </div>
            <input
              type="checkbox"
              checked={alarmSettings.alarmSoundEnabled}
              onChange={(e) => handleToggleAlarmSetting({ alarmSoundEnabled: e.target.checked })}
              className="w-5 h-5 accent-amber-500"
            />
          </label>
          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-50/60 border border-amber-200 cursor-pointer">
            <div>
              <span className="text-sm font-bold text-slate-800">Ring Alarm ONLY for Meetings, Important & Emergency</span>
              <p className="text-xs text-slate-600">Regular follow-ups only show a quiet notification (no alarm ring)</p>
            </div>
            <input
              type="checkbox"
              checked={alarmSettings.importantOnlyAlarm}
              onChange={(e) => handleToggleAlarmSetting({ importantOnlyAlarm: e.target.checked })}
              className="w-5 h-5 accent-amber-500"
            />
          </label>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={handleEnableNotificationsAndTest}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-xs transition-colors"
            >
              <BellRing size={14} /> Enable Alerts & Test Meeting Alarm
            </button>
            <button
              type="button"
              onClick={() =>
                triggerImmediateReminderNotification(
                  '📋 Follow-up Notification (No Alarm)',
                  'Regular follow-ups show this quiet notification without ringing the alarm.',
                  { important: false }
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold border border-indigo-200 transition-colors"
            >
              Test Quiet Follow-up Notification
            </button>
            <button
              type="button"
              onClick={() => playShortAlarmSound()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold border border-slate-200 transition-colors"
            >
              <Volume2 size={14} /> Test Short Alarm Sound
            </button>
          </div>
        </div>
      </div>

      {/* Fast Phone Link Calling & Instant WhatsApp Card */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <Zap size={18} className="text-emerald-600" />
              Fast WhatsApp & Laptop Phone Link Calling
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Open WhatsApp App directly without launching Chrome tabs, and dial via your connected Phone Link mobile in 1 click.
            </p>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            Zero Chrome Hang
          </span>
        </div>
        <div className="p-4 sm:p-6 flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleChangeWaMode('app')}
              className={`text-left p-3.5 rounded-xl border-2 transition-all ${
                waMode === 'app'
                  ? 'bg-emerald-50 border-emerald-500 shadow-xs'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-slate-900">⚡ WhatsApp App Direct (Recommended)</span>
                {waMode === 'app' && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white">Active</span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Launches WhatsApp Desktop / Mobile app directly in 0.2s — does not open extra Chrome tabs or slow down your PC.
              </p>
            </button>
            <button
              type="button"
              onClick={() => handleChangeWaMode('web')}
              className={`text-left p-3.5 rounded-xl border-2 transition-all ${
                waMode === 'web'
                  ? 'bg-indigo-50 border-indigo-500 shadow-xs'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-slate-900">🌐 WhatsApp Web (Reuse 1 Tab)</span>
                {waMode === 'web' && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white">Active</span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Use only if WhatsApp Desktop is not installed — always reuses 1 single Chrome tab instead of opening many.
              </p>
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <PhoneCall size={13} className="text-indigo-600" />
                  Which Device Should Call & Talk? (Both Devices Supported)
                </span>
                <p className="text-xs text-slate-500 mt-0.5">
                  Choose whether clicking Call on your laptop talks through Laptop Bluetooth (Phone Link) or sends the call straight to your Mobile CRM.
                </p>
              </div>
              <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => handleChangeDeviceRole('laptop')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    deviceRole === 'laptop' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  This is Laptop
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeDeviceRole('mobile')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    deviceRole === 'mobile' ? 'bg-emerald-600 text-white' : 'text-slate-600'
                  }`}
                >
                  This is Mobile
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleChangeCallTarget('laptop')}
                className={`text-left p-3 rounded-xl border-2 transition-all ${
                  callTargetDevice === 'laptop'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold flex items-center gap-1.5">
                    <Laptop size={14} /> Talk on Laptop (Phone Link / Bluetooth)
                  </span>
                  {callTargetDevice === 'laptop' && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/20 text-white">Active</span>
                  )}
                </div>
                <p className={`text-[11px] mt-1 ${callTargetDevice === 'laptop' ? 'text-slate-300' : 'text-slate-500'}`}>
                  Laptop dials directly via Bluetooth / Phone Link so you talk using your laptop mic & earbuds/speaker.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleChangeCallTarget('mobile')}
                className={`text-left p-3 rounded-xl border-2 transition-all ${
                  callTargetDevice === 'mobile'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold flex items-center gap-1.5">
                    <Smartphone size={14} /> Send & Talk on Mobile (SIM Dialer)
                  </span>
                  {callTargetDevice === 'mobile' && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/20 text-white">Active</span>
                  )}
                </div>
                <p className={`text-[11px] mt-1 ${callTargetDevice === 'mobile' ? 'text-emerald-100' : 'text-slate-500'}`}>
                  Click Call on Laptop and your Mobile CRM automatically pops the phone dialer so you talk directly on your phone.
                </p>
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-xs font-extrabold uppercase tracking-wider text-blue-900 flex items-center gap-1.5">
                <PhoneCall size={13} /> Laptop 1-Click Call via Microsoft Phone Link
              </span>
              <p className="text-xs text-blue-800 mt-0.5">
                All call buttons dial <code className="bg-white/80 px-1 rounded font-mono">tel:+91...</code>. In Windows Settings → Apps → Default Apps → <strong>Choose defaults by link type → TEL</strong>, pick <strong>Phone Link</strong> once for instant 1-click calling.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                onClick={() => dialPhoneNumber('8347448241')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
              >
                <PhoneCall size={13} /> Test Phone Link Call
              </button>
              <button
                type="button"
                onClick={() => openWhatsAppChat('8347448241', 'Test fast WhatsApp launch from Webiox CRM')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#25D366] hover:bg-[#128C7E] text-white text-xs font-bold transition-colors"
              >
                Test Instant WhatsApp
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Portfolio & Demo Links Library Card */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-col gap-1.5">
          <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <Globe size={18} className="text-indigo-600" />
            Webiox Portfolio & Live Demo Links
          </h2>
          <p className="text-sm text-slate-500">
            Used automatically in WhatsApp pitches and AI Copilot replies based on each lead&apos;s industry.
          </p>
        </div>

        <div className="p-4 sm:p-6 flex flex-col gap-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                Agency Website URL
              </label>
              <input
                type="url"
                value={portfolioLibrary.agencyUrl || ''}
                onChange={(e) => setPortfolioLibrary((prev) => ({ ...prev, agencyUrl: e.target.value }))}
                className="w-full text-sm bg-white border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-indigo-500"
                placeholder="https://webiox.tech/"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                Personal Portfolio URL
              </label>
              <input
                type="url"
                value={portfolioLibrary.portfolioUrl || ''}
                onChange={(e) => setPortfolioLibrary((prev) => ({ ...prev, portfolioUrl: e.target.value }))}
                className="w-full text-sm bg-white border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-indigo-500"
                placeholder="https://manthan.webiox.tech/"
              />
            </div>
          </div>

          <div className="flex flex-col gap-4">
            {(portfolioLibrary.categories || []).map((cat, catIdx) => (
              <div key={cat.key || catIdx} className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-sm text-slate-900">{cat.label}</h3>
                    <p className="text-[11px] text-slate-500">
                      Matches leads with keywords: {(cat.keywords || []).join(', ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => addCategoryLink(catIdx)}
                    className="px-2.5 py-1 text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg border border-indigo-200 flex items-center gap-1"
                  >
                    <Plus size={13} /> Add Link
                  </button>
                </div>

                <div className="space-y-2">
                  {(cat.links || []).map((lnk, linkIdx) => (
                    <div key={linkIdx} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        type="text"
                        value={lnk.title || ''}
                        onChange={(e) => updateCategoryLink(catIdx, linkIdx, 'title', e.target.value)}
                        placeholder="Project title"
                        className="sm:w-52 text-xs font-semibold bg-white border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-indigo-500"
                      />
                      <input
                        type="url"
                        value={lnk.url || ''}
                        onChange={(e) => updateCategoryLink(catIdx, linkIdx, 'url', e.target.value)}
                        placeholder="https://..."
                        className="flex-1 text-xs font-mono bg-white border border-slate-200 rounded-lg px-3 py-2 outline-none focus:border-indigo-500"
                      />
                      <div className="flex items-center justify-between sm:justify-start gap-2 shrink-0">
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 px-2.5 py-2 rounded-lg cursor-pointer shrink-0 flex-1 sm:flex-none justify-center sm:justify-start">
                          <input
                            type="checkbox"
                            checked={Boolean(lnk.isOwn)}
                            onChange={(e) => updateCategoryLink(catIdx, linkIdx, 'isOwn', e.target.checked)}
                            className="accent-indigo-600"
                          />
                          Own Project
                        </label>
                        {lnk.url && (
                          <a
                            href={lnk.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-2 bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-indigo-600 flex items-center justify-center shrink-0 min-w-[36px] min-h-[36px]"
                            title="Open link"
                          >
                            <ExternalLink size={14} />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => removeCategoryLink(catIdx, linkIdx)}
                          className="p-2 text-rose-500 bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-100 flex items-center justify-center shrink-0 min-w-[36px] min-h-[36px]"
                          title="Remove link"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-6 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            {message && (
              <div className={`flex items-center gap-2 text-sm font-semibold px-3 py-1.5 rounded-md ${message.type === 'error' ? 'text-rose-600 bg-rose-50 border border-rose-100' : 'text-emerald-600 bg-emerald-50 border border-emerald-100'}`}>
                <AlertCircle size={16} />
                {message.text}
              </div>
            )}
          </div>

          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-6 py-2.5 rounded-lg text-sm font-bold tracking-wide transition-all shadow-md hover:shadow-lg disabled:opacity-70"
          >
            <Save size={18} />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default Settings;
