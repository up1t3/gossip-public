import { app, BrowserWindow, ipcMain, session, shell } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3-multiple-ciphers';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let activeDb = null;

const ELECTRON_PROD_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'wasm-unsafe-eval'; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob: https:; " +
  "media-src 'self' data: blob: https:; " +
  "font-src 'self' data:; " +
  "worker-src 'self' blob:; " +
  "connect-src 'self' https: wss: http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:* blob: data:; " +
  "frame-ancestors 'none'; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "form-action 'self';";

const ELECTRON_DEV_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob: https: http://127.0.0.1:5173 http://localhost:5173; " +
  "media-src 'self' data: blob: https:; " +
  "font-src 'self' data:; " +
  "worker-src 'self' blob:; " +
  "connect-src 'self' https: wss: http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:* blob: data:; " +
  "frame-ancestors 'none'; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "form-action 'self';";

function isDevMode() {
  return process.env.NODE_ENV === 'development' || !app.isPackaged;
}

function isAllowedExternalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (isDevMode() && parsed.protocol === 'http:') return true;
    return false;
  } catch {
    return false;
  }
}

function registerSessionSecurityGuards() {
  const cspHeader = isDevMode() ? ELECTRON_DEV_CSP : ELECTRON_PROD_CSP;

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (!isTrustedAppUrl(details.url)) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    const headers = { ...(details.responseHeaders || {}) };
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'content-security-policy') {
        delete headers[key];
      }
    }
    headers['Content-Security-Policy'] = [cspHeader];
    callback({ responseHeaders: headers });
  });

  const allowedPermissions = new Set(['media', 'notifications', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const currentUrl = webContents?.getURL?.() || '';
    callback(isTrustedAppUrl(currentUrl) && allowedPermissions.has(permission));
  });
}

function isTrustedAppUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'file:') {
      return true;
    }
    const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
    if (isDev && (parsed.origin === 'http://127.0.0.1:5173' || parsed.origin === 'http://localhost:5173')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function assertTrustedSender(event) {
  const senderUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
  if (!isTrustedAppUrl(senderUrl)) {
    throw new Error('Недоверенный источник IPC-вызова');
  }
}

function assertSafeSql(sql) {
  if (typeof sql !== 'string' || !sql.trim()) {
    throw new Error('Некорректный SQL-запрос');
  }
  const stripped = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--.*$/gm, ' ');
  if (/\b(attach|detach|load_extension|pragma)\b/i.test(stripped)) {
    throw new Error('Запрещенная SQL-операция безопасности (ATTACH/DETACH/LOAD_EXTENSION/PRAGMA)');
  }
}

function registerStorageIpcHandlers() {
  ipcMain.handle('storage:open', async (event, dbName, key) => {
    try {
      assertTrustedSender(event);
      const userDataPath = app.getPath('userData');
      const safeDbName = path.basename(String(dbName || 'gossip.db'));
      if (!safeDbName || safeDbName === '.' || safeDbName === '..') {
        throw new Error('Недопустимое имя файла базы данных');
      }
      if (typeof key !== 'string' || !/^[0-9a-fA-F]+$/.test(key)) {
        throw new Error('Недопустимый формат ключа шифрования БД (ожидается hex)');
      }
      const dbPath = path.join(userDataPath, safeDbName);
      console.log(`[Electron Main] Открытие БД по пути: ${dbPath}`);
      
      if (activeDb) {
        activeDb.close();
        activeDb = null;
      }
      
      activeDb = new Database(dbPath);
      // Устанавливаем ключ шифрования и защитные прагмы
      activeDb.pragma(`key = "x'${key}'"`);
      activeDb.pragma('trusted_schema = OFF');
      activeDb.pragma('foreign_keys = ON');
      
      return { success: true };
    } catch (err) {
      console.error('[Electron Main] Ошибка при открытии БД:', err);
      throw err;
    }
  });

  ipcMain.handle('storage:query', async (event, sql, params) => {
    assertTrustedSender(event);
    assertSafeSql(sql);
    if (!activeDb) throw new Error('База данных не открыта');
    try {
      const stmt = activeDb.prepare(sql);
      return stmt.all(params || []);
    } catch (err) {
      console.error(`[Electron Main] Ошибка при запросе: ${sql}`, err);
      throw err;
    }
  });

  ipcMain.handle('storage:execute', async (event, sql, params) => {
    assertTrustedSender(event);
    assertSafeSql(sql);
    if (!activeDb) throw new Error('База данных не открыта');
    try {
      const stmt = activeDb.prepare(sql);
      stmt.run(params || []);
      return { success: true };
    } catch (err) {
      console.error(`[Electron Main] Ошибка при выполнении: ${sql}`, err);
      throw err;
    }
  });

  ipcMain.handle('storage:transaction', async (event, statements) => {
    assertTrustedSender(event);
    if (!activeDb) throw new Error('База данных не открыта');
    if (!Array.isArray(statements)) throw new Error('Некорректный список SQL-инструкций');
    try {
      const runTx = activeDb.transaction((stmts) => {
        for (const s of stmts) {
          assertSafeSql(s?.sql);
          const stmt = activeDb.prepare(s.sql);
          stmt.run(s.params || []);
        }
      });
      runTx(statements);
      return { success: true };
    } catch (err) {
      console.error('[Electron Main] Ошибка в транзакции:', err);
      throw err;
    }
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1024,
    height: 768,
    title: 'Boltalka',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, navigationUrl) => {
    if (!isTrustedAppUrl(navigationUrl)) {
      event.preventDefault();
      if (isAllowedExternalUrl(navigationUrl)) {
        shell.openExternal(navigationUrl);
      }
    }
  });

  // Load local dev server or packaged dist bundle
  if (isDevMode()) {
    win.loadURL('http://127.0.0.1:5173');
    win.webContents.openDevTools();
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  registerSessionSecurityGuards();
  registerStorageIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (activeDb) {
    activeDb.close();
    activeDb = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
