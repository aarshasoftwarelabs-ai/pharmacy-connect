import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Printer, FileText, MessageCircle, FileDown } from 'lucide-react';
import { Bill } from '../../types/billing';
import { printBill, exportBillPdf } from '../../utils/printUtils';
import { sendWhatsAppBill } from '../../utils/whatsappUtils';
import { AudioAlert } from '../../utils/audioAlertService';
import { PharmacyService } from '../../services/pharmacyService';
import { getPharmacyId } from '../../config/development';

interface Props {
  bill: Bill;
  onClose: () => void;
}

export default function ReceiptAnimation({ bill, onClose }: Props) {
  // Check if auto-print receipt is explicitly enabled in Settings
  const isAutoPrintActive = () => {
    try {
      const saved = localStorage.getItem('auto_print_receipt');
      if (saved !== null) return saved === 'true';
      const appSettings = localStorage.getItem('pharmacy_app_settings');
      if (appSettings) {
        const parsed = JSON.parse(appSettings);
        return parsed.autoPrintReceipts === true;
      }
    } catch (_) {}
    return false;
  };

  const autoPrintEnabled = isAutoPrintActive();
  // When Auto-Print is OFF, immediately be 'ready' (no fake printing animation or delay)
  const [stage, setStage] = useState<'printing' | 'ready'>(() => autoPrintEnabled ? 'printing' : 'ready');
  const [printFormat, setPrintFormat] = useState<'A4' | 'THERMAL_80MM' | 'THERMAL_58MM'>(() => {
    const defaultFormat = localStorage.getItem('default_printer_format');
    if (defaultFormat === 'THERMAL_58MM') return 'THERMAL_58MM';
    if (defaultFormat === 'A4') return 'A4';
    return 'THERMAL_80MM';
  });
  const [pharmacyName, setPharmacyName] = useState('DavaSetu Pharmacy');
  const [ownerName, setOwnerName] = useState('Admin');
  const storeMetaRef = useRef({ pharmacyName: 'DavaSetu Pharmacy', ownerName: 'Admin' });

  useEffect(() => {
    AudioAlert.playSuccessChime();
    const syncLocalStoreMeta = () => {
      const localData = localStorage.getItem('pharmacy_profile_data');
      if (localData) {
        try {
          const parsed = JSON.parse(localData);
          if (parsed.name) storeMetaRef.current.pharmacyName = parsed.name;
          if (parsed.ownerName) storeMetaRef.current.ownerName = parsed.ownerName;
          setPharmacyName(storeMetaRef.current.pharmacyName);
          setOwnerName(storeMetaRef.current.ownerName);
        } catch(e) {}
      }
    };
    syncLocalStoreMeta();

    // Load Pharmacy details
    PharmacyService.getPharmacyProfile(getPharmacyId())
      .then(profile => {
        let pName = profile?.name || storeMetaRef.current.pharmacyName;
        let oName = profile?.ownerName || storeMetaRef.current.ownerName;
        
        const localData = localStorage.getItem('pharmacy_profile_data');
        if (localData) {
          try {
            const parsed = JSON.parse(localData);
            if (parsed.name) pName = parsed.name;
            if (parsed.ownerName) oName = parsed.ownerName;
          } catch(e) {}
        }
        storeMetaRef.current = { pharmacyName: pName, ownerName: oName };
        setPharmacyName(pName);
        setOwnerName(oName);
      })
      .catch(() => {});

    // Only run printing timer and auto-print call if Auto-Print toggle is ON
    if (autoPrintEnabled) {
      const timer = setTimeout(() => {
        setStage('ready');
        setTimeout(() => {
          printBill(bill, printFormat, storeMetaRef.current.pharmacyName, storeMetaRef.current.ownerName);
        }, 300);
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [autoPrintEnabled]);

  const isThermal = printFormat === 'THERMAL_80MM' || printFormat === 'THERMAL_58MM';

  return (
    <div className="flex flex-col items-center justify-center p-8 bg-slate-50 min-h-[450px] rounded-2xl relative overflow-hidden">

       <div className="relative w-full h-80 flex flex-col items-center justify-center">
          {isThermal ? (
            <>
              {/* Printer Top */}
              <div className="w-64 h-4 bg-slate-800 rounded-t-xl z-20"></div>
              
              {/* Receipt Wrapper */}
              <div className="w-56 h-[300px] overflow-hidden relative z-10 bg-transparent flex justify-center">
                 <div className="w-full bg-white shadow-lg border border-slate-200 p-4 absolute top-0" style={{ animation: autoPrintEnabled ? 'printSlideDown 1.2s ease-out forwards' : 'none' }}>
                    <div className="text-center mb-3">
                      <h4 className="font-bold text-slate-900 text-lg leading-tight">{pharmacyName}</h4>
                      <p className="text-xs text-slate-500 font-mono mt-1">{bill.billNumber}</p>
                    </div>
                    
                    <div className="border-t border-dashed border-slate-300 py-2 mb-2">
                      <p className="text-xs font-medium text-slate-700 truncate">Cust: {bill.customerName}</p>
                    </div>

                    <div className="space-y-1 mb-2 max-h-24 overflow-hidden">
                      {bill.items?.map((item: any, idx: number) => (
                        <div key={idx} className="flex justify-between text-[10px] text-slate-600">
                          <span className="truncate pr-2">{item.medicineName} x{item.quantity}</span>
                          <span>₹{(item.quantity * item.unitPrice).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-dashed border-slate-300 pt-2 flex justify-between items-center mt-2">
                      <span className="font-bold text-slate-800 text-sm">Total</span>
                      <span className="font-bold text-indigo-600 text-sm">₹{Number(bill.total).toFixed(2)}</span>
                    </div>
                 </div>
              </div>
              
              {/* Printer Bottom */}
              <div className="w-64 h-10 bg-slate-700 rounded-b-xl z-20 shadow-xl flex items-center justify-center">
                 <div className="w-48 h-1.5 bg-slate-900 rounded-full opacity-50"></div>
              </div>
            </>
          ) : (
            /* A4 Preview */
            <div className="w-64 h-[340px] bg-white shadow-xl border border-slate-200 rounded-sm p-4 flex flex-col relative overflow-hidden opacity-0" style={{ animation: 'printScaleUp 0.8s ease-out forwards' }}>
               
               {/* Header */}
               <div className="flex justify-between items-start mb-3 border-b border-slate-200 pb-2">
                 <div>
                   {bill.billType === 'ONLINE' ? (
                     <div className="flex items-center gap-1">
                       <div className="w-4 h-4 bg-emerald-500 rounded flex items-center justify-center text-white text-[8px] font-bold">+</div>
                       <div>
                         <h4 className="font-bold text-emerald-900 text-[10px] m-0 leading-none">DavaSetu</h4>
                         <p className="text-[6px] text-emerald-600 m-0">Online Pharmacy</p>
                       </div>
                     </div>
                   ) : (
                     <div>
                       <h4 className="font-bold text-slate-800 text-[10px] m-0 leading-none">{pharmacyName}</h4>
                       <p className="text-[6px] text-slate-500 m-0 mt-0.5">Proprietor: {ownerName}</p>
                     </div>
                   )}
                 </div>
                 <div className="text-right">
                   <h5 className="font-bold text-slate-800 text-[8px] m-0 tracking-widest uppercase">Invoice</h5>
                   <p className="text-[6px] text-slate-500 m-0 mt-0.5">#{bill.billNumber}</p>
                   <p className="text-[6px] text-slate-500 m-0">{new Date(bill.createdAt).toLocaleDateString()}</p>
                 </div>
               </div>
               
               {/* Customer */}
               <div className="mb-3">
                 <p className="text-[6px] text-slate-400 uppercase tracking-wide m-0 mb-0.5">Billed To</p>
                 <p className="text-[8px] font-bold text-slate-800 m-0">{bill.customerName}</p>
                 {bill.customerPhone && <p className="text-[7px] text-slate-600 m-0">{bill.customerPhone}</p>}
               </div>
               
               {/* Table */}
               <div className="flex-1">
                 <table className="w-full text-left border-collapse">
                   <thead>
                     <tr className="bg-slate-50 border-y border-slate-200">
                       <th className="py-1 text-[6px] font-semibold text-slate-500 w-[10%]">Sr.</th>
                       <th className="py-1 text-[6px] font-semibold text-slate-500 w-[50%]">Item</th>
                       <th className="py-1 text-[6px] font-semibold text-slate-500 w-[15%] text-center">Qty</th>
                       <th className="py-1 text-[6px] font-semibold text-slate-500 w-[25%] text-right">Amt</th>
                     </tr>
                   </thead>
                   <tbody>
                     {bill.items?.slice(0, 5).map((item: any, idx: number) => (
                       <tr key={idx} className="border-b border-slate-100">
                         <td className="py-1 text-[6px] text-slate-500">{idx + 1}</td>
                         <td className="py-1 text-[7px] text-slate-800 font-medium truncate max-w-[80px]">{item.medicineName}</td>
                         <td className="py-1 text-[7px] text-slate-600 text-center">{item.quantity}</td>
                         <td className="py-1 text-[7px] text-slate-800 text-right">₹{item.lineTotal}</td>
                       </tr>
                     ))}
                     {bill.items && bill.items.length > 5 && (
                       <tr>
                         <td colSpan={4} className="py-1 text-[6px] text-slate-400 text-center italic">... and more items</td>
                       </tr>
                     )}
                   </tbody>
                 </table>
               </div>

               {/* Totals */}
               <div className="mt-auto border-t border-slate-200 pt-2 flex flex-col items-end w-full">
                 <div className="w-1/2">
                   <div className="flex justify-between text-[7px] text-slate-600 mb-0.5">
                     <span>Subtotal:</span>
                     <span>₹{bill.subtotal}</span>
                   </div>
                   <div className="flex justify-between text-[7px] text-slate-600 mb-1 border-b border-slate-100 pb-1">
                     <span>Discount:</span>
                     <span className="text-red-500">-₹{bill.discount}</span>
                   </div>
                   <div className="flex justify-between text-[9px] font-bold text-slate-900 mt-1">
                     <span>Total:</span>
                     <span className="text-indigo-600">₹{bill.total}</span>
                   </div>
                 </div>
               </div>
            </div>
          )}
       </div>

       {/* Status Text & Buttons */}
       <div className="mt-6 flex flex-col items-center min-h-[120px] w-full z-30">
          {stage === 'printing' ? (
             <div className="flex items-center text-indigo-600 animate-pulse mt-4">
                <Printer className="w-5 h-5 mr-2 animate-bounce" />
                <span className="font-medium">Auto-Printing Thermal Slip...</span>
             </div>
          ) : (
                <div className="flex flex-col items-center w-full animate-fade-in" style={{ animation: 'fadeIn 0.5s ease-out forwards' }}>
                   <div className="flex items-center text-emerald-600 mb-1">
                      <CheckCircle2 className="w-5 h-5 mr-2" />
                      <span className="font-bold text-base">Bill Generated Successfully!</span>
                   </div>
                   {!autoPrintEnabled && (
                      <p className="text-xs text-slate-500 mb-3 flex items-center gap-1.5 font-medium">
                        <span className="w-2 h-2 rounded-full bg-slate-400" />
                        Auto-Print is OFF • Click "Print Slip" below if a paper slip is needed
                      </p>
                   )}
                   
                   {/* Format Switcher */}
                   <div className="flex bg-slate-100 p-1 rounded-xl mb-4 w-full max-w-md">
                     <button
                       onClick={() => setPrintFormat('A4')}
                       className={`flex-1 flex items-center justify-center py-1.5 text-xs font-bold rounded-lg transition-all ${printFormat === 'A4' ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-500 hover:text-slate-700'}`}
                     >
                       <FileText className="w-3.5 h-3.5 mr-1" /> A4 Invoice
                     </button>
                     <button
                       onClick={() => setPrintFormat('THERMAL_80MM')}
                       className={`flex-1 flex items-center justify-center py-1.5 text-xs font-bold rounded-lg transition-all ${printFormat === 'THERMAL_80MM' ? 'bg-white shadow-sm text-emerald-700' : 'text-slate-500 hover:text-slate-700'}`}
                     >
                       <Printer className="w-3.5 h-3.5 mr-1" /> 80mm POS
                     </button>
                     <button
                       onClick={() => setPrintFormat('THERMAL_58MM')}
                       className={`flex-1 flex items-center justify-center py-1.5 text-xs font-bold rounded-lg transition-all ${printFormat === 'THERMAL_58MM' ? 'bg-white shadow-sm text-emerald-700' : 'text-slate-500 hover:text-slate-700'}`}
                     >
                       <Printer className="w-3.5 h-3.5 mr-1" /> 58mm POS
                     </button>
                   </div>

                   {/* Action Buttons */}
                   <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 justify-center w-full max-w-xl">
                      <button 
                        onClick={() => printBill(bill, printFormat, pharmacyName, ownerName)}
                        className="flex items-center justify-center px-3 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-md text-xs sm:text-sm font-bold transition-all"
                      >
                         <Printer className="w-4 h-4 mr-1.5" /> Print Slip
                      </button>

                      <button 
                        onClick={() => exportBillPdf(bill, printFormat, pharmacyName, ownerName)}
                        className="flex items-center justify-center px-3 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-md text-xs sm:text-sm font-bold transition-all"
                      >
                         <FileDown className="w-4 h-4 mr-1.5" /> Save PDF
                      </button>

                      <button 
                        onClick={() => sendWhatsAppBill(bill, bill.customerPhone, pharmacyName, printFormat)}
                        className="flex items-center justify-center px-3 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-md text-xs sm:text-sm font-bold transition-all"
                      >
                         <MessageCircle className="w-4 h-4 mr-1.5" /> WhatsApp PDF
                      </button>

                      <button 
                        onClick={onClose} 
                        className="px-3 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl shadow-md text-xs sm:text-sm font-bold transition-all text-center"
                      >
                         Done (New Bill)
                      </button>
                   </div>
                </div>
          )}
       </div>
       <style>{`
         @keyframes printSlideDown {
           from { transform: translateY(-100%); }
           to { transform: translateY(0); }
         }
         @keyframes printScaleUp {
           from { transform: scale(0.95); opacity: 0; }
           to { transform: scale(1); opacity: 1; }
         }
         @keyframes fadeIn {
           from { opacity: 0; transform: translateY(10px); }
           to { opacity: 1; transform: translateY(0); }
         }
       `}</style>
    </div>
  );
}
