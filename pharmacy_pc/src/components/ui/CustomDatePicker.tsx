import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface CustomDatePickerProps {
  value: string;
  onChange: (date: string) => void;
  placeholder?: string;
  className?: string;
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

export default function CustomDatePicker({ value, onChange, placeholder = "Select date", className = "" }: CustomDatePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [currentDate, setCurrentDate] = useState(() => parseLocalDate(value) || new Date());
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({ top: 0, left: 0, openUp: false });
  const triggerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parsed = parseLocalDate(value);
    if (parsed) {
      setCurrentDate(parsed);
    }
  }, [value]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const POPUP_WIDTH = 288;
    const POPUP_HEIGHT = 340;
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
  }, []);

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

  const getDaysInMonth = (year: number, month: number) => {
    return new Date(year, month + 1, 0).getDate();
  };

  const getFirstDayOfMonth = (year: number, month: number) => {
    return new Date(year, month, 1).getDay();
  };

  const handlePrevMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  const handleNextMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  const handleDateSelect = (day: number) => {
    const date = new Date(currentDate.getFullYear(), currentDate.getMonth(), day);
    
    // Format to YYYY-MM-DD local time
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    
    onChange(`${year}-${month}-${d}`);
    setIsOpen(false);
  };

  const setToday = (e: React.MouseEvent) => {
    e.stopPropagation();
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    onChange(`${year}-${month}-${d}`);
    setIsOpen(false);
  };

  const renderCalendar = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const daysInMonth = getDaysInMonth(year, month);
    const firstDay = getFirstDayOfMonth(year, month);
    const startDay = firstDay === 0 ? 6 : firstDay - 1; // Adjust for Monday start

    const days = [];
    const weekDays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

    // Empty cells
    for (let i = 0; i < startDay; i++) {
      days.push(<div key={`empty-${i}`} className="h-8 w-8"></div>);
    }

    // Date cells
    const selectedDate = parseLocalDate(value);
    const today = new Date();

    for (let day = 1; day <= daysInMonth; day++) {
      const isSelected = selectedDate && 
        selectedDate.getDate() === day && 
        selectedDate.getMonth() === month && 
        selectedDate.getFullYear() === year;
      
      const isToday = today.getDate() === day && 
        today.getMonth() === month && 
        today.getFullYear() === year;

      days.push(
        <button
          type="button"
          key={day}
          onClick={(e) => { e.stopPropagation(); handleDateSelect(day); }}
          className={`h-8 w-8 flex items-center justify-center rounded-full text-sm font-medium transition-all duration-200 
            ${isSelected 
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
        <div className="flex justify-between items-center mb-4">
          <button 
            type="button"
            onClick={handlePrevMonth}
            className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="font-bold text-slate-800 text-sm">
            {currentDate.toLocaleString('default', { month: 'long', year: 'numeric' })}
          </div>
          <button 
            type="button"
            onClick={handleNextMonth}
            className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
        
        <div className="grid grid-cols-7 gap-1 mb-2">
          {weekDays.map(day => (
            <div key={day} className="h-8 w-8 flex items-center justify-center text-xs font-semibold text-slate-400">
              {day}
            </div>
          ))}
        </div>
        
        <div className="grid grid-cols-7 gap-1 place-items-center">
          {days}
        </div>

        <div className="flex justify-between items-center mt-4 pt-3 border-t border-slate-100">
          <button 
            type="button"
            onClick={(e) => { e.stopPropagation(); onChange(''); setIsOpen(false); }}
            className="text-xs font-semibold text-slate-400 hover:text-slate-600 transition-colors"
          >
            Clear
          </button>
          <button 
            type="button"
            onClick={setToday}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg transition-colors"
          >
            Today
          </button>
        </div>
      </div>
    );
  };

  const parsedDisplay = parseLocalDate(value);
  const displayDate = parsedDisplay ? parsedDisplay.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';

  const calendarPopup = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={popupRef}
          initial={{ opacity: 0, y: coords.openUp ? -8 : 8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: coords.openUp ? -8 : 8, scale: 0.96 }}
          transition={{ duration: 0.15, ease: "easeOut" }}
          className="fixed z-[9999] bg-white rounded-2xl shadow-2xl shadow-indigo-900/15 border border-slate-200 overflow-hidden w-72"
          style={{
            top: coords.top,
            left: coords.left,
            transformOrigin: coords.openUp ? "bottom left" : "top left"
          }}
        >
          {renderCalendar()}
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div className={`relative ${className}`} ref={triggerRef}>
      <div 
        className={`w-full bg-white border ${isOpen ? 'border-indigo-500 ring-2 ring-indigo-500/20' : 'border-slate-200'} rounded-xl text-xs sm:text-sm transition-all flex items-center cursor-pointer overflow-hidden group`}
        onClick={() => {
          if (!isOpen) updatePosition();
          setIsOpen(!isOpen);
        }}
      >
        <div className={`flex items-center justify-center w-8 h-full border-r border-slate-100 py-2.5 ${isOpen ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-50 text-slate-400 group-hover:text-indigo-500 group-hover:bg-indigo-50/50'} transition-colors`}>
          <CalendarIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </div>
        <div className="flex-1 px-2 py-2.5 font-medium text-slate-700 truncate tracking-tight">
          {displayDate || <span className="text-slate-400 font-normal">{placeholder}</span>}
        </div>
      </div>

      {typeof document !== 'undefined' ? createPortal(calendarPopup, document.body) : calendarPopup}
    </div>
  );
}
