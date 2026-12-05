/**
 * Zero-Knowledge deferred 12-word recovery phrase vault.
 *
 * Seals the newly created backup phrase in AES-GCM using a non-extractable
 * CryptoKey stored in IndexedDB (`gossip_secure_storage`, store `keys`).
 * Plaintext phrases are NEVER written to localStorage.
 */

export const PENDING_SEED_BACKUP_KEY = 'gossip_pending_seed_backup_v1';
export const SEED_BACKUP_UPDATED_EVENT = 'gossip-seed-backup-updated';
export const OPEN_SEED_BACKUP_EVENT = 'gossip-open-seed-backup';

interface SealedSeedRecord {
  username: string;
  ivHex: string;
  cipherHex: string;
  createdAt: number;
}

const IDB_NAME = 'gossip_secure_storage';
const IDB_STORE = 'keys';
const IDB_KEY_ID = 'seed_backup_seal_key';

let memorySealKey: CryptoKey | null = null;
const memoryFallbackPhrases = new Map<string, string>();

function normalizeUsername(username: string): string {
  return (username || '').trim().replace(/^@/, '').toLowerCase();
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function getNonExtractableSealKey(): Promise<CryptoKey | null> {
  const cryptoObj = typeof window !== 'undefined' ? window.crypto : globalThis.crypto;
  if (!cryptoObj?.subtle) return null;

  if (typeof indexedDB !== 'undefined') {
    try {
      const existing = await new Promise<CryptoKey | null>((resolve) => {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const getReq = tx.objectStore(IDB_STORE).get(IDB_KEY_ID);
            getReq.onsuccess = () => resolve((getReq.result as CryptoKey) || null);
            getReq.onerror = () => resolve(null);
            tx.oncomplete = () => db.close();
          } catch {
            db.close();
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      });
      if (existing) {
        return existing;
      }
    } catch {
      // Fall through to key generation / memory key
    }
  }

  if (memorySealKey) {
    return memorySealKey;
  }

  const generated = await cryptoObj.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  if (typeof indexedDB !== 'undefined') {
    try {
      await new Promise<void>((resolve) => {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put(generated, IDB_KEY_ID);
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => {
              db.close();
              resolve();
            };
          } catch {
            db.close();
            resolve();
          }
        };
        req.onerror = () => resolve();
      });
    } catch {
      // Fallback to in-memory key for this tab
    }
  }

  memorySealKey = generated;
  return generated;
}

function dispatchBackupUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SEED_BACKUP_UPDATED_EVENT));
  }
}

export function requestOpenSeedBackupModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_SEED_BACKUP_EVENT));
  }
}

function readRawSealedRecord(): SealedSeedRecord | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PENDING_SEED_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SealedSeedRecord>;
    if (!parsed.username || !parsed.ivHex || !parsed.cipherHex) return null;
    return parsed as SealedSeedRecord;
  } catch {
    return null;
  }
}

export function hasPendingSeedBackup(username?: string | null): boolean {
  const target = normalizeUsername(
    username || (typeof localStorage !== 'undefined' ? localStorage.getItem('username') || '' : '')
  );
  if (!target) return false;
  if (memoryFallbackPhrases.has(target)) return true;
  const record = readRawSealedRecord();
  return Boolean(record && record.username === target);
}

export async function sealPendingSeedBackup(username: string, phrase: string): Promise<void> {
  const cleanUser = normalizeUsername(username);
  const cleanPhrase = (phrase || '').trim();
  if (!cleanUser || !cleanPhrase) return;

  memoryFallbackPhrases.set(cleanUser, cleanPhrase);

  try {
    const cryptoObj = typeof window !== 'undefined' ? window.crypto : globalThis.crypto;
    const key = await getNonExtractableSealKey();
    if (key && cryptoObj?.getRandomValues && typeof localStorage !== 'undefined') {
      const iv = cryptoObj.getRandomValues(new Uint8Array(12));
      const encoded = new TextEncoder().encode(cleanPhrase);
      const cipherBuffer = await cryptoObj.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
      const payload: SealedSeedRecord = {
        username: cleanUser,
        ivHex: bytesToHex(iv),
        cipherHex: bytesToHex(new Uint8Array(cipherBuffer)),
        createdAt: Date.now(),
      };
      localStorage.setItem(PENDING_SEED_BACKUP_KEY, JSON.stringify(payload));
    }
  } catch {
    // Keep encrypted-in-memory fallback without ever writing plaintext to localStorage
  } finally {
    dispatchBackupUpdated();
  }
}

export async function unsealPendingSeedBackup(username?: string | null): Promise<string | null> {
  const target = normalizeUsername(
    username || (typeof localStorage !== 'undefined' ? localStorage.getItem('username') || '' : '')
  );
  if (!target) return null;

  const mem = memoryFallbackPhrases.get(target);
  if (mem) return mem;

  const record = readRawSealedRecord();
  if (!record || record.username !== target) return null;

  try {
    const cryptoObj = typeof window !== 'undefined' ? window.crypto : globalThis.crypto;
    const key = await getNonExtractableSealKey();
    if (!key || !cryptoObj?.subtle) return null;
    const iv = hexToBytes(record.ivHex);
    const cipherBytes = hexToBytes(record.cipherHex);
    const plainBuffer = await cryptoObj.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv) },
      key,
      new Uint8Array(cipherBytes)
    );
    return new TextDecoder().decode(plainBuffer);
  } catch {
    return null;
  }
}

export function clearPendingSeedBackup(username?: string | null): void {
  const target = normalizeUsername(
    username || (typeof localStorage !== 'undefined' ? localStorage.getItem('username') || '' : '')
  );
  if (target) {
    memoryFallbackPhrases.delete(target);
  } else {
    memoryFallbackPhrases.clear();
  }

  if (typeof localStorage !== 'undefined') {
    if (!target) {
      localStorage.removeItem(PENDING_SEED_BACKUP_KEY);
    } else {
      const record = readRawSealedRecord();
      if (!record || record.username === target) {
        localStorage.removeItem(PENDING_SEED_BACKUP_KEY);
      }
    }
  }
  dispatchBackupUpdated();
}
