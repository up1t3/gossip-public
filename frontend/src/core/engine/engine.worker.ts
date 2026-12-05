// frontend/src/core/engine/engine.worker.ts
import type { GossipCoreWasmApi, GossipCoreWasmModule } from '../crypto/pq-hybrid-v3';

export type EngineWorkerRequest =
  | { id: string; op: 'ping' }
  | { id: string; op: 'encryptMedia'; buffer: ArrayBuffer }
  | { id: string; op: 'decryptMedia'; buffer: ArrayBuffer; keyHex: string; ivHex: string }
  | { id: string; op: 'blake3SimHash128'; buffer?: ArrayBuffer; tokensJoinedUtf8?: Uint8Array }
  | {
      id: string;
      op: 'mlKem768';
      action: 'keygen' | 'encaps' | 'decaps';
      seed64?: ArrayBuffer;
      publicKey1184?: ArrayBuffer;
      seed32?: ArrayBuffer;
      secretKey2400?: ArrayBuffer;
      ciphertext1088?: ArrayBuffer;
    };

export type EngineWorkerResponse =
  | { id: string; ok: true; op: 'ping' }
  | { id: string; ok: true; op: 'encryptMedia'; buffer: ArrayBuffer; keyHex: string; ivHex: string }
  | { id: string; ok: true; op: 'decryptMedia'; buffer: ArrayBuffer }
  | { id: string; ok: true; op: 'blake3SimHash128'; buffer: ArrayBuffer; simhashHex: string; usedWasm: boolean }
  | {
      id: string;
      ok: true;
      op: 'mlKem768';
      action: 'keygen' | 'encaps' | 'decaps';
      publicKey?: ArrayBuffer;
      secretKey?: ArrayBuffer;
      ciphertext?: ArrayBuffer;
      sharedSecret?: ArrayBuffer;
      usedWasm: boolean;
    }
  | { id: string; ok: false; error: string };

const WASM_MODULE_ID = '../wasm/gossipCoreWasm';
let cachedWasmPromise: Promise<GossipCoreWasmApi | null> | null = null;

async function tryInitGossipCoreWasmInWorker(): Promise<GossipCoreWasmApi | null> {
  const testMod = (globalThis as any).__gossipCoreWasmTestModule as GossipCoreWasmModule | undefined;
  if (testMod) {
    try {
      const api = await testMod.initGossipCoreWasm();
      return api && api.isReady ? api : null;
    } catch {
      return null;
    }
  }
  if (!cachedWasmPromise) {
    cachedWasmPromise = (async () => {
      try {
        let mod: GossipCoreWasmModule | null = null;
        try {
          const matches = import.meta.glob<GossipCoreWasmModule>(
            '../wasm/gossipCoreWasm.{ts,js}',
            { eager: true }
          );
          const loaded = Object.values(matches);
          if (loaded.length > 0 && loaded[0]) {
            mod = loaded[0];
          }
        } catch {
          // Non-Vite runtime: fall back to dynamic import below
        }
        if (!mod) {
          mod = (await import(/* @vite-ignore */ WASM_MODULE_ID)) as GossipCoreWasmModule;
        }
        const api = await mod.initGossipCoreWasm();
        return api && api.isReady ? api : null;
      } catch {
        cachedWasmPromise = null;
        return null;
      }
    })();
  }
  return await cachedWasmPromise;
}

function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function computeSimHash128JsFallback(tokensJoinedUtf8: Uint8Array): Promise<Uint8Array> {
  const decoded = new TextDecoder().decode(tokensJoinedUtf8).trim();
  const tokens = decoded ? decoded.split(/[\s,;|]+/).filter(Boolean) : [''];
  const weights = new Int32Array(128);
  const encoder = new TextEncoder();

  for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
    const digest = new Uint8Array(
      await crypto.subtle.digest('SHA-256', encoder.encode(tokens[tIdx]) as any)
    );
    for (let bit = 0; bit < 128; bit++) {
      const byte = digest[bit >>> 3];
      const isSet = (byte >>> (7 - (bit & 7))) & 1;
      weights[bit] += isSet ? 1 : -1;
    }
  }

  const out = new Uint8Array(16);
  for (let bit = 0; bit < 128; bit++) {
    if (weights[bit] >= 0) {
      out[bit >>> 3] |= 1 << (7 - (bit & 7));
    }
  }
  return out;
}

function hexToBytesLocal(hex: string): Uint8Array {
  const len = hex.length >>> 1;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHexLocal(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function processEngineRequest(
  req: EngineWorkerRequest
): Promise<{ response: EngineWorkerResponse; transfer: Transferable[] }> {
  try {
    if (req.op === 'ping') {
      return { response: { id: req.id, ok: true, op: 'ping' }, transfer: [] };
    }

    if (req.op === 'encryptMedia') {
      const key = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
      );
      const exportedKey = await crypto.subtle.exportKey('raw', key);
      const keyHex = bytesToHexLocal(new Uint8Array(exportedKey));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ivHex = bytesToHexLocal(iv);

      const encryptedBuffer = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as any },
        key,
        req.buffer
      );

      return {
        response: {
          id: req.id,
          ok: true,
          op: 'encryptMedia',
          buffer: encryptedBuffer,
          keyHex,
          ivHex,
        },
        transfer: [encryptedBuffer],
      };
    }

    if (req.op === 'decryptMedia') {
      const keyBytes = hexToBytesLocal(req.keyHex);
      const ivBytes = hexToBytesLocal(req.ivHex);
      const key = await crypto.subtle.importKey(
        'raw',
        keyBytes as any,
        { name: 'AES-GCM' },
        false,
        ['decrypt']
      );
      const decryptedBuffer = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: ivBytes as any },
        key,
        req.buffer
      );

      return {
        response: {
          id: req.id,
          ok: true,
          op: 'decryptMedia',
          buffer: decryptedBuffer,
        },
        transfer: [decryptedBuffer],
      };
    }

    if (req.op === 'blake3SimHash128') {
      const inputBytes = req.tokensJoinedUtf8
        ? req.tokensJoinedUtf8
        : new Uint8Array(req.buffer || new ArrayBuffer(0));
      const wasm = await tryInitGossipCoreWasmInWorker();
      let hash16: Uint8Array;
      let usedWasm = false;
      if (wasm) {
        hash16 = wasm.blake3SimHash128(inputBytes);
        usedWasm = true;
      } else {
        hash16 = await computeSimHash128JsFallback(inputBytes);
      }
      const outBuf = toExactArrayBuffer(hash16);
      return {
        response: {
          id: req.id,
          ok: true,
          op: 'blake3SimHash128',
          buffer: outBuf,
          simhashHex: bytesToHexLocal(hash16),
          usedWasm,
        },
        transfer: [outBuf],
      };
    }

    if (req.op === 'mlKem768') {
      const wasm = await tryInitGossipCoreWasmInWorker();
      if (!wasm) {
        return {
          response: {
            id: req.id,
            ok: false,
            error: 'gossip_core.wasm is unavailable for FIPS 203 ML-KEM-768',
          },
          transfer: [],
        };
      }
      if (req.action === 'keygen') {
        const kp = wasm.mlKem768GenerateKeyPair(req.seed64 ? new Uint8Array(req.seed64) : undefined);
        const publicKey = toExactArrayBuffer(kp.publicKey);
        const secretKey = toExactArrayBuffer(kp.secretKey);
        return {
          response: {
            id: req.id,
            ok: true,
            op: 'mlKem768',
            action: 'keygen',
            publicKey,
            secretKey,
            usedWasm: true,
          },
          transfer: [publicKey, secretKey],
        };
      }
      if (req.action === 'encaps') {
        if (!req.publicKey1184) {
          throw new Error('mlKem768 encaps requires publicKey1184');
        }
        const res = wasm.mlKem768Encapsulate(
          new Uint8Array(req.publicKey1184),
          req.seed32 ? new Uint8Array(req.seed32) : undefined
        );
        const ciphertext = toExactArrayBuffer(res.ciphertext);
        const sharedSecret = toExactArrayBuffer(res.sharedSecret);
        return {
          response: {
            id: req.id,
            ok: true,
            op: 'mlKem768',
            action: 'encaps',
            ciphertext,
            sharedSecret,
            usedWasm: true,
          },
          transfer: [ciphertext, sharedSecret],
        };
      }
      if (req.action === 'decaps') {
        if (!req.secretKey2400 || !req.ciphertext1088) {
          throw new Error('mlKem768 decaps requires secretKey2400 and ciphertext1088');
        }
        const ss = wasm.mlKem768Decapsulate(
          new Uint8Array(req.secretKey2400),
          new Uint8Array(req.ciphertext1088)
        );
        const sharedSecret = toExactArrayBuffer(ss);
        return {
          response: {
            id: req.id,
            ok: true,
            op: 'mlKem768',
            action: 'decaps',
            sharedSecret,
            usedWasm: true,
          },
          transfer: [sharedSecret],
        };
      }
    }

    return {
      response: { id: (req as any).id || '', ok: false, error: 'Unsupported engine operation' },
      transfer: [],
    };
  } catch (err: any) {
    return {
      response: {
        id: req.id,
        ok: false,
        error: err?.message || String(err),
      },
      transfer: [],
    };
  }
}

const isWorkerScope =
  typeof self !== 'undefined' &&
  typeof (self as any).window === 'undefined' &&
  typeof (self as any).postMessage === 'function';

if (isWorkerScope) {
  self.onmessage = async (event: MessageEvent<EngineWorkerRequest>) => {
    const req = event.data;
    if (!req || typeof req !== 'object' || !req.id) return;
    const { response, transfer } = await processEngineRequest(req);
    (self as any).postMessage(response, transfer);
  };
}
