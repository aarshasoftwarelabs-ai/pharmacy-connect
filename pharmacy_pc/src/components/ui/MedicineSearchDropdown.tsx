import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Search, Package, AlertCircle } from 'lucide-react';
import { Medicine } from '../../types/medicine';
import { getMedicineBillingMeta } from '../../utils/medicineDisplayUtils';

interface MedicineSearchDropdownProps {
  catalogue: Medicine[];
  value: string;
  onChange: (medicineName: string, selectedMedicine?: Medicine) => void;
  onEnterSubmit?: (rawValue: string) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  required?: boolean;
  showLeftIcon?: boolean;
  allowCustomEntry?: boolean;
  inputRef?: React.MutableRefObject<HTMLInputElement | null>;
  rightSlot?: React.ReactNode;
}

interface DropdownCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

export default function MedicineSearchDropdown({
  catalogue,
  value,
  onChange,
  onEnterSubmit,
  placeholder,
  className = '',
  inputClassName = '',
  required = true,
  showLeftIcon = true,
  allowCustomEntry = true,
  inputRef,
  rightSlot,
}: MedicineSearchDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState(value);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [coords, setCoords] = useState<DropdownCoords | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const internalInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const listRefs = useRef<Array<HTMLLIElement | null>>([]);

  // Sync internal state with external value changes
  useEffect(() => {
    setSearchTerm(value);
  }, [value]);

  const trimmedQuery = searchTerm.trim().toLowerCase();

  const filteredCatalogue = useMemo(() => {
    if (!trimmedQuery) return [];
    const scored: Array<{ med: Medicine; score: number }> = [];

    for (const m of catalogue) {
      const nameLower = (m.name || '').toLowerCase();
      const genericLower = (m.genericName || '').toLowerCase();
      const mfgLower = (m.manufacturer || '').toLowerCase();
      const skuLower = (m.sku || '').toLowerCase();
      const barcodeLower = (m.barcode || '').toLowerCase();
      const topBatchLower = (m.batchNumber || '').toLowerCase();
      const hasBatchMatch =
        topBatchLower === trimmedQuery ||
        topBatchLower.includes(trimmedQuery) ||
        Boolean(m.batches?.some(b => (b.batchNumber || '').toLowerCase().includes(trimmedQuery)));

      let score = 0;
      if (barcodeLower === trimmedQuery || skuLower === trimmedQuery || String(m.id) === searchTerm.trim()) {
        score = 100;
      } else if (nameLower === trimmedQuery) {
        score = 95;
      } else if (nameLower.startsWith(trimmedQuery) || skuLower.startsWith(trimmedQuery) || barcodeLower.startsWith(trimmedQuery)) {
        score = 80;
      } else if (nameLower.includes(trimmedQuery)) {
        score = 60;
      } else if (genericLower.includes(trimmedQuery)) {
        score = 45;
      } else if (hasBatchMatch) {
        score = 40;
      } else if (mfgLower.includes(trimmedQuery)) {
        score = 30;
      }

      if (score > 0) {
        scored.push({ med: m, score });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.med.name.localeCompare(b.med.name));
    return scored.slice(0, 50).map(s => s.med);
  }, [catalogue, trimmedQuery, searchTerm]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [trimmedQuery, filteredCatalogue.length]);

  const updatePosition = useCallback(() => {
    const anchor = containerRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const padding = 8;
    const desiredMax = 264;
    const spaceBelow = window.innerHeight - rect.bottom - padding;
    const spaceAbove = rect.top - padding;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const width = Math.min(Math.max(rect.width, 350), window.innerWidth - padding * 2);
    const left = Math.max(padding, Math.min(rect.left, window.innerWidth - width - padding));

    if (openUpward) {
      setCoords({
        bottom: window.innerHeight - rect.top + 4,
        left,
        width,
        maxHeight: Math.min(desiredMax, Math.max(140, spaceAbove - 4)),
      });
    } else {
      setCoords({
        top: rect.bottom + 4,
        left,
        width,
        maxHeight: Math.min(desiredMax, Math.max(140, spaceBelow - 4)),
      });
    }
  }, []);

  const shouldRenderDropdown = isOpen && trimmedQuery.length > 0;

  useEffect(() => {
    if (!shouldRenderDropdown) return;
    updatePosition();
    const handleReposition = () => updatePosition();
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [shouldRenderDropdown, filteredCatalogue.length, updatePosition]);

  // Close dropdown on outside click (checking both anchor container and portaled menu)
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      const inAnchor = containerRef.current?.contains(target);
      const inMenu = dropdownRef.current?.contains(target);
      if (!inAnchor && !inMenu) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!shouldRenderDropdown) return;
    const activeEl = listRefs.current[highlightedIndex];
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, shouldRenderDropdown]);

  const handleSelect = (medicine: Medicine) => {
    setSearchTerm(medicine.name);
    setIsOpen(false);
    onChange(medicine.name, medicine);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchTerm(val);
    setIsOpen(true);
    onChange(val);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey) {
      return;
    }

    if (e.key === 'Escape') {
      setIsOpen(false);
      return;
    }

    if (e.key === 'ArrowDown') {
      if (!isOpen && trimmedQuery.length > 0) setIsOpen(true);
      if (filteredCatalogue.length > 0) {
        e.preventDefault();
        setHighlightedIndex(prev => (prev + 1) % filteredCatalogue.length);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      if (filteredCatalogue.length > 0) {
        e.preventDefault();
        setHighlightedIndex(prev => (prev - 1 + filteredCatalogue.length) % filteredCatalogue.length);
      }
      return;
    }

    if (e.key === 'Enter') {
      if (shouldRenderDropdown && filteredCatalogue.length > 0) {
        e.preventDefault();
        const selected = filteredCatalogue[highlightedIndex] || filteredCatalogue[0];
        if (selected) {
          handleSelect(selected);
        }
        return;
      }
      if (onEnterSubmit && searchTerm.trim()) {
        e.preventDefault();
        setIsOpen(false);
        onEnterSubmit(searchTerm);
      }
    }
  };

  const activeInputRef = inputRef || internalInputRef;

  const portalDropdown =
    shouldRenderDropdown && coords
      ? createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              zIndex: 9999,
            }}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl overflow-y-auto overflow-x-hidden"
          >
            {filteredCatalogue.length > 0 ? (
              <ul className="py-1.5">
                {filteredCatalogue.map((med, idx) => {
                  const stockVal = Number(med.currentStock ?? med.stock ?? 0);
                  const meta = getMedicineBillingMeta(med);
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <li
                      key={med.id}
                      ref={el => {
                        listRefs.current[idx] = el;
                      }}
                      onMouseDown={e => {
                        e.preventDefault();
                        handleSelect(med);
                      }}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      className={`px-3.5 py-2 cursor-pointer flex justify-between items-center gap-3 border-b border-slate-100 last:border-0 transition-colors ${
                        isHighlighted ? 'bg-emerald-50' : 'hover:bg-emerald-50/70'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-800 text-sm flex items-center gap-1.5 flex-wrap">
                          <span className="truncate">{med.name}</span>
                          {med.strength && (
                            <span className="px-1.5 py-0.5 text-[10px] font-extrabold rounded-md bg-blue-100 text-blue-700 border border-blue-200 shrink-0">
                              {med.strength}
                            </span>
                          )}
                          {meta.expiryLabel && (
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-bold rounded-md border shrink-0 ${
                                meta.expiryStatus === 'EXPIRED'
                                  ? 'bg-red-50 text-red-700 border-red-200'
                                  : meta.expiryStatus === 'SOON'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              Exp: {meta.expiryLabel}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {med.genericName && <span className="font-medium text-slate-600">{med.genericName} • </span>}
                          {med.manufacturer || 'Generic'} • {med.dosageForm || med.category || 'Medicine'}
                          {(med.sku || med.barcode) && (
                            <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                              [{med.sku || med.barcode}]
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold text-emerald-600 text-sm">
                          ₹{meta.sellingPrice.toFixed(2)}
                        </div>
                        {meta.mrp > 0 && (
                          <div className="text-[10px] font-semibold text-slate-500">
                            MRP: ₹{meta.mrp.toFixed(2)}
                          </div>
                        )}
                        <div className={`text-[11px] font-semibold flex items-center justify-end ${stockVal > 0 ? 'text-slate-500' : 'text-rose-600'}`}>
                          {stockVal <= 0 ? (
                            <span className="flex items-center text-[10px] bg-rose-50 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded font-bold">
                              <AlertCircle className="w-2.5 h-2.5 mr-0.5" /> Out of Stock
                            </span>
                          ) : (
                            `Stock: ${stockVal}`
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="px-4 py-5 text-center text-slate-500 text-sm flex flex-col items-center">
                <Package className="w-7 h-7 mb-1.5 text-slate-300" />
                <span>No matching medicines found.</span>
                <span className="text-xs text-slate-400 mt-1 block">
                  {allowCustomEntry
                    ? 'Custom name will be saved.'
                    : 'Press Enter to look up barcode/SKU online.'}
                </span>
              </div>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <div className="relative">
        <input
          ref={activeInputRef}
          type="text"
          placeholder={placeholder || 'Search Medicine...'}
          value={searchTerm}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setIsOpen(true)}
          className={
            inputClassName ||
            `w-full ${showLeftIcon ? 'pl-9' : 'pl-3'} pr-3 py-2 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm bg-white transition-all shadow-sm`
          }
          required={required}
        />
        {showLeftIcon && <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400 pointer-events-none" />}
        {rightSlot}
      </div>
      {portalDropdown}
    </div>
  );
}
