import { useEffect, useState } from 'react';
import { Search, Loader2, AlertCircle, ShoppingBag, ArrowUpDown, Building2 } from 'lucide-react';
import { ReportService, ReportDateRange, MedicineSalesReportItem } from '../../services/reportService';
import { getPharmacyId } from '../../config/development';

export default function MedicineSalesTab({ dateRange }: { dateRange: ReportDateRange }) {
  const [data, setData] = useState<MedicineSalesReportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'quantity' | 'sales'>('quantity');
  const [selectedAgency, setSelectedAgency] = useState<string>('ALL');

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const res = await ReportService.getMedicineSalesReport(getPharmacyId(), { ...dateRange, search, sortBy });
        setData(Array.isArray(res) ? res : []);
        setError(null);
      } catch (err: any) {
        setError(err.message || 'Failed to load medicine sales report');
      } finally {
        setLoading(false);
      }
    };
    
    const timer = setTimeout(() => fetchData(), 300);
    return () => clearTimeout(timer);
  }, [dateRange.from, dateRange.to, search, sortBy]);

  const agencies = Array.from(
    new Set(data.map((d) => d.distributorName).filter((v): v is string => Boolean(v && v.trim())))
  ).sort();

  const filteredData = data.filter((item) => {
    if (selectedAgency === 'ALL') return true;
    if (selectedAgency === 'UNLINKED') return !item.distributorName;
    return item.distributorName === selectedAgency;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 w-full max-w-md shadow-xs focus-within:border-pharmacy-500 focus-within:ring-2 focus-within:ring-pharmacy-500/20 transition-all">
          <Search className="w-4 h-4 text-slate-400 mr-2.5 shrink-0" />
          <input
            type="text"
            placeholder="Search Medicine..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 bg-transparent border-0 outline-none focus:outline-none focus:ring-0 focus:border-0 p-0 text-sm text-slate-900 placeholder:text-slate-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700">
            <Building2 className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
            <select
              value={selectedAgency}
              onChange={(e) => setSelectedAgency(e.target.value)}
              className="bg-transparent border-0 focus:outline-none text-xs font-semibold text-slate-700 pr-2"
            >
              <option value="ALL">All Distributors / Agencies</option>
              {agencies.map((ag) => (
                <option key={ag} value={ag}>{ag}</option>
              ))}
              <option value="UNLINKED">Direct / Opening Stock</option>
            </select>
          </div>

          <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-lg p-1">
            <button
              onClick={() => setSortBy('quantity')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${sortBy === 'quantity' ? 'bg-white shadow text-slate-900' : 'text-slate-500 hover:text-slate-700'}`}
            >
              Sort by Quantity
            </button>
            <button
              onClick={() => setSortBy('sales')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${sortBy === 'sales' ? 'bg-white shadow text-slate-900' : 'text-slate-500 hover:text-slate-700'}`}
            >
              Sort by Revenue
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center items-center h-48">
          <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center h-48 text-red-500">
          <AlertCircle className="w-10 h-10 mb-2" />
          <p>{error}</p>
        </div>
      ) : filteredData.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-48 text-slate-500">
          <ShoppingBag className="w-10 h-10 mb-2 text-slate-300" />
          <p>No medicines sold matching this filter.</p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase tracking-wider">Medicine Name</th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase tracking-wider">Distributor / Agency</th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase tracking-wider text-right">
                  <div className="flex items-center justify-end">
                    Quantity Sold
                    {sortBy === 'quantity' && <ArrowUpDown className="w-3 h-3 ml-1 text-indigo-500" />}
                  </div>
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase tracking-wider text-right">
                  <div className="flex items-center justify-end">
                    Total Sales
                    {sortBy === 'sales' && <ArrowUpDown className="w-3 h-3 ml-1 text-indigo-500" />}
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredData.map((item, idx) => (
                <tr key={idx} className="hover:bg-slate-50 transition-colors">
                  <td className="px-4 py-3 text-sm font-medium text-slate-900">{item.medicineName}</td>
                  <td className="px-4 py-3 text-xs">
                    {item.distributorName ? (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
                        <Building2 className="w-3 h-3 text-emerald-600 shrink-0" />
                        <span>{item.distributorName}</span>
                      </div>
                    ) : (
                      <span className="text-slate-400 font-medium">Direct / Opening Stock</span>
                    )}
                    {item.distributorPhone && (
                      <div className="text-[11px] text-slate-400 mt-0.5 pl-1">{item.distributorPhone}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm font-bold text-slate-700 text-right">{item.quantitySold}</td>
                  <td className="px-4 py-3 text-sm font-bold text-emerald-600 text-right">₹{item.totalSales.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
