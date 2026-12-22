import React, { useState, useEffect } from 'react';
import { 
  AlertTriangle, 
  Calendar, 
  Clock, 
  CheckSquare, 
  Square, 
  Printer, 
  FileText, 
  Search, 
  RotateCcw, 
  Loader2, 
  CheckCircle2, 
  X,
  Building2,
  MessageCircle
} from 'lucide-react';
import { 
  fetchExpiringMedicines, 
  fetchDistributors, 
  createDistributorReturn, 
  fetchDistributorReturns,
  updateDistributorReturnStatus,
  ExpiringMedicineItem, 
  Distributor, 
  DistributorReturn,
  ReturnChallanStatus
} from '../../services/distributorService';
import { printReturnChallan } from '../../utils/printUtils';
import { sendDistributorReturnWhatsApp } from '../../utils/whatsappUtils';
import { assignMedicineDistributor } from '../../services/medicineService';
import { Medicine } from '../../types/medicine';

interface ExpiryReturnModuleProps {
  fallbackMedicines?: Medicine[];
  onStockUpdated?: () => void;
}

export default function ExpiryReturnModule({ fallbackMedicines = [], onStockUpdated }: ExpiryReturnModuleProps) {
  const [activeSubTab, setActiveSubTab] = useState<'EXPIRING_LIST' | 'RETURN_HISTORY'>('EXPIRING_LIST');
  const [filterDays, setFilterDays] = useState<number>(90);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'EXPIRED' | 'CRITICAL_30' | 'WARNING_60'>('ALL');
  const [agencyFilter, setAgencyFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  
  const [expiringList, setExpiringList] = useState<ExpiringMedicineItem[]>([]);
  const [distributors, setDistributors] = useState<Distributor[]>([]);
  const [returnHistory, setReturnHistory] = useState<DistributorReturn[]>([]);
  
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  // Selected items & 1-click inline return state (zero modal / zero window.confirm)
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [rowDistributorOverrides, setRowDistributorOverrides] = useState<Record<string, number>>({});
  const [selectedDistributorId, setSelectedDistributorId] = useState<number | ''>('');
  const [returnReason, setReturnReason] = useState('EXPIRED_AND_NEAR_EXPIRY');
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [returningKey, setReturningKey] = useState<string | null>(null);
  const [lastCreatedChallan, setLastCreatedChallan] = useState<DistributorReturn | null>(null);
  const [updatingReturnId, setUpdatingReturnId] = useState<number | null>(null);
  const [cnDrafts, setCnDrafts] = useState<Record<number, string>>({});

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      const [apiExpData, distData, histData] = await Promise.all([
        fetchExpiringMedicines(filterDays).catch(() => [] as ExpiringMedicineItem[]),
        fetchDistributors().catch(() => [] as Distributor[]),
        fetchDistributorReturns().catch(() => [] as DistributorReturn[])
      ]);

      let finalExpList = apiExpData;

      // Resilient fallback from already loaded medicines if API returned empty
      if ((!finalExpList || finalExpList.length === 0) && fallbackMedicines.length > 0) {
        const now = Date.now();
        const extracted: ExpiringMedicineItem[] = [];

        for (const m of fallbackMedicines) {
          if (m.batches && m.batches.length > 0) {
            for (const b of m.batches) {
              const expDateStr = b.expiryDate || m.expiryDate;
              if (expDateStr && ((b.availableQuantity ?? b.quantity) > 0 || m.currentStock > 0)) {
                const expMs = new Date(expDateStr).getTime();
                const diffDays = Math.ceil((expMs - now) / (1000 * 60 * 60 * 24));
                if (diffDays <= filterDays) {
                  extracted.push({
                    medicineId: Number(m.id),
                    medicineName: m.name,
                    genericName: m.genericName,
                    category: m.category,
                    manufacturer: m.manufacturer,
                    currentStock: m.currentStock,
                    batchId: b.id,
                    batchNumber: b.batchNumber || 'BATCH-DEF',
                    expiryDate: expDateStr,
                    quantity: b.availableQuantity ?? b.quantity ?? m.currentStock,
                    purchasePrice: b.purchasePrice || (m.sellingPrice * 0.7),
                    mrp: b.mrp || m.sellingPrice,
                    sellingPrice: b.sellingPrice || m.sellingPrice,
                    daysRemaining: diffDays,
                    expiryStatus: diffDays <= 0 ? 'EXPIRED' : diffDays <= 30 ? 'CRITICAL_30' : diffDays <= 60 ? 'WARNING_60' : 'UPCOMING_90'
                  });
                }
              }
            }
          } else if (m.expiryDate && m.currentStock > 0) {
            const expMs = new Date(m.expiryDate).getTime();
            const diffDays = Math.ceil((expMs - now) / (1000 * 60 * 60 * 24));
            if (diffDays <= filterDays) {
              extracted.push({
                medicineId: Number(m.id),
                medicineName: m.name,
                genericName: m.genericName,
                category: m.category,
                manufacturer: m.manufacturer,
                currentStock: m.currentStock,
                batchId: 0,
                batchNumber: 'DEFAULT',
                expiryDate: m.expiryDate,
                quantity: m.currentStock,
                purchasePrice: m.sellingPrice * 0.7,
                mrp: m.sellingPrice,
                sellingPrice: m.sellingPrice,
                daysRemaining: diffDays,
                expiryStatus: diffDays <= 0 ? 'EXPIRED' : diffDays <= 30 ? 'CRITICAL_30' : diffDays <= 60 ? 'WARNING_60' : 'UPCOMING_90'
              });
            }
          }
        }
        finalExpList = extracted.sort((a, b) => a.daysRemaining - b.daysRemaining);
      }

      setExpiringList(finalExpList);
      setDistributors(distData);
      setReturnHistory(histData);
    } catch (err: any) {
      setError(err.message || 'Failed to load expiry data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [filterDays, fallbackMedicines.length]);

  const getItemKey = (item: ExpiringMedicineItem) => `${item.medicineId}-${item.batchNumber}`;

  const resolveItemDistributor = (item: ExpiringMedicineItem): Distributor | undefined => {
    const overrideId = rowDistributorOverrides[getItemKey(item)];
    if (overrideId) {
      return distributors.find((d) => d.id === overrideId);
    }
    if (item.distributorId) {
      const byId = distributors.find((d) => d.id === item.distributorId);
      if (byId) return byId;
    }
    if (item.distributorName) {
      return distributors.find(
        (d) => d.name.trim().toLowerCase() === item.distributorName!.trim().toLowerCase()
      );
    }
    return undefined;
  };

  const syncSelectedDistributorFromItems = (items: ExpiringMedicineItem[]) => {
    for (const it of items) {
      const resolved = resolveItemDistributor(it);
      if (resolved) {
        setSelectedDistributorId(resolved.id);
        return;
      }
    }
  };

  const toggleSelect = (item: ExpiringMedicineItem) => {
    const key = getItemKey(item);
    const updated = new Set(selectedKeys);
    if (updated.has(key)) {
      updated.delete(key);
    } else {
      updated.add(key);
    }
    setSelectedKeys(updated);
    const nextList = expiringList.filter((it) => updated.has(getItemKey(it)));
    if (!selectedDistributorId && nextList.length > 0) {
      syncSelectedDistributorFromItems(nextList);
    }
  };

  const toggleSelectAll = (filteredItems: ExpiringMedicineItem[]) => {
    if (selectedKeys.size === filteredItems.length && filteredItems.length > 0) {
      setSelectedKeys(new Set());
    } else {
      const allKeys = new Set(filteredItems.map(getItemKey));
      setSelectedKeys(allKeys);
      if (!selectedDistributorId && filteredItems.length > 0) {
        syncSelectedDistributorFromItems(filteredItems);
      }
    }
  };

  const agenciesInList = Array.from(
    new Set(expiringList.map((it) => it.distributorName).filter((v): v is string => Boolean(v && v.trim())))
  ).sort();

  const filteredItems = expiringList.filter(item => {
    const matchesSearch = item.medicineName.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          item.batchNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (item.distributorName && item.distributorName.toLowerCase().includes(searchTerm.toLowerCase())) ||
                          (item.genericName && item.genericName.toLowerCase().includes(searchTerm.toLowerCase()));
    if (!matchesSearch) return false;

    if (agencyFilter !== 'ALL') {
      if (agencyFilter === 'UNLINKED' && item.distributorName) return false;
      if (agencyFilter !== 'UNLINKED' && item.distributorName !== agencyFilter) return false;
    }

    if (statusFilter === 'EXPIRED') {
      return item.daysRemaining <= 0;
    } else if (statusFilter === 'CRITICAL_30') {
      return item.daysRemaining > 0 && item.daysRemaining <= 30;
    } else if (statusFilter === 'WARNING_60') {
      return item.daysRemaining > 30 && item.daysRemaining <= 60;
    }
    return true;
  });

  const selectedItemsList = expiringList.filter(it => selectedKeys.has(getItemKey(it)));
  const totalSelectedQty = selectedItemsList.reduce((sum, it) => sum + (it.quantity || 0), 0);
  const totalSelectedValue = selectedItemsList.reduce((sum, it) => sum + ((it.quantity || 0) * (it.purchasePrice || 0)), 0);

  const pendingReturnsTotal = returnHistory
    .filter((c) => (c.status || 'PENDING') === 'PENDING' || c.status === 'PICKED_UP')
    .reduce((sum, c) => sum + (Number(c.totalAmount) || 0), 0);
  const settledReturnsTotal = returnHistory
    .filter((c) => c.status === 'SETTLED' || c.status === 'CREDITED')
    .reduce((sum, c) => sum + (Number(c.totalAmount) || 0), 0);

  const handleUpdateChallanStatus = async (
    challan: DistributorReturn,
    nextStatus: ReturnChallanStatus,
    creditNoteOverride?: string
  ) => {
    try {
      setError(null);
      setUpdatingReturnId(challan.id);
      const cnToSend = creditNoteOverride !== undefined ? creditNoteOverride : cnDrafts[challan.id];
      const updated = await updateDistributorReturnStatus(challan.id, {
        status: nextStatus,
        ...(cnToSend !== undefined ? { creditNoteNumber: cnToSend } : {}),
      });
      setReturnHistory((prev) =>
        prev.map((row) =>
          row.id === challan.id
            ? {
                ...row,
                status: updated.status || nextStatus,
                creditNoteNumber: updated.creditNoteNumber ?? (cnToSend !== undefined ? cnToSend : row.creditNoteNumber),
              }
            : row
        )
      );
    } catch (err: any) {
      setError(err.message || 'Failed to update return challan status');
    } finally {
      setUpdatingReturnId(null);
    }
  };

  const getChallanStatusBadgeClass = (status?: string) => {
    const s = (status || 'PENDING').toUpperCase();
    if (s === 'SETTLED' || s === 'CREDITED') return 'bg-emerald-100 text-emerald-800 border border-emerald-200';
    if (s === 'PICKED_UP') return 'bg-blue-100 text-blue-800 border border-blue-200';
    return 'bg-amber-100 text-amber-800 border border-amber-200';
  };
  const expiredCount = expiringList.filter(m => m.daysRemaining <= 0).length;
  const expiredValue = expiringList.filter(m => m.daysRemaining <= 0).reduce((s, m) => s + (m.quantity * m.purchasePrice), 0);
  const critical30Count = expiringList.filter(m => m.daysRemaining > 0 && m.daysRemaining <= 30).length;
  const critical30Value = expiringList.filter(m => m.daysRemaining > 0 && m.daysRemaining <= 30).reduce((s, m) => s + (m.quantity * m.purchasePrice), 0);
  const totalUpcomingValue = expiringList.reduce((s, m) => s + (m.quantity * m.purchasePrice), 0);

  const submitReturnForItems = async (
    itemsToReturn: ExpiringMedicineItem[],
    explicitDistId?: number | '',
    rowKey?: string
  ) => {
    if (itemsToReturn.length === 0) return;
    setError(null);

    const firstDist = explicitDistId
      ? distributors.find((d) => d.id === Number(explicitDistId))
      : itemsToReturn.map(resolveItemDistributor).find(Boolean);
    const fallbackLinked = itemsToReturn.find((it) => it.supplierId || it.distributorName);

    if (!firstDist && !fallbackLinked?.supplierId) {
      setError('Please pick a Distributor / Agency for the medicine before creating a return.');
      return;
    }

    try {
      setSubmittingReturn(true);
      if (rowKey) setReturningKey(rowKey);

      const payloadItems = itemsToReturn.map(it => ({
        medicineId: it.medicineId,
        batchId: it.batchId,
        medicineName: it.medicineName,
        batchNumber: it.batchNumber,
        expiryDate: it.expiryDate,
        quantity: it.quantity,
        purchasePrice: it.purchasePrice,
        reason: it.daysRemaining <= 0 ? 'EXPIRED' : 'NEAR_EXPIRY'
      }));

      const challanNumber = `RET-${Date.now().toString().slice(-6)}`;
      const result = await createDistributorReturn({
        distributorId: firstDist ? firstDist.id : undefined,
        supplierId: !firstDist && fallbackLinked?.supplierId ? fallbackLinked.supplierId : undefined,
        challanNumber,
        returnDate: new Date().toISOString().split('T')[0],
        reason: returnReason,
        items: payloadItems
      });

      const createdRecord: DistributorReturn = {
        ...result,
        distributorName: firstDist?.name || fallbackLinked?.distributorName || 'Distributor Agency',
        distributorPhone: firstDist?.whatsappNumber || fallbackLinked?.distributorPhone || null,
        items: result.items?.length ? result.items : payloadItems,
      };

      setLastCreatedChallan(createdRecord);
      setSelectedKeys(new Set());
      await loadData();
      onStockUpdated?.();
    } catch (err: any) {
      setError(err.message || 'Failed to generate return challan');
    } finally {
      setSubmittingReturn(false);
      setReturningKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Tab Controls */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <h3 className="text-xl font-bold text-slate-900 flex items-center">
            <AlertTriangle className="w-6 h-6 mr-2.5 text-amber-500" />
            Expiry Alert & Return to Distributor
          </h3>
          <p className="text-sm text-slate-500 mt-1">
            Track expired medicines and generate official Return Challans (Debit Notes) to reclaim payments from distributors.
          </p>
        </div>

        <div className="flex bg-slate-100 p-1.5 rounded-xl self-stretch sm:self-auto">
          <button
            onClick={() => setActiveSubTab('EXPIRING_LIST')}
            className={`px-4 py-2 text-xs font-bold rounded-lg transition-all ${
              activeSubTab === 'EXPIRING_LIST'
                ? 'bg-white text-indigo-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ⚠️ Expiring Medicines ({expiringList.length})
          </button>
          <button
            onClick={() => setActiveSubTab('RETURN_HISTORY')}
            className={`px-4 py-2 text-xs font-bold rounded-lg transition-all ${
              activeSubTab === 'RETURN_HISTORY'
                ? 'bg-white text-indigo-600 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            📋 Return Challans History ({returnHistory.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 text-red-800 border border-red-200 rounded-xl flex items-center shadow-sm">
          <AlertTriangle className="w-5 h-5 mr-2 text-red-600 shrink-0" />
          <span className="font-bold text-sm">{error}</span>
        </div>
      )}

      {lastCreatedChallan && (
        <div className="p-4 bg-emerald-50 text-emerald-900 border border-emerald-200 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span className="font-bold text-sm">
              Return Challan <strong>#{lastCreatedChallan.challanNumber}</strong> saved &amp; stock updated ({lastCreatedChallan.distributorName})!
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => printReturnChallan(lastCreatedChallan)}
              className="px-3.5 py-1.5 bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-800 rounded-xl text-xs font-bold flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Slip
            </button>
            <button
              type="button"
              onClick={() => sendDistributorReturnWhatsApp({
                distributorName: lastCreatedChallan.distributorName,
                distributorPhone: lastCreatedChallan.distributorPhone,
                challanNumber: lastCreatedChallan.challanNumber,
                reasonLabel: lastCreatedChallan.reason,
                items: (lastCreatedChallan.items || []).map((it) => ({
                  medicineName: it.medicineName,
                  batchNumber: it.batchNumber,
                  expiryDate: it.expiryDate,
                  quantity: it.quantity,
                  purchasePrice: it.purchasePrice,
                })),
              })}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Send WhatsApp
            </button>
            <button
              type="button"
              onClick={() => setLastCreatedChallan(null)}
              className="p-1 text-emerald-600 hover:text-emerald-900"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* KPI Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-red-50/60 p-5 rounded-2xl border border-red-200 shadow-xs">
          <div className="flex justify-between items-center text-red-700 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Already Expired</span>
            <AlertTriangle className="w-5 h-5 text-red-500" />
          </div>
          <div className="text-2xl font-black text-red-900">{expiredCount} Batches</div>
          <p className="text-xs text-red-600 mt-1 font-semibold">Total Loss: ₹{expiredValue.toFixed(2)}</p>
        </div>

        <div className="bg-amber-50/60 p-5 rounded-2xl border border-amber-200 shadow-xs">
          <div className="flex justify-between items-center text-amber-700 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Critical (≤ 30 Days)</span>
            <Clock className="w-5 h-5 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-amber-900">{critical30Count} Batches</div>
          <p className="text-xs text-amber-600 mt-1 font-semibold">Risk Value: ₹{critical30Value.toFixed(2)}</p>
        </div>

        <div className="bg-indigo-50/60 p-5 rounded-2xl border border-indigo-200 shadow-xs">
          <div className="flex justify-between items-center text-indigo-700 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Total At-Risk Stock</span>
            <Calendar className="w-5 h-5 text-indigo-500" />
          </div>
          <div className="text-2xl font-black text-indigo-900">₹{totalUpcomingValue.toFixed(2)}</div>
          <p className="text-xs text-indigo-600 mt-1 font-semibold">Across {expiringList.length} items</p>
        </div>

        <div className="bg-emerald-50/60 p-5 rounded-2xl border border-emerald-200 shadow-xs">
          <div className="flex justify-between items-center text-emerald-700 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Generated Challans</span>
            <FileText className="w-5 h-5 text-emerald-500" />
          </div>
          <div className="text-2xl font-black text-emerald-900">{returnHistory.length} Slips</div>
          <p className="text-xs text-emerald-600 mt-1 font-semibold">Returned to Distributors</p>
        </div>
      </div>

      {activeSubTab === 'EXPIRING_LIST' ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {/* Filter Bar */}
          <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-500 uppercase">Window:</span>
              {[30, 60, 90].map(days => (
                <button
                  key={days}
                  onClick={() => setFilterDays(days)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    filterDays === days 
                      ? 'bg-indigo-600 text-white shadow-sm' 
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Within {days} Days
                </button>
              ))}

              <div className="h-4 w-px bg-slate-300 mx-1"></div>

              <span className="text-xs font-bold text-slate-500 uppercase">Status:</span>
              <button
                onClick={() => setStatusFilter('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  statusFilter === 'ALL' ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 border border-slate-200'
                }`}
              >
                All
              </button>
              <button
                onClick={() => setStatusFilter('EXPIRED')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  statusFilter === 'EXPIRED' ? 'bg-red-600 text-white' : 'bg-white text-red-600 border border-red-200'
                }`}
              >
                🚨 Expired Only
              </button>
              <button
                onClick={() => setStatusFilter('CRITICAL_30')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  statusFilter === 'CRITICAL_30' ? 'bg-amber-600 text-white' : 'bg-white text-amber-600 border border-amber-200'
                }`}
              >
                ⚠️ ≤ 30 Days
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
              <div className="flex items-center bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                <Building2 className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
                <select
                  value={agencyFilter}
                  onChange={(e) => setAgencyFilter(e.target.value)}
                  className="bg-transparent border-0 focus:outline-none text-xs font-semibold text-slate-700 pr-2"
                >
                  <option value="ALL">All Agencies</option>
                  {agenciesInList.map((ag) => (
                    <option key={ag} value={ag}>{ag}</option>
                  ))}
                  <option value="UNLINKED">Unlinked Stock</option>
                </select>
              </div>
              <div className="relative flex-1 md:w-56">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search medicine / batch..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
                />
              </div>
              <button
                type="button"
                onClick={() => loadData()}
                disabled={loading}
                title="Refresh Expiry List"
                className="p-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-xl transition-all shadow-xs disabled:opacity-50"
              >
                <RotateCcw className={`w-4 h-4 ${loading ? 'animate-spin text-indigo-500' : ''}`} />
              </button>
            </div>
          </div>

          {/* Table */}
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-400">
              <Loader2 className="w-8 h-8 animate-spin text-indigo-500 mb-2" />
              <p className="text-sm font-semibold">Scanning inventory batches...</p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <CheckCircle2 className="w-12 h-12 text-emerald-400 mb-3" />
              <h4 className="text-lg font-bold text-slate-800">All clear! No medicines expiring in this window.</h4>
              <p className="text-xs text-slate-500 max-w-sm mt-1">Your store stock is fresh and well within expiry dates.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                    <th className="py-3.5 px-3 w-10">
                      <button 
                        onClick={() => toggleSelectAll(filteredItems)}
                        className="text-slate-400 hover:text-indigo-600 flex items-center"
                      >
                        {selectedKeys.size === filteredItems.length && filteredItems.length > 0 ? (
                          <CheckSquare className="w-4 h-4 text-indigo-600" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                    <th className="py-3.5 px-3">Medicine Name</th>
                    <th className="py-3.5 px-3">Distributor / Agency</th>
                    <th className="py-3.5 px-3">Batch No</th>
                    <th className="py-3.5 px-3">Expiry Date</th>
                    <th className="py-3.5 px-3 text-center">Days Remaining</th>
                    <th className="py-3.5 px-3 text-right">Available Qty</th>
                    <th className="py-3.5 px-3 text-right">Purchase Rate</th>
                    <th className="py-3.5 px-3 text-right">Return Value</th>
                    <th className="py-3.5 px-3 text-right">1-Click Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredItems.map(item => {
                    const isSelected = selectedKeys.has(getItemKey(item));
                    const isExpired = item.daysRemaining <= 0;
                    const isCritical = item.daysRemaining > 0 && item.daysRemaining <= 30;

                    return (
                      <tr 
                        key={getItemKey(item)}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          isSelected ? 'bg-indigo-50/40' : ''
                        }`}
                      >
                        <td className="py-3.5 px-3">
                          <button 
                            type="button"
                            onClick={() => toggleSelect(item)}
                            className="text-slate-400 hover:text-indigo-600 flex items-center"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-indigo-600" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="font-bold text-slate-800 whitespace-nowrap">{item.medicineName}</div>
                          <div className="text-xs text-slate-400 whitespace-nowrap">{item.category || item.genericName || 'General Product'}</div>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          {item.distributorName ? (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                                <Building2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>{item.distributorName}</span>
                              </span>
                              {(item.lastInvoiceNumber || item.distributorPhone) && (
                                <div className="text-[11px] text-slate-400 mt-0.5 pl-1 whitespace-nowrap">
                                  {[item.lastInvoiceNumber ? `Inv: ${item.lastInvoiceNumber}` : null, item.distributorPhone].filter(Boolean).join(' • ')}
                                </div>
                              )}
                            </div>
                          ) : (
                            <select
                              value={rowDistributorOverrides[getItemKey(item)] || ''}
                              onChange={(e) => {
                                const val = Number(e.target.value) || 0;
                                const k = getItemKey(item);
                                setRowDistributorOverrides((prev) => {
                                  const next = { ...prev };
                                  if (val > 0) next[k] = val;
                                  else delete next[k];
                                  return next;
                                });
                                if (val > 0 && !selectedDistributorId) {
                                  setSelectedDistributorId(val);
                                }
                                void assignMedicineDistributor({
                                  medicineId: item.medicineId,
                                  medicineName: item.medicineName,
                                  distributorId: val > 0 ? val : null,
                                }).catch(() => {});
                              }}
                              className="w-40 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                              <option value="">-- Pick Agency --</option>
                              {distributors.map((d) => (
                                <option key={d.id} value={d.id}>{d.name}</option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td className="py-3.5 px-3 font-mono font-bold text-xs text-slate-700 whitespace-nowrap">
                          {item.batchNumber}
                        </td>
                        <td className="py-3.5 px-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {new Date(item.expiryDate).toLocaleDateString()}
                        </td>
                        <td className="py-3.5 px-3 text-center whitespace-nowrap">
                          {isExpired ? (
                            <span className="inline-block px-2.5 py-1 rounded-full text-xs font-bold bg-red-100 text-red-800 whitespace-nowrap">
                              Expired ({Math.abs(item.daysRemaining)}d ago)
                            </span>
                          ) : isCritical ? (
                            <span className="inline-block px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 whitespace-nowrap">
                              {item.daysRemaining} days left
                            </span>
                          ) : (
                            <span className="inline-block px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800 whitespace-nowrap">
                              {item.daysRemaining} days left
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-right font-bold text-slate-800 whitespace-nowrap">
                          {item.quantity} Units
                        </td>
                        <td className="py-3.5 px-3 text-right text-slate-600 font-medium whitespace-nowrap">
                          ₹{Number(item.purchasePrice).toFixed(2)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-bold text-slate-900 whitespace-nowrap">
                          ₹{(item.quantity * item.purchasePrice).toFixed(2)}
                        </td>
                        <td className="py-3.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const dist = resolveItemDistributor(item);
                                sendDistributorReturnWhatsApp({
                                  distributorName: dist?.name || item.distributorName,
                                  distributorPhone: dist?.whatsappNumber || item.distributorPhone,
                                  reasonLabel: isExpired ? 'EXPIRED_STOCK' : 'NEAR_EXPIRY',
                                  items: [{
                                    medicineName: item.medicineName,
                                    batchNumber: item.batchNumber,
                                    expiryDate: item.expiryDate,
                                    quantity: item.quantity,
                                    purchasePrice: item.purchasePrice,
                                    lastInvoiceNumber: item.lastInvoiceNumber,
                                  }],
                                });
                              }}
                              title="Send this item directly on Distributor WhatsApp"
                              className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-bold inline-flex items-center gap-1"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              WhatsApp
                            </button>
                            <button
                              type="button"
                              disabled={submittingReturn}
                              onClick={() => {
                                const key = getItemKey(item);
                                const resolved = resolveItemDistributor(item);
                                void submitReturnForItems([item], resolved?.id || '', key);
                              }}
                              title="Save Return Challan & update stock in 1 click"
                              className="px-2.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              {returningKey === getItemKey(item) ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3.5 h-3.5" />
                              )}
                              Return
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Sticky Bottom Action Bar — 2-Click Direct Return (Zero Modal Popup) */}
          {selectedKeys.size > 0 && (
            <div className="p-4 bg-slate-900 text-white flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 sticky bottom-0 z-20 shadow-2xl">
              <div className="flex flex-wrap items-center gap-3">
                <span className="px-3 py-1 bg-white/20 rounded-lg text-xs font-bold">
                  {selectedKeys.size} Selected
                </span>
                <span className="text-xs sm:text-sm">
                  Units: <strong className="text-emerald-400">{totalSelectedQty}</strong>
                </span>
                <span className="text-xs sm:text-sm">
                  Claim: <strong className="text-emerald-400">₹{totalSelectedValue.toFixed(2)}</strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Bulk Return Distributor"
                  value={selectedDistributorId}
                  onChange={(e) => setSelectedDistributorId(Number(e.target.value) || '')}
                  className="px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">
                    {selectedItemsList.find(it => it.distributorName)
                      ? `Linked: ${selectedItemsList.find(it => it.distributorName)?.distributorName}`
                      : '-- Pick Distributor --'}
                  </option>
                  {distributors.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name} {d.whatsappNumber ? `(${d.whatsappNumber})` : ''}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Bulk Return Reason"
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="EXPIRED_AND_NEAR_EXPIRY">Expired &amp; Near Expiry</option>
                  <option value="EXPIRED_STOCK">Expired Stock</option>
                  <option value="NEAR_EXPIRY">Near Expiry</option>
                  <option value="DAMAGED_OR_BROKEN">Damaged / Breakage</option>
                </select>

                <button
                  type="button"
                  onClick={() => {
                    const dist = distributors.find((d) => d.id === Number(selectedDistributorId));
                    const fallbackDist = selectedItemsList.map(resolveItemDistributor).find(Boolean);
                    const linkedRaw = selectedItemsList.find((it) => it.distributorName);
                    sendDistributorReturnWhatsApp({
                      distributorName: dist?.name || fallbackDist?.name || linkedRaw?.distributorName,
                      distributorPhone: dist?.whatsappNumber || fallbackDist?.whatsappNumber || linkedRaw?.distributorPhone,
                      reasonLabel: returnReason,
                      items: selectedItemsList.map((it) => ({
                        medicineName: it.medicineName,
                        batchNumber: it.batchNumber,
                        expiryDate: it.expiryDate,
                        quantity: it.quantity,
                        purchasePrice: it.purchasePrice,
                        lastInvoiceNumber: it.lastInvoiceNumber,
                      })),
                    });
                  }}
                  className="flex items-center px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition-all"
                >
                  <MessageCircle className="w-3.5 h-3.5 mr-1.5" />
                  WhatsApp Agency
                </button>

                <button
                  type="button"
                  disabled={submittingReturn}
                  onClick={() => void submitReturnForItems(selectedItemsList, selectedDistributorId)}
                  className="flex items-center px-4 py-2 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white font-bold rounded-xl shadow-lg transition-all text-xs disabled:opacity-50"
                >
                  {submittingReturn ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <RotateCcw className="w-3.5 h-3.5 mr-1.5" />}
                  Save Return Challan
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedKeys(new Set())}
                  className="px-2.5 py-2 text-xs font-bold text-slate-400 hover:text-white"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Return Challans History View */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 bg-slate-50 flex flex-wrap justify-between items-center gap-3">
            <div>
              <h4 className="font-bold text-slate-800 text-sm">Past Return Slips (Debit Notes)</h4>
              <span className="text-xs text-slate-500">{returnHistory.length} Recorded Returns</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                Pending / In Transit: ₹{pendingReturnsTotal.toFixed(2)}
              </span>
              <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                Settled / Credited: ₹{settledReturnsTotal.toFixed(2)}
              </span>
            </div>
          </div>

          {returnHistory.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <FileText className="w-12 h-12 mx-auto mb-2 text-slate-300" />
              <p className="font-bold text-slate-700">No return challans generated yet.</p>
              <p className="text-xs text-slate-400 mt-1">Select expired medicines from the list to issue your first return slip.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {returnHistory.map(challan => {
                const st = (challan.status || 'PENDING').toUpperCase() as ReturnChallanStatus;
                const isUpdating = updatingReturnId === challan.id;
                const cnVal = cnDrafts[challan.id] !== undefined ? cnDrafts[challan.id] : (challan.creditNoteNumber || '');

                return (
                  <div key={challan.id} className="p-5 hover:bg-slate-50 transition-colors flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="font-extrabold text-slate-900 text-base">{challan.challanNumber}</span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${getChallanStatusBadgeClass(st)}`}>
                          {st.replace('_', ' ')}
                        </span>
                        {challan.creditNoteNumber && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            CN: {challan.creditNoteNumber}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold text-slate-600">
                        Distributor: <strong className="text-slate-900">{challan.distributorName || challan.supplierName || 'General Agency'}</strong>
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Date: {new Date(challan.returnDate || challan.createdAt).toLocaleDateString()} • {challan.items?.length || 0} Products ({challan.totalItems} Units)
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 self-end lg:self-auto">
                      <div className="text-right mr-2">
                        <span className="text-xs font-bold text-slate-400 uppercase">Debit Amount</span>
                        <p className="text-lg font-black text-slate-900">₹{Number(challan.totalAmount).toFixed(2)}</p>
                      </div>

                      {/* 1-Click Inline Status Dropdown + Credit Note */}
                      <select
                        aria-label={`Status for ${challan.challanNumber}`}
                        value={st}
                        disabled={isUpdating}
                        onChange={(e) => void handleUpdateChallanStatus(challan, e.target.value as ReturnChallanStatus)}
                        className="px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                      >
                        <option value="PENDING">Pending</option>
                        <option value="PICKED_UP">Picked Up</option>
                        <option value="CREDITED">Credited</option>
                        <option value="SETTLED">Settled</option>
                      </select>

                      <input
                        type="text"
                        aria-label={`Credit Note for ${challan.challanNumber}`}
                        placeholder="Credit Note #"
                        value={cnVal}
                        onChange={(e) => setCnDrafts((prev) => ({ ...prev, [challan.id]: e.target.value }))}
                        className="w-28 px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />

                      {st === 'PENDING' ? (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => void handleUpdateChallanStatus(challan, 'PICKED_UP')}
                          className="flex items-center px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition-colors disabled:opacity-50"
                        >
                          {isUpdating ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1" />}
                          Picked Up
                        </button>
                      ) : st === 'PICKED_UP' ? (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => void handleUpdateChallanStatus(challan, 'SETTLED', cnVal)}
                          className="flex items-center px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition-colors disabled:opacity-50"
                        >
                          {isUpdating ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <CheckCircle2 className="w-3.5 h-3.5 mr-1" />}
                          Mark Settled
                        </button>
                      ) : cnDrafts[challan.id] !== undefined && cnDrafts[challan.id] !== (challan.creditNoteNumber || '') ? (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => void handleUpdateChallanStatus(challan, st, cnVal)}
                          className="flex items-center px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold text-xs transition-colors disabled:opacity-50"
                        >
                          Save CN
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => sendDistributorReturnWhatsApp({
                          distributorName: challan.distributorName || challan.supplierName,
                          distributorPhone: challan.distributorPhone,
                          challanNumber: challan.challanNumber,
                          reasonLabel: challan.reason,
                          items: (challan.items || []).map((it) => ({
                            medicineName: it.medicineName,
                            batchNumber: it.batchNumber,
                            expiryDate: it.expiryDate,
                            quantity: it.quantity,
                            purchasePrice: it.purchasePrice,
                          })),
                        })}
                        className="flex items-center px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl font-bold text-xs transition-colors border border-emerald-200"
                      >
                        <MessageCircle className="w-3.5 h-3.5 mr-1.5" />
                        Send WhatsApp
                      </button>

                      <button
                        onClick={() => printReturnChallan(challan)}
                        className="flex items-center px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl font-bold text-xs transition-colors border border-indigo-200"
                      >
                        <Printer className="w-3.5 h-3.5 mr-1.5" />
                        Print Slip
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

    </div>
  );
}
