import { useState, useEffect, useMemo, useDeferredValue } from 'react';
import { useOutletContext, useNavigate } from 'react-router-dom';
import { 
  Package, 
  AlertTriangle, 
  TrendingUp, 
  Clock, 
  Search, 
  Filter, 
  Plus, 
  ArrowRight,
  Sparkles,
  Loader2,
  Trash2,
  ChevronDown,
  Flame,
  FolderSync,
  BookOpen,
  Tag,
  CheckCircle2,
  X,
  Building2
} from 'lucide-react';
import { fetchMedicines, createMedicine, updateMedicine, deleteMedicine, generateMissingBarcodes, lookupMedicineByBarcode, placeMedicineOrder, receiveMedicineOrder, createPurchaseOrderBatch, assignMedicineDistributor } from '../services/medicineService';
import { fetchDistributors, Distributor } from '../services/distributorService';
import { PharmacyService, PharmacyProfile, DashboardOutletContext } from '../services/pharmacyService';
import { Medicine } from '../types/medicine';
import MedicineForm from '../components/medicines/MedicineForm';
import { AudioAlert } from '../utils/audioAlertService';
import { openExternalLink, sendPurchaseOrderWhatsApp } from '../utils/whatsappUtils';
import { exportPurchaseOrderPdf, PurchaseOrderPrintData } from '../utils/printUtils';
import { getPharmacyId } from '../config/development';
import ExpiryReturnModule from '../components/inventory/ExpiryReturnModule';
import DistributorCsvImport from '../components/inventory/DistributorCsvImport';
import MedicineBatchesModal from '../components/inventory/MedicineBatchesModal';
import DeadStockModule from '../components/inventory/DeadStockModule';
import ShortageBookModule from '../components/inventory/ShortageBookModule';
import PaginationBar from '../components/ui/PaginationBar';
import CustomDatePicker from '../components/ui/CustomDatePicker';
import { BatchService } from '../services/batchService';

export default function Inventory() {
  const outletCtx = useOutletContext<DashboardOutletContext | undefined>();
  const navigate = useNavigate();
  const [activeInventoryTab, setActiveInventoryTab] = useState<'STOCK' | 'EXPIRY_RETURNS' | 'SHORTAGE_BOOK' | 'CSV_IMPORT' | 'DEAD_STOCK'>('STOCK');
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [medPage, setMedPage] = useState(1);
  const MED_PAGE_SIZE = 50;
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [distributors, setDistributors] = useState<Distributor[]>([]);
  const [pharmacy, setPharmacy] = useState<PharmacyProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [selectedMedicine, setSelectedMedicine] = useState<Medicine | null>(null);
  const [viewBatchesMed, setViewBatchesMed] = useState<Medicine | null>(null);
  const [autoOrderConfirmMed, setAutoOrderConfirmMed] = useState<Medicine | null>(null);
  const [extraOrderItems, setExtraOrderItems] = useState<Record<string, { selected: boolean; qty: number }>>({});
  const [savingPoPdf, setSavingPoPdf] = useState(false);
  const [deleteConfirmMed, setDeleteConfirmMed] = useState<Medicine | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [generatingBarcodes, setGeneratingBarcodes] = useState(false);
  const [initializingBatches, setInitializingBatches] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'LOW_STOCK' | 'OUT_OF_STOCK'>('ALL');
  const [agencyFilter, setAgencyFilter] = useState<string>('ALL');
  const [assigningAgencyMedId, setAssigningAgencyMedId] = useState<string | null>(null);
  const [selectedDistributorId, setSelectedDistributorId] = useState<number | ''>('');
  const [orderQtyInput, setOrderQtyInput] = useState<number>(10);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [receiveModalMed, setReceiveModalMed] = useState<Medicine | null>(null);
  const [receiveQtyInput, setReceiveQtyInput] = useState<number>(10);
  const [receiveBatchInput, setReceiveBatchInput] = useState('');
  const [receiveExpiryInput, setReceiveExpiryInput] = useState('');
  const [receivingOrder, setReceivingOrder] = useState(false);
  const [inventoryNotice, setInventoryNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [distributorDropdownOpen, setDistributorDropdownOpen] = useState(false);

  const [barcodeStatus, setBarcodeStatus] = useState<{ type: 'success' | 'error' | 'idle'; message: string } | null>(null);

  const handleBarcodeScan = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;

    const lowerCode = code.toLowerCase();
    // Search medicine by barcode, SKU, ID, batch number, or name (exact or substring)
    const match = medicines.find(m => 
      (m.barcode && m.barcode.toLowerCase() === lowerCode) ||
      (m.sku && m.sku.toLowerCase() === lowerCode) ||
      (m.id && m.id.toString() === code) ||
      (m.batches && m.batches.some(b => b.batchNumber && b.batchNumber.toLowerCase() === lowerCode)) ||
      (m.name.toLowerCase() === lowerCode)
    ) || medicines.find(m => 
      m.name.toLowerCase().includes(lowerCode) ||
      (m.genericName && m.genericName.toLowerCase().includes(lowerCode))
    );

    if (match) {
      AudioAlert.playBarcodeBeep();
      setBarcodeStatus({ 
        type: 'success', 
        message: `✓ Scanned: ${match.name} (Stock: ${match.currentStock || 0} Units)` 
      });
      setSearchTerm(match.name);
      setTimeout(() => {
        setBarcodeStatus(null);
        setSelectedMedicine(match);
        setIsAddModalOpen(true);
      }, 700);
    } else {
      AudioAlert.playBarcodeBeep();
      setBarcodeStatus({ 
        type: 'idle', 
        message: `Looking up Barcode "${code}"...` 
      });

      let autoFill: any = null;
      try {
        const res = await lookupMedicineByBarcode(code);
        if (res && res.found && res.medicine) {
          autoFill = res.medicine;
        }
      } catch (e) {
        console.warn('Barcode lookup error:', e);
      }

      setBarcodeStatus({ 
        type: 'success', 
        message: autoFill?.name ? `✓ Auto-filled "${autoFill.name}" from Barcode!` : `New Barcode "${code}"! Opening Add Medicine...` 
      });

      setTimeout(() => {
        setBarcodeStatus(null);
        setSelectedMedicine({
          name: autoFill?.name || '',
          genericName: autoFill?.genericName || '',
          category: autoFill?.category || 'General',
          strength: autoFill?.strength || '',
          dosageForm: autoFill?.dosageForm || 'Tablet',
          packSize: autoFill?.packSize || '',
          mrp: autoFill?.mrp || 0,
          sellingPrice: autoFill?.sellingPrice || 0,
          purchasePrice: autoFill?.purchasePrice || 0,
          currentStock: autoFill?.currentStock || 0,
          minimumStock: 10,
          barcode: code,
          manufacturer: autoFill?.manufacturer || '',
          hsnCode: autoFill?.hsnCode || '30049099',
          gstRate: autoFill?.gstRate ?? 5,
          expiryDate: autoFill?.expiryDate || ''
        } as any);
        setIsAddModalOpen(true);
      }, 700);
    }
  };

  // Global listener for USB Barcode Scanners (rapid keyboard stroke sequence ending with Enter)
  useEffect(() => {
    let keyBuffer = '';
    let lastKeyTime = Date.now();

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        return;
      }

      const now = Date.now();
      if (now - lastKeyTime > 120) {
        keyBuffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (keyBuffer.trim().length >= 2) {
          e.preventDefault();
          handleBarcodeScan(keyBuffer);
          keyBuffer = '';
        }
      } else if (e.key.length === 1) {
        keyBuffer += e.key;
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [medicines]);

  const loadInitialData = async () => {
    try {
      setLoading(true);
      const [medsData, distData, pharmData] = await Promise.all([
        fetchMedicines(),
        fetchDistributors().catch(() => []), // fail gracefully if no permissions
        PharmacyService.getPharmacyProfile(getPharmacyId()).catch(() => null)
      ]);
      setMedicines(medsData);
      setDistributors(distData);
      setPharmacy(pharmData);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load inventory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInitialData();
  }, []);

  const handleSaveMedicine = async (medData: Partial<Medicine>) => {
    try {
      let savedMed: Medicine;
      if (medData.id) {
        savedMed = await updateMedicine(medData.id, { ...medData, pharmacyId: getPharmacyId() } as any);
        setMedicines(prev => prev.map(m => (m.id === savedMed.id ? savedMed : m)));
      } else {
        savedMed = await createMedicine({ ...medData, pharmacyId: getPharmacyId() } as any);
        setMedicines(prev => [savedMed, ...prev]);
      }
      setIsAddModalOpen(false);
      setSelectedMedicine(null);
      setInventoryNotice({ type: 'success', text: `${savedMed.name} saved cleanly.` });
      fetchMedicines().then(setMedicines).catch(() => {});
    } catch (err: any) {
      setInventoryNotice({ type: 'error', text: err.message || 'Failed to save medicine' });
    }
  };

  const handleBulkGenerateBarcodes = async () => {
    try {
      setGeneratingBarcodes(true);
      const res = await generateMissingBarcodes();
      setInventoryNotice({ type: 'success', text: res.message || 'Barcodes generated.' });
      await loadInitialData();
    } catch (err: any) {
      setInventoryNotice({ type: 'error', text: err.message || 'Failed to auto-generate barcodes' });
    } finally {
      setGeneratingBarcodes(false);
    }
  };

  const handleBulkInitializeBatches = async () => {
    try {
      setInitializingBatches(true);
      const res = await BatchService.initializeMissingBatches();
      setInventoryNotice({ type: 'success', text: res.message || 'Batches initialized.' });
      await loadInitialData();
    } catch (err: any) {
      setInventoryNotice({ type: 'error', text: err.message || 'Failed to auto-create batches' });
    } finally {
      setInitializingBatches(false);
    }
  };

  const otherSameAgencyLowStock = useMemo(() => {
    if (!autoOrderConfirmMed || selectedDistributorId === '') return [];
    const targetDistId = Number(selectedDistributorId);
    if (!targetDistId) return [];
    return medicines.filter(m => {
      if (m.id === autoOrderConfirmMed.id) return false;
      if (m.pendingOrderQty && m.pendingOrderQty > 0) return false;
      if ((m.currentStock || 0) > (m.minimumStock || 10)) return false;
      return Number(m.preferredDistributorId || 0) === targetDistId;
    });
  }, [autoOrderConfirmMed, selectedDistributorId, medicines]);

  const openAutoOrderModal = (item: Medicine) => {
    const suggested = Math.max(10, (item.minimumStock || 10) * 2 - (item.currentStock || 0));
    setAutoOrderConfirmMed(item);
    setOrderQtyInput(suggested);
    setSelectedDistributorId(item.preferredDistributorId || '');
    setExtraOrderItems({});
    setDistributorDropdownOpen(false);
  };

  const getCombinedOrderList = (): Array<{ medicine: Medicine; qty: number }> => {
    if (!autoOrderConfirmMed) return [];
    const primaryQty = Math.max(1, Math.floor(Number(orderQtyInput || 0)));
    const list: Array<{ medicine: Medicine; qty: number }> = [
      { medicine: autoOrderConfirmMed, qty: primaryQty },
    ];
    for (const m of otherSameAgencyLowStock) {
      const entry = extraOrderItems[m.id];
      if (entry?.selected) {
        list.push({
          medicine: m,
          qty: Math.max(1, Math.floor(Number(entry.qty || 1))),
        });
      }
    }
    return list;
  };

  const handleSaveAutoOrderPoPdf = async () => {
    if (!autoOrderConfirmMed) return;
    const combinedItems = getCombinedOrderList();
    if (combinedItems.length === 0) return;
    const dist = selectedDistributorId !== '' ? distributors.find(d => d.id === Number(selectedDistributorId)) : undefined;
    const poItems = combinedItems.map(({ medicine: m, qty }) => {
      const rateNum = Number(m.purchasePrice || 0);
      const estRate = rateNum > 0 ? Number(rateNum.toFixed(2)) : null;
      const estAmount = estRate ? Number((estRate * qty).toFixed(2)) : null;
      return {
        medicineId: Number(m.id),
        name: m.name,
        genericName: m.genericName || null,
        strength: m.strength || null,
        manufacturer: m.manufacturer || null,
        packSize: m.packSize || null,
        hsnCode: m.hsnCode || null,
        orderQty: qty,
        estRate,
        estAmount,
      };
    });
    const totalQty = poItems.reduce((s, it) => s + it.orderQty, 0);
    const estimatedTotal = Number(poItems.reduce((s, it) => s + Number(it.estAmount || 0), 0).toFixed(2));
    const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const poData: PurchaseOrderPrintData = {
      poNumber: `PO-${ymd}-DRAFT`,
      orderDate: new Date().toISOString(),
      status: 'ORDERED',
      pharmacy: {
        name: pharmacy?.name || 'Pharmacy Store',
        address: pharmacy?.address || null,
        phone: pharmacy?.phone || null,
        gstin: pharmacy?.gstin || null,
        regNo: pharmacy?.regNo || null,
      },
      distributor: {
        name: dist?.name || autoOrderConfirmMed.distributorName || 'Distributor / Agency',
        whatsappNumber: dist?.whatsappNumber || null,
        email: dist?.email || null,
        address: dist?.address || null,
      },
      items: poItems,
      totalQty,
      estimatedTotal,
    };
    try {
      setSavingPoPdf(true);
      const res = await exportPurchaseOrderPdf(poData);
      if (res.success) {
        setInventoryNotice({
          type: 'success',
          text: `Saved Purchase Order PDF (${combinedItems.length} medicine(s))${res.filePath ? `: ${res.filePath}` : ''}`,
        });
      } else if (res.error) {
        setInventoryNotice({ type: 'error', text: res.error });
      }
    } finally {
      setSavingPoPdf(false);
    }
  };

  const handleAutoOrder = async () => {
    if (!autoOrderConfirmMed) return;
    const combinedItems = getCombinedOrderList();
    if (combinedItems.length === 0) return;
    const dist = selectedDistributorId !== '' ? distributors.find(d => d.id === Number(selectedDistributorId)) : undefined;

    try {
      setPlacingOrder(true);
      if (dist) {
        const poResult = await createPurchaseOrderBatch({
          distributorId: dist.id,
          items: combinedItems.map(ci => ({
            medicineId: Number(ci.medicine.id),
            quantity: ci.qty,
          })),
        });

        const qtyById = new Map<string, number>(combinedItems.map(ci => [ci.medicine.id, ci.qty]));
        setMedicines(prev =>
          prev.map(m => {
            const ordQty = qtyById.get(m.id);
            if (!ordQty) return m;
            return {
              ...m,
              pendingOrderQty: ordQty,
              pendingOrderDistributorId: dist.id,
              pendingOrderDistributorName: dist.name,
              preferredDistributorId: m.preferredDistributorId || dist.id,
            };
          }),
        );

        if (dist.whatsappNumber) {
          sendPurchaseOrderWhatsApp({
            distributorName: dist.name,
            distributorPhone: dist.whatsappNumber,
            pharmacyName: poResult.purchaseOrder.pharmacy.name || pharmacy?.name || 'Pharmacy Store',
            poNumber: poResult.purchaseOrder.poNumber,
            totalItems: poResult.purchaseOrder.items.length,
            totalQty: poResult.purchaseOrder.totalQty,
            estimatedTotal: poResult.purchaseOrder.estimatedTotal,
            pdfUrl: poResult.pdfUrl,
            topItemNames: poResult.purchaseOrder.items.map(i => i.name),
          });
          setInventoryNotice({
            type: 'success',
            text: `PO ${poResult.purchaseOrder.poNumber} (${combinedItems.length} item(s), ${poResult.purchaseOrder.totalQty} units) sent to ${dist.name} via WhatsApp PDF & marked Pending Delivery (stock remains unchanged until received).`,
          });
        } else if (dist.email) {
          const subject = encodeURIComponent(`Purchase Order ${poResult.purchaseOrder.poNumber} - ${poResult.purchaseOrder.pharmacy.name}`);
          const body = encodeURIComponent(
            `Hello ${dist.name},\n\nPlease find our Purchase Order ${poResult.purchaseOrder.poNumber} for ${poResult.purchaseOrder.items.length} medicine(s) (${poResult.purchaseOrder.totalQty} units).\n\nDownload PO PDF: ${poResult.pdfUrl}\n\nThank you.`,
          );
          openExternalLink(`mailto:${dist.email}?subject=${subject}&body=${body}`);
          setInventoryNotice({
            type: 'success',
            text: `PO ${poResult.purchaseOrder.poNumber} (${combinedItems.length} item(s)) prepared for Email & marked Pending Delivery (stock remains unchanged until received).`,
          });
        } else {
          setInventoryNotice({
            type: 'success',
            text: `PO ${poResult.purchaseOrder.poNumber} saved (${combinedItems.length} item(s)) & marked Pending Delivery — ${dist.name} has no WhatsApp/Email set.`,
          });
        }
      } else {
        for (const ci of combinedItems) {
          await placeMedicineOrder(ci.medicine.id, {
            quantity: ci.qty,
            distributorId: null,
          });
        }
        const qtyById = new Map<string, number>(combinedItems.map(ci => [ci.medicine.id, ci.qty]));
        setMedicines(prev =>
          prev.map(m => {
            const ordQty = qtyById.get(m.id);
            if (!ordQty) return m;
            return {
              ...m,
              pendingOrderQty: ordQty,
              pendingOrderDistributorId: null,
              pendingOrderDistributorName: m.distributorName || null,
            };
          }),
        );
        setInventoryNotice({
          type: 'success',
          text: `Order for ${combinedItems[0].qty} units of ${autoOrderConfirmMed.name} marked Pending Delivery (stock remains unchanged until received).`,
        });
      }

      setAutoOrderConfirmMed(null);
      setSelectedDistributorId('');
      setExtraOrderItems({});
    } catch (err: any) {
      setInventoryNotice({ type: 'error', text: err.message || 'Failed to record restock order' });
    } finally {
      setPlacingOrder(false);
    }
  };

  const openReceiveModal = (item: Medicine) => {
    setReceiveModalMed(item);
    setReceiveQtyInput(item.pendingOrderQty && item.pendingOrderQty > 0 ? item.pendingOrderQty : 10);
    setReceiveBatchInput('');
    setReceiveExpiryInput('');
  };

  const handleConfirmReceiveOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiveModalMed) return;
    const qty = Math.max(1, Math.floor(Number(receiveQtyInput || 0)));
    try {
      setReceivingOrder(true);
      await receiveMedicineOrder(receiveModalMed.id, {
        quantity: qty,
        batchNumber: receiveBatchInput.trim() || null,
        expiryDate: receiveExpiryInput || null,
      });
      setInventoryNotice({
        type: 'success',
        text: `Added +${qty} delivered units of ${receiveModalMed.name} to live counter stock.`,
      });
      setReceiveModalMed(null);
      await loadInitialData();
    } catch (err: any) {
      setInventoryNotice({ type: 'error', text: err.message || 'Failed to receive delivered stock' });
    } finally {
      setReceivingOrder(false);
    }
  };

  const handleDeleteMedicine = async () => {
    if (!deleteConfirmMed || deleting) return;
    const targetId = deleteConfirmMed.id;
    try {
      setDeleting(true);
      setDeleteError(null);
      await deleteMedicine(targetId);
      setMedicines(prev => prev.filter(m => m.id !== targetId));
      setDeleteConfirmMed(null);
      loadInitialData().catch(() => {});
    } catch (err: any) {
      setDeleteError(err?.message || 'Failed to delete medicine. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  const handleQuickAssignDistributor = async (item: Medicine, nextDistIdStr: string) => {
    const nextDistId = nextDistIdStr ? Number(nextDistIdStr) : null;
    const distObj = nextDistId ? distributors.find(d => d.id === nextDistId) : undefined;
    try {
      setAssigningAgencyMedId(item.id);
      await assignMedicineDistributor({
        medicineId: Number(item.id),
        medicineName: item.name,
        distributorId: nextDistId,
      });
      setMedicines(prev =>
        prev.map(m =>
          m.id === item.id
            ? {
                ...m,
                preferredDistributorId: nextDistId,
                distributorName: distObj ? distObj.name : null,
              }
            : m,
        ),
      );
      setInventoryNotice({
        type: 'success',
        text: distObj
          ? `Assigned "${item.name}" to ${distObj.name}.`
          : `Cleared distributor assignment for "${item.name}".`,
      });
    } catch (err: any) {
      setInventoryNotice({ type: 'error', text: err?.message || 'Failed to update distributor' });
    } finally {
      setAssigningAgencyMedId(null);
    }
  };

  const agencyFilterOptions = useMemo(() => {
    const names = new Set<string>();
    distributors.forEach(d => {
      if (d.name?.trim()) names.add(d.name.trim());
    });
    medicines.forEach(m => {
      if (m.distributorName?.trim()) names.add(m.distributorName.trim());
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [distributors, medicines]);

  const filteredMedicines = useMemo(() => {
    const q = deferredSearchTerm.trim().toLowerCase();
    return medicines.filter(m => {
      const matchesSearch = !q ||
        m.name.toLowerCase().includes(q) ||
        (m.category || '').toLowerCase().includes(q) ||
        (m.sku || '').toLowerCase().includes(q) ||
        (m.barcode || '').toLowerCase().includes(q) ||
        (m.distributorName || '').toLowerCase().includes(q);

      const isLowStock = m.currentStock > 0 && m.currentStock <= m.minimumStock;
      const isOutOfStock = m.currentStock === 0;

      let matchesFilter = true;
      if (statusFilter === 'LOW_STOCK') matchesFilter = isLowStock;
      else if (statusFilter === 'OUT_OF_STOCK') matchesFilter = isOutOfStock;

      let matchesAgency = true;
      if (agencyFilter === 'UNASSIGNED') {
        matchesAgency = !m.distributorName || !m.distributorName.trim();
      } else if (agencyFilter !== 'ALL') {
        matchesAgency = (m.distributorName || '').trim().toLowerCase() === agencyFilter.toLowerCase();
      }

      return matchesSearch && matchesFilter && matchesAgency;
    });
  }, [medicines, deferredSearchTerm, statusFilter, agencyFilter]);

  useEffect(() => {
    setMedPage(1);
  }, [deferredSearchTerm, statusFilter, agencyFilter]);

  const paginatedMedicines = useMemo(() => {
    const start = (medPage - 1) * MED_PAGE_SIZE;
    return filteredMedicines.slice(start, start + MED_PAGE_SIZE);
  }, [filteredMedicines, medPage]);

  const { today, thirtyDaysFromNow, lowStockCount, expiringSoonCount, smartReorderCount, missingBarcodeCount, missingBatchCount } = useMemo(() => {
    const now = new Date();
    const thirtyDaysDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const thirtyDaysLimit = thirtyDaysDate.getTime();
    let low = 0;
    let expiring = 0;
    let missingBc = 0;
    let missingBatch = 0;

    for (const m of medicines) {
      if (m.currentStock <= m.minimumStock) low++;
      if (!m.barcode || m.barcode.trim() === '') missingBc++;
      if (!m.batches || m.batches.length === 0) missingBatch++;

      const batchDates = (m.batches || [])
        .filter((b: any) => (b.availableQuantity ?? b.quantity ?? 0) > 0 && b.expiryDate)
        .map((b: any) => new Date(b.expiryDate).getTime())
        .filter((t: number) => !isNaN(t));

      if (batchDates.length > 0) {
        if (Math.min(...batchDates) <= thirtyDaysLimit) expiring++;
      } else if (m.expiryDate && new Date(m.expiryDate).getTime() <= thirtyDaysLimit) {
        expiring++;
      }
    }

    return {
      today: now,
      thirtyDaysFromNow: thirtyDaysDate,
      lowStockCount: low,
      expiringSoonCount: expiring,
      smartReorderCount: low,
      missingBarcodeCount: missingBc,
      missingBatchCount: missingBatch,
    };
  }, [medicines]);

  return (
    <div className="w-full pb-12 space-y-6">
      
      {/* Smart Header Section */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-pharmacy-600 to-blue-600 tracking-tight flex items-center gap-2 w-fit">
            <Sparkles className="w-8 h-8 text-pharmacy-600" />
            Smart Stock Management
          </h2>
          <p className="text-sm text-slate-500 mt-1">AI-powered insights to optimize your pharmacy inventory.</p>
        </div>
        <div className="flex gap-2 relative">
          <button 
            onClick={() => setIsFilterOpen(!isFilterOpen)}
            className={`flex items-center px-4 py-2 border rounded-lg text-sm font-medium transition-all shadow-sm ${isFilterOpen ? 'bg-pharmacy-50 border-pharmacy-200 text-pharmacy-700' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}
          >
            <Filter className="w-4 h-4 mr-2" /> Filters {statusFilter !== 'ALL' && <span className="ml-1.5 flex h-2 w-2 relative"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-pharmacy-400 opacity-75"></span><span className="relative inline-flex rounded-full h-2 w-2 bg-pharmacy-500"></span></span>}
          </button>
          
          {isFilterOpen && (
            <div className="absolute top-full right-[130px] mt-2 w-48 bg-white border border-slate-200 shadow-xl rounded-xl z-20 py-2">
              <div className="px-3 py-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">Stock Status</div>
              <button onClick={() => { setStatusFilter('ALL'); setIsFilterOpen(false); }} className={`w-full text-left px-4 py-2 text-sm hover:bg-slate-50 ${statusFilter === 'ALL' ? 'text-pharmacy-600 font-semibold' : 'text-slate-700'}`}>All Items</button>
              <button onClick={() => { setStatusFilter('LOW_STOCK'); setIsFilterOpen(false); }} className={`w-full text-left px-4 py-2 text-sm hover:bg-slate-50 ${statusFilter === 'LOW_STOCK' ? 'text-amber-600 font-semibold' : 'text-slate-700'}`}>Low Stock</button>
              <button onClick={() => { setStatusFilter('OUT_OF_STOCK'); setIsFilterOpen(false); }} className={`w-full text-left px-4 py-2 text-sm hover:bg-slate-50 ${statusFilter === 'OUT_OF_STOCK' ? 'text-red-600 font-semibold' : 'text-slate-700'}`}>Out of Stock</button>
            </div>
          )}

          {missingBarcodeCount > 0 && (
            <button 
              onClick={handleBulkGenerateBarcodes}
              disabled={generatingBarcodes}
              className="flex items-center px-4 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-lg text-sm font-semibold hover:from-indigo-700 hover:to-purple-700 shadow-sm shadow-indigo-500/20 transition-all disabled:opacity-50"
              title="Generate unique barcodes for all medicines missing barcodes"
            >
              {generatingBarcodes ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Sparkles className="w-4 h-4 mr-2 text-amber-300" />}
              Auto-Barcode ({missingBarcodeCount})
            </button>
          )}

          {missingBatchCount > 0 && (
            <button 
              onClick={handleBulkInitializeBatches}
              disabled={initializingBatches}
              className="flex items-center px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-lg text-sm font-semibold hover:from-emerald-700 hover:to-teal-700 shadow-sm shadow-emerald-500/20 transition-all disabled:opacity-50"
              title="Auto-create initial batches for all medicines missing batches"
            >
              {initializingBatches ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Package className="w-4 h-4 mr-2 text-white" />}
              Auto-Batches ({missingBatchCount})
            </button>
          )}


          <button 
            onClick={() =>
              outletCtx?.isLicenseExpired
                ? outletCtx.requestUpgrade('Add / Edit Medicine')
                : setIsAddModalOpen(true)
            }
            className="flex items-center px-4 py-2 bg-pharmacy-600 text-white rounded-lg text-sm font-medium hover:bg-pharmacy-700 shadow-sm shadow-pharmacy-500/30 transition-all"
          >
            <Plus className="w-4 h-4 mr-2" /> Add Medicine
          </button>
        </div>
      </div>

      {barcodeStatus && (
        <div className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border ${
          barcodeStatus.type === 'success'
            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
            : barcodeStatus.type === 'error'
              ? 'bg-red-50 text-red-800 border-red-200'
              : 'bg-blue-50 text-blue-800 border-blue-200'
        }`}>
          <span>{barcodeStatus.message}</span>
        </div>
      )}

      {/* Module Tabs Navigation */}
      <div className="flex bg-slate-100 p-1.5 rounded-2xl w-fit">
        <button
          onClick={() => setActiveInventoryTab('STOCK')}
          className={`flex items-center px-5 py-2.5 font-bold text-xs rounded-xl transition-all ${
            activeInventoryTab === 'STOCK'
              ? 'bg-white text-indigo-600 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Package className="w-4 h-4 mr-2" />
          Catalogue & Stock
        </button>

        <button
          onClick={() => setActiveInventoryTab('EXPIRY_RETURNS')}
          className={`flex items-center px-5 py-2.5 font-bold text-xs rounded-xl transition-all ${
            activeInventoryTab === 'EXPIRY_RETURNS'
              ? 'bg-white text-red-600 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <AlertTriangle className="w-4 h-4 mr-2 text-amber-500" />
          Expiry & Return to Distributor
          {expiringSoonCount > 0 && (
            <span className="ml-2 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-red-100 text-red-700">
              {expiringSoonCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveInventoryTab('SHORTAGE_BOOK')}
          className={`flex items-center px-5 py-2.5 font-bold text-xs rounded-xl transition-all ${
            activeInventoryTab === 'SHORTAGE_BOOK'
              ? 'bg-white text-amber-600 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <BookOpen className="w-4 h-4 mr-2 text-amber-500" />
          Shortage Book
          {lowStockCount > 0 && (
            <span className="ml-2 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800">
              {lowStockCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveInventoryTab('CSV_IMPORT')}
          className={`flex items-center px-5 py-2.5 font-bold text-xs rounded-xl transition-all ${
            activeInventoryTab === 'CSV_IMPORT'
              ? 'bg-white text-emerald-600 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FolderSync className="w-4 h-4 mr-2 text-emerald-500" />
          1-Click Smart Migration
        </button>

        <button
          onClick={() => setActiveInventoryTab('DEAD_STOCK')}
          className={`flex items-center px-5 py-2.5 font-bold text-xs rounded-xl transition-all ${
            activeInventoryTab === 'DEAD_STOCK'
              ? 'bg-white text-rose-600 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Flame className="w-4 h-4 mr-2 text-rose-500" />
          Dead Stock & Clearance
        </button>
      </div>

      {activeInventoryTab === 'EXPIRY_RETURNS' ? (
        <ExpiryReturnModule fallbackMedicines={medicines} onStockUpdated={loadInitialData} />
      ) : activeInventoryTab === 'SHORTAGE_BOOK' ? (
        <ShortageBookModule 
          medicines={medicines} 
          distributors={distributors} 
          pharmacyName={pharmacy?.name}
          pharmacy={pharmacy}
          onOrderPlaced={() => { void loadInitialData(); }}
        />
      ) : activeInventoryTab === 'CSV_IMPORT' ? (
        <DistributorCsvImport
          existingMedicines={medicines}
          onSuccess={() => { setActiveInventoryTab('STOCK'); void loadInitialData(); }}
        />
      ) : activeInventoryTab === 'DEAD_STOCK' ? (
        <DeadStockModule pharmacy={pharmacy} onOpenReturnModule={() => setActiveInventoryTab('EXPIRY_RETURNS')} />
      ) : (
        <>
          {inventoryNotice && (
            <div className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
              inventoryNotice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}>
              <div className="flex items-center gap-2">
                {inventoryNotice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{inventoryNotice.text}</span>
              </div>
              <button type="button" onClick={() => setInventoryNotice(null)} className="opacity-70 hover:opacity-100">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {/* Smart Insight Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 flex flex-col justify-between hover:shadow-md hover:border-blue-200 transition-all cursor-pointer group relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-blue-50 rounded-bl-[2rem] -mr-8 -mt-8 transition-transform group-hover:scale-110 pointer-events-none"></div>
          <div className="p-3 bg-blue-50 text-blue-600 rounded-2xl group-hover:scale-110 transition-transform self-start relative z-10 shadow-sm border border-blue-100">
            <Package className="w-6 h-6" />
          </div>
          <div className="mt-6 relative z-10">
            <p className="text-sm font-bold text-slate-500 tracking-wide uppercase mb-1">Total Unique Items</p>
            <h3 className="text-3xl font-extrabold text-slate-800">{medicines.length}</h3>
          </div>
        </div>

        <div 
          onClick={() => setActiveInventoryTab('SHORTAGE_BOOK')}
          className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 flex flex-col justify-between hover:shadow-md hover:border-red-200 transition-all cursor-pointer group relative overflow-hidden"
          title="Click to open Shortage Book"
        >
          <div className="absolute top-0 right-0 w-24 h-24 bg-red-50 rounded-bl-[2rem] -mr-8 -mt-8 transition-transform group-hover:scale-110 pointer-events-none"></div>
          <div className="p-3 bg-red-50 text-red-600 rounded-2xl group-hover:scale-110 transition-transform self-start relative z-10 shadow-sm border border-red-100">
            {lowStockCount > 0 && <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full animate-ping"></span>}
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="mt-6 relative z-10">
            <p className="text-sm font-bold text-slate-500 tracking-wide uppercase mb-1">Low / Out of Stock</p>
            <h3 className="text-3xl font-extrabold text-slate-800">{lowStockCount}</h3>
          </div>
        </div>

        <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 flex flex-col justify-between hover:shadow-md hover:border-amber-200 transition-all cursor-pointer group relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-amber-50 rounded-bl-[2rem] -mr-8 -mt-8 transition-transform group-hover:scale-110 pointer-events-none"></div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-2xl group-hover:scale-110 transition-transform self-start relative z-10 shadow-sm border border-amber-100">
            <Clock className="w-6 h-6" />
          </div>
          <div className="mt-6 relative z-10">
            <p className="text-sm font-bold text-slate-500 tracking-wide uppercase mb-1">Expiring Soon (30d)</p>
            <h3 className="text-3xl font-extrabold text-slate-800">{expiringSoonCount}</h3>
          </div>
        </div>

        <div className="bg-gradient-to-br from-pharmacy-50 to-emerald-50 p-6 rounded-[2rem] shadow-sm border border-pharmacy-200 flex flex-col justify-between hover:shadow-md transition-all cursor-pointer group relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-white/50 rounded-bl-[2rem] -mr-8 -mt-8 transition-transform group-hover:scale-110 pointer-events-none"></div>
          <div className="p-3 bg-white text-pharmacy-600 rounded-2xl group-hover:scale-110 transition-transform self-start relative z-10 shadow-sm border border-pharmacy-100">
            <TrendingUp className="w-6 h-6" />
          </div>
          <div className="mt-6 relative z-10">
            <p className="text-sm font-bold text-pharmacy-700 tracking-wide uppercase mb-1">Smart Reorder</p>
            <h3 className="text-3xl font-extrabold text-slate-800">{smartReorderCount} items</h3>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 text-red-600 rounded-lg text-sm border border-red-100">
          {error}
        </div>
      )}

      {/* Smart Data Table Section */}
      <div className="bg-white rounded-[2rem] shadow-sm border border-slate-200 overflow-hidden">
        
        {/* Table Header/Toolbar */}
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row justify-between gap-4 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row gap-3 flex-1">
            <div className="relative max-w-md w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input 
                type="text" 
                placeholder="Search by medicine, batch, category, or agency..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-pharmacy-500 focus:border-transparent transition-all shadow-sm"
              />
            </div>
            <div className="relative min-w-[200px]">
              <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={agencyFilter}
                onChange={(e) => setAgencyFilter(e.target.value)}
                aria-label="Filter by Distributor or Agency"
                className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-pharmacy-500 shadow-sm"
              >
                <option value="ALL">All Distributors / Agencies</option>
                {agencyFilterOptions.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
                <option value="UNASSIGNED">Unassigned Agency</option>
              </select>
            </div>
          </div>
          <div className="flex gap-2 items-center">
            {lowStockCount > 0 && (
              <span className="inline-flex items-center px-3 py-1 bg-red-50 text-red-700 rounded-full text-xs font-semibold border border-red-100 whitespace-nowrap">
                Needs Attention ({lowStockCount})
              </span>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto min-h-[300px]">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-500">
              <Loader2 className="w-8 h-8 animate-spin text-pharmacy-500 mb-4" />
              <p>Loading real-time inventory...</p>
            </div>
          ) : filteredMedicines.length === 0 ? (
            <div className="text-center py-20 text-slate-500">
              No medicines found matching your search.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500 font-bold">
                  <th className="px-6 py-4">Medicine Info</th>
                  <th className="px-4 py-4 whitespace-nowrap">Distributor / Agency</th>
                  <th className="px-6 py-4">Stock Level</th>
                  <th className="px-6 py-4">Batches</th>
                  <th className="px-6 py-4">Smart Suggestion</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedMedicines.map((item) => {
                  const isLowStock = item.currentStock <= item.minimumStock;
                  const isCriticalStock = item.currentStock <= (item.minimumStock / 2);
                  const isOverStocked = item.currentStock > (item.minimumStock * 3);
                  
                  const statusLabel = isCriticalStock ? 'Critical Stock' : 
                                      isLowStock ? 'Low Stock' : 
                                      isOverStocked ? 'Overstocked' : 'In Stock';
                                      
                  let suggestionText = "Sufficient stock. No action needed.";
                  let suggestionColor = "text-slate-500";
                  let iconColor = "text-slate-400";

                  if (isCriticalStock) {
                    suggestionText = `Critical! Reorder ${(item.minimumStock * 2) - item.currentStock} units ASAP`;
                    suggestionColor = "text-red-600 font-bold";
                    iconColor = "text-red-500";
                  } else if (isLowStock) {
                    suggestionText = `Low stock. Order ${(item.minimumStock * 2) - item.currentStock} units soon`;
                    suggestionColor = "text-pharmacy-700 font-semibold";
                    iconColor = "text-pharmacy-500";
                  } else if (isOverStocked) {
                    suggestionText = `Excess stock. Hold orders for now.`;
                    suggestionColor = "text-blue-600 font-medium";
                    iconColor = "text-blue-500";
                  }

                  let expiryStatus = "text-slate-600";
                  let expiryLabel = "N/A";
                  if (item.expiryDate) {
                    const expDate = new Date(item.expiryDate);
                    expiryLabel = expDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
                    if (expDate < today) {
                      expiryStatus = "text-red-600 font-bold";
                      suggestionText = "Medicine Expired! Remove from shelf immediately.";
                      suggestionColor = "text-red-600 font-bold";
                      iconColor = "text-red-600";
                    } else if (expDate <= thirtyDaysFromNow) {
                      expiryStatus = "text-amber-600 font-bold";
                      suggestionText = "Expiring soon. Put on clearance or return to supplier.";
                      suggestionColor = "text-amber-600 font-bold";
                      iconColor = "text-amber-500";
                    }
                  }

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0 overflow-hidden">
                            {item.imageUrl ? (
                              <img src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-5 h-5 text-slate-400" />
                            )}
                          </div>
                          <div>
                            <p className="font-bold text-slate-800">{item.name} {item.strength}</p>
                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                              <span className="text-xs text-slate-500">{item.category}</span>
                              {item.barcode && (
                                <span className="font-mono text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded inline-flex items-center gap-1">
                                  <Tag className="w-2.5 h-2.5 shrink-0" />
                                  <span>{item.barcode}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        {distributors.length > 0 ? (
                          <select
                            value={item.preferredDistributorId ? String(item.preferredDistributorId) : ''}
                            disabled={assigningAgencyMedId === item.id}
                            onChange={(e) => void handleQuickAssignDistributor(item, e.target.value)}
                            title={item.distributorName ? `Supplied by ${item.distributorName}` : 'Assign Distributor / Agency'}
                            className={`max-w-[195px] text-xs font-semibold rounded-lg px-2.5 py-1.5 border focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-colors cursor-pointer disabled:opacity-50 ${
                              item.distributorName || item.preferredDistributorId
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-slate-50 border-dashed border-slate-300 text-slate-500'
                            }`}
                          >
                            <option value="">
                              {item.distributorName && !item.preferredDistributorId ? item.distributorName : 'Assign Agency...'}
                            </option>
                            {distributors.map(d => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        ) : item.distributorName ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold whitespace-nowrap">
                            <Building2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>{item.distributorName}</span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400 italic">Not assigned</span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <span className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                            statusLabel === 'Low Stock' ? 'bg-amber-100 text-amber-700' :
                            statusLabel === 'Critical Stock' ? 'bg-red-100 text-red-700 animate-pulse' :
                            statusLabel === 'Overstocked' ? 'bg-blue-100 text-blue-700' :
                            'bg-emerald-100 text-emerald-700'
                          }`}>
                            {item.currentStock} Units
                          </span>
                          <span className="text-[10px] text-slate-400">Min: {item.minimumStock}</span>
                        </div>
                        {/* Visual Stock Bar */}
                        <div className="w-full bg-slate-100 h-1.5 rounded-full mt-2 overflow-hidden">
                          <div 
                            className={`h-full rounded-full ${
                              isCriticalStock ? 'bg-red-500' : 
                              isLowStock ? 'bg-amber-500' : 
                              isOverStocked ? 'bg-blue-500' : 
                              'bg-emerald-500'
                            }`} 
                            style={{ width: `${Math.min((item.currentStock / (item.minimumStock * 2)) * 100, 100)}%` }}
                          ></div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1">
                          <span className={`inline-flex items-center gap-1 text-xs font-semibold ${expiryStatus}`}>
                            Exp: {expiryLabel}
                          </span>
                          <span className="text-xs text-slate-500">
                            {item.batches?.filter(b => b.availableQuantity > 0).length || 0} Active Batches
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-start gap-2 max-w-[200px]">
                          <Sparkles className={`w-4 h-4 flex-shrink-0 mt-0.5 ${iconColor}`} />
                          <p className={`text-xs ${suggestionColor}`}>
                            {suggestionText}
                          </p>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2 flex-wrap">
                          {item.pendingOrderQty && item.pendingOrderQty > 0 ? (
                            <div className="inline-flex items-center gap-1.5">
                              <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold whitespace-nowrap">
                                Ordered ({item.pendingOrderQty}){item.pendingOrderDistributorName ? ` • ${item.pendingOrderDistributorName}` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => openReceiveModal(item)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap inline-flex items-center gap-1 shadow-sm transition-colors"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Receive
                              </button>
                            </div>
                          ) : item.expiryDate && new Date(item.expiryDate) < today && item.currentStock > 0 ? (
                            <button
                              type="button"
                              onClick={() => setActiveInventoryTab('EXPIRY_RETURNS')}
                              className="text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 font-semibold text-xs transition-colors flex items-center gap-1 whitespace-nowrap px-3 py-1.5 rounded-lg border border-rose-200"
                            >
                              Return Expired
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          ) : isLowStock ? (
                            <button 
                              onClick={() => openAutoOrderModal(item)}
                              className="text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 font-medium text-sm transition-colors flex items-center gap-1.5 group whitespace-nowrap px-3 py-1.5 rounded-lg border border-emerald-200 shadow-sm"
                            >
                              Auto-Order
                              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                            </button>
                          ) : null}
                          <button 
                            onClick={() => setViewBatchesMed(item)}
                            className="text-pharmacy-600 hover:text-pharmacy-900 font-medium text-sm transition-colors bg-pharmacy-50 hover:bg-pharmacy-100 px-3 py-1.5 rounded-lg"
                          >
                            Batches
                          </button>
                          <button 
                            onClick={() => {
                              setSelectedMedicine(item);
                              setIsAddModalOpen(true);
                            }}
                            className="text-slate-600 hover:text-slate-900 font-medium text-sm transition-colors bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg"
                          >
                            Manage
                          </button>
                          <button
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteConfirmMed(item);
                            }}
                            className="text-red-500 hover:text-red-700 p-1.5 transition-colors"
                            title="Delete Medicine"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <PaginationBar
          totalItems={filteredMedicines.length}
          currentPage={medPage}
          pageSize={MED_PAGE_SIZE}
          onPageChange={setMedPage}
          itemLabel="medicines"
        />
      </div>
        </>
      )}
      
      {isAddModalOpen && (
        <MedicineForm 
          medicine={selectedMedicine}
          existingMedicines={medicines}
          onClose={() => { setIsAddModalOpen(false); setSelectedMedicine(null); }} 
          onSave={handleSaveMedicine} 
        />
      )}

      {autoOrderConfirmMed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-500/75 backdrop-blur-sm transition-all" onClick={() => setAutoOrderConfirmMed(null)}>
          <div className="bg-white rounded-[2rem] shadow-xl max-w-md w-full" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center justify-center w-12 h-12 rounded-full bg-pharmacy-100 text-pharmacy-600 mb-4">
                <Sparkles className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-2">Confirm Auto-Order</h3>
              <p className="text-sm text-slate-500 mb-4">
                You are about to place a smart purchase order to refill <span className="font-semibold text-slate-800">{autoOrderConfirmMed.name}</span>.
              </p>
              
              <div className="bg-slate-50 border border-slate-100 rounded-xl p-4 mb-4 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Current Stock:</span>
                  <span className="font-semibold text-red-600">{autoOrderConfirmMed.currentStock} Units</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-500">Order Quantity:</span>
                  <input
                    type="number"
                    min="1"
                    value={orderQtyInput}
                    onChange={(e) => setOrderQtyInput(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-24 px-2.5 py-1 border border-slate-300 rounded-lg text-right font-bold text-emerald-700 bg-white focus:outline-none focus:ring-2 focus:ring-pharmacy-500"
                  />
                </div>
              </div>

              {distributors.length > 0 && (
                <div className="mb-6">
                  <label className="block text-sm font-medium text-slate-700 mb-2">Select Supplier / Distributor</label>
                  <div className="relative">
                    <div 
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white cursor-pointer flex justify-between items-center"
                      onClick={() => setDistributorDropdownOpen(!distributorDropdownOpen)}
                    >
                      <span className={selectedDistributorId === '' ? 'text-slate-500' : 'text-slate-800'}>
                        {selectedDistributorId === '' 
                          ? '-- Do not send message (Internal update only) --' 
                          : distributors.find(d => d.id === selectedDistributorId)?.name + (distributors.find(d => d.id === selectedDistributorId)?.whatsappNumber ? ' (WhatsApp)' : distributors.find(d => d.id === selectedDistributorId)?.email ? ' (Email)' : '')}
                      </span>
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    </div>
                    {distributorDropdownOpen && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setDistributorDropdownOpen(false)}></div>
                        <div className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-60 overflow-y-auto py-1">
                          <div 
                            className={`px-4 py-2.5 text-sm cursor-pointer hover:bg-pharmacy-50 transition-colors ${selectedDistributorId === '' ? 'bg-pharmacy-50 text-pharmacy-700 font-bold' : 'text-slate-600'}`}
                            onClick={() => {
                              setSelectedDistributorId('');
                              setDistributorDropdownOpen(false);
                            }}
                          >
                            -- Do not send message (Internal update only) --
                          </div>
                          {distributors.map(d => (
                            <div 
                              key={d.id}
                              className={`px-4 py-2.5 text-sm cursor-pointer hover:bg-pharmacy-50 transition-colors ${selectedDistributorId === d.id ? 'bg-pharmacy-50 text-pharmacy-700 font-bold' : 'text-slate-700'}`}
                              onClick={() => {
                                setSelectedDistributorId(d.id);
                                setDistributorDropdownOpen(false);
                              }}
                            >
                              {d.name} <span className="text-slate-400 text-xs ml-1">{d.whatsappNumber ? '(WhatsApp)' : d.email ? '(Email)' : ''}</span>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
              
              {otherSameAgencyLowStock.length > 0 && (
                <div className="mb-5 border border-emerald-200 bg-emerald-50/40 rounded-xl p-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-extrabold text-emerald-900">
                      Combine Low-Stock Items from Same Agency ({otherSameAgencyLowStock.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const allChecked = otherSameAgencyLowStock.every(m => extraOrderItems[m.id]?.selected);
                        if (allChecked) {
                          setExtraOrderItems({});
                        } else {
                          const next: Record<string, { selected: boolean; qty: number }> = {};
                          otherSameAgencyLowStock.forEach(m => {
                            const sugg = Math.max(10, (m.minimumStock || 10) * 2 - (m.currentStock || 0));
                            next[m.id] = { selected: true, qty: extraOrderItems[m.id]?.qty || sugg };
                          });
                          setExtraOrderItems(next);
                        }
                      }}
                      className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 underline"
                    >
                      {otherSameAgencyLowStock.every(m => extraOrderItems[m.id]?.selected) ? 'Clear All' : 'Select All'}
                    </button>
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {otherSameAgencyLowStock.map(m => {
                      const defaultQty = Math.max(10, (m.minimumStock || 10) * 2 - (m.currentStock || 0));
                      const state = extraOrderItems[m.id] || { selected: false, qty: defaultQty };
                      return (
                        <div
                          key={m.id}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                            state.selected ? 'bg-white border-emerald-300' : 'bg-white/60 border-slate-200'
                          }`}
                        >
                          <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                            <input
                              type="checkbox"
                              checked={state.selected}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setExtraOrderItems(prev => ({
                                  ...prev,
                                  [m.id]: { selected: checked, qty: prev[m.id]?.qty || defaultQty },
                                }));
                              }}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className="truncate font-semibold text-slate-800">{m.name}</span>
                            <span className="text-[10px] text-rose-600 font-bold whitespace-nowrap">({m.currentStock || 0})</span>
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={state.qty}
                            onChange={(e) => {
                              const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                              setExtraOrderItems(prev => ({
                                ...prev,
                                [m.id]: { selected: true, qty: val },
                              }));
                            }}
                            className="w-16 px-2 py-0.5 border border-slate-300 rounded text-right font-bold text-emerald-700 bg-white text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <p className="text-xs text-slate-500 text-center mb-5">
                This generates a formal Purchase Order PDF for the agency and marks selected items as <b>Pending Delivery</b>. Counter stock increases only after delivery arrives.
              </p>

              <div className="flex gap-2.5">
                <button 
                  type="button"
                  onClick={() => setAutoOrderConfirmMed(null)}
                  disabled={placingOrder || savingPoPdf}
                  className="px-3.5 py-2 bg-white border border-slate-200 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveAutoOrderPoPdf()}
                  disabled={placingOrder || savingPoPdf}
                  className="px-3.5 py-2 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-lg text-sm font-semibold hover:bg-indigo-100 transition-colors disabled:opacity-60 whitespace-nowrap"
                >
                  {savingPoPdf ? 'Saving...' : 'Save PO PDF'}
                </button>
                <button 
                  type="button"
                  onClick={() => void handleAutoOrder()}
                  disabled={placingOrder || savingPoPdf}
                  className="flex-1 px-4 py-2 bg-pharmacy-600 text-white rounded-lg text-sm font-semibold hover:bg-pharmacy-700 transition-colors shadow-sm disabled:opacity-60 whitespace-nowrap"
                >
                  {placingOrder
                    ? 'Sending PO...'
                    : selectedDistributorId !== ''
                      ? `Send PO PDF (${1 + Object.values(extraOrderItems).filter(v => v.selected).length})`
                      : 'Confirm Order'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {receiveModalMed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" onClick={() => !receivingOrder && setReceiveModalMed(null)}>
          <form onSubmit={handleConfirmReceiveOrder} className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold">Receive Delivered Stock</h3>
                <p className="text-xs text-emerald-100">{receiveModalMed.name}</p>
              </div>
              <button type="button" onClick={() => !receivingOrder && setReceiveModalMed(null)} className="text-white/80 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Qty Delivered *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={receiveQtyInput}
                    onChange={(e) => setReceiveQtyInput(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Batch No (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. B-104"
                    value={receiveBatchInput}
                    onChange={(e) => setReceiveBatchInput(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Expiry Month / Year (Optional)</label>
                <CustomDatePicker
                  value={receiveExpiryInput}
                  onChange={setReceiveExpiryInput}
                  mode="expiry"
                  placeholder="MM/YYYY"
                />
              </div>
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setReceiveModalMed(null);
                    navigate('/purchases');
                  }}
                  className="text-xs font-bold text-indigo-600 hover:text-indigo-800 underline"
                >
                  Received full GST Bill? Open Purchases
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={receivingOrder}
                    onClick={() => setReceiveModalMed(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={receivingOrder}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm disabled:opacity-60"
                  >
                    {receivingOrder ? 'Adding...' : 'Add to Stock'}
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>
      )}

      {deleteConfirmMed && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-500/75 backdrop-blur-sm transition-all"
          onClick={() => {
            if (!deleting) {
              setDeleteError(null);
              setDeleteConfirmMed(null);
            }
          }}
        >
          <div className="bg-white rounded-[2rem] shadow-xl max-w-sm w-full overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-6 text-center">
              <div className="mx-auto flex items-center justify-center w-12 h-12 rounded-full bg-red-100 text-red-600 mb-4">
                <Trash2 className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-2">Delete Medicine?</h3>
              <p className="text-sm text-slate-500 mb-5">
                Are you sure you want to delete <span className="font-semibold text-slate-800">{deleteConfirmMed.name}</span> from your inventory? This action cannot be undone.
              </p>

              {deleteError && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-left text-xs font-medium text-red-700">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{deleteError}</span>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteConfirmMed(null);
                  }}
                  className="flex-1 px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-lg font-medium hover:bg-slate-50 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDeleteMedicine}
                  className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 transition-colors shadow-sm disabled:opacity-60 inline-flex items-center justify-center gap-2"
                >
                  {deleting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Deleting...</span>
                    </>
                  ) : (
                    <span>Delete</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {viewBatchesMed && (
        <MedicineBatchesModal
          medicine={viewBatchesMed}
          pharmacyName={pharmacy?.name || 'DavaSetu Pharmacy'}
          isOpen={!!viewBatchesMed}
          onClose={() => setViewBatchesMed(null)}
          onUpdate={loadInitialData}
        />
      )}
      
    </div>
  );
}
