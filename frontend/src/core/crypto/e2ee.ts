// frontend/src/core/crypto/e2ee.ts
import { hexToBytes, bytesToHex, modPow } from "../tdlib/crypto";
import { getBackendUrl } from "../../utils/url";
import {
  generateX25519KeyPair,
  calculateX25519SharedSecret,
  hkdfDeriveKey
} from "./mls";
import { storageManager } from "../storage/storage-manager";
import {
  protectKeyAtRestAsync,
  unprotectKeyAtRestAsync,
  isProtectedKey,
  isNonExtractableProtectedKey,
  isNonExtractableProtectionReady
} from "./key-storage-protection";
import { engineClient, OFFLOAD_MEDIA_THRESHOLD_BYTES } from "../engine/engine-client";

// --- Double Ratchet & X3DH ---

export interface PrekeyBundle {
  userId: string;
  identityKey: string;
  signedPrekey: {
    key: string;
    signature: string;
  };
  oneTimePrekey?: {
    id: number;
    key: string;
  } | null;
  _source?: 'server' | 'ble';
  _receivedAt?: number;
  _expiresAt?: number;
}

async function kdfRK(rk: Uint8Array, dhShared: Uint8Array): Promise<[Uint8Array, Uint8Array]> {
  const combined = new Uint8Array(rk.length + dhShared.length);
  combined.set(rk, 0);
  combined.set(dhShared, rk.length);
  const derived = await hkdfDeriveKey(combined, "DoubleRatchet-RK", 64);
  return [derived.subarray(0, 32), derived.subarray(32, 64)];
}

async function kdfCK(ck: Uint8Array): Promise<[Uint8Array, Uint8Array]> {
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    ck as any,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  
  const ckNewBuffer = await crypto.subtle.sign("HMAC", hmacKey, new Uint8Array([1]));
  const msgKeyBuffer = await crypto.subtle.sign("HMAC", hmacKey, new Uint8Array([2]));
  
  return [new Uint8Array(ckNewBuffer), new Uint8Array(msgKeyBuffer)];
}

function isSensitiveKey(name: string): boolean {
  return (
    name.endsWith("_priv") ||
    name.endsWith("_priv_ecdsa") ||
    name === "e2ee_opks" ||
    name === "e2ee_historical_keypairs" ||
    name.startsWith("archived_sessions_") ||
    name.includes("private")
  );
}

function needsKeyAtRestUpgrade(rawValue: string): boolean {
  if (!isProtectedKey(rawValue)) return true;
  return isNonExtractableProtectionReady() && !isNonExtractableProtectedKey(rawValue);
}

export async function getKey(name: string): Promise<string | null> {
  let dbValue: string | null = null;
  let rawDbValue: string | null = null;
  if (storageManager.getIsInitialized()) {
    try {
      const rows = await storageManager.query<{ key_value: string }>(
        "SELECT key_value FROM e2ee_keys WHERE key_name = ?;",
        [name]
      );
      if (rows.length > 0) {
        rawDbValue = rows[0].key_value;
        dbValue = await unprotectKeyAtRestAsync(rawDbValue);
      }
    } catch (e) {
      if (import.meta.env.DEV) {
        console.warn("[E2EE getKey] SQLite query failed, trying localStorage:", e);
      }
    }
  }

  if (typeof localStorage !== 'undefined') {
    const currentUserId = localStorage.getItem("current_user_id") || "global";
    const localRaw = localStorage.getItem(`e2ee_key_${currentUserId}_${name}`);
    if (localRaw) {
      const localValue = await unprotectKeyAtRestAsync(localRaw);
      if (!dbValue && localValue && storageManager.getIsInitialized()) {
        try {
          const valueToStore = isSensitiveKey(name) ? await protectKeyAtRestAsync(localValue) : localValue;
          await storageManager.execute(
            "INSERT OR REPLACE INTO e2ee_keys (key_name, key_value) VALUES (?, ?);",
            [name, valueToStore]
          );
        } catch (e) {}
      }
      // Transparent migration of legacy plaintext / enc:v1 / enc:v2 keys to enc:v3
      if (isSensitiveKey(name) && needsKeyAtRestUpgrade(localRaw) && localValue) {
        setKey(name, localValue).catch(() => {});
      }
      return localValue;
    }
  }

  // Transparent migration of legacy SQLite keys to enc:v3
  if (rawDbValue && isSensitiveKey(name) && needsKeyAtRestUpgrade(rawDbValue) && dbValue) {
    setKey(name, dbValue).catch(() => {});
  }

  return dbValue;
}

export async function setKey(name: string, value: string): Promise<void> {
  const valueToStore = isSensitiveKey(name) ? await protectKeyAtRestAsync(value) : value;
  try {
    await storageManager.execute(
      "INSERT OR REPLACE INTO e2ee_keys (key_name, key_value) VALUES (?, ?);",
      [name, valueToStore]
    );
  } catch (e) {
    console.warn("[E2EE setKey] SQLite execute failed:", e);
  }

  if (typeof localStorage !== 'undefined') {
    const currentUserId = localStorage.getItem("current_user_id") || "global";
    localStorage.setItem(`e2ee_key_${currentUserId}_${name}`, valueToStore);
  }
}

const peerOperationQueues = new Map<string, Promise<any>>();

// RK-2: пул OPK хранится в enc:v2; при утерянном KEK расшифровка молча даёт мусор —
// JSON.parse падал SyntaxError'ом и блокировал публикацию пре-ключей навсегда.
// Мусорный пул приравнивается к пустому и перегенерируется.
export function parseOpkPoolSafe(json: string | null | undefined): Record<string, { priv: string; pub: string }> {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, { priv: string; pub: string }>;
    }
    console.error("[E2EE] Пул OPK повреждён (невалидная структура) — перегенерируем пул.");
    return {};
  } catch {
    console.error("[E2EE] Пул OPK повреждён (невалидный JSON после расшифровки enc:v2 — вероятен утерянный KEK) — перегенерируем пул.");
    return {};
  }
}

export function withPeerLock<T>(peerId: string, fn: () => Promise<T>): Promise<T> {
  const pId = String(peerId);
  let currentUserId = "global";
  if (typeof localStorage !== 'undefined') {
    currentUserId = localStorage.getItem("current_user_id") || localStorage.getItem("my_user_id") || "global";
  }
  const lockKey = `${currentUserId}:${pId}`;
  
  const current = peerOperationQueues.get(lockKey) || Promise.resolve();
  const next = current
    .catch(() => {})
    .then(() => fn());
    
  peerOperationQueues.set(lockKey, next);
  
  next.finally(() => {
    if (peerOperationQueues.get(lockKey) === next) {
      peerOperationQueues.delete(lockKey);
    }
  }).catch(() => {});
  
  return next;
}

const MAX_SESSION_CACHE = 256;
interface CachedSessionEntry {
  session: any;
  hasLocal: boolean;
}
const sessionStateCache = new Map<string, CachedSessionEntry>();
let lastSessionDriverRef: any = undefined;
let lastSessionStorageInit: boolean | undefined = undefined;
let lastSessionStorageEpoch: number = -1;

const MAX_SELF_HISTORY_KEY_CACHE = 16;
const selfHistoryKeyCache = new Map<string, CryptoKey>();

function getSessionCacheKey(userId: string): string {
  const currentUserId = typeof localStorage !== 'undefined'
    ? (localStorage.getItem("current_user_id") || localStorage.getItem("my_user_id") || "global")
    : "global";
  return `${currentUserId}:${userId}`;
}

function cloneSessionState<T>(session: T): T {
  if (session === null || session === undefined) return session;
  if (typeof structuredClone === "function") {
    return structuredClone(session);
  }
  return JSON.parse(JSON.stringify(session));
}

function syncSessionCacheContext(): void {
  const curDriver = (storageManager as any).driver;
  const curInit = storageManager.getIsInitialized();
  const curEpoch = typeof (storageManager as any).getE2eeSessionsEpoch === "function"
    ? (storageManager as any).getE2eeSessionsEpoch()
    : 0;
  if (
    lastSessionDriverRef !== curDriver ||
    lastSessionStorageInit !== curInit ||
    lastSessionStorageEpoch !== curEpoch
  ) {
    sessionStateCache.clear();
    lastSessionDriverRef = curDriver;
    lastSessionStorageInit = curInit;
    lastSessionStorageEpoch = curEpoch;
  }
}

function writeSessionCacheEntry(userId: string, session: any, hasLocal: boolean): void {
  const cacheKey = getSessionCacheKey(userId);
  if (sessionStateCache.has(cacheKey)) {
    sessionStateCache.delete(cacheKey);
  } else if (sessionStateCache.size >= MAX_SESSION_CACHE) {
    const oldestKey = sessionStateCache.keys().next().value;
    if (oldestKey !== undefined) {
      sessionStateCache.delete(oldestKey);
    }
  }
  sessionStateCache.set(cacheKey, {
    session: cloneSessionState(session),
    hasLocal,
  });
}

async function executeOwnSessionSql(sql: string, params: any[]): Promise<void> {
  syncSessionCacheContext();
  const getEpoch = typeof (storageManager as any).getE2eeSessionsEpoch === "function"
    ? () => (storageManager as any).getE2eeSessionsEpoch() as number
    : () => 0;
  const preEpoch = getEpoch();
  const execPromise = storageManager.execute(sql, params);
  const postEpoch = getEpoch();
  if (preEpoch === lastSessionStorageEpoch && postEpoch === preEpoch + 1) {
    lastSessionStorageEpoch = postEpoch;
  }
  await execPromise;
}

export function clearSessionStateCache(userId?: string): void {
  if (userId !== undefined) {
    sessionStateCache.delete(getSessionCacheKey(userId));
    return;
  }
  sessionStateCache.clear();
  selfHistoryKeyCache.clear();
  lastSessionDriverRef = (storageManager as any).driver;
  lastSessionStorageInit = storageManager.getIsInitialized();
  lastSessionStorageEpoch = typeof (storageManager as any).getE2eeSessionsEpoch === "function"
    ? (storageManager as any).getE2eeSessionsEpoch()
    : 0;
}

export async function getSession(userId: string): Promise<any | null> {
  syncSessionCacheContext();
  const cacheKey = getSessionCacheKey(userId);
  const cached = sessionStateCache.get(cacheKey);
  if (cached) {
    let invalidatedByLocalStorage = false;
    if (cached.hasLocal && typeof localStorage !== 'undefined') {
      const currentUserId = localStorage.getItem("current_user_id") || "global";
      const localKey = `e2ee_session_${currentUserId}_${userId}`;
      if (localStorage.getItem(localKey) === null) {
        invalidatedByLocalStorage = true;
        if (localStorage.length === 0) {
          sessionStateCache.clear();
        } else {
          sessionStateCache.delete(cacheKey);
        }
      }
    }
    if (!invalidatedByLocalStorage) {
      sessionStateCache.delete(cacheKey);
      sessionStateCache.set(cacheKey, cached);
      return cloneSessionState(cached.session);
    }
  }

  let dbValue: string | null = null;
  let rawDbValue: string | null = null;
  let querySuccess = false;
  try {
    const rows = await storageManager.query<{ session_data: string }>(
      "SELECT session_data FROM e2ee_sessions WHERE user_id = ?;",
      [userId]
    );
    if (rows.length > 0) {
      rawDbValue = rows[0].session_data;
      dbValue = await unprotectKeyAtRestAsync(rawDbValue);
    }
    querySuccess = true;
  } catch (e) {
    console.warn("[E2EE getSession] SQLite query failed, trying localStorage:", e);
  }

  // Если запрос к SQLite был успешным и вернул сессию, используем её как наиболее актуальную и приоритетную
  if (querySuccess && dbValue) {
    try {
      const parsed = JSON.parse(dbValue);
      let hasLocal = false;
      if (typeof localStorage !== 'undefined') {
        const currentUserId = localStorage.getItem("current_user_id") || "global";
        hasLocal = localStorage.getItem(`e2ee_session_${currentUserId}_${userId}`) !== null;
      }
      writeSessionCacheEntry(userId, parsed, hasLocal);
      // Transparent migration of legacy plaintext / enc:v1 / enc:v2 sessions to enc:v3
      if (rawDbValue && needsKeyAtRestUpgrade(rawDbValue)) {
        saveSession(userId, parsed).catch(() => {});
      }
      return cloneSessionState(parsed);
    } catch (err) {
      console.error("[E2EE getSession] Ошибка парсинга сессии из SQLite:", err);
    }
  }

  // Fallback на localStorage, если в БД пусто или запрос завершился ошибкой
  if (typeof localStorage !== 'undefined') {
    const currentUserId = localStorage.getItem("current_user_id") || "global";
    const rawLocalValue = localStorage.getItem(`e2ee_session_${currentUserId}_${userId}`);
    if (rawLocalValue) {
      const localValue = await unprotectKeyAtRestAsync(rawLocalValue);
      if (!dbValue && querySuccess && localValue) {
        // Синхронизируем обратно в SQLite, если в базе пусто, но в localStorage есть
        try {
          await executeOwnSessionSql(
            "INSERT OR REPLACE INTO e2ee_sessions (user_id, session_data) VALUES (?, ?);",
            [userId, await protectKeyAtRestAsync(localValue)]
          );
        } catch (e) {}
      }
      try {
        const parsed = JSON.parse(localValue || rawLocalValue);
        writeSessionCacheEntry(userId, parsed, true);
        // Transparent migration of legacy localStorage sessions to enc:v3
        if (needsKeyAtRestUpgrade(rawLocalValue)) {
          saveSession(userId, parsed).catch(() => {});
        }
        return cloneSessionState(parsed);
      } catch (err) {
        return null;
      }
    }
  }
  return null;
}

export async function saveSession(userId: string, session: any): Promise<void> {
  syncSessionCacheContext();
  const sessionStr = JSON.stringify(session);
  const protectedSessionStr = await protectKeyAtRestAsync(sessionStr);
  const hasLocal = typeof localStorage !== 'undefined';

  writeSessionCacheEntry(userId, session, hasLocal);

  try {
    await executeOwnSessionSql(
      "INSERT OR REPLACE INTO e2ee_sessions (user_id, session_data) VALUES (?, ?);",
      [userId, protectedSessionStr]
    );
  } catch (e) {
    console.warn("[E2EE saveSession] SQLite execute failed:", e);
  }

  if (hasLocal) {
    const currentUserId = localStorage.getItem("current_user_id") || "global";
    localStorage.setItem(`e2ee_session_${currentUserId}_${userId}`, protectedSessionStr);
  }
}

const inMemoryPreservedSkippedKeys = new Map<string, Record<string, string>>();

export async function preserveSkippedKeysForPeer(peerId: string, keys: Record<string, string>): Promise<void> {
  const pId = String(peerId);
  const existing = inMemoryPreservedSkippedKeys.get(pId) || {};
  const merged = { ...existing, ...keys };
  const mergedKeyNames = Object.keys(merged);
  if (mergedKeyNames.length > 1000) {
    for (let i = 0; i < mergedKeyNames.length - 1000; i++) {
      delete merged[mergedKeyNames[i]];
    }
  }
  if (inMemoryPreservedSkippedKeys.size > 200 && !inMemoryPreservedSkippedKeys.has(pId)) {
    const oldest = inMemoryPreservedSkippedKeys.keys().next().value;
    if (oldest) inMemoryPreservedSkippedKeys.delete(oldest);
  }
  inMemoryPreservedSkippedKeys.set(pId, merged);
  try {
    await setKey(`preserved_skipped_keys_${pId}`, JSON.stringify(merged));
  } catch (e) {
    console.warn(`[E2EE] Не удалось персистировать сохраненные skippedKeys для ${pId}:`, e);
  }
}

export async function consumePreservedSkippedKeysForPeer(peerId: string): Promise<Record<string, string>> {
  const pId = String(peerId);
  let keys: Record<string, string> = inMemoryPreservedSkippedKeys.get(pId) || {};
  inMemoryPreservedSkippedKeys.delete(pId);
  try {
    const persisted = await getKey(`preserved_skipped_keys_${pId}`);
    if (persisted) {
      const parsed = JSON.parse(persisted);
      keys = { ...parsed, ...keys };
      await setKey(`preserved_skipped_keys_${pId}`, "");
    }
  } catch (e) {
    console.warn(`[E2EE] Не удалось загрузить персистированные skippedKeys для ${pId}:`, e);
  }
  return keys;
}

const MAX_ARCHIVED_SESSIONS_PER_PEER = 10;
const inMemoryArchivedSessions = new Map<string, any[]>();

function getArchivedSessionCacheKey(peerId: string): string {
  const currentUserId = typeof localStorage !== 'undefined'
    ? (localStorage.getItem("current_user_id") || localStorage.getItem("my_user_id") || "global")
    : "global";
  return `${currentUserId}:${peerId}`;
}

export async function getArchivedSessionsForPeer(peerId: string): Promise<any[]> {
  const pId = String(peerId || "").trim();
  if (!pId) return [];
  const cacheKey = getArchivedSessionCacheKey(pId);
  if (inMemoryArchivedSessions.has(cacheKey)) {
    return inMemoryArchivedSessions.get(cacheKey)!;
  }
  try {
    const raw = await getKey(`archived_sessions_${pId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(s => s && typeof s === "object" && (s.rk || s.ckRecv || s.ckSend));
        inMemoryArchivedSessions.set(cacheKey, valid);
        return valid;
      }
    }
  } catch (e) {
    console.warn(`[E2EE] Не удалось загрузить архивные сессии для ${pId}:`, e);
  }
  return [];
}

export async function saveArchivedSessionsForPeer(peerId: string, sessions: any[]): Promise<void> {
  const pId = String(peerId || "").trim();
  if (!pId) return;
  const cacheKey = getArchivedSessionCacheKey(pId);
  const trimmed = (sessions || [])
    .filter(s => s && typeof s === "object" && (s.rk || s.ckRecv || s.ckSend))
    .slice(0, MAX_ARCHIVED_SESSIONS_PER_PEER);
  inMemoryArchivedSessions.set(cacheKey, trimmed);
  try {
    await setKey(`archived_sessions_${pId}`, trimmed.length > 0 ? JSON.stringify(trimmed) : "");
  } catch (e) {
    console.warn(`[E2EE] Не удалось сохранить архивные сессии для ${pId}:`, e);
  }
}

export async function archiveSessionForPeer(peerId: string, sessionToArchive: any): Promise<void> {
  const pId = String(peerId || "").trim();
  if (!pId || !sessionToArchive || typeof sessionToArchive !== "object") return;
  if (!sessionToArchive.rk && !sessionToArchive.ckRecv && !sessionToArchive.ckSend) return;

  const cloned = JSON.parse(JSON.stringify(sessionToArchive));
  cloned.archivedAt = Date.now();
  const existing = await getArchivedSessionsForPeer(pId);
  const targetEk = String(cloned.x3dhInfo?.ekAPubHex || cloned.x3dhInfo?.ekAPub || "").toLowerCase();
  const targetDhLocal = String(cloned.dhLocalPub || "").toLowerCase();
  const targetDhRemote = String(cloned.dhRemotePub || "").toLowerCase();

  const filtered = existing.filter(s => {
    if (!s || typeof s !== "object") return false;
    const sEk = String(s.x3dhInfo?.ekAPubHex || s.x3dhInfo?.ekAPub || "").toLowerCase();
    const sDhLocal = String(s.dhLocalPub || "").toLowerCase();
    const sDhRemote = String(s.dhRemotePub || "").toLowerCase();
    if (targetEk && sEk && targetEk === sEk && targetDhLocal === sDhLocal && targetDhRemote === sDhRemote) {
      return false;
    }
    if (s.rk === cloned.rk && sDhLocal === targetDhLocal && sDhRemote === targetDhRemote) {
      return false;
    }
    return true;
  });

  await saveArchivedSessionsForPeer(pId, [cloned, ...filtered]);
}

/**
 * Мягкий сброс сессии при получении [service_session_reset]:
 * архивирует текущую сессию в кольцевой буфер (для бесшовной расшифровки задержавшихся в полёте пакетов)
 * и очищает основной слот e2ee_sessions, чтобы следующая отправка инициировала свежее X3DH-рукопожатие.
 */
export async function archiveAndResetSession(userId: string): Promise<void> {
  return withPeerLock(userId, async () => {
    clearTieBreakLoserForPeer(userId);
    try {
      const session = await getSession(userId);
      if (session) {
        if (session.skippedMessageKeys && Object.keys(session.skippedMessageKeys).length > 0) {
          await preserveSkippedKeysForPeer(userId, session.skippedMessageKeys);
        }
        await archiveSessionForPeer(userId, session);
      }
    } catch (e) {
      console.warn("[E2EE archiveAndResetSession] Ошибка архивации сессии перед сбросом:", e);
    }

    sessionStateCache.delete(getSessionCacheKey(userId));
    try {
      await executeOwnSessionSql(
        "DELETE FROM e2ee_sessions WHERE user_id = ?;",
        [userId]
      );
    } catch (e) {
      console.warn("[E2EE archiveAndResetSession] SQLite execute failed:", e);
    }

    if (typeof localStorage !== 'undefined') {
      const currentUserId = localStorage.getItem("current_user_id") || "global";
      localStorage.removeItem(`e2ee_session_${currentUserId}_${userId}`);
    }
  });
}

export async function deleteSession(userId: string): Promise<void> {
  return withPeerLock(userId, async () => {
    clearTieBreakLoserForPeer(userId);
    try {
      // R3: Сохраняем skippedMessageKeys в буфер перед удалением, чтобы не потерять ключи
      // для задержавшихся out-of-order пакетов при ре-инициализации сессии
      const session = await getSession(userId);
      if (session?.skippedMessageKeys && Object.keys(session.skippedMessageKeys).length > 0) {
        await preserveSkippedKeysForPeer(userId, session.skippedMessageKeys);
      }
    } catch (e) {
      console.warn("[E2EE deleteSession] Ошибка сохранения skippedMessageKeys перед удалением:", e);
    }

    const cacheKey = getArchivedSessionCacheKey(userId);
    inMemoryArchivedSessions.delete(cacheKey);
    sessionStateCache.delete(getSessionCacheKey(userId));
    try {
      await setKey(`archived_sessions_${userId}`, "");
    } catch {}

    try {
      await executeOwnSessionSql(
        "DELETE FROM e2ee_sessions WHERE user_id = ?;",
        [userId]
      );
    } catch (e) {
      console.warn("[E2EE deleteSession] SQLite execute failed:", e);
    }

    if (typeof localStorage !== 'undefined') {
      const currentUserId = localStorage.getItem("current_user_id") || "global";
      localStorage.removeItem(`e2ee_session_${currentUserId}_${userId}`);
    }
  });
}

// --- Offline Prekey Store (Zero-Internet Key Agreement) ---

const inMemoryOfflinePrekeys = new Map<string, PrekeyBundle>();

export interface ConsumedLocalOpkEntry {
  priv: string;
  pub: string;
  senderId: string;
  ekAPubHex: string;
  consumedAt: number;
}

export const recentlyConsumedLocalOpks = new Map<string, ConsumedLocalOpkEntry>();

if (typeof localStorage !== 'undefined') {
  try {
    const rawRecent = localStorage.getItem("e2ee_recent_consumed_local_opks");
    if (rawRecent) {
      const parsed = JSON.parse(rawRecent);
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v === 'object' && (v as any).priv) {
            recentlyConsumedLocalOpks.set(String(k), v as ConsumedLocalOpkEntry);
          }
        }
      }
    }
  } catch (e) {}
}

export function recordConsumedLocalOpk(
  opkId: number | string,
  entry: { priv: string; pub: string },
  senderId: string,
  ekAPubHex: string
): void {
  const key = String(opkId);
  recentlyConsumedLocalOpks.set(key, {
    priv: entry.priv,
    pub: entry.pub,
    senderId: String(senderId),
    ekAPubHex: String(ekAPubHex || "").toLowerCase(),
    consumedAt: Date.now()
  });
  if (recentlyConsumedLocalOpks.size > 100) {
    const oldestKey = recentlyConsumedLocalOpks.keys().next().value;
    if (oldestKey !== undefined) recentlyConsumedLocalOpks.delete(oldestKey);
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const obj: Record<string, ConsumedLocalOpkEntry> = {};
      for (const [k, v] of recentlyConsumedLocalOpks.entries()) {
        obj[k] = v;
      }
      localStorage.setItem("e2ee_recent_consumed_local_opks", JSON.stringify(obj));
    } catch (e) {}
  }
}

export function generateOpkBatch(
  localOpks: Record<string, { priv: string; pub: string }>,
  count: number,
  minStartId = 0
): void {
  let maxId = minStartId;
  for (const idStr of Object.keys(localOpks)) {
    const num = parseInt(idStr, 10);
    if (!isNaN(num) && num > maxId) maxId = num;
  }
  for (const idStr of recentlyConsumedLocalOpks.keys()) {
    const num = parseInt(idStr, 10);
    if (!isNaN(num) && num > maxId) maxId = num;
  }

  for (let i = 0; i < count; i++) {
    const opkId = maxId + 1 + i;
    const opk = generateX25519KeyPair();
    localOpks[opkId] = {
      priv: bytesToHex(opk.privateKey),
      pub: bytesToHex(opk.publicKey)
    };
  }
}

export const consumedServerOpkIds = new Set<string>();

if (typeof localStorage !== 'undefined') {
  try {
    const raw = localStorage.getItem("e2ee_consumed_server_opks");
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        arr.forEach((item: string) => consumedServerOpkIds.add(String(item)));
      }
    }
  } catch (e) {}
}

export function recordConsumedServerOpk(peerId: string, opkId: number | string): void {
  const key = `${peerId}:${opkId}`;
  consumedServerOpkIds.add(key);
  if (typeof localStorage !== 'undefined') {
    try {
      const items = Array.from(consumedServerOpkIds).slice(-1000);
      localStorage.setItem("e2ee_consumed_server_opks", JSON.stringify(items));
    } catch (e) {}
  }
}

export async function getLocalPrekeyBundle(): Promise<PrekeyBundle> {
  const keys = await ensureLocalIdentityKeys();
  const ikPub = keys.ikPub;
  const spkPub = keys.spkPub;
  let spkSig = await getKey("e2ee_spk_sig");

  if (!spkSig) {
    const ecdsaPrivHex = await getKey("e2ee_ik_priv_ecdsa");
    if (ecdsaPrivHex) {
      spkSig = await signWithEcdsa(ecdsaPrivHex, spkPub);
      await setKey("e2ee_spk_sig", spkSig);
    }
  }

  let currentUserId = "local_node";
  if (typeof localStorage !== 'undefined') {
    currentUserId =
      localStorage.getItem("my_user_id") ||
      localStorage.getItem("current_user_id") ||
      localStorage.getItem("gossip_local_mesh_id") ||
      "local_node";
  }

  // Извлекаем или гарантируем пул OPK
  const localOpksJson = await getKey("e2ee_opks");
  const localOpks: Record<string, { priv: string; pub: string }> = parseOpkPoolSafe(localOpksJson);

  const opkCount = Object.keys(localOpks).length;
  if (opkCount < 1) {
    generateOpkBatch(localOpks, 10);
    await setKey("e2ee_opks", JSON.stringify(localOpks));
  }

  const opkIds = Object.keys(localOpks);
  let selectedOpk: { id: number; key: string } | null = null;
  if (opkIds.length > 0) {
    const opkIdStr = opkIds[0];
    selectedOpk = {
      id: parseInt(opkIdStr, 10),
      key: localOpks[opkIdStr].pub
    };
  }

  return {
    userId: currentUserId,
    identityKey: ikPub,
    signedPrekey: {
      key: spkPub,
      signature: spkSig || ""
    },
    oneTimePrekey: selectedOpk
  };
}

function isBundleValid(b: PrekeyBundle, candId: string): boolean {
  if (b._expiresAt && Date.now() > b._expiresAt) {
    console.log(`[E2EE Prekeys] Бандл (${b._source || 'offline'}) для ${candId} истек по TTL — инвалидирован (MSH-1 / CR-2).`);
    inMemoryOfflinePrekeys.delete(candId);
    if (typeof localStorage !== 'undefined') {
      const currentUserId = localStorage.getItem("current_user_id") || "global";
      localStorage.removeItem(`e2ee_offline_prekey_${currentUserId}_${candId}`);
      localStorage.removeItem(`e2ee_offline_prekey_${candId}`);
    }
    return false;
  }
  return true;
}

export async function saveOfflinePrekeyBundle(
  peerId: string,
  bundle: PrekeyBundle,
  source: 'server' | 'ble' = 'server'
): Promise<void> {
  if (!peerId || !bundle) {
    return;
  }

  // MSH-1: Проверяем приоритет. Если уже сохранён серверный бандл, BLE-бандл не перезаписывает его!
  const existing = await getOfflinePrekeyBundle(peerId);
  if (existing && existing._source === 'server' && source === 'ble') {
    console.log(`[E2EE Prekeys] BLE-бандл для ${peerId} отклонен: серверный бандл имеет наивысший приоритет (MSH-1).`);
    return;
  }

  // Нормализуем поля бандла (поддержка как полного, так и компактного формата)
  let normalizedBundle: PrekeyBundle = { ...bundle };
  const bAny = bundle as any;
  if (!bundle.identityKey && bAny.ik) {
    normalizedBundle = {
      userId: bundle.userId || peerId,
      identityKey: bAny.ik,
      signedPrekey: {
        key: bAny.spk || bAny.signedPrekey?.key || "",
        signature: bAny.sig || bAny.signedPrekey?.signature || ""
      },
      oneTimePrekey: bAny.opk ? {
        id: bAny.opkId ?? bAny.oi ?? 0,
        key: bAny.opk
      } : (bundle.oneTimePrekey || null)
    };
  }

  if (!normalizedBundle.identityKey || !normalizedBundle.signedPrekey || !normalizedBundle.signedPrekey.key) {
    return;
  }

  if (source === 'ble') {
    if (existing && existing.identityKey && existing.identityKey.toLowerCase() !== normalizedBundle.identityKey.toLowerCase()) {
      console.warn(`[E2EE Prekeys] BLE-бандл для ${peerId} отклонен: конфликт Identity Key с существующим бандлом.`);
      return;
    }
    if (typeof localStorage !== 'undefined') {
      const pinnedIk = localStorage.getItem(`e2ee_tofu_ik_${getArchivedSessionCacheKey(peerId)}`);
      if (pinnedIk && pinnedIk.toLowerCase() !== normalizedBundle.identityKey.toLowerCase()) {
        console.warn(`[E2EE Prekeys] BLE-бандл для ${peerId} отклонен: нарушение TOFU Identity Key.`);
        return;
      }
    }
  }

  // MSH-1 / CR-2: Устанавливаем метаданные источника и TTL:
  // - 24 часа для BLE-радара
  // - 7 суток для серверного Shutdown-Safe 3-DH бандла (без одноразового OPK)
  // - 60 секунд для серверного бандла с одноразовым OPK (защита CR-2 от повторного использования OPK)
  normalizedBundle._source = source;
  normalizedBundle._receivedAt = Date.now();
  if (source === 'ble') {
    normalizedBundle._expiresAt = bundle._expiresAt || (Date.now() + 24 * 60 * 60 * 1000);
  } else if (!normalizedBundle.oneTimePrekey) {
    normalizedBundle._expiresAt = bundle._expiresAt || (Date.now() + 7 * 24 * 60 * 60 * 1000);
  } else {
    normalizedBundle._expiresAt = bundle._expiresAt || (Date.now() + 60 * 1000);
  }

  const candidateIds = new Set<string>([peerId]);
  if (normalizedBundle.userId && typeof normalizedBundle.userId === 'string' && normalizedBundle.userId.trim()) {
    candidateIds.add(normalizedBundle.userId.trim());
  }

  // Сохраняем под всеми вариациями префиксов
  if (peerId.startsWith("web-")) {
    candidateIds.add(peerId.replace("web-", ""));
  } else if (peerId.startsWith("peer-")) {
    candidateIds.add(peerId.replace("peer-", ""));
  } else if (peerId.startsWith("mesh-")) {
    candidateIds.add(peerId.replace("mesh-", ""));
  }

  const idsToSave = new Set<string>();
  for (const candId of candidateIds) {
    if (source === 'ble' && candId !== peerId) {
      const existingAlias = await getOfflinePrekeyBundle(candId);
      if (existingAlias && (
        existingAlias._source === 'server' ||
        (existingAlias.identityKey && existingAlias.identityKey.toLowerCase() !== normalizedBundle.identityKey.toLowerCase())
      )) {
        console.warn(`[E2EE Prekeys] BLE-алиас ${candId} отклонен: защищен существующим/серверным бандлом.`);
        continue;
      }
      if (typeof localStorage !== 'undefined') {
        const pinnedAliasIk = localStorage.getItem(`e2ee_tofu_ik_${getArchivedSessionCacheKey(candId)}`);
        if (pinnedAliasIk && pinnedAliasIk.toLowerCase() !== normalizedBundle.identityKey.toLowerCase()) {
          console.warn(`[E2EE Prekeys] BLE-алиас ${candId} отклонен: нарушение TOFU Identity Key.`);
          continue;
        }
      }
    }
    idsToSave.add(candId);
  }

  const bundleStr = JSON.stringify(normalizedBundle);

  for (const id of idsToSave) {
    inMemoryOfflinePrekeys.set(id, normalizedBundle);
    if (typeof localStorage !== 'undefined') {
      const currentUserId = localStorage.getItem("current_user_id") || "global";
      localStorage.setItem(`e2ee_offline_prekey_${currentUserId}_${id}`, bundleStr);
      localStorage.setItem(`e2ee_offline_prekey_${id}`, bundleStr);
    }
  }

  try {
    await storageManager.execute(
      "CREATE TABLE IF NOT EXISTS offline_prekeys (peer_id TEXT PRIMARY KEY, bundle_json TEXT, updated_at INTEGER);"
    );
    for (const id of idsToSave) {
      await storageManager.execute(
        "INSERT OR REPLACE INTO offline_prekeys (peer_id, bundle_json, updated_at) VALUES (?, ?, ?);",
        [id, bundleStr, Date.now()]
      );
    }
  } catch (e) {
    // В тестовых средах без открытого SQLite игнорируем ошибку
  }
}

export async function getOfflinePrekeyBundle(peerId: string): Promise<PrekeyBundle | null> {
  if (!peerId) return null;

  const rawId = peerId.replace(/^(web-|peer-|mesh-)/, "");
  const candidates = [
    peerId,
    rawId,
    `web-${rawId}`,
    `peer-${rawId}`,
    `mesh-${rawId}`
  ];

  // 1. Поиск в оперативной памяти
  for (const cand of candidates) {
    if (inMemoryOfflinePrekeys.has(cand)) {
      const b = inMemoryOfflinePrekeys.get(cand)!;
      if (isBundleValid(b, cand)) {
        return b;
      }
    }
  }

  // 2. Поиск в SQLite
  let dbValue: string | null = null;
  let querySuccess = false;
  try {
    for (const cand of candidates) {
      const rows = await storageManager.query<{ bundle_json: string }>(
        "SELECT bundle_json FROM offline_prekeys WHERE peer_id = ?;",
        [cand]
      );
      if (rows.length > 0 && rows[0].bundle_json) {
        dbValue = rows[0].bundle_json;
        break;
      }
    }
    querySuccess = true;
  } catch (e) {
    // SQLite может быть не открыт в изолированных тестах
  }

  if (querySuccess && dbValue) {
    try {
      const parsed = JSON.parse(dbValue) as PrekeyBundle;
      if (parsed && parsed.identityKey && parsed.signedPrekey) {
        if (isBundleValid(parsed, peerId)) {
          for (const cand of candidates) {
            inMemoryOfflinePrekeys.set(cand, parsed);
          }
          return parsed;
        }
      }
    } catch (err) {
      console.error("[E2EE OfflinePrekeyStore] Ошибка парсинга бандла из SQLite:", err);
    }
  }

  // 3. Fallback на localStorage
  if (typeof localStorage !== 'undefined') {
    const currentUserId = localStorage.getItem("current_user_id") || "global";
    for (const cand of candidates) {
      const localValue = localStorage.getItem(`e2ee_offline_prekey_${currentUserId}_${cand}`) ||
                         localStorage.getItem(`e2ee_offline_prekey_${cand}`);
      if (localValue) {
        try {
          const parsed = JSON.parse(localValue) as PrekeyBundle;
          if (parsed && parsed.identityKey && parsed.signedPrekey) {
            if (isBundleValid(parsed, cand)) {
              for (const c of candidates) {
                inMemoryOfflinePrekeys.set(c, parsed);
              }
              return parsed;
            }
          }
        } catch (err) {
          return null;
        }
      }
    }
  }

  return null;
}

/**
 * Проактивный предзапас Shutdown-Safe PreKey бандлов контактов (3-DH + ML-KEM-768 без сжигания OPK).
 * Позволяет при внезапном шатдауне интернета инициировать или восстановить E2EE сессию
 * с любым контактом из списка чатов через мультихоп BLE Mesh / LAN / Store-and-Forward.
 */
const PREKEY_PREWARM_404_TTL_MS = 15 * 60 * 1000;
const prekeyPrewarmNegativeCache = new Map<string, number>();
const inFlightPrewarmPeers = new Set<string>();

export function clearPrewarmPrekeyCache(): void {
  prekeyPrewarmNegativeCache.clear();
  inFlightPrewarmPeers.clear();
}

export async function prewarmContactPrekeyBundles(peerIds: string[]): Promise<number> {
  if (!Array.isArray(peerIds) || peerIds.length === 0) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem("session_token") : null;
  if (!token) return 0;

  const currentUserId = typeof localStorage !== 'undefined'
    ? (localStorage.getItem("current_user_id") || localStorage.getItem("my_user_id") || "")
    : "";

  let warmed = 0;
  const now = Date.now();
  const minRemainingTtlMs = 12 * 60 * 60 * 1000; // Обновляем, если осталось менее 12 часов
  const uniquePeers = Array.from(new Set(peerIds.map(id => String(id || "").trim()).filter(Boolean)));

  for (const peerId of uniquePeers) {
    if (
      !peerId ||
      peerId === "me" ||
      peerId === "saved_messages" ||
      peerId === currentUserId ||
      peerId.startsWith("group-") ||
      peerId.startsWith("channel-") ||
      peerId.startsWith("mesh-") ||
      peerId.startsWith("bot-")
    ) {
      continue;
    }
    const negUntil = prekeyPrewarmNegativeCache.get(peerId) || 0;
    if (negUntil > now || inFlightPrewarmPeers.has(peerId)) {
      continue;
    }
    inFlightPrewarmPeers.add(peerId);
    try {
      const existing = await getOfflinePrekeyBundle(peerId);
      if (existing && existing._source === 'server' && !existing.oneTimePrekey && (existing._expiresAt || 0) - now > minRemainingTtlMs) {
        continue;
      }
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 4000) : null;
      try {
        const res = await fetch(getBackendUrl(`/api/v1/crypto/prekey/bundle/${encodeURIComponent(peerId)}?consume_opk=false`), {
          headers: { "Authorization": `Bearer ${token}` },
          ...(controller ? { signal: controller.signal } : {})
        });
        if (res.ok) {
          const fetched = await res.json();
          if (fetched && fetched.identityKey && fetched.signedPrekey) {
            await saveOfflinePrekeyBundle(peerId, { ...fetched, oneTimePrekey: undefined }, 'server');
            prekeyPrewarmNegativeCache.delete(peerId);
            warmed++;
          }
        } else if (res.status === 404) {
          prekeyPrewarmNegativeCache.set(peerId, Date.now() + PREKEY_PREWARM_404_TTL_MS);
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      // Тихий пропуск при сетевом сбое или 404 (группа/бот без E2EE ключей)
    } finally {
      inFlightPrewarmPeers.delete(peerId);
    }
  }
  if (warmed > 0) {
    console.log(`[E2EE Prekeys] Предзапас ключей на случай шатдауна обновлен для ${warmed} контактов (TTL 7 суток).`);
  }
  return warmed;
}

export class OfflinePrekeyStore {
  public static getLocalPrekeyBundle = getLocalPrekeyBundle;
  public static saveOfflinePrekeyBundle = saveOfflinePrekeyBundle;
  public static getOfflinePrekeyBundle = getOfflinePrekeyBundle;
  public static prewarmContactPrekeyBundles = prewarmContactPrekeyBundles;
}



async function signWithEcdsa(ecdsaPrivHex: string, dataStr: string): Promise<string> {
  const privKeyBuffer = hexToBytes(ecdsaPrivHex);
  const ecdsaPrivateKey = await crypto.subtle.importKey(
    "pkcs8",
    privKeyBuffer as any,
    {
      name: "ECDSA",
      namedCurve: "P-256",
    },
    false,
    ["sign"]
  );
  
  const dataBytes = new TextEncoder().encode(dataStr);
  const signatureBuffer = await crypto.subtle.sign(
    {
      name: "ECDSA",
      hash: { name: "SHA-256" },
    },
    ecdsaPrivateKey,
    dataBytes as any
  );
  return bytesToHex(new Uint8Array(signatureBuffer));
}

async function verifyWithEcdsa(ecdsaPubHex: string, dataStr: string, signatureHex: string): Promise<boolean> {
  try {
    const pubKeyBuffer = hexToBytes(ecdsaPubHex);
    const ecdsaPublicKey = await crypto.subtle.importKey(
      "raw",
      pubKeyBuffer as any,
      {
        name: "ECDSA",
        namedCurve: "P-256",
      },
      false,
      ["verify"]
    );
    
    const dataBytes = new TextEncoder().encode(dataStr);
    const sigBytes = hexToBytes(signatureHex);
    return await crypto.subtle.verify(
      {
        name: "ECDSA",
        hash: { name: "SHA-256" },
      },
      ecdsaPublicKey,
      sigBytes as any,
      dataBytes as any
    );
  } catch (err) {
    console.error("[E2EE ECDSA] Verification error:", err);
    return false;
  }
}

export interface HistoricalIdentityKeypair {
  ikPriv: string;
  ikPub: string;
  spkPriv: string;
  spkPub: string;
  savedAt: number;
}

const MAX_HISTORICAL_KEYPAIRS = 15;
const inMemoryHistoricalKeypairs = new Map<string, HistoricalIdentityKeypair[]>();

function getHistoricalKeyringCacheKey(): string {
  return typeof localStorage !== 'undefined'
    ? (localStorage.getItem("current_user_id") || localStorage.getItem("my_user_id") || "global")
    : "global";
}

export async function getHistoricalIdentityKeypairs(): Promise<HistoricalIdentityKeypair[]> {
  const cacheKey = getHistoricalKeyringCacheKey();
  let list: HistoricalIdentityKeypair[] = inMemoryHistoricalKeypairs.get(cacheKey) || [];
  try {
    const raw = await getKey("e2ee_historical_keypairs");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const mergedMap = new Map<string, HistoricalIdentityKeypair>();
        for (const item of [...list, ...parsed]) {
          if (
            item &&
            typeof item.ikPriv === "string" &&
            /^[0-9a-fA-F]{64}$/.test(item.ikPriv) &&
            typeof item.spkPriv === "string" &&
            /^[0-9a-fA-F]{64}$/.test(item.spkPriv)
          ) {
            const k = `${item.ikPriv.toLowerCase()}:${item.spkPriv.toLowerCase()}`;
            if (!mergedMap.has(k)) {
              mergedMap.set(k, item);
            }
          }
        }
        list = Array.from(mergedMap.values()).slice(0, MAX_HISTORICAL_KEYPAIRS);
        inMemoryHistoricalKeypairs.set(cacheKey, list);
      }
    }
  } catch {}
  return list;
}

export async function recordHistoricalIdentityKeypair(entry: {
  ikPriv?: string | null;
  ikPub?: string | null;
  spkPriv?: string | null;
  spkPub?: string | null;
}): Promise<void> {
  const ikPriv = entry.ikPriv || "";
  const spkPriv = entry.spkPriv || "";
  if (!/^[0-9a-fA-F]{64}$/.test(ikPriv) || !/^[0-9a-fA-F]{64}$/.test(spkPriv)) {
    return;
  }
  const cacheKey = getHistoricalKeyringCacheKey();
  const existing = await getHistoricalIdentityKeypairs();
  const targetKey = `${ikPriv.toLowerCase()}:${spkPriv.toLowerCase()}`;
  if (existing.some(e => `${e.ikPriv.toLowerCase()}:${e.spkPriv.toLowerCase()}` === targetKey)) {
    return;
  }
  const newItem: HistoricalIdentityKeypair = {
    ikPriv,
    ikPub: entry.ikPub || "",
    spkPriv,
    spkPub: entry.spkPub || "",
    savedAt: Date.now()
  };
  const updated = [newItem, ...existing].slice(0, MAX_HISTORICAL_KEYPAIRS);
  inMemoryHistoricalKeypairs.set(cacheKey, updated);
  try {
    await setKey("e2ee_historical_keypairs", JSON.stringify(updated));
  } catch {}
}

const lastPeerBundleCheckAt = new Map<string, number>();

export async function ensureLocalIdentityKeys(skipPublishOnRegen: boolean = false): Promise<{ ikPriv: string; ikPub: string; spkPriv: string; spkPub: string }> {
  let ikPriv = await getKey("e2ee_ik_priv");
  let ikPub = await getKey("e2ee_ik_pub");
  let spkPriv = await getKey("e2ee_spk_priv");
  let spkPub = await getKey("e2ee_spk_pub");
  const ikPrivEcdsa = await getKey("e2ee_ik_priv_ecdsa");
  let identityRegenerated = false;

  // RK-2: расшифровка enc:v2 при утерянном KEK молча возвращает мусор (AES-CTR не падает,
  // TextDecoder декодирует что угодно) — раньше hexToBytes(мусор) давал <32 байт и X25519
  // крэшился на BigInt(undefined). Повреждённая связка приравнивается к отсутствующей.
  const isValidPriv = (v: string | null | undefined) => typeof v === "string" && /^[0-9a-fA-F]{64}$/.test(v);
  const isValidPub = (v: string | null | undefined) => typeof v === "string" && /^[0-9a-fA-F]+$/.test(v) && (v.length === 64 || v.length === 194);
  const isValidPkcs8 = (v: string | null | undefined) => typeof v === "string" && /^[0-9a-fA-F]+$/.test(v) && v.length >= 100 && v.length % 2 === 0;

  if (isValidPriv(ikPriv) && isValidPriv(spkPriv)) {
    await recordHistoricalIdentityKeypair({ ikPriv, ikPub, spkPriv, spkPub });
  }

  if ((ikPriv && !isValidPriv(ikPriv)) || (ikPub && !isValidPub(ikPub)) || (ikPrivEcdsa && !isValidPkcs8(ikPrivEcdsa))) {
    console.error("[E2EE] Связка Identity-ключей повреждена (невалидный hex после расшифровки enc:v2 — вероятен утерянный KEK). Регенерируем identity.");
    ikPriv = null;
    ikPub = null;
  }

  if (!ikPriv || !ikPub) {
    const ik = generateX25519KeyPair();
    const ecdsaKeyPair = await crypto.subtle.generateKey(
      {
        name: "ECDSA",
        namedCurve: "P-256",
      },
      true,
      ["sign", "verify"]
    );
    const rawPub = await crypto.subtle.exportKey("raw", ecdsaKeyPair.publicKey);
    const pkcs8Priv = await crypto.subtle.exportKey("pkcs8", ecdsaKeyPair.privateKey);
    
    const ikPubX25519 = bytesToHex(ik.publicKey);
    const ikPubEcdsa = bytesToHex(new Uint8Array(rawPub));
    
    ikPriv = bytesToHex(ik.privateKey);
    ikPub = ikPubX25519 + ikPubEcdsa; // слияние: ikPub_X25519 (hex) + ikPub_ECDSA (hex)
    
    await setKey("e2ee_ik_priv", ikPriv);
    await setKey("e2ee_ik_pub", ikPub);
    await setKey("e2ee_ik_priv_ecdsa", bytesToHex(new Uint8Array(pkcs8Priv)));
    await setKey("e2ee_ik_pub_ecdsa", ikPubEcdsa);
    identityRegenerated = true;
  }
  
  // RK-2: тот же запрет мусора для Signed Prekey (крэшлит initializeSessionB при приёме)
  if ((spkPriv && !isValidPriv(spkPriv)) || (spkPub && !isValidPriv(spkPub))) {
    console.error("[E2EE] Signed Prekey повреждён (невалидный hex) — регенерируем.");
    spkPriv = null;
    spkPub = null;
  }
  
  if (!spkPriv || !spkPub) {
    const spk = generateX25519KeyPair();
    spkPriv = bytesToHex(spk.privateKey);
    spkPub = bytesToHex(spk.publicKey);
    
    await setKey("e2ee_spk_priv", spkPriv);
    await setKey("e2ee_spk_pub", spkPub);
    
    const ecdsaPrivHex = await getKey("e2ee_ik_priv_ecdsa");
    if (!ecdsaPrivHex) throw new Error("ECDSA private key not found");
    const sig = await signWithEcdsa(ecdsaPrivHex, spkPub);
    await setKey("e2ee_spk_sig", sig);
  }

  await recordHistoricalIdentityKeypair({ ikPriv, ikPub, spkPriv, spkPub });

  // RK-2: после регенерации identity сервер обязан получить свежий бандл, иначе пиры
  // продолжат рукопожатия со старым identity. При сбое публикации сессии восстановятся
  // через reset-цикл при следующем старте приложения.
  if (identityRegenerated && !skipPublishOnRegen) {
    try {
      await ensureAndPublishPrekeys();
    } catch (e) {
      console.warn("[E2EE] Публикация prekeys после регенерации identity не удалась (будет повторена при старте):", e);
    }
  }

  // Автосохранение сейфа (только при смене ключей или первой синхронизации за сессию,
  // чтобы не блокировать каждый вызов ensureLocalIdentityKeys 600k итерациями PBKDF2 и сетью)
  const username = typeof localStorage !== 'undefined'
    ? (localStorage.getItem("username") || localStorage.getItem("current_user_id"))
    : null;
  if (username && typeof sessionStorage !== 'undefined') {
    const pin = sessionStorage.getItem(`db_local_pin_${username}`);
    const vaultFp = `${username}:${ikPub}:${spkPub}`;
    if (pin && (identityRegenerated || (globalThis as any).__gossipLastVaultFp !== vaultFp)) {
      (globalThis as any).__gossipLastVaultFp = vaultFp;
      await uploadVault(pin, username).catch(err => {
        console.error("[E2EE Vault Auto-Save] Auto-save during ensureLocalIdentityKeys failed:", err);
      });
    }
  }
  
  return { ikPriv, ikPub, spkPriv, spkPub };
}

let inFlightEnsurePrekeys: Promise<void> | null = null;

export async function ensureAndPublishPrekeys(): Promise<void> {
  if (inFlightEnsurePrekeys) {
    return inFlightEnsurePrekeys;
  }
  inFlightEnsurePrekeys = _ensureAndPublishPrekeysImpl().finally(() => {
    inFlightEnsurePrekeys = null;
  });
  return inFlightEnsurePrekeys;
}

async function _ensureAndPublishPrekeysImpl(): Promise<void> {
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem("session_token") : null;
  if (!token) return;
  
  const keys = await ensureLocalIdentityKeys(true);
  const ikPub = keys.ikPub;
  const spkPub = keys.spkPub;
  const spkSig = await getKey("e2ee_spk_sig");
  
  const localOpksJson = await getKey("e2ee_opks");
  const localOpks: Record<string, { priv: string; pub: string }> = parseOpkPoolSafe(localOpksJson);
  const opkList = [];
  
  // CRP-006: Ротация OPK. Использованные OPK удаляются сразу в initializeSessionB.
  // При публикации генерируем ТОЛЬКО новые ключи и шлем на сервер активный пул свежих неиспользованных ключей,
  // чтобы серверный wipe+reinsert в e2ee_one_time_prekeys не воскрешал ранее использованные.
  let opkPoolChanged = false;
  for (const idStr of Object.keys(localOpks)) {
    const numId = parseInt(idStr, 10);
    if (recentlyConsumedLocalOpks.has(idStr) || (!isNaN(numId) && numId <= 20)) {
      delete localOpks[idStr];
      opkPoolChanged = true;
    }
  }

  let seqFloor = parseInt((await getKey("e2ee_opk_seq_floor")) || "0", 10);
  if (isNaN(seqFloor) || seqFloor < 1000) {
    seqFloor = 1000 + (Math.floor(Date.now() / 1000) % 10000000);
  }

  const opkCount = Object.keys(localOpks).length;
  if (opkCount < 10) {
    const needed = 20 - opkCount;
    generateOpkBatch(localOpks, needed, seqFloor);
    opkPoolChanged = true;
  }

  let highestId = seqFloor;
  for (const idStr of Object.keys(localOpks)) {
    const num = parseInt(idStr, 10);
    if (!isNaN(num) && num > highestId) highestId = num;
  }
  if (highestId > seqFloor) {
    await setKey("e2ee_opk_seq_floor", String(highestId));
  }
  if (opkPoolChanged) {
    await setKey("e2ee_opks", JSON.stringify(localOpks));
  }

  // В payload на сервер отправляем ТОЛЬКО свежие неиспользованные OPK
  for (const id in localOpks) {
    opkList.push({
      id: parseInt(id, 10),
      key: localOpks[id].pub
    });
  }
  
  const mlsKyberPub = typeof localStorage !== 'undefined' ? (localStorage.getItem("mls_kyber_pub") || undefined) : undefined;

  try {
    const pubCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const pubTimer = pubCtrl ? setTimeout(() => pubCtrl.abort(), 5500) : null;
    const response = await fetch(getBackendUrl("/api/v1/crypto/prekey/publish"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify({
        identityKey: ikPub,
        signedPrekey: {
          key: spkPub,
          signature: spkSig
        },
        oneTimePrekeys: opkList,
        deviceKeyKyber: mlsKyberPub
      }),
      ...(pubCtrl ? { signal: pubCtrl.signal } : {})
    }).finally(() => {
      if (pubTimer) clearTimeout(pubTimer);
    });
    if (!response.ok) {
      console.error("[E2EE Manager] Failed to publish prekeys to server");
    } else {
      const pubJson = await response.json().catch(() => null);
      const savedOpks = typeof pubJson?.saved_opks === 'number' ? pubJson.saved_opks : opkList.length;
      const rejectedIds: number[] = Array.isArray(pubJson?.rejected_opk_ids)
        ? pubJson.rejected_opk_ids.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n))
        : [];

      let poolTrimmed = false;
      for (const rid of rejectedIds) {
        if (localOpks[String(rid)]) {
          delete localOpks[String(rid)];
          poolTrimmed = true;
        }
      }

      if (savedOpks < 5) {
        // Сервер отклонил использованные/дублирующиеся OPK (или пул пуст) -> полностью обновляем локальный пул с новым seq_floor
        for (const oldId of Object.keys(localOpks)) {
          delete localOpks[oldId];
        }
        const maxRejected = rejectedIds.length > 0 ? Math.max(...rejectedIds) : 0;
        const baseFloor = Math.max(highestId, seqFloor, maxRejected, 1000 + (Math.floor(Date.now() / 1000) % 10000000)) + 100;
        generateOpkBatch(localOpks, 20, baseFloor);
        let newHighest = baseFloor;
        for (const idStr of Object.keys(localOpks)) {
          const num = parseInt(idStr, 10);
          if (!isNaN(num) && num > newHighest) newHighest = num;
        }
        await setKey("e2ee_opk_seq_floor", String(newHighest));
        await setKey("e2ee_opks", JSON.stringify(localOpks));

        const retryOpkList = Object.keys(localOpks).map((id) => ({
          id: parseInt(id, 10),
          key: localOpks[id].pub,
        }));
        const retryCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const retryTimer = retryCtrl ? setTimeout(() => retryCtrl.abort(), 5500) : null;
        try {
          const retryRes = await fetch(getBackendUrl("/api/v1/crypto/prekey/publish"), {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${token}`
            },
            body: JSON.stringify({
              identityKey: ikPub,
              signedPrekey: {
                key: spkPub,
                signature: spkSig
              },
              oneTimePrekeys: retryOpkList,
              deviceKeyKyber: mlsKyberPub
            }),
            ...(retryCtrl ? { signal: retryCtrl.signal } : {})
          });
          if (!retryRes.ok) {
            console.error("[E2EE Manager] Retry publish fresh prekeys failed");
          } else {
            console.log(`[E2EE Manager] Replenished and published ${retryOpkList.length} fresh OPKs (previous saved_opks=${savedOpks})`);
          }
        } finally {
          if (retryTimer) clearTimeout(retryTimer);
        }
      } else {
        if (poolTrimmed) {
          await setKey("e2ee_opks", JSON.stringify(localOpks));
        }
        console.log("[E2EE Manager] Prekeys published successfully to server");
      }
    }
  } catch (err) {
    console.error("[E2EE Manager] Error publishing prekeys:", err);
  }

  // Автосохранение сейфа
  const username = typeof localStorage !== 'undefined'
    ? (localStorage.getItem("username") || localStorage.getItem("current_user_id"))
    : null;
  if (username && typeof sessionStorage !== 'undefined') {
    const pin = sessionStorage.getItem(`db_local_pin_${username}`);
    if (pin) {
      await uploadVault(pin, username).catch(err => {
        console.error("[E2EE Vault Auto-Save] Auto-save during ensureAndPublishPrekeys failed:", err);
      });
    }
  }
}


export function hasPeerIdentityKeyChanged(peerId: string): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(`e2ee_ik_changed_${getArchivedSessionCacheKey(peerId)}`) === "1";
  } catch {
    return false;
  }
}

export async function initializeSessionA(recipientId: string, bundle: PrekeyBundle): Promise<any> {
  if (!bundle || !bundle.identityKey || !bundle.signedPrekey || !bundle.signedPrekey.key) {
    throw new Error(`Invalid prekey bundle for ${recipientId}`);
  }
  const keys = await ensureLocalIdentityKeys();
  const ikAPrivHex = keys.ikPriv;
  
  const ikAPriv = hexToBytes(ikAPrivHex);
  
  // Разделяем комбинированный identityKey Боба
  const ikBPubHex = bundle.identityKey;
  const ikBPubX25519Hex = ikBPubHex.substring(0, 64);
  const ikBPubEcdsaHex = ikBPubHex.substring(64);
  
  // Проверяем подпись signedPrekey
  const isSigValid = await verifyWithEcdsa(ikBPubEcdsaHex, bundle.signedPrekey.key, bundle.signedPrekey.signature);
  if (!isSigValid) {
    throw new Error("Invalid signed prekey signature");
  }
  
  const ikBPub = hexToBytes(ikBPubX25519Hex);
  const spkBPub = hexToBytes(bundle.signedPrekey.key);
  
  const ekA = generateX25519KeyPair();
  
  const dh1 = calculateX25519SharedSecret(ikAPriv, spkBPub);
  const dh2 = calculateX25519SharedSecret(ekA.privateKey, ikBPub);
  const dh3 = calculateX25519SharedSecret(ekA.privateKey, spkBPub);
  
  let combinedDH;
  if (bundle.oneTimePrekey) {
    const opkBPub = hexToBytes(bundle.oneTimePrekey.key);
    const dh4 = calculateX25519SharedSecret(ekA.privateKey, opkBPub);
    combinedDH = new Uint8Array([...dh1, ...dh2, ...dh3, ...dh4]);
  } else {
    combinedDH = new Uint8Array([...dh1, ...dh2, ...dh3]);
  }
  
  const sk = await hkdfDeriveKey(combinedDH, "X3DH-SharedKey", 32);
  
  const rk = sk;
  const dhLocal = generateX25519KeyPair();
  const dhRemote = spkBPub;
  
  const dhShared = calculateX25519SharedSecret(dhLocal.privateKey, dhRemote);
  const [rkNew, ckSend] = await kdfRK(rk, dhShared);
  
  const existingSession = await getSession(recipientId);
  if (existingSession) {
    await archiveSessionForPeer(recipientId, existingSession);
  }
  const peerCacheKey = getArchivedSessionCacheKey(recipientId);
  if (typeof localStorage !== "undefined") {
    try {
      const pinnedIk =
        localStorage.getItem(`e2ee_tofu_ik_${peerCacheKey}`) ||
        existingSession?.peerIdentityKey ||
        existingSession?.peerIdentityKeyHex;
      if (pinnedIk && pinnedIk !== bundle.identityKey) {
        localStorage.setItem(`e2ee_ik_changed_${peerCacheKey}`, "1");
      } else {
        localStorage.setItem(`e2ee_tofu_ik_${peerCacheKey}`, bundle.identityKey);
        localStorage.removeItem(`e2ee_ik_changed_${peerCacheKey}`);
      }
    } catch {}
  }
  const preservedFromSession = existingSession?.skippedMessageKeys ? { ...existingSession.skippedMessageKeys } : {};
  const preservedFromBuffer = await consumePreservedSkippedKeysForPeer(recipientId);
  const preservedSkippedKeys = { ...preservedFromSession, ...preservedFromBuffer };

  const session = {
    peerIdentityKey: bundle.identityKey,
    peerIdentityKeyHex: bundle.identityKey,
    peerSpkPub: bundle.signedPrekey.key,
    rk: bytesToHex(rkNew),
    ckSend: bytesToHex(ckSend),
    ckRecv: "",
    dhLocalPriv: bytesToHex(dhLocal.privateKey),
    dhLocalPub: bytesToHex(dhLocal.publicKey),
    dhRemotePub: bytesToHex(dhRemote),
    ns: 0,
    nr: 0,
    pn: 0,
    createdAt: Date.now(),
    skippedMessageKeys: preservedSkippedKeys,
    x3dhInfo: {
      ekAPub: bytesToHex(ekA.publicKey),
      ekAPubHex: bytesToHex(ekA.publicKey),
      ikAPub: keys.ikPub,
      ikAPubHex: keys.ikPub,
      ikaPubHex: keys.ikPub,
      opkId: bundle.oneTimePrekey ? bundle.oneTimePrekey.id : null,
      isInitiator: true
    }
  };
  
  lastPeerBundleCheckAt.set(getArchivedSessionCacheKey(recipientId), Date.now());
  await saveSession(recipientId, session);
  return session;
}

export async function initializeSessionB(
  senderId: string,
  x3dhPayload: any,
  persist = true,
  overrideLocalKeys?: { ikPriv: string; spkPriv: string; spkPub?: string }
): Promise<any> {
  const keys = overrideLocalKeys ? null : await ensureLocalIdentityKeys();
  const ikBPrivHex = overrideLocalKeys?.ikPriv || keys!.ikPriv;
  const spkBPrivHex = overrideLocalKeys?.spkPriv || keys!.spkPriv;
  
  const ikBPriv = hexToBytes(ikBPrivHex);
  const spkBPriv = hexToBytes(spkBPrivHex);
  
  // Разделяем комбинированный identityKey Алисы с полной поддержкой Dual-Casing
  const ikAPubHex = x3dhPayload.ikAPubHex || 
                    (x3dhPayload as any).ikaPubHex || 
                    (x3dhPayload as any).ikAPub || 
                    (x3dhPayload as any).ik_a_pub_hex;
  if (!ikAPubHex) {
    throw new Error("[E2EE] Missing ikAPub in X3DH payload");
  }
  const ikAPubX25519Hex = ikAPubHex.substring(0, 64);
  const ikAPub = hexToBytes(ikAPubX25519Hex);

  const ekAPubHex = x3dhPayload.ekAPubHex || 
                    (x3dhPayload as any).ekapubHex || 
                    (x3dhPayload as any).ekAPub || 
                    (x3dhPayload as any).ek_a_pub_hex;
  if (!ekAPubHex) {
    throw new Error("[E2EE] Missing ekAPub in X3DH payload");
  }
  const ekAPub = hexToBytes(ekAPubHex);
  
  const dh1 = calculateX25519SharedSecret(spkBPriv, ikAPub);
  const dh2 = calculateX25519SharedSecret(ikBPriv, ekAPub);
  const dh3 = calculateX25519SharedSecret(spkBPriv, ekAPub);
  
  let combinedDH;
  const targetOpkId = x3dhPayload.opkId !== undefined ? x3dhPayload.opkId : (x3dhPayload as any).opkid;
  if (targetOpkId !== null && targetOpkId !== undefined) {
    const localOpksJson = await getKey("e2ee_opks");
    const localOpks = parseOpkPoolSafe(localOpksJson);
    const opk = localOpks[targetOpkId];
    const recentSameFlightOpk = recentlyConsumedLocalOpks.get(String(targetOpkId));
    if (opk && opk.priv) {
      const opkBPriv = hexToBytes(opk.priv);
      const dh4 = calculateX25519SharedSecret(opkBPriv, ekAPub);
      combinedDH = new Uint8Array([...dh1, ...dh2, ...dh3, ...dh4]);
      // CRP-006 / CR-1: Использованный OPK удаляется локально ТОЛЬКО при persist=true
      if (persist) {
        recordConsumedLocalOpk(targetOpkId, opk, senderId, ekAPubHex);
        delete localOpks[targetOpkId];
        await setKey("e2ee_opks", JSON.stringify(localOpks));
      }
    } else if (
      recentSameFlightOpk &&
      recentSameFlightOpk.priv &&
      recentSameFlightOpk.senderId === String(senderId)
    ) {
      // Повторное обращение к тому же OPK тем же самым отправителем (тот же senderId: ns > 0, recovery или повторный бандл из 5s серверного кэша)
      const opkBPriv = hexToBytes(recentSameFlightOpk.priv);
      const dh4 = calculateX25519SharedSecret(opkBPriv, ekAPub);
      combinedDH = new Uint8Array([...dh1, ...dh2, ...dh3, ...dh4]);
    } else {
      // CR-1: Отправитель выполнил 4-DH с целевым OPK, но ключ локально отсутствует или уже сожжён.
      // Запрещаем тихий 3-DH fallback (приводящий к гарантированному MAC-fail и расхождению ключей).
      throw new Error(`[E2EE initializeSessionB] OPK с id ${targetOpkId} отсутствует или уже использован локально (OPK consumed). 3-DH fallback запрещен.`);
    }
  } else {
    // Легитимный 3-DH (сервер выдал бандл без OPK)
    combinedDH = new Uint8Array([...dh1, ...dh2, ...dh3]);
  }
  
  const sk = await hkdfDeriveKey(combinedDH, "X3DH-SharedKey", 32);
  
  const rk = sk;
  
  // R3: Сохраняем неиспользованные skippedMessageKeys от предыдущей сессии при ре-инициализации
  const existingSession = await getSession(senderId);
  const preservedFromSession = existingSession?.skippedMessageKeys ? { ...existingSession.skippedMessageKeys } : {};
  const preservedFromBuffer = persist ? await consumePreservedSkippedKeysForPeer(senderId) : {};
  const preservedSkippedKeys = { ...preservedFromSession, ...preservedFromBuffer };

  const session = {
    peerIdentityKey: ikAPubHex,
    peerIdentityKeyHex: ikAPubHex,
    rk: bytesToHex(rk),
    ckSend: "",
    ckRecv: "",
    dhLocalPriv: spkBPrivHex,
    dhLocalPub: overrideLocalKeys?.spkPub || (await getKey("e2ee_spk_pub")) || "",
    dhRemotePub: bytesToHex(ekAPub),
    ns: 0,
    nr: 0,
    pn: 0,
    createdAt: Date.now(),
    skippedMessageKeys: preservedSkippedKeys,
    x3dhInfo: {
      ekAPub: ekAPubHex,
      ekAPubHex: ekAPubHex,
      ikAPub: ikAPubHex,
      ikAPubHex: ikAPubHex,
      ikaPubHex: ikAPubHex,
      opkId: targetOpkId ?? null,
      isInitiator: false
    }
  };
  
  if (persist) {
    if (existingSession) {
      await archiveSessionForPeer(senderId, existingSession);
    }
    await saveSession(senderId, session);
  }
  return session;
}

export async function getSelfHistoryKey(): Promise<CryptoKey> {
  const keys = await ensureLocalIdentityKeys();
  const ikPrivHex = keys.ikPriv;
  const ikPubX25519Hex = keys.ikPub.substring(0, 64);
  const cacheKey = `${ikPrivHex}:${ikPubX25519Hex}`;
  const cachedKey = selfHistoryKeyCache.get(cacheKey);
  if (cachedKey) {
    selfHistoryKeyCache.delete(cacheKey);
    selfHistoryKeyCache.set(cacheKey, cachedKey);
    return cachedKey;
  }

  const ikPriv = hexToBytes(ikPrivHex);
  const ikPub = hexToBytes(ikPubX25519Hex);

  const sharedSecret = calculateX25519SharedSecret(ikPriv, ikPub);
  const keyBytes = await hkdfDeriveKey(sharedSecret, "GossipSelfHistory-SharedKey", 32);

  const importedKey = await crypto.subtle.importKey(
    "raw",
    keyBytes as any,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
  if (selfHistoryKeyCache.size >= MAX_SELF_HISTORY_KEY_CACHE) {
    const oldest = selfHistoryKeyCache.keys().next().value;
    if (oldest !== undefined) selfHistoryKeyCache.delete(oldest);
  }
  selfHistoryKeyCache.set(cacheKey, importedKey);
  return importedKey;
}

export async function decryptSelfMessage(encryptedPayloadStr: string): Promise<string> {
  const payload = JSON.parse(encryptedPayloadStr);
  const { selfCiphertextHex, selfIvHex } = payload;
  if (!selfCiphertextHex || !selfIvHex) {
    throw new Error("No self-encryption fields found in payload");
  }
  
  const selfAesKey = await getSelfHistoryKey();
  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: hexToBytes(selfIvHex) as any },
    selfAesKey,
    hexToBytes(selfCiphertextHex) as any
  );
  
  return new TextDecoder().decode(decryptedBuffer);
}

export interface EncryptMessageOptions {
  offlineBundle?: PrekeyBundle | null;
  forceX3DH?: boolean;
  preferOffline?: boolean;
}

const peersNeedingRehandshake = new Set<string>();

// v2.2.14 (анти-пинг-понг ре-рукопожатий): время последней успешной сходимости сессии с пиром.
// Метки ре-рукопожатия, приходящие сразу после сходимости (след crossed-handshake tie-break'а),
// подавляются кулдауном: casualties проигравшей ветки иначе запускали новый цикл
// одновременной пере-инициализации у обеих сторон бесконечно.
const sessionConvergedAt = new Map<string, number>();
export const REHANDSHAKE_MARK_COOLDOWN_MS = 45000;

export function recordSessionConverged(peerId: string): void {
  const pId = String(peerId);
  if (!pId) return;
  sessionConvergedAt.set(pId, Date.now());
}

/** Только для тестов: сброс состояния дебаунса сходимости. */
export function __resetRehandshakeDebounceForTests(): void {
  sessionConvergedAt.clear();
}

export function markPeerNeedsRehandshake(peerId: string, force = false): void {
  const pId = String(peerId);
  clearTieBreakLoserForPeer(pId);
  if (force) {
    sessionConvergedAt.delete(pId);
  }
  const convergedAt = sessionConvergedAt.get(pId) || 0;
  if (!force && convergedAt > 0 && Date.now() - convergedAt < REHANDSHAKE_MARK_COOLDOWN_MS) {
    console.log(`[E2EE Crypto] Метка ре-рукопожатия для ${pId} подавлена кулдауном анти-пинг-понга (сессия сведена ${Date.now() - convergedAt}мс назад).`);
    return;
  }
  peersNeedingRehandshake.add(pId);
  console.log(`[E2EE Crypto] Пир ${pId} помечен как требующий X3DH ре-рукопожатия (Self-Healing).`);
  setKey(`needs_rehandshake_${pId}`, "1").catch(err => {
    console.warn(`[E2EE Crypto] Ошибка сохранения ключа needs_rehandshake_${pId}:`, err);
  });
  // Персистируем флаг в сессию через мьютекс (CR-4)
  withPeerLock(pId, async () => {
    const session = await getSession(pId);
    if (session) {
      session.needsRehandshake = true;
      await saveSession(pId, session);
    }
  }).catch(err => {
    console.warn(`[E2EE Crypto] Ошибка персистирования needsRehandshake в сессию для ${pId}:`, err);
  });
}

export function isPeerNeedsRehandshake(peerId: string): boolean {
  return peersNeedingRehandshake.has(String(peerId));
}

export async function checkPeerNeedsRehandshakeAsync(peerId: string): Promise<boolean> {
  const pId = String(peerId);
  if (peersNeedingRehandshake.has(pId)) return true;
  try {
    const flag = await getKey(`needs_rehandshake_${pId}`);
    if (flag === "1") {
      peersNeedingRehandshake.add(pId);
      return true;
    }
    const session = await getSession(pId);
    if (session?.needsRehandshake) {
      peersNeedingRehandshake.add(pId);
      return true;
    }
  } catch (e) {
    // fallback to in-memory set
  }
  return false;
}

export function clearPeerNeedsRehandshake(peerId: string): void {
  const pId = String(peerId);
  peersNeedingRehandshake.delete(pId);
  setKey(`needs_rehandshake_${pId}`, "").catch(() => {});
}

export async function encryptMessage(
  recipientId: string,
  plaintext: string,
  options?: EncryptMessageOptions
): Promise<string> {
  return withPeerLock(recipientId, async () => {
    if (isE2EEMessage(plaintext)) {
      console.log(`[E2EE Crypto] Message for ${recipientId} is already E2EE encrypted, returning as is`);
      return plaintext;
    }
    let session = await getSession(recipientId);
    let isFirstMessage = false;
    
    const needsRehandshakeFlag = await checkPeerNeedsRehandshakeAsync(recipientId);
    // R2 Self-Healing: если сессии нет, либо запрошено принудительное X3DH, либо пир помечен как рассинхронизированный
    let needsFreshHandshake = !session || Boolean(options?.forceX3DH) || isPeerNeedsRehandshake(recipientId) || Boolean(session?.needsRehandshake) || needsRehandshakeFlag;

    // Защита от залипшей неподтвержденной Session A (Zombie Initiator Session):
    // 1) Если активная сессия ни разу не получила ответа (nr=0), но в архиве есть живая сессия с nr>0 (собеседник отвечал по своей ветке после tie-break),
    //    продвигаем рабочую архивную сессию в основную.
    // 2) Если неподтвержденная Session A уже отправляла сообщения (ns >= 1) более 45 секунд назад и так и не получила ни одного ответа (nr === 0),
    //    при наличии сети выполняем свежее X3DH-рукопожатие вместо бесконечного шифрования в мёртвую ветку.
    if (!needsFreshHandshake && session && (!session.ckRecv || session.nr === 0)) {
      const sessionAge = session.createdAt ? (Date.now() - session.createdAt) : 0;
      if (sessionAge > 15000 || (session.ns || 0) > 1) {
        const archivedList = await getArchivedSessionsForPeer(recipientId);
        const workingArchIdx = archivedList.findIndex(
          s => s && s.ckRecv && (s.nr || 0) > 0 && ((s.createdAt || s.archivedAt || 0) >= (session.createdAt || 0) - 60000)
        );
        if (workingArchIdx !== -1) {
          const promoted = archivedList[workingArchIdx];
          archivedList.splice(workingArchIdx, 1);
          await saveArchivedSessionsForPeer(recipientId, archivedList);
          await archiveSessionForPeer(recipientId, session);
          await saveSession(recipientId, promoted);
          session = promoted;
          clearTieBreakLoserForPeer(recipientId);
          console.log(`[E2EE Crypto] Обнаружена живая архивная сессия (nr=${promoted.nr}) при неподтвержденной активной Session A для ${recipientId}. Промоутим рабочую сессию.`);
        }
      }
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem("session_token") : null;
      const isKnownOffline = Boolean(options?.preferOffline) || Boolean(options?.offlineBundle) || (typeof navigator !== 'undefined' && navigator.onLine === false);
      if (
        token &&
        !isKnownOffline &&
        (!session.ckRecv || session.nr === 0) &&
        (session.ns || 0) >= 1 &&
        session.createdAt &&
        Date.now() - session.createdAt > 45000
      ) {
        console.warn(`[E2EE Crypto] Неподтвержденная Session A для ${recipientId} (ns=${session.ns}, nr=0, возраст=${Math.round((Date.now() - session.createdAt) / 1000)}с) не получила ответа. Инициируем свежее X3DH-рукопожатие.`);
        await archiveSessionForPeer(recipientId, session);
        clearTieBreakLoserForPeer(recipientId);
        needsFreshHandshake = true;
      }
    }

    // Pre-Send Key Verification (non-blocking): при наличии локальной сессии не тормозим encryptMessage
    // 2.5с сетевым запросом; проверяем актуальность IK/SPK пира в фоне и при смене помечаем rehandshake.
    if (!needsFreshHandshake && session && !options?.offlineBundle && !options?.preferOffline) {
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem("session_token") : null;
      const isKnownOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const peerIk = String(session.peerIdentityKey || session.peerIdentityKeyHex || "");
      const checkKey = getArchivedSessionCacheKey(recipientId);
      const lastCheck = lastPeerBundleCheckAt.get(checkKey) || 0;
      const checkIntervalMs = (!session.ckRecv || session.nr === 0) ? 4000 : 10000;
      if (token && !isKnownOffline && typeof fetch === 'function' && /^[0-9a-fA-F]{64,}$/.test(peerIk) && Date.now() - lastCheck > checkIntervalMs) {
        lastPeerBundleCheckAt.set(checkKey, Date.now());
        const expectedSessionIk = peerIk.toLowerCase();
        const expectedSessionSpk = String(session.peerSpkPub || "").toLowerCase();
        const startedDriver = (storageManager as any).driver;
        const startedInit = storageManager.getIsInitialized();
        void (async () => {
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;
          try {
            const res = await fetch(getBackendUrl(`/api/v1/crypto/prekey/bundle/${recipientId}`), {
              headers: {
                "Authorization": `Bearer ${token}`,
                "X-Consume-Opk": "false"
              },
              ...(controller ? { signal: controller.signal } : {})
            });
            if (!res.ok) return;
            if ((storageManager as any).driver !== startedDriver || storageManager.getIsInitialized() !== startedInit) {
              return;
            }
            const serverBundle = await res.json();
            const serverIk = String(serverBundle?.identityKey || "").toLowerCase();
            const serverSpk = String(serverBundle?.signedPrekey?.key || "").toLowerCase();
            if (
              (serverIk && expectedSessionIk && serverIk !== expectedSessionIk) ||
              (serverSpk && expectedSessionSpk && serverSpk !== expectedSessionSpk)
            ) {
              await withPeerLock(recipientId, async () => {
                if ((storageManager as any).driver !== startedDriver || storageManager.getIsInitialized() !== startedInit) {
                  return;
                }
                const latestSession = await getSession(recipientId);
                if (!latestSession) return;
                const latestIk = String(latestSession.peerIdentityKey || latestSession.peerIdentityKeyHex || "").toLowerCase();
                const latestSpk = String(latestSession.peerSpkPub || "").toLowerCase();
                if (
                  (serverIk && latestIk && serverIk !== latestIk) ||
                  (serverSpk && latestSpk && serverSpk !== latestSpk)
                ) {
                  console.warn(`[E2EE Crypto] Background Key Check: обнаружена смена ключей пира ${recipientId} на сервере (IK/SPK). Помечаем сессию на переинициализацию X3DH.`);
                  await archiveSessionForPeer(recipientId, latestSession);
                  markPeerNeedsRehandshake(recipientId, true);
                }
              });
            }
          } catch {
            // При таймауте/оффлайне продолжаем использовать существующую сессию
          } finally {
            if (timer) clearTimeout(timer);
          }
        })();
      }
    }

    if (needsFreshHandshake) {
      // CR-3: Не очищаем flag и буфер ДО успешного fetch и initializeSessionA!
      const preservedFromSession = session?.skippedMessageKeys ? { ...session.skippedMessageKeys } : {};
      let bundle: PrekeyBundle | null = options?.offlineBundle || null;
      let fetchedFromServer = false;
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem("session_token") : null;
      const isKnownOffline = Boolean(options?.preferOffline) || (typeof navigator !== 'undefined' && navigator.onLine === false);
      
      // MSH-1: Серверный бандл имеет наивысший приоритет. При наличии сетевого доступа сначала запрашиваем сервер (10s таймаут + ретрай для VPN)
      if (!bundle && token && !isKnownOffline) {
        for (let attempt = 0; attempt < 2 && !bundle; attempt++) {
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
          try {
            const res = await fetch(getBackendUrl(`/api/v1/crypto/prekey/bundle/${recipientId}`), {
              headers: { "Authorization": `Bearer ${token}` },
              ...(controller ? { signal: controller.signal } : {})
            });
            if (res.ok) {
              const fetched = await res.json();
              if (fetched && fetched.identityKey) {
                bundle = fetched;
                fetchedFromServer = true;
                // Кэшируем Shutdown-Safe 3-DH бандл БЕЗ одноразового OPK (TTL 7 суток),
                // чтобы при будущем шатдауне интернета оффлайн-кэш не содержал уже сожженный OPK (CR-2)
                await saveOfflinePrekeyBundle(recipientId, { ...fetched, oneTimePrekey: undefined }, 'server');
              }
              break;
            } else if (res.status === 404) {
              break;
            }
          } catch (fetchErr) {
            console.warn(`[E2EE Crypto] Попытка ${attempt + 1}/2 скачивания серверного бандла для ${recipientId} не удалась (VPN / таймаут):`, fetchErr);
            if (attempt === 0) {
              await new Promise(r => setTimeout(r, 400));
            }
          } finally {
            if (timer) clearTimeout(timer);
          }
        }
      }

      // Если сервер недоступен или оффлайн, используем локальный оффлайн-бандл (с проверкой TTL для BLE / 7d для Server 3-DH)
      if (!bundle) {
        bundle = await getOfflinePrekeyBundle(recipientId);
      }

      if (bundle) {
        // CR-2: Проверка на повторное использование сожженного OPK
        if (bundle.oneTimePrekey && bundle.oneTimePrekey.id !== undefined && bundle.oneTimePrekey.id !== null) {
          const opkKey = `${recipientId}:${bundle.oneTimePrekey.id}`;
          if (consumedServerOpkIds.has(opkKey)) {
            if (fetchedFromServer) {
              console.warn(`[E2EE Crypto] Сервер вернул уже использованный OPK id=${bundle.oneTimePrekey.id} для ${recipientId} (коллизия ID / 5s кэш). Переходим на чистый 3-DH без OPK.`);
              bundle = { ...bundle, oneTimePrekey: undefined };
              await saveOfflinePrekeyBundle(recipientId, bundle, 'server');
            } else {
              throw new Error(`[E2EE Fail-Closed] OPK с id ${bundle.oneTimePrekey.id} для пира ${recipientId} уже был использован ранее (CR-2). Повторная инициализация с сожженным OPK запрещена до успешного fresh-fetch.`);
            }
          }
        }

        console.log(`[E2EE Crypto] Инициализация сессии с ${recipientId} по прекей-бандлу (источник: ${bundle._source || 'offline'})`);
        const offlineBundle: PrekeyBundle = bundle._source === 'ble' 
          ? { ...bundle, oneTimePrekey: undefined } 
          : bundle;
        session = await initializeSessionA(recipientId, offlineBundle);
        const preservedFromBuffer = await consumePreservedSkippedKeysForPeer(recipientId);
        const preservedSkippedKeys = { ...preservedFromSession, ...preservedFromBuffer };
        if (Object.keys(preservedSkippedKeys).length > 0) {
          session.skippedMessageKeys = { ...preservedSkippedKeys, ...(session.skippedMessageKeys || {}) };
          await saveSession(recipientId, session);
        }

        // CR-2: Помечаем OPK как использованный
        if (bundle.oneTimePrekey && bundle.oneTimePrekey.id !== undefined && bundle.oneTimePrekey.id !== null) {
          recordConsumedServerOpk(recipientId, bundle.oneTimePrekey.id);
        }

        // CR-3: Очищаем флаг rehandshake ТОЛЬКО после успешного initializeSessionA и сохранения
        clearPeerNeedsRehandshake(recipientId);

        isFirstMessage = true;
      } else {
        throw new Error(`[E2EE Fail-Closed] Не удалось получить Prekey Bundle для ${recipientId}: отсутствует сетевой доступ и нет валидного оффлайн-бандла.`);
      }
    } else if (!session.ckRecv || session.nr === 0) {
      // Прикрепляем X3DH заголовок до тех пор, пока получатель не ответит первым сообщением в обратную сторону
      // (только если данная сессия является инициатором рукопожатия Session A)
      if (session.x3dhInfo && session.x3dhInfo.isInitiator !== false) {
        isFirstMessage = true;
      }
    }
    
    let ckSend = hexToBytes(session.ckSend);
    let dhLocalPub = hexToBytes(session.dhLocalPub);
    
    const [ckSendNew, messageKey] = await kdfCK(ckSend);
    session.ckSend = bytesToHex(ckSendNew);
    session.ns++;
    
    const aesKey = await crypto.subtle.importKey(
      "raw",
      messageKey as any,
      { name: "AES-GCM" },
      false,
      ["encrypt"]
    );
    
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    
    const encoder = new TextEncoder();
    const encryptedBuffer = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as any },
      aesKey,
      encoder.encode(plaintext)
    );
    
    const ciphertextHex = bytesToHex(new Uint8Array(encryptedBuffer));
    const ivHex = bytesToHex(iv);
    
    // Шифрование "для себя" (Self-Encryption)
    let selfCiphertextHex = "";
    let selfIvHex = "";
    try {
      const selfAesKey = await getSelfHistoryKey();
      const selfIv = new Uint8Array(12);
      crypto.getRandomValues(selfIv);
      const selfEncryptedBuffer = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: selfIv as any },
        selfAesKey,
        encoder.encode(plaintext)
      );
      selfCiphertextHex = bytesToHex(new Uint8Array(selfEncryptedBuffer));
      selfIvHex = bytesToHex(selfIv);
    } catch (selfEncErr) {
      console.error("[E2EE Crypto] Ошибка шифрования для себя:", selfEncErr);
    }
    
    await saveSession(recipientId, session);
    
    const payload: any = {
      v: 2,
      ciphertextHex,
      ivHex,
      selfCiphertextHex,
      selfIvHex,
      dhLocalPubHex: bytesToHex(dhLocalPub),
      ns: session.ns - 1,
      pn: session.pn
    };
    
    if (isFirstMessage && session.x3dhInfo) {
      const ekHex = session.x3dhInfo.ekAPubHex || 
                    session.x3dhInfo.ekAPub || 
                    (session.x3dhInfo as any).ekapubHex || 
                    (session.x3dhInfo as any).ek_a_pub_hex;
      const ikHex = session.x3dhInfo.ikAPubHex || 
                    session.x3dhInfo.ikAPub || 
                    (await getKey("e2ee_ik_pub")) || "";
      payload.x3dh = {
        ikAPubHex: ikHex,
        ikaPubHex: ikHex,
        ikAPub: ikHex,
        ekAPubHex: ekHex,
        ekAPub: ekHex,
        opkId: session.x3dhInfo.opkId !== undefined ? session.x3dhInfo.opkId : null
      };
    }
    
    return JSON.stringify(payload);
  });
}

async function decryptWithSession(senderId: string, session: any, payload: any, shouldPersist = true): Promise<string> {
  const { ciphertextHex, ivHex, ns, pn } = payload;
  const rawDhLocalPubHex = String(payload.dhLocalPubHex || "");
  const dhLocalPubHex = rawDhLocalPubHex.toLowerCase();

  // 1. Проверка сохраненных пропущенных ключей (с Dual-Casing поддержкой)
  const skippedKey = `${dhLocalPubHex}:${ns}`;
  const altSkippedKey = `${rawDhLocalPubHex}:${ns}`;
  if (session.skippedMessageKeys && (session.skippedMessageKeys[skippedKey] || session.skippedMessageKeys[altSkippedKey])) {
    const messageKeyHex = session.skippedMessageKeys[skippedKey] || session.skippedMessageKeys[altSkippedKey];
    const messageKey = hexToBytes(messageKeyHex);
    delete session.skippedMessageKeys[skippedKey];
    delete session.skippedMessageKeys[altSkippedKey];
    
    const aesKey = await crypto.subtle.importKey(
      "raw",
      messageKey as any,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
    
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: hexToBytes(ivHex) as any },
      aesKey,
      hexToBytes(ciphertextHex) as any
    );
    
    if (shouldPersist) {
      await saveSession(senderId, session);
    }
    return new TextDecoder().decode(decryptedBuffer);
  }

  let rk = hexToBytes(session.rk);
  let ckRecv = session.ckRecv ? hexToBytes(session.ckRecv) : null;
  let dhLocalPriv = hexToBytes(session.dhLocalPriv);
  let dhLocalPub = hexToBytes(session.dhLocalPub);
  let dhRemotePub = hexToBytes(session.dhRemotePub);

  const MAX_SKIP = 1000;
  const incomingDhRemotePubHex = dhLocalPubHex;
  if (incomingDhRemotePubHex !== bytesToHex(dhRemotePub).toLowerCase() || !ckRecv) {
    // 1. Прокрутка старой цепочки
    if (ckRecv) {
      if (!session.skippedMessageKeys) {
        session.skippedMessageKeys = {};
      }
      if (pn - session.nr > MAX_SKIP) {
        throw new Error(`[E2EE DoubleRatchet] Превышен лимит пропуска ключей pn (${pn - session.nr} > ${MAX_SKIP})`);
      }
      const oldDhRemotePubHex = String(session.dhRemotePub || "").toLowerCase();
      while (session.nr < pn) {
        const [ckRecvNew, messageKey] = await kdfCK(ckRecv);
        const skippedKey = `${oldDhRemotePubHex}:${session.nr}`;
        session.skippedMessageKeys[skippedKey] = bytesToHex(messageKey);
        ckRecv = ckRecvNew;
        session.nr++;
      }
    }

    // 2. Поворот ратчета
    session.pn = session.ns;
    session.ns = 0;
    session.nr = 0;

    dhRemotePub = hexToBytes(incomingDhRemotePubHex);
    session.dhRemotePub = incomingDhRemotePubHex;

    const dhShared = calculateX25519SharedSecret(dhLocalPriv, dhRemotePub);
    const [rkNew, ckRecvNew] = await kdfRK(rk, dhShared);
    rk = rkNew;
    ckRecv = ckRecvNew;

    const dhLocalNew = generateX25519KeyPair();
    dhLocalPriv = dhLocalNew.privateKey;
    dhLocalPub = dhLocalNew.publicKey;
    session.dhLocalPriv = bytesToHex(dhLocalPriv);
    session.dhLocalPub = bytesToHex(dhLocalPub);

    const dhSharedNew = calculateX25519SharedSecret(dhLocalPriv, dhRemotePub);
    const [rkNew2, ckSendNew] = await kdfRK(rk, dhSharedNew);
    rk = rkNew2;
    session.rk = bytesToHex(rk);
    session.ckSend = bytesToHex(ckSendNew);

    if (ns > session.nr) {
      if (!session.skippedMessageKeys) {
        session.skippedMessageKeys = {};
      }
      if (ns - session.nr > MAX_SKIP) {
        throw new Error(`[E2EE DoubleRatchet] Превышен лимит пропуска ключей ns (${ns - session.nr} > ${MAX_SKIP})`);
      }
      const curDhRemotePubHex = bytesToHex(dhRemotePub).toLowerCase();
      while (session.nr < ns) {
        const [ckRecvNew, messageKey] = await kdfCK(ckRecv!);
        const skippedKey = `${curDhRemotePubHex}:${session.nr}`;
        session.skippedMessageKeys[skippedKey] = bytesToHex(messageKey);
        ckRecv = ckRecvNew;
        session.nr++;
      }
    }
  } else {
    if (typeof ns === "number" && ns < session.nr) {
      throw new Error(`[E2EE DoubleRatchet] Ключ сообщения ns=${ns} уже использован локально (текущий nr=${session.nr}, HistoricalOlder)`);
    }
    // 3. Прокрутка текущей цепочки (если ns > nr)
    if (ns > session.nr) {
      if (!session.skippedMessageKeys) {
        session.skippedMessageKeys = {};
      }
      if (ns - session.nr > MAX_SKIP) {
        throw new Error(`[E2EE DoubleRatchet] Превышен лимит пропуска ключей ns (${ns - session.nr} > ${MAX_SKIP})`);
      }
      const curDhRemotePubHex = bytesToHex(dhRemotePub).toLowerCase();
      while (session.nr < ns) {
        const [ckRecvNew, messageKey] = await kdfCK(ckRecv!);
        const skippedKey = `${curDhRemotePubHex}:${session.nr}`;
        session.skippedMessageKeys[skippedKey] = bytesToHex(messageKey);
        ckRecv = ckRecvNew;
        session.nr++;
      }
    }
  }

  // Ограничиваем размер кэша пропущенных ключей
  if (session.skippedMessageKeys) {
    const keys = Object.keys(session.skippedMessageKeys);
    if (keys.length > MAX_SKIP) {
      for (let i = 0; i < keys.length - MAX_SKIP; i++) {
        delete session.skippedMessageKeys[keys[i]];
      }
    }
  }

  const [ckRecvNew, messageKey] = await kdfCK(ckRecv!);
  session.ckRecv = bytesToHex(ckRecvNew);
  session.nr++;

  const aesKey = await crypto.subtle.importKey(
    "raw",
    messageKey as any,
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: hexToBytes(ivHex) as any },
    aesKey,
    hexToBytes(ciphertextHex) as any
  );

  session.rk = bytesToHex(rk);
  if (shouldPersist) {
    await saveSession(senderId, session);
  }

  return new TextDecoder().decode(decryptedBuffer);
}

export const tieBreakLoserEks = new Set<string>();

if (typeof localStorage !== 'undefined') {
  try {
    const raw = localStorage.getItem("e2ee_tie_break_loser_eks");
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        arr.forEach((item: string) => tieBreakLoserEks.add(String(item)));
      }
    }
  } catch (e) {}
}

export function recordTieBreakLoserEk(senderId: string, ek: string): void {
  const key = `${senderId}:${ek.toLowerCase()}`;
  tieBreakLoserEks.add(key);
  if (typeof localStorage !== 'undefined') {
    try {
      const items = Array.from(tieBreakLoserEks).slice(-1000);
      localStorage.setItem("e2ee_tie_break_loser_eks", JSON.stringify(items));
    } catch (e) {}
  }
}

export function clearTieBreakLoserForPeer(peerId: string, ek?: string): void {
  const prefix = `${peerId}:`;
  if (ek) {
    tieBreakLoserEks.delete(`${peerId}:${ek.toLowerCase()}`);
  } else {
    for (const k of Array.from(tieBreakLoserEks)) {
      if (k.startsWith(prefix)) {
        tieBreakLoserEks.delete(k);
      }
    }
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const items = Array.from(tieBreakLoserEks).slice(-1000);
      localStorage.setItem("e2ee_tie_break_loser_eks", JSON.stringify(items));
    } catch (e) {}
  }
}

async function tryDecryptWithArchivedSessions(
  senderId: string,
  payload: any,
  preferEkStr?: string,
  promoteToActive = false
): Promise<string | null> {
  const archivedList = await getArchivedSessionsForPeer(senderId);
  if (!archivedList || archivedList.length === 0) return null;

  const indices = archivedList.map((_, idx) => idx);
  if (preferEkStr) {
    const cleanPrefer = preferEkStr.toLowerCase();
    indices.sort((a, b) => {
      const ekA = String(archivedList[a]?.x3dhInfo?.ekAPubHex || archivedList[a]?.x3dhInfo?.ekAPub || "").toLowerCase();
      const ekB = String(archivedList[b]?.x3dhInfo?.ekAPubHex || archivedList[b]?.x3dhInfo?.ekAPub || "").toLowerCase();
      const matchA = ekA === cleanPrefer ? 0 : 1;
      const matchB = ekB === cleanPrefer ? 0 : 1;
      return matchA - matchB;
    });
  }

  for (const idx of indices) {
    const candidate = archivedList[idx];
    if (!candidate) continue;
    try {
      const archClone = JSON.parse(JSON.stringify(candidate));
      const decrypted = await decryptWithSession(senderId, archClone, payload, false);
      if (promoteToActive) {
        const currentActive = await getSession(senderId);
        archivedList.splice(idx, 1);
        await saveArchivedSessionsForPeer(senderId, archivedList);
        if (currentActive) {
          await archiveSessionForPeer(senderId, currentActive);
        }
        await saveSession(senderId, archClone);
        clearTieBreakLoserForPeer(senderId);
        console.log(`[E2EE Crypto] Сообщение от ${senderId} (ns=${payload.ns}) успешно расшифровано архивной сессией #${idx}. Архивная сессия промоутирована в активную (Zombie Session A заменена).`);
      } else {
        archivedList[idx] = archClone;
        await saveArchivedSessionsForPeer(senderId, archivedList);
        console.log(`[E2EE Crypto] Сообщение от ${senderId} (ns=${payload.ns}) успешно расшифровано архивной сессией #${idx} из кольцевого буфера.`);
      }
      return decrypted;
    } catch (archErr: any) {
      if (archErr?.message?.includes("Превышен лимит пропуска ключей")) {
        throw archErr;
      }
    }
  }
  return null;
}

export async function decryptMessage(
  senderId: string,
  encryptedPayloadStr: string,
  options?: { isHistory?: boolean; msgTimestamp?: number }
): Promise<string> {
  return withPeerLock(senderId, async () => {
    let session = null;
    try {
      const payload = typeof encryptedPayloadStr === 'string' ? JSON.parse(encryptedPayloadStr) : encryptedPayloadStr;
      session = await getSession(senderId);

      const hasValidMsgTs = Boolean(options?.msgTimestamp && !isNaN(options.msgTimestamp) && options.msgTimestamp > 0);
      const isHistoricalOlderMessage = Boolean(
        session && (
          (session.createdAt && hasValidMsgTs)
            ? (session.createdAt > (options!.msgTimestamp as number))
            : Boolean(options?.isHistory)
        )
      );

      let sessionToUse = session;
      let shouldPersist = !isHistoricalOlderMessage;
      let pendingX3dhCommit = false;
      let initError: any = null;

      // R2: Обнаружение встречной одновременной инициализации (Crossed Handshake Collision).
      // Crossed-handshake возможен ТОЛЬКО когда локальная неподтвержденная Session A была создана одновременно
      // с первым сообщением пира (ns === 0, session.ns <= 1, разница по времени < 15с).
      // Если локальная Session A висит без подтверждения (nr === 0) дольше 15с или собеседник уже продолжает
      // свою цепочку (ns >= 1), то локальная Session A является залипшей (zombie) и обязана уступить живой сессии пира!
      const isUnconfirmedInitiator = Boolean(
        session &&
        session.x3dhInfo &&
        session.x3dhInfo.isInitiator === true &&
        (!session.ckRecv || session.nr === 0)
      );
      const refTimestamp = hasValidMsgTs ? (options!.msgTimestamp as number) : Date.now();
      const unconfirmedAgeMs = session?.createdAt ? Math.abs(refTimestamp - session.createdAt) : Number.MAX_SAFE_INTEGER;
      const incomingNs = typeof payload.ns === "number" ? payload.ns : 0;
      const isSimultaneousUnconfirmed = Boolean(
        isUnconfirmedInitiator &&
        incomingNs === 0 &&
        (session.ns || 0) <= 1 &&
        unconfirmedAgeMs < 15000
      );
      const shouldPromoteArchivedOnUnconfirmed = Boolean(
        isUnconfirmedInitiator &&
        !isSimultaneousUnconfirmed &&
        !isHistoricalOlderMessage
      );

      if (payload.x3dh) {
        const incomingEk = payload.x3dh.ekAPubHex || 
                           (payload.x3dh as any).ekapubHex || 
                           (payload.x3dh as any).ekAPub || 
                           (payload.x3dh as any).ek_a_pub_hex;

        const existingEk = session?.x3dhInfo?.ekAPubHex || 
                           (session?.x3dhInfo as any)?.ekapubHex || 
                           (session?.x3dhInfo as any)?.ekAPub || 
                           (session?.x3dhInfo as any)?.ek_a_pub_hex;

        const incomingEkStr = String(incomingEk || "").toLowerCase();
        if (shouldPromoteArchivedOnUnconfirmed && incomingEkStr) {
          clearTieBreakLoserForPeer(senderId);
        }
        const isLoserAbandonedHandshake = Boolean(
          incomingEkStr &&
          tieBreakLoserEks.has(`${senderId}:${incomingEkStr}`) &&
          !shouldPromoteArchivedOnUnconfirmed
        );

        const isCrossedCollision = Boolean(
          isSimultaneousUnconfirmed &&
          incomingEk &&
          existingEk &&
          String(incomingEk).toLowerCase() !== String(existingEk).toLowerCase()
        );

        const isNewHandshake = !session || !session.ckRecv || (
          Boolean(incomingEk) &&
          (!existingEk || String(existingEk).toLowerCase() !== incomingEkStr)
        );

        // CR-5: Если сессия уже установлена и активна (session.nr > 0, сессия жива)
        // и пришло сообщение с X3DH: проверяем, может ли существующая активная сессия расшифровать это сообщение.
        let decryptedByExistingSession: string | null = null;
        if (session && session.ckRecv && session.nr > 0 && !isHistoricalOlderMessage) {
          try {
            const sessionClone = JSON.parse(JSON.stringify(session));
            decryptedByExistingSession = await decryptWithSession(senderId, sessionClone, payload, false);
          } catch (_) {
            decryptedByExistingSession = null;
          }
        }

        try {
          if (isHistoricalOlderMessage) {
            const fromArch = await tryDecryptWithArchivedSessions(senderId, payload, incomingEkStr, false);
            if (fromArch !== null) return fromArch;
            // Историческое старое сообщение с X3DH: расшифровываем временной сессией,
            // НЕ затирая текущую более свежую сессию в БД
            sessionToUse = await initializeSessionB(senderId, payload.x3dh, false);
            shouldPersist = false;
          } else if (isCrossedCollision) {
            // Детерминированное разрешение встречной коллизии (Tie-Breaker).
            // Сравниваем локальный identity key и входящий ikAPub (с fallback на user ID).
            const localKeys = await ensureLocalIdentityKeys();
            const myIkPub = (localKeys.ikPub || "").toLowerCase();
            const incomingIk = String(
              payload.x3dh.ikAPubHex || 
              (payload.x3dh as any).ikaPubHex || 
              (payload.x3dh as any).ikAPub || 
              (payload.x3dh as any).ik_a_pub_hex || 
              ""
            ).toLowerCase();
            
            let isLocalWinner = false;
            if (myIkPub && incomingIk && myIkPub !== incomingIk) {
              isLocalWinner = myIkPub > incomingIk;
            } else {
              const myUserId = typeof localStorage !== 'undefined'
                ? (localStorage.getItem("current_user_id") || localStorage.getItem("my_user_id") || "me")
                : "me";
              isLocalWinner = String(myUserId).toLowerCase() > String(senderId).toLowerCase();
            }

            if (isLocalWinner) {
              if (incomingEkStr) {
                recordTieBreakLoserEk(senderId, incomingEkStr);
              }
              recordSessionConverged(senderId);
              const fromArch = await tryDecryptWithArchivedSessions(senderId, payload, incomingEkStr, false);
              if (fromArch !== null) return fromArch;
              // Локальный клиент побеждает: сохраняет свою Session A как активную,
              // а встречное сообщение расшифровывает временной Session B без перезаписи Session A в БД.
              console.log(`[E2EE Crypto] Встречная инициализация X3DH для ${senderId}: локальная сессия побеждает tie-break. Сохраняем Session A.`);
              sessionToUse = await initializeSessionB(senderId, payload.x3dh, false);
              shouldPersist = false;
            } else {
              // Локальный клиент уступает: переключается на Session B победителя (фиксация после проверки AEAD тега).
              console.log(`[E2EE Crypto] Встречная инициализация X3DH для ${senderId}: удаленная сессия побеждает tie-break. Переключаемся на Session B.`);
              sessionToUse = await initializeSessionB(senderId, payload.x3dh, false);
              shouldPersist = true;
              pendingX3dhCommit = true;
              recordSessionConverged(senderId);
            }
          } else if (isLoserAbandonedHandshake) {
            const fromArch = await tryDecryptWithArchivedSessions(senderId, payload, incomingEkStr, false);
            if (fromArch !== null) return fromArch;
            // CR-5: Второе сообщение проигравшего crossed-handshake (брошенная Session A с тем же ek) не перезаписывает живую сессию
            console.log(`[E2EE Crypto] Входящее сообщение от ${senderId} принадлежит проигравшему crossed-handshake (${incomingEk}). Расшифровка временной сессией без замены активной (CR-5).`);
            sessionToUse = await initializeSessionB(senderId, payload.x3dh, false);
            shouldPersist = false;
          } else if (decryptedByExistingSession !== null) {
            // Сообщение расшифровано текущей активной сессией: продвигаем ратчет реальной сессии
            console.log(`[E2EE Crypto] Сообщение от ${senderId} с X3DH успешно расшифровано активной сессией (nr=${session.nr}). Продвигаем ратчет активной сессии.`);
            return await decryptWithSession(senderId, session, payload, true);
          } else if (isNewHandshake) {
            if (shouldPromoteArchivedOnUnconfirmed) {
              const fromArch = await tryDecryptWithArchivedSessions(senderId, payload, incomingEkStr, true);
              if (fromArch !== null) return fromArch;
            }
            console.log(`[E2EE Crypto] Обнаружено новое рукопожатие X3DH от ${senderId}. Инициализация Session B (post-AEAD commit).`);
            sessionToUse = await initializeSessionB(senderId, payload.x3dh, false);
            shouldPersist = true;
            pendingX3dhCommit = true;
          }
        } catch (x3dhInitErr: any) {
          initError = x3dhInitErr;
        }
      } else if (!sessionToUse) {
        const fromArch = await tryDecryptWithArchivedSessions(senderId, payload, undefined, !isHistoricalOlderMessage);
        if (fromArch !== null) return fromArch;
        throw new Error("No E2EE session exists and no X3DH handshake header present");
      }

      try {
        if (initError) throw initError;
        const decrypted = await decryptWithSession(senderId, sessionToUse, payload, shouldPersist);
        if (pendingX3dhCommit && shouldPersist && sessionToUse) {
          if (session && session !== sessionToUse) {
            await archiveSessionForPeer(senderId, session);
          }
          const preservedFromBuffer = await consumePreservedSkippedKeysForPeer(senderId);
          if (Object.keys(preservedFromBuffer).length > 0) {
            sessionToUse.skippedMessageKeys = {
              ...(sessionToUse.skippedMessageKeys || {}),
              ...preservedFromBuffer,
            };
          }
          await saveSession(senderId, sessionToUse);
          const usedOpkId = payload.x3dh?.opkId !== undefined ? payload.x3dh.opkId : payload.x3dh?.opkid;
          if (usedOpkId !== null && usedOpkId !== undefined) {
            try {
              const localOpksJson = await getKey("e2ee_opks");
              if (localOpksJson) {
                const localOpks = parseOpkPoolSafe(localOpksJson);
                if (localOpks[usedOpkId]) {
                  const ekHex = payload.x3dh?.ekAPubHex || payload.x3dh?.ekAPub || "";
                  recordConsumedLocalOpk(usedOpkId, localOpks[usedOpkId], senderId, ekHex);
                  delete localOpks[usedOpkId];
                  await setKey("e2ee_opks", JSON.stringify(localOpks));
                }
              }
            } catch (_) {}
          }
        } else if (!shouldPersist && sessionToUse) {
          await archiveSessionForPeer(senderId, sessionToUse);
        }
        return decrypted;
      } catch (firstErr: any) {
        if (firstErr?.message?.includes("Превышен лимит пропуска ключей")) {
          throw firstErr;
        }

        // 1. Попытка расшифровки через кольцевой буфер архивных сессий пира
        const decryptedFromArchive = await tryDecryptWithArchivedSessions(
          senderId,
          payload,
          undefined,
          shouldPromoteArchivedOnUnconfirmed
        );
        if (decryptedFromArchive !== null) {
          return decryptedFromArchive;
        }

        // 2. Экстренное восстановление Session B из X3DH заголовка (включая историческую связку ключей IK/SPK и проверку 3-DH)
        if (payload.x3dh) {
          console.warn(`[E2EE Crypto] Первая попытка расшифрования для ${senderId} завершилась сбоем (${firstErr}). Выполняем экстренное восстановление Session B из X3DH заголовка...`);
          const historicalKeypairs = await getHistoricalIdentityKeypairs();
          const targetOpkId = payload.x3dh.opkId !== undefined ? payload.x3dh.opkId : payload.x3dh.opkid;

          const recoveryCandidates: Array<{
            overrideKeys?: { ikPriv: string; spkPriv: string; spkPub?: string };
            x3dhObj: any;
            consumeOpk: boolean;
          }> = [
            { overrideKeys: undefined, x3dhObj: payload.x3dh, consumeOpk: true }
          ];

          for (const hk of historicalKeypairs) {
            recoveryCandidates.push({
              overrideKeys: { ikPriv: hk.ikPriv, spkPriv: hk.spkPriv, spkPub: hk.spkPub },
              x3dhObj: payload.x3dh,
              consumeOpk: true
            });
          }

          if (targetOpkId !== null && targetOpkId !== undefined) {
            const noOpkX3dh = { ...payload.x3dh, opkId: null };
            recoveryCandidates.push({ overrideKeys: undefined, x3dhObj: noOpkX3dh, consumeOpk: false });
            for (const hk of historicalKeypairs) {
              recoveryCandidates.push({
                overrideKeys: { ikPriv: hk.ikPriv, spkPriv: hk.spkPriv, spkPub: hk.spkPub },
                x3dhObj: noOpkX3dh,
                consumeOpk: false
              });
            }
          }

          for (const cand of recoveryCandidates) {
            try {
              // CR-6: Временная инициализация (persist=false). Проверяем успешность расшифровки AES-GCM ДО сохранения сессии!
              const recoveredSession = await initializeSessionB(senderId, cand.x3dhObj, false, cand.overrideKeys);
              const decrypted = await decryptWithSession(senderId, recoveredSession, payload, false);
              if (!isHistoricalOlderMessage && shouldPersist) {
                if (session) {
                  await archiveSessionForPeer(senderId, session);
                }
                await saveSession(senderId, recoveredSession);
              } else {
                await archiveSessionForPeer(senderId, recoveredSession);
              }
              if (cand.consumeOpk && targetOpkId !== null && targetOpkId !== undefined) {
                try {
                  const localOpksJson = await getKey("e2ee_opks");
                  if (localOpksJson) {
                    const localOpks = parseOpkPoolSafe(localOpksJson);
                    if (localOpks[targetOpkId]) {
                      const ekHex = payload.x3dh.ekAPubHex || payload.x3dh.ekAPub || "";
                      recordConsumedLocalOpk(targetOpkId, localOpks[targetOpkId], senderId, ekHex);
                      delete localOpks[targetOpkId];
                      await setKey("e2ee_opks", JSON.stringify(localOpks));
                    }
                  }
                } catch (opkErr) {
                  console.warn(`[E2EE Crypto] Ошибка удаления OPK ${targetOpkId} при восстановлении:`, opkErr);
                }
              }
              return decrypted;
            } catch (candErr: any) {
              if (candErr?.message?.includes("Превышен лимит пропуска ключей")) {
                throw candErr;
              }
            }
          }
          console.error(`[E2EE Crypto] Экстренное восстановление Session B для ${senderId} не помогло.`);
        }
        throw firstErr;
      }
    } catch (err) {
      console.error(`[E2EE Crypto] Ошибка расшифрования сообщения от ${senderId}:`, err);
      throw err;
    }
  });
}

export function isE2EEMessage(text: any): boolean {
  if (!text) return false;
  
  if (typeof text === "object") {
    return text !== null && ("ciphertextHex" in text || "mlsCiphertextHex" in text) && "ivHex" in text;
  }
  
  if (typeof text !== "string") {
    return false;
  }

  try {
    const parsed = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null) {
      return ("ciphertextHex" in parsed || "mlsCiphertextHex" in parsed) && "ivHex" in parsed;
    }
    if (typeof parsed === "string") {
      try {
        const parsed2 = JSON.parse(parsed);
        return typeof parsed2 === "object" && parsed2 !== null && "ciphertextHex" in parsed2 && "ivHex" in parsed2;
      } catch {
        return false;
      }
    }
  } catch {
    try {
      const trimmed = text.trim();
      if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
        const parsed = JSON.parse(trimmed);
        return isE2EEMessage(parsed);
      }
    } catch {}
  }
  return false;
}

// R-HOTFIX-227: маркер «расшифровано или создано локально этим клиентом».
// Symbol принципиально не переживает JSON-сериализацию: сетевой фрейм (злой сервер /
// MITM) физически не может его доставить, поэтому пропуск Fail-Closed по этому
// маркеру не открывает вектор инъекции открытого текста — §12.5 для сетевого
// plaintext остаётся в силе без изменений.
export const LOCALLY_DECRYPTED: unique symbol = Symbol("gossip.locallyDecrypted");

export function markLocallyDecrypted(m: any): any {
  try {
    if (m && typeof m === "object") (m as any)[LOCALLY_DECRYPTED] = true;
  } catch { /* объект заморожен — пропускаем молча */ }
  return m;
}

export function isLocallyDecrypted(m: any): boolean {
  try {
    return Boolean(m && typeof m === "object" && (m as any)[LOCALLY_DECRYPTED]);
  } catch {
    return false;
  }
}

export interface EncryptedMediaResult {
  encryptedBlob: Blob;
  keyHex: string;
  ivHex: string;
}

export async function encryptMediaBlob(blob: Blob): Promise<EncryptedMediaResult> {
  if (blob.size >= OFFLOAD_MEDIA_THRESHOLD_BYTES) {
    const arrayBuffer = await blob.arrayBuffer();
    const { encryptedBuffer, keyHex, ivHex } = await engineClient.encryptMediaBuffer(arrayBuffer);
    const encryptedBlob = new Blob([encryptedBuffer], { type: "application/octet-stream" });
    return { encryptedBlob, keyHex, ivHex };
  }

  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
  
  const exportedKey = await crypto.subtle.exportKey("raw", key);
  const keyHex = bytesToHex(new Uint8Array(exportedKey));
  
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ivHex = bytesToHex(iv);
  
  const arrayBuffer = await blob.arrayBuffer();
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv },
    key,
    arrayBuffer
  );
  
  const encryptedBlob = new Blob([encryptedBuffer], { type: "application/octet-stream" });
  return { encryptedBlob, keyHex, ivHex };
}

export async function decryptMediaBuffer(
  arrayBuffer: ArrayBuffer,
  keyHex: string,
  ivHex: string
): Promise<ArrayBuffer> {
  if (arrayBuffer.byteLength >= OFFLOAD_MEDIA_THRESHOLD_BYTES) {
    return await engineClient.decryptMediaBuffer(arrayBuffer, keyHex, ivHex);
  }

  const keyBytes = hexToBytes(keyHex);
  const ivBytes = hexToBytes(ivHex);
  
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes as any,
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );
  
  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ivBytes as any },
    key,
    arrayBuffer
  );
  
  return decryptedBuffer;
}

export async function uploadVault(pin: string, userId: string): Promise<void> {
  const keysToRead = [
    "e2ee_ik_priv",
    "e2ee_ik_pub",
    "e2ee_ik_priv_ecdsa",
    "e2ee_ik_pub_ecdsa",
    "e2ee_spk_priv",
    "e2ee_spk_pub",
    "e2ee_spk_sig",
    "e2ee_opks"
  ];
  const keysObj: Record<string, string | null> = {};
  for (const name of keysToRead) {
    keysObj[name] = await getKey(name);
  }

  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const ivBytes = new Uint8Array(12);
  crypto.getRandomValues(ivBytes);

  const saltHex = bytesToHex(saltBytes);
  const ivHex = bytesToHex(ivBytes);

  const saltString = `gossip-vault-salt-v1-${userId}-${saltHex}`;
  const pbkdf2SaltBytes = new TextEncoder().encode(saltString);
  const pinBytes = new TextEncoder().encode(pin);

  const pbkdf2Key = await crypto.subtle.importKey(
    "raw",
    pinBytes,
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  const kek = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: pbkdf2SaltBytes,
      iterations: 600000,
      hash: "SHA-256"
    },
    pbkdf2Key,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );

  const jsonString = JSON.stringify(keysObj);
  const jsonBytes = new TextEncoder().encode(jsonString);
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: ivBytes as any },
    kek,
    jsonBytes as any
  );

  const ciphertextHex = bytesToHex(new Uint8Array(encryptedBuffer));

  const token = typeof localStorage !== 'undefined' ? localStorage.getItem("session_token") : null;
  if (!token) {
    throw new Error("No session token found in localStorage");
  }

  const upCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const upTimer = upCtrl ? setTimeout(() => upCtrl.abort(), 6000) : null;
  const response = await fetch(getBackendUrl("/api/v1/crypto/vault/upload"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`
    },
    body: JSON.stringify({
      ciphertext: ciphertextHex,
      iv: ivHex,
      salt: saltHex
    }),
    ...(upCtrl ? { signal: upCtrl.signal } : {})
  }).finally(() => {
    if (upTimer) clearTimeout(upTimer);
  });

  if (!response.ok) {
    throw new Error(`Failed to upload vault: ${response.statusText}`);
  }
}

export async function downloadAndRestoreVault(pin: string, userId: string): Promise<boolean> {
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem("session_token") : null;
  if (!token) {
    throw new Error("No session token found in localStorage");
  }

  const dlCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const dlTimer = dlCtrl ? setTimeout(() => dlCtrl.abort(), 5500) : null;
  const response = await fetch(getBackendUrl("/api/v1/crypto/vault/download"), {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${token}`
    },
    ...(dlCtrl ? { signal: dlCtrl.signal } : {})
  }).finally(() => {
    if (dlTimer) clearTimeout(dlTimer);
  });

  if (response.status === 404) {
    return false;
  }

  if (!response.ok) {
    throw new Error(`Failed to download vault: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  const { ciphertext, iv, salt } = data;

  const ivBytes = hexToBytes(iv);
  const ciphertextBytes = hexToBytes(ciphertext);

  const saltString = `gossip-vault-salt-v1-${userId}-${salt}`;
  const pbkdf2SaltBytes = new TextEncoder().encode(saltString);
  const pinBytes = new TextEncoder().encode(pin);

  const pbkdf2Key = await crypto.subtle.importKey(
    "raw",
    pinBytes,
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  const kek = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: pbkdf2SaltBytes,
      iterations: 600000,
      hash: "SHA-256"
    },
    pbkdf2Key,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: ivBytes as any },
      kek,
      ciphertextBytes as any
    );
  } catch (err) {
    throw new Error("Failed to decrypt vault. Incorrect PIN or corrupted data.");
  }

  const jsonString = new TextDecoder().decode(decryptedBuffer);
  const keysObj = JSON.parse(jsonString);

  const existingIkPriv = await getKey("e2ee_ik_priv");
  const existingIkPub = await getKey("e2ee_ik_pub");
  const existingSpkPriv = await getKey("e2ee_spk_priv");
  const existingSpkPub = await getKey("e2ee_spk_pub");
  const hasActiveLocalIdentity = Boolean(existingIkPriv && existingIkPub);

  if (existingIkPriv && existingSpkPriv) {
    await recordHistoricalIdentityKeypair({
      ikPriv: existingIkPriv,
      ikPub: existingIkPub,
      spkPriv: existingSpkPriv,
      spkPub: existingSpkPub
    });
  }
  if (keysObj.e2ee_ik_priv && keysObj.e2ee_spk_priv) {
    await recordHistoricalIdentityKeypair({
      ikPriv: keysObj.e2ee_ik_priv,
      ikPub: keysObj.e2ee_ik_pub,
      spkPriv: keysObj.e2ee_spk_priv,
      spkPub: keysObj.e2ee_spk_pub
    });
  }

  for (const [keyName, keyValue] of Object.entries(keysObj)) {
    if (keyValue === null || keyValue === undefined) continue;
    if (keyName === "e2ee_opks") {
      const vaultOpks = parseOpkPoolSafe(keyValue as string);
      const currentOpks = parseOpkPoolSafe(await getKey("e2ee_opks"));
      const mergedOpks: Record<string, { priv: string; pub: string }> = { ...vaultOpks, ...currentOpks };
      for (const idStr of Object.keys(mergedOpks)) {
        if (recentlyConsumedLocalOpks.has(idStr)) {
          delete mergedOpks[idStr];
        }
      }
      await setKey("e2ee_opks", JSON.stringify(mergedOpks));
    } else if (hasActiveLocalIdentity && keyName.startsWith("e2ee_") && existingIkPriv !== keysObj.e2ee_ik_priv) {
      // Не затираем активные локальные ключи более старым снимком сейфа с другой identity
      continue;
    } else {
      await setKey(keyName, keyValue as string);
    }
  }

  return true;
}

/**
 * CRP-011: Возвращает реальный identityKeyHex собеседника из E2EE сессии или кэшированного прекей-бандла.
 * Используется в SafetyNumberModal для исключения фоллбэка на UUID.
 */
export async function getPeerIdentityKey(peerId: string): Promise<string | null> {
  if (!peerId) return null;

  // 1. Проверяем существующую E2EE-сессию (Session A или B)
  try {
    const session = await getSession(peerId);
    if (session) {
      if (session.peerIdentityKeyHex) return session.peerIdentityKeyHex;
      if (session.peerIdentityKey) return session.peerIdentityKey;
      if (session.x3dhInfo && session.x3dhInfo.ikAPubHex) return session.x3dhInfo.ikAPubHex;
      if (session.x3dhInfo && session.x3dhInfo.ikAPub) return session.x3dhInfo.ikAPub;
    }
  } catch {}

  // 2. Проверяем сохранённый доверенный прекей-бандл
  try {
    const bundle = await getOfflinePrekeyBundle(peerId);
    if (bundle && bundle.identityKey) {
      return bundle.identityKey;
    }
  } catch {}

  return null;
}

// --- RFC 7748 WebCrypto X25519 Fast-Path (v: 3 Ready; v: 2 keeps mls.ts wire parity) ---

const X25519_PKCS8_PREFIX = new Uint8Array([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06,
  0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20
]);
const X25519_SPKI_PREFIX = new Uint8Array([
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65,
  0x6e, 0x03, 0x21, 0x00
]);

// RFC 7748 Section 6.1 Test Vector
const RFC7748_ALICE_PRIV_HEX = "77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a";
const RFC7748_BOB_PUB_HEX = "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f";
const RFC7748_SHARED_HEX = "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742";

const RFC7748_P = (1n << 255n) - 19n;
const RFC7748_A24 = 121665n;

function wrapX25519Pkcs8(raw32: Uint8Array): Uint8Array {
  const out = new Uint8Array(48);
  out.set(X25519_PKCS8_PREFIX, 0);
  out.set(raw32, 16);
  return out;
}

function wrapX25519Spki(raw32: Uint8Array): Uint8Array {
  const out = new Uint8Array(44);
  out.set(X25519_SPKI_PREFIX, 0);
  out.set(raw32, 12);
  return out;
}

function rfc7748Cswap(swap: bigint, x2: bigint, x3: bigint): [bigint, bigint] {
  const r1 = ((x2 % RFC7748_P) + RFC7748_P) % RFC7748_P;
  const r2 = ((x3 % RFC7748_P) + RFC7748_P) % RFC7748_P;
  const mask = -(swap & 1n);
  const dummy = mask & (r1 ^ r2);
  return [r1 ^ dummy, r2 ^ dummy];
}

function decodeLittleEndian25519(bytes: Uint8Array): bigint {
  let acc = 0n;
  for (let i = 31; i >= 0; i--) {
    acc = (acc << 8n) | BigInt(bytes[i]);
  }
  return acc;
}

function encodeLittleEndian25519(val: bigint): Uint8Array {
  let cur = ((val % RFC7748_P) + RFC7748_P) % RFC7748_P;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = Number(cur & 0xffn);
    cur >>= 8n;
  }
  return out;
}

function x25519Rfc7748Js(scalarLe: Uint8Array, uCoordLe: Uint8Array): Uint8Array {
  const clamped = new Uint8Array(scalarLe);
  clamped[0] &= 248;
  clamped[31] &= 127;
  clamped[31] |= 64;

  const uBytes = new Uint8Array(uCoordLe);
  uBytes[31] &= 127; // RFC 7748 Section 5: clear MSB bit 255

  const k = decodeLittleEndian25519(clamped);
  const u = decodeLittleEndian25519(uBytes) % RFC7748_P;

  const x1 = u;
  let x2 = 1n;
  let z2 = 0n;
  let x3 = u;
  let z3 = 1n;
  let swap = 0n;

  for (let t = 254; t >= 0; t--) {
    const kt = (k >> BigInt(t)) & 1n;
    swap ^= kt;
    [x2, x3] = rfc7748Cswap(swap, x2, x3);
    [z2, z3] = rfc7748Cswap(swap, z2, z3);
    swap = kt;

    const A = (x2 + z2) % RFC7748_P;
    const AA = (A * A) % RFC7748_P;
    const B = (x2 - z2) % RFC7748_P;
    const BB = (B * B) % RFC7748_P;
    const E = (AA - BB) % RFC7748_P;
    const C = (x3 + z3) % RFC7748_P;
    const D = (x3 - z3) % RFC7748_P;
    const DA = (D * A) % RFC7748_P;
    const CB = (C * B) % RFC7748_P;
    x3 = ((DA + CB) * (DA + CB)) % RFC7748_P;
    z3 = (x1 * (((DA - CB) * (DA - CB)) % RFC7748_P)) % RFC7748_P;
    x2 = (AA * BB) % RFC7748_P;
    z2 = (E * ((AA + ((RFC7748_A24 * E) % RFC7748_P)) % RFC7748_P)) % RFC7748_P;
  }

  [x2, x3] = rfc7748Cswap(swap, x2, x3);
  [z2, z3] = rfc7748Cswap(swap, z2, z3);

  const z2Inv = modPow(z2, RFC7748_P - 2n, RFC7748_P);
  const res = (x2 * z2Inv) % RFC7748_P;
  return encodeLittleEndian25519(res);
}

function isAllZeroBytes(buf: Uint8Array): boolean {
  let acc = 0;
  for (let i = 0; i < buf.length; i++) {
    acc |= buf[i];
  }
  return acc === 0;
}

let x25519VerifiedSubtleRef: SubtleCrypto | null = null;
let x25519VerificationPromise: Promise<boolean> | null = null;

async function verifyWebCryptoX25519Kat(subtle: SubtleCrypto): Promise<boolean> {
  try {
    const alicePriv = hexToBytes(RFC7748_ALICE_PRIV_HEX);
    const bobPub = hexToBytes(RFC7748_BOB_PUB_HEX);

    const privKey = await subtle.importKey(
      "pkcs8",
      wrapX25519Pkcs8(alicePriv) as any,
      { name: "X25519" } as any,
      false,
      ["deriveBits"]
    );
    const pubKey = await subtle.importKey(
      "spki",
      wrapX25519Spki(bobPub) as any,
      { name: "X25519" } as any,
      false,
      []
    );
    const sharedBuf = await subtle.deriveBits(
      { name: "X25519", public: pubKey } as any,
      privKey,
      256
    );
    if (bytesToHex(new Uint8Array(sharedBuf)) !== RFC7748_SHARED_HEX) {
      return false;
    }

    const kp = (await subtle.generateKey(
      { name: "X25519" } as any,
      true,
      ["deriveBits"]
    )) as CryptoKeyPair;
    const pkcs8 = new Uint8Array(await subtle.exportKey("pkcs8", kp.privateKey));
    const rawPub = new Uint8Array(await subtle.exportKey("raw", kp.publicKey));
    return pkcs8.length === 48 && rawPub.length === 32;
  } catch {
    return false;
  }
}

/**
 * Probes and self-verifies native WebCrypto X25519 once per SubtleCrypto instance
 * using the RFC 7748 Section 6.1 known-answer vector.
 */
export function supportsWebCryptoX25519(): Promise<boolean> {
  const subtle = typeof crypto !== "undefined" ? crypto?.subtle : undefined;
  if (!subtle) {
    return Promise.resolve(false);
  }
  if (x25519VerificationPromise && x25519VerifiedSubtleRef === subtle) {
    return x25519VerificationPromise;
  }
  x25519VerifiedSubtleRef = subtle;
  x25519VerificationPromise = verifyWebCryptoX25519Kat(subtle);
  return x25519VerificationPromise;
}

if (typeof crypto !== "undefined" && crypto?.subtle) {
  void supportsWebCryptoX25519();
}

/**
 * Generates an RFC 7748 Curve25519 keypair (little-endian 32-byte raw keys)
 * via native WebCrypto X25519 when supported, falling back to JS RFC 7748.
 */
export async function generateX25519Rfc7748KeyPair(): Promise<{
  privateKey: Uint8Array;
  publicKey: Uint8Array;
}> {
  if (await supportsWebCryptoX25519()) {
    try {
      const kp = (await crypto.subtle.generateKey(
        { name: "X25519" } as any,
        true,
        ["deriveBits"]
      )) as CryptoKeyPair;
      const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
      const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
      if (pkcs8.length >= 48 && rawPub.length === 32) {
        return {
          privateKey: pkcs8.slice(16, 48),
          publicKey: rawPub,
        };
      }
    } catch {
      // Fallback to JS RFC 7748 below
    }
  }

  const priv = new Uint8Array(32);
  crypto.getRandomValues(priv);
  priv[0] &= 248;
  priv[31] &= 127;
  priv[31] |= 64;
  const basePoint = new Uint8Array(32);
  basePoint[0] = 9;
  const pub = x25519Rfc7748Js(priv, basePoint);
  return { privateKey: priv, publicKey: pub };
}

/**
 * Derives a 32-byte RFC 7748 X25519 shared secret via native WebCrypto X25519
 * (PKCS8/SPKI raw wrappers) when supported, falling back to JS RFC 7748.
 */
export async function deriveX25519Rfc7748SharedSecret(
  privateKey: Uint8Array,
  publicKey: Uint8Array
): Promise<Uint8Array> {
  if (!(privateKey instanceof Uint8Array) || privateKey.length !== 32) {
    throw new Error(`[X25519 RFC7748] Invalid private key length: ${privateKey?.length}`);
  }
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 32) {
    throw new Error(`[X25519 RFC7748] Invalid public key length: ${publicKey?.length}`);
  }

  let shared: Uint8Array | null = null;
  if (await supportsWebCryptoX25519()) {
    try {
      const privKey = await crypto.subtle.importKey(
        "pkcs8",
        wrapX25519Pkcs8(privateKey) as any,
        { name: "X25519" } as any,
        false,
        ["deriveBits"]
      );
      const pubKey = await crypto.subtle.importKey(
        "spki",
        wrapX25519Spki(publicKey) as any,
        { name: "X25519" } as any,
        false,
        []
      );
      const bits = await crypto.subtle.deriveBits(
        { name: "X25519", public: pubKey } as any,
        privKey,
        256
      );
      shared = new Uint8Array(bits);
    } catch {
      shared = null;
    }
  }

  if (!shared) {
    shared = x25519Rfc7748Js(privateKey, publicKey);
  }

  if (shared.length !== 32 || isAllZeroBytes(shared)) {
    throw new Error("[X25519 RFC7748] Rejected all-zero shared secret (low-order point).");
  }
  return shared;
}



