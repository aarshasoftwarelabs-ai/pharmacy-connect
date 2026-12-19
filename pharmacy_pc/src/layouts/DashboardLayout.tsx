import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useState, useEffect } from 'react';
import Sidebar from '../components/layout/Sidebar';
import Header from '../components/layout/Header';
import MobileBottomNav from '../components/layout/MobileBottomNav';
import { PharmacyService, PharmacyProfile, SubscriptionSummary } from '../services/pharmacyService';
import { Lock, Sparkles, Bell, X, Smartphone, AlertTriangle, ShieldAlert, RefreshCw } from 'lucide-react';
import { io } from 'socket.io-client';
import { getPharmacyId } from '../config/development';
import NewOrderRingModal, { RingAlertData } from '../components/layout/NewOrderRingModal';

export default function DashboardLayout() {
  const location = useLocation();
  
  // Very basic title mapping based on route
  const getPageTitle = () => {
    const path = location.pathname;
    if (path.includes('dashboard')) return { title: 'Dashboard', subtitle: 'Manage your pharmacy operations from one place.' };
    if (path.includes('inventory')) return { title: 'Smart Inventory', subtitle: 'AI-powered insights to optimize your pharmacy inventory.' };
    if (path.includes('suppliers')) return { title: 'Suppliers', subtitle: 'Manage your wholesale stockists and suppliers.' };
    if (path.includes('purchases')) return { title: 'Purchases', subtitle: 'Record and track purchase invoices and stock inward.' };
    if (path.includes('customers')) return { title: 'Customers', subtitle: 'View customer information and history.' };
    if (path.includes('prescriptions')) return { title: 'Prescriptions', subtitle: 'Manage customer uploaded prescriptions.' };
    if (path.includes('billing')) return { title: 'Billing', subtitle: 'Generate and manage invoices.' };
    if (path.includes('schedule-h1')) return { title: 'Schedule H1 Register', subtitle: 'FDCA Statutory Drug Register under Rule 65 & 97.' };
    if (path.includes('reports')) return { title: 'Reports', subtitle: 'View sales and order reports.' };
    if (path.includes('pharmacy-profile')) return { title: 'Pharmacy Profile', subtitle: 'Manage your business settings.' };
    if (path.includes('settings')) return { title: 'Settings', subtitle: 'Manage your preferences and configurations.' };
    if (path.includes('help-support')) return { title: 'Help & Support', subtitle: 'Get assistance and share your feedback.' };
    return { title: 'DavaSetu', subtitle: '' };
  };

  const { title, subtitle } = getPageTitle();

  const [profile, setProfile] = useState<PharmacyProfile | null>(null);
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [notification, setNotification] = useState<{title: string, message: string} | null>(null);
  const [ringAlert, setRingAlert] = useState<RingAlertData | null>(null);
  const [licenseModalInfo, setLicenseModalInfo] = useState<{ featureName?: string; message?: string } | null>(null);
  const [refreshingLicense, setRefreshingLicense] = useState(false);
  const navigate = useNavigate();

  const getActualPharmacyId = () => {
    try {
      const localData = localStorage.getItem('pharmacy_profile_data');
      if (localData) {
        const p = JSON.parse(localData);
        if (p.id) return p.id;
      }
    } catch (e) {}
    return getPharmacyId();
  };

  const handleRefreshLicense = async () => {
    const pharmId = getActualPharmacyId();
    if (!pharmId) return;
    setRefreshingLicense(true);
    try {
      const [data, subStatus] = await Promise.all([
        PharmacyService.getPharmacyProfile(pharmId),
        PharmacyService.getSubscriptionStatus(pharmId),
      ]);
      setProfile(data);
      if (subStatus) setSubscriptionStatus(subStatus);
      if (subStatus?.canBill) {
        setLicenseModalInfo(null);
      }
    } catch (error) {
      console.error('Failed to refresh license status', error);
    } finally {
      setRefreshingLicense(false);
    }
  };

  useEffect(() => {
    const pharmId = getActualPharmacyId();
    const token = localStorage.getItem('token');
    if (!pharmId || !token) {
      setLoading(false);
      return;
    }

    const fetchProfileAndLicense = async () => {
      try {
        const [data, subStatus] = await Promise.all([
          PharmacyService.getPharmacyProfile(pharmId),
          PharmacyService.getSubscriptionStatus(pharmId),
        ]);
        setProfile(data);
        if (subStatus) setSubscriptionStatus(subStatus);
      } catch (error) {
        console.error('Failed to fetch pharmacy profile', error);
      } finally {
        setLoading(false);
      }
    };
    fetchProfileAndLicense();

    const handleLicenseExpiredEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ message?: string }>).detail;
      setLicenseModalInfo({
        featureName: 'POS Billing & Stock Writes',
        message: detail?.message,
      });
      fetchProfileAndLicense();
    };
    const handleSubscriptionUpdated = () => {
      fetchProfileAndLicense();
    };
    window.addEventListener('license_expired', handleLicenseExpiredEvent);
    window.addEventListener('subscription_updated', handleSubscriptionUpdated);

    // Global Socket for Notifications (authenticated + store-isolated)
    const socketUrl = import.meta.env.VITE_SOCKET_URL || 'https://pharmacy-backend-e210.onrender.com';
    const socket = io(socketUrl, {
      auth: { token }
    });
    socket.on('connect', () => {
      socket.emit('join_pharmacy', pharmId.toString());
    });

    const triggerRingAlert = (data: { title: string; message: string; type: 'REQUEST' | 'PRESCRIPTION' | 'ORDER'; customerName?: string; medicineName?: string; id?: any }) => {
      setRingAlert({
        title: data.title,
        message: data.message,
        type: data.type,
        customerName: data.customerName,
        medicineName: data.medicineName,
        id: data.id,
        timestamp: new Date()
      });

      let pushEnabled = true;
      try {
        const savedSettings = localStorage.getItem('pharmacy_app_settings');
        if (savedSettings) {
          const parsed = JSON.parse(savedSettings);
          if (parsed.pushNotifications !== undefined) {
            pushEnabled = parsed.pushNotifications;
          }
        }
      } catch (_) {}

      if (pushEnabled) {
        if (Notification.permission === 'granted') {
          new Notification(data.title, {
            body: data.message,
          });
        } else if (Notification.permission !== 'denied') {
          Notification.requestPermission();
        }
      }
    };

    socket.on('new_request', (newReq: any) => {
      const isPrescription = newReq.isPrescription || !newReq.medicineName;
      const title = isPrescription ? 'New Prescription Received!' : 'New Customer Order/Request!';
      const message = newReq.medicineName ? `Medicine: ${newReq.medicineName}` : 'A customer uploaded a new prescription.';

      triggerRingAlert({
        title,
        message,
        type: isPrescription ? 'PRESCRIPTION' : 'REQUEST',
        customerName: newReq.customerName || 'Mobile App Customer',
        medicineName: newReq.medicineName,
        id: newReq.id
      });
      
      const event = new CustomEvent('app_notification', {
        detail: {
          title: title,
          message: message,
          type: isPrescription ? 'prescription' : 'request'
        }
      });
      window.dispatchEvent(event);
    });

    socket.on('new_prescription', (presc: any) => {
      triggerRingAlert({
        title: 'New Prescription Uploaded!',
        message: 'A patient sent a new prescription slip.',
        type: 'PRESCRIPTION',
        customerName: 'Mobile Patient',
        id: presc.id
      });
    });

    socket.on('new_pharmacy_notification', (notif: any) => {
      if (notif.type === 'MEDICINE_REQUEST_CREATED' || notif.type === 'CUSTOMER_CONFIRMATION_RECEIVED') {
        triggerRingAlert({
          title: notif.title || 'New Order Alert!',
          message: notif.message,
          type: 'REQUEST',
          id: notif.reference_id
        });
      } else {
        setNotification({ title: notif.title, message: notif.message });
        setTimeout(() => setNotification(null), 5000);
      }
      
      const event = new CustomEvent('new_pharmacy_notification');
      window.dispatchEvent(event);
    });

    return () => {
      window.removeEventListener('license_expired', handleLicenseExpiredEvent);
      window.removeEventListener('subscription_updated', handleSubscriptionUpdated);
      socket.disconnect();
    };
  }, []);

  const isTrialExpired = () => {
    if (subscriptionStatus) {
      return subscriptionStatus.status === 'EXPIRED' || !subscriptionStatus.canBill;
    }
    if (!profile || !profile.trialStartDate) return false;
    const plan = profile?.planType || 'FREE_TRIAL';
    if (plan === 'LIFETIME') return false;
    const now = Date.now();
    if (plan === 'FREE_TRIAL') {
      const trialStart = new Date(profile.trialStartDate).getTime();
      const diffDays = Math.ceil((now - trialStart) / (1000 * 60 * 60 * 24));
      return diffDays > 14; // 7-day free trial + 7-day unlocked grace period
    }
    if (profile.subscriptionEndDate) {
      const endMs = new Date(profile.subscriptionEndDate).getTime();
      return now > endMs + 7 * 24 * 60 * 60 * 1000;
    }
    return false;
  };

  const planType = subscriptionStatus?.planType || profile?.planType || 'FREE_TRIAL';
  const isMobileOnly =
    planType === 'MOBILE_YEARLY' ||
    subscriptionStatus?.isMobileOnly === true ||
    profile?.isMobileOnly === true;
  const isLicenseExpired = isTrialExpired();
  const canBill = !isLicenseExpired;

  const requestUpgrade = (featureName?: string) => {
    setLicenseModalInfo({
      featureName: featureName || 'This feature',
    });
  };

  const path = location.pathname;
  const isSettingsPage =
    path.includes('settings') || path.includes('pharmacy-profile') || path.includes('help-support');

  // If plan is MOBILE_YEARLY, all PC desktop pages are locked except Settings/Profile (so they can upgrade to PC plan)
  const showMobileOnlyLock = isMobileOnly && !isSettingsPage;
  const licenseStatus = subscriptionStatus?.status;
  const daysLeft = subscriptionStatus?.daysRemaining ?? 0;
  const storeId = subscriptionStatus?.pharmacyId || profile?.id || getActualPharmacyId();

  return (
    <div className="h-screen h-[100dvh] bg-slate-50 flex overflow-hidden relative">
      <div className="print:hidden flex">
        <Sidebar />
      </div>
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <div className="print:hidden">
          <Header pageTitle={title} subtitle={subtitle} />
        </div>
        <main className="flex-1 overflow-y-auto px-3 py-3 sm:px-6 sm:py-5 lg:px-6 pb-24 md:pb-6 relative print:overflow-visible print:p-0">
          <div className="w-full transition-all duration-300">
            {loading ? (
               <div className="flex justify-center items-center h-64">
                 <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-pharmacy-600"></div>
               </div>
            ) : showMobileOnlyLock ? (
              <div className="flex flex-col items-center justify-center min-h-[70vh] text-center max-w-lg mx-auto px-4 py-8">
                <div className="relative mb-6">
                  <div className="w-24 h-24 bg-amber-50 rounded-3xl border-2 border-amber-300 flex items-center justify-center shadow-xl shadow-amber-500/10">
                    <Smartphone className="w-12 h-12 text-amber-600 animate-bounce" />
                  </div>
                  <div className="absolute -bottom-2 -right-2 w-10 h-10 bg-rose-500 text-white rounded-full flex items-center justify-center shadow-lg border-2 border-white">
                    <Lock className="w-5 h-5" />
                  </div>
                </div>

                <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-100 text-amber-900 font-bold text-xs uppercase tracking-wider mb-3 border border-amber-200">
                  <span>📱 Mobile-Only Plan (₹1,499/Year)</span>
                </div>

                <h2 className="text-2xl sm:text-3xl font-black text-slate-800 tracking-tight mb-3">
                  PC & Laptop Access Not Included
                </h2>

                <div className="space-y-3 mb-8 text-left bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm">
                  <p className="text-sm text-slate-800 leading-relaxed font-semibold">
                    Your account is on the <span className="text-amber-700 font-bold">₹1,499/yr Mobile-Only Plan</span>, designed for chemists using only the Android mobile app without a PC or laptop.
                  </p>
                  <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 leading-relaxed">
                    💡 To use the Windows PC / Laptop desktop software and direct thermal printing, please upgrade to a PC Pro or Yearly plan using the button below.
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 w-full justify-center">
                  <button 
                    onClick={() => navigate('/settings')}
                    className="bg-pharmacy-600 text-white px-7 py-3.5 rounded-xl font-bold shadow-lg shadow-pharmacy-500/30 hover:bg-pharmacy-700 transition-all flex items-center justify-center"
                  >
                    <Sparkles className="w-5 h-5 mr-2" />
                    Upgrade for PC Access
                  </button>
                  <button
                    onClick={handleRefreshLicense}
                    disabled={refreshingLicense}
                    className="bg-white border border-slate-300 text-slate-700 px-6 py-3.5 rounded-xl font-bold hover:bg-slate-50 transition-all flex items-center justify-center disabled:opacity-60"
                  >
                    <RefreshCw className={`w-4 h-4 mr-2 ${refreshingLicense ? 'animate-spin' : ''}`} />
                    {refreshingLicense ? 'Syncing...' : 'Refresh License Status'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {(isLicenseExpired || licenseStatus === 'GRACE_PERIOD' || licenseStatus === 'EXPIRING_SOON') && !isMobileOnly && (
                  <div
                    className={`mb-4 rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden ${
                      isLicenseExpired
                        ? 'bg-red-50 border-red-200 text-red-900'
                        : licenseStatus === 'GRACE_PERIOD'
                        ? 'bg-orange-50 border-orange-200 text-orange-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3">
                      {isLicenseExpired ? (
                        <ShieldAlert className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5 sm:mt-0" />
                      ) : (
                        <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5 sm:mt-0" />
                      )}
                      <div className="text-xs sm:text-sm">
                        <div className="font-extrabold flex flex-wrap items-center gap-2">
                          <span>
                            {isLicenseExpired
                              ? 'License Expired — Read-Only Mode Active'
                              : licenseStatus === 'GRACE_PERIOD'
                              ? `Grace Period (POS Billing Open): ${daysLeft} day${daysLeft === 1 ? '' : 's'} left before Read-Only lock`
                              : `License Expiring Soon: ${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining`}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-white/80 border border-current/20 text-[11px] font-bold">
                            Store ID #{storeId}
                          </span>
                        </div>
                        <p className="text-xs opacity-90 mt-0.5">
                          {isLicenseExpired
                            ? 'Past bills, reports, stock list, returns & Udhar settlement stay open. New billing & inventory/supplier edits are locked.'
                            : licenseStatus === 'GRACE_PERIOD'
                            ? 'Your trial/plan validity ended, but POS billing stays unlocked for 1 extra week so counter sales continue. Renew in Settings before grace ends.'
                            : 'Renew your subscription in Settings to prevent any interruption in POS billing & inventory updates.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 self-start sm:self-center">
                      <span className="px-2.5 py-1.5 rounded-xl bg-white/80 border border-slate-200 text-xs font-extrabold text-slate-700 whitespace-nowrap">
                        Store ID #{getActualPharmacyId() || '--'}
                      </span>
                      <button
                        onClick={handleRefreshLicense}
                        disabled={refreshingLicense}
                        className="px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshingLicense ? 'animate-spin' : ''}`} />
                        {refreshingLicense ? 'Syncing...' : 'Refresh License Status'}
                      </button>
                      <button
                        onClick={() => navigate('/settings')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shadow-sm transition-colors flex items-center gap-1.5 ${
                          isLicenseExpired
                            ? 'bg-red-600 hover:bg-red-700 text-white'
                            : 'bg-amber-600 hover:bg-amber-700 text-white'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {isLicenseExpired ? 'Renew Plan' : 'Manage Plan'}
                      </button>
                    </div>
                  </div>
                )}
                <Outlet context={{ profile, subscriptionStatus, isTrialExpired, isLicenseExpired, canBill, requestUpgrade }} />
              </>
            )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (Phones & Tablets < 768px) */}
      <div className="print:hidden">
        <MobileBottomNav />
      </div>

      {/* Global Notification Toast */}
      {notification && (
        <div className="absolute top-6 right-6 z-50 animate-bounce">
          <div className="bg-white border-l-4 border-pharmacy-600 rounded-lg shadow-2xl p-4 flex items-start max-w-sm">
            <div className="bg-pharmacy-100 p-2 rounded-full mr-3">
              <Bell className="w-5 h-5 text-pharmacy-600" />
            </div>
            <div className="flex-1">
              <h4 className="text-sm font-bold text-slate-800">{notification.title}</h4>
              <p className="text-xs text-slate-600 mt-1">{notification.message}</p>
              <button 
                onClick={() => {
                  setNotification(null);
                  navigate('/prescriptions');
                }}
                className="text-xs font-bold text-pharmacy-600 mt-2 hover:underline"
              >
                View Details
              </button>
            </div>
            <button onClick={() => setNotification(null)} className="ml-2 text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
      {/* Global New Order Ring Alert Modal */}
      <NewOrderRingModal alert={ringAlert} onDismiss={() => setRingAlert(null)} />

      {/* Read-Only License Expired Modal */}
      {licenseModalInfo && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">Read-Only Mode Active</h3>
                  <p className="text-xs text-slate-500 font-semibold">Store ID #{storeId}</p>
                </div>
              </div>
              <button
                onClick={() => setLicenseModalInfo(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed mb-5">
              {licenseModalInfo.message ||
                `${licenseModalInfo.featureName || 'This action'} is locked because your trial & grace period have expired. You can still view past bills, reports, stock, settle Udhar & process returns.`}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-extrabold text-slate-700">
                Store ID #{getActualPharmacyId() || '--'}
              </span>
              <div className="flex items-center justify-end gap-2">
                <button
                  onClick={() => setLicenseModalInfo(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Close
                </button>
                <button
                  onClick={handleRefreshLicense}
                  disabled={refreshingLicense}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingLicense ? 'animate-spin' : ''}`} />
                  {refreshingLicense ? 'Syncing...' : 'Refresh License Status'}
                </button>
                <button
                  onClick={() => {
                    setLicenseModalInfo(null);
                    navigate('/settings');
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-pharmacy-600 hover:bg-pharmacy-700 text-white flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Renew / Upgrade Plan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
