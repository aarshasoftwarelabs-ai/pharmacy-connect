import { useMemo, useState, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
import { Bill } from '../../types/billing';

interface VisitsPerWeekChartProps {
  bills: Bill[];
  className?: string;
}

export default function VisitsPerWeekChart({ bills, className = '' }: VisitsPerWeekChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const weeklyVisits = useMemo(() => {
    const today = new Date();
    today.setHours(23, 59, 59, 999);

    return Array.from({ length: 12 }, (_, index) => {
      const weekEnd = new Date(today);
      weekEnd.setDate(today.getDate() - ((11 - index) * 7));
      const weekStart = new Date(weekEnd);
      weekStart.setDate(weekEnd.getDate() - 6);
      weekStart.setHours(0, 0, 0, 0);

      const visits = bills.filter((bill) => {
        if (bill.paymentStatus === 'CANCELLED') return false;
        const billDate = new Date(bill.createdAt);
        return billDate >= weekStart && billDate <= weekEnd;
      }).length;

      return {
        label: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][index % 7],
        visits,
        dateRange: `${weekStart.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${weekEnd.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`,
        isLatest: index === 11,
      };
    });
  }, [bills]);

  const maxVisits = Math.max(1, ...weeklyVisits.map((week) => week.visits));

  return (
    <div className={`bg-white rounded-[2rem] p-6 md:p-8 shadow-sm border border-slate-200/90 flex flex-col min-h-[430px] ${className}`}>
      <h3 className="text-sm font-bold text-slate-600 tracking-[0.04em] uppercase mb-4">
        Visits Per Week
      </h3>

      <div className="relative flex-1 min-h-[310px] flex items-end">
        <div className="absolute inset-x-0 bottom-[48px] top-3 flex items-end justify-between gap-2 sm:gap-3">
          {weeklyVisits.map((week, index) => {
            const heightPercent = Math.max(8, Math.round((week.visits / maxVisits) * 88));
            const isHovered = hoveredIndex === index;

            return (
              <div
                key={week.label}
                className="relative h-full flex-1 flex items-end justify-center cursor-pointer"
                onMouseEnter={() => setHoveredIndex(index)}
                onMouseLeave={() => setHoveredIndex(null)}
              >
                {isHovered && (
                  <div className="absolute bottom-[calc(var(--bar-height)+18px)] z-30 mb-2 rounded-xl bg-slate-900 px-3 py-2 text-center text-white shadow-xl"
                    style={{ '--bar-height': `${heightPercent}%` } as CSSProperties}
                  >
                    <div className="text-[10px] text-slate-300">{week.dateRange}</div>
                    <div className="text-sm font-black">{week.visits} visits</div>
                  </div>
                )}

                <motion.div
                  initial={{ height: 0 }}
                  animate={{ height: `${heightPercent}%` }}
                  transition={{ duration: 0.65, delay: index * 0.055, ease: [0.34, 1.56, 0.64, 1] }}
                  className={`w-full max-w-[58px] rounded-t-2xl transition-all duration-200 ${
                    week.isLatest
                      ? 'bg-[#F9B765]'
                      : isHovered
                        ? 'bg-[#0F4A57] shadow-lg ring-2 ring-teal-100'
                        : 'bg-[#123D49]'
                  }`}
                />
              </div>
            );
          })}
        </div>

        <div className="absolute inset-x-0 bottom-0 flex justify-between gap-2 sm:gap-3">
          {weeklyVisits.map((week, index) => (
            <div
              key={week.label}
              className="flex-1 text-center"
              onMouseEnter={() => setHoveredIndex(index)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              <span className={`inline-flex h-9 min-w-10 items-center justify-center rounded-xl text-xs font-bold ${
                week.isLatest
                  ? 'bg-[#CDEFE8] px-2 text-slate-700'
                  : hoveredIndex === index
                    ? 'bg-slate-100 px-2 text-slate-800'
                    : 'text-slate-600'
              }`}>
                {week.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
