import { useState, useRef, useMemo, useContext } from 'react';
import {
  Upload, Download, FileSpreadsheet, Check, AlertTriangle, ArrowRight,
  X, Calendar, Filter, Clipboard, Sparkles, ChevronDown
} from 'lucide-react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { bulkImportLeads, getLeads } from '../api/apiClient';
import { AuthContext } from '../context/AuthContext';
import LeadOriginField from '../components/LeadOriginField';
import BulkImageImport from './BulkImageImport';
import {
  IMPORT_DB_FIELDS,
  autoMapHeaders,
  detectGeminiDailySheet,
  parsePastedTableText,
  transformMappedLeadRow,
} from '../utils/sheetImportParser';

function ImportExport() {
  const { user } = useContext(AuthContext);
  const [importMode, setImportMode] = useState('file'); // 'file' | 'paste'
  const [pastedText, setPastedText] = useState('');
  const [file, setFile] = useState(null);
  const [sourceLabel, setSourceLabel] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const [parsedRows, setParsedRows] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [mapping, setMapping] = useState({});
  const [showMapping, setShowMapping] = useState(false);
  const [isGeminiSheet, setIsGeminiSheet] = useState(false);

  const [defaultLeadOrigin, setDefaultLeadOrigin] = useState('');
  const [defaultSource, setDefaultSource] = useState('Website');
  const [defaultDepartment, setDefaultDepartment] = useState(() =>
    user?.role === 'admin' ? 'tech' : (user?.role || 'tech')
  );
  const [autoGenerateWhatsAppPitch, setAutoGenerateWhatsAppPitch] = useState(true);

  const [importing, setImporting] = useState(false);
  const [results, setResults] = useState(null);

  // Export states
  const [exporting, setExporting] = useState(false);
  const [exportFilter, setExportFilter] = useState({ dateRange: 'all', status: 'all' });

  const fileInputRef = useRef(null);
  const requiredFields = ['name', 'mobile'];

  const resetLoadedData = () => {
    setFile(null);
    setSourceLabel('');
    setParsedRows([]);
    setHeaders([]);
    setMapping({});
    setShowMapping(false);
    setIsGeminiSheet(false);
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleChange = (e) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      handleFile(e.target.files[0]);
    }
  };

  const processData = (data, fileHeaders, label = '') => {
    const cleanHeaders = (fileHeaders || []).filter((h) => h !== undefined && h !== null && String(h).trim() !== '');
    const cleanRows = (data || []).filter((row) =>
      row && Object.values(row).some((v) => v !== undefined && v !== null && String(v).trim() !== '')
    );

    if (cleanHeaders.length === 0 || cleanRows.length === 0) {
      alert('No valid rows or column headers found in the input.');
      return;
    }

    const detectedGemini = detectGeminiDailySheet(cleanHeaders);
    const autoMapped = autoMapHeaders(cleanHeaders);

    setSourceLabel(label || `${cleanRows.length} rows ready`);
    setHeaders(cleanHeaders);
    setParsedRows(cleanRows);
    setMapping(autoMapped);
    setIsGeminiSheet(detectedGemini);
    setShowMapping(!autoMapped.name || !autoMapped.mobile || !detectedGemini);

    if (detectedGemini) {
      setDefaultLeadOrigin((prev) => prev || 'Gemini Automation');
      setAutoGenerateWhatsAppPitch(true);
    }
  };

  const handleFile = (uploadedFile) => {
    setFile(uploadedFile);
    setResults(null);
    const lowerName = uploadedFile.name.toLowerCase();

    if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.txt')) {
      Papa.parse(uploadedFile, {
        header: true,
        skipEmptyLines: 'greedy',
        complete: (res) => {
          processData(res.data, res.meta?.fields || [], uploadedFile.name);
        },
        error: (err) => {
          alert(`Could not parse file: ${err.message}`);
        },
      });
    } else {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: 'array' });
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
          const jsonData = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });
          if (jsonData.length > 0) {
            processData(jsonData, Object.keys(jsonData[0]), uploadedFile.name);
          } else {
            alert('The uploaded spreadsheet is empty.');
          }
        } catch (err) {
          alert(`Could not read spreadsheet: ${err.message}`);
        }
      };
      reader.readAsArrayBuffer(uploadedFile);
    }
  };

  const handleParsePasted = () => {
    setResults(null);
    const { headers: parsedHeaders, rows } = parsePastedTableText(pastedText);
    if (rows.length === 0 || parsedHeaders.length === 0) {
      alert('Could not detect rows. Copy rows directly from Google Sheets, Excel, CSV, or a Markdown table and paste here.');
      return;
    }
    processData(rows, parsedHeaders, `Pasted Sheet (${rows.length} rows)`);
  };

  const importOptions = useMemo(() => ({
    defaultSource,
    defaultLeadOrigin,
    defaultDepartment: user?.role === 'admin' ? defaultDepartment : undefined,
    autoGenerateWhatsAppPitch,
  }), [defaultSource, defaultLeadOrigin, defaultDepartment, autoGenerateWhatsAppPitch, user?.role]);

  const transformedLeads = useMemo(() => {
    if (!parsedRows.length || !mapping.name || !mapping.mobile) return [];
    return parsedRows
      .map((row) => transformMappedLeadRow(row, mapping, importOptions))
      .filter(Boolean);
  }, [parsedRows, mapping, importOptions]);

  const handleImport = async () => {
    const missing = requiredFields.filter((f) => !mapping[f]);
    if (missing.length > 0) {
      alert(`Please map the required fields: ${missing.join(', ')}`);
      return;
    }

    if (transformedLeads.length === 0) {
      alert('No valid rows with both Name and a valid 5+ digit Mobile number were found.');
      return;
    }

    setImporting(true);
    try {
      let totalImported = 0;
      let totalSkipped = 0;

      // Chunk cleanly in batches of 500 to stay well under server payload & rate limits
      const CHUNK_SIZE = 500;
      for (let i = 0; i < transformedLeads.length; i += CHUNK_SIZE) {
        const chunk = transformedLeads.slice(i, i + CHUNK_SIZE);
        const { data } = await bulkImportLeads(chunk);
        totalImported += data.imported ?? 0;
        totalSkipped += data.skipped ?? 0;
      }

      const invalidRows = parsedRows.length - transformedLeads.length;
      setResults({
        success: totalImported,
        skipped: totalSkipped + invalidRows,
        totalProcessed: parsedRows.length,
      });
      resetLoadedData();
      setPastedText('');
    } catch (err) {
      console.error('Failed to bulk import:', err);
      setResults({
        error: true,
        errorMessage: err.response?.data?.message || 'Server error during bulk import.',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const { data } = await getLeads();
      let filteredData = Array.isArray(data) ? data : (data?.leads || []);

      if (exportFilter.status !== 'all') {
        filteredData = filteredData.filter((lead) => lead.status === exportFilter.status);
      }

      const now = new Date();
      if (exportFilter.dateRange === 'today') {
        filteredData = filteredData.filter((lead) => new Date(lead.createdAt).toDateString() === now.toDateString());
      } else if (exportFilter.dateRange === 'week') {
        const weekAgo = new Date(now);
        weekAgo.setDate(weekAgo.getDate() - 7);
        filteredData = filteredData.filter((lead) => new Date(lead.createdAt) >= weekAgo);
      } else if (exportFilter.dateRange === 'month') {
        const monthAgo = new Date(now);
        monthAgo.setMonth(monthAgo.getMonth() - 1);
        filteredData = filteredData.filter((lead) => new Date(lead.createdAt) >= monthAgo);
      }

      if (filteredData.length === 0) {
        alert('No leads found matching your filters.');
        setExporting(false);
        return;
      }

      const exportData = filteredData.map((lead) => ({
        Name: lead.name,
        Owner: lead.ownerName || '',
        Mobile: lead.mobile,
        Type: lead.type,
        Status: lead.status,
        'Ask For': lead.source,
        'Lead Came From': lead.leadOrigin || '',
        'Business Type': lead.businessType || '',
        City: lead.city || '',
        Website: lead.website || '',
        Instagram: lead.socials?.instagram || '',
        'IG Followers': lead.socials?.instagramFollowers || '',
        Rating: lead.socials?.rating || '',
        Reviews: lead.socials?.reviews || '',
        'Pitch Angle': lead.socials?.summary || '',
        'WhatsApp Pitch': lead.socials?.whatsappMessage || '',
        'Created At': new Date(lead.createdAt).toLocaleDateString(),
        'Last Note': lead.callLogs?.length > 0 ? lead.callLogs[lead.callLogs.length - 1].note : '',
      }));

      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Leads');
      XLSX.writeFile(wb, `Webiox_Leads_${new Date().toISOString().split('T')[0]}.xlsx`);
    } catch (err) {
      console.error(err);
      alert('Failed to export data');
    } finally {
      setExporting(false);
    }
  };

  const missingRequired = requiredFields.filter((f) => !mapping[f]);

  return (
    <div className="max-w-6xl mx-auto flex flex-col gap-8 pb-10">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-black text-slate-800 tracking-tight">Data Center</h1>
        <p className="text-slate-500 mt-1">
          Upload CSV/Excel or copy-paste daily Google Sheet rows directly into your encrypted CRM with smart pitch auto-mapping.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Import Section (3/5 width) */}
        <div className="lg:col-span-3 flex flex-col gap-6">
          <div className="card p-0 overflow-hidden shadow-sm border-slate-200">
            <div className="bg-slate-50 p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                  <Upload size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-800">Import Leads</h2>
                  <p className="text-xs text-slate-500 font-medium uppercase tracking-wider">
                    CSV / Excel Upload or Direct Sheet Paste
                  </p>
                </div>
              </div>

              {parsedRows.length === 0 && (
                <div className="inline-flex bg-slate-200/70 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setImportMode('file')}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition-all ${
                      importMode === 'file' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileSpreadsheet size={14} /> Upload File
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('paste')}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 transition-all ${
                      importMode === 'paste' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Clipboard size={14} /> Paste Sheet / Table
                  </button>
                </div>
              )}
            </div>

            <div className="p-6">
              {parsedRows.length === 0 ? (
                importMode === 'file' ? (
                  <div
                    className={`relative w-full h-64 border-2 border-dashed rounded-xl flex flex-col items-center justify-center transition-all duration-200 cursor-pointer overflow-hidden ${
                      dragActive ? 'border-indigo-500 bg-indigo-50/50 scale-[1.02]' : 'border-slate-300 hover:border-indigo-400 hover:bg-slate-50'
                    }`}
                    onDragEnter={handleDrag}
                    onDragLeave={handleDrag}
                    onDragOver={handleDrag}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      accept=".csv,.xlsx,.tsv"
                      onChange={handleChange}
                    />
                    <div className="w-20 h-20 rounded-full bg-indigo-100/50 flex items-center justify-center mb-4">
                      <FileSpreadsheet size={36} className="text-indigo-500" />
                    </div>
                    <h3 className="text-lg font-bold text-slate-700">Click to upload or drag and drop</h3>
                    <p className="text-sm text-slate-500 mt-1 font-medium">
                      CSV or Excel (XLSX) — supports Google Sheets exports automatically
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <div className="bg-indigo-50/70 border border-indigo-100 rounded-xl p-3 text-xs text-indigo-800 flex items-start gap-2">
                      <Sparkles size={16} className="text-indigo-600 shrink-0 mt-0.5" />
                      <div>
                        <strong>Fastest way:</strong> Select your daily rows directly inside Google Sheets, press <kbd className="px-1.5 py-0.5 bg-white border border-indigo-200 rounded font-mono">Ctrl+C</kbd>, and paste below (<kbd className="px-1.5 py-0.5 bg-white border border-indigo-200 rounded font-mono">Ctrl+V</kbd>). Automatically splits Rating & Reviews, maps Priorities (Hot/Warm), and generates WhatsApp pitches.
                      </div>
                    </div>
                    <textarea
                      rows={8}
                      value={pastedText}
                      onChange={(e) => setPastedText(e.target.value)}
                      placeholder="Paste copied Google Sheet rows, CSV text, or Markdown table here..."
                      className="w-full border border-slate-300 rounded-xl p-3 text-xs font-mono bg-slate-50/50 focus:bg-white focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                    />
                    <button
                      type="button"
                      onClick={handleParsePasted}
                      disabled={!pastedText.trim()}
                      className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-sm shadow-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      <Clipboard size={16} /> Parse Pasted Leads
                    </button>
                  </div>
                )
              ) : (
                <div className="flex flex-col gap-5 animation-fade-in">
                  {/* Source File/Paste Summary Banner */}
                  <div className="flex justify-between items-center bg-indigo-50 border border-indigo-100 p-3.5 rounded-xl">
                    <div className="flex items-center gap-3 min-w-0">
                      <FileSpreadsheet size={24} className="text-indigo-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-sm text-slate-800 truncate">{file?.name || sourceLabel}</p>
                          {isGeminiSheet && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                              <Sparkles size={11} /> Daily Sheet Auto-Mapped
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                          <strong>{transformedLeads.length}</strong> valid leads ready out of <strong>{parsedRows.length}</strong> rows
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={resetLoadedData}
                      className="p-1.5 hover:bg-indigo-100 rounded text-indigo-600 transition-colors shrink-0"
                      title="Clear & choose another input"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {/* Batch Defaults & Smart Enrichment Options */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <LeadOriginField
                        value={defaultLeadOrigin}
                        onChange={setDefaultLeadOrigin}
                        label="Default Lead Came From"
                        labelClassName="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1"
                        inputClassName="w-full border border-slate-200 rounded-lg p-2 text-xs bg-white font-medium focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                        Default Ask For (if not in sheet)
                      </label>
                      <input
                        type="text"
                        value={defaultSource}
                        onChange={(e) => setDefaultSource(e.target.value)}
                        placeholder="Website"
                        className="w-full border border-slate-200 rounded-lg p-2 text-xs bg-white font-medium focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    {user?.role === 'admin' && (
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                          Target Department
                        </label>
                        <select
                          value={defaultDepartment}
                          onChange={(e) => setDefaultDepartment(e.target.value)}
                          className="w-full border border-slate-200 rounded-lg p-2 text-xs bg-white font-semibold focus:outline-none focus:border-indigo-500"
                        >
                          <option value="tech">Tech Dept</option>
                          <option value="marketing">Marketing Dept</option>
                        </select>
                      </div>
                    )}

                    <label className="sm:col-span-2 flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={autoGenerateWhatsAppPitch}
                        onChange={(e) => setAutoGenerateWhatsAppPitch(e.target.checked)}
                        className="w-4 h-4 rounded accent-indigo-600"
                      />
                      Auto-generate personalized WhatsApp pitch per lead (uses Owner, Reviews, IG Followers & Pitch Angle)
                    </label>
                  </div>

                  {/* Transformed Live Preview (first 5 rows) */}
                  {transformedLeads.length > 0 && (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="bg-slate-50 border-b border-slate-200 px-3.5 py-2.5 text-xs font-bold text-slate-700 flex items-center justify-between">
                        <span>Preview (First {Math.min(5, transformedLeads.length)} of {transformedLeads.length} Leads)</span>
                        <span className="text-[11px] font-semibold text-emerald-700">
                          Rating, Priority & Pitch normalized automatically
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50/70 text-slate-500 font-bold border-b border-slate-100">
                            <tr>
                              <th className="p-2.5">Business & Owner</th>
                              <th className="p-2.5">Mobile</th>
                              <th className="p-2.5">Type / Social</th>
                              <th className="p-2.5">Pitch / WhatsApp</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {transformedLeads.slice(0, 5).map((item, idx) => (
                              <tr key={idx}>
                                <td className="p-2.5">
                                  <div className="font-bold text-slate-800 max-w-[180px] truncate">{item.name}</div>
                                  <div className="text-[11px] text-slate-500">
                                    {item.ownerName || 'No owner'} • {item.city || 'No city'}
                                  </div>
                                </td>
                                <td className="p-2.5 font-mono font-semibold text-slate-700 whitespace-nowrap">
                                  {item.mobile}
                                </td>
                                <td className="p-2.5 whitespace-nowrap">
                                  <span
                                    className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border mr-1 ${
                                      item.type === 'Hot'
                                        ? 'bg-red-50 text-red-600 border-red-200'
                                        : item.type === 'Warm'
                                        ? 'bg-orange-50 text-orange-600 border-orange-200'
                                        : 'bg-blue-50 text-blue-600 border-blue-200'
                                    }`}
                                  >
                                    {item.type}
                                  </span>
                                  {item.socials?.rating && (
                                    <span className="text-[11px] text-amber-700 font-semibold">
                                      {item.socials.rating}★ ({item.socials.reviews || 0})
                                    </span>
                                  )}
                                  {item.socials?.instagramFollowers && (
                                    <div className="text-[10px] text-purple-600 font-semibold mt-0.5">
                                      IG: {item.socials.instagramFollowers}
                                    </div>
                                  )}
                                </td>
                                <td className="p-2.5 max-w-[200px]">
                                  <p className="text-[11px] text-slate-600 line-clamp-2">
                                    {item.socials?.whatsappMessage || item.socials?.summary || '-'}
                                  </p>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Column Mapper (auto-collapsed when required fields are already matched) */}
                  <details
                    open={showMapping}
                    onToggle={(e) => setShowMapping(e.currentTarget.open)}
                    className="border border-slate-200 rounded-xl overflow-hidden group"
                  >
                    <summary className="bg-slate-50 border-b border-slate-200 p-3 font-semibold text-sm text-slate-700 flex items-center justify-between cursor-pointer select-none">
                      <span className="flex items-center gap-2">
                        <Check className={missingRequired.length === 0 ? 'text-green-500' : 'text-amber-500'} size={16} />
                        Column Mapping ({Object.values(mapping).filter(Boolean).length} fields matched)
                      </span>
                      <ChevronDown size={16} className="text-slate-400 group-open:rotate-180 transition-transform" />
                    </summary>
                    <div className="p-4 bg-white grid gap-3 max-h-80 overflow-y-auto">
                      {IMPORT_DB_FIELDS.map((field) => (
                        <div key={field.key} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                          <div className="w-56 shrink-0 flex items-center gap-2 font-medium text-xs text-slate-700">
                            <span>{field.icon}</span> {field.label}
                          </div>
                          <div className="hidden sm:block text-slate-300"><ArrowRight size={14} /></div>
                          <select
                            className={`flex-1 border text-xs rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 ${
                              !mapping[field.key] && field.required ? 'border-red-300 bg-red-50 text-red-900' : 'border-slate-200 bg-white'
                            }`}
                            value={mapping[field.key] || ''}
                            onChange={(e) => setMapping({ ...mapping, [field.key]: e.target.value })}
                          >
                            <option value="">-- Ignore --</option>
                            {headers.map((h) => (
                              <option key={h} value={h}>{h}</option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </details>

                  <button
                    type="button"
                    className="w-full py-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-lg shadow-lg hover:shadow-xl transition-all disabled:opacity-60 flex items-center justify-center gap-3"
                    onClick={handleImport}
                    disabled={importing || transformedLeads.length === 0}
                  >
                    {importing ? (
                      <span className="animate-pulse">Importing {transformedLeads.length} leads securely...</span>
                    ) : (
                      <>
                        <Upload size={20} /> Import {transformedLeads.length} Leads
                      </>
                    )}
                  </button>
                </div>
              )}

              {results && (
                <div
                  className={`mt-6 p-4 rounded-xl flex items-start gap-3 border ${
                    results.error ? 'bg-red-50 border-red-200 text-red-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}
                >
                  {results.error ? <AlertTriangle className="mt-0.5 shrink-0" size={20} /> : <Check className="mt-0.5 shrink-0" size={20} />}
                  <div>
                    <h4 className="font-bold text-sm">{results.error ? 'Import Failed' : 'Import Successful'}</h4>
                    {results.error ? (
                      <p className="text-sm mt-1 opacity-90">{results.errorMessage}</p>
                    ) : (
                      <ul className="text-sm mt-1 opacity-90 list-disc list-inside">
                        <li><strong>{results.success}</strong> new leads added to CRM</li>
                        <li><strong>{results.skipped}</strong> skipped (duplicates or invalid mobile)</li>
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Export Section (2/5 width) */}
        <div className="lg:col-span-2 flex flex-col gap-6">
          <div className="card p-0 overflow-hidden shadow-sm border-slate-200 h-full flex flex-col">
            <div className="bg-slate-50 p-4 border-b border-slate-100 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                <Download size={20} />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-800">Export Leads</h2>
                <p className="text-xs text-slate-500 font-medium uppercase tracking-wider">Download to Excel</p>
              </div>
            </div>

            <div className="p-6 flex-1 flex flex-col gap-6">
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                  <Calendar size={14} /> Date Range
                </label>
                <select
                  className="w-full border border-slate-200 rounded-lg p-2.5 text-sm bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all"
                  value={exportFilter.dateRange}
                  onChange={(e) => setExportFilter({ ...exportFilter, dateRange: e.target.value })}
                >
                  <option value="all">All Time</option>
                  <option value="today">Today</option>
                  <option value="week">Last 7 Days</option>
                  <option value="month">Last 30 Days</option>
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                  <Filter size={14} /> Status
                </label>
                <select
                  className="w-full border border-slate-200 rounded-lg p-2.5 text-sm bg-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all"
                  value={exportFilter.status}
                  onChange={(e) => setExportFilter({ ...exportFilter, status: e.target.value })}
                >
                  <option value="all">All Statuses</option>
                  <option value="Pending">Pending</option>
                  <option value="In Process">In Process</option>
                  <option value="Send Detail">Send Detail</option>
                  <option value="Contacted">Contacted</option>
                  <option value="Won">Won</option>
                  <option value="Lost">Lost</option>
                  <option value="Permanently Lost">Permanently Lost</option>
                </select>
              </div>

              <div className="mt-auto pt-6 border-t border-slate-100">
                <button
                  onClick={handleExport}
                  disabled={exporting}
                  className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg shadow-lg hover:shadow-xl transition-all disabled:opacity-70 flex items-center justify-center gap-3"
                >
                  {exporting ? <span className="animate-pulse">Generating File...</span> : <><Download size={20} /> Export Data</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bulk Image Import Section */}
      <div className="mt-4 pt-8 border-t border-slate-200">
        <BulkImageImport isComponent={true} />
      </div>
    </div>
  );
}

export default ImportExport;
