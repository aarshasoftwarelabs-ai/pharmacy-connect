import { Medicine } from '../types/medicine';
import { API_BASE_URL, apiFetch } from '../config/api';

export const fetchMedicines = async (): Promise<Medicine[]> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines`);
  if (!response.ok) {
    if (response.status === 403) throw new Error('Forbidden: Insufficient permissions');
    throw new Error('Failed to fetch medicines');
  }
  return response.json();
};

export const createMedicine = async (medicineData: Partial<Medicine>): Promise<Medicine> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines`, {
    method: 'POST',
    body: JSON.stringify(medicineData),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || 'Failed to create medicine');
  }
  return response.json();
};

export const updateMedicine = async (id: string, medicineData: Partial<Medicine>): Promise<Medicine> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines/${id}`, {
    method: 'PUT',
    body: JSON.stringify(medicineData),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || 'Failed to update medicine');
  }
  return response.json();
};

export const deleteMedicine = async (id: string): Promise<void> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines/${id}`, {
    method: 'DELETE',
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || 'Failed to delete medicine');
  }
};

export type BulkImportDuplicateMode = 'skip' | 'add' | 'replace';

export const bulkImportMedicines = async (
  items: any[],
  duplicateMode: BulkImportDuplicateMode = 'skip',
  distributorId?: number | null
): Promise<{
  success: boolean;
  importedCount: number;
  totalStockAdded: number;
  skippedCount?: number;
  createdCount?: number;
  updatedCount?: number;
  message: string;
}> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines/bulk-import`, {
    method: 'POST',
    body: JSON.stringify({ items, duplicateMode, ...(distributorId ? { distributorId } : {}) }),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || 'Failed to bulk import medicines');
  }
  return response.json();
};

export const generateMissingBarcodes = async (): Promise<{ success: boolean; updatedCount: number; message: string }> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines/generate-barcodes`, {
    method: 'POST',
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || 'Failed to auto-generate barcodes');
  }
  return response.json();
};

export const lookupMedicineByBarcode = async (barcode: string): Promise<any> => {
  try {
    const clean = (barcode || '').trim();
    if (!clean) return null;
    const response = await apiFetch(`${API_BASE_URL}/medicines/lookup-barcode/${encodeURIComponent(clean)}`);
    if (response.ok) {
      return await response.json();
    }
    return null;
  } catch (err) {
    console.warn('Barcode lookup error:', err);
    return null;
  }
};

export interface SmartAutofillResult {
  found: boolean;
  source?: 'STORE_DB' | 'MASTER_CATALOG' | 'GEMINI_AI' | 'UNAVAILABLE';
  aiGenerated?: boolean;
  model?: string;
  disclaimer?: string;
  message?: string;
  medicine?: {
    genericName?: string;
    category?: string;
    strength?: string;
    dosageForm?: string;
    packSize?: string;
    manufacturer?: string;
    hsnCode?: string;
    gstRate?: number;
    prescriptionRequired?: boolean;
    isScheduleH1?: boolean;
  };
}

export const smartAutofillMedicine = async (name: string): Promise<SmartAutofillResult> => {
  const clean = (name || '').trim();
  if (clean.length < 2) {
    return { found: false, message: 'Please enter at least 2 characters of the medicine name.' };
  }
  const response = await apiFetch(`${API_BASE_URL}/medicines/smart-autofill`, {
    method: 'POST',
    body: JSON.stringify({ name: clean }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      found: false,
      message: data.message || data.error || 'Could not auto-fill medicine details.'
    };
  }
  return data;
};

export interface DeadStockItem {
  id: number;
  name: string;
  genericName?: string;
  category: string;
  strength?: string;
  barcode?: string;
  currentStock: number;
  purchasePrice: number;
  sellingPrice: number;
  mrp: number;
  blockedCapital: number;
  retailValue: number;
  lastSoldAt?: string;
  createdAt: string;
  daysInactive: number;
  neverSold: boolean;
  soldLast90: number;
  nearestExpiry?: string;
  daysToExpiry: number;
  isNearExpiry: boolean;
  isExpired: boolean;
  severity: 'CRITICAL' | 'WARNING' | 'MODERATE';
  supplierId?: number | null;
  distributorId?: number | null;
  distributorName?: string | null;
  distributorPhone?: string | null;
  lastInvoiceNumber?: string | null;
  lastPurchaseDate?: string | null;
  nearestBatchId?: number | null;
  nearestBatchNumber?: string | null;
}

export interface DeadStockResponse {
  summary: {
    totalDeadItems: number;
    totalBlockedCapital: number;
    totalRetailValue: number;
    criticalItemsCount: number;
    nearExpiryItemsCount: number;
    nearExpiryBlockedCapital: number;
  };
  items: DeadStockItem[];
}

export const fetchDeadStock = async (minDays = 30): Promise<DeadStockResponse> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines/dead-stock?minDays=${minDays}`);
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || 'Failed to fetch dead stock');
  }
  const result = await response.json();
  return result.data;
};

export const assignMedicineDistributor = async (payload: {
  medicineId?: number | null;
  medicineName?: string | null;
  distributorId: number | null;
}): Promise<{
  updatedCount: number;
  medicineId: number | null;
  distributorId: number | null;
  supplierId: number | null;
  distributorName: string | null;
  distributorPhone: string | null;
}> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines/assign-distributor`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || 'Failed to assign distributor');
  }
  const result = await response.json();
  return result.data;
};

export const placeMedicineOrder = async (
  medicineId: string | number,
  payload: { quantity: number; distributorId?: number | null }
): Promise<Medicine> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines/${medicineId}/order`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || errorData.error || 'Failed to place restock order');
  }
  const result = await response.json();
  return result.data;
};

export const receiveMedicineOrder = async (
  medicineId: string | number,
  payload: { quantity: number; batchNumber?: string | null; expiryDate?: string | null }
): Promise<Medicine> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines/${medicineId}/receive`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || errorData.error || 'Failed to receive delivered stock');
  }
  const result = await response.json();
  return result.data;
};

export interface PurchaseOrderPdfItem {
  medicineId: number;
  name: string;
  genericName?: string | null;
  strength?: string | null;
  manufacturer?: string | null;
  packSize?: string | null;
  hsnCode?: string | null;
  orderQty: number;
  estRate?: number | null;
  estAmount?: number | null;
}

export interface PurchaseOrderData {
  id?: number;
  poNumber: string;
  orderDate: string;
  status: string;
  pharmacy: {
    id?: number;
    name: string;
    address?: string | null;
    phone?: string | null;
    gstin?: string | null;
    regNo?: string | null;
  };
  distributor: {
    id?: number;
    name: string;
    whatsappNumber?: string | null;
    email?: string | null;
    address?: string | null;
  };
  items: PurchaseOrderPdfItem[];
  totalQty: number;
  estimatedTotal: number;
  notes?: string | null;
}

export interface CreatePurchaseOrderResponse {
  purchaseOrder: PurchaseOrderData;
  updatedMedicines: any[];
  pdfToken: string;
  pdfUrl: string;
}

export const createPurchaseOrderBatch = async (payload: {
  distributorId?: number | null;
  notes?: string | null;
  items: Array<{ medicineId: number; quantity: number }>;
}): Promise<CreatePurchaseOrderResponse> => {
  const response = await apiFetch(`${API_BASE_URL}/medicines/purchase-orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || errorData.error || 'Failed to create Purchase Order');
  }
  const result = await response.json();
  return result.data;
};

export interface ScannedMedicineBoxData {
  medicine_name?: string | null;
  generic_name?: string | null;
  strength?: string | null;
  batch_number?: string | null;
  mfg_date?: string | null;
  expiry_date?: string | null;
  raw_expiry?: string | null;
  days_until_expiry?: number;
  expiry_status?: 'HEALTHY' | 'NEAR_EXPIRY' | 'EXPIRED';
  mrp?: number;
  pack_size?: string | null;
  mfg_lic_no?: string | null;
  manufacturer?: string | null;
  confidence?: number;
  matched_medicine?: any;
  synced_item?: any;
}

export const scanMedicineBox = async (
  input: File | string,
  pharmacyId?: number,
  syncToPc?: boolean
): Promise<ScannedMedicineBoxData> => {
  let response: Response;

  if (input instanceof File) {
    const formData = new FormData();
    formData.append('image', input);
    if (pharmacyId) formData.append('pharmacyId', String(pharmacyId));
    if (syncToPc !== undefined) formData.append('syncToPc', String(syncToPc));

    response = await apiFetch(`${API_BASE_URL}/medicines/scan-box`, {
      method: 'POST',
      body: formData,
    });
  } else {
    // Base64 string
    response = await apiFetch(`${API_BASE_URL}/medicines/scan-box`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image: input,
        ...(pharmacyId ? { pharmacyId } : {}),
        syncToPc: syncToPc ?? false,
      }),
    });
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || errorData.error || 'Failed to scan medicine box');
  }

  const result = await response.json();
  return result.data;
};

export const fetchSubstitutes = async (
  genericName: string, 
  excludeId?: string | number, 
  strength?: string
): Promise<Medicine[]> => {
  if (!genericName || genericName.trim() === '') return [];
  const params = new URLSearchParams({
    genericName: genericName.trim(),
    ...(excludeId ? { excludeId: String(excludeId) } : {}),
    ...(strength ? { strength: String(strength).trim() } : {})
  });
  const response = await apiFetch(`${API_BASE_URL}/medicines/substitutes?${params.toString()}`);
  if (!response.ok) return [];
  return response.json();
};


