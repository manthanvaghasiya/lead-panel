import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, AlertCircle, Clock, ChevronRight, CheckCircle, Search, FileText, MessageSquarePlus, MoreHorizontal, Eye, Trash2, Edit, User, BellRing, ScrollText } from 'lucide-react';
import { FaWhatsapp, FaPhoneAlt } from 'react-icons/fa';
import { getLeads, deleteLead, updateLead, getCachedLeads, addCallLog } from '../api/apiClient';
import { useScrollRestore, saveScrollNow, setLastActiveLeadId, getLastActiveLeadId } from '../hooks/useScrollRestore';
import { extractMobileNumbers, getLeadWhatsAppMessage, openWhatsAppChat, dialPhoneNumber, getCleanOwnerName, formatReminderTimeDisplay, countNoPickupLogs, isLostNotPickupLead } from '../utils/contactUtils';
import SelectContactModal from '../components/Modals/SelectContactModal';
import UpdateLeadModal from '../components/Modals/UpdateLeadModal';
import CallScriptModal from '../components/Modals/CallScriptModal';
import WhatsAppAutoLogToast from '../components/WhatsAppAutoLogToast';
import WhatsAppSentTickButton from '../components/WhatsAppSentTickButton';
import { ViewLogsModal, AddCallLogModal, getLeadId } from './LeadsList';

function FollowUps() {
  const [leads, setLeads] = useState(() => getCachedLeads() || []);
  const [loading, setLoading] = useState(() => !getCachedLeads());
  const [viewLogsLead, setViewLogsLead] = useState(null);
  const [logModalLead, setLogModalLead] = useState(null);
  const [editModalLead, setEditModalLead] = useState(null);
  const [scriptModalLead, setScriptModalLead] = useState(null);
  const [contactActionLead, setContactActionLead] = useState(null);
  const [contactActionType, setContactActionType] = useState(null);
  const [whatsappToastLead, setWhatsappToastLead] = useState(null);
  const [lastActiveId, setLastActiveId] = useState(() => getLastActiveLeadId());

  const markFollowupInteracted = (leadId) => {
    if (leadId) {
      setLastActiveLeadId(leadId);
      setLastActiveId(String(leadId));
    }
    saveScrollNow('main-scroll-container');
  };

  useScrollRestore('main-scroll-container', loading, leads.length);

  useEffect(() => {
    fetchLeads();
    const timer = setTimeout(() => { import('./LeadDetail').catch(() => {}); }, 500);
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

  const markWhatsAppSent = (leadObj, sentVal = true) => {
    handleInlinePatch(leadObj, { whatsappSent: Boolean(sentVal) });
  };

  const handleContactClick = (e, lead, type) => {
    e.preventDefault();
    markFollowupInteracted(getLeadId(lead));
    const numbers = extractMobileNumbers(lead.mobile);
    if (numbers.length === 0) {
      alert('No valid mobile number found.');
      return;
    }
    if (type === 'whatsapp') {
      setContactActionLead(lead);
      setContactActionType('whatsapp');
      return;
    }
    if (numbers.length > 1) {
      setContactActionLead(lead);
      setContactActionType(type);
    } else if (type === 'call') {
      dialPhoneNumber(numbers[0], { leadName: lead.name, leadId: getLeadId(lead) });
    }
  };

  const handleInlinePatch = async (leadObj, patch) => {
    const id = getLeadId(leadObj);
    const snapshot = leads;
    setLeads(prev => prev.map(l => getLeadId(l) === id ? { ...l, ...patch } : l));
    try {
      const { data } = await updateLead(id, patch);
      if (data) {
        setLeads(prev => prev.map(l => getLeadId(l) === id ? data : l));
      }
    } catch (err) {
      console.error('Inline update failed:', err);
      setLeads(snapshot);
      alert(err.response?.data?.message || 'Failed to update lead.');
    }
  };

  const handleDeleteLead = async (id) => {
    if (window.confirm('Are you sure you want to permanently delete this lead? This action cannot be undone.')) {
      try {
        await deleteLead(id);
        setLeads(prev => (Array.isArray(prev) ? prev : []).filter(l => l._id !== id));
      } catch (err) {
        console.error(err);
        alert('Failed to delete lead');
      }
    }
  };

  if (loading) return <div className="p-8 text-center text-slate-500">Loading follow-ups...</div>;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const safeLeads = Array.isArray(leads) ? leads : [];

  // Filter only leads that have a followup date and are not Won or Lost or Permanently Lost
  const activeFollowUps = safeLeads.filter(l => 
    l.followupDate && 
    l.status !== 'Won' && 
    l.status !== 'Lost' &&
    l.status !== 'Permanently Lost'
  ).sort((a, b) => new Date(a.followupDate) - new Date(b.followupDate));

  const overdue = activeFollowUps.filter(l => new Date(l.followupDate) < today);
  const dueToday = activeFollowUps.filter(l => {
    const d = new Date(l.followupDate);
    d.setHours(0, 0, 0, 0);
    return d.getTime() === today.getTime();
  });
  const upcoming = activeFollowUps.filter(l => new Date(l.followupDate) > today);

  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const completed = safeLeads.filter(l => 
    l.lastFollowupCompletedDate && 
    new Date(l.lastFollowupCompletedDate) >= twentyFourHoursAgo
  ).sort((a, b) => new Date(b.lastFollowupCompletedDate) - new Date(a.lastFollowupCompletedDate));

  const renderLeadsTable = (filteredLeads) => (
    <>
      {/* Leads Table (Desktop) */}
      <div className="hidden md:flex flex-1 flex-col overflow-hidden mb-6">
        <div className="overflow-x-auto bg-white sm:rounded-xl sm:border sm:border-slate-200 shadow-sm">
          <table className="w-full text-left border-collapse table-fixed min-w-[1080px]">
            <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500 shadow-sm border-b border-border">
              <tr>
                <th className="px-4 py-4 font-semibold w-[22%]">Lead Profile</th>
                <th className="px-3 py-4 font-semibold w-[13%]">Contact Info</th>
                <th className="px-3 py-4 font-semibold w-[8%]">Type</th>
                <th className="px-3 py-4 font-semibold w-[16%]">Status</th>
                <th className="px-3 py-4 font-semibold w-[24%]">Latest Activity</th>
                <th className="px-3 py-4 font-semibold w-[17%] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredLeads.map((lead) => {
                const leadId = getLeadId(lead);
                const isLastActive = Boolean(lastActiveId && String(leadId) === String(lastActiveId));
                const noPickupCount = countNoPickupLogs(lead.callLogs);
                const lostNotPickup = isLostNotPickupLead(lead);
                const isClosedRow = ['won', 'lost', 'permanently lost'].includes(String(lead.status || '').toLowerCase());
                return (
                  <tr key={leadId || lead._id} data-lead-id={leadId} className={`transition-all duration-200 group ${isLastActive ? 'bg-indigo-50/70 ring-1 ring-inset ring-indigo-300' : 'hover:bg-slate-50/80'}`}>
                    {/* 1. Lead Profile */}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex flex-col min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Link to={`/leads/${leadId}`} onClick={() => markFollowupInteracted(leadId)} className="font-semibold text-slate-900 hover:text-cyan-600 hover:underline truncate">
                              {lead.name}
                            </Link>
                            {lostNotPickup ? (
                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded border bg-rose-50 text-rose-700 border-rose-200">
                                📵 Lost (Not Pickup)
                              </span>
                            ) : noPickupCount >= 3 && !isClosedRow ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!window.confirm(`📵 ${lead.name} has ${noPickupCount} "No Response / Not Pickup" attempts.\n\nMark this lead as Lost (Not Pickup)?`)) return;
                                  addCallLog(leadId, {
                                    note: `Lost (Not Pickup) — Called ${noPickupCount} times, no response.`,
                                    typeAtTime: 'Lost',
                                    statusAtTime: 'Lost',
                                    nextFollowup: null,
                                    outcome: 'Lost (Not Pickup)',
                                  }).then((res) => {
                                    if (res?.data?._id) {
                                      setLeads((prev) => (Array.isArray(prev) ? prev : []).map((l) => (getLeadId(l) === leadId ? res.data : l)));
                                    }
                                  }).catch(() => handleInlinePatch(lead, { status: 'Lost', type: 'Lost', followupDate: null }));
                                }}
                                className="text-[10px] font-bold px-1.5 py-0.2 rounded border bg-amber-50 hover:bg-rose-50 text-amber-800 hover:text-rose-700 border-amber-300 hover:border-rose-300 transition-colors"
                              >
                                📵 {noPickupCount}x Not Pickup • Mark Lost?
                              </button>
                            ) : null}
                          </div>
                          {getCleanOwnerName(lead.ownerName) && (
                            <span className="text-[11px] font-medium text-slate-600 truncate flex items-center gap-1 mt-0.5">
                              <User size={11} className="text-slate-400 shrink-0" />
                              <span className="truncate">{getCleanOwnerName(lead.ownerName)}</span>
                            </span>
                          )}
                          <span className="text-xs text-slate-500 truncate flex items-center gap-1 mt-0.5 flex-wrap">
                            {lead.source}
                            {lead.followupDate && (
                              <>
                                <span className="mx-1 text-slate-300">•</span>
                                <span className={`flex items-center gap-1 font-semibold ${lead.followupImportant ? 'text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200' : 'text-orange-500'}`}>
                                  {lead.followupImportant ? <BellRing size={10} /> : <Calendar size={10} className="mb-0.5" />}
                                  {new Date(lead.followupDate).toLocaleDateString()}
                                  {lead.followupTime ? ` ${formatReminderTimeDisplay(lead.followupTime)}` : ''}
                                  {lead.followupLabel ? ` • ${lead.followupLabel}` : ''}
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    </td>
                    
                    {/* 2. Contact Info */}
                    <td className="px-3 py-3">
                      <div className="flex flex-col">
                        <span className="font-medium text-slate-700">
                          {lead.mobile?.length > 10 ? lead.mobile.match(/.{1,10}/g).join(', ') : lead.mobile}
                        </span>
                        <span className="text-xs text-slate-500 truncate max-w-[150px] flex items-center gap-1 mt-0.5">
                          {lead.city || 'No City'}
                        </span>
                      </div>
                    </td>

                    {/* 3. Type (1-Click Inline Select) */}
                    <td className="px-4 py-3">
                      <select
                        value={lead.type || 'Cold'}
                        onChange={(e) => handleInlinePatch(lead, { type: e.target.value })}
                        className={`px-2 py-1 rounded-md text-xs font-bold border cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/30 ${
                          lead.type?.toLowerCase() === 'hot' ? 'bg-red-50 text-red-600 border-red-200' :
                          lead.type?.toLowerCase() === 'warm' ? 'bg-orange-50 text-orange-600 border-orange-200' :
                          lead.type?.toLowerCase() === 'won' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                          lead.type?.toLowerCase() === 'lost' ? 'bg-slate-100 text-slate-600 border-slate-300' :
                          'bg-blue-50 text-blue-600 border-blue-200'
                        }`}
                      >
                        <option value="Hot">Hot</option>
                        <option value="Warm">Warm</option>
                        <option value="Cold">Cold</option>
                        <option value="Won">Won</option>
                        <option value="Lost">Lost</option>
                      </select>
                    </td>

                    {/* 4. Status (1-Click Inline Select) */}
                    <td className="px-3 py-3 whitespace-nowrap">
                      <select
                        value={lead.status || 'Pending'}
                        onChange={(e) => handleInlinePatch(lead, { status: e.target.value })}
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/30 max-w-full ${
                          lead.status?.toLowerCase() === 'won' ? 'bg-green-50 text-green-700 border-green-200' :
                          lead.status?.toLowerCase() === 'lost' || lead.status?.toLowerCase() === 'permanently lost' ? 'bg-slate-100 text-slate-600 border-slate-200' :
                          lead.status?.toLowerCase() === 'new' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                          'bg-cyan-50 text-cyan-700 border-cyan-200'
                        }`}
                      >
                        <option value="New">New</option>
                        <option value="Pending">Pending</option>
                        <option value="In Process">In Process</option>
                        <option value="Send Detail">Send Detail</option>
                        <option value="Follow-up Letter">Follow-up Letter</option>
                        <option value="Contacted">Contacted</option>
                        <option value="Won">Won</option>
                        <option value="Lost">Lost</option>
                        <option value="Permanently Lost">Permanently Lost</option>
                      </select>
                    </td>

                    {/* 5. Latest Activity */}
                    <td className="px-3 py-3 overflow-hidden align-top">
                      <div className="flex flex-col items-start gap-1 max-w-full min-w-0">
                        <span className="text-xs text-slate-500 line-clamp-2 leading-relaxed break-words max-w-full">
                          {lead.callLogs && lead.callLogs.length > 0 
                            ? lead.callLogs[lead.callLogs.length - 1].note 
                            : 'No recent notes.'}
                        </span>
                        <button 
                          onClick={() => setViewLogsLead(lead)}
                          className="text-[10px] uppercase tracking-wider font-semibold text-cyan-600 hover:text-cyan-700 mt-1 flex items-center gap-1 transition-colors whitespace-nowrap"
                        >
                          <FileText size={12} className="shrink-0" />
                          <span>View Logs ({lead.callLogs ? lead.callLogs.length : 0})</span>
                        </button>
                      </div>
                    </td>

                    {/* 6. Actions */}
                    <td className="px-3 py-3 text-right align-top">
                      <div className="flex items-center justify-end gap-1 flex-wrap max-w-full">
                        <button 
                          onClick={(e) => {
                            e.preventDefault();
                            const query = encodeURIComponent(`${lead.name} ${lead.mobile || ''}`);
                            window.open(`https://www.google.com/search?q=${query}`, '_blank');
                          }}
                          className="p-1.5 bg-cyan-50 text-cyan-600 rounded-md hover:bg-cyan-100 transition-colors border border-cyan-200 shadow-sm"
                          title="Google Search"
                        >
                          <Search size={12} />
                        </button>
                        <button 
                          onClick={(e) => handleContactClick(e, lead, 'call')}
                          className="p-1.5 bg-blue-50 text-blue-600 rounded-md hover:bg-blue-100 transition-colors border border-blue-200 shadow-sm"
                          title="Call"
                        >
                          <FaPhoneAlt size={12} />
                        </button>
                        <button 
                          onClick={() => handleDeleteLead(lead._id)}
                          className="p-1.5 bg-red-50 text-red-600 rounded-md hover:bg-red-100 transition-colors border border-red-200 shadow-sm"
                          title="Delete Lead"
                        >
                          <Trash2 size={14} />
                        </button>
                        <button 
                          onClick={(e) => handleContactClick(e, lead, 'whatsapp')}
                          className="p-1.5 bg-green-50 text-green-600 rounded-md hover:bg-green-100 transition-colors border border-green-200 shadow-sm"
                          title="WhatsApp"
                        >
                          <FaWhatsapp size={14} />
                        </button>
                        <WhatsAppSentTickButton
                          compact
                          sent={lead.whatsappSent}
                          onToggle={() => {
                            markFollowupInteracted(leadId);
                            markWhatsAppSent(lead, !lead.whatsappSent);
                          }}
                        />
                        <button
                          onClick={() => setScriptModalLead(lead)}
                          className="p-1.5 bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors shadow-sm"
                          title="Show Full Call Script"
                        >
                          <ScrollText size={12} />
                        </button>
                        <button 
                          onClick={() => setEditModalLead(lead)}
                          className="p-1.5 bg-amber-50 text-amber-600 rounded-md hover:bg-amber-100 transition-colors border border-amber-200 shadow-sm"
                          title="Edit Lead"
                        >
                          <Edit size={14} />
                        </button>
                        <button 
                          onClick={() => setLogModalLead(lead)}
                          className="p-1.5 bg-indigo-50 text-indigo-600 rounded-md hover:bg-indigo-100 transition-colors border border-indigo-200 shadow-sm"
                          title="Add Follow-up"
                        >
                          <MessageSquarePlus size={14} />
                        </button>
                        <Link 
                          to={`/leads/${leadId}`}
                          className="p-1.5 bg-slate-50 text-slate-600 rounded-md hover:bg-slate-100 transition-colors border border-slate-200 shadow-sm"
                          title="View Details"
                        >
                          <Eye size={14} />
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Leads List (Mobile Card View) */}
      <div className="md:hidden flex-1 space-y-3 mb-6">
        {filteredLeads.map((lead) => {
          const leadId = getLeadId(lead);
          const isLastActive = Boolean(lastActiveId && String(leadId) === String(lastActiveId));
          const noPickupCount = countNoPickupLogs(lead.callLogs);
          const lostNotPickup = isLostNotPickupLead(lead);
          const isClosedRow = ['won', 'lost', 'permanently lost'].includes(String(lead.status || '').toLowerCase());
          return (
            <div key={leadId || lead._id} data-lead-id={leadId} className={`p-4 border rounded-xl shadow-sm flex flex-col gap-3 transition-colors ${isLastActive ? 'bg-indigo-50/60 border-indigo-300 ring-2 ring-indigo-400/50' : 'bg-white border-slate-100'}`}>
              <div className="flex justify-between items-start gap-2">
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Link to={`/leads/${leadId}`} onClick={() => markFollowupInteracted(leadId)} className="font-bold text-slate-900 hover:text-cyan-600 truncate">
                      {lead.name}
                    </Link>
                    {lostNotPickup ? (
                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded border bg-rose-50 text-rose-700 border-rose-200">
                        📵 Lost (Not Pickup)
                      </span>
                    ) : noPickupCount >= 3 && !isClosedRow ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!window.confirm(`📵 ${lead.name} has ${noPickupCount} "No Response / Not Pickup" attempts.\n\nMark this lead as Lost (Not Pickup)?`)) return;
                          addCallLog(leadId, {
                            note: `Lost (Not Pickup) — Called ${noPickupCount} times, no response.`,
                            typeAtTime: 'Lost',
                            statusAtTime: 'Lost',
                            nextFollowup: null,
                            outcome: 'Lost (Not Pickup)',
                          }).then((res) => {
                            if (res?.data?._id) {
                              setLeads((prev) => (Array.isArray(prev) ? prev : []).map((l) => (getLeadId(l) === leadId ? res.data : l)));
                            }
                          }).catch(() => handleInlinePatch(lead, { status: 'Lost', type: 'Lost', followupDate: null }));
                        }}
                        className="text-[9px] font-bold px-1.5 py-0.2 rounded border bg-amber-50 hover:bg-rose-50 text-amber-800 hover:text-rose-700 border-amber-300 hover:border-rose-300 transition-colors"
                      >
                        📵 {noPickupCount}x Not Pickup • Mark Lost?
                      </button>
                    ) : null}
                  </div>
                  {getCleanOwnerName(lead.ownerName) && (
                    <span className="text-[11px] font-medium text-slate-600 truncate flex items-center gap-1 mt-0.5">
                      <User size={11} className="text-slate-400 shrink-0" />
                      <span className="truncate">{getCleanOwnerName(lead.ownerName)}</span>
                    </span>
                  )}
                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-slate-700">{lead.mobile}</span>
                    <span className="text-slate-300">•</span>
                    <span className="truncate">{lead.city || 'No City'}</span>
                    {lead.followupDate && (
                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${lead.followupImportant ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-orange-50 text-orange-700 border-orange-200'}`}>
                        {lead.followupImportant ? <BellRing size={10} /> : <Clock size={10} />}
                        {new Date(lead.followupDate).toLocaleDateString()}
                        {lead.followupTime ? ` ${formatReminderTimeDisplay(lead.followupTime)}` : ''}
                        {lead.followupLabel ? ` • ${lead.followupLabel}` : ''}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <select
                    value={lead.status || 'Pending'}
                    onChange={(e) => handleInlinePatch(lead, { status: e.target.value })}
                    onClick={(e) => e.stopPropagation()}
                    className={`px-2 py-1 rounded-full text-[11px] font-bold border outline-none max-w-[125px] ${
                      lead.status?.toLowerCase() === 'won' ? 'bg-green-50 text-green-700 border-green-200' :
                      lead.status?.toLowerCase().includes('lost') ? 'bg-slate-100 text-slate-600 border-slate-200' :
                      lead.status?.toLowerCase() === 'new' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                      'bg-cyan-50 text-cyan-700 border-cyan-200'
                    }`}
                  >
                    <option value="New">New</option>
                    <option value="Pending">Pending</option>
                    <option value="In Process">In Process</option>
                    <option value="Send Detail">Send Detail</option>
                    <option value="Follow-up Letter">Follow-up Letter</option>
                    <option value="Contacted">Contacted</option>
                    <option value="Won">Won</option>
                    <option value="Lost">Lost</option>
                    <option value="Permanently Lost">Permanently Lost</option>
                  </select>
                  <select
                    value={lead.type || 'Cold'}
                    onChange={(e) => handleInlinePatch(lead, { type: e.target.value })}
                    onClick={(e) => e.stopPropagation()}
                    className={`px-2 py-0.5 rounded text-[11px] font-bold border outline-none ${
                      lead.type?.toLowerCase() === 'hot' ? 'bg-red-50 text-red-600 border-red-200' :
                      lead.type?.toLowerCase() === 'warm' ? 'bg-orange-50 text-orange-600 border-orange-200' :
                      lead.type?.toLowerCase() === 'won' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                      lead.type?.toLowerCase() === 'lost' ? 'bg-slate-100 text-slate-600 border-slate-200' :
                      'bg-blue-50 text-blue-600 border-blue-200'
                    }`}
                  >
                    <option value="Hot">Hot</option>
                    <option value="Warm">Warm</option>
                    <option value="Cold">Cold</option>
                    <option value="Won">Won</option>
                    <option value="Lost">Lost</option>
                  </select>
                </div>
              </div>
              
              <div className="text-xs text-slate-500 bg-slate-50/80 border border-slate-100 p-2.5 rounded-lg line-clamp-2 leading-relaxed">
                {lead.callLogs && lead.callLogs.length > 0 
                  ? lead.callLogs[lead.callLogs.length - 1].note 
                  : <span className="italic text-slate-400">No notes recorded yet.</span>}
              </div>

              <div className="flex justify-between items-center pt-2 border-t border-slate-100 mt-1">
                <button 
                  onClick={() => setViewLogsLead(lead)} 
                  className="text-[11px] uppercase tracking-wider font-bold text-cyan-600 flex items-center gap-1.5"
                >
                  <FileText size={14} />
                  Logs ({lead.callLogs ? lead.callLogs.length : 0})
                </button>
                <div className="flex gap-1.5 sm:gap-2 flex-wrap justify-end">
                  <button onClick={(e) => {
                    e.preventDefault();
                    const query = encodeURIComponent(`${lead.name} ${lead.mobile || ''}`);
                    window.open(`https://www.google.com/search?q=${query}`, '_blank');
                  }} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-cyan-50 text-cyan-600 rounded-lg border border-cyan-200 shadow-sm" title="Google Search"><Search size={15} /></button>
                  <button onClick={(e) => handleContactClick(e, lead, 'call')} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-blue-50 text-blue-600 rounded-lg border border-blue-200 shadow-sm" title="Call"><FaPhoneAlt size={15} /></button>
                  <button onClick={() => handleDeleteLead(lead._id)} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-red-50 text-red-600 rounded-lg border border-red-200 shadow-sm" title="Delete Lead"><Trash2 size={16} /></button>
                  <button onClick={(e) => handleContactClick(e, lead, 'whatsapp')} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-green-50 text-green-600 rounded-lg border border-green-200 shadow-sm" title="WhatsApp"><FaWhatsapp size={17} /></button>
                  <WhatsAppSentTickButton
                    sent={lead.whatsappSent}
                    onToggle={() => {
                      markFollowupInteracted(leadId);
                      markWhatsAppSent(lead, !lead.whatsappSent);
                    }}
                    className="min-h-[38px]"
                  />
                  <button onClick={() => { markFollowupInteracted(leadId); setScriptModalLead(lead); }} className="min-w-[38px] min-h-[38px] flex items-center justify-center px-2.5 py-2 bg-slate-900 text-white rounded-lg shadow-sm text-[11px] font-bold gap-1" title="Show Full Call Script"><ScrollText size={13} /> Script</button>
                  <button onClick={() => { markFollowupInteracted(leadId); setEditModalLead(lead); }} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-amber-50 text-amber-600 rounded-lg border border-amber-200 shadow-sm" title="Edit Lead"><Edit size={16} /></button>
                  <button onClick={() => { markFollowupInteracted(leadId); setLogModalLead(lead); }} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-indigo-50 text-indigo-600 rounded-lg border border-indigo-200 shadow-sm" title="Log Call"><MessageSquarePlus size={16} /></button>
                  <Link to={`/leads/${leadId}`} onClick={() => markFollowupInteracted(leadId)} className="min-w-[38px] min-h-[38px] flex items-center justify-center p-2 bg-slate-800 text-white rounded-lg shadow-sm" title="View Details"><Eye size={16} /></Link>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );

  return (
    <div className="max-w-7xl mx-auto flex flex-col gap-6 h-full overflow-y-auto pb-10">
      <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
        <h1 className="text-2xl font-bold text-slate-800">Follow-ups</h1>
      </div>

      {overdue.length > 0 && (
        <section>
          <h2 className="text-lg font-bold text-red-500 mb-3 flex items-center gap-2">
            <AlertCircle size={18} /> Overdue ({overdue.length})
          </h2>
          {renderLeadsTable(overdue)}
        </section>
      )}

      <section>
        <h2 className="text-lg font-bold text-primary mb-3 flex items-center gap-2">
          <Clock size={18} /> Due Today ({dueToday.length})
        </h2>
        {dueToday.length === 0 ? (
          <div className="p-6 mb-6 text-center text-slate-400 bg-white border border-border rounded-lg shadow-sm">
            No follow-ups scheduled for today.
          </div>
        ) : (
          renderLeadsTable(dueToday)
        )}
      </section>

      <section>
        <h2 className="text-lg font-bold text-slate-700 mb-3 flex items-center gap-2">
          <Calendar size={18} /> Upcoming ({upcoming.length})
        </h2>
        {upcoming.length === 0 ? (
          <div className="p-6 mb-6 text-center text-slate-400 bg-white border border-border rounded-lg shadow-sm">
            No upcoming follow-ups.
          </div>
        ) : (
          renderLeadsTable(upcoming)
        )}
      </section>

      {completed.length > 0 && (
        <section>
          <h2 className="text-lg font-bold text-green-600 mb-3 flex items-center gap-2">
            <CheckCircle size={18} /> Recently Completed ({completed.length})
          </h2>
          {renderLeadsTable(completed)}
        </section>
      )}

      {/* View Logs Modal */}
      {viewLogsLead && (
        <ViewLogsModal 
          lead={viewLogsLead} 
          onClose={() => setViewLogsLead(null)} 
        />
      )}

      {/* Add Call Log Modal */}
      {logModalLead && (
        <AddCallLogModal 
          lead={logModalLead}
          onClose={() => setLogModalLead(null)}
          onSuccess={(updatedLead) => {
            setLogModalLead(null);
            if (updatedLead) {
              setLeads(prev => prev.map(l => l._id === updatedLead._id ? updatedLead : l));
            } else {
              fetchLeads();
            }
          }}
        />
      )}

      {/* Edit Lead Modal */}
      {editModalLead && (
        <UpdateLeadModal 
          lead={editModalLead}
          onClose={() => setEditModalLead(null)}
          onSuccess={(updatedLead) => {
            setEditModalLead(null);
            if (updatedLead) {
              setLeads(prev => prev.map(l => l._id === updatedLead._id ? updatedLead : l));
            } else {
              fetchLeads();
            }
          }}
        />
      )}

      {/* Select Contact Modal */}
      {contactActionLead && (
        <SelectContactModal 
          lead={contactActionLead}
          actionType={contactActionType}
          onWhatsAppOpened={(targetLead) => {
            markWhatsAppSent(targetLead, true);
            setWhatsappToastLead({ ...targetLead, whatsappSent: true });
          }}
          onClose={() => {
            setContactActionLead(null);
            setContactActionType(null);
          }}
        />
      )}

      {/* Full Call Script Modal */}
      {scriptModalLead && (
        <CallScriptModal
          lead={scriptModalLead}
          onClose={() => setScriptModalLead(null)}
          onLeadUpdated={(updatedLead) => {
            if (updatedLead?._id) {
              setLeads(prev => prev.map(l => getLeadId(l) === getLeadId(updatedLead) ? updatedLead : l));
              setScriptModalLead(updatedLead);
            }
          }}
        />
      )}

      {/* 1-Click WhatsApp Auto-Log Toast */}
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

export default FollowUps;
