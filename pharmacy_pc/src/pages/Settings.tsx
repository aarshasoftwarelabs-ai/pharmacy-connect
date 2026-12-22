import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { PharmacyService, SubscriptionSummary } from '../services/pharmacyService';
import { BillingService } from '../services/billingService';
import { testPrintThermalReceipt } from '../utils/printUtils';
import { openExternalLink } from '../utils/whatsappUtils';
import { getPharmacyId } from '../config/development';
import { 
  Bell, 
  Shield, 
  Smartphone, 
  Printer, 
  Volume2,
  CheckCircle2,
  Crown,
  Sparkles,
  Check,
  Coffee,
  ShieldCheck,
  TrendingUp,
  HeartHandshake,
  Zap,
  RefreshCw,
  MessageSquare,
  MessageCircle,
  History,
  ReceiptIndianRupee,
  ChevronDown,
  FileText,
  Copy,
  KeyRound,
  X,
  Download,
  Database,
  FileSpreadsheet,
  Loader2
} from 'lucide-react';

import StaffManagement from '../components/settings/StaffManagement';
import DistributorSettings from '../components/settings/DistributorSettings';
import { MessagingService, MessagingSettings, MessageLogItem } from '../services/messagingService';
import { useAuth } from '../components/auth/AuthContext';

interface SettingsState {
  acceptingOrders: boolean;
  open24Hours: boolean;
  pushNotifications: boolean;
  emailAlerts: boolean;
  smsAlerts: boolean;
  soundEnabled: boolean;
  autoPrintReceipts: boolean;
  compactView: boolean;
}

interface SubscriptionPlanConfig {
  id: 'MOBILE_YEARLY' | 'MONTHLY' | 'HALF_YEARLY' | 'YEARLY' | 'LIFETIME';
  title: string;
  price: number;
  earlyPrice: number;
  periodLabel: string;
  durationMonths?: number;
  badge?: string;
  subBadge?: string;
  ctaLabel: string;
  variant: 'default' | 'featured' | 'dark' | 'mobile';
  features: Array<{ text: string; highlight?: boolean }>;
}

const SUBSCRIPTION_PLANS: SubscriptionPlanConfig[] = [
  {
    id: 'MOBILE_YEARLY',
    title: 'Mobile-Only Pro',
    price: 1499,
    earlyPrice: 1424,
    periodLabel: '/yr',
    durationMonths: 12,
    badge: 'Mobile Only',
    subBadge: 'Just ₹4.10/day • No PC needed',
    ctaLabel: 'Select Mobile Pass',
    variant: 'mobile',
    features: [
      { text: 'Unlimited Smartphone POS Billing' },
      { text: 'Bluetooth Thermal Printer Support' },
      { text: 'Camera Barcode & Expiry Alerts' },
      { text: 'WhatsApp Digital Receipts', highlight: true },
    ],
  },
  {
    id: 'MONTHLY',
    title: 'Monthly Pro',
    price: 799,
    earlyPrice: 759,
    periodLabel: '/mo',
    durationMonths: 1,
    ctaLabel: 'Select Monthly',
    variant: 'default',
    features: [
      { text: 'Unlimited PC POS + Offline Billing' },
      { text: '80mm / 58mm / A4 Thermal Print' },
      { text: 'Sales, Stock & 5% / 12% / 18% GST Reports' },
      { text: 'WhatsApp Digital Bill Receipts' },
      { text: 'Mobile App Access (1 Phone)', highlight: true },
    ],
  },
  {
    id: 'HALF_YEARLY',
    title: 'Half-Yearly Pro',
    price: 3499,
    earlyPrice: 3324,
    periodLabel: '/ 6 mos',
    durationMonths: 6,
    badge: 'Save 27%',
    subBadge: '₹19/day • Full PC + Mobile',
    ctaLabel: 'Select 6-Month Plan',
    variant: 'default',
    features: [
      { text: 'Everything in Monthly Pro' },
      { text: 'AI Purchase Bill Scan (3-sec OCR)', highlight: true },
      { text: 'CA-Ready GSTR-1/2/3B Excel & JSON' },
      { text: 'Supplier Pay Due & Expiry Returns' },
      { text: 'FDCA Schedule H1 Digital Register' },
    ],
  },
  {
    id: 'YEARLY',
    title: 'Yearly Premium',
    price: 5999,
    earlyPrice: 5699,
    periodLabel: '/yr',
    durationMonths: 12,
    badge: 'Best Value',
    subBadge: 'Just ₹16/day • Most Popular',
    ctaLabel: 'Upgrade to Yearly',
    variant: 'featured',
    features: [
      { text: 'Everything in Half-Yearly Pro' },
      { text: 'Multi-Device Cloud Sync + Mobile', highlight: true },
      { text: 'Staff Phone Barcode Scanners' },
      { text: 'Auto Low-Stock Reorder Alerts' },
      { text: 'Priority WhatsApp & Call Support' },
    ],
  },
  {
    id: 'LIFETIME',
    title: "Founder's Lifetime",
    price: 24999,
    earlyPrice: 23749,
    periodLabel: 'once',
    ctaLabel: 'Get Lifetime Deal',
    variant: 'dark',
    badge: 'One-Time',
    features: [
      { text: 'Lifetime PC, Mobile & Cloud Sync', highlight: true },
      { text: 'Zero Annual Renewal Fees' },
      { text: 'All AI Tools & CA GST Exports' },
      { text: 'Unlimited Staff Scanner Seats' },
      { text: 'All Future Updates & VIP Support' },
    ],
  },
];

const FEATURE_COMPARISON_ROWS: Array<{
  feature: string;
  mobile: boolean | string;
  monthly: boolean | string;
  halfYearly: boolean | string;
  yearly: boolean | string;
  lifetime: boolean | string;
}> = [
  { feature: 'PC Desktop POS & Thermal Print', mobile: false, monthly: true, halfYearly: true, yearly: true, lifetime: true },
  { feature: 'Offline Billing + Cloud Auto Sync', mobile: true, monthly: true, halfYearly: true, yearly: true, lifetime: true },
  { feature: 'AI Purchase Bill Scan (3-sec OCR)', mobile: false, monthly: false, halfYearly: true, yearly: true, lifetime: true },
  { feature: 'CA-Ready GSTR-1, 2 & 3B (Excel + JSON)', mobile: false, monthly: 'Basic', halfYearly: true, yearly: true, lifetime: true },
  { feature: 'Supplier Ledger, Pay Due & Expiry Returns', mobile: false, monthly: true, halfYearly: true, yearly: true, lifetime: true },
  { feature: 'FDCA Schedule H1 Statutory Register', mobile: false, monthly: false, halfYearly: true, yearly: true, lifetime: true },
  { feature: 'WhatsApp Digital Receipts & Alerts', mobile: true, monthly: true, halfYearly: true, yearly: true, lifetime: true },
  { feature: 'Staff Phone Barcode Scanners', mobile: '1 Device', monthly: '1 Device', halfYearly: '2 Devices', yearly: 'Multi-Device', lifetime: 'Unlimited' },
];

const DEFAULT_SETTINGS: SettingsState = {
  acceptingOrders: true,
  open24Hours: false,
  pushNotifications: true,
  emailAlerts: false,
  smsAlerts: true,
  soundEnabled: true,
  autoPrintReceipts: false,
  compactView: false,
};

export default function Settings() {
  const { isOwner } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  type SettingsTabId = 'license' | 'printer' | 'backup' | 'agencies';
  const paramTab = searchParams.get('tab');
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTabId>(
    paramTab === 'printer' || paramTab === 'backup' || paramTab === 'agencies' ? paramTab : 'license'
  );
  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'license' || t === 'printer' || t === 'backup' || t === 'agencies') {
      setActiveSettingsTab(t);
    }
  }, [searchParams]);
  const handleSelectTab = (tab: SettingsTabId) => {
    setActiveSettingsTab(tab);
    setSearchParams({ tab }, { replace: true });
  };

  const [settings, setSettings] = useState<SettingsState>(() => {
    let init = { ...DEFAULT_SETTINGS };
    try {
      const saved = localStorage.getItem('pharmacy_app_settings');
      if (saved) {
        init = { ...init, ...JSON.parse(saved) };
      }
    } catch (_) {}
    const autoPrintSaved = localStorage.getItem('auto_print_receipt');
    if (autoPrintSaved !== null) {
      init.autoPrintReceipts = autoPrintSaved === 'true';
    }
    return init;
  });
  const [isSaved, setIsSaved] = useState(false);
  const [isEarlyAdopter, setIsEarlyAdopter] = useState<boolean>(true); // default true before load
  const [spotsLeft, setSpotsLeft] = useState<number>(3);
  const [profile, setProfile] = useState<any>(null);
  const [subSummary, setSubSummary] = useState<SubscriptionSummary | null>(null);
  const [showCompareTable, setShowCompareTable] = useState<boolean>(false);
  const [activationModalPlan, setActivationModalPlan] = useState<{ plan: SubscriptionPlanConfig; amount: number } | null>(null);
  const [refreshingLicense, setRefreshingLicense] = useState<boolean>(false);
  const [licenseSyncNotice, setLicenseSyncNotice] = useState<string | null>(null);
  const [copiedStoreId, setCopiedStoreId] = useState<boolean>(false);

  // Hardware & POS Printer states
  const [installedPrinters, setInstalledPrinters] = useState<Array<{ name: string; displayName?: string; isDefault: boolean }>>([]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>(localStorage.getItem('selected_printer_name') || '');
  const [silentPrinting, setSilentPrinting] = useState<boolean>(localStorage.getItem('silent_printing_enabled') !== 'false');
  const [printFormat, setPrintFormat] = useState<string>(localStorage.getItem('default_printer_format') || 'THERMAL_80MM');
  const [isTestingPrint, setIsTestingPrint] = useState<boolean>(false);
  const [testPrintStatus, setTestPrintStatus] = useState<string | null>(null);
  const [isElectron, setIsElectron] = useState<boolean>(false);
  const [isRefreshingPrinters, setIsRefreshingPrinters] = useState<boolean>(false);

  const fetchPrinters = async () => {
    const hasElectron = typeof window !== 'undefined' && !!(window as any).ipcRenderer;
    setIsElectron(hasElectron);
    if (hasElectron) {
      setIsRefreshingPrinters(true);
      try {
        const printers = await (window as any).ipcRenderer.invoke('get-printers');
        if (Array.isArray(printers)) {
          setInstalledPrinters(printers);
          const savedPrinter = localStorage.getItem('selected_printer_name');
          if (!savedPrinter) {
            const def = printers.find((p: any) => p.isDefault);
            if (def) {
              setSelectedPrinter(def.name);
              localStorage.setItem('selected_printer_name', def.name);
            }
          }
        }
      } catch (err) {
        console.warn('Failed to load system printers:', err);
      } finally {
        setIsRefreshingPrinters(false);
      }
    }
  };

  useEffect(() => {
    fetchPrinters();
  }, []);

  const handleTestPrint = async () => {
    setIsTestingPrint(true);
    setTestPrintStatus('Printing live receipt slip...');
    try {
      let latestBill: any = null;
      try {
        const pId = getPharmacyId();
        const bills = pId > 0 ? await BillingService.getPharmacyBills(pId) : [];
        if (bills && bills.length > 0) {
          latestBill = bills[0];
        }
      } catch (e) {
        console.warn('Could not fetch latest bill for print preview:', e);
      }

      const fmt = printFormat === 'THERMAL_58MM' ? '58MM' : (printFormat === 'A4' ? 'A4' : '80MM');
      const res = await testPrintThermalReceipt(fmt, latestBill);
      if (res?.success) {
        setTestPrintStatus(res.silent ? 'Receipt printed silently!' : 'Receipt printed!');
      } else {
        setTestPrintStatus('Print sent');
      }
    } catch (err: any) {
      setTestPrintStatus('Print error: ' + (err?.message || 'Check printer'));
    } finally {
      setIsTestingPrint(false);
      setTimeout(() => setTestPrintStatus(null), 4000);
    }
  };

  // Automated WhatsApp & SMS Messaging Gateway states
  const [msgSettings, setMsgSettings] = useState<MessagingSettings | null>(null);
  const [msgLogs, setMsgLogs] = useState<MessageLogItem[]>([]);
  const [showLogsModal, setShowLogsModal] = useState<boolean>(false);
  const [isLoadingLogs, setIsLoadingLogs] = useState<boolean>(false);

  const getMessagingCacheKey = () => {
    const pid = getPharmacyId();
    return pid > 0 ? `pharmacy_messaging_settings_${pid}` : null;
  };

  const fetchMessagingSettings = async () => {
    const cacheKey = getMessagingCacheKey();
    // Initial populate from store-scoped localStorage for instant display
    const cached = cacheKey ? localStorage.getItem(cacheKey) : null;
    if (cached) {
      try {
        setMsgSettings(JSON.parse(cached));
      } catch (_) {}
    }

    try {
      const data = await MessagingService.getSettings();
      if (data) {
        setMsgSettings(data);
        if (cacheKey) {
          localStorage.setItem(cacheKey, JSON.stringify(data));
        }
      }
    } catch (err) {
      console.warn('Could not fetch remote messaging settings, using local cache:', err);
      if (!cached) {
        setMsgSettings({
          pharmacyId: getPharmacyId(),
          autoSendBillWhatsapp: true,
          gatewayProvider: 'SIMULATED',
          isActive: true
        });
      }
    }
  };

  useEffect(() => {
    fetchMessagingSettings();
  }, []);

  const toggleAutoSendWhatsapp = async () => {
    const nextState = !(msgSettings?.isActive ?? true);
    const updated: MessagingSettings = {
      ...(msgSettings || { pharmacyId: getPharmacyId() }),
      isActive: nextState,
      autoSendBillWhatsapp: nextState,
      gatewayProvider: msgSettings?.gatewayProvider || 'SIMULATED'
    };
    setMsgSettings(updated);
    const cacheKey = getMessagingCacheKey();
    if (cacheKey) {
      localStorage.setItem(cacheKey, JSON.stringify(updated));
    }
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);

    try {
      await MessagingService.updateSettings(updated);
    } catch (e) {
      console.warn('Note on auto-saving messaging toggle:', e);
    }
  };

  const handleOpenLogs = async () => {
    setShowLogsModal(true);
    setIsLoadingLogs(true);
    try {
      const logs = await MessagingService.getLogs(30);
      setMsgLogs(logs);
    } catch (err) {
      console.warn('Failed to load message logs:', err);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  // Load settings from localStorage on mount
  useEffect(() => {
    const savedSettings = localStorage.getItem('pharmacy_app_settings');
    const autoPrintSaved = localStorage.getItem('auto_print_receipt');
    if (savedSettings) {
      try {
        const parsed = JSON.parse(savedSettings);
        setSettings(prev => ({
          ...DEFAULT_SETTINGS,
          ...parsed,
          autoPrintReceipts: autoPrintSaved !== null ? autoPrintSaved === 'true' : (parsed.autoPrintReceipts ?? prev.autoPrintReceipts)
        }));
      } catch (e) {
        console.error('Failed to parse settings');
      }
    } else if (autoPrintSaved !== null) {
      setSettings(prev => ({ ...prev, autoPrintReceipts: autoPrintSaved === 'true' }));
    }

    const fetchStats = async () => {
      try {
        const stats = await PharmacyService.getSubscriptionStats();
        const count = stats.paidCount;
        setIsEarlyAdopter(count < 20);
        setSpotsLeft(Math.max(0, 20 - count));
      } catch (e) {
        console.error('Failed to load subscription stats');
      }
    };
    fetchStats();

    const fetchProfile = async () => {
      try {
        const pId = getPharmacyId();
        const [data, summary] = await Promise.all([
          PharmacyService.getPharmacyProfile(pId),
          PharmacyService.getSubscriptionStatus(pId),
        ]);
        setProfile(data);
        if (summary) setSubSummary(summary);
      } catch (e) {
        console.error('Failed to load pharmacy profile in settings', e);
      }
    };
    fetchProfile();
  }, []);

  // Handle setting toggle
  const toggleSetting = (key: keyof SettingsState) => {
    const newSettings = { ...settings, [key]: !settings[key] };
    setSettings(newSettings);
    
    // Auto-save to localStorage
    localStorage.setItem('pharmacy_app_settings', JSON.stringify(newSettings));
    
    // Show saved indicator
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  // Dedicated robust toggle for auto print
  const handleToggleAutoPrint = () => {
    setSettings(prev => {
      const nextVal = !prev.autoPrintReceipts;
      const updated = { ...prev, autoPrintReceipts: nextVal };
      try {
        localStorage.setItem('pharmacy_app_settings', JSON.stringify(updated));
        localStorage.setItem('auto_print_receipt', String(nextVal));
      } catch (e) {
        console.error('Failed to save auto print setting:', e);
      }
      return updated;
    });
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  const activeStoreId = subSummary?.pharmacyId || profile?.id || getPharmacyId();
  const [exportingBackup, setExportingBackup] = useState<'excel' | 'json' | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleDownloadStoreBackup = async (format: 'excel' | 'json') => {
    setExportingBackup(format);
    setBackupNotice(null);
    try {
      const pId = getPharmacyId();
      const backup = await PharmacyService.exportStoreBackup(pId);
      const dateStr = new Date().toISOString().slice(0, 10);

      if (format === 'json') {
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `DavaSetu_Backup_${dateStr}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } else {
        const wb = XLSX.utils.book_new();
        const addSheet = (sheetName: string, rows: Record<string, any>[]) => {
          const dataRows = rows && rows.length > 0 ? rows : [{ Status: 'No live records found yet' }];
          const ws = XLSX.utils.json_to_sheet(dataRows);
          XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
        };
        addSheet('Pharmacy', backup.pharmacy ? [backup.pharmacy] : []);
        addSheet('Medicines', backup.medicines);
        addSheet('Batches', backup.batches);
        addSheet('Bills', backup.bills);
        addSheet('Bill Items', backup.billItems);
        addSheet('Purchases', backup.purchaseInvoices);
        addSheet('Suppliers', backup.suppliers);
        addSheet('Distributors', backup.distributors);
        addSheet('Customers', backup.customers);
        addSheet('Returns', backup.distributorReturns);
        addSheet('Schedule H1', backup.scheduleH1Register);
        XLSX.writeFile(wb, `DavaSetu_Backup_${dateStr}.xlsx`);
      }

      setBackupNotice({
        type: 'success',
        text: `Live backup saved (${backup.medicines.length} medicines, ${backup.bills.length} bills, ${backup.purchaseInvoices.length} purchases, ${backup.customers.length} customers).`,
      });
    } catch (err: any) {
      setBackupNotice({
        type: 'error',
        text: err?.message || 'Failed to download store backup.',
      });
    } finally {
      setExportingBackup(null);
    }
  };

  const handleRefreshLicenseStatus = async () => {
    setRefreshingLicense(true);
    setLicenseSyncNotice(null);
    try {
      const pId = getPharmacyId();
      const [data, summary] = await Promise.all([
        PharmacyService.getPharmacyProfile(pId),
        PharmacyService.getSubscriptionStatus(pId),
      ]);
      if (data) setProfile(data);
      if (summary) setSubSummary(summary);
      window.dispatchEvent(new Event('subscription_updated'));
      if (summary?.canBill) {
        setLicenseSyncNotice(`License synced! Active Plan: ${summary.planName} (${summary.status})`);
      } else {
        setLicenseSyncNotice(`Status synced (${summary?.status || 'EXPIRED'}). Share Store ID #${pId} with DavaSetu Admin to unlock.`);
      }
    } catch {
      setLicenseSyncNotice('Could not reach license server. Please check your internet connection.');
    } finally {
      setRefreshingLicense(false);
    }
  };

  const handleCopyStoreId = async () => {
    try {
      await navigator.clipboard.writeText(String(activeStoreId));
      setCopiedStoreId(true);
      setTimeout(() => setCopiedStoreId(false), 2000);
    } catch (_) {}
  };

  const handlePaymentClick = (plan: SubscriptionPlanConfig) => {
    const finalAmount = isEarlyAdopter ? plan.earlyPrice : plan.price;
    setLicenseSyncNotice(null);
    setActivationModalPlan({ plan, amount: finalAmount });
  };

  const handleSendWhatsAppActivation = (plan: SubscriptionPlanConfig, amount: number) => {
    const storeName = profile?.name || subSummary?.pharmacyName || 'My Pharmacy';
    const msg =
      `Hi DavaSetu Admin,\n` +
      `I want to activate/renew my DavaSetu Software License:\n` +
      `• Store ID: #${activeStoreId}\n` +
      `• Pharmacy: ${storeName}\n` +
      `• Plan: ${plan.title} (${plan.id})\n` +
      `• Amount: ₹${amount.toLocaleString('en-IN')}\n` +
      `Please share UPI QR / payment details and unlock Store ID #${activeStoreId}.`;
    openExternalLink(`https://api.whatsapp.com/send?phone=919664781007&text=${encodeURIComponent(msg)}`);
  };

  const SettingRow = ({ 
    icon: Icon, 
    title, 
    description, 
    value, 
    onChange 
  }: { 
    icon: any, 
    title: string, 
    description: string, 
    value: boolean, 
    onChange: () => void 
  }) => (
    <div className="flex items-center justify-between p-4 border border-slate-100 rounded-xl hover:bg-slate-50 transition-colors">
      <div className="flex items-center space-x-4">
        <div className={`p-2 rounded-lg ${value ? 'bg-pharmacy-100 text-pharmacy-600' : 'bg-slate-100 text-slate-500'}`}>
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <h4 className="text-sm font-semibold text-slate-800">{title}</h4>
          <p className="text-xs text-slate-500 mt-0.5">{description}</p>
        </div>
      </div>
      <button 
        type="button"
        role="switch"
        aria-checked={value}
        onClick={onChange}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-pharmacy-500 focus:ring-offset-2 ${value ? 'bg-pharmacy-600' : 'bg-slate-200'}`}
      >
        <span className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${value ? 'translate-x-5' : 'translate-x-0'}`} />
      </button>
    </div>
  );

  return (
    <div className="w-full space-y-6 pb-16">
      
      {/* Header Area */}
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-pharmacy-600 to-blue-600 tracking-tight w-fit">Application Settings</h2>
              <p className="text-sm text-slate-500 mt-1">Manage your pharmacy operations and subscription.</p>
            </div>
            
            <div className={`flex items-center space-x-2 text-sm font-medium text-emerald-600 transition-opacity duration-300 ${isSaved ? 'opacity-100' : 'opacity-0'}`}>
              <CheckCircle2 className="w-4 h-4" />
              <span>Saved</span>
            </div>
          </div>

          {/* Clean Settings Section Tabs */}
          <div className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-sm">
            {([
              { id: 'license', label: 'Plan & License', icon: Crown },
              { id: 'printer', label: 'Printer & WhatsApp', icon: Printer },
              { id: 'backup', label: 'Alerts & Backup', icon: Database },
              ...(isOwner() ? [{ id: 'agencies' as const, label: 'Staff & Agencies', icon: ShieldCheck }] : []),
            ] as const).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeSettingsTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectTab(tab.id)}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {activeSettingsTab === 'license' && (
            <div className="space-y-6">
          {/* 1. Our Transparency Promise (Trust & Value) */}
          <div className="relative overflow-hidden bg-gradient-to-br from-emerald-50/70 via-white to-blue-50/60 rounded-[2.5rem] shadow-xl shadow-slate-200/50 border border-emerald-100/90 p-6 md:p-8 backdrop-blur-sm">
            <div className="text-center mb-8 relative z-10">
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-emerald-100/80 text-emerald-800 text-xs font-bold mb-3 border border-emerald-200 shadow-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                DavaSetu Trust & Value Commitment
              </div>
              <h3 className="text-2xl font-black text-slate-900 tracking-tight flex items-center justify-center gap-2">
                <HeartHandshake className="w-7 h-7 text-emerald-600" />
                Our Transparency Promise
              </h3>
              <p className="text-sm text-slate-600 mt-2 max-w-xl mx-auto font-medium">
                We believe in 100% transparency. No hidden fees, no surprise charges. Here is exactly why DavaSetu is the smartest choice for your pharmacy.
              </p>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 relative z-10">
              <div className="bg-white/95 p-6 rounded-2xl border border-amber-100/80 shadow-sm flex flex-col items-center text-center hover:shadow-md hover:-translate-y-0.5 transition-all">
                <div className="w-12 h-12 bg-amber-100 text-amber-600 rounded-2xl flex items-center justify-center mb-4 shadow-sm">
                  <Coffee className="w-6 h-6" />
                </div>
                <h4 className="font-extrabold text-slate-900 text-base mb-2">Cost Less Than Tea</h4>
                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                  At just <span className="font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-200">₹16/day</span> (Yearly Plan), DavaSetu costs less than a daily cup of tea, while bringing you completely new online customers.
                </p>
              </div>

              <div className="bg-white/95 p-6 rounded-2xl border border-emerald-100/80 shadow-sm flex flex-col items-center text-center hover:shadow-md hover:-translate-y-0.5 transition-all">
                <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center mb-4 shadow-sm">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <h4 className="font-extrabold text-slate-900 text-base mb-2">Zero Hidden Costs</h4>
                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                  Other softwares charge ₹12,000 upfront + ₹5,000 yearly AMCs. We offer everything in a single, transparent, affordable package.
                </p>
              </div>

              <div className="bg-white/95 p-6 rounded-2xl border border-blue-100/80 shadow-sm flex flex-col items-center text-center hover:shadow-md hover:-translate-y-0.5 transition-all">
                <div className="w-12 h-12 bg-blue-100 text-blue-600 rounded-2xl flex items-center justify-center mb-4 shadow-sm">
                  <TrendingUp className="w-6 h-6" />
                </div>
                <h4 className="font-extrabold text-slate-900 text-base mb-2">Guaranteed Growth</h4>
                <p className="text-xs text-slate-500 leading-relaxed font-medium">
                  Connect your pharmacy to our mobile app. The extra orders you receive will pay for this software multiple times over!
                </p>
              </div>
            </div>
          </div>

          {/* Subscription & Plans Area */}
          <div className="bg-white rounded-[2rem] shadow-sm border border-slate-200 overflow-hidden">
            {isEarlyAdopter && (
              <div className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 transition-all bg-gradient-to-r from-pharmacy-600 to-blue-600">
                <div className="flex items-center text-white">
                  <Sparkles className="w-5 h-5 mr-2 text-yellow-300 animate-pulse shrink-0" />
                  <span className="font-bold text-sm">
                    Early Adopter Offer: First 20 pharmacies get flat 5% OFF! (Only {spotsLeft} Spots Left!)
                  </span>
                </div>
                <span className="bg-white/20 px-3 py-1 rounded-lg text-white text-xs font-mono font-bold tracking-wider border border-white/20 shrink-0">
                  CODE: DAVA5
                </span>
              </div>
            )}
            
            <div className="p-4 sm:p-6">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div className="flex items-center">
                  <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mr-3.5 shrink-0">
                    <Crown className="w-6 h-6 text-amber-500" />
                  </div>
                  <div>
                    <h3 className="text-lg font-extrabold text-slate-900">Subscription & Plans</h3>
                    <p className="text-xs sm:text-sm text-slate-500">
                      Upgrade to unlock AI Bill Scan, CA GST JSON, Unlimited Billing & Multi-Device Sync.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyStoreId}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-extrabold transition-colors"
                    title="Share this Store ID with DavaSetu Admin to unlock/renew your plan"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Store ID #{activeStoreId}</span>
                    <Copy className="w-3 h-3 opacity-70" />
                    {copiedStoreId && <span className="text-[10px] text-emerald-700 font-bold">Copied!</span>}
                  </button>

                  {subSummary && (
                    <div
                      className={`inline-flex items-center gap-2.5 px-4 py-2 rounded-2xl border text-xs font-bold ${
                        subSummary.status === 'EXPIRED'
                          ? 'bg-red-50 border-red-200 text-red-700'
                          : subSummary.status === 'EXPIRING_SOON' || subSummary.status === 'GRACE_PERIOD'
                            ? 'bg-amber-50 border-amber-200 text-amber-800'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          subSummary.status === 'EXPIRED'
                            ? 'bg-red-500'
                            : subSummary.status === 'EXPIRING_SOON' || subSummary.status === 'GRACE_PERIOD'
                              ? 'bg-amber-500 animate-pulse'
                              : 'bg-emerald-500'
                        }`}
                      />
                      <div>
                        <span className="font-extrabold">{subSummary.planName || 'Active Plan'}</span>
                        {subSummary.planType !== 'LIFETIME' && (
                          <span className="ml-1.5 font-semibold opacity-85">
                            {subSummary.status === 'GRACE_PERIOD'
                              ? `• ${subSummary.daysRemaining} Grace Day${subSummary.daysRemaining === 1 ? '' : 's'} Left (Billing Open)`
                              : subSummary.daysRemaining > 0
                                ? `• ${subSummary.daysRemaining} Days Left`
                                : '• Expired'}
                            {subSummary.subscriptionEndDate
                              ? ` (Valid till ${new Date(subSummary.subscriptionEndDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })})`
                              : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleRefreshLicenseStatus}
                    disabled={refreshingLicense}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition-colors disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingLicense ? 'animate-spin' : ''}`} />
                    <span>{refreshingLicense ? 'Syncing...' : 'Refresh License Status'}</span>
                  </button>
                </div>
              </div>

              {licenseSyncNotice && (
                <div className="mb-4 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center justify-between gap-2">
                  <span>{licenseSyncNotice}</span>
                  <button type="button" onClick={() => setLicenseSyncNotice(null)} className="text-emerald-600 hover:text-emerald-900">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {profile?.planType === 'MOBILE_YEARLY' && (
                <div className="mb-6 p-4 sm:p-5 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 rounded-xl bg-amber-200 text-amber-900 shrink-0">
                      <Smartphone className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-base text-amber-900">Current Plan: Mobile-Only Pro (₹1,499/Year)</span>
                        <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-900 border border-amber-300">Mobile Phone Only</span>
                      </div>
                      <p className="text-xs sm:text-sm text-amber-800 mt-1 leading-relaxed">
                        This account is on the ₹1,499 Mobile-Only plan designed for mobile-first stores without a PC or laptop. To run the desktop software and direct thermal printing on PC or Laptop, please choose a PC plan below.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Primary 4 PC Plans Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 pt-2">
                {SUBSCRIPTION_PLANS.filter((p) => p.id !== 'MOBILE_YEARLY').map((plan) => {
                  const isCurrentPlan = profile?.planType === plan.id;
                  const isFeatured = plan.variant === 'featured';
                  const isDark = plan.variant === 'dark';
                  const displayPrice = isEarlyAdopter ? plan.earlyPrice : plan.price;

                  const cardClass = isDark
                    ? 'border border-slate-800 bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 text-white hover:border-amber-400/70 shadow-lg'
                    : isFeatured
                      ? 'border-2 border-pharmacy-500 bg-gradient-to-b from-pharmacy-50/90 via-white to-emerald-50/40 shadow-lg shadow-pharmacy-500/10 xl:-translate-y-1.5 z-10'
                      : 'border border-slate-200 bg-white hover:border-pharmacy-300 hover:shadow-md';

                  const buttonClass = isDark
                    ? 'bg-amber-500 text-slate-900 hover:bg-amber-400 shadow-lg shadow-amber-500/20'
                    : isFeatured
                      ? 'bg-pharmacy-600 hover:bg-pharmacy-700 text-white shadow-md shadow-pharmacy-500/30'
                      : 'border-2 border-slate-200 text-slate-700 hover:border-pharmacy-400 hover:text-pharmacy-700 hover:bg-pharmacy-50/50';

                  return (
                    <div
                      key={plan.id}
                      className={`rounded-2xl p-5 transition-all flex flex-col relative overflow-hidden h-full ${cardClass}`}
                    >
                      {isDark && (
                        <div className="absolute -right-4 -top-4 bg-amber-500 w-24 h-24 rounded-full opacity-20 blur-2xl" />
                      )}

                      {plan.badge && (
                        <span
                          className={`self-start mb-2.5 px-3 py-0.5 rounded-full text-[11px] font-bold tracking-wider uppercase ${
                            isFeatured
                              ? 'bg-pharmacy-600 text-white'
                              : isDark
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                                : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {plan.badge}
                        </span>
                      )}

                      <div className="flex items-center justify-between gap-2 mb-2 relative z-10">
                        <h4
                          className={`font-bold text-sm uppercase tracking-wider ${
                            isDark
                              ? 'text-amber-400'
                              : isFeatured
                                ? 'text-pharmacy-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {plan.title}
                        </h4>
                        {isCurrentPlan && (
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                            Active
                          </span>
                        )}
                      </div>

                      <div className="mb-4 relative z-10">
                        {isEarlyAdopter ? (
                          <div className="flex flex-col">
                            <span className="text-xs text-slate-400 line-through font-medium">
                              ₹{plan.price.toLocaleString('en-IN')}
                            </span>
                            <div className="flex items-baseline gap-1">
                              <span className={`text-3xl font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                                ₹{displayPrice.toLocaleString('en-IN')}
                              </span>
                              <span className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                {plan.periodLabel}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-baseline gap-1">
                            <span className={`text-3xl font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                              ₹{plan.price.toLocaleString('en-IN')}
                            </span>
                            <span className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {plan.periodLabel}
                            </span>
                          </div>
                        )}
                        {plan.subBadge && (
                          <div className="mt-2">
                            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-md border text-pharmacy-700 bg-pharmacy-100/80 border-pharmacy-200 inline-block">
                              {plan.subBadge}
                            </span>
                          </div>
                        )}
                      </div>

                      <ul className={`space-y-2.5 mb-6 flex-1 text-xs sm:text-[13px] relative z-10 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        {plan.features.map((feat, idx) => (
                          <li
                            key={idx}
                            className={`flex items-start ${
                              feat.highlight
                                ? isDark
                                  ? 'text-amber-300 font-semibold'
                                  : 'text-emerald-800 font-semibold'
                                : ''
                            }`}
                          >
                            <Check
                              className={`w-4 h-4 mr-2 shrink-0 mt-0.5 ${
                                isDark ? 'text-amber-400' : isFeatured ? 'text-pharmacy-600' : 'text-emerald-500'
                              }`}
                            />
                            <span>{feat.text}</span>
                          </li>
                        ))}
                      </ul>

                      <button
                        type="button"
                        onClick={() => handlePaymentClick(plan)}
                        className={`mt-auto w-full py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all relative z-10 ${buttonClass}`}
                      >
                        {isCurrentPlan ? 'Renew / Extend' : plan.ctaLabel}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Dedicated Horizontal Mobile-Only Banner */}
              {(() => {
                const mobilePlan = SUBSCRIPTION_PLANS.find((p) => p.id === 'MOBILE_YEARLY');
                if (!mobilePlan) return null;
                const isCurrentMobile = profile?.planType === mobilePlan.id;
                const mobilePrice = isEarlyAdopter ? mobilePlan.earlyPrice : mobilePlan.price;

                return (
                  <div className="mt-5 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50/90 via-orange-50/40 to-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-start sm:items-center gap-3.5">
                      <div className="w-11 h-11 rounded-2xl bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                        <Smartphone className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-extrabold text-sm text-amber-950 uppercase tracking-wide">
                            {mobilePlan.title}
                          </h4>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-200/80 text-amber-900">
                            No PC / Laptop Needed
                          </span>
                          {isCurrentMobile && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-100 text-emerald-800 border border-emerald-200">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-xs text-amber-900/80">
                          {mobilePlan.features.map((f, i) => (
                            <span key={i} className="inline-flex items-center gap-1 font-medium">
                              <Check className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              {f.text}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between lg:justify-end gap-4 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-amber-200/60">
                      <div className="text-left lg:text-right">
                        {isEarlyAdopter && (
                          <span className="text-xs text-slate-400 line-through block">
                            ₹{mobilePlan.price.toLocaleString('en-IN')}
                          </span>
                        )}
                        <div className="flex items-baseline gap-1">
                          <span className="text-2xl font-extrabold text-slate-900">
                            ₹{mobilePrice.toLocaleString('en-IN')}
                          </span>
                          <span className="text-xs text-slate-500">{mobilePlan.periodLabel}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePaymentClick(mobilePlan)}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-sm transition-colors whitespace-nowrap"
                      >
                        {isCurrentMobile ? 'Renew Mobile Pass' : mobilePlan.ctaLabel}
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Expandable Feature Comparison Matrix */}
              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => setShowCompareTable((prev) => !prev)}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-center gap-2 transition-colors"
                >
                  <span>{showCompareTable ? 'Hide Feature Comparison' : 'Compare All Features (PC vs Mobile Plans)'}</span>
                  <ChevronDown className={`w-4 h-4 transition-transform ${showCompareTable ? 'rotate-180' : ''}`} />
                </button>

                {showCompareTable && (
                  <div className="mt-3 border border-slate-200 rounded-2xl overflow-x-auto bg-white shadow-sm">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                          <th className="text-left px-4 py-3 font-bold text-slate-700">Included Capability</th>
                          <th className="text-center px-3 py-3 font-bold text-amber-800">Mobile-Only</th>
                          <th className="text-center px-3 py-3 font-bold text-slate-700">Monthly</th>
                          <th className="text-center px-3 py-3 font-bold text-slate-700">Half-Yearly</th>
                          <th className="text-center px-3 py-3 font-bold text-pharmacy-700 bg-pharmacy-50/60">Yearly</th>
                          <th className="text-center px-3 py-3 font-bold text-slate-900">Lifetime</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {FEATURE_COMPARISON_ROWS.map((row) => {
                          const renderCell = (val: boolean | string) => {
                            if (val === true) return <Check className="w-4 h-4 text-emerald-600 mx-auto" />;
                            if (val === false) return <span className="text-slate-300 font-bold">—</span>;
                            return <span className="font-semibold text-slate-700">{val}</span>;
                          };
                          return (
                            <tr key={row.feature} className="hover:bg-slate-50/60">
                              <td className="px-4 py-2.5 font-semibold text-slate-800">{row.feature}</td>
                              <td className="px-3 py-2.5 text-center">{renderCell(row.mobile)}</td>
                              <td className="px-3 py-2.5 text-center">{renderCell(row.monthly)}</td>
                              <td className="px-3 py-2.5 text-center">{renderCell(row.halfYearly)}</td>
                              <td className="px-3 py-2.5 text-center bg-pharmacy-50/30">{renderCell(row.yearly)}</td>
                              <td className="px-3 py-2.5 text-center">{renderCell(row.lifetime)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="mt-5 flex flex-col sm:flex-row items-center justify-center text-xs text-slate-500 bg-slate-50 py-3 px-4 rounded-xl border border-slate-100 text-center sm:text-left">
                <KeyRound className="w-4 h-4 mb-1.5 sm:mb-0 sm:mr-2.5 text-emerald-600 shrink-0" />
                <span>
                  Direct UPI / Cash Activation • Share <strong>Store ID #{activeStoreId}</strong> on WhatsApp (<strong>+91 96647 81007</strong>) after payment, then click <strong>Refresh License Status</strong> to unlock PC &amp; Mobile instantly (Zero Gateway Fees).
                </span>
              </div>
            </div>
          </div>
            </div>
          )}


          {activeSettingsTab === 'printer' && (
          <div className="relative overflow-hidden bg-gradient-to-b from-white via-white to-slate-50/60 rounded-[2.5rem] shadow-xl shadow-slate-200/50 border border-slate-200/80 mb-8 backdrop-blur-xl transition-all">
            {/* Ambient Decorative Background Glows */}
            <div className="absolute -top-32 -right-32 w-96 h-96 bg-gradient-to-br from-emerald-400/10 via-teal-300/5 to-transparent rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-32 -left-32 w-96 h-96 bg-gradient-to-tr from-sky-400/10 via-indigo-300/5 to-transparent rounded-full blur-3xl pointer-events-none" />

            {/* Suite Header Bar */}
            <div className="px-7 py-5 border-b border-slate-100/90 bg-white/70 backdrop-blur-md flex flex-wrap items-center justify-between gap-4 relative z-10">
              <div className="flex items-center space-x-3.5">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 via-emerald-500 to-teal-400 flex items-center justify-center text-white shadow-lg shadow-emerald-500/25 ring-4 ring-emerald-50 shrink-0">
                  <ReceiptIndianRupee className="w-6 h-6 stroke-[2.2]" />
                </div>
                <div>
                  <div className="flex items-center gap-3">
                    <h3 className="text-lg font-black text-slate-900 tracking-tight">
                      Receipt & Bill Dispatch
                    </h3>
                    <div className="flex items-center gap-2 flex-wrap">
                      {settings.autoPrintReceipts ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200/80 shadow-xs">
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                          </span>
                          Thermal Print: ON
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                          <span className="w-2 h-2 rounded-full bg-slate-400" />
                          Thermal Print: OFF (Manual)
                        </span>
                      )}

                      {(msgSettings?.isActive ?? true) ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-teal-50 text-teal-700 border border-teal-200/80 shadow-xs">
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-teal-500" />
                          </span>
                          WhatsApp: ON
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                          <span className="w-2 h-2 rounded-full bg-slate-400" />
                          WhatsApp: OFF
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Dual-Channel Checkout Engine • Instant thermal paper slips & free paperless WhatsApp tax bills
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                {isElectron && (
                  <button
                    type="button"
                    onClick={fetchPrinters}
                    disabled={isRefreshingPrinters}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 shadow-xs hover:border-slate-300 hover:shadow transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                    title="Scan for USB thermal printers"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRefreshingPrinters ? 'animate-spin' : ''}`} />
                    Refresh Printers
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleOpenLogs}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-emerald-200/80 bg-emerald-50/50 hover:bg-emerald-50 text-xs font-bold text-emerald-800 shadow-xs hover:border-emerald-300 hover:shadow transition-all active:scale-95 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5 text-emerald-600" />
                  WhatsApp Logs
                </button>
              </div>
            </div>

            {/* Dual Engine Columns */}
            <div className="p-7 relative z-10">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Left Column: Physical Thermal Slip */}
                <div className="group relative rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm hover:shadow-lg hover:border-slate-300 transition-all duration-300 flex flex-col justify-between space-y-5">
                  <div className="space-y-4">
                    {/* Header with Auto-Print Toggle */}
                    <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-gradient-to-tr from-slate-900 to-slate-800 text-white flex items-center justify-center shadow-md shadow-slate-900/15 shrink-0 group-hover:scale-105 transition-transform">
                          <Printer className="w-5 h-5 text-emerald-400" />
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Channel 01</span>
                            <span className="text-slate-300">•</span>
                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.2 rounded-md">POS Hardware</span>
                          </div>
                          <h4 className="text-base font-extrabold text-slate-900">Thermal Slip Printing</h4>
                          <p className="text-[11px] text-slate-500">Physical receipt for walk-in counter patients</p>
                        </div>
                      </div>

                      {/* Polished Compact Toggle Switch */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.autoPrintReceipts}
                        onClick={handleToggleAutoPrint}
                        className={`group/toggle inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border transition-all duration-200 cursor-pointer select-none focus:outline-none focus:ring-2 focus:ring-emerald-500/30 active:scale-95 ${
                          settings.autoPrintReceipts
                            ? 'bg-emerald-50/90 border-emerald-300 text-emerald-800 shadow-xs'
                            : 'bg-slate-50 hover:bg-slate-100/90 border-slate-200 text-slate-500'
                        }`}
                        title={settings.autoPrintReceipts ? 'Auto-Print is ON (Click to turn OFF)' : 'Auto-Print is OFF (Click to turn ON)'}
                      >
                        <span className="flex items-center gap-1.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full transition-colors ${
                              settings.autoPrintReceipts ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
                            }`}
                          />
                          <span className={`text-[11px] font-bold tracking-tight transition-colors ${
                            settings.autoPrintReceipts ? 'text-emerald-800' : 'text-slate-500 group-hover/toggle:text-slate-700'
                          }`}>
                            Auto-Print
                          </span>
                        </span>
                        <span
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ease-in-out ${
                            settings.autoPrintReceipts ? 'bg-emerald-600' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-200 ease-in-out ${
                              settings.autoPrintReceipts ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </span>
                      </button>
                    </div>

                    {isElectron ? (
                      <div className="space-y-4">
                        {/* Printer Hardware Selection */}
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                              Selected POS Printer
                            </label>
                            {selectedPrinter ? (
                              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" /> USB Ready
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">Default Spooler</span>
                            )}
                          </div>
                          <div className="relative">
                            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                              <Printer className="w-4 h-4 text-slate-500" />
                            </div>
                            <select
                              value={selectedPrinter}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSelectedPrinter(val);
                                localStorage.setItem('selected_printer_name', val);
                                setIsSaved(true);
                                setTimeout(() => setIsSaved(false), 2000);
                              }}
                              className="w-full pl-10 pr-10 py-2.5 bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 appearance-none transition-all shadow-xs cursor-pointer"
                            >
                              <option value="">System Default Printer</option>
                              {installedPrinters.map((p, idx) => (
                                <option key={idx} value={p.name}>
                                  {p.displayName || p.name} {p.isDefault ? '(Default)' : ''}
                                </option>
                              ))}
                            </select>
                            <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center pointer-events-none text-slate-400">
                              <ChevronDown className="w-4 h-4" />
                            </div>
                          </div>
                        </div>

                        {/* Format & Silent Print Grid */}
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1.5">
                              Paper Roll Format
                            </label>
                            <div className="relative">
                              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                                <FileText className="w-3.5 h-3.5 text-slate-500" />
                              </div>
                              <select
                                value={printFormat}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPrintFormat(val);
                                  localStorage.setItem('default_printer_format', val);
                                  setIsSaved(true);
                                  setTimeout(() => setIsSaved(false), 2000);
                                }}
                                className="w-full pl-8 pr-8 py-2.5 bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 hover:border-slate-300 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 appearance-none transition-all shadow-xs cursor-pointer"
                              >
                                <option value="THERMAL_80MM">Thermal 80mm (3")</option>
                                <option value="THERMAL_58MM">Thermal 58mm (2")</option>
                                <option value="A4">A4 Sheet / PDF</option>
                              </select>
                              <div className="absolute inset-y-0 right-0 pr-2.5 flex items-center pointer-events-none text-slate-400">
                                <ChevronDown className="w-3.5 h-3.5" />
                              </div>
                            </div>
                          </div>

                          <div>
                            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-1.5">
                              Instant Silent Print
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                const nextVal = !silentPrinting;
                                setSilentPrinting(nextVal);
                                localStorage.setItem('silent_printing_enabled', String(nextVal));
                                setIsSaved(true);
                                setTimeout(() => setIsSaved(false), 2000);
                              }}
                              className={`w-full py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-between transition-all shadow-xs cursor-pointer ${
                                silentPrinting 
                                  ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950 ring-1 ring-emerald-400/30 shadow-emerald-500/5' 
                                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-white'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 truncate">
                                <Zap className={`w-3.5 h-3.5 ${silentPrinting ? 'text-emerald-600 fill-emerald-500' : 'text-slate-400'}`} />
                                {silentPrinting ? 'Fast 0.5s USB' : 'Dialog Mode'}
                              </span>
                              <span className={`w-2 h-2 rounded-full shrink-0 ${silentPrinting ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'}`} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3.5 bg-amber-50/80 border border-amber-200/80 rounded-xl text-xs text-amber-900 leading-relaxed font-medium">
                        <strong>Browser Mode:</strong> Printing opens via the standard system dialog. Launch from the Desktop App for 0.5s instant silent USB printing!
                      </div>
                    )}
                  </div>

                  {/* Test Slip Action Bar */}
                  <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-500 flex items-center gap-1.5 truncate">
                      <ShieldCheck className={`w-4 h-4 shrink-0 ${settings.autoPrintReceipts ? 'text-emerald-600' : 'text-slate-400'}`} />
                      <span className="truncate">
                        {testPrintStatus || (settings.autoPrintReceipts ? 'Hardware spooler ready (Auto-Print Active)' : 'Auto-Print Paused • Manual Print Only')}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={isTestingPrint}
                      onClick={handleTestPrint}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-slate-900 to-slate-800 hover:from-black hover:to-slate-900 text-white text-xs font-bold rounded-xl shadow-md shadow-slate-900/15 hover:shadow-lg transition-all active:scale-95 disabled:opacity-50 shrink-0 cursor-pointer"
                    >
                      <Printer className={`w-3.5 h-3.5 ${isTestingPrint ? 'animate-pulse text-emerald-400' : 'text-slate-300'}`} />
                      <span>{isTestingPrint ? 'Printing Slip...' : 'Print Test Slip'}</span>
                    </button>
                  </div>
                </div>

                {/* Right Column: Digital WhatsApp Receipt */}
                <div className="group relative rounded-2xl border border-emerald-200/90 bg-gradient-to-b from-emerald-50/40 via-white to-emerald-50/20 p-6 shadow-sm hover:shadow-lg hover:border-emerald-300 transition-all duration-300 flex flex-col justify-between space-y-5">
                  <div className="space-y-4">
                    {/* Header with Auto-Send Toggle */}
                    <div className="flex items-center justify-between pb-4 border-b border-emerald-100">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 via-emerald-600 to-teal-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/20 shrink-0 group-hover:scale-105 transition-transform">
                          <MessageSquare className="w-5 h-5 text-white" />
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">Channel 02</span>
                            <span className="text-emerald-300">•</span>
                            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100/80 px-2 py-0.2 rounded-md">Cloud Paperless</span>
                          </div>
                          <h4 className="text-base font-extrabold text-slate-900">Digital WhatsApp Receipt</h4>
                          <p className="text-[11px] text-slate-500">Paperless digital tax invoice sent to patient mobile</p>
                        </div>
                      </div>

                      {/* Polished Compact Toggle Switch */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={msgSettings?.isActive ?? true}
                        onClick={toggleAutoSendWhatsapp}
                        className={`group/toggle inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border transition-all duration-200 cursor-pointer select-none focus:outline-none focus:ring-2 focus:ring-emerald-500/30 active:scale-95 ${
                          (msgSettings?.isActive ?? true)
                            ? 'bg-emerald-50/90 border-emerald-300 text-emerald-800 shadow-xs'
                            : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                        title={(msgSettings?.isActive ?? true) ? 'Auto-Send WhatsApp is ON (Click to turn OFF)' : 'Auto-Send WhatsApp is OFF (Click to turn ON)'}
                      >
                        <span className="flex items-center gap-1.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full transition-colors ${
                              (msgSettings?.isActive ?? true) ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
                            }`}
                          />
                          <span className={`text-[11px] font-bold tracking-tight transition-colors ${
                            (msgSettings?.isActive ?? true) ? 'text-emerald-800' : 'text-slate-500 group-hover/toggle:text-slate-700'
                          }`}>
                            Auto-Send
                          </span>
                        </span>
                        <span
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ease-in-out ${
                            (msgSettings?.isActive ?? true) ? 'bg-emerald-600' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs ring-0 transition duration-200 ease-in-out ${
                              (msgSettings?.isActive ?? true) ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </span>
                      </button>
                    </div>

                    {/* Features Showcase Card */}
                    <div className="space-y-3">
                      <div className="p-3.5 bg-white/95 rounded-xl border border-emerald-200/80 shadow-xs space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                            <Sparkles className="w-4 h-4 text-emerald-600" />
                            Direct WhatsApp Gateway
                          </span>
                          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full border border-emerald-200 shadow-xs">
                            100% Free Lifetime
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed font-medium">
                          Automatically dispatches an itemized digital receipt with medicine names, batch & expiry, GST breakdown, and recovery greetings directly to patient WhatsApp upon billing checkout.
                        </p>
                      </div>

                      {/* 4 Feature Badges in 2x2 Grid */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 bg-white rounded-xl border border-emerald-100 flex items-center gap-2 font-bold text-slate-700 shadow-xs">
                          <div className="w-5 h-5 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </div>
                          <span className="text-[11px] truncate">Zero Meta API Fees</span>
                        </div>
                        <div className="p-2.5 bg-white rounded-xl border border-emerald-100 flex items-center gap-2 font-bold text-slate-700 shadow-xs">
                          <div className="w-5 h-5 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </div>
                          <span className="text-[11px] truncate">0 Cellular SMS Charges</span>
                        </div>
                        <div className="p-2.5 bg-white rounded-xl border border-emerald-100 flex items-center gap-2 font-bold text-slate-700 shadow-xs">
                          <div className="w-5 h-5 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </div>
                          <span className="text-[11px] truncate">Automated Recovery Wish</span>
                        </div>
                        <div className="p-2.5 bg-white rounded-xl border border-emerald-100 flex items-center gap-2 font-bold text-slate-700 shadow-xs">
                          <div className="w-5 h-5 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </div>
                          <span className="text-[11px] truncate">Itemized GST Breakdown</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Status & Action Bar */}
                  <div className="pt-4 border-t border-emerald-100 flex items-center justify-between gap-3">
                    <div className={`flex items-center gap-2 text-xs font-bold ${(msgSettings?.isActive ?? true) ? 'text-emerald-800' : 'text-slate-500'}`}>
                      {(msgSettings?.isActive ?? true) ? (
                        <>
                          <span className="relative flex h-2.5 w-2.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-600" />
                          </span>
                          <span>Active on all checkout bills</span>
                        </>
                      ) : (
                        <>
                          <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                          <span>Auto-send paused (Off)</span>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleOpenLogs}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 hover:shadow-lg transition-all active:scale-95 cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>View Logs</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
          )}

          {activeSettingsTab === 'backup' && (
          <div className="space-y-6">
          {/* Notifications & Audio Alerts */}
          <div className="bg-white rounded-[2rem] shadow-sm border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex justify-between items-center">
              <h3 className="text-sm font-bold text-slate-800 flex items-center">
                <Bell className="w-4 h-4 mr-2 text-pharmacy-600" />
                Notifications & Audio Ring Alerts
              </h3>
              {(settings.soundEnabled || settings.pushNotifications) ? (
                <span className="inline-flex items-center text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 mr-1.5 animate-pulse"></span>
                  Active in Production
                </span>
              ) : (
                <span className="inline-flex items-center text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-1 rounded-full border border-slate-200">
                  <span className="w-2 h-2 rounded-full bg-slate-400 mr-1.5"></span>
                  All Alerts Paused
                </span>
              )}
            </div>
            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <SettingRow 
                icon={Volume2}
                title="Loud Order Ring Alert"
                description="Loud bell/ring chime when customer orders or uploads prescription"
                value={settings.soundEnabled}
                onChange={() => {
                  toggleSetting('soundEnabled');
                  const nextVal = !settings.soundEnabled;
                  localStorage.setItem('sound_alert_enabled', String(nextVal));
                }}
              />
              <SettingRow 
                icon={Bell}
                title="Push Notifications"
                description="Receive real-time desktop alerts for new orders & bills"
                value={settings.pushNotifications}
                onChange={() => toggleSetting('pushNotifications')}
              />
            </div>
          </div>

          {isOwner() && (
            <div className="bg-white rounded-[2rem] shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800 flex items-center">
                      <Database className="w-4 h-4 mr-2 text-emerald-600" />
                      Local Store Data Backup &amp; Portability
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Download a 100% live backup of your entire pharmacy (Inventory, Batches, Bills, Purchases, Customers &amp; GST/H1 logs) anytime to your PC or pen drive.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={exportingBackup !== null}
                      onClick={() => handleDownloadStoreBackup('excel')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {exportingBackup === 'excel' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                      )}
                      Download Full Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      disabled={exportingBackup !== null}
                      onClick={() => handleDownloadStoreBackup('json')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {exportingBackup === 'json' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      Download JSON Backup
                    </button>
                  </div>
                </div>
                {backupNotice && (
                  <div className={`px-6 py-3 text-xs font-semibold ${backupNotice.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-t border-emerald-100' : 'bg-rose-50 text-rose-800 border-t border-rose-100'}`}>
                    {backupNotice.text}
                  </div>
                )}
            </div>
          )}
          </div>
          )}

          {/* Staff & Distributor Settings (Owner Only) */}
          {activeSettingsTab === 'agencies' && isOwner() && (
            <div className="space-y-6">
              <StaffManagement />
              <DistributorSettings />
            </div>
          )}

          {/* Delivery Logs Modal */}
          {activationModalPlan && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fadeIn">
              <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
                <div className="px-6 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <KeyRound className="w-5 h-5" />
                    <div>
                      <h3 className="text-base font-extrabold">Activate / Renew License</h3>
                      <p className="text-[11px] text-emerald-100 font-medium">
                        {activationModalPlan.plan.title} • ₹{activationModalPlan.amount.toLocaleString('en-IN')} {activationModalPlan.plan.periodLabel}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActivationModalPlan(null)}
                    className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-6 space-y-4">
                  <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[11px] uppercase tracking-wider font-extrabold text-indigo-600 block">
                        Your Store License ID
                      </span>
                      <span className="text-2xl font-black text-indigo-950">
                        Store ID #{activeStoreId}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyStoreId}
                      className="px-3 py-2 rounded-xl bg-white border border-indigo-200 hover:bg-indigo-100 text-indigo-800 text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedStoreId ? 'Copied!' : 'Copy ID'}
                    </button>
                  </div>

                  <div className="space-y-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                    <div className="font-bold text-slate-800">How Manual Activation Works (3 Quick Steps):</div>
                    <div>1. Send <b>₹{activationModalPlan.amount.toLocaleString('en-IN')}</b> via UPI / GPay / PhonePe or Cash to DavaSetu Admin.</div>
                    <div>2. Click below to share <b>Store ID #{activeStoreId}</b> &amp; payment screenshot on WhatsApp (<b>+91 96647 81007</b>).</div>
                    <div>3. Once unlocked by Admin, click <b>Refresh License Status</b> below to unlock PC &amp; Mobile immediately.</div>
                  </div>

                  {licenseSyncNotice && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                      {licenseSyncNotice}
                    </div>
                  )}

                  <div className="flex flex-col gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => handleSendWhatsAppActivation(activationModalPlan.plan, activationModalPlan.amount)}
                      className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Send Store ID #{activeStoreId} on WhatsApp
                    </button>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleRefreshLicenseStatus}
                        disabled={refreshingLicense}
                        className="flex-1 py-2.5 px-3 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshingLicense ? 'animate-spin' : ''}`} />
                        {refreshingLicense ? 'Checking...' : 'Refresh License Status'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActivationModalPlan(null)}
                        className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {showLogsModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fadeIn">
              <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                      <History className="w-4 h-4 text-emerald-600" />
                      Invoice Dispatch History
                    </h3>
                    <p className="text-xs text-slate-500">Live records of digital receipts sent to customers</p>
                  </div>
                  <button
                    onClick={() => setShowLogsModal(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                  >
                    ✕
                  </button>
                </div>

                <div className="p-6 overflow-y-auto space-y-3 flex-1">
                  {isLoadingLogs ? (
                    <div className="text-center py-10 text-xs text-slate-400">Loading delivery logs...</div>
                  ) : msgLogs.length === 0 ? (
                    <div className="text-center py-10 text-xs text-slate-400">No message logs recorded yet. Create a bill with a customer phone to see live dispatches here.</div>
                  ) : (
                    msgLogs.map((log) => (
                      <div key={log.id} className="p-3 border border-slate-100 rounded-xl bg-slate-50/60 flex items-center justify-between gap-3 text-xs">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${log.channel === 'WHATSAPP' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'}`}>
                              {log.channel}
                            </span>
                            <span className="font-bold text-slate-800">To: +91 {log.recipientPhone}</span>
                            {log.billNumber && (
                              <span className="text-slate-500 font-medium">({log.billNumber})</span>
                            )}
                          </div>
                          <p className="text-slate-500 text-[11px] truncate max-w-md">{log.messageContent}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            log.status === 'SENT' ? 'bg-emerald-100 text-emerald-700' :
                            log.status === 'SIMULATED' ? 'bg-blue-100 text-blue-700' :
                            'bg-rose-100 text-rose-700'
                          }`}>
                            {log.status}
                          </span>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex justify-end">
                  <button
                    onClick={() => setShowLogsModal(false)}
                    className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold rounded-xl"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
  );
}
