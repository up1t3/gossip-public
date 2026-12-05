// frontend/src/core/crypto/__tests__/keyStorageProtectionV3.test.ts
import assert from "node:assert/strict";
import {
  PREFIX_V3,
  LEGACY_KEK_STORAGE_KEY,
  WRAPPED_KEK_STORAGE_KEY,
  DEVICE_SALT_STORAGE_KEY,
  initKeyProtection,
  protectKeyAtRest,
  protectKeyAtRestV1,
  protectKeyAtRestAsync,
  unprotectKeyAtRest,
  unprotectKeyAtRestAsync,
  isProtectedKey,
  isNonExtractableProtectedKey,
  isNonExtractableProtectionReady,
  getOrCreateNonExtractableCryptoKey,
  resetKeyProtectionCache,
} from "../key-storage-protection";
import { setKey, getKey, saveSession, getSession, clearSessionStateCache } from "../e2ee";
import { generateMlsKeyPair, storeLocalMlsKeyPairAsync, getLocalMlsKeyPairAsync, getLocalMlsKeyPair } from "../mls";
import {
  saveVaultConfigAsync,
  loadVaultConfigAsync,
  loadVaultConfig,
  saveVaultSecretsAsync,
  loadVaultSecretsAsync,
  loadVaultSecrets,
} from "../../../utils/vaultOsEngine";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

function createFakeIndexedDB(options?: { failPut?: boolean }) {
  const tables = new Map<string, Map<string, any>>();
  const ensureStore = (name: string) => {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name)!;
  };
  return {
    _tables: tables,
    open(_name: string, _version?: number) {
      const req: any = {};
      queueMicrotask(() => {
        const db: any = {
          objectStoreNames: {
            contains: (storeName: string) => tables.has(storeName),
          },
          createObjectStore: (storeName: string) => {
            ensureStore(storeName);
            return {};
          },
          transaction: (storeName: string) => ({
            objectStore: () => ({
              get: (key: string) => {
                const gReq: any = {};
                queueMicrotask(() => {
                  gReq.result = ensureStore(storeName).get(key);
                  gReq.onsuccess?.();
                });
                return gReq;
              },
              put: (val: any) => {
                const pReq: any = {};
                queueMicrotask(() => {
                  if (options?.failPut) {
                    pReq.onerror?.(new Error("Simulated IDB write blocked"));
                    return;
                  }
                  ensureStore(storeName).set(val.id, val);
                  pReq.onsuccess?.();
                });
                return pReq;
              },
            }),
          }),
        };
        req.result = db;
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

async function runTests(): Promise<void> {
  Object.defineProperty(globalThis, "localStorage", {
    value: createMemoryStorage(),
    writable: true,
    configurable: true,
  });

  // 1. Fresh install with IndexedDB creates pure non-extractable v3 key and leaves ZERO KEK in localStorage
  const fakeIdb = createFakeIndexedDB();
  Object.defineProperty(globalThis, "indexedDB", {
    value: fakeIdb,
    writable: true,
    configurable: true,
  });
  resetKeyProtectionCache();
  localStorage.clear();

  await initKeyProtection();
  assert.equal(isNonExtractableProtectionReady(), true, "Non-extractable v3 CryptoKey must be ready");
  assert.equal(localStorage.getItem(LEGACY_KEK_STORAGE_KEY), null, "No legacy v1 KEK on fresh install");
  assert.equal(localStorage.getItem(WRAPPED_KEK_STORAGE_KEY), null, "No wrapped v2 KEK written to localStorage on fresh install");
  assert.equal(localStorage.getItem(DEVICE_SALT_STORAGE_KEY), null, "No device salt written to localStorage on fresh install");

  const keyObj = await getOrCreateNonExtractableCryptoKey();
  assert.ok(keyObj, "CryptoKey retrieved");
  assert.equal(keyObj!.extractable, false, "CryptoKey MUST be non-extractable");
  let exportFailed = false;
  try {
    await crypto.subtle.exportKey("raw", keyObj!);
  } catch {
    exportFailed = true;
  }
  assert.equal(exportFailed, true, "crypto.subtle.exportKey must fail on non-extractable v3 key");

  // 2. enc:v3 round-trip, tamper detection, and sync-guard rejection
  const secretText = "identity_private_key_hex_0123456789abcdef";
  const encV3 = await protectKeyAtRestAsync(secretText);
  assert.ok(encV3.startsWith(PREFIX_V3), `Expected enc:v3: prefix, got ${encV3.slice(0, 12)}`);
  assert.equal(isProtectedKey(encV3), true);
  assert.equal(isNonExtractableProtectedKey(encV3), true);
  assert.equal(unprotectKeyAtRest(encV3), null, "Sync unprotectKeyAtRest refuses enc:v3 safely");
  assert.equal(await unprotectKeyAtRestAsync(encV3), secretText, "Async decryption recovers exact plaintext");

  // Tamper last hex char -> AES-GCM auth tag must reject
  const lastChar = encV3.slice(-1);
  const flippedChar = lastChar === "0" ? "1" : "0";
  const tamperedV3 = encV3.slice(0, -1) + flippedChar;
  assert.equal(await unprotectKeyAtRestAsync(tamperedV3), null, "Tampered enc:v3 ciphertext rejected by AES-GCM tag");

  // Simulate full reload (reset in-memory cache, keep IndexedDB persisted)
  resetKeyProtectionCache();
  assert.equal(await unprotectKeyAtRestAsync(encV3), secretText, "Reloaded IndexedDB key decrypts enc:v3 cleanly");

  // 3. Backward compatibility: legacy plaintext, enc:v1, enc:v2 decrypt via unprotectKeyAtRestAsync
  const encV1 = protectKeyAtRestV1("legacy_v1_secret");
  const encV2 = protectKeyAtRest("legacy_v2_secret");
  assert.equal(await unprotectKeyAtRestAsync(encV1), "legacy_v1_secret");
  assert.equal(await unprotectKeyAtRestAsync(encV2), "legacy_v2_secret");
  assert.equal(await unprotectKeyAtRestAsync("plain_legacy_value"), "plain_legacy_value");

  // 4. e2ee.ts setKey/getKey and saveSession/getSession use enc:v3 and transparently upgrade enc:v2
  localStorage.clear();
  clearSessionStateCache();
  localStorage.setItem("current_user_id", "u_test");
  await setKey("e2ee_ik_priv", "deadbeef".repeat(8));
  const rawIk = localStorage.getItem("e2ee_key_u_test_e2ee_ik_priv") || "";
  assert.ok(rawIk.startsWith(PREFIX_V3), "e2ee.ts setKey stores sensitive key under enc:v3");
  assert.equal(await getKey("e2ee_ik_priv"), "deadbeef".repeat(8));

  // Explicit saveSession -> enc:v3 verification
  await saveSession("peer99", { rk: "bb".repeat(32), ns: 1, nr: 0 });
  const rawSavedSess = localStorage.getItem("e2ee_session_u_test_peer99") || "";
  assert.ok(rawSavedSess.startsWith(PREFIX_V3), "saveSession stores session under enc:v3");
  clearSessionStateCache();
  assert.equal((await getSession("peer99"))?.rk, "bb".repeat(32));

  // Seed legacy enc:v2 session and verify transparent upgrade to enc:v3
  const legacySessionJson = JSON.stringify({ rk: "aa".repeat(32), ns: 5, nr: 2 });
  localStorage.setItem("e2ee_session_u_test_peer42", protectKeyAtRest(legacySessionJson));
  clearSessionStateCache();
  const loadedSession = await getSession("peer42");
  assert.equal(loadedSession?.rk, "aa".repeat(32));
  await new Promise((r) => setTimeout(r, 25));
  const upgradedRawSession = localStorage.getItem("e2ee_session_u_test_peer42") || "";
  assert.ok(upgradedRawSession.startsWith(PREFIX_V3), "Legacy enc:v2 session transparently upgraded to enc:v3");

  // 5. MLS storeLocalMlsKeyPairAsync / getLocalMlsKeyPairAsync + sync mirror
  localStorage.clear();
  const pair = generateMlsKeyPair();
  await storeLocalMlsKeyPairAsync(pair);
  assert.ok((localStorage.getItem("mls_x25519_priv") || "").startsWith(PREFIX_V3), "MLS X25519 priv uses enc:v3");
  assert.ok((localStorage.getItem("mls_kyber_priv") || "").startsWith(PREFIX_V3), "MLS Kyber priv uses enc:v3");
  const loadedMls = await getLocalMlsKeyPairAsync();
  assert.deepEqual(loadedMls.x25519.privateKey, pair.x25519.privateKey);
  assert.deepEqual(loadedMls.kyber.privateKey, pair.kyber.privateKey);
  const syncMls = getLocalMlsKeyPair();
  assert.deepEqual(syncMls.x25519.privateKey, pair.x25519.privateKey);

  // 6. Vault async API keys & secrets use enc:v3 and mirror into sync loaders
  await saveVaultConfigAsync({
    ...loadVaultConfig(),
    apiKeys: { openai: "sk-v3-nonextractable-key" },
  });
  const rawVaultCfg = localStorage.getItem("gossip_vault_os_config_v2") || "";
  assert.ok(rawVaultCfg.includes(PREFIX_V3) && !rawVaultCfg.includes("sk-v3-nonextractable-key"));
  assert.equal((await loadVaultConfigAsync()).apiKeys.openai, "sk-v3-nonextractable-key");
  assert.equal(loadVaultConfig().apiKeys.openai, "sk-v3-nonextractable-key");

  await saveVaultSecretsAsync([
    {
      id: "v3_sec_1",
      title: "Bank",
      username: "ceo",
      secretValue: "ultra-secret-pass",
      totpSecret: "JBSWY3DPEHPK3PXP",
      category: "password",
      url: "https://example.com",
      updatedAt: Date.now(),
    },
  ]);
  const rawVaultSec = localStorage.getItem("gossip_vault_os_secrets_v2") || "";
  assert.ok(rawVaultSec.includes(PREFIX_V3) && !rawVaultSec.includes("ultra-secret-pass"));
  assert.equal((await loadVaultSecretsAsync())[0].secretValue, "ultra-secret-pass");
  assert.equal(loadVaultSecrets()[0].secretValue, "ultra-secret-pass");

  // 7. Fail-safe: when IndexedDB persistence fails, never use unpersisted key; fall back to enc:v2
  Object.defineProperty(globalThis, "indexedDB", {
    value: createFakeIndexedDB({ failPut: true }),
    writable: true,
    configurable: true,
  });
  resetKeyProtectionCache();
  localStorage.clear();
  const fallbackEnc = await protectKeyAtRestAsync("fallback_secret_value");
  assert.ok(fallbackEnc.startsWith("enc:v2:"), "Falls back to enc:v2 when IndexedDB write is blocked");
  assert.equal(await unprotectKeyAtRestAsync(fallbackEnc), "fallback_secret_value");

  console.log("PASS: keyStorageProtectionV3.test.ts (all 7 security invariants verified)");
  process.exit(0);
}

runTests().catch((err) => {
  console.error("FAIL: keyStorageProtectionV3.test.ts", err);
  process.exit(1);
});
