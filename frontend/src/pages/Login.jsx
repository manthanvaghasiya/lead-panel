import React, { useState, useContext, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { ShieldCheck, KeyRound, Eye, EyeOff, Loader2, ArrowRight, CheckCircle2 } from 'lucide-react';

const DEPARTMENTS = [
  {
    role: 'google',
    name: 'Google Dept',
    icon: '📍',
    subtitle: 'Live Lead Finder, Prospects & Outreach',
    route: '/google-finder',
    accent: 'from-rose-500/20 to-amber-500/10 border-rose-500/30 hover:border-rose-400/70 text-rose-200',
    activeRing: 'ring-2 ring-rose-400 border-rose-400 bg-rose-500/25',
    badge: 'bg-rose-500/20 text-rose-300 border-rose-400/30',
  },
  {
    role: 'linkedin',
    name: 'LinkedIn Dept',
    icon: '🔗',
    subtitle: 'Network Outreach & Partner Funnel',
    route: '/linkedin',
    accent: 'from-sky-500/20 to-cyan-500/10 border-sky-500/30 hover:border-sky-400/70 text-sky-200',
    activeRing: 'ring-2 ring-sky-400 border-sky-400 bg-sky-500/25',
    badge: 'bg-sky-500/20 text-sky-300 border-sky-400/30',
  },
  {
    role: 'admin',
    name: 'Master Admin',
    icon: '👑',
    subtitle: 'All Departments, Analytics & Settings',
    route: '/',
    accent: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30 hover:border-emerald-400/70 text-emerald-200',
    activeRing: 'ring-2 ring-emerald-400 border-emerald-400 bg-emerald-500/25',
    badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
  },
  {
    role: 'tech',
    name: 'Tech Dept',
    icon: '💻',
    subtitle: 'Website, App & CRM Sales Pipeline',
    route: '/',
    accent: 'from-blue-500/20 to-indigo-500/10 border-blue-500/30 hover:border-blue-400/70 text-blue-200',
    activeRing: 'ring-2 ring-blue-400 border-blue-400 bg-blue-500/25',
    badge: 'bg-blue-500/20 text-blue-300 border-blue-400/30',
  },
  {
    role: 'marketing',
    name: 'Marketing Dept',
    icon: '📢',
    subtitle: 'SEO, Performance Ads & Brand Leads',
    route: '/',
    accent: 'from-purple-500/20 to-fuchsia-500/10 border-purple-500/30 hover:border-purple-400/70 text-purple-200',
    activeRing: 'ring-2 ring-purple-400 border-purple-400 bg-purple-500/25',
    badge: 'bg-purple-500/20 text-purple-300 border-purple-400/30',
  },
  {
    role: 'oldata',
    name: 'Old Data',
    icon: '📦',
    subtitle: 'Legacy Archive & Historical Leads',
    route: '/',
    accent: 'from-amber-500/20 to-orange-500/10 border-amber-500/30 hover:border-amber-400/70 text-amber-200',
    activeRing: 'ring-2 ring-amber-400 border-amber-400 bg-amber-500/25',
    badge: 'bg-amber-500/20 text-amber-300 border-amber-400/30',
  },
];

function Login() {
  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [selectedRole, setSelectedRole] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const [loadingRole, setLoadingRole] = useState('');
  const inputRefs = useRef([]);
  const { loginWithPin } = useContext(AuthContext);
  const navigate = useNavigate();

  const pinValue = digits.join('');
  const isPinComplete = /^\d{6}$/.test(pinValue);

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  const performAccess = async (role, pinStr) => {
    if (!role || !/^\d{6}$/.test(pinStr) || loadingRole) return;
    setError('');
    setLoadingRole(role);

    try {
      const loggedUser = await loginWithPin(role, pinStr);
      if (loggedUser) {
        if (loggedUser.role === 'linkedin') {
          navigate('/linkedin');
        } else if (loggedUser.role === 'google') {
          navigate('/google-finder');
        } else {
          navigate('/');
        }
      } else {
        setError('Invalid 6-digit Access PIN.');
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'Invalid 6-digit Access PIN. Please try again.';
      setError(msg);
      setDigits(['', '', '', '', '', '']);
      setTimeout(() => inputRefs.current[0]?.focus(), 20);
    } finally {
      setLoadingRole('');
    }
  };

  const handleDigitChange = (index, rawVal) => {
    const clean = rawVal.replace(/\D/g, '');
    setError('');

    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    // Handle multi-digit paste or fast mobile autofill
    if (clean.length > 1) {
      const next = [...digits];
      for (let i = 0; i < 6 - index && i < clean.length; i++) {
        next[index + i] = clean[i];
      }
      setDigits(next);
      const nextPin = next.join('');
      const nextFocus = Math.min(index + clean.length, 5);
      inputRefs.current[nextFocus]?.focus();

      if (/^\d{6}$/.test(nextPin) && selectedRole) {
        performAccess(selectedRole, nextPin);
      }
      return;
    }

    const next = [...digits];
    next[index] = clean;
    setDigits(next);

    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }

    const nextPin = next.join('');
    if (/^\d{6}$/.test(nextPin) && selectedRole) {
      performAccess(selectedRole, nextPin);
    }
  };

  const handleDigitKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = '';
      setDigits(next);
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    } else if (e.key === 'Enter' && isPinComplete && selectedRole) {
      performAccess(selectedRole, pinValue);
    }
  };

  const handlePinPaste = (e) => {
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    setError('');
    inputRefs.current[Math.min(pasted.length, 5)]?.focus();

    if (pasted.length === 6 && selectedRole) {
      performAccess(selectedRole, pasted);
    }
  };

  const handleDepartmentClick = (dept) => {
    if (loadingRole) return;
    setSelectedRole(dept.role);
    setError('');

    if (isPinComplete) {
      performAccess(dept.role, pinValue);
    } else {
      const firstEmpty = digits.findIndex(d => !d);
      inputRefs.current[firstEmpty === -1 ? 0 : firstEmpty]?.focus();
    }
  };

  const selectedDeptObj = DEPARTMENTS.find(d => d.role === selectedRole);

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      {/* Ambient Background Glows */}
      <div className="absolute -top-24 -left-24 w-96 h-96 bg-indigo-500/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 -right-24 w-96 h-96 bg-emerald-500/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[520px] bg-cyan-500/5 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-2xl bg-slate-900/80 backdrop-blur-2xl border border-white/15 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10 space-y-7">
        {/* Brand & Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 bg-white/5 border border-white/10 rounded-full mb-1">
            <img src="/WEBIOX%20LOGO.png" alt="WEBIOX" className="w-5 h-5 object-contain" />
            <span className="text-xs font-bold tracking-widest text-slate-200 uppercase">WEBIOX CRM</span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Quick Department Access
          </h1>
          <p className="text-slate-400 text-xs sm:text-sm max-w-md mx-auto">
            Enter your 6-digit Access PIN and click any department below to launch its workspace immediately.
          </p>
        </div>

        {/* 6-Digit PIN Input Box */}
        <div className="bg-slate-950/60 border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
              <KeyRound size={15} className="text-indigo-400" />
              <span>
                {selectedDeptObj
                  ? `Enter 6-Digit PIN for ${selectedDeptObj.name}`
                  : 'Enter 6-Digit Access PIN'}
              </span>
            </label>

            <button
              type="button"
              onClick={() => setShowPin(prev => !prev)}
              className="text-xs font-semibold text-slate-400 hover:text-white flex items-center gap-1.5 transition-colors"
            >
              {showPin ? <EyeOff size={14} /> : <Eye size={14} />}
              <span>{showPin ? 'Hide' : 'Show'}</span>
            </button>
          </div>

          <div className="grid grid-cols-6 gap-2 sm:gap-3 max-w-sm mx-auto" onPaste={handlePinPaste}>
            {digits.map((digit, idx) => (
              <input
                key={idx}
                ref={el => (inputRefs.current[idx] = el)}
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={digit}
                disabled={Boolean(loadingRole)}
                onChange={(e) => handleDigitChange(idx, e.target.value)}
                onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                aria-label={`PIN digit ${idx + 1}`}
                className={`h-13 sm:h-14 w-full text-center text-xl sm:text-2xl font-black rounded-xl border bg-slate-900/90 text-white transition-all focus:outline-none ${
                  digit
                    ? 'border-indigo-400 ring-2 ring-indigo-500/30 shadow-lg shadow-indigo-500/10'
                    : 'border-white/15 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/25'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center justify-center gap-2 text-xs">
            {isPinComplete ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                <CheckCircle2 size={14} />
                PIN ready — click any department below to open CRM
              </span>
            ) : (
              <span className="text-slate-400">
                Enter all 6 digits ({pinValue.length}/6)
              </span>
            )}
          </div>
        </div>

        {/* Error Banner */}
        {error && (
          <div className="bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs sm:text-sm px-4 py-3 rounded-xl flex items-center gap-2.5">
            <ShieldCheck size={16} className="text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Quick Department Access Action Grid */}
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
              Select Department to Open
            </span>
            {selectedDeptObj && !loadingRole && (
              <span className="text-[11px] font-semibold text-indigo-300">
                Selected: {selectedDeptObj.icon} {selectedDeptObj.name}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {DEPARTMENTS.map((dept) => {
              const isSelected = selectedRole === dept.role;
              const isLoadingThis = loadingRole === dept.role;

              return (
                <button
                  key={dept.role}
                  type="button"
                  disabled={Boolean(loadingRole)}
                  onClick={() => handleDepartmentClick(dept)}
                  className={`group relative text-left p-4 rounded-2xl border bg-gradient-to-br transition-all duration-200 flex flex-col justify-between gap-3 active:scale-[0.98] disabled:opacity-60 ${
                    isSelected ? dept.activeRing : dept.accent
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-2xl leading-none">{dept.icon}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider flex items-center gap-1 ${dept.badge}`}>
                      {isLoadingThis ? (
                        <>
                          <Loader2 size={10} className="animate-spin" />
                          Opening
                        </>
                      ) : isPinComplete ? (
                        <>
                          Open
                          <ArrowRight size={10} className="group-hover:translate-x-0.5 transition-transform" />
                        </>
                      ) : isSelected ? (
                        'Selected'
                      ) : (
                        'Click'
                      )}
                    </span>
                  </div>

                  <div>
                    <div className="font-bold text-sm text-white tracking-tight">
                      {dept.name}
                    </div>
                    <div className="text-[11px] text-slate-300/80 mt-0.5 leading-snug">
                      {dept.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default Login;
