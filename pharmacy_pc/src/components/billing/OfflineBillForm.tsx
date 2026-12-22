import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Plus, Trash2, Loader2, Store, IndianRupee, Sparkles, ScanLine, X, FileImage, FileText, Barcode, CheckCircle, AlertTriangle, Search, Smartphone } from 'lucide-react';
import { BillingService } from '../../services/billingService';
import { getPharmacyId } from '../../config/development';
import { Bill } from '../../types/billing';
import ReceiptAnimation from './ReceiptAnimation';
import { Medicine } from '../../types/medicine';
import { fetchMedicines, lookupMedicineByBarcode } from '../../services/medicineService';
import MedicineSearchDropdown from '../ui/MedicineSearchDropdown';
import { AudioAlert } from '../../utils/audioAlertService';
import { io } from 'socket.io-client';
import { offlineSyncService } from '../../services/offlineSyncService';
import { isScheduleH1MedicineName } from '../../services/scheduleH1Service';
import { ALLOWED_GST_RATES, DEFAULT_GST_RATE, normalizeGstRate } from '../../utils/gstUtils';
import { getMedicineBillingMeta, toSafeNum } from '../../utils/medicineDisplayUtils';

interface Props {
  onSuccess: () => void;
  catalogRefreshKey?: number;
}

export default function OfflineBillForm({ onSuccess, catalogRefreshKey = 0 }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdBill, setCreatedBill] = useState<Bill | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [items, setItems] = useState<Array<{ 
    medicineId?: string | number;
    barcode?: string;
    medicineName: string; 
    quantity: number; 
    unitPrice: number; 
    hsnCode: string; 
    gstRate: number;
    isLooseTablet?: boolean;
    stripPrice?: number;
    packCount?: number;
  }>>([]);
  const [discount, setDiscount] = useState(0);
  const [isMrpInclusive, setIsMrpInclusive] = useState(true);
  const [paymentMode, setPaymentMode] = useState('CASH');
  const [catalogue, setCatalogue] = useState<Medicine[]>([]);
  const [scanStep, setScanStep] = useState(0); // 0: upload, 1: scanning, 2: success
  const [extractedCount, setExtractedCount] = useState(0);
  const [orderNote, setOrderNote] = useState('');
  const [showAiModal, setShowAiModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const posFormRef = useRef<HTMLFormElement>(null);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeStatus, setBarcodeStatus] = useState<{ type: 'success' | 'error' | 'idle'; message: string } | null>(null);
  const [expandedSubIndex, setExpandedSubIndex] = useState<number | null>(null);
  const [stockConfirmNeeded, setStockConfirmNeeded] = useState<string | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setStockConfirmNeeded(null);
  }, [items]);

  // Real-Time Mobile Barcode Scanner Alert
  const [mobileScanAlert, setMobileScanAlert] = useState<{
    medicineName: string;
    quantity: number;
    unitPrice: number;
    scannedBy: string;
  } | null>(null);
  const processedScanIdsRef = useRef<Set<string>>(new Set());

  const catalogueRef = useRef<Medicine[]>([]);
  catalogueRef.current = catalogue;

  const handleIncomingMobileScan = useCallback((scanItem: any) => {
    if (!scanItem || !scanItem.medicineName) return;

    const scannedName = scanItem.medicineName.trim();
    const scannedBarcode = scanItem.barcode ? String(scanItem.barcode).trim() : '';

    // Check catalog to enrich price if 0 or missing
    const catMatch = catalogueRef.current.find(m => 
      (scannedBarcode && m.barcode && m.barcode.toLowerCase() === scannedBarcode.toLowerCase()) ||
      (m.name && m.name.toLowerCase() === scannedName.toLowerCase())
    );

    const strengthStr = scanItem.strength ? String(scanItem.strength).trim() : (catMatch?.strength ? String(catMatch.strength).trim() : '');
    const formattedName = (strengthStr && !scannedName.toLowerCase().includes(strengthStr.toLowerCase()))
      ? `${scannedName} ${strengthStr}`
      : scannedName;

    const effectivePrice = Number(scanItem.unitPrice) > 0 
      ? Number(scanItem.unitPrice) 
      : (catMatch?.sellingPrice || catMatch?.mrp || 0);
    const effectiveHsn = scanItem.hsnCode || catMatch?.hsnCode || '30049099';
    const effectiveGst = normalizeGstRate(scanItem.gstRate !== undefined ? scanItem.gstRate : catMatch?.gstRate);

    AudioAlert.playBarcodeBeep();
    setMobileScanAlert({
      medicineName: formattedName,
      quantity: scanItem.quantity || 1,
      unitPrice: effectivePrice,
      scannedBy: scanItem.scannedBy || 'Mobile Staff/Owner'
    });
    setTimeout(() => setMobileScanAlert(null), 4500);

    setItems(prevItems => {
      // Check if this item already exists in the cart
      const existingIdx = prevItems.findIndex(it => {
        const itemLower = it.medicineName.trim().toLowerCase();
        return itemLower === formattedName.toLowerCase() || itemLower === scannedName.toLowerCase() || (scannedBarcode && it.barcode === scannedBarcode);
      });

      if (existingIdx !== -1) {
        const updated = [...prevItems];
        updated[existingIdx].quantity += (scanItem.quantity || 1);
        if (effectivePrice > 0 && (!updated[existingIdx].unitPrice || updated[existingIdx].unitPrice === 0)) {
          updated[existingIdx].unitPrice = effectivePrice;
        }
        return updated;
      }

      const newItem = {
        medicineId: catMatch?.id,
        barcode: scannedBarcode || catMatch?.barcode,
        medicineName: formattedName,
        quantity: scanItem.quantity || 1,
        unitPrice: effectivePrice,
        hsnCode: effectiveHsn,
        gstRate: effectiveGst
      };

      // If the only item in the cart is the empty placeholder row, replace it
      if (prevItems.length === 1 && !prevItems[0].medicineName.trim()) {
        return [newItem];
      }

      return [...prevItems, newItem];
    });
  }, []);

  const loadCatalogue = useCallback(async () => {
    try {
      const data = await fetchMedicines();
      setCatalogue(data);
      catalogueRef.current = data;
      offlineSyncService.cacheCatalog(data);
    } catch (err) {
      console.warn('Network offline or medicine fetch failed, loading from local offline cache:', err);
      const cached = offlineSyncService.getCachedCatalog();
      if (cached && cached.length > 0) {
        setCatalogue(cached);
        catalogueRef.current = cached;
      }
    }
  }, []);

  useEffect(() => {
    loadCatalogue();
  }, [loadCatalogue, catalogRefreshKey]);

  useEffect(() => {
    // Setup live socket connection to listen for mobile scans (authenticated & store-isolated)
    const pharmacyId = getPharmacyId();
    const token = localStorage.getItem('token');
    if (!pharmacyId || !token) return;

    const socketUrl = import.meta.env.VITE_SOCKET_URL || 'https://pharmacy-backend-e210.onrender.com';
    const socket = io(socketUrl, {
      auth: { token },
      transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
      socket.emit('join_pharmacy', String(pharmacyId));
    });

    socket.on('mobile_item_scanned', (scanItem: any) => {
      if (scanItem && scanItem.medicineName) {
        if (scanItem.id) {
          if (processedScanIdsRef.current.has(scanItem.id)) return;
          processedScanIdsRef.current.add(scanItem.id);
        }
        handleIncomingMobileScan(scanItem);
      }
    });

    // Secondary resilient polling fallback every 6s when tab is visible (Socket.io handles instant live scans)
    const pollPendingScans = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const allPending = await BillingService.getPendingLiveScans(pharmacyId);

        if (allPending && allPending.length > 0) {
          for (const scan of allPending) {
            if (scan && scan.id && !processedScanIdsRef.current.has(scan.id)) {
              processedScanIdsRef.current.add(scan.id);
              handleIncomingMobileScan(scan);
              BillingService.acknowledgeLiveScan(scan.pharmacyId || pharmacyId, scan.id);
            }
          }
        }
      } catch (e) {
        // Silent background sync
      }
    };

    const intervalId = setInterval(pollPendingScans, 6000);
    pollPendingScans();

    return () => {
      socket.disconnect();
      clearInterval(intervalId);
    };
  }, [handleIncomingMobileScan]);

  const addMedicineToCart = (match: Medicine) => {
    const pack = parsePackCount(match.packSize);
    const meta = getMedicineBillingMeta(match);
    const price = meta.sellingPrice;

    AudioAlert.playBarcodeBeep();
    setBarcodeStatus({
      type: 'success',
      message: `✓ Added: ${match.name} (₹${price.toFixed(2)})`
    });
    setTimeout(() => setBarcodeStatus(null), 3000);

    setItems(prev => {
      const existingIdx = prev.findIndex(it => it.medicineName.toLowerCase() === match.name.toLowerCase());
      if (existingIdx !== -1) {
        const updated = [...prev];
        updated[existingIdx] = { ...updated[existingIdx], quantity: updated[existingIdx].quantity + 1 };
        return updated;
      }
      const nextItem = {
        medicineId: match.id,
        barcode: match.barcode,
        medicineName: match.name,
        quantity: 1,
        unitPrice: price,
        stripPrice: price,
        packCount: pack,
        isLooseTablet: false,
        hsnCode: match.hsnCode || '',
        gstRate: normalizeGstRate(match.gstRate),
      };
      if (prev.length === 1 && !prev[0].medicineName.trim()) {
        return [nextItem];
      }
      return [...prev, nextItem];
    });
  };

  const handleBarcodeScan = (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;

    const lowerCode = code.toLowerCase();
    // Search medicine by barcode, SKU, ID, batch number, or name (exact or substring)
    const match = catalogue.find(m =>
      (m.barcode && m.barcode.toLowerCase() === lowerCode) ||
      (m.sku && m.sku.toLowerCase() === lowerCode) ||
      (m.id && m.id.toString() === code) ||
      (m.batches && m.batches.some(b => b.batchNumber.toLowerCase() === lowerCode)) ||
      (m.name.toLowerCase() === lowerCode)
    ) || catalogue.find(m =>
      m.name.toLowerCase().includes(lowerCode) ||
      (m.genericName && m.genericName.toLowerCase().includes(lowerCode))
    );

    if (match) {
      addMedicineToCart(match);
    } else {
      AudioAlert.playBarcodeBeep();
      setBarcodeStatus({ 
        type: 'idle', 
        message: `Looking up barcode "${code}"...` 
      });

      lookupMedicineByBarcode(code).then(res => {
        const auto = res?.medicine;
        if (!auto?.name) {
          setBarcodeStatus({
            type: 'error',
            message: `Barcode "${code}" not found in catalogue — enter medicine & price manually.`
          });
          setTimeout(() => setBarcodeStatus(null), 4000);
          return;
        }
        const name = auto.name;
        const price = Number(auto.sellingPrice || auto.mrp || 0);
        const hsn = auto.hsnCode || '30049099';
        const gst = normalizeGstRate(auto.gstRate);

        setBarcodeStatus({ 
          type: 'success', 
          message: `✓ Auto-added: ${name}${price > 0 ? ` (₹${price})` : ''}` 
        });
        setTimeout(() => setBarcodeStatus(null), 3000);

        setItems(prev => {
          const nextItem = { medicineId: auto.id, barcode: auto.barcode || code, medicineName: name, quantity: 1, unitPrice: price, hsnCode: hsn, gstRate: gst };
          if (prev.length === 1 && !prev[0].medicineName.trim()) {
            return [nextItem];
          }
          return [...prev, nextItem];
        });
      }).catch(() => {
        setBarcodeStatus({
          type: 'error',
          message: `Could not look up barcode "${code}" — please add item manually.`
        });
        setTimeout(() => setBarcodeStatus(null), 4000);
      });
    }

    setBarcodeInput('');
    if (barcodeInputRef.current) {
      barcodeInputRef.current.focus();
    }
  };

  // Global listener for USB Barcode Scanners (rapid keyboard stroke sequence ending with Enter)
  useEffect(() => {
    let keyBuffer = '';
    let lastKeyTime = Date.now();

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Don't capture if user is actively typing in a standard text field (except barcode field)
      if (showAiModal || createdBill) return;

      // 100% Keyboard POS Counter Shortcuts
      if (e.key === 'F2' || e.code === 'F2') {
        e.preventDefault();
        focusScanInput();
        return;
      }
      if (e.key === 'F4' || e.code === 'F4') {
        e.preventDefault();
        handleAddItem();
        return;
      }
      if (e.key === 'F9' || e.code === 'F9' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
        e.preventDefault();
        triggerSubmitBill();
        return;
      }

      const activeEl = document.activeElement;
      if (activeEl && activeEl !== barcodeInputRef.current && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        return;
      }

      const now = Date.now();
      // Scanners type very quickly (< 60ms between chars)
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

    window.addEventListener('keydown', handleGlobalKeyDown, true);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown, true);
  }, [catalogue, showAiModal, createdBill, loading, items.length]);

  const focusScanInput = () => {
    barcodeInputRef.current?.focus();
    barcodeInputRef.current?.select();
  };

  const triggerSubmitBill = () => {
    if (loading || createdBill) return;
    if (items.length === 0 || items.every(item => !item.medicineName.trim())) {
      setError('Billing cart is empty. Please add or scan at least one medicine before generating bill.');
      return;
    }
    posFormRef.current?.requestSubmit();
  };

  const handleAddItem = () => {
    setItems(prev => [...prev, { medicineName: '', quantity: 1, unitPrice: 0, hsnCode: '', gstRate: DEFAULT_GST_RATE }]);
    setTimeout(() => {
      const inputs = document.querySelectorAll<HTMLInputElement>('input[placeholder="Medicine / Product Name"]');
      const last = inputs[inputs.length - 1];
      if (last) last.focus();
    }, 40);
  };

  const handleRemoveItem = (index: number) => {
    setItems(prev => prev.filter((_, i) => i !== index));
  };

  const handleClearCart = () => {
    setItems([]);
  };

  const parsePackCount = (packSize?: string | number): number => {
    if (!packSize) return 10;
    const match = String(packSize).match(/\b(\d+)\b/);
    return match ? (parseInt(match[1], 10) || 10) : 10;
  };

  const handleToggleLooseTablet = (index: number) => {
    const newItems = [...items];
    const it = newItems[index];
    if (!it) return;
    const isLoose = !it.isLooseTablet;
    const pack = Math.max(1, toSafeNum(it.packCount, 10));
    const currentPrice = toSafeNum(it.unitPrice, 0);
    const rawStrip = it.stripPrice !== undefined && it.stripPrice !== null ? toSafeNum(it.stripPrice, 0) : null;
    const stripPrice = rawStrip !== null && rawStrip > 0
      ? rawStrip
      : (it.isLooseTablet ? Number((currentPrice * pack).toFixed(2)) : currentPrice);

    it.isLooseTablet = isLoose;
    it.stripPrice = stripPrice;
    it.packCount = pack;
    if (isLoose) {
      it.unitPrice = Number((stripPrice / pack).toFixed(2));
    } else {
      it.unitPrice = stripPrice;
    }
    setItems(newItems);
  };

  const handleItemChange = (index: number, field: string, value: string | number, selectedMedicine?: Medicine) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    
    // Auto-fill if medicine object is provided directly from the dropdown
    if (selectedMedicine) {
      const pack = parsePackCount(selectedMedicine.packSize);
      const price = getMedicineBillingMeta(selectedMedicine).sellingPrice;
      newItems[index].medicineId = selectedMedicine.id;
      newItems[index].barcode = selectedMedicine.barcode;
      newItems[index].unitPrice = price;
      newItems[index].stripPrice = price;
      newItems[index].packCount = pack;
      newItems[index].isLooseTablet = false;
      newItems[index].hsnCode = selectedMedicine.hsnCode || '';
      newItems[index].gstRate = normalizeGstRate(selectedMedicine.gstRate);
    } else if (field === 'medicineName' && typeof value === 'string') {
      // Fallback exact match if typed manually without selecting
      const match = catalogue.find(m => m.name.toLowerCase() === value.toLowerCase());
      if (match) {
        const pack = parsePackCount(match.packSize);
        const price = getMedicineBillingMeta(match).sellingPrice;
        newItems[index].medicineId = match.id;
        newItems[index].barcode = match.barcode;
        newItems[index].unitPrice = price;
        newItems[index].stripPrice = price;
        newItems[index].packCount = pack;
        newItems[index].isLooseTablet = false;
        newItems[index].hsnCode = match.hsnCode || '';
        newItems[index].gstRate = normalizeGstRate(match.gstRate);
      }
    }
    
    setItems(newItems);
  };

  let subtotal = 0;
  let totalTaxableAmount = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalGst = 0;

  items.forEach(item => {
    subtotal += item.quantity * item.unitPrice;
  });

  const discountRatio = subtotal > 0 ? discount / subtotal : 0;

  const calculatedItems = items.map(item => {
    const lineAmount = item.quantity * item.unitPrice;
    const itemDiscount = lineAmount * discountRatio;
    const netAmount = Math.max(0, lineAmount - itemDiscount);
    const gstRate = item.gstRate || 0;

    // Retail Pharmacy Standard (MRP Inclusive): extract GST from MRP; Exclusive: add GST on top
    const taxableAmount = isMrpInclusive
      ? (gstRate > 0 ? netAmount / (1 + gstRate / 100) : netAmount)
      : netAmount;
    const itemGst = isMrpInclusive
      ? Math.max(0, netAmount - taxableAmount)
      : taxableAmount * (gstRate / 100);
    const cgst = itemGst / 2;
    const sgst = itemGst / 2;
    
    totalTaxableAmount += taxableAmount;
    totalCgst += cgst;
    totalSgst += sgst;
    totalGst += (cgst + sgst);

    const displayName = item.isLooseTablet 
      ? `${item.medicineName} (Loose ${item.quantity} Tab${item.quantity > 1 ? 's' : ''})`
      : item.medicineName;

    return {
      ...item,
      medicineName: displayName,
      taxableAmount,
      cgst,
      sgst,
      igst: 0
    };
  });

  const total = totalTaxableAmount + totalGst;

  const resetForm = () => {
    setCustomerName('');
    setCustomerPhone('');
    setDoctorName('');
    setItems([]);
    setDiscount(0);
    setCreatedBill(null);
    setLoading(false);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setScanStep(1);
      setError(null);
      
      const data = await BillingService.scanPrescription(file);
      
      setScanStep(2);
      
      setTimeout(() => {
        if (data.patient_name) {
          setCustomerName(data.patient_name);
        }
        
        if (data.items && data.items.length > 0) {
          const newItems = data.items.map((item: any) => {
            const rawName = (item.medicineName || '').trim().toLowerCase();
            const match = rawName ? catalogue.find(m => m.name.toLowerCase().includes(rawName)) : undefined;
            return {
              medicineId: match?.id,
              barcode: match?.barcode,
              medicineName: match ? match.name : (item.medicineName || ''),
              quantity: item.quantity || 1,
              unitPrice: match?.sellingPrice || 0,
              hsnCode: match?.hsnCode || '',
              gstRate: normalizeGstRate(match?.gstRate)
            };
          });
          setExtractedCount(newItems.length);
          setItems(newItems);
        } else {
          setExtractedCount(0);
        }
        
        setShowAiModal(false);
        setScanStep(0);
      }, 1500);

    } catch (err: any) {
      setScanStep(0);
      setShowAiModal(false);
      setError(err.message || 'Failed to scan prescription');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCustomerName = customerName.trim() || 'Walk-in Customer';
    if (items.length === 0 || items.every(item => !item.medicineName.trim())) {
      setError('Billing cart is empty. Please add or scan at least one medicine before generating bill.');
      return;
    }
    if (items.some(item => !item.medicineName.trim() || item.quantity <= 0 || item.unitPrice < 0)) {
      setError('Please fill all item details correctly. Quantity must be > 0 and price >= 0.');
      return;
    }

    // Hard safety block: prevent accidentally selling expired medicines
    for (const item of items) {
      const trimmed = item.medicineName.trim().toLowerCase();
      const matched =
        (item.medicineId !== undefined && item.medicineId !== null && item.medicineId !== ''
          ? catalogue.find(m => String(m.id) === String(item.medicineId))
          : undefined) ||
        catalogue.find(m => m.name.trim().toLowerCase() === trimmed);
      if (matched) {
        const meta = getMedicineBillingMeta(matched);
        if (meta.expiryStatus === 'EXPIRED') {
          setError(`Cannot sell expired medicine: "${matched.name}" (Expired ${meta.expiryLabel}). Remove it from cart or update batch expiry first.`);
          return;
        }
      }
    }

    // Low / Out-of-stock inline confirmation guard (prevents accidental 0-stock billing)
    const lowStockIssues: string[] = [];
    for (const item of items) {
      const trimmed = item.medicineName.trim().toLowerCase();
      const matched =
        (item.medicineId !== undefined && item.medicineId !== null && item.medicineId !== ''
          ? catalogue.find(m => String(m.id) === String(item.medicineId))
          : undefined) ||
        catalogue.find(m => m.name.trim().toLowerCase() === trimmed);
      if (matched) {
        const avail = Number(matched.currentStock ?? matched.stock ?? 0);
        if (!item.isLooseTablet && avail < item.quantity) {
          lowStockIssues.push(`${matched.name} (Stock: ${avail}, Billing: ${item.quantity})`);
        }
      }
    }
    if (lowStockIssues.length > 0 && !stockConfirmNeeded) {
      setStockConfirmNeeded(`Insufficient counter stock for: ${lowStockIssues.join(', ')}. Click "Complete Billing" again to bill anyway.`);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setStockConfirmNeeded(null);

      const newBill = await BillingService.createBill({
        pharmacyId: getPharmacyId(),
        customerName: resolvedCustomerName,
        customerPhone,
        doctorName: doctorName.trim() || undefined,
        billType: 'OFFLINE',
        paymentMode,
        paymentStatus: paymentMode === 'CREDIT' || paymentMode === 'UDHAR' ? 'UNPAID' : 'PAID',
        subtotal,
        discount,
        total,
        totalTaxableAmount,
        totalCgst,
        totalSgst,
        totalIgst: 0,
        totalGst,
        items: calculatedItems
      });

      setCreatedBill(newBill);
      loadCatalogue();
    } catch (err: any) {
      setError(err.message || 'Failed to create bill');
    } finally {
      setLoading(false);
    }
  };

  if (createdBill) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-8 min-h-[400px] flex items-center justify-center">
        <ReceiptAnimation 
          bill={createdBill} 
          onClose={() => {
            resetForm();
            loadCatalogue();
            onSuccess();
          }} 

        />
      </div>
    );
  }

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm flex flex-col relative overflow-hidden">
      {/* Compact Header Strip */}
      <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 leading-tight">Point of Sale (POS)</h2>
            <p className="text-[11px] text-slate-500 font-medium">Fast barcode scan, cart entry &amp; instant checkout</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-bold">
            <button
              type="button"
              onClick={focusScanInput}
              title="Focus Scan SKU / Medicine Search (F2)"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full hover:bg-white hover:text-emerald-700 transition-colors cursor-pointer"
            >
              <kbd className="px-1 py-0.5 bg-white border border-slate-300 rounded text-[10px]">F2</kbd>
              <span>Scan</span>
            </button>
            <span className="text-slate-300">•</span>
            <button
              type="button"
              onClick={handleAddItem}
              title="Add new medicine row (F4)"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full hover:bg-white hover:text-emerald-700 transition-colors cursor-pointer"
            >
              <kbd className="px-1 py-0.5 bg-white border border-slate-300 rounded text-[10px]">F4</kbd>
              <span>+Row</span>
            </button>
            <span className="text-slate-300">•</span>
            <button
              type="button"
              onClick={triggerSubmitBill}
              title="Complete & Save Bill (F9 or Ctrl+Enter)"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full hover:bg-white hover:text-emerald-700 transition-colors cursor-pointer"
            >
              <kbd className="px-1 py-0.5 bg-white border border-slate-300 rounded text-[10px]">F9</kbd>
              <span>/</span>
              <kbd className="px-1 py-0.5 bg-white border border-slate-300 rounded text-[10px]">Ctrl+Enter</kbd>
              <span>Bill</span>
            </button>
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
            <span>Mobile Scanner Live Sync ON</span>
          </div>
          <span className="bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider">
            Walk-in
          </span>
        </div>
      </div>

      <form ref={posFormRef} onSubmit={handleSubmit} className="p-5">
        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center">
            <div className="w-2 h-2 rounded-full bg-red-500 mr-2 shrink-0"></div>
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT 8 COLS: Customer Strip + Barcode Scanner + Cart Items */}
          <div className="lg:col-span-8 space-y-4">
            {/* Compact Customer Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Customer Name</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Enter Customer Name"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-colors text-sm font-medium placeholder-slate-400"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Phone Number (Optional)</label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-colors text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1 flex items-center justify-between">
                  <span>Doctor Name</span>
                  <span className="text-[10px] text-blue-600 bg-blue-50 px-1.5 py-0.2 rounded font-bold border border-blue-200">
                    Schedule H/H1
                  </span>
                </label>
                <input
                  type="text"
                  value={doctorName}
                  onChange={(e) => setDoctorName(e.target.value)}
                  placeholder="e.g. Dr. K. P. Sharma"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-colors text-sm"
                />
                {items.some(it => {
                  const matched = catalogue.find(m => m.name.toLowerCase() === it.medicineName.trim().toLowerCase());
                  return isScheduleH1MedicineName(it.medicineName, matched?.genericName);
                }) && !doctorName.trim() && (
                  <p className="text-[11px] text-amber-600 font-bold mt-1">
                    Required for Schedule H1 statutory register.
                  </p>
                )}
              </div>
            </div>

            {/* Slim Barcode & SKU Quick Scan Bar */}
            <div className="p-3 bg-gradient-to-r from-emerald-50/90 via-teal-50/70 to-slate-50 border border-emerald-200/80 rounded-2xl">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 shrink-0 pl-1">
                  <Barcode className="w-4 h-4 text-emerald-600" />
                  <span>Scan SKU:</span>
                </div>
                <div className="flex-1 relative">
                  <MedicineSearchDropdown
                    catalogue={catalogue}
                    value={barcodeInput}
                    inputRef={barcodeInputRef}
                    required={false}
                    showLeftIcon={false}
                    allowCustomEntry={false}
                    onChange={(val, selectedMed) => {
                      if (selectedMed) {
                        addMedicineToCart(selectedMed);
                        setBarcodeInput('');
                        setTimeout(() => barcodeInputRef.current?.focus(), 0);
                      } else {
                        setBarcodeInput(val);
                      }
                    }}
                    onEnterSubmit={(raw) => handleBarcodeScan(raw)}
                    placeholder="Scan Barcode / SKU or type Medicine Name..."
                    inputClassName="w-full pl-3 pr-20 py-2 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    rightSlot={
                      <button
                        type="button"
                        onClick={() => {
                          if (barcodeInput.trim()) {
                            handleBarcodeScan(barcodeInput);
                          }
                        }}
                        className="absolute right-1.5 top-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1"
                        title="Find Medicine"
                      >
                        <Search className="w-3.5 h-3.5" />
                        Enter
                      </button>
                    }
                  />
                </div>
              </div>

              {barcodeStatus && (
                <div className={`mt-2 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center ${
                  barcodeStatus.type === 'success'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    : 'bg-red-100 text-red-800 border border-red-300'
                }`}>
                  {barcodeStatus.type === 'success' ? (
                    <CheckCircle className="w-4 h-4 mr-1.5 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 mr-1.5 text-red-600" />
                  )}
                  {barcodeStatus.message}
                </div>
              )}
            </div>

            {/* Live Mobile Scan Banner Alert */}
            {mobileScanAlert && (
              <div className="p-3 bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-2xl shadow-sm border border-emerald-400 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="w-5 h-5 text-white shrink-0" />
                  <div className="text-xs">
                    <span className="font-extrabold uppercase tracking-wider text-emerald-100 block text-[10px]">
                      Scanned from Mobile by {mobileScanAlert.scannedBy}
                    </span>
                    <span className="font-bold text-sm">
                      {mobileScanAlert.medicineName} × {mobileScanAlert.quantity} (₹{toSafeNum(mobileScanAlert.unitPrice).toFixed(2)})
                    </span>
                  </div>
                </div>
                <span className="text-xs font-bold px-2.5 py-1 bg-white text-emerald-700 rounded-lg shrink-0">
                  Added ✓
                </span>
              </div>
            )}

            {/* Cart Items Header & List */}
            <div>
              <div className="flex justify-between items-center mb-2.5">
                <h4 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                  Cart Items
                  <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
                    {items.length} {items.length === 1 ? 'Item' : 'Items'}
                  </span>
                </h4>

                <div className="flex items-center gap-2">
                  {items.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearCart}
                      className="text-xs flex items-center text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 font-semibold px-2.5 py-1.5 rounded-lg transition-colors"
                      title="Clear all medicines from cart"
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1" /> Clear Cart
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="text-xs flex items-center text-white bg-emerald-600 hover:bg-emerald-700 font-bold px-3 py-1.5 rounded-lg shadow-sm transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" /> Add Product
                  </button>
                </div>
              </div>

              {items.length === 0 ? (
                <div className="py-7 px-4 text-center border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/60 flex flex-col items-center justify-center">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2 border border-emerald-100">
                    <Barcode className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-bold text-slate-800">Billing Cart is Empty</p>
                  <p className="text-xs text-slate-500 mt-0.5 max-w-md">
                    Scan a medicine barcode above or click below to search medicine manually.
                  </p>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-sm transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Medicine Manually
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1 custom-scrollbar">
                  {items.map((item, index) => {
                    const trimmedItemName = item.medicineName.trim().toLowerCase();
                    const matchedMed =
                      (item.medicineId !== undefined && item.medicineId !== null && item.medicineId !== ''
                        ? catalogue.find(m => String(m.id) === String(item.medicineId))
                        : undefined) ||
                      (trimmedItemName
                        ? catalogue.find(m => m.name.trim().toLowerCase() === trimmedItemName) ||
                          catalogue.find(m => trimmedItemName.startsWith(m.name.trim().toLowerCase()))
                        : undefined);
                    const availableStock = Number(matchedMed?.currentStock ?? matchedMed?.stock ?? 0);
                    const isOutOfStock = matchedMed ? availableStock <= 0 : false;
                    const cleanGeneric =
                      matchedMed?.genericName && matchedMed.genericName.trim().toLowerCase() !== 'general formulation'
                        ? matchedMed.genericName.trim()
                        : '';
                    const substitutes = cleanGeneric
                      ? catalogue.filter(m =>
                          m.id !== matchedMed?.id &&
                          Number(m.currentStock ?? m.stock ?? 0) > 0 &&
                          m.genericName &&
                          (
                            m.genericName.trim().toLowerCase() === cleanGeneric.toLowerCase() ||
                            m.genericName.toLowerCase().includes(cleanGeneric.toLowerCase()) ||
                            cleanGeneric.toLowerCase().includes(m.genericName.toLowerCase())
                          )
                        ).slice(0, 5)
                      : [];
                    const showSubs = isOutOfStock || expandedSubIndex === index;
                    const medMeta = getMedicineBillingMeta(matchedMed);

                    return (
                      <div key={index} className="grid grid-cols-12 gap-2.5 items-center p-2.5 bg-slate-50 rounded-xl border border-slate-200/80 hover:border-emerald-300 transition-colors">
                        <div className="col-span-12 xl:col-span-5">
                          <MedicineSearchDropdown
                            catalogue={catalogue}
                            value={item.medicineName}
                            onChange={(val, med) => handleItemChange(index, 'medicineName', val, med)}
                            placeholder="Medicine / Product Name"
                            className="w-full"
                          />
                          {item.medicineName && (
                            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                              {matchedMed && medMeta.expiryLabel && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                    medMeta.expiryStatus === 'EXPIRED'
                                      ? 'bg-red-100 text-red-700 border-red-200'
                                      : medMeta.expiryStatus === 'SOON'
                                      ? 'bg-amber-100 text-amber-800 border-amber-200'
                                      : 'bg-slate-100 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  Exp: {medMeta.expiryLabel}
                                </span>
                              )}
                              {matchedMed && medMeta.mrp > 0 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                  MRP: ₹{medMeta.mrp.toFixed(2)}
                                </span>
                              )}
                              {matchedMed && medMeta.sellingPrice > 0 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Price: ₹{medMeta.sellingPrice.toFixed(2)}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleToggleLooseTablet(index)}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-all inline-flex items-center gap-1 ${
                                  item.isLooseTablet
                                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                }`}
                                title="Switch between Full Strip and Loose Tablet cut"
                              >
                                {item.isLooseTablet ? 'Loose Tab' : 'Full Strip'}
                              </button>
                              {item.isLooseTablet && (
                                <span className="text-[10px] text-amber-700 font-semibold">
                                  (₹{toSafeNum(item.stripPrice || (toSafeNum(item.unitPrice) * toSafeNum(item.packCount, 10))).toFixed(2)} / {toSafeNum(item.packCount, 10)} tabs)
                                </span>
                              )}
                              {isScheduleH1MedicineName(item.medicineName, matchedMed?.genericName) && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-red-100 text-red-800 border border-red-200">
                                  Sched H1
                                </span>
                              )}
                              {matchedMed && matchedMed.genericName && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedSubIndex(expandedSubIndex === index ? null : index)}
                                  className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-all inline-flex items-center gap-1 ${
                                    expandedSubIndex === index
                                      ? 'bg-indigo-600 text-white border-indigo-700'
                                      : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                                  }`}
                                >
                                  Alternatives
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="col-span-3 xl:col-span-2">
                          <input
                            type="number"
                            min="1"
                            placeholder="Qty"
                            value={item.quantity}
                            onChange={(e) => handleItemChange(index, 'quantity', parseInt(e.target.value) || 0)}
                            className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm bg-white font-semibold"
                            required
                          />
                        </div>
                        <div className="col-span-4 xl:col-span-2 relative">
                          <span className="absolute left-2.5 top-2 text-slate-400 text-xs font-medium">₹</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="Price"
                            value={item.unitPrice || ''}
                            onChange={(e) => handleItemChange(index, 'unitPrice', parseFloat(e.target.value) || 0)}
                            className="w-full pl-6 pr-2 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm bg-white font-semibold"
                            required
                          />
                        </div>
                        <div className="col-span-3 xl:col-span-1">
                          <select
                            value={item.gstRate}
                            onChange={(e) => handleItemChange(index, 'gstRate', normalizeGstRate(e.target.value))}
                            className="w-full px-1.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 text-xs font-bold bg-white"
                          >
                            {ALLOWED_GST_RATES.map(rate => (
                              <option key={rate} value={rate}>{rate}%</option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-2 xl:col-span-2 flex items-center justify-end gap-1.5">
                          <span className="text-xs font-bold text-slate-800 whitespace-nowrap">
                            ₹{(item.quantity * item.unitPrice).toFixed(2)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(index)}
                            title={`Remove ${item.medicineName || 'this medicine'} from bill`}
                            className="p-1.5 text-rose-500 hover:text-white hover:bg-rose-500 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {item.medicineName && showSubs && (
                          <div className="col-span-12 mt-1 p-2.5 bg-amber-50/90 border border-amber-200 rounded-xl">
                            <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                              <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                <span>
                                  {isOutOfStock ? `"${matchedMed?.name}" is Out of Stock!` : `Same Salt Brands for "${matchedMed?.name}":`}
                                  {cleanGeneric ? ` (${cleanGeneric})` : ''}
                                </span>
                              </span>
                            </div>
                            {substitutes.length > 0 ? (
                              <div className="flex flex-wrap gap-2">
                                {substitutes.map(sub => (
                                  <button
                                    key={sub.id}
                                    type="button"
                                    onClick={() => handleItemChange(index, 'medicineName', sub.name, sub)}
                                    className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 hover:border-emerald-500 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <span className="font-extrabold text-emerald-700">{sub.name}</span>
                                    {sub.strength && (
                                      <span className="bg-blue-100 text-blue-700 px-1.5 rounded text-[10px] font-bold">
                                        {sub.strength}
                                      </span>
                                    )}
                                    <span className="text-slate-600 font-medium">₹{sub.sellingPrice}</span>
                                    <span className="text-emerald-700 bg-emerald-100 font-bold px-1.5 rounded text-[10px]">
                                      Stock: {sub.currentStock}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <div className="text-[11px] text-amber-700 italic">
                                No in-stock substitute found in inventory{cleanGeneric ? ` with salt: ${cleanGeneric}` : '.'}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT 4 COLS: Compact Instant Checkout Card (Zero Scroll) */}
          <div className="lg:col-span-4 bg-slate-50/90 border border-slate-200 rounded-2xl p-4 space-y-3.5">
            <div>
              <h4 className="text-xs font-extrabold text-slate-600 uppercase tracking-wider mb-2">Payment Mode</h4>
              <div className="grid grid-cols-4 gap-1.5">
                {['CASH', 'UPI', 'CARD', 'CREDIT'].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPaymentMode(mode)}
                    className={`py-2 px-1.5 text-xs font-extrabold rounded-xl border transition-all ${
                      paymentMode === mode
                        ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300'
                    }`}
                  >
                    {mode === 'CREDIT' ? 'UDHAR' : mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200/80 text-xs">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-slate-500">Subtotal</span>
                <span className="font-bold text-slate-900">₹{subtotal.toFixed(2)}</span>
              </div>

              <div className="flex justify-between items-center">
                <span className="font-semibold text-slate-500">Discount (₹)</span>
                <input
                  type="number"
                  min="0"
                  max={subtotal}
                  step="0.01"
                  value={discount || ''}
                  onChange={(e) => setDiscount(parseFloat(e.target.value) || 0)}
                  placeholder="0.00"
                  className="w-24 px-2.5 py-1 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 text-xs font-bold text-right bg-white"
                />
              </div>

              <div className="flex justify-between items-center">
                <span className="font-semibold text-slate-500">Tax Mode</span>
                <button
                  type="button"
                  onClick={() => setIsMrpInclusive(prev => !prev)}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition-colors ${
                    isMrpInclusive
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {isMrpInclusive ? 'MRP Inclusive GST' : 'GST Exclusive (+Tax)'}
                </button>
              </div>

              <div className="flex justify-between items-center text-[11px] text-slate-500">
                <span>Taxable: ₹{totalTaxableAmount.toFixed(2)}</span>
                <span>GST: ₹{totalGst.toFixed(2)}</span>
              </div>
            </div>

            <div className="bg-white px-3 py-2 rounded-xl border border-slate-200">
              <input
                type="text"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                className="w-full text-xs border-none focus:ring-0 focus:outline-none text-slate-700 placeholder-slate-400"
                placeholder="Order note (optional)..."
              />
            </div>

            <div className="pt-2.5 border-t border-slate-200 flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-800">Total Payable</span>
              <span className="text-2xl font-black text-emerald-600">₹{total.toFixed(2)}</span>
            </div>

            {stockConfirmNeeded && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800">
                {stockConfirmNeeded}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || items.length === 0}
              className="w-full flex items-center justify-center px-5 py-3 bg-gradient-to-r from-emerald-500 to-teal-600 rounded-xl shadow-md text-sm font-black text-white hover:from-emerald-600 hover:to-teal-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              title={items.length === 0 ? 'Add medicines to cart to complete billing' : 'Complete Billing'}
            >
              {loading ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <IndianRupee className="w-4 h-4 mr-2" />
              )}
              Complete Billing
            </button>
          </div>
        </div>
      </form>

      {/* AI Scanner Modal */}
      {showAiModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => scanStep === 0 && setShowAiModal(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="bg-gradient-to-r from-indigo-600 to-purple-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center">
                <Sparkles className="w-5 h-5 mr-2" />
                <h3 className="font-bold text-lg">AI Prescription Scanner</h3>
              </div>
              {scanStep === 0 && (
                <button onClick={() => setShowAiModal(false)} className="text-indigo-100 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
            
            <div className="p-8">
              {scanStep === 0 && (
                <>
                  <input 
                    type="file" 
                    accept="image/*,application/pdf" 
                    className="hidden" 
                    ref={fileInputRef}
                    onChange={handleFileSelect}
                  />
                  <div 
                    className="border-2 border-dashed border-indigo-200 rounded-xl p-8 flex flex-col items-center justify-center cursor-pointer hover:bg-indigo-50 hover:border-indigo-400 transition-all group"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <div className="w-16 h-16 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                      <FileImage className="w-8 h-8" />
                    </div>
                    <p className="font-semibold text-slate-800 text-center mb-1">Click to Upload Prescription</p>
                    <p className="text-xs text-slate-500 text-center">Supported: JPG, PNG, PDF</p>
                  </div>
                </>
              )}

              {scanStep === 1 && (
                <div className="flex flex-col items-center justify-center py-8">
                  <div className="relative mb-6">
                    <FileText className="w-20 h-20 text-indigo-200" />
                    <div className="absolute top-0 left-0 w-full h-1 bg-indigo-500 rounded-full animate-[scan_2s_ease-in-out_infinite] shadow-[0_0_8px_rgba(99,102,241,0.8)]"></div>
                  </div>
                  <h4 className="font-bold text-slate-800 text-lg mb-1">AI is analyzing...</h4>
                  <p className="text-sm text-slate-500">Extracting patient details and medicines...</p>
                  <div className="flex gap-1 mt-4">
                    <div className="w-2 h-2 rounded-full bg-indigo-600 animate-bounce" style={{ animationDelay: '0ms' }}></div>
                    <div className="w-2 h-2 rounded-full bg-indigo-600 animate-bounce" style={{ animationDelay: '150ms' }}></div>
                    <div className="w-2 h-2 rounded-full bg-indigo-600 animate-bounce" style={{ animationDelay: '300ms' }}></div>
                  </div>
                </div>
              )}

              {scanStep === 2 && (
                <div className="flex flex-col items-center justify-center py-8">
                  <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mb-6">
                    <ScanLine className="w-10 h-10" />
                  </div>
                  <h4 className="font-bold text-emerald-600 text-xl mb-1">Extraction Complete!</h4>
                  <p className="text-sm text-slate-500 text-center">Found {extractedCount} medicine{extractedCount === 1 ? '' : 's'}.<br/>Adding to billing cart...</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
