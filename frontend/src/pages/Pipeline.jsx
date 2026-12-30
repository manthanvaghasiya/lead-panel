import { useState, useEffect, useContext } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { getLeads, updateLead, getCachedLeads } from '../api/apiClient';
import { useScrollRestore, saveScrollNow, setLastActiveLeadId } from '../hooks/useScrollRestore';
import { extractMobileNumbers, getLeadWhatsAppMessage, openWhatsAppChat, dialPhoneNumber, shouldShowDeptBadge, getCleanOwnerName } from '../utils/contactUtils';
import SelectContactModal from '../components/Modals/SelectContactModal';
import { Search, Plus, Filter, MoreHorizontal, FileText, MessageSquarePlus, X, Sparkles, ImagePlus, ChevronDown, RotateCcw, Trash2, LayoutGrid, Calendar, Edit, User } from 'lucide-react';
import { FaWhatsapp, FaPhoneAlt } from 'react-icons/fa';
import { AddCallLogModal, ViewLogsModal, getLeadId } from './LeadsList';
import UpdateLeadModal from '../components/Modals/UpdateLeadModal';

function Pipeline() {
  const { user } = useContext(AuthContext);
  const [leads, setLeads] = useState(() => getCachedLeads() || []);
  const [loading, setLoading] = useState(() => !getCachedLeads());
  const [search, setSearch] = useState('');
  const [viewLogsLead, setViewLogsLead] = useState(null);
  const [logModalLead, setLogModalLead] = useState(null);
  const [editModalLead, setEditModalLead] = useState(null);
  const [contactActionLead, setContactActionLead] = useState(null);
  const [contactActionType, setContactActionType] = useState(null);
  const [deptFilter, setDeptFilter] = useState('');
  const [eraFilter, setEraFilter] = useState('');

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
      console.error('Error fetching leads:', err);
      setLeads([]);
    } finally {
      setLoading(false);
    }
  };

  const handleContactClick = (e, lead, type) => {
    e.preventDefault();
    setLastActiveLeadId(getLeadId(lead));
    saveScrollNow('main-scroll-container');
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

  const handleDropLead = async (leadId, newStatus) => {
    const safeLeads = Array.isArray(leads) ? leads : [];
    const leadToUpdate = safeLeads.find(l => l._id === leadId);
    if (!leadToUpdate || leadToUpdate.status === newStatus) return;

    setLeads(prev => (Array.isArray(prev) ? prev : []).map(l => l._id === leadId ? { ...l, status: newStatus } : l));
    try {
      await updateLead(leadId, { status: newStatus });
    } catch (err) {
      console.error('Failed to update lead status via drag and drop', err);
      fetchLeads();
    }
  };

  const safeLeads = Array.isArray(leads) ? leads : [];
  const filteredLeads = safeLeads.filter(lead => {
    const searchLower = search.toLowerCase();
    const matchesSearch = 
      lead.name.toLowerCase().includes(searchLower) || 
      (lead.mobile || '').includes(search) ||
      (lead.city || '').toLowerCase().includes(searchLower) ||
      (lead.businessType || '').toLowerCase().includes(searchLower);

    if (!matchesSearch) return false;

    // Department Filter
    if (deptFilter && lead.department !== deptFilter) return false;

    // Era Filter (New vs Old)
    if (eraFilter === 'new' && (lead.isOldData || lead.status?.trim().toLowerCase() !== 'new')) return false;
    if (eraFilter === 'old' && !lead.isOldData) return false;

    return true;
  });

  const boardStatuses = ['New', 'Pending', 'Contacted', 'Send Detail', 'Follow-up Letter', 'In Process', 'Won', 'Lost'];
  
  const [draggedLeadId, setDraggedLeadId] = useState(null);

  const handleDragStart = (e, leadId) => {
    setDraggedLeadId(leadId);
    e.dataTransfer.setData('leadId', leadId);
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => {
      const el = document.getElementById(`pipeline-card-${leadId}`);
      if (el) el.classList.add('opacity-50');
    }, 0);
  };

  const handleDragEnd = (e, leadId) => {
    setDraggedLeadId(null);
    const el = document.getElementById(`pipeline-card-${leadId}`);
    if (el) el.classList.remove('opacity-50');
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDragEnter = (e) => {
    e.preventDefault();
    e.currentTarget.classList.add('bg-slate-100/80');
  };

  const handleDragLeave = (e) => {
    e.currentTarget.classList.remove('bg-slate-100/80');
  };

  const handleDrop = (e, status) => {
    e.preventDefault();
    e.currentTarget.classList.remove('bg-slate-100/80');
    const leadId = e.dataTransfer.getData('leadId');
    if (leadId) {
      handleDropLead(leadId, status);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[200px]">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search size={16} className="text-slate-400" />
          </div>
          <input
            type="text"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 outline-none transition-all shadow-sm"
            placeholder="Search active leads in pipeline..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="text-xs font-bold bg-amber-50/80 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-amber-500/20 shadow-sm"
          value={eraFilter}
          onChange={(e) => setEraFilter(e.target.value)}
        >
          <option value="">Data: All Eras</option>
          <option value="new">✨ New Leads</option>
          <option value="old">📦 Old Data</option>
        </select>

        <select
          className="text-xs font-bold bg-indigo-50/80 border border-indigo-200 text-indigo-900 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500/20 shadow-sm"
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
        >
          <option value="">Dept: All</option>
          <option value="tech">💻 Tech Dept</option>
          <option value="marketing">📢 Marketing Dept</option>
          <option value="google">📍 Google Dept</option>
        </select>
      </div>

      <div className="flex-1 overflow-x-auto overflow-y-hidden pb-4 -mx-4 px-4 sm:mx-0 sm:px-0 custom-scrollbar">
        {loading ? (
          <div className="p-12 text-center text-slate-500 font-medium">Loading pipeline...</div>
        ) : (
          <div className="flex gap-4 h-full min-w-max pb-2">
            {boardStatuses.map(status => {
              const columnLeads = filteredLeads.filter(l => {
                const s = l.status || 'Pending';
                if (status === 'Lost') {
                  return s === 'Lost' || s === 'Permanently Lost';
                }
                return s === status;
              });
              
              return (
                <div 
                  key={status}
                  className="w-[300px] flex flex-col bg-slate-50/50 rounded-xl border border-slate-200/60 overflow-hidden shadow-sm transition-colors duration-200"
                  onDragOver={handleDragOver}
                  onDragEnter={handleDragEnter}
                  onDragLeave={handleDragLeave}
                  onDrop={(e) => handleDrop(e, status)}
                >
                  <div className="p-3 border-b border-slate-200/60 bg-white/50 backdrop-blur-sm sticky top-0 flex items-center justify-between">
                    <h3 className="font-bold text-sm text-slate-700 flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${status === 'Won' ? 'bg-green-500' : status === 'Lost' ? 'bg-slate-400' : status === 'New' ? 'bg-purple-500' : status === 'Pending' ? 'bg-cyan-500' : 'bg-blue-500'}`}></span>
                      {status}
                    </h3>
                    <span className="text-xs font-semibold text-slate-500 bg-slate-200/50 px-2 py-0.5 rounded-full">
                      {columnLeads.length}
                    </span>
                  </div>
                  
                  <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
                    {columnLeads.map(lead => {
                      const leadId = getLeadId(lead);
                      return (
                      <div 
                        key={leadId || lead._id}
                        id={`pipeline-card-${leadId || lead._id}`}
                        draggable
                        onDragStart={(e) => handleDragStart(e, leadId || lead._id)}
                        onDragEnd={(e) => handleDragEnd(e, leadId || lead._id)}
                        className="bg-white p-3 border border-slate-200 rounded-lg shadow-sm cursor-grab active:cursor-grabbing hover:border-cyan-300 hover:shadow-md transition-all group relative"
                      >
                        <div className="flex justify-between items-start mb-2">
                          <div className="flex flex-col min-w-0 pr-2">
                            <Link to={`/leads/${leadId}`} className="font-bold text-sm text-slate-900 truncate hover:text-cyan-600 transition-colors">
                              {lead.name}
                            </Link>
                            {getCleanOwnerName(lead.ownerName) && (
                              <span className="text-[11px] font-medium text-slate-600 truncate flex items-center gap-1 mt-0.5">
                                <User size={10} className="text-slate-400 shrink-0" />
                                <span className="truncate">{getCleanOwnerName(lead.ownerName)}</span>
                              </span>
                            )}
                            <div className="flex items-center gap-1 mt-1 flex-wrap">
                              {lead.isOldData ? (
                                <span className="text-[8px] font-bold px-1 py-0.2 rounded border bg-amber-50 text-amber-700 border-amber-200">
                                  📦 Old
                                </span>
                              ) : lead.status?.trim().toLowerCase() === 'new' ? (
                                <span className="text-[8px] font-bold px-1 py-0.2 rounded border bg-emerald-50 text-emerald-700 border-emerald-200">
                                  ✨ New
                                </span>
                              ) : null}
                              {shouldShowDeptBadge(user?.role, lead.department) && (
                                <span className={`text-[8px] font-bold px-1 py-0.2 rounded border ${
                                  lead.department === 'marketing'
                                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                                    : lead.department === 'google'
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}>
                                  {lead.department === 'marketing' ? '📢 Mkt' : lead.department === 'google' ? '📍 Google' : '💻 Tech'}
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-medium text-slate-500 mt-1">{lead.mobile}</span>
                          </div>
                          <span className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border 
                            ${lead.type?.toLowerCase() === 'hot' ? 'bg-red-50 text-red-600 border-red-200' :
                              lead.type?.toLowerCase() === 'warm' ? 'bg-orange-50 text-orange-600 border-orange-200' :
                              'bg-blue-50 text-blue-600 border-blue-200'}`}>
                            {lead.type || 'Cold'}
                          </span>
                        </div>
                        
                        <div className="text-[11px] text-slate-500 bg-slate-50/80 p-2 rounded-md line-clamp-2 leading-relaxed border border-slate-100 mb-2">
                          {lead.callLogs && lead.callLogs.length > 0 
                            ? lead.callLogs[lead.callLogs.length - 1].note 
                            : <span className="italic text-slate-400">No notes.</span>}
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                          {lead.followupDate ? (
                            <span className="text-[10px] font-medium text-orange-600 flex items-center gap-1 bg-orange-50 px-1.5 py-0.5 rounded">
                              <Calendar size={10} className="mb-0.5" />
                              {new Date(lead.followupDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400 truncate max-w-[80px]">{lead.city || 'No city'}</span>
                          )}
                          
                          <div className="flex items-center gap-1 opacity-0 md:group-hover:opacity-100 transition-opacity">
                            <button onClick={(e) => handleContactClick(e, lead, 'call')} className="p-1 text-blue-600 hover:bg-blue-50 rounded" title="Call"><FaPhoneAlt size={10} /></button>
                            <button onClick={(e) => handleContactClick(e, lead, 'whatsapp')} className="p-1 text-green-600 hover:bg-green-50 rounded" title="WhatsApp"><FaWhatsapp size={12} /></button>
                            <button onClick={() => setEditModalLead(lead)} className="p-1 text-amber-600 hover:bg-amber-50 rounded" title="Edit Lead"><Edit size={12} /></button>
                            <button onClick={() => setLogModalLead(lead)} className="p-1 text-indigo-600 hover:bg-indigo-50 rounded" title="Add Follow-up"><MessageSquarePlus size={12} /></button>
                          </div>
                        </div>
                      </div>
                      );
                    })}
                    {columnLeads.length === 0 && (
                      <div className="h-24 flex items-center justify-center border-2 border-dashed border-slate-200/60 rounded-lg text-xs text-slate-400 font-medium bg-slate-50/30">
                        Drop leads here
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {viewLogsLead && (
        <ViewLogsModal 
          lead={viewLogsLead} 
          onClose={() => setViewLogsLead(null)} 
        />
      )}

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

      {contactActionLead && (
        <SelectContactModal 
          lead={contactActionLead}
          actionType={contactActionType}
          onWhatsAppOpened={(targetLead) => {
            const lid = getLeadId(targetLead);
            setLeads(prev => prev.map(l => getLeadId(l) === lid ? { ...l, whatsappSent: true } : l));
            updateLead(lid, { whatsappSent: true }).catch(() => {});
          }}
          onClose={() => {
            setContactActionLead(null);
            setContactActionType(null);
          }}
        />
      )}
    </div>
  );
}

export default Pipeline;
