import { useState, useEffect, useMemo, useContext } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { Users, PhoneCall, CheckCircle, TrendingUp, AlertCircle, Clock, ArrowRight, Activity, MessageSquare, Phone, ChevronRight, Target, MessageSquarePlus, BellRing, Flame } from 'lucide-react';
import { getLeads, getCachedLeads, updateLead } from '../api/apiClient';
import { useScrollRestore, saveScrollNow, setLastActiveLeadId, getLastActiveLeadId } from '../hooks/useScrollRestore';
import { getLeadId, AddCallLogModal } from './LeadsList';
import { extractMobileNumbers, shouldShowDeptBadge, getCleanOwnerName, formatReminderTimeDisplay, buildTelUrl, dialPhoneNumber } from '../utils/contactUtils';
import { isImportantLeadReminder } from '../utils/notificationAlarmService';
import SelectContactModal from '../components/Modals/SelectContactModal';
import WhatsAppAutoLogToast from '../components/WhatsAppAutoLogToast';
import WhatsAppSentTickButton from '../components/WhatsAppSentTickButton';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, AreaChart, Area } from 'recharts';

function Dashboard() {
  const { user } = useContext(AuthContext);
  const [leads, setLeads] = useState(() => getCachedLeads() || []);
  const [loading, setLoading] = useState(() => !getCachedLeads());
  const [actionTab, setActionTab] = useState(() => {
    try {
      return sessionStorage.getItem('webiox_dashboard_action_tab') || 'due';
    } catch {
      return 'due';
    }
  });
  const [whatsappToastLead, setWhatsappToastLead] = useState(null);
  const [whatsappPickerLead, setWhatsappPickerLead] = useState(null);
  const [logModalLead, setLogModalLead] = useState(null);
  const [lastActiveId, setLastActiveId] = useState(() => getLastActiveLeadId());

  const handleSetActionTab = (tab) => {
    setActionTab(tab);
    try { sessionStorage.setItem('webiox_dashboard_action_tab', tab); } catch { /* ignore */ }
  };

  const markDashLeadInteracted = (leadId) => {
    if (leadId) {
      setLastActiveLeadId(leadId);
      setLastActiveId(String(leadId));
    }
    saveScrollNow('main-scroll-container');
  };

  const handleToggleWhatsAppSent = async (leadObj, forcedVal = null) => {
    const lid = getLeadId(leadObj);
    if (!lid) return;
    const nextVal = forcedVal !== null ? Boolean(forcedVal) : !leadObj.whatsappSent;
    setLeads(prev => prev.map(l => getLeadId(l) === lid ? { ...l, whatsappSent: nextVal } : l));
    try {
      const { data } = await updateLead(lid, { whatsappSent: nextVal });
      if (data?._id) {
        setLeads(prev => prev.map(l => getLeadId(l) === lid ? data : l));
      }
    } catch (err) {
      console.error('Failed to update whatsappSent:', err);
    }
  };

  useScrollRestore('main-scroll-container', loading, leads.length);

  useEffect(() => {
    fetchLeads();
    const timer = setTimeout(() => { import('./LeadDetail').catch(() => {}); }, 600);
    return () => clearTimeout(timer);
  }, []);

  const fetchLeads = async () => {
    try {
      const { data } = await getLeads();
      setLeads(Array.isArray(data) ? data : (data?.leads || []));
    } catch (err) {
      console.error(err);
      setLeads([]);
    } finally {
      setLoading(false);
    }
  };

  // Memoized stats calculation
  const stats = useMemo(() => {
    const safeLeads = Array.isArray(leads) ? leads : [];
    const total = safeLeads.length;
    const hot = safeLeads.filter(l => l.type === 'Hot').length;
    const warm = safeLeads.filter(l => l.type === 'Warm').length;
    const cold = safeLeads.filter(l => l.type === 'Cold').length;
    const won = safeLeads.filter(l => l.status === 'Won').length;
    const winRate = total > 0 ? ((won / total) * 100).toFixed(1) : '0.0';

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const followUps = safeLeads.filter(l => l.followupDate && l.status !== 'Won' && l.status !== 'Lost');
    const overdue = followUps.filter(l => new Date(l.followupDate) < today);
    const todayList = followUps.filter(l => {
      const d = new Date(l.followupDate);
      d.setHours(0, 0, 0, 0);
      return d.getTime() === today.getTime();
    });

    // Real 7-day activity trend computed from lead creations & call logs
    const dayKeys = [];
    const countsByDay = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().split('T')[0];
      const label = d.toLocaleDateString('en-US', { weekday: 'short' });
      dayKeys.push({ key, name: label });
      countsByDay[key] = 0;
    }

    safeLeads.forEach((l) => {
      if (l.createdAt) {
        const cKey = new Date(l.createdAt).toISOString().split('T')[0];
        if (Object.prototype.hasOwnProperty.call(countsByDay, cKey)) countsByDay[cKey] += 1;
      }
      if (Array.isArray(l.callLogs)) {
        l.callLogs.forEach((log) => {
          if (log?.date) {
            const lKey = new Date(log.date).toISOString().split('T')[0];
            if (Object.prototype.hasOwnProperty.call(countsByDay, lKey)) countsByDay[lKey] += 1;
          }
        });
      }
    });

    const trendData = dayKeys.map(({ key, name }) => ({ name, value: countsByDay[key] }));

    const pipelineData = [
      { name: 'Hot', value: hot, color: '#f43f5e' },   // Rose
      { name: 'Warm', value: warm, color: '#f59e0b' }, // Amber
      { name: 'Cold', value: cold, color: '#3b82f6' }  // Blue
    ].filter(d => d.value > 0);

    // Recent leads
    const recentLeads = [...safeLeads].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 6);

    const priorityRank = { Hot: 0, Warm: 1, Cold: 2 };
    const newToCallList = safeLeads
      .filter(l => !l.isOldData && l.status?.trim().toLowerCase() === 'new')
      .sort((a, b) => (priorityRank[a.type] ?? 3) - (priorityRank[b.type] ?? 3));

    const dueActionList = [...overdue, ...todayList];

    const oldDataCount = safeLeads.filter(l => l.isOldData).length;
    const newLeadsCount = newToCallList.length;
    const techCount = safeLeads.filter(l => l.department === 'tech').length;
    const mktCount = safeLeads.filter(l => l.department === 'marketing').length;

    // Today's Scorecard (Calls logged today, WhatsApp sent today, Follow-ups cleared, Important reminders)
    const todayStart = new Date(today);
    const tomorrowStart = new Date(today);
    tomorrowStart.setDate(tomorrowStart.getDate() + 1);
    const isTodayDate = (val) => {
      if (!val) return false;
      const d = new Date(val);
      return !isNaN(d.getTime()) && d >= todayStart && d < tomorrowStart;
    };

    let callsToday = 0;
    let whatsappToday = 0;
    let clearedToday = 0;
    let wonToday = 0;
    safeLeads.forEach((l) => {
      if (isTodayDate(l.lastFollowupCompletedDate)) clearedToday += 1;
      if (l.status === 'Won' && isTodayDate(l.updatedAt)) wonToday += 1;
      if (Array.isArray(l.callLogs)) {
        l.callLogs.forEach((log) => {
          if (!isTodayDate(log?.date)) return;
          callsToday += 1;
          if (/whatsapp|demo|pitch|details|sent/i.test(log?.note || '')) {
            whatsappToday += 1;
          }
        });
      }
    });
    const importantReminders = followUps.filter((l) => isImportantLeadReminder(l));

    return {
      total, hot, warm, cold, won, winRate, overdue, todayList, dueActionList, newToCallList,
      trendData, pipelineData, recentLeads, oldDataCount, newLeadsCount, techCount, mktCount,
      todayScorecard: { callsToday, whatsappToday, clearedToday, wonToday, freshRemaining: newLeadsCount, importantCount: importantReminders.length },
    };
  }, [leads]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600"></div>
          <p className="text-slate-500 font-medium animate-pulse">Loading Agency Dashboard...</p>
        </div>
      </div>
    );
  }

  const { total, hot, warm, cold, won, winRate, overdue, todayList, dueActionList, newToCallList, trendData, pipelineData, recentLeads, oldDataCount, newLeadsCount, techCount, mktCount, todayScorecard } = stats;
  const activeActionList = (actionTab === 'new' ? newToCallList : dueActionList).slice(0, 15);
  const dailyGoalPct = Math.min(100, Math.round((todayScorecard.callsToday / 30) * 100));

  return (
    <div className="max-w-7xl mx-auto flex flex-col gap-6 pb-12">
      
      {/* 1. HEADER */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Agency Overview</h1>
          <p className="text-slate-500 text-sm mt-1">Here is what's happening with your pipeline today.</p>
        </div>
        <div className="flex items-center gap-3">
          <Link to="/leads?type=Hot" className="px-4 py-2 bg-rose-50 text-rose-600 rounded-lg text-sm font-semibold hover:bg-rose-100 transition-colors">
            View Hot Leads
          </Link>
          <Link to="/leads" className="px-4 py-2 bg-slate-900 text-white rounded-lg text-sm font-semibold hover:bg-slate-800 transition-colors shadow-sm">
            + New Lead
          </Link>
        </div>
      </div>

      {/* 1.2 TODAY'S SCORECARD & TARGET TRACKER */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl p-4 sm:p-5 shadow-md border border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold flex items-center gap-2">
              <Flame size={17} className="text-amber-400" />
              Today's Calling & Outreach Scorecard
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Daily goal: 30 calls / pitches • <span className="text-emerald-300 font-semibold">{todayScorecard.freshRemaining} fresh leads</span> ready to dial
            </p>
          </div>
          {newToCallList.length > 0 && (
            <Link
              to={`/leads/${getLeadId(newToCallList[0])}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold shadow-sm transition-colors"
            >
              <PhoneCall size={14} /> Start Calling Now
            </Link>
          )}
        </div>

        <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden mb-4">
          <div
            className="h-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-indigo-400 rounded-full transition-all duration-500"
            style={{ width: `${dailyGoalPct}%` }}
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <div className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5">
            <span className="text-[10px] uppercase tracking-wider text-slate-300 font-bold">Activity Today</span>
            <p className="text-xl font-black text-white mt-0.5">{todayScorecard.callsToday} <span className="text-xs font-normal text-slate-400">/ 30</span></p>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5">
            <span className="text-[10px] uppercase tracking-wider text-emerald-300 font-bold">WhatsApp Pitched</span>
            <p className="text-xl font-black text-emerald-300 mt-0.5">{todayScorecard.whatsappToday}</p>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5">
            <span className="text-[10px] uppercase tracking-wider text-cyan-300 font-bold">Cleared Today</span>
            <p className="text-xl font-black text-cyan-300 mt-0.5">{todayScorecard.clearedToday}</p>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-xl px-3 py-2.5">
            <span className="text-[10px] uppercase tracking-wider text-amber-300 font-bold">Important Alarms</span>
            <p className="text-xl font-black text-amber-300 mt-0.5">{todayScorecard.importantCount}</p>
          </div>
          <div className="col-span-2 sm:col-span-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2.5">
            <span className="text-[10px] uppercase tracking-wider text-indigo-300 font-bold">Won Today</span>
            <p className="text-xl font-black text-indigo-200 mt-0.5">{todayScorecard.wonToday}</p>
          </div>
        </div>
      </div>

      {/* 1.5 CLASSIFICATION OVERVIEW (New vs Old & Tech vs Marketing) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Link to="/leads?status=New" className="bg-emerald-50/70 hover:bg-emerald-100/70 border border-emerald-200 rounded-xl p-3 flex items-center justify-between transition-colors shadow-sm">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">✨ New Leads</p>
            <h4 className="text-xl font-black text-emerald-950 mt-0.5">{newLeadsCount}</h4>
          </div>
          <span className="text-xs font-semibold text-emerald-600 bg-white/80 px-2 py-1 rounded-md border border-emerald-100">Stage: New</span>
        </Link>

        <Link to="/leads" className="bg-amber-50/70 hover:bg-amber-100/70 border border-amber-200 rounded-xl p-3 flex items-center justify-between transition-colors shadow-sm">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">📦 Old Data</p>
            <h4 className="text-xl font-black text-amber-950 mt-0.5">{oldDataCount}</h4>
          </div>
          <span className="text-xs font-semibold text-amber-600 bg-white/80 px-2 py-1 rounded-md border border-amber-100">Archive</span>
        </Link>

        <Link to="/leads" className="bg-blue-50/70 hover:bg-blue-100/70 border border-blue-200 rounded-xl p-3 flex items-center justify-between transition-colors shadow-sm">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">💻 Tech Dept</p>
            <h4 className="text-xl font-black text-blue-950 mt-0.5">{techCount}</h4>
          </div>
          <span className="text-xs font-semibold text-blue-600 bg-white/80 px-2 py-1 rounded-md border border-blue-100">Tech</span>
        </Link>

        <Link to="/leads" className="bg-purple-50/70 hover:bg-purple-100/70 border border-purple-200 rounded-xl p-3 flex items-center justify-between transition-colors shadow-sm">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-purple-700">📢 Marketing</p>
            <h4 className="text-xl font-black text-purple-950 mt-0.5">{mktCount}</h4>
          </div>
          <span className="text-xs font-semibold text-purple-600 bg-white/80 px-2 py-1 rounded-md border border-purple-100">Marketing</span>
        </Link>
      </div>

      {/* 2. ALERTS */}
      {overdue.length > 0 && (
        <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 md:p-5 flex items-start gap-4 backdrop-blur-md">
          <div className="p-2 bg-red-500/20 rounded-full shrink-0">
            <AlertCircle className="text-red-600" size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-red-700 font-semibold text-sm">Critical: Overdue Follow-ups</h3>
            <p className="text-sm text-red-600/80 mt-1 mb-3">You have {overdue.length} leads that have slipped past their scheduled follow-up date.</p>
            <div className="flex flex-wrap gap-2">
              {overdue.slice(0, 5).map(lead => {
                const leadId = getLeadId(lead);
                return (
                  <Link key={leadId || lead._id} to={`/leads/${leadId}`} className="inline-flex items-center gap-1 text-xs font-medium bg-red-50 border border-red-100 text-red-700 px-2.5 py-1 rounded-md hover:bg-red-100 transition-colors shadow-sm">
                    {lead.name} <ChevronRight size={12} />
                  </Link>
                );
              })}
              {overdue.length > 5 && <span className="text-xs text-red-500 font-medium px-2 py-1">+{overdue.length - 5} more</span>}
            </div>
          </div>
        </div>
      )}

      {/* 3. BENTO GRID STATS */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        
        {/* Total Leads - Premium Gradient Card */}
        <Link to="/leads" className="group relative overflow-hidden bg-gradient-to-br from-indigo-900 via-slate-900 to-black rounded-2xl p-5 shadow-lg hover:-translate-y-1 hover:shadow-xl transition-all duration-300">
          <div className="absolute inset-0 opacity-20 group-hover:opacity-30 transition-opacity">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData}>
                <defs>
                  <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#818cf8" stopOpacity={0.8}/>
                    <stop offset="95%" stopColor="#818cf8" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <Area type="monotone" dataKey="value" stroke="#818cf8" strokeWidth={2} fillOpacity={1} fill="url(#colorValue)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="relative z-10">
            <div className="flex justify-between items-start">
              <p className="text-indigo-200/80 text-sm font-medium tracking-wide">Total Leads</p>
              <div className="p-1.5 bg-white/10 rounded-lg backdrop-blur-sm"><Users size={18} className="text-indigo-200" /></div>
            </div>
            <div className="mt-4 flex items-baseline gap-2">
              <h3 className="text-4xl font-extrabold text-white">{total}</h3>
              <span className="text-xs font-medium text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full">+12%</span>
            </div>
          </div>
        </Link>

        {/* Win Rate */}
        <Link to="/leads?status=Won" className="group bg-white border border-slate-200 rounded-2xl p-5 shadow-sm hover:-translate-y-1 hover:shadow-md transition-all duration-300">
          <div className="flex justify-between items-start">
            <p className="text-slate-500 text-sm font-medium tracking-wide">Win Rate</p>
            <div className="p-1.5 bg-emerald-50 rounded-lg"><Target size={18} className="text-emerald-600" /></div>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <div>
              <h3 className="text-3xl font-bold text-slate-900">{winRate}%</h3>
              <p className="text-xs text-slate-400 mt-1">{won} deals closed</p>
            </div>
            {/* Simple CSS Radial */}
            <div className="relative w-12 h-12 rounded-full flex items-center justify-center bg-slate-50" style={{ background: `conic-gradient(#10b981 ${winRate}%, #f1f5f9 0)` }}>
              <div className="w-10 h-10 bg-white rounded-full"></div>
            </div>
          </div>
        </Link>

        {/* Pipeline Health */}
        <div className="group bg-white border border-slate-200 rounded-2xl p-5 shadow-sm hover:-translate-y-1 hover:shadow-md transition-all duration-300 flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-500 text-sm font-medium tracking-wide">Pipeline</p>
              <h3 className="text-2xl font-bold text-slate-900 mt-1">{hot + warm + cold} <span className="text-xs font-normal text-slate-400">total</span></h3>
            </div>
            <div className="p-1.5 bg-rose-50 rounded-lg"><Activity size={18} className="text-rose-600" /></div>
          </div>
          <div className="mt-2 flex items-center gap-4">
            <div className="w-16 h-16 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pipelineData} innerRadius={20} outerRadius={30} paddingAngle={2} dataKey="value" stroke="none">
                    {pipelineData.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} />)}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} itemStyle={{ color: '#333', fontSize: '12px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex-1 flex flex-col gap-1.5 justify-center">
              {pipelineData.map(d => (
                <div key={d.name} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: d.color }}></span>
                    <span className="text-slate-600 font-medium">{d.name}</span>
                  </div>
                  <span className="font-bold text-slate-900">{d.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Active Follow-ups */}
        <div className="group bg-white border border-slate-200 rounded-2xl p-5 shadow-sm hover:-translate-y-1 hover:shadow-md transition-all duration-300">
          <div className="flex justify-between items-start">
            <p className="text-slate-500 text-sm font-medium tracking-wide">Today's Focus</p>
            <div className="p-1.5 bg-indigo-50 rounded-lg"><Clock size={18} className="text-indigo-600" /></div>
          </div>
          <div className="mt-4">
            <h3 className="text-3xl font-bold text-slate-900">{todayList.length}</h3>
            <p className="text-xs text-slate-400 mt-1">Calls scheduled for today</p>
          </div>
          {todayList.length > 0 && (
             <div className="mt-3 flex -space-x-2 overflow-hidden">
               {todayList.slice(0,4).map((l, i) => (
                 <div key={i} className="inline-block h-8 w-8 rounded-full ring-2 ring-white bg-indigo-100 flex items-center justify-center text-xs font-bold text-indigo-700 uppercase">
                   {l.name.charAt(0)}
                 </div>
               ))}
             </div>
          )}
        </div>
      </div>

      {/* 4. MAIN CONTENT AREA */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Left Column: Action Center */}
        <div className="lg:col-span-2 flex flex-col gap-6">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col h-full min-h-[400px]">
            <div className="p-5 md:p-6 border-b border-slate-100 flex flex-wrap justify-between items-center gap-3 bg-slate-50/50">
              <div>
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <CheckCircle size={20} className="text-emerald-500" />
                  Action Center
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  {actionTab === 'new' ? 'Fresh uncontacted leads ready for first outreach.' : 'Overdue & today follow-up calls.'}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                <div className="inline-flex flex-1 sm:flex-none bg-slate-100 p-1 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => handleSetActionTab('due')}
                    className={`flex-1 sm:flex-none px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${actionTab === 'due' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    Due / Overdue ({dueActionList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetActionTab('new')}
                    className={`flex-1 sm:flex-none px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${actionTab === 'new' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    ✨ New To Call ({newToCallList.length})
                  </button>
                </div>
                <Link to={actionTab === 'new' ? '/leads' : '/follow-ups'} className="text-xs sm:text-sm font-semibold text-indigo-600 hover:text-indigo-700 bg-indigo-50 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap">
                  View All
                </Link>
              </div>
            </div>
            
            <div className="p-2 md:p-4 flex-1 overflow-y-auto">
              {activeActionList.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-slate-400 p-8">
                  <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mb-3">
                    <CheckCircle size={24} className="text-slate-300" />
                  </div>
                  <p className="font-medium text-slate-600">Inbox Zero!</p>
                  <p className="text-sm mt-1">{actionTab === 'new' ? 'All new leads have been contacted.' : 'No overdue or today follow-ups.'}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeActionList.map(lead => {
                    const lid = getLeadId(lead);
                    const isLastActive = Boolean(lastActiveId && String(lid) === String(lastActiveId));
                    return (
                    <div key={lead._id} className={`group border p-4 rounded-xl hover:border-indigo-200 hover:shadow-md transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative overflow-hidden ${isLastActive ? 'bg-indigo-50/50 border-indigo-300 ring-2 ring-indigo-300/60' : 'bg-white border-slate-100'}`}>
                      {/* Accent Bar */}
                      <div className={`absolute left-0 top-0 bottom-0 w-1 ${lead.type === 'Hot' ? 'bg-rose-500' : lead.type === 'Warm' ? 'bg-amber-500' : 'bg-blue-500'}`}></div>
                      
                      <div className="flex items-center gap-4 pl-2">
                        <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-lg font-bold text-slate-700 shrink-0">
                          {lead.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Link to={`/leads/${lid}`} onClick={() => markDashLeadInteracted(lid)} className="text-base font-bold text-slate-900 hover:text-indigo-600 truncate transition-colors">
                              {lead.name}
                            </Link>
                            {isImportantLeadReminder(lead) && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-extrabold">
                                <BellRing size={10} />
                                {lead.followupTime ? formatReminderTimeDisplay(lead.followupTime) : 'Alarm'}
                              </span>
                            )}
                          </div>
                          <div className="text-sm text-slate-500 mt-0.5 truncate">
                            {getCleanOwnerName(lead.ownerName) ? `${getCleanOwnerName(lead.ownerName)} • ` : ''}{lead.mobile}
                            {lead.followupLabel ? ` • ${lead.followupLabel}` : ''}
                          </div>
                          {lead.callLogs?.length > 0 && (
                            <div className="text-xs text-slate-400 mt-1.5 truncate max-w-[250px] md:max-w-sm flex items-center gap-1.5">
                              <MessageSquare size={12} className="shrink-0" />
                              <span className="italic">"{lead.callLogs[lead.callLogs.length - 1].note}"</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-4 sm:flex items-center gap-1.5 sm:gap-2 sm:self-center w-full sm:w-auto pl-2 sm:pl-0">
                        <a href={buildTelUrl(lead.mobile) || '#'} onClick={(e) => { e.preventDefault(); e.stopPropagation(); markDashLeadInteracted(lid); dialPhoneNumber(lead.mobile, { leadName: lead.name, leadId: lid }); }} className="inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-2.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 sm:border-transparent rounded-xl sm:rounded-lg text-xs font-bold transition-colors shrink-0" title="Call (Phone Link / Mobile)">
                          <Phone size={16} />
                          <span className="sm:hidden">Call</span>
                        </a>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            markDashLeadInteracted(lid);
                            if (extractMobileNumbers(lead.mobile).length === 0) {
                              alert('No valid mobile number found.');
                              return;
                            }
                            setWhatsappPickerLead(lead);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-2.5 bg-green-50 text-green-700 hover:bg-green-100 border border-green-200 sm:border-transparent rounded-xl sm:rounded-lg text-xs font-bold transition-colors shrink-0"
                          title="WhatsApp (Gujarati / English)"
                        >
                          <svg className="w-[16px] h-[16px]" fill="currentColor" viewBox="0 0 24 24"><path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.299.045-.677.063-1.092-.069-.252-.08-.575-.187-.988-.365-1.739-.751-2.874-2.502-2.961-2.617-.087-.116-.708-.94-.708-1.793s.448-1.273.607-1.446c.159-.173.346-.217.462-.217l.332.006c.106.005.249-.04.39.298.144.347.491 1.2.534 1.287.043.087.072.188.014.304-.058.116-.087.188-.173.289l-.26.304c-.087.086-.177.18-.076.354.101.174.449.741.964 1.201.662.591 1.221.774 1.391.86s.274.072.376-.043c.101-.116.433-.506.549-.68.116-.173.231-.145.39-.087s1.011.477 1.184.564.289.13.332.202c.045.072.045.419-.1.824zm-3.423-14.416c-6.627 0-12 5.373-12 12s5.373 12 12 12 12-5.373 12-12-5.373-12-12-12zm.029 18.88c-1.161 0-2.305-.292-3.318-.844l-3.677.964.984-3.595c-.607-1.052-.927-2.246-.926-3.468.001-3.825 3.113-6.937 6.937-6.937 3.825 0 6.938 3.112 6.938 6.937 0 3.825-3.113 6.938-6.938 6.938z"/></svg>
                          <span className="sm:hidden">WA</span>
                        </button>
                        <WhatsAppSentTickButton
                          compact
                          sent={lead.whatsappSent}
                          onToggle={() => {
                            markDashLeadInteracted(lid);
                            handleToggleWhatsAppSent(lead);
                          }}
                          className="py-2.5 sm:py-2 rounded-xl sm:rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            markDashLeadInteracted(lid);
                            setLogModalLead(lead);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-2.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 sm:border-transparent rounded-xl sm:rounded-lg text-xs font-bold transition-colors shrink-0"
                          title="Log Call / Set Alarm"
                        >
                          <MessageSquarePlus size={16} />
                          <span className="sm:hidden">Log</span>
                        </button>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Activity Timeline */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col h-full min-h-[400px]">
          <div className="p-5 md:p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <TrendingUp size={20} className="text-indigo-500" />
              Live Activity
            </h2>
          </div>
          
          <div className="p-5 flex-1 overflow-y-auto">
            <div className="relative border-l-2 border-slate-100 ml-3 space-y-6">
              {recentLeads.map((lead, i) => (
                <div key={lead._id} className="relative pl-6">
                  {/* Dot */}
                  <div className={`absolute -left-[9px] top-1 w-4 h-4 rounded-full border-2 border-white
                    ${lead.status === 'Won' ? 'bg-emerald-500' : lead.status === 'Lost' ? 'bg-slate-400' : 'bg-indigo-500'}`}
                  ></div>
                  
                  <div className="flex flex-col">
                    <div className="flex justify-between items-start gap-2">
                      <Link to={`/leads/${getLeadId(lead)}`} className="text-sm font-bold text-slate-900 hover:text-indigo-600 transition-colors">
                        {lead.name}
                      </Link>
                      <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider shrink-0 mt-0.5">
                        {new Date(lead.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      </span>
                    </div>
                    
                    <p className="text-xs text-slate-500 mt-1 line-clamp-1">
                      {lead.source ? `Added from ${lead.source}` : 'New lead added to system'}
                    </p>
                    
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {lead.isOldData ? (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold border bg-amber-50 text-amber-700 border-amber-200">
                          📦 Old
                        </span>
                      ) : lead.status?.trim().toLowerCase() === 'new' ? (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200">
                          ✨ New
                        </span>
                      ) : null}
                      {shouldShowDeptBadge(user?.role, lead.department) && (
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                          lead.department === 'marketing'
                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                            : 'bg-blue-50 text-blue-700 border-blue-200'
                        }`}>
                          {lead.department === 'marketing' ? '📢 Mkt' : '💻 Tech'}
                        </span>
                      )}
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border 
                        ${lead.type === 'Hot' ? 'bg-rose-50 text-rose-600 border-rose-100' : 
                          lead.type === 'Warm' ? 'bg-amber-50 text-amber-600 border-amber-100' : 
                          'bg-blue-50 text-blue-600 border-blue-100'}`}>
                        {lead.type || 'Standard'}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border
                        ${lead.status === 'Won' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' : 
                          lead.status === 'Lost' ? 'bg-slate-50 text-slate-500 border-slate-200' : 
                          'bg-indigo-50 text-indigo-600 border-indigo-100'}`}>
                        {lead.status || 'Pending'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {recentLeads.length === 0 && (
              <div className="text-center text-slate-400 py-10 text-sm">No recent activity found.</div>
            )}
          </div>
        </div>

      </div>

      {logModalLead && (
        <AddCallLogModal
          lead={logModalLead}
          onClose={() => setLogModalLead(null)}
          onSuccess={(updatedLead) => {
            setLogModalLead(null);
            if (updatedLead) {
              setLeads(prev => prev.map(l => getLeadId(l) === getLeadId(updatedLead) ? updatedLead : l));
            } else {
              fetchLeads();
            }
          }}
        />
      )}

      {whatsappPickerLead && (
        <SelectContactModal
          lead={whatsappPickerLead}
          actionType="whatsapp"
          onWhatsAppOpened={(targetLead) => {
            handleToggleWhatsAppSent(targetLead, true);
            setWhatsappToastLead({ ...targetLead, whatsappSent: true });
          }}
          onClose={() => setWhatsappPickerLead(null)}
        />
      )}

      <WhatsAppAutoLogToast
        lead={whatsappToastLead}
        onLogged={(updatedLead) => {
          setWhatsappToastLead(null);
          if (updatedLead) {
            setLeads(prev => prev.map(l => getLeadId(l) === getLeadId(updatedLead) ? updatedLead : l));
          }
        }}
        onDismiss={() => setWhatsappToastLead(null)}
      />
    </div>
  );
}

export default Dashboard;
