import React, { useState, useRef, useMemo, useEffect } from 'react';
import { 
  Upload, 
  Download, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Trash2, 
  Database,
  X,
  MessageSquare,
  Phone,
  HelpCircle,
  Layers,
  ArrowUpRight,
  FolderSync,
  Plus,
  ShieldCheck,
  Building2
} from 'lucide-react';
import { bulkImportMedicines, BulkImportDuplicateMode } from '../../services/medicineService';
import { fetchDistributors, Distributor } from '../../services/distributorService';
import { Medicine } from '../../types/medicine';
import { ALLOWED_GST_RATES, DEFAULT_GST_RATE, normalizeGstRate } from '../../utils/gstUtils';
import {
  ParsedMedicineRow,
  validateParsedRow,
  parseStockImportFile,
  buildSampleWorkbookBlob,
} from '../../utils/stockFileParser';
import CustomDatePicker from '../ui/CustomDatePicker';
import PaginationBar from '../ui/PaginationBar';

export type { ParsedMedicineRow };

const normalizeMedExact = (val: string) =>
  String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');

const normalizeMedCanonical = (val: string) =>
  normalizeMedExact(val)
    .replace(/(\d+)\s*(mg|mcg|gm|g|ml)\b/gi, '$1$2')
    .replace(/\b(tablets?|tabs?|capsules?|caps?)\b/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');

interface Props {
  existingMedicines?: Medicine[];
  onSuccess: () => void;
}

type SoftwareProfile = 'MARG' | 'BUSY' | 'VYAPAR' | 'EXCEL';

export default function DistributorCsvImport({ existingMedicines = [], onSuccess }: Props) {
  const [selectedSoftware, setSelectedSoftware] = useState<SoftwareProfile>('MARG');
  const [showGuide, setShowGuide] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedMedicineRow[]>([]);
  const [duplicateMode, setDuplicateMode] = useState<BulkImportDuplicateMode>('skip');
  const [distributors, setDistributors] = useState<Distributor[]>([]);
  const [selectedDistributorId, setSelectedDistributorId] = useState<number | ''>('');

  useEffect(() => {
    fetchDistributors()
      .then((list) => setDistributors(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);
  const [csvPage, setCsvPage] = useState(1);
  const CSV_PAGE_SIZE = 50;
  const [importing, setImporting] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [importResult, setImportResult] = useState<{ importedCount: number; totalStockAdded: number; skippedCount?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDownloadSample = () => {
    const { blob, filename } = buildSampleWorkbookBlob(selectedSoftware);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const processSelectedFile = async (selectedFile: File) => {
    setFile(selectedFile);
    setError(null);
    setImportResult(null);
    setParsingFile(true);

    try {
      const parsed = await parseStockImportFile(selectedFile);
      setParsedRows(parsed);
      setCsvPage(1);
    } catch (err: any) {
      setError(err?.message || 'Failed to parse uploaded inventory file.');
      setParsedRows([]);
    } finally {
      setParsingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;
    void processSelectedFile(selectedFile);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) {
      void processSelectedFile(dropped);
    }
  };

  const handleRemoveRow = (index: number) => {
    setParsedRows(parsedRows.filter((_, idx) => idx !== index));
  };

  const handleUpdateRow = (index: number, patch: Partial<ParsedMedicineRow>) => {
    setParsedRows(prev =>
      prev.map((row, idx) => (idx === index ? validateParsedRow({ ...row, ...patch }) : row))
    );
  };

  const handleAddRow = () => {
    const newRow = validateParsedRow({
      name: '',
      genericName: '',
      category: 'General Pharma',
      batchNumber: `BAT-${Date.now().toString().slice(-4)}-${parsedRows.length + 1}`,
      expiryDate: '',
      quantity: 1,
      purchasePrice: 0,
      mrp: 0,
      sellingPrice: 0,
      gstRate: DEFAULT_GST_RATE,
      hsnCode: '3004',
    });
    setParsedRows(prev => [...prev, newRow]);
  };

  const existingLookup = useMemo(() => {
    const byExact = new Map<string, Medicine>();
    const byCanon = new Map<string, Medicine>();
    const byBarcode = new Map<string, Medicine>();
    const batchQtyByKey = new Map<string, number>();

    for (const m of existingMedicines) {
      const exact = normalizeMedExact(m.name);
      if (exact) byExact.set(exact, m);
      const canon = normalizeMedCanonical(m.name);
      if (canon && !byCanon.has(canon)) byCanon.set(canon, m);
      if (m.barcode && m.barcode.trim().length >= 6) {
        byBarcode.set(m.barcode.trim(), m);
      }
      for (const b of m.batches || []) {
        const bn = String((b as any).batchNumber || (b as any).batch_number || '').trim().toLowerCase();
        if (bn) {
          batchQtyByKey.set(`${m.id}|${bn}`, Number(b.availableQuantity ?? b.quantity ?? 0));
        }
      }
    }
    return { byExact, byCanon, byBarcode, batchQtyByKey };
  }, [existingMedicines]);

  const rowStatuses = useMemo(() => {
    const seenKeys = new Set<string>();
    return parsedRows.map(row => {
      if (!row.isValid) {
        return { kind: 'INVALID' as const, matchedMed: undefined as Medicine | undefined, existingBatchQty: undefined as number | undefined };
      }
      const exact = normalizeMedExact(row.name);
      const canon = normalizeMedCanonical(row.name) || exact;
      const bc = (row.barcode || '').trim();
      const matchedMed =
        existingLookup.byExact.get(exact) ||
        (bc.length >= 6 ? existingLookup.byBarcode.get(bc) : undefined) ||
        existingLookup.byCanon.get(canon);

      const batchKey = (row.batchNumber || '').trim().toLowerCase();
      const inFileKey = `${matchedMed ? matchedMed.id : canon}|${batchKey}`;
      if (seenKeys.has(inFileKey)) {
        return { kind: 'IN_FILE_DUP' as const, matchedMed, existingBatchQty: undefined as number | undefined };
      }
      seenKeys.add(inFileKey);

      if (matchedMed) {
        if (batchKey && existingLookup.batchQtyByKey.has(`${matchedMed.id}|${batchKey}`)) {
          return {
            kind: 'DUPLICATE_EXISTING' as const,
            matchedMed,
            existingBatchQty: existingLookup.batchQtyByKey.get(`${matchedMed.id}|${batchKey}`),
          };
        }
        if (!batchKey) {
          return {
            kind: 'DUPLICATE_EXISTING' as const,
            matchedMed,
            existingBatchQty: matchedMed.currentStock,
          };
        }
        return { kind: 'NEW_BATCH' as const, matchedMed, existingBatchQty: undefined as number | undefined };
      }

      return { kind: 'NEW' as const, matchedMed: undefined as Medicine | undefined, existingBatchQty: undefined as number | undefined };
    });
  }, [parsedRows, existingLookup]);

  const validRows = parsedRows.filter(r => r.isValid);
  const duplicateRowCount = rowStatuses.filter(s => s.kind === 'DUPLICATE_EXISTING' || s.kind === 'IN_FILE_DUP').length;
  const matchedNewBatchCount = rowStatuses.filter(s => s.kind === 'NEW_BATCH').length;
  const activeCommitRows = useMemo(() => {
    if (duplicateMode === 'add') return validRows;
    return parsedRows.filter((row, idx) => {
      if (!row.isValid) return false;
      const st = rowStatuses[idx];
      if (!st) return true;
      if (st.kind === 'IN_FILE_DUP') return false;
      if (duplicateMode === 'skip' && st.kind === 'DUPLICATE_EXISTING') return false;
      return true;
    });
  }, [parsedRows, rowStatuses, duplicateMode, validRows]);

  const totalUnits = activeCommitRows.reduce((sum, r) => sum + r.quantity, 0);
  const totalPurchaseValue = activeCommitRows.reduce((sum, r) => sum + (r.quantity * (r.purchasePrice || 0)), 0);

  const handleImportSubmit = async () => {
    if (validRows.length === 0) {
      alert('No valid medicine rows found to import.');
      return;
    }
    if (activeCommitRows.length === 0) {
      setError('All rows in this file are already in stock or duplicates. Switch Duplicate Handling to "Add (+)" or "Replace (=)" if you want to update them.');
      return;
    }

    try {
      setImporting(true);
      setError(null);

      const skippedByFilter = Math.max(0, validRows.length - activeCommitRows.length);
      const result = await bulkImportMedicines(activeCommitRows, duplicateMode, selectedDistributorId || null);
      setImportResult({
        importedCount: result.importedCount,
        totalStockAdded: result.totalStockAdded,
        skippedCount: skippedByFilter + (result.skippedCount || 0),
      });

      setParsedRows([]);
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';

      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to complete migration into database');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      
      {/* 1. MIGRATION WIZARD HEADER BANNER */}
      <div className="bg-gradient-to-r from-emerald-900 via-slate-900 to-teal-950 text-white p-6 sm:p-7 rounded-3xl border border-emerald-500/20 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-black uppercase tracking-wider mb-3">
              <FolderSync className="w-3.5 h-3.5" />
              <span>Smart Migration Wizard & Instant Stock Importer</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Switch from Marg ERP, Busy or Excel in Under 2 Minutes
            </h2>
            <p className="mt-2 text-slate-300 text-sm leading-relaxed font-medium">
              Import all your existing medicine stock, batch numbers, expiry dates, purchase rates, and MRPs directly into DavaSetu. Zero downtime — your counter sales never stop.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={handleDownloadSample}
              className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white font-bold text-xs rounded-xl border border-white/20 transition flex items-center justify-center gap-2 whitespace-nowrap shadow-sm"
            >
              <Download className="w-4 h-4 text-emerald-400" />
              <span>Download {selectedSoftware === 'MARG' ? 'Marg Format' : 'Universal'} Sample</span>
            </button>
            <button
              type="button"
              onClick={() => setShowGuide(!showGuide)}
              className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl transition flex items-center justify-center gap-1.5 whitespace-nowrap shadow-md shadow-emerald-500/20"
            >
              <HelpCircle className="w-4 h-4" />
              <span>{showGuide ? 'Hide Instructions' : 'How to Export from Marg / Busy'}</span>
            </button>
          </div>
        </div>

        {/* Expandable Step-by-Step Export Guide */}
        {showGuide && (
          <div className="mt-6 pt-6 border-t border-white/10 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
              <span className="font-black text-emerald-400 block mb-1">🏢 From Marg ERP 9+:</span>
              <p className="text-slate-300 leading-relaxed font-medium">
                1. Go to <strong>Reports</strong> ➜ <strong>Inventory Reports</strong><br />
                2. Click <strong>Stock Status</strong> ➜ Select All Items<br />
                3. Press <strong>Alt + P</strong> (or click Excel Icon)<br />
                4. Save file as <strong>Excel/CSV</strong> and upload here!
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
              <span className="font-black text-teal-400 block mb-1">💼 From Busy Accounting:</span>
              <p className="text-slate-300 leading-relaxed font-medium">
                1. Go to <strong>Administration</strong> ➜ <strong>Data Export</strong><br />
                2. Select <strong>Item Masters with Current Stock</strong><br />
                3. Choose format as <strong>Excel / CSV</strong><br />
                4. Save and upload the exported file here!
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
              <span className="font-black text-cyan-400 block mb-1">📱 From Vyapar / Custom Excel:</span>
              <p className="text-slate-300 leading-relaxed font-medium">
                1. In Vyapar, go to <strong>Items</strong> menu<br />
                2. Click <strong>Export Items to Excel</strong><br />
                3. Or prepare any standard spreadsheet with Item Name, Batch, Expiry, MRP, Qty<br />
                4. Upload file directly below!
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 2. SOFTWARE PROFILE SELECTOR */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-slate-400" />
          <span className="text-xs font-bold text-slate-700">Select Source Software Profile:</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['MARG', 'BUSY', 'VYAPAR', 'EXCEL'] as const).map(soft => (
            <button
              key={soft}
              type="button"
              onClick={() => setSelectedSoftware(soft)}
              className={`px-4 py-2 rounded-xl text-xs font-black transition ${
                selectedSoftware === soft
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {soft === 'MARG' && '🏢 Marg ERP 9+'}
              {soft === 'BUSY' && '💼 Busy Accounting'}
              {soft === 'VYAPAR' && '📱 Vyapar / Tally'}
              {soft === 'EXCEL' && '📊 Universal Excel / CSV'}
            </button>
          ))}
        </div>
      </div>

      {/* 3. VIP WHATSAPP FREE ASSISTED MIGRATION CARD (USER'S EXPLICIT REQUEST) */}
      <div className="p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border-2 border-emerald-300 shadow-sm flex flex-col md:flex-row items-center justify-between gap-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-600/25">
            <MessageSquare className="w-6 h-6 text-emerald-100" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-base font-black text-emerald-950">
                Prefer Free Assisted Migration? Send Old Software Backup on WhatsApp!
              </h4>
              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-900 border border-emerald-300">
                ⚡ 100% Free VIP Onboarding
              </span>
            </div>
            <p className="text-xs text-emerald-800 font-medium mt-1 leading-relaxed max-w-2xl">
              Don't want to export or map Excel files yourself? Simply send your Marg ERP or Busy backup file to our dedicated migration team. We will clean, verify and upload your entire stock into your DavaSetu account in under 15 minutes — completely free!
            </p>
          </div>
        </div>

        <a
          href="https://wa.me/919664781007?text=Hello%20DavaSetu%20Team%2C%20I%20want%20to%20migrate%20my%20pharmacy%20stock%20from%20Marg%20ERP%20to%20DavaSetu.%20Here%20is%20my%20backup%20file."
          target="_blank"
          rel="noreferrer"
          className="w-full md:w-auto px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm whitespace-nowrap shadow-md shadow-emerald-600/25 hover:scale-[1.02] active:scale-[0.98] transition flex items-center justify-center gap-2 shrink-0"
        >
          <Phone className="w-4 h-4" />
          <span>Send Backup on WhatsApp (+91 96647 81007)</span>
          <ArrowUpRight className="w-4 h-4" />
        </a>
      </div>

      {/* 4. SUCCESS / ERROR ALERTS */}
      {importResult && (
        <div className="p-5 bg-emerald-50 border-2 border-emerald-400 rounded-2xl flex items-center justify-between shadow-sm animate-in fade-in duration-200">
          <div className="flex items-center">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center mr-3 shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h4 className="font-black text-emerald-900 text-base">Migration Successfully Completed!</h4>
              <p className="text-xs text-emerald-800 font-medium mt-0.5">
                Successfully processed <strong>{importResult.importedCount} medicines</strong> ({importResult.totalStockAdded} total stock units)
                {importResult.skippedCount && importResult.skippedCount > 0 ? ` and skipped ${importResult.skippedCount} duplicate rows` : ''}. You can start billing immediately!
              </p>
            </div>
          </div>
          <button
            onClick={() => setImportResult(null)}
            className="p-1.5 text-emerald-700 hover:text-emerald-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 text-red-700 border border-red-200 rounded-xl text-sm font-semibold flex items-center">
          <AlertCircle className="w-5 h-5 mr-2 shrink-0 text-red-500" />
          {error}
        </div>
      )}

      {/* 5. UPLOAD ZONE OR PREVIEW TABLE */}
      {parsedRows.length === 0 ? (
        <div
          onClick={() => !parsingFile && fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!isDragging) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-3xl p-12 flex flex-col items-center justify-center cursor-pointer transition-all group shadow-xs ${
            isDragging
              ? 'border-emerald-600 bg-emerald-50/60 scale-[1.01]'
              : 'border-slate-300 hover:border-emerald-500 bg-white hover:bg-emerald-50/20'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,.xlsm,.xlsb,.ods,.tsv,.txt,.json,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/json"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="w-16 h-16 rounded-3xl bg-emerald-100 text-emerald-700 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform shadow-inner">
            {parsingFile ? <Loader2 className="w-8 h-8 animate-spin" /> : <Upload className="w-8 h-8" />}
          </div>

          <h4 className="text-lg font-black text-slate-800 mb-1">
            {parsingFile
              ? 'Reading Spreadsheet...'
              : `Click or Drag to Upload ${selectedSoftware === 'MARG' ? 'Marg ERP Export' : selectedSoftware === 'BUSY' ? 'Busy Stock Export' : 'Excel / CSV Stock File'}`}
          </h4>
          <p className="text-xs text-slate-500 max-w-md text-center leading-relaxed">
            Directly upload <strong>.xlsx, .xls, .ods</strong> Excel workbooks or <strong>.csv, .tsv, .txt, .json</strong> files containing medicines, batches, expiry dates, and stock.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold text-slate-600">
            <span className="px-3 py-1 rounded-full bg-slate-100 border border-slate-200">
              ✓ Excel (.xlsx / .xls / .ods)
            </span>
            <span className="px-3 py-1 rounded-full bg-slate-100 border border-slate-200">
              ✓ CSV / TSV / TXT / JSON
            </span>
            <span className="px-3 py-1 rounded-full bg-slate-100 border border-slate-200">
              ✓ Auto Title-Row &amp; Expiry Detect
            </span>
          </div>
        </div>
      ) : (
        /* PREVIEW AND COMMIT TABLE */
        <div className="bg-white rounded-3xl border border-slate-200 shadow-md overflow-hidden space-y-4">
          <div className="p-5 border-b border-slate-100 bg-slate-50/80 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-slate-900 text-base">{file?.name}</span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                  {validRows.length} Valid Medicines
                </span>
                {parsedRows.length - validRows.length > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-800 border border-red-200">
                    {parsedRows.length - validRows.length} Errors
                  </span>
                )}
                {duplicateRowCount > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                    {duplicateRowCount} Already in Stock
                  </span>
                )}
                {matchedNewBatchCount > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-200">
                    {matchedNewBatchCount} Linked (New Batch)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1 font-medium">
                Review verified medicine inventory details below before committing to your counter stock.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center bg-slate-100 border border-slate-200 rounded-xl p-1 text-[11px] font-bold">
                <span className="px-2 text-slate-500 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Repeats:
                </span>
                {([
                  { id: 'skip', label: 'Skip Existing' },
                  { id: 'add', label: 'Add (+ Qty)' },
                  { id: 'replace', label: 'Replace (= Qty)' },
                ] as const).map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDuplicateMode(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg transition ${
                      duplicateMode === opt.id
                        ? 'bg-white text-emerald-700 shadow-sm border border-emerald-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-700">
                <Building2 className="w-3.5 h-3.5 text-emerald-600 mr-1.5 shrink-0" />
                <select
                  aria-label="Import Agency (Optional)"
                  value={selectedDistributorId}
                  onChange={(e) => setSelectedDistributorId(e.target.value ? Number(e.target.value) : '')}
                  className="bg-transparent border-0 focus:outline-none text-xs font-bold text-slate-700 pr-2 max-w-[190px]"
                >
                  <option value="">Agency: Optional / None</option>
                  {distributors.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleAddRow}
                className="flex items-center px-3.5 py-2.5 text-xs font-bold text-emerald-700 hover:text-emerald-900 border border-emerald-200 rounded-xl bg-emerald-50 hover:bg-emerald-100 transition"
              >
                <Plus className="w-3.5 h-3.5 mr-1.5" />
                Add Row
              </button>

              <button
                type="button"
                onClick={() => {
                  setParsedRows([]);
                  setFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="px-4 py-2.5 text-xs font-bold text-slate-700 hover:text-slate-900 border border-slate-300 rounded-xl bg-white hover:bg-slate-50 transition"
              >
                Cancel & Upload Another
              </button>

              <button
                type="button"
                onClick={handleImportSubmit}
                disabled={importing || validRows.length === 0 || activeCommitRows.length === 0}
                className="flex items-center px-6 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-black text-xs sm:text-sm rounded-xl shadow-md shadow-emerald-600/25 transition disabled:opacity-50"
              >
                {importing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    Migrating {activeCommitRows.length} Medicines...
                  </>
                ) : activeCommitRows.length === 0 && validRows.length > 0 ? (
                  <>
                    <ShieldCheck className="w-4 h-4 mr-2" />
                    All {validRows.length} Already in Stock
                  </>
                ) : (
                  <>
                    <Database className="w-4 h-4 mr-2" />
                    Commit {activeCommitRows.length} Medicines to Live POS
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Quick Stats Pill Bar */}
          <div className="px-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Total Catalog Items</span>
              <p className="text-xl font-black text-slate-900 mt-0.5">{activeCommitRows.length} Medicines</p>
            </div>
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Total Quantity Units</span>
              <p className="text-xl font-black text-teal-700 mt-0.5">{totalUnits} Units</p>
            </div>
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Total Stock Capital</span>
              <p className="text-xl font-black text-emerald-700 mt-0.5">₹{totalPurchaseValue.toFixed(2)}</p>
            </div>
          </div>

          {/* Preview Table (Inline Editable) */}
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto custom-scrollbar border-t border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                <tr className="font-bold text-slate-600 uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-3">#</th>
                  <th className="py-3 px-3">Medicine Name</th>
                  <th className="py-3 px-3">Company / Category</th>
                  <th className="py-3 px-3">Batch No</th>
                  <th className="py-3 px-3">Expiry Date</th>
                  <th className="py-3 px-3 text-right">Qty</th>
                  <th className="py-3 px-3 text-right">Purchase (₹)</th>
                  <th className="py-3 px-3 text-right">MRP (₹)</th>
                  <th className="py-3 px-3 text-right">Selling (₹)</th>
                  <th className="py-3 px-3 text-center">GST %</th>
                  <th className="py-3 px-3 text-center">Status</th>
                  <th className="py-3 px-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedRows
                  .slice((csvPage - 1) * CSV_PAGE_SIZE, csvPage * CSV_PAGE_SIZE)
                  .map((row, localIdx) => {
                    const idx = (csvPage - 1) * CSV_PAGE_SIZE + localIdx;
                    const st = rowStatuses[idx];
                    const isSkippedRow =
                      (st?.kind === 'IN_FILE_DUP' && duplicateMode !== 'add') ||
                      (st?.kind === 'DUPLICATE_EXISTING' && duplicateMode === 'skip');
                    return (
                  <tr key={idx} className={!row.isValid ? 'bg-red-50/40' : isSkippedRow ? 'bg-amber-50/40 opacity-75' : 'hover:bg-slate-50/80'}>
                    <td className="py-2.5 px-3 text-slate-400 font-mono">{idx + 1}</td>
                    <td className="py-2.5 px-3 min-w-[175px]">
                      <input
                        type="text"
                        value={row.name}
                        placeholder="Medicine Name..."
                        onChange={e => handleUpdateRow(idx, { name: e.target.value })}
                        className={`w-full px-2 py-1 rounded-lg border font-bold text-xs outline-none ${
                          row.name.trim().length >= 2
                            ? 'border-slate-200 bg-white text-slate-900 focus:border-emerald-500'
                            : 'border-red-400 bg-red-50 text-red-900 placeholder:text-red-500'
                        }`}
                      />
                      {row.genericName && (
                        <span className="block text-[10px] text-emerald-700 font-semibold mt-0.5 truncate">{row.genericName}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 min-w-[130px]">
                      <input
                        type="text"
                        value={row.category || ''}
                        placeholder="Category"
                        onChange={e => handleUpdateRow(idx, { category: e.target.value })}
                        className="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium text-xs outline-none focus:border-emerald-500"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        value={row.batchNumber || ''}
                        placeholder="Batch"
                        onChange={e => handleUpdateRow(idx, { batchNumber: e.target.value.toUpperCase() })}
                        className="w-24 px-2 py-1 rounded-lg border border-slate-200 bg-white font-mono font-semibold text-slate-800 text-xs uppercase outline-none focus:border-emerald-500"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <CustomDatePicker
                        mode="date"
                        compact
                        value={row.expiryDate || ''}
                        onChange={val => handleUpdateRow(idx, { expiryDate: val || undefined })}
                        placeholder="DD-MM-YYYY"
                        className="w-32"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min={0}
                        value={row.quantity}
                        onChange={e => handleUpdateRow(idx, { quantity: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                        className="w-16 text-right px-2 py-1 rounded-lg border border-slate-200 bg-white font-black text-slate-900 text-xs outline-none focus:border-emerald-500"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.purchasePrice ?? 0}
                        onChange={e => handleUpdateRow(idx, { purchasePrice: Math.max(0, parseFloat(e.target.value) || 0) })}
                        className="w-20 text-right px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold text-xs outline-none focus:border-emerald-500"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.mrp ?? 0}
                        onChange={e => handleUpdateRow(idx, { mrp: Math.max(0, parseFloat(e.target.value) || 0) })}
                        className="w-20 text-right px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold text-xs outline-none focus:border-emerald-500"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.sellingPrice ?? 0}
                        onChange={e => handleUpdateRow(idx, { sellingPrice: Math.max(0, parseFloat(e.target.value) || 0) })}
                        className="w-20 text-right px-2 py-1 rounded-lg border border-slate-200 bg-white font-black text-emerald-700 text-xs outline-none focus:border-emerald-500"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <select
                        value={normalizeGstRate(row.gstRate)}
                        onChange={e => handleUpdateRow(idx, { gstRate: normalizeGstRate(e.target.value) })}
                        className="px-1.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold text-xs outline-none cursor-pointer focus:border-emerald-500"
                      >
                        {ALLOWED_GST_RATES.map(r => (
                          <option key={r} value={r}>{r}%</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      {!row.isValid ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-red-100 text-red-800 border border-red-200" title={row.validationError}>
                          Error
                        </span>
                      ) : st?.kind === 'IN_FILE_DUP' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300 whitespace-nowrap" title="Same medicine & batch appears twice in this CSV">
                          {duplicateMode === 'add' ? 'Repeat (+)' : 'Repeat (Skipped)'}
                        </span>
                      ) : st?.kind === 'DUPLICATE_EXISTING' ? (
                        <span
                          className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300 whitespace-nowrap"
                          title={`Already in stock (${st.matchedMed?.name}: ${st.existingBatchQty ?? 0} units)`}
                        >
                          {duplicateMode === 'skip'
                            ? 'Exists (Skip)'
                            : duplicateMode === 'replace'
                            ? `Exists (Set =${row.quantity})`
                            : `Exists (+${row.quantity})`}
                        </span>
                      ) : st?.kind === 'NEW_BATCH' ? (
                        <span
                          className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800 border border-blue-200 whitespace-nowrap"
                          title={`Will link new batch under existing "${st.matchedMed?.name}"`}
                        >
                          Link New Batch
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                          Verified
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(idx)}
                        className="text-slate-400 hover:text-red-600 p-1 transition-colors"
                        title="Remove row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            totalItems={parsedRows.length}
            currentPage={csvPage}
            pageSize={CSV_PAGE_SIZE}
            onPageChange={setCsvPage}
            itemLabel="rows"
          />
        </div>
      )}
    </div>
  );
}
