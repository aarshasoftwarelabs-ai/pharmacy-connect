import { app, BrowserWindow, dialog, shell, ipcMain, nativeImage } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Set Application User Model ID on Windows for custom taskbar icon & notifications
if (process.platform === 'win32') {
  app.setAppUserModelId('com.davasetu.pharmacypc');
}

// Disable hardware acceleration to prevent white screen and crashes on some Windows systems
app.disableHardwareAcceleration();

// Enable Chromium BarcodeDetector and camera platform features
app.commandLine.appendSwitch('enable-experimental-web-platform-features');

// Handle IPC to open external URLs (WhatsApp, browser)
ipcMain.handle('open-external', async (_event, url: string) => {
  if (url && (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('whatsapp://'))) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

// Get available system printers (USB, Thermal POS, Network, Virtual)
ipcMain.handle('get-printers', async () => {
  try {
    if (!win || win.isDestroyed()) return [];
    return await win.webContents.getPrintersAsync();
  } catch (err: any) {
    console.error('Failed to get printers:', err);
    return [];
  }
});

// Silent thermal / document printing directly to hardware without OS dialog
ipcMain.handle('print-silent', async (_event, {
  html,
  printerName,
  silent = true,
  widthType = '80MM'
}: {
  html: string;
  printerName?: string;
  silent?: boolean;
  widthType?: '58MM' | '80MM' | 'A4';
}) => {
  return new Promise((resolve) => {
    let printWin: BrowserWindow | null = new BrowserWindow({
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    let resolved = false;
    const finish = (result: { success: boolean; error?: string }) => {
      if (resolved) return;
      resolved = true;
      if (printWin && !printWin.isDestroyed()) {
        printWin.destroy();
        printWin = null;
      }
      resolve(result);
    };

    // Failsafe timeout
    const timeout = setTimeout(() => {
      finish({ success: false, error: 'Hardware printing timed out' });
    }, 12000);

    printWin.webContents.on('did-finish-load', () => {
      if (!printWin || printWin.isDestroyed()) return;

      const printOptions: any = {
        silent: silent ?? true,
        printBackground: true,
        margins: { marginType: 'none' },
      };

      if (printerName && printerName.trim().length > 0) {
        printOptions.deviceName = printerName.trim();
      }

      // POS Thermal continuous roll sizing or standard sheet
      if (widthType === '58MM') {
        printOptions.pageSize = { width: 58000, height: 250000 };
      } else if (widthType === '80MM') {
        printOptions.pageSize = { width: 80000, height: 300000 };
      } else {
        printOptions.pageSize = 'A4';
      }

      printWin.webContents.print(printOptions, (success, failureReason) => {
        clearTimeout(timeout);
        finish({ success, error: failureReason || undefined });
      });
    });

    printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  });
});

// Export Tax Invoice directly as a real PDF file (A4, 80mm, or 58mm) to Downloads\DavaSetu_Bills and reveal in Explorer
ipcMain.handle('save-bill-pdf', async (_event, {
  html,
  filename,
  widthType = 'A4',
}: {
  html: string;
  filename?: string;
  widthType?: 'A4' | '80MM' | '58MM';
}) => {
  let pdfWin: BrowserWindow | null = null;
  try {
    pdfWin = new BrowserWindow({
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('PDF rendering timed out')), 12000);
      pdfWin!.webContents.once('did-finish-load', () => {
        clearTimeout(timer);
        resolve();
      });
      pdfWin!.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    });

    let printPdfOptions: Electron.PrintToPDFOptions = {
      pageSize: 'A4',
      printBackground: true,
      margins: { top: 0.35, bottom: 0.35, left: 0.35, right: 0.35 },
    };

    if (widthType === '80MM' || widthType === '58MM') {
      const measuredPx = Number(
        await pdfWin.webContents
          .executeJavaScript('Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0)')
          .catch(() => 600)
      );
      const widthInches = widthType === '58MM' ? 2.28 : 3.15;
      const heightInches = Math.max(4.5, Math.min(20, (measuredPx / 96) + 0.45));
      printPdfOptions = {
        pageSize: { width: widthInches, height: heightInches },
        printBackground: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      };
    }

    const pdfData = await pdfWin.webContents.printToPDF(printPdfOptions);

    const billsDir = path.join(app.getPath('downloads'), 'DavaSetu_Bills');
    await fs.mkdir(billsDir, { recursive: true });
    const safeName = String(filename || `Invoice_${Date.now()}.pdf`).replace(/[^A-Za-z0-9._-]/g, '_');
    const finalName = safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName}.pdf`;
    const filePath = path.join(billsDir, finalName);
    await fs.writeFile(filePath, pdfData);
    shell.showItemInFolder(filePath);

    return { success: true, filePath };
  } catch (err: any) {
    console.error('Failed to save bill PDF:', err);
    return { success: false, error: err?.message || 'Unable to generate PDF' };
  } finally {
    if (pdfWin && !pdfWin.isDestroyed()) {
      pdfWin.destroy();
      pdfWin = null;
    }
  }
});

process.on('uncaughtException', (error) => {
  dialog.showErrorBox('App Crash (Uncaught Exception)', error.message + '\n' + (error.stack || ''));
});

process.on('unhandledRejection', (reason) => {
  dialog.showErrorBox('App Crash (Unhandled Rejection)', String(reason));
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const APP_ROOT = path.join(__dirname, '..');
process.env.APP_ROOT = APP_ROOT;

// 🚧 Use ['ENV_NAME'] avoid vite:define plugin - Vite@2.x
export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL'];
export const MAIN_DIST = path.join(APP_ROOT, 'dist-electron');
export const RENDERER_DIST = path.join(APP_ROOT, 'dist');

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(APP_ROOT, 'public') : RENDERER_DIST;

let win: BrowserWindow | null;
function createWindow() {
  try {
    const publicDir = process.env.VITE_PUBLIC || path.join(APP_ROOT, 'public');
    const iconPath = path.join(publicDir, 'icon.png');
    const appIcon = nativeImage.createFromPath(iconPath);

    win = new BrowserWindow({
      width: 1200,
      height: 800,
      icon: appIcon.isEmpty() ? iconPath : appIcon,
      webPreferences: {
        preload: path.join(__dirname, 'preload.mjs'),
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    if (!appIcon.isEmpty()) {
      win.setIcon(appIcon);
    }

    // Grant only camera/microphone ('media') permissions automatically for barcode scanning
    win.webContents.session.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(permission === 'media');
    });

    win.webContents.session.setPermissionCheckHandler((_webContents, permission) => {
      return permission === 'media';
    });

    const openExternalIfSupported = (targetUrl: string) => {
      if (
        targetUrl.startsWith('https:') ||
        targetUrl.startsWith('http:') ||
        targetUrl.startsWith('whatsapp:') ||
        targetUrl.startsWith('mailto:') ||
        targetUrl.startsWith('tel:')
      ) {
        shell.openExternal(targetUrl);
        return true;
      }
      return false;
    };

    // Handle external links (WhatsApp, mailto, tel, external docs) in OS default app
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (openExternalIfSupported(url)) {
        return { action: 'deny' };
      }
      return { action: 'allow' };
    });

    win.webContents.on('will-navigate', (event, url) => {
      if (url.startsWith('mailto:') || url.startsWith('tel:') || url.startsWith('whatsapp:')) {
        event.preventDefault();
        shell.openExternal(url);
      }
    });

    if (VITE_DEV_SERVER_URL) {
      win.loadURL(VITE_DEV_SERVER_URL);
    } else {
      win.loadFile(path.join(RENDERER_DIST, 'index.html'));
    }
  } catch (error: any) {
    dialog.showErrorBox('App Crash (createWindow)', error?.message || String(error));
  }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
    win = null;
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.whenReady().then(() => {
  createWindow();
});

