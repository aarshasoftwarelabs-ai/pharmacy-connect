import { useState, useEffect, useRef, useMemo, useDeferredValue } from 'react';
import { useOutletContext, useNavigate } from 'react-router-dom';
import { Printer, MessageCircle, Receipt, User, Search, RefreshCw, Loader2, AlertCircle, X, Smartphone, Sparkles, CheckCircle2, Lock, FileDown } from 'lucide-react';
import { DashboardOutletContext } from '../services/pharmacyService';
import { motion } from 'framer-motion';
import { BillingService } from '../services/billingService';
import { Bill } from '../types/billing';
import { getPharmacyId } from '../config/development';
import OfflineBillForm from '../components/billing/OfflineBillForm';
import PaginationBar from '../components/ui/PaginationBar';
import { printBill, exportBillPdf, PdfExportFormat } from '../utils/printUtils';
import { sendWhatsAppBill } from '../utils/whatsappUtils';
import { AudioAlert } from '../utils/audioAlertService';

export default function Billing() {
  const outletCtx = useOutletContext<DashboardOutletContext | undefined>();
  const navigate = useNavigate();
  const isLicenseExpired = outletCtx?.isLicenseExpired === true;
  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newBillAlert, setNewBillAlert] = useState<string | null>(null);

  const [pharmacyName, setPharmacyName] = useState('DavaSetu Pharmacy');
  const [whatsAppModalBill, setWhatsAppModalBill] = useState<Bill | null>(null);
  const [manualPhone, setManualPhone] = useState('');
  const [returnModalBill, setReturnModalBill] = useState<Bill | null>(null);
  const [returnReason, setReturnReason] = useState('Customer Return');
  const [returningBill, setReturningBill] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [billSearchQuery, setBillSearchQuery] = useState('');
  const deferredBillSearch = useDeferredValue(billSearchQuery);
  const [billStatusFilter, setBillStatusFilter] = useState<'ALL' | 'PAID' | 'UNPAID' | 'CANCELLED'>('ALL');
  const [catalogRefreshKey, setCatalogRefreshKey] = useState(0);
  const [pdfFormat, setPdfFormat] = useState<PdfExportFormat>(() => {
    const saved = localStorage.getItem('bill_pdf_format');
    if (saved === '80MM' || saved === '58MM') return saved;
    return 'A4';
  });
  const [billPage, setBillPage] = useState(1);
  const BILLS_PAGE_SIZE = 20;
  const previousBillIdsRef = useRef<Set<string | number>>(new Set());

  const filteredBills = useMemo(() => {
    const q = deferredBillSearch.toLowerCase().trim();
    return bills.filter(bill => {
      const matchSearch =
        !q ||
        bill.billNumber?.toLowerCase().includes(q) ||
        bill.customerName?.toLowerCase().includes(q) ||
        bill.customerPhone?.toLowerCase().includes(q) ||
        bill.doctorName?.toLowerCase().includes(q);
      const status = (bill.paymentStatus || 'PAID').toUpperCase();
      const matchStatus = billStatusFilter === 'ALL' || status === billStatusFilter;
      return matchSearch && matchStatus;
    });
  }, [bills, deferredBillSearch, billStatusFilter]);

  useEffect(() => {
    setBillPage(1);
  }, [deferredBillSearch, billStatusFilter]);

  const paginatedBills = useMemo(() => {
    const start = (billPage - 1) * BILLS_PAGE_SIZE;
    return filteredBills.slice(start, start + BILLS_PAGE_SIZE);
  }, [filteredBills, billPage]);

  const fetchBillingData = async (isBackground = false) => {
    try {
      if (!isBackground) setLoading(true);
      else setRefreshing(true);

      const billsData = await BillingService.getPharmacyBills(getPharmacyId());
      
      if (Array.isArray(billsData)) {
        // Detect newly arrived bills (e.g. from Mobile app)
        if (previousBillIdsRef.current.size > 0) {
          const newlyAdded = billsData.filter(b => !previousBillIdsRef.current.has(b.id));
          if (newlyAdded.length > 0) {
            AudioAlert.playBarcodeBeep();
            setNewBillAlert(`✓ New Bill (${newlyAdded[0].billNumber} - ₹${newlyAdded[0].total}) received from Mobile POS!`);
            setTimeout(() => setNewBillAlert(null), 5000);
          }
        }
        previousBillIdsRef.current = new Set(billsData.map(b => b.id));
        setBills(billsData);
      }
      setError(null);
    } catch (err: any) {
      if (!isBackground) setError(err.message || 'Failed to load billing data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    try {
      const localData = localStorage.getItem('pharmacy_profile_data');
      if (localData) {
        const parsed = JSON.parse(localData);
        if (parsed.name) setPharmacyName(parsed.name);
      }
    } catch (e) {}

    fetchBillingData();

    // Background refresh every 15s (only while tab is active) to stay well within API rate limits
    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchBillingData(true);
    }, 15000);

    const handleFocus = () => fetchBillingData(true);
    window.addEventListener('focus', handleFocus);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  const handleBillCreated = () => {
    setCatalogRefreshKey(k => k + 1);
    fetchBillingData(true);
  };

  const handlePrint = (bill: Bill, format: 'THERMAL' | 'A4') => {
    try {
      printBill(bill, format, pharmacyName);
    } catch (e: any) {
      console.error(e);
      alert('Printing error: ' + (e.message || 'Unable to print bill'));
    }
  };

  const handleWhatsAppBill = async (bill: Bill) => {
    if (bill.customerPhone && bill.customerPhone.trim().length >= 10) {
      await sendWhatsAppBill(bill, undefined, pharmacyName, pdfFormat);
    } else {
      setManualPhone('');
      setWhatsAppModalBill(bill);
    }
  };

  const handleDownloadPdf = async (bill: Bill) => {
    const res = await exportBillPdf(bill, pdfFormat, pharmacyName);
    if (!res.success && res.error) {
      alert('PDF Export error: ' + res.error);
    }
  };

  const handleDispatchGatewayMessage = async (bill: Bill, phone?: string) => {
    try {
      await BillingService.resendBillMessage(bill.id, phone);
      alert('Digital invoice queued and dispatched via WhatsApp gateway!');
      if (whatsAppModalBill) {
        setWhatsAppModalBill(null);
        setManualPhone('');
      }
    } catch (e: any) {
      alert('Gateway dispatch note: ' + (e.message || 'Check connection'));
    }
  };

  const handleMarkPaid = async (bill: Bill) => {
    if (!window.confirm(`Mark bill ${bill.billNumber} (₹${Number(bill.total).toFixed(2)}) as PAID?`)) return;
    try {
      await BillingService.markBillPaid(bill.id);
      await fetchBillingData(true);
    } catch (e: any) {
      alert(e.message || 'Failed to mark bill as PAID');
    }
  };

  const handleCancelReturnBill = (bill: Bill) => {
    setReturnReason('Customer Return');
    setReturnError(null);
    setReturnModalBill(bill);
  };

  const handleConfirmCancelReturnBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnModalBill) return;
    const reason = returnReason.trim() || 'Customer Return';
    try {
      setReturningBill(true);
      setReturnError(null);
      await BillingService.cancelBill(returnModalBill.id, reason);
      setReturnModalBill(null);
      setCatalogRefreshKey(k => k + 1);
      await fetchBillingData(true);
    } catch (e: any) {
      setReturnError(e.message || 'Failed to cancel/return bill');
    } finally {
      setReturningBill(false);
    }
  };

  const handleSendManualWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whatsAppModalBill) return;
    if (!manualPhone || manualPhone.trim().length < 10) {
      alert('Please enter a valid 10-digit mobile number');
      return;
    }
    const cleanPhone = manualPhone.trim().replace(/\D/g, '');
    await sendWhatsAppBill(whatsAppModalBill, cleanPhone, pharmacyName, pdfFormat);
    setWhatsAppModalBill(null);
    setManualPhone('');
  };

  return (
    <div className="w-full pb-12 space-y-6">
      
      {/* Top Header */}
      <motion.div 
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: "easeOut" }}
        className="flex flex-col md:flex-row justify-between items-start md:items-center pb-2 gap-4"
      >
        <div>
          <h1 className="text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-pharmacy-600 to-blue-600 tracking-tight w-fit">
            Billing & POS Counter
          </h1>
          <p className="text-slate-500 font-medium flex items-center mt-1">
            Create in-store POS invoices, print thermal receipts, and manage billing history.
          </p>
        </div>
        
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              setCatalogRefreshKey(k => k + 1);
              fetchBillingData(true);
            }}
            disabled={loading || refreshing}
            className="inline-flex items-center px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 shadow-sm rounded-xl text-sm font-semibold text-slate-700 transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh Data
          </button>
        </div>
      </motion.div>

      {error && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-4 bg-red-50 text-red-600 border border-red-100 rounded-[1.5rem] flex items-center shadow-sm">
          <AlertCircle className="w-5 h-5 mr-3" />
          <span className="font-medium text-sm">{error}</span>
        </motion.div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-24">
          <Loader2 className="w-10 h-10 text-indigo-500 animate-spin mb-4" />
          <p className="text-slate-500 font-medium">Loading billing data...</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* TOP: Full-Width Modern Compact POS Counter */}
          <div className="w-full">
            {isLicenseExpired ? (
              <div className="bg-white rounded-3xl p-8 shadow-sm border border-red-200 flex flex-col items-center justify-center text-center min-h-[300px]">
                <div className="w-16 h-16 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center mb-4">
                  <Lock className="w-8 h-8 text-red-600" />
                </div>
                <h3 className="text-xl font-extrabold text-slate-900 mb-2">
                  New POS Billing Locked (Read-Only Mode)
                </h3>
                <p className="text-sm text-slate-600 max-w-md mb-6 leading-relaxed">
                  Your license has expired. You can still view past bills, print receipts, settle pending Udhar, and process returns below. Renew your subscription to create new POS bills.
                </p>
                <button
                  onClick={() => navigate('/settings')}
                  className="px-6 py-3 bg-pharmacy-600 hover:bg-pharmacy-700 text-white rounded-xl text-sm font-bold shadow-md flex items-center gap-2 transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  Renew Subscription in Settings
                </button>
              </div>
            ) : (
              <OfflineBillForm onSuccess={handleBillCreated} catalogRefreshKey={catalogRefreshKey} />
            )}
          </div>

          {/* BOTTOM: Full-Width All Customer Bills Table */}
          <div className="w-full bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 bg-slate-50/60 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-extrabold text-slate-900">All Customer Bills</h2>
                    <span className="bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full text-xs font-extrabold">
                      {filteredBills.length} {filteredBills.length === 1 ? 'Bill' : 'Bills'}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                      </span>
                      Live Mobile Sync Active
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Search, reprint thermal/A4 receipts, collect pending Udhar, or process customer returns.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={billSearchQuery}
                    onChange={(e) => setBillSearchQuery(e.target.value)}
                    placeholder="Search bill no, customer, phone..."
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-[11px] font-bold">
                  {(['ALL', 'PAID', 'UNPAID', 'CANCELLED'] as const).map(st => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setBillStatusFilter(st)}
                      className={`px-2.5 py-1.5 rounded-lg transition ${
                        billStatusFilter === st
                          ? 'bg-white text-emerald-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st === 'ALL' ? 'All' : st === 'UNPAID' ? 'Udhar' : st === 'CANCELLED' ? 'Returned' : 'Paid'}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-[11px] font-bold" title="Select PDF Size for Save PDF & WhatsApp PDF">
                  <span className="px-2 text-slate-500">PDF:</span>
                  {(['A4', '80MM', '58MM'] as const).map(fmt => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => {
                        setPdfFormat(fmt);
                        try { localStorage.setItem('bill_pdf_format', fmt); } catch (_) {}
                      }}
                      className={`px-2 py-1.5 rounded-lg transition ${
                        pdfFormat === fmt
                          ? 'bg-white text-blue-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {fmt === 'A4' ? 'A4' : fmt === '80MM' ? '80mm' : '58mm'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {newBillAlert && (
              <div className="mx-5 mt-4 p-3 bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-2xl font-bold text-xs flex items-center shadow-sm">
                <Smartphone className="w-4 h-4 mr-2 shrink-0" />
                <span className="flex-1">{newBillAlert}</span>
                <CheckCircle2 className="w-4 h-4 ml-1 text-emerald-200" />
              </div>
            )}

            {filteredBills.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 px-4">
                <div className="w-16 h-16 bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200 flex items-center justify-center mb-3">
                  <Receipt className="w-7 h-7 text-slate-300" />
                </div>
                <p className="text-slate-600 font-bold text-sm">
                  {bills.length === 0 ? 'No bills created yet.' : 'No matching bills found.'}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {bills.length === 0 ? 'Create your first invoice using the POS counter above.' : 'Try clearing the search or status filter.'}
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50 text-[11px] font-black text-slate-500 uppercase tracking-wider">
                      <tr>
                        <th className="px-5 py-3.5 text-left">Bill No.</th>
                        <th className="px-5 py-3.5 text-left">Date &amp; Time</th>
                        <th className="px-5 py-3.5 text-left">Customer</th>
                        <th className="px-5 py-3.5 text-left">Payment &amp; Status</th>
                        <th className="px-5 py-3.5 text-center">Items</th>
                        <th className="px-5 py-3.5 text-right">Total (₹)</th>
                        <th className="px-5 py-3.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {paginatedBills.map(bill => {
                        const isRecent = (Date.now() - new Date(bill.createdAt).getTime()) < 180000;
                        return (
                          <tr key={bill.id} className={isRecent ? 'bg-emerald-50/40 hover:bg-emerald-50/70 transition-colors' : 'hover:bg-slate-50/80 transition-colors'}>
                            <td className="px-5 py-3.5 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <span className="font-extrabold text-slate-900 text-sm">{bill.billNumber}</span>
                                {isRecent ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-600 text-white inline-flex items-center gap-1">
                                    <Sparkles className="w-2.5 h-2.5" /> Just Synced
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    POS
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="px-5 py-3.5 whitespace-nowrap text-slate-600 font-medium">
                              <div>{new Date(bill.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
                              <div className="text-[11px] text-slate-400">
                                {new Date(bill.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </div>
                            </td>

                            <td className="px-5 py-3.5">
                              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                                <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>{bill.customerName}</span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {bill.customerPhone ? bill.customerPhone : 'No phone'}
                                {bill.doctorName ? ` • ${bill.doctorName}` : ''}
                              </div>
                            </td>

                            <td className="px-5 py-3.5 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                                    bill.paymentStatus === 'CANCELLED'
                                      ? 'bg-red-100 text-red-700'
                                      : bill.paymentStatus === 'UNPAID'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {bill.paymentStatus || 'PAID'}
                                </span>
                                <span className="text-[11px] font-semibold text-slate-500">
                                  {bill.paymentMode === 'CREDIT' ? 'UDHAR' : (bill.paymentMode || 'CASH')}
                                </span>
                              </div>
                            </td>

                            <td className="px-5 py-3.5 text-center whitespace-nowrap">
                              <span className="font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                                {bill.items?.length || 0} {bill.items?.length === 1 ? 'Item' : 'Items'}
                              </span>
                            </td>

                            <td className="px-5 py-3.5 text-right whitespace-nowrap font-black text-slate-900 text-sm">
                              ₹{Number(bill.total).toFixed(2)}
                            </td>

                            <td className="px-5 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {bill.paymentStatus === 'UNPAID' && (
                                  <button
                                    onClick={() => handleMarkPaid(bill)}
                                    className="px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 transition-colors"
                                    title="Settle Udhar / Mark Paid"
                                  >
                                    Mark Paid
                                  </button>
                                )}
                                {bill.paymentStatus !== 'CANCELLED' && (
                                  <button
                                    onClick={() => handleCancelReturnBill(bill)}
                                    className="px-2.5 py-1.5 text-[11px] font-bold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg border border-red-200 transition-colors"
                                    title="Cancel / Return Bill & Restore Stock"
                                  >
                                    Return
                                  </button>
                                )}
                                <button
                                  onClick={() => handlePrint(bill, 'THERMAL')}
                                  className="p-1.5 text-slate-500 hover:text-emerald-600 bg-slate-50 hover:bg-emerald-50 rounded-lg border border-slate-200 transition-colors"
                                  title="Print POS Receipt"
                                >
                                  <Receipt className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handlePrint(bill, 'A4')}
                                  className="p-1.5 text-slate-500 hover:text-indigo-600 bg-slate-50 hover:bg-indigo-50 rounded-lg border border-slate-200 transition-colors"
                                  title="Print A4 Invoice"
                                >
                                  <Printer className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handleDownloadPdf(bill)}
                                  className="p-1.5 text-slate-500 hover:text-blue-600 bg-slate-50 hover:bg-blue-50 rounded-lg border border-slate-200 transition-colors"
                                  title="Save PDF Invoice (for WhatsApp Attach / Download)"
                                >
                                  <FileDown className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handleWhatsAppBill(bill)}
                                  className="p-1.5 text-slate-500 hover:text-emerald-600 bg-slate-50 hover:bg-emerald-50 rounded-lg border border-slate-200 transition-colors"
                                  title="Send PDF Link on WhatsApp"
                                >
                                  <MessageCircle className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  totalItems={filteredBills.length}
                  currentPage={billPage}
                  pageSize={BILLS_PAGE_SIZE}
                  onPageChange={setBillPage}
                  itemLabel="bills"
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* WhatsApp Manual Number Modal */}
      {whatsAppModalBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl p-6 shadow-xl border border-slate-100 max-w-sm w-full relative">
            <button 
              onClick={() => setWhatsAppModalBill(null)} 
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="w-12 h-12 bg-emerald-50 rounded-2xl flex items-center justify-center text-emerald-600 mb-4">
              <MessageCircle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-800">Send WhatsApp Bill</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Enter customer's 10-digit WhatsApp phone number for invoice <b>{whatsAppModalBill.billNumber}</b>:
            </p>
            <form onSubmit={handleSendManualWhatsApp}>
              <input 
                type="tel" 
                autoFocus
                placeholder="e.g. 9876543210" 
                value={manualPhone} 
                onChange={(e) => setManualPhone(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none mb-4"
              />
              <div className="flex flex-col gap-2">
                <div className="flex gap-2">
                  <button 
                    type="button" 
                    onClick={() => setWhatsAppModalBill(null)} 
                    className="flex-1 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-all"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    className="flex-1 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-all shadow-sm"
                  >
                    Open WhatsApp
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const cleanPhone = manualPhone.trim().replace(/\D/g, '');
                    handleDispatchGatewayMessage(whatsAppModalBill, cleanPhone);
                  }}
                  className="w-full py-2 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-xl border border-emerald-200 transition-all flex items-center justify-center gap-1.5"
                >
                  ⚡ Auto-Dispatch via WhatsApp Gateway
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Return / Cancel Bill Modal (Electron-safe, avoids window.prompt) */}
      {returnModalBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl p-6 shadow-xl border border-slate-100 max-w-sm w-full relative">
            <button
              onClick={() => setReturnModalBill(null)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="w-12 h-12 bg-red-50 rounded-2xl flex items-center justify-center text-red-600 mb-4">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-800">Return / Cancel Bill</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Enter reason to return/cancel bill <b>{returnModalBill.billNumber}</b> (stock will be restored):
            </p>
            <form onSubmit={handleConfirmCancelReturnBill}>
              {returnError && (
                <div className="mb-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                  {returnError}
                </div>
              )}
              <input
                type="text"
                autoFocus
                placeholder="Customer Return"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:ring-2 focus:ring-red-500 focus:outline-none mb-4"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setReturnModalBill(null)}
                  disabled={returningBill}
                  className="flex-1 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={returningBill}
                  className="flex-1 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-all shadow-sm disabled:opacity-50"
                >
                  {returningBill ? 'Returning...' : 'Confirm Return'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
