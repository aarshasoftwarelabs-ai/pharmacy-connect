import { API_BASE_URL, apiFetch } from '../config/api';

async function compressBillImageForUpload(file: File): Promise<File> {
  // Skip small files (already fast to upload and OCR)
  if (!file.type.startsWith('image/') || file.size <= 350 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        const MAX_DIM = 1600;
        let { width, height } = img;
        if (width > MAX_DIM || height > MAX_DIM) {
          if (width >= height) {
            height = Math.round((height * MAX_DIM) / width);
            width = MAX_DIM;
          } else {
            width = Math.round((width * MAX_DIM) / height);
            height = MAX_DIM;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (blob && blob.size < file.size) {
              const safeName = file.name.replace(/\.[^.]+$/, '') || 'bill';
              resolve(new File([blob], `${safeName}.jpg`, { type: 'image/jpeg' }));
            } else {
              resolve(file);
            }
          },
          'image/jpeg',
          0.85
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}

export class PurchaseService {
  static async getPurchases() {
    const res = await apiFetch(`${API_BASE_URL}/purchases`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Failed to fetch purchases');
    return data.data;
  }

  static async getPurchaseItems(id: number) {
    const res = await apiFetch(`${API_BASE_URL}/purchases/${id}/items`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Failed to fetch items');
    return data.data;
  }

  static async createPurchase(payload: any) {
    const res = await apiFetch(`${API_BASE_URL}/purchases`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Failed to create purchase');
    return data.data;
  }

  static async recordPayment(
    id: number,
    payload: { amount: number; payment_mode?: string; reference?: string }
  ) {
    const res = await apiFetch(`${API_BASE_URL}/purchases/${id}/pay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Failed to record payment');
    return data.data;
  }

  static async scanBill(file: File) {
    const uploadFile = await compressBillImageForUpload(file);
    const formData = new FormData();
    formData.append('billImage', uploadFile);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);
    try {
      const res = await apiFetch(`${API_BASE_URL}/purchases/scan-bill`, {
        method: 'POST',
        body: formData,
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to scan bill using AI');
      return data.data;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error('Bill scan timed out. Please try again with a clearer/smaller photo.');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
