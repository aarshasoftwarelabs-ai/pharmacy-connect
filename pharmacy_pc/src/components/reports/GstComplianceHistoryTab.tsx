import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
  Upload,
  ExternalLink,
  RefreshCw,
  Copy,
  Edit3,
  ArrowUpRight,
  FileJson,
  Printer,
  X,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { getPharmacyId } from '../../config/development';
import {
  ReportService,
  GstFilingHistoryResponse,
  GstFilingHistoryMonth,
} from '../../services/reportService';
import { PharmacyService } from '../../services/pharmacyService';
import CustomDatePicker from '../ui/CustomDatePicker';

interface GstComplianceHistoryTabProps {
  onOpenMonthReturn?: (fromDate: string, toDate: string) => void;
  onGstinUpdated?: () => void;
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export default function GstComplianceHistoryTab({
  onOpenMonthReturn,
  onGstinUpdated,
}: GstComplianceHistoryTabProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [data, setData] = useState<GstFilingHistoryResponse | null>(null);
  const [selectedFy, setSelectedFy] = useState<string>('');
  const [copiedGstin, setCopiedGstin] = useState(false);

  // GSTIN onboarding / check input
  const [gstinInput, setGstinInput] = useState('');
  const [stateInput, setStateInput] = useState('Gujarat');
  const [savingGstin, setSavingGstin] = useState(false);

  // Sync & JSON upload states
  const [uploadingJson, setUploadingJson] = useState(false);
  const [syncingGsp, setSyncingGsp] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  // Edit filing record modal state
  const [editingMonth, setEditingMonth] = useState<GstFilingHistoryMonth | null>(null);
  const [editG1Status, setEditG1Status] = useState<'FILED' | 'PENDING'>('PENDING');
  const [editG1Date, setEditG1Date] = useState('');
  const [editG1Arn, setEditG1Arn] = useState('');
  const [editG3Status, setEditG3Status] = useState<'FILED' | 'PENDING'>('PENDING');
  const [editG3Date, setEditG3Date] = useState('');
  const [editG3Arn, setEditG3Arn] = useState('');
  const [editTaxPaid, setEditTaxPaid] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [savingRecord, setSavingRecord] = useState(false);

  const loadHistory = async (overrideGstin?: string) => {
    try {
      setLoading(true);
      setError(null);
      const res = await ReportService.getGstFilingHistory(getPharmacyId(), overrideGstin);
      setData(res);
      if (res.financialYears.length > 0) {
        setSelectedFy(prev =>
          res.financialYears.some(f => f.label === prev) ? prev : res.financialYears[0].label
        );
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load 3-year GST filing history');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const fyMonths = useMemo(() => {
    if (!data) return [];
    return data.months.filter(m => m.financialYear === selectedFy);
  }, [data, selectedFy]);

  const handleSavePharmacyGstin = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = gstinInput.trim().toUpperCase();
    if (!GSTIN_REGEX.test(clean)) {
      setBanner({ type: 'error', text: 'Please enter a valid 15-character GSTIN (e.g. 24AAAAA0000A1Z5).' });
      return;
    }
    try {
      setSavingGstin(true);
      setBanner(null);
      const pharmacyId = data?.pharmacy?.id || getPharmacyId();
      await PharmacyService.updatePharmacyProfile(pharmacyId, {
        gstin: clean,
        gstRegistered: true,
        state: stateInput.trim() || 'Gujarat',
      });
      setGstinInput('');
      setBanner({ type: 'success', text: `GSTIN ${clean} verified and saved. Loaded live 3-year history.` });
      await loadHistory();
      onGstinUpdated?.();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to save GSTIN' });
    } finally {
      setSavingGstin(false);
    }
  };

  const handleCopyAndOpenPortal = async () => {
    const gstin = data?.pharmacy?.gstin || '';
    if (gstin && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(gstin);
        setCopiedGstin(true);
        setTimeout(() => setCopiedGstin(false), 3000);
      } catch {
        // Clipboard permission ignored
      }
    }
    window.open('https://services.gst.gov.in/services/searchtp', '_blank', 'noopener,noreferrer');
    setBanner({
      type: 'info',
      text: `Copied GSTIN (${gstin}) and opened the official GST Portal. Check your filing table there, or upload your downloaded GSTR-1 / GSTR-3B JSON below.`,
    });
  };

  const handleJsonUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    try {
      setUploadingJson(true);
      setBanner(null);
      const payloads: any[] = [];
      for (const file of files) {
        const text = await file.text();
        payloads.push(JSON.parse(text));
      }
      const res = await ReportService.importGstPortalJson(getPharmacyId(), payloads);
      const periodSummary = res.records.map(r => `${r.formType} (${r.returnPeriod})`).join(', ');
      setBanner({
        type: 'success',
        text: `Imported ${res.importedCount} official GST return file(s): ${periodSummary}.`,
      });
      await loadHistory();
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err.message || 'Could not parse or import GST JSON. Make sure it is a valid GSTR-1 or GSTR-3B JSON.',
      });
    } finally {
      setUploadingJson(false);
      if (jsonInputRef.current) jsonInputRef.current.value = '';
    }
  };

  const handleSyncGsp = async () => {
    try {
      setSyncingGsp(true);
      setBanner(null);
      const res = await ReportService.syncGstHistoryFromGsp(getPharmacyId(), data?.pharmacy?.gstin || undefined);
      setBanner({
        type: res.configured ? 'success' : 'info',
        text: res.message,
      });
      if (res.configured && res.syncedCount > 0) {
        await loadHistory();
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to sync GST history' });
    } finally {
      setSyncingGsp(false);
    }
  };

  const openEditModal = (m: GstFilingHistoryMonth) => {
    setEditingMonth(m);
    setEditG1Status(m.gstr1Status === 'FILED' ? 'FILED' : 'PENDING');
    setEditG1Date(m.gstr1FiledDate || '');
    setEditG1Arn(m.gstr1Arn || '');
    setEditG3Status(m.gstr3bStatus === 'FILED' ? 'FILED' : 'PENDING');
    setEditG3Date(m.gstr3bFiledDate || '');
    setEditG3Arn(m.gstr3bArn || '');
    setEditTaxPaid(String(m.gstr3bTaxPaid || m.posNetPayable || 0));
    setEditNotes(m.notes || '');
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMonth) return;
    try {
      setSavingRecord(true);
      await ReportService.upsertGstFilingRecord(getPharmacyId(), {
        gstin: data?.pharmacy?.gstin || undefined,
        returnPeriod: editingMonth.returnPeriod,
        gstr1Status: editG1Status,
        gstr1FiledDate: editG1Date || null,
        gstr1Arn: editG1Arn || null,
        gstr3bStatus: editG3Status,
        gstr3bFiledDate: editG3Date || null,
        gstr3bArn: editG3Arn || null,
        gstr3bTaxPaid: Math.max(0, Number(editTaxPaid) || 0),
        notes: editNotes || null,
      });
      setBanner({
        type: 'success',
        text: `Updated verified filing status for ${editingMonth.label}.`,
      });
      setEditingMonth(null);
      await loadHistory();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to update filing status' });
    } finally {
      setSavingRecord(false);
    }
  };

  const renderStatusPill = (status: GstFilingHistoryMonth['gstr1Status']) => {
    if (status === 'FILED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
          <CheckCircle2 className="w-3 h-3" /> Filed
        </span>
      );
    }
    if (status === 'READY') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800 border border-blue-200">
          <Clock className="w-3 h-3" /> Ready (POS)
        </span>
      );
    }
    if (status === 'UPCOMING') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200">
          Upcoming
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
        Pending
      </span>
    );
  };

  if (loading) {
    return (
      <div className="flex flex-col justify-center items-center h-72">
        <Loader2 className="w-9 h-9 text-indigo-500 animate-spin mb-3" />
        <p className="text-sm font-bold text-slate-600">Loading 3-Year Real GST Compliance History...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 bg-red-50 text-red-700 rounded-3xl flex items-center border border-red-200">
        <AlertCircle className="w-6 h-6 mr-3 shrink-0" />
        <div>
          <h4 className="font-bold text-sm">Failed to Load 3-Year GST History</h4>
          <p className="text-xs text-red-600 mt-1">{error || 'Unable to connect to server.'}</p>
        </div>
      </div>
    );
  }

  if (!data.hasGstin) {
    return (
      <div className="bg-gradient-to-br from-indigo-50 via-white to-emerald-50 rounded-3xl p-8 border-2 border-indigo-200 shadow-sm max-w-2xl mx-auto">
        <div className="flex items-start gap-4 mb-6">
          <div className="p-3 bg-indigo-100 text-indigo-600 rounded-2xl shrink-0">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div>
            <h3 className="text-xl font-black text-slate-900">Enter Your Pharmacy GSTIN for 3-Year History</h3>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Save your official 15-character GSTIN once to view real POS tax liability, eligible ITC, imported GST Portal JSON returns, and verified filing dates across the last 3 financial years.
            </p>
          </div>
        </div>

        {banner && (
          <div className={`mb-4 p-3 rounded-xl text-xs font-bold border ${banner.type === 'error' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
            {banner.text}
          </div>
        )}

        <form onSubmit={handleSavePharmacyGstin} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-extrabold text-slate-700 uppercase mb-1">15-Digit GSTIN *</label>
              <input
                type="text"
                maxLength={15}
                value={gstinInput}
                onChange={e => setGstinInput(e.target.value.toUpperCase())}
                placeholder="e.g. 24AAAAA0000A1Z5"
                className="w-full uppercase font-mono font-bold px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-extrabold text-slate-700 uppercase mb-1">State</label>
              <input
                type="text"
                value={stateInput}
                onChange={e => setStateInput(e.target.value)}
                placeholder="Gujarat"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingGstin || !GSTIN_REGEX.test(gstinInput.trim().toUpperCase())}
            className="inline-flex items-center px-6 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-sm transition"
          >
            {savingGstin ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
            Save GSTIN & Load 3-Year History
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top GST Identity & Action Bar */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 shadow-lg border border-slate-800 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/10">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-white/10 rounded-2xl">
              <Building2 className="w-7 h-7 text-emerald-400" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-black tracking-tight">{data.pharmacy.name}</h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  3-Year Real Data Ledger
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 mt-1">
                <span>
                  GSTIN: <strong className="font-mono text-white">{data.pharmacy.gstin}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (data.pharmacy.gstin && navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(data.pharmacy.gstin);
                      setCopiedGstin(true);
                      setTimeout(() => setCopiedGstin(false), 2000);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold"
                >
                  <Copy className="w-3 h-3" /> {copiedGstin ? 'Copied' : 'Copy'}
                </button>
                <span className="text-slate-400">• State: {data.pharmacy.state || 'Gujarat'}</span>
              </div>
            </div>
          </div>

          {/* Zero-Cost Official Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              multiple
              onChange={handleJsonUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingJson}
              onClick={() => jsonInputRef.current?.click()}
              className="inline-flex items-center px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black shadow-sm transition disabled:opacity-50"
              title="Upload official GSTR-1 or GSTR-3B JSON files downloaded from gst.gov.in (Zero Cost)"
            >
              {uploadingJson ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Upload className="w-4 h-4 mr-1.5" />}
              Upload GSTR-1 / 3B JSON (₹0)
            </button>

            <button
              type="button"
              onClick={handleCopyAndOpenPortal}
              className="inline-flex items-center px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black shadow-sm transition"
              title="Copy your GSTIN & open official Government Search Taxpayer portal"
            >
              <ExternalLink className="w-4 h-4 mr-1.5" />
              Check Govt GST Portal
            </button>

            <button
              type="button"
              disabled={syncingGsp}
              onClick={handleSyncGsp}
              className="inline-flex items-center px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold transition disabled:opacity-50"
              title="Sync automatically if paid GSP API credentials are configured on server"
            >
              <RefreshCw className={`w-4 h-4 mr-1.5 ${syncingGsp ? 'animate-spin' : ''}`} />
              {data.liveGspConfigured ? 'Sync Live API' : 'Auto-Sync Status'}
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold transition"
            >
              <Printer className="w-4 h-4 mr-1.5" /> Print
            </button>
          </div>
        </div>

        {/* 4 Summary KPI Cards (100% Real Data) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">3-Year Window</span>
            <p className="text-2xl font-black text-white mt-1">{data.summary.monthsTracked} Months</p>
            <p className="text-[11px] text-slate-400 mt-0.5">{data.summary.monthsWithPosActivity} months with live POS bills</p>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Filed Returns Recorded</span>
            <p className="text-2xl font-black text-emerald-300 mt-1">
              {data.summary.gstr1FiledCount + data.summary.gstr3bFiledCount}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              GSTR-1: {data.summary.gstr1FiledCount} • GSTR-3B: {data.summary.gstr3bFiledCount}
            </p>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">3-Year Outward Tax</span>
            <p className="text-2xl font-black text-white mt-1">₹{data.summary.totalOutwardTax3Y.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Eligible ITC: ₹{data.summary.totalItc3Y.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>

          <div className="bg-indigo-500/15 border border-indigo-400/30 rounded-2xl p-4">
            <span className="text-[11px] font-bold text-indigo-200 uppercase tracking-wider">Net Tax Paid / Payable (3Y)</span>
            <p className="text-2xl font-black text-amber-300 mt-1">₹{data.summary.totalTaxPaid3Y.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            <p className="text-[11px] text-indigo-200 mt-0.5">Live POS + Imported GSTR JSONs</p>
          </div>
        </div>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
            banner.type === 'error'
              ? 'bg-red-50 text-red-700 border-red-200'
              : banner.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
              : 'bg-blue-50 text-blue-800 border-blue-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{banner.text}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} className="p-1 opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Financial Year Selector Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200">
          {data.financialYears.map(fy => (
            <button
              key={fy.label}
              type="button"
              onClick={() => setSelectedFy(fy.label)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-black transition ${
                selectedFy === fy.label
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              {fy.label}
            </button>
          ))}
        </div>

        <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
          <FileJson className="w-3.5 h-3.5 text-emerald-600" />
          Showing real POS bills, purchases &amp; uploaded GST Portal records (Apr – Mar)
        </span>
      </div>

      {/* 12-Month Compliance Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-[11px] font-black text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3.5 text-left">Month &amp; POS Activity</th>
                <th className="px-4 py-3.5 text-left">GSTR-1 Status</th>
                <th className="px-4 py-3.5 text-left">GSTR-3B Status</th>
                <th className="px-4 py-3.5 text-right">Outward Tax (₹)</th>
                <th className="px-4 py-3.5 text-right">Input Credit / ITC (₹)</th>
                <th className="px-4 py-3.5 text-right">Net / Paid (₹)</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {fyMonths.map(m => (
                <tr key={m.returnPeriod} className={m.isFuture ? 'bg-slate-50/40 text-slate-400' : 'hover:bg-slate-50/70'}>
                  <td className="px-4 py-3.5">
                    <div className="font-black text-slate-900">{m.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {m.billsCount > 0 || m.purchasesCount > 0
                        ? `${m.billsCount} Bills • ${m.purchasesCount} Purchases`
                        : m.source === 'GSTR_JSON'
                        ? 'Official GSTR JSON'
                        : m.source === 'PORTAL_MANUAL'
                        ? 'Verified on GST Portal'
                        : 'No POS transactions'}
                    </div>
                  </td>

                  <td className="px-4 py-3.5">
                    <div>{renderStatusPill(m.gstr1Status)}</div>
                    {(m.gstr1FiledDate || m.gstr1Arn) && (
                      <div className="text-[10px] text-slate-500 mt-1 font-mono">
                        {m.gstr1FiledDate || ''} {m.gstr1Arn ? `• ${m.gstr1Arn}` : ''}
                      </div>
                    )}
                  </td>

                  <td className="px-4 py-3.5">
                    <div>{renderStatusPill(m.gstr3bStatus)}</div>
                    {(m.gstr3bFiledDate || m.gstr3bArn) && (
                      <div className="text-[10px] text-slate-500 mt-1 font-mono">
                        {m.gstr3bFiledDate || ''} {m.gstr3bArn ? `• ${m.gstr3bArn}` : ''}
                      </div>
                    )}
                  </td>

                  <td className="px-4 py-3.5 text-right font-bold text-slate-800">
                    ₹{m.displayOutwardTax.toFixed(2)}
                    <div className="text-[10px] text-slate-400 font-normal">
                      on ₹{m.displayOutwardTaxable.toFixed(0)}
                    </div>
                  </td>

                  <td className="px-4 py-3.5 text-right font-bold text-blue-600">
                    ₹{m.displayItc.toFixed(2)}
                  </td>

                  <td className="px-4 py-3.5 text-right font-black text-emerald-700">
                    ₹{m.displayNetOrPaid.toFixed(2)}
                    <div className="text-[10px] text-slate-400 font-semibold">
                      {m.gstr3bTaxPaid > 0 ? 'Paid' : 'Net Payable'}
                    </div>
                  </td>

                  <td className="px-4 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {!m.isFuture && (
                        <button
                          type="button"
                          onClick={() => openEditModal(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] transition"
                          title="Record filing date, ARN & tax paid from GST Portal"
                        >
                          <Edit3 className="w-3 h-3" /> Update Status
                        </button>
                      )}
                      {onOpenMonthReturn && !m.isFuture && (
                        <button
                          type="button"
                          onClick={() => onOpenMonthReturn(m.fromDate, m.toDate)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-[11px] transition"
                        >
                          Export <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Record Verified Portal Filing Status / ARN */}
      {editingMonth && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-black text-base">Update GST Filing Record — {editingMonth.label}</h3>
                <p className="text-[11px] text-slate-300">Record verified ARN &amp; filing date from gst.gov.in</p>
              </div>
              <button type="button" onClick={() => setEditingMonth(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRecord} className="p-6 space-y-4 text-xs">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-800 uppercase">GSTR-1 Return</span>
                  <select
                    value={editG1Status}
                    onChange={e => setEditG1Status(e.target.value as 'FILED' | 'PENDING')}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold"
                  >
                    <option value="FILED">Filed</option>
                    <option value="PENDING">Pending</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Filing Date</label>
                    <CustomDatePicker
                      compact
                      value={editG1Date}
                      onChange={setEditG1Date}
                      placeholder="DD-MM-YYYY"
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">GSTR-1 ARN</label>
                    <input
                      type="text"
                      value={editG1Arn}
                      onChange={e => setEditG1Arn(e.target.value.toUpperCase())}
                      placeholder="e.g. AA241126..."
                      className="w-full font-mono px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-800 uppercase">GSTR-3B Return</span>
                  <select
                    value={editG3Status}
                    onChange={e => setEditG3Status(e.target.value as 'FILED' | 'PENDING')}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold"
                  >
                    <option value="FILED">Filed</option>
                    <option value="PENDING">Pending</option>
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Filing Date</label>
                    <CustomDatePicker
                      compact
                      value={editG3Date}
                      onChange={setEditG3Date}
                      placeholder="DD-MM-YYYY"
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">GSTR-3B ARN</label>
                    <input
                      type="text"
                      value={editG3Arn}
                      onChange={e => setEditG3Arn(e.target.value.toUpperCase())}
                      placeholder="ARN No."
                      className="w-full font-mono px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Tax Paid (₹)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={editTaxPaid}
                      onChange={e => setEditTaxPaid(e.target.value)}
                      className="w-full font-bold px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={e => setEditNotes(e.target.value)}
                  placeholder="Challan / CA remark..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingMonth(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 font-bold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRecord}
                  className="inline-flex items-center px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black shadow-sm disabled:opacity-50"
                >
                  {savingRecord ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-1.5" />}
                  Save Filing Status
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
