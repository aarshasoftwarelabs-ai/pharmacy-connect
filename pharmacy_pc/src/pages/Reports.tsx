import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { 
  BarChart3, Calendar, IndianRupee, ShoppingBag, 
  Users, Stethoscope, FileText, FileSpreadsheet 
} from 'lucide-react';
import { motion, Variants } from 'framer-motion';
import { getPharmacyId } from '../config/development';
import { ReportService, ReportDateRange } from '../services/reportService';
import SalesTab from '../components/reports/SalesTab';
import BillingTab from '../components/reports/BillingTab';
import MedicineSalesTab from '../components/reports/MedicineSalesTab';
import MedicineRequestsTab from '../components/reports/MedicineRequestsTab';
import CustomersTab from '../components/reports/CustomersTab';
import CaTaxFilingTab from '../components/reports/CaTaxFilingTab';
import CustomDatePicker from '../components/ui/CustomDatePicker';

export type ReportTab = 'sales' | 'billing' | 'medicine-sales' | 'medicine-requests' | 'customers' | 'gst';

export const getDateRange = (rangeType: string): ReportDateRange => {
  // Format YYYY-MM-DD
  const format = (d: Date) => {
    const tzOffset = 5.5 * 60 * 60 * 1000; // IST
    const istDate = new Date(d.getTime() + tzOffset);
    return istDate.toISOString().split('T')[0];
  };

  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  
  const thisWeekStart = new Date(today);
  thisWeekStart.setDate(today.getDate() - today.getDay());
  
  const last7DaysStart = new Date(today);
  last7DaysStart.setDate(today.getDate() - 6);

  const thisMonthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const lastMonthStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const lastMonthEnd = new Date(today.getFullYear(), today.getMonth(), 0);

  switch (rangeType) {
    case 'today':
      return { from: format(today), to: format(today) };
    case 'yesterday':
      return { from: format(yesterday), to: format(yesterday) };
    case 'last-7-days':
      return { from: format(last7DaysStart), to: format(today) };
    case 'this-week':
      return { from: format(thisWeekStart), to: format(today) };
    case 'this-month':
      return { from: format(thisMonthStart), to: format(today) };
    case 'last-month':
      return { from: format(lastMonthStart), to: format(lastMonthEnd) };
    case 'custom':
    default:
      return {};
  }
};

export default function Reports() {
  const [searchParams] = useSearchParams();
  const initialTabParam = searchParams.get('tab') as ReportTab | null;
  const initialViewParam = searchParams.get('view') === 'history' ? 'HISTORY' : 'MONTHLY';
  const [activeTab, setActiveTab] = useState<ReportTab>(
    initialTabParam && ['sales', 'billing', 'medicine-sales', 'medicine-requests', 'customers', 'gst'].includes(initialTabParam)
      ? initialTabParam
      : 'sales'
  );
  const [dateRangeType, setDateRangeType] = useState('this-month');
  const [customRange, setCustomRange] = useState<ReportDateRange>({ from: '', to: '' });

  useEffect(() => {
    const t = searchParams.get('tab') as ReportTab | null;
    if (t && ['sales', 'billing', 'medicine-sales', 'medicine-requests', 'customers', 'gst'].includes(t)) {
      setActiveTab(t);
    }
  }, [searchParams]);
  
  const [summary, setSummary] = useState({
    sales: 0,
    bills: 0,
    customers: 0,
    requests: 0
  });

  const currentRange = dateRangeType === 'custom' ? customRange : getDateRange(dateRangeType);

  useEffect(() => {
    // Fetch summary data across different services for the cards
    const fetchSummary = async () => {
      try {
        const [salesData, custData, reqData] = await Promise.all([
          ReportService.getSalesReport(getPharmacyId(), currentRange).catch(() => null),
          ReportService.getCustomerReport(getPharmacyId(), currentRange).catch(() => null),
          ReportService.getMedicineRequestReport(getPharmacyId(), currentRange).catch(() => null)
        ]);

        setSummary({
          sales: salesData ? salesData.netSales : 0,
          bills: salesData ? salesData.totalBills : 0,
          customers: custData ? custData.summary.newCustomers + custData.summary.returningCustomers : 0,
          requests: reqData ? reqData.totalRequests : 0
        });
      } catch (e) {
        console.error('Failed to load summary', e);
      }
    };
    fetchSummary();
  }, [dateRangeType, customRange.from, customRange.to]);

  const tabs = [
    { id: 'sales', label: 'Sales', icon: BarChart3 },
    { id: 'billing', label: 'Bills & Profit', icon: FileText },
    { id: 'medicine-sales', label: 'Medicine Sales', icon: ShoppingBag },
    { id: 'medicine-requests', label: 'Medicine Requests', icon: Stethoscope },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'gst', label: 'CA / GST Filing (GSTR-1, 2 & 3B)', icon: FileSpreadsheet },
  ] as const;

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: { staggerChildren: 0.1 }
    }
  };

  const itemVariants: Variants = {
    hidden: { opacity: 0, y: 20 },
    show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 24 } }
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }} 
      animate={{ opacity: 1 }} 
      className="space-y-6 pb-12 w-full"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <motion.div 
          initial={{ x: -20, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: 0.5 }}
        >
          <h1 className="text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-pharmacy-600 to-blue-600 tracking-tight flex items-center w-fit">
            <BarChart3 className="w-8 h-8 mr-3 text-pharmacy-600" />
            Reports Dashboard
          </h1>
          <p className="mt-2 text-sm text-slate-500 font-medium">View real-time metrics and detailed reports.</p>
        </motion.div>
        
        <motion.div 
          initial={{ x: 20, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: 0.5 }}
          className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm"
        >
          <Calendar className="w-4 h-4 text-pharmacy-500 ml-2 mr-1 shrink-0" />
          {[
            { id: 'today', label: 'Today' },
            { id: 'yesterday', label: 'Yesterday' },
            { id: 'last-7-days', label: 'Last 7 Days' },
            { id: 'this-month', label: 'This Month' },
            { id: 'last-month', label: 'Last Month' },
            { id: 'custom', label: 'Custom' },
          ].map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setDateRangeType(preset.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                dateRangeType === preset.id
                  ? 'bg-pharmacy-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {preset.label}
            </button>
          ))}

          {dateRangeType === 'custom' && (
            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              <CustomDatePicker
                compact
                value={customRange.from || ''}
                onChange={(val) => setCustomRange((p) => ({ ...p, from: val }))}
                placeholder="From date"
                className="w-36"
              />
              <span className="text-slate-400 text-xs font-semibold">to</span>
              <CustomDatePicker
                compact
                value={customRange.to || ''}
                onChange={(val) => setCustomRange((p) => ({ ...p, to: val }))}
                placeholder="To date"
                className="w-36"
              />
            </div>
          )}
        </motion.div>
      </div>

      {/* Summary Cards */}
      <motion.div 
        variants={containerVariants}
        initial="hidden"
        animate="show"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6"
      >
        <motion.div variants={itemVariants} whileHover={{ y: -5 }} className="bg-white rounded-[2rem] p-6 shadow-sm hover:shadow-md border border-slate-200 transition-all duration-300 flex flex-col group relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-50 rounded-bl-full -z-10 transition-transform group-hover:scale-110"></div>
          <div className="flex justify-between items-start z-10">
            <div>
              <p className="text-sm font-semibold text-slate-500 tracking-wide">Net Sales</p>
              <p className="text-3xl font-bold text-slate-900 mt-2">₹{summary.sales.toFixed(2)}</p>
            </div>
            <div className="p-3 bg-emerald-50 rounded-2xl text-emerald-600 shadow-sm border border-emerald-100 group-hover:scale-110 transition-transform">
              <IndianRupee className="w-6 h-6" />
            </div>
          </div>
        </motion.div>

        <motion.div variants={itemVariants} whileHover={{ y: -5 }} className="bg-white rounded-[2rem] p-6 shadow-sm hover:shadow-md border border-slate-200 transition-all duration-300 flex flex-col group relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-pharmacy-50 rounded-bl-full -z-10 transition-transform group-hover:scale-110"></div>
          <div className="flex justify-between items-start z-10">
            <div>
              <p className="text-sm font-semibold text-slate-500 tracking-wide">Total Bills</p>
              <p className="text-3xl font-bold text-slate-900 mt-2">{summary.bills}</p>
            </div>
            <div className="p-3 bg-pharmacy-50 rounded-2xl text-pharmacy-600 shadow-sm border border-pharmacy-100 group-hover:scale-110 transition-transform">
              <FileText className="w-6 h-6" />
            </div>
          </div>
        </motion.div>

        <motion.div variants={itemVariants} whileHover={{ y: -5 }} className="bg-white rounded-[2rem] p-6 shadow-sm hover:shadow-md border border-slate-200 transition-all duration-300 flex flex-col group relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-blue-50 rounded-bl-full -z-10 transition-transform group-hover:scale-110"></div>
          <div className="flex justify-between items-start z-10">
            <div>
              <p className="text-sm font-semibold text-slate-500 tracking-wide">Active Customers</p>
              <p className="text-3xl font-bold text-slate-900 mt-2">{summary.customers}</p>
            </div>
            <div className="p-3 bg-blue-50 rounded-2xl text-blue-600 shadow-sm border border-blue-100 group-hover:scale-110 transition-transform">
              <Users className="w-6 h-6" />
            </div>
          </div>
        </motion.div>

        <motion.div variants={itemVariants} whileHover={{ y: -5 }} className="bg-white rounded-[2rem] p-6 shadow-sm hover:shadow-md border border-slate-200 transition-all duration-300 flex flex-col group relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-amber-50 rounded-bl-full -z-10 transition-transform group-hover:scale-110"></div>
          <div className="flex justify-between items-start z-10">
            <div>
              <p className="text-sm font-semibold text-slate-500 tracking-wide">Medicine Requests</p>
              <p className="text-3xl font-bold text-slate-900 mt-2">{summary.requests}</p>
            </div>
            <div className="p-3 bg-amber-50 rounded-2xl text-amber-600 shadow-sm border border-amber-100 group-hover:scale-110 transition-transform">
              <Stethoscope className="w-6 h-6" />
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* Tabs */}
      <motion.div 
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.3, duration: 0.5 }}
        className="bg-white rounded-[2rem] shadow-sm border border-slate-200 overflow-hidden"
      >
        <div className="p-2 border-b border-slate-100 bg-slate-50">
          <div className="flex space-x-2 overflow-x-auto custom-scrollbar p-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as ReportTab)}
                  className={`relative flex items-center px-5 py-2.5 rounded-xl text-sm font-bold transition-all duration-300 whitespace-nowrap z-10 ${
                    isActive
                      ? 'text-pharmacy-700 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/50'
                  }`}
                >
                  {isActive && (
                    <motion.div 
                      layoutId="active-tab"
                      className="absolute inset-0 bg-white rounded-xl shadow-sm -z-10 border border-slate-200/50"
                      transition={{ type: "spring", stiffness: 300, damping: 30 }}
                    />
                  )}
                  <Icon className={`w-4 h-4 mr-2 transition-transform duration-300 ${isActive ? 'scale-110' : ''}`} />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-6 md:p-8 min-h-[400px]">
          <div key={activeTab}>
            {activeTab === 'sales' && <SalesTab dateRange={currentRange} />}
            {activeTab === 'billing' && <BillingTab dateRange={currentRange} />}
            {activeTab === 'medicine-sales' && <MedicineSalesTab dateRange={currentRange} />}
            {activeTab === 'medicine-requests' && <MedicineRequestsTab dateRange={currentRange} />}
            {activeTab === 'customers' && <CustomersTab dateRange={currentRange} />}
            {activeTab === 'gst' && (
              <CaTaxFilingTab
                dateRange={currentRange}
                initialView={initialViewParam}
                onSelectMonthRange={(from, to) => {
                  setDateRangeType('custom');
                  setCustomRange({ from, to });
                }}
              />
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
