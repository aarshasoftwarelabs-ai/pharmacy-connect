import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface CustomDatePickerProps {
  value: string;
  onChange: (date: string) => void;
  placeholder?: string;
  className?: string;
  mode?: 'date' | 'expiry';
  compact?: boolean;
  highlightMissing?: boolean;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

function formatYmd(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseLocalDate(value: string): Date | null {
  if (!value) return null;
  const isoMatch = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  }
  const parsed = new Date(value);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function formatInputText(value: string, mode: 'date' | 'expiry'): string {
  const parsed = parseLocalDate(value);
  if (!parsed) return '';
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const year = parsed.getFullYear();
  if (mode === 'expiry') {
    return `${month}/${year}`;
  }
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${day}-${month}-${year}`;
}

function tryParseTypedInput(raw: string, mode: 'date' | 'expiry'): string | null {
  const clean = raw.trim();
  if (!clean) return '';

  if (mode === 'expiry') {
    const mmYyyy = clean.match(/^(\d{1,2})[\/\-](\d{4})$/);
    if (mmYyyy) {
      const m = Number(mmYyyy[1]);
      const y = Number(mmYyyy[2]);
      if (m >= 1 && m <= 12 && y >= 2000 && y <= 2099) {
        return `${y}-${String(m).padStart(2, '0')}-01`;
      }
    }
    const mmYy = clean.match(/^(\d{1,2})[\/\-](\d{2})$/);
    if (mmYy) {
      const m = Number(mmYy[1]);
      const y = 2000 + Number(mmYy[2]);
      if (m >= 1 && m <= 12) {
        return `${y}-${String(m).padStart(2, '0')}-01`;
      }
    }
    const digits = clean.replace(/\D/g, '');
    if (digits.length === 4) {
      const m = Number(digits.slice(0, 2));
      const y = 2000 + Number(digits.slice(2, 4));
      if (m >= 1 && m <= 12) return `${y}-${String(m).padStart(2, '0')}-01`;
    }
    if (digits.length === 6) {
      const m = Number(digits.slice(0, 2));
      const y = Number(digits.slice(2, 6));
      if (m >= 1 && m <= 12 && y >= 2000 && y <= 2099) {
        return `${y}-${String(m).padStart(2, '0')}-01`;
      }
    }
    return null;
  }

  // Date mode: accept YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY, or 8-digit DDMMYYYY
  const iso = clean.match(/^(\d{4})[\-\/](\d{1,2})[\-\/](\d{1,2})$/);
  if (iso) {
    const y = Number(iso[1]), m = Number(iso[2]), d = Number(iso[3]);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return formatYmd(dt);
    }
  }

  const dmy = clean.match(/^(\d{1,2})[\-\/](\d{1,2})[\-\/](\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]), m = Number(dmy[2]), y = Number(dmy[3]);
    const dt = new Date(y, m - 1, d);
    if (y >= 1900 && y <= 2099 && dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return formatYmd(dt);
    }
  }

  const digits = clean.replace(/\D/g, '');
  if (digits.length === 8) {
    const d = Number(digits.slice(0, 2));
    const m = Number(digits.slice(2, 4));
    const y = Number(digits.slice(4, 8));
    const dt = new Date(y, m - 1, d);
    if (y >= 1900 && y <= 2099 && dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return formatYmd(dt);
    }
  }
  return null;
}

export default function CustomDatePicker({
  value,
  onChange,
  placeholder,
  className = '',
  mode = 'date',
  compact = false,
  highlightMissing = false,
}: CustomDatePickerProps) {
  const effectivePlaceholder = placeholder || (mode === 'expiry' ? 'MM/YYYY' : 'dd-mm-yyyy');
  const [isOpen, setIsOpen] = useState(false);
  const [currentDate, setCurrentDate] = useState(() => parseLocalDate(value) || new Date());
  const [textInput, setTextInput] = useState(() => formatInputText(value, mode));
  const [isFocused, setIsFocused] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({ top: 0, left: 0, openUp: false });
  const triggerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parsed = parseLocalDate(value);
    if (parsed) {
      setCurrentDate(parsed);
    }
    if (!isFocused) {
      setTextInput(formatInputText(value, mode));
    }
  }, [value, mode, isFocused]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const POPUP_WIDTH = 288;
    const POPUP_HEIGHT = mode === 'expiry' ? 280 : 350;
    const MARGIN = 12;

    let left = rect.left;
    if (left + POPUP_WIDTH > window.innerWidth - MARGIN) {
      left = Math.max(MARGIN, rect.right - POPUP_WIDTH);
    }
    if (left + POPUP_WIDTH > window.innerWidth - MARGIN) {
      left = Math.max(MARGIN, window.innerWidth - POPUP_WIDTH - MARGIN);
    }

    const spaceBelow = window.innerHeight - rect.bottom - MARGIN;
    const spaceAbove = rect.top - MARGIN;
    const openUp = spaceBelow < POPUP_HEIGHT && spaceAbove > spaceBelow;
    const top = openUp
      ? Math.max(MARGIN, rect.top - Math.min(POPUP_HEIGHT, spaceAbove) - 6)
      : Math.min(window.innerHeight - POPUP_HEIGHT - MARGIN, rect.bottom + 6);

    setCoords({ top, left, openUp });
  }, [mode]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        (!popupRef.current || !popupRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let next = e.target.value;

    // Gentle auto-separator while typing pure digits so chemists can type 0828 or 17122026 fast
    if (mode === 'expiry' && /^\d{3,4}$/.test(next) && next.length > textInput.length) {
      next = `${next.slice(0, 2)}/${next.slice(2)}`;
    } else if (mode === 'date' && /^\d{3,8}$/.test(next) && next.length > textInput.length) {
      if (next.length <= 4) {
        next = `${next.slice(0, 2)}-${next.slice(2)}`;
      } else {
        next = `${next.slice(0, 2)}-${next.slice(2, 4)}-${next.slice(4)}`;
      }
    }

    setTextInput(next);
    if (!next.trim()) {
      onChange('');
      return;
    }
    const parsed = tryParseTypedInput(next, mode);
    if (parsed !== null) {
      onChange(parsed);
    }
  };

  const handleTextBlur = () => {
    setIsFocused(false);
    const parsed = tryParseTypedInput(textInput, mode);
    if (parsed !== null) {
      if (parsed !== value) onChange(parsed);
      setTextInput(formatInputText(parsed, mode));
    } else {
      setTextInput(formatInputText(value, mode));
    }
  };

  const applyDateAndClose = (formatted: string) => {
    onChange(formatted);
    setTextInput(formatInputText(formatted, mode));
    setIsOpen(false);
  };

  const handlePrevMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  const handleNextMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  const setQuickOffsetDays = (e: React.MouseEvent, offsetDays: number) => {
    e.stopPropagation();
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    applyDateAndClose(formatYmd(d));
  };

  const setQuickExpiryYears = (e: React.MouseEvent, addYears: number) => {
    e.stopPropagation();
    const d = new Date();
    const y = d.getFullYear() + addYears;
    const m = String(d.getMonth() + 1).padStart(2, '0');
    applyDateAndClose(`${y}-${m}-01`);
  };

  const renderExpiryPicker = () => {
    const viewYear = currentDate.getFullYear();
    const nowYear = new Date().getFullYear();
    const startYear = Math.min(nowYear, viewYear) - 1;
    const quickYears = Array.from({ length: 8 }, (_, idx) => startYear + idx);
    const selectedDate = parseLocalDate(value);

    return (
      <div className="p-4 w-72">
        <div className="flex items-center justify-between mb-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCurrentDate(new Date(viewYear - 1, currentDate.getMonth(), 1));
            }}
            className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 transition-colors"
            title="Previous year"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            Select Expiry ({viewYear})
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCurrentDate(new Date(viewYear + 1, currentDate.getMonth(), 1));
            }}
            className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 transition-colors"
            title="Next year"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Year Quick Pills */}
        <div className="grid grid-cols-4 gap-1.5 mb-3">
          {quickYears.map((yr) => {
            const active = yr === viewYear;
            return (
              <button
                type="button"
                key={yr}
                onClick={(e) => {
                  e.stopPropagation();
                  setCurrentDate(new Date(yr, currentDate.getMonth(), 1));
                }}
                className={`py-1.5 rounded-lg text-xs font-bold transition-all ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700'
                }`}
              >
                {yr}
              </button>
            );
          })}
        </div>

        {/* 12 Months Grid */}
        <div className="grid grid-cols-3 gap-1.5">
          {MONTHS_SHORT.map((label, mIdx) => {
            const isSelected =
              selectedDate &&
              selectedDate.getFullYear() === viewYear &&
              selectedDate.getMonth() === mIdx;
            return (
              <button
                type="button"
                key={label}
                onClick={(e) => {
                  e.stopPropagation();
                  applyDateAndClose(`${viewYear}-${String(mIdx + 1).padStart(2, '0')}-01`);
                }}
                className={`py-2 rounded-xl text-xs font-bold transition-all ${
                  isSelected
                    ? 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-200'
                    : 'bg-slate-50 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 border border-slate-200/70'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Quick Expiry Footer */}
        <div className="flex items-center justify-between gap-1.5 mt-3 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              applyDateAndClose('');
            }}
            className="text-xs font-semibold text-slate-400 hover:text-slate-600 transition-colors"
          >
            Clear
          </button>
          <div className="flex items-center gap-1.5">
            {[1, 2, 3].map((yrs) => (
              <button
                type="button"
                key={yrs}
                onClick={(e) => setQuickExpiryYears(e, yrs)}
                className="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2 py-1 rounded-lg transition-colors"
              >
                +{yrs} Yr
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const renderCalendar = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDay = new Date(year, month, 1).getDay();
    const startDay = firstDay === 0 ? 6 : firstDay - 1;

    const days = [];
    const weekDays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
    const yearsList = Array.from({ length: 16 }, (_, idx) => 2020 + idx);

    for (let i = 0; i < startDay; i++) {
      days.push(<div key={`empty-${i}`} className="h-8 w-8"></div>);
    }

    const selectedDate = parseLocalDate(value);
    const today = new Date();

    for (let day = 1; day <= daysInMonth; day++) {
      const isSelected =
        selectedDate &&
        selectedDate.getDate() === day &&
        selectedDate.getMonth() === month &&
        selectedDate.getFullYear() === year;

      const isToday =
        today.getDate() === day &&
        today.getMonth() === month &&
        today.getFullYear() === year;

      days.push(
        <button
          type="button"
          key={day}
          onClick={(e) => {
            e.stopPropagation();
            applyDateAndClose(formatYmd(new Date(year, month, day)));
          }}
          className={`h-8 w-8 flex items-center justify-center rounded-full text-sm font-medium transition-all duration-200 
            ${
              isSelected
                ? 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-200 transform scale-110'
                : isToday
                ? 'bg-slate-100 text-indigo-600 border border-indigo-200'
                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 hover:scale-110'
            }`}
        >
          {day}
        </button>
      );
    }

    return (
      <div className="p-4 w-72">
        <div className="flex justify-between items-center gap-1 mb-3">
          <button
            type="button"
            onClick={handlePrevMonth}
            className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 transition-colors shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1">
            <select
              value={month}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setCurrentDate(new Date(year, Number(e.target.value), 1))}
              className="text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200/70 rounded-lg px-1.5 py-1 outline-none cursor-pointer"
            >
              {MONTHS_LONG.map((mName, idx) => (
                <option key={mName} value={idx}>
                  {mName}
                </option>
              ))}
            </select>
            <select
              value={year}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setCurrentDate(new Date(Number(e.target.value), month, 1))}
              className="text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200/70 rounded-lg px-1.5 py-1 outline-none cursor-pointer"
            >
              {yearsList.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleNextMonth}
            className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 transition-colors shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 mb-2">
          {weekDays.map((day) => (
            <div key={day} className="h-8 w-8 flex items-center justify-center text-xs font-semibold text-slate-400">
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1 place-items-center">{days}</div>

        <div className="flex justify-between items-center mt-3 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              applyDateAndClose('');
            }}
            className="text-xs font-semibold text-slate-400 hover:text-slate-600 transition-colors"
          >
            Clear
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => setQuickOffsetDays(e, -1)}
              className="text-xs font-semibold text-slate-600 hover:text-indigo-700 bg-slate-100 hover:bg-indigo-50 px-2.5 py-1.5 rounded-lg transition-colors"
            >
              Yesterday
            </button>
            <button
              type="button"
              onClick={(e) => setQuickOffsetDays(e, 0)}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg transition-colors"
            >
              Today
            </button>
          </div>
        </div>
      </div>
    );
  };

  const calendarPopup = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={popupRef}
          initial={{ opacity: 0, y: coords.openUp ? -8 : 8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: coords.openUp ? -8 : 8, scale: 0.96 }}
          transition={{ duration: 0.15, ease: 'easeOut' }}
          className="fixed z-[9999] bg-white rounded-2xl shadow-2xl shadow-indigo-900/15 border border-slate-200 overflow-hidden w-72"
          style={{
            top: coords.top,
            left: coords.left,
            transformOrigin: coords.openUp ? 'bottom left' : 'top left',
          }}
        >
          {mode === 'expiry' ? renderExpiryPicker() : renderCalendar()}
        </motion.div>
      )}
    </AnimatePresence>
  );

  const borderClasses = highlightMissing
    ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-200'
    : isOpen || isFocused
    ? 'border-indigo-500 ring-2 ring-indigo-500/20 bg-white'
    : 'border-slate-200 bg-white';

  return (
    <div className={`relative ${className}`} ref={triggerRef}>
      <div
        className={`w-full border ${borderClasses} ${
          compact ? 'rounded-lg text-xs' : 'rounded-xl text-xs sm:text-sm'
        } transition-all flex items-center cursor-pointer overflow-hidden group`}
        onClick={() => {
          if (!isOpen) updatePosition();
          setIsOpen(true);
        }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (!isOpen) updatePosition();
            setIsOpen((prev) => !prev);
          }}
          title={mode === 'expiry' ? 'Pick expiry month & year' : 'Pick date'}
          className={`flex items-center justify-center ${
            compact ? 'w-7 py-1.5' : 'w-8 py-2.5'
          } h-full border-r border-slate-100 shrink-0 ${
            highlightMissing
              ? 'bg-amber-100/70 text-amber-700'
              : isOpen
              ? 'bg-indigo-50 text-indigo-600'
              : 'bg-slate-50 text-slate-400 group-hover:text-indigo-500 group-hover:bg-indigo-50/50'
          } transition-colors`}
        >
          <CalendarIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </button>

        <input
          type="text"
          value={textInput}
          placeholder={effectivePlaceholder}
          onFocus={() => {
            setIsFocused(true);
            updatePosition();
          }}
          onChange={handleTextChange}
          onBlur={handleTextBlur}
          className={`w-full min-w-0 bg-transparent outline-none font-medium ${
            highlightMissing ? 'text-amber-900 placeholder:text-amber-600' : 'text-slate-700 placeholder:text-slate-400'
          } ${compact ? 'px-2 py-1 text-xs' : 'px-2 py-2.5'} tracking-tight`}
        />
      </div>

      {typeof document !== 'undefined' ? createPortal(calendarPopup, document.body) : calendarPopup}
    </div>
  );
}
