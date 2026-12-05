// frontend/src/core/engine/engine-client.ts
import type { EngineWorkerRequest, EngineWorkerResponse } from './engine.worker';

export const OFFLOAD_MEDIA_THRESHOLD_BYTES = 16 * 1024;

export interface EngineEncryptMediaResult {
  encryptedBuffer: ArrayBuffer;
  keyHex: string;
  ivHex: string;
}

function hexToBytesInline(hex: string): Uint8Array {
  const len = hex.length >>> 1;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHexInline(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function encryptMediaInline(buffer: ArrayBuffer): Promise<EngineEncryptMediaResult> {
  const key = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  const exportedKey = await crypto.subtle.exportKey('raw', key);
  const keyHex = bytesToHexInline(new Uint8Array(exportedKey));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ivHex = bytesToHexInline(iv);

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as any },
    key,
    buffer
  );
  return { encryptedBuffer, keyHex, ivHex };
}

async function decryptMediaInline(
  buffer: ArrayBuffer,
  keyHex: string,
  ivHex: string
): Promise<ArrayBuffer> {
  const keyBytes = hexToBytesInline(keyHex);
  const ivBytes = hexToBytesInline(ivHex);
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes as any,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );
  return await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes as any },
    key,
    buffer
  );
}

interface PendingTask {
  resolve: (value: any) => void;
  reject: (err: any) => void;
}

class EngineClient {
  private worker: Worker | null = null;
  private workerBroken = false;
  private workerReadyPromise: Promise<boolean> | null = null;
  private pending = new Map<string, PendingTask>();
  private nextId = 0;

  private canUseWorkers(): boolean {
    if (this.workerBroken) return false;
    if (typeof Worker === 'undefined') return false;
    // Vitest happy-dom / Node test environments may polyfill or stub Worker without module URL support
    if (typeof process !== 'undefined' && (process as any).env?.VITEST && !(Worker as any).__gossipMockWorker) {
      return false;
    }
    return true;
  }

  private rejectAllPending(reason: Error): void {
    for (const [, task] of this.pending) {
      task.reject(reason);
    }
    this.pending.clear();
  }

  private async ensureWorker(): Promise<Worker | null> {
    if (!this.canUseWorkers()) return null;
    if (this.worker && this.workerReadyPromise) {
      const ok = await this.workerReadyPromise;
      return ok ? this.worker : null;
    }

    try {
      const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker = worker;

      worker.onmessage = (event: MessageEvent<EngineWorkerResponse>) => {
        const msg = event.data;
        if (!msg || !msg.id) return;
        const task = this.pending.get(msg.id);
        if (!task) return;
        this.pending.delete(msg.id);
        if (msg.ok) {
          task.resolve(msg);
        } else {
          task.reject(new Error(msg.error || 'Engine worker operation failed'));
        }
      };

      worker.onerror = (err) => {
        this.workerBroken = true;
        this.worker = null;
        this.workerReadyPromise = null;
        this.rejectAllPending(new Error(err?.message || 'Engine worker crashed'));
      };

      this.workerReadyPromise = new Promise<boolean>((resolve) => {
        const pingId = `ping-${++this.nextId}`;
        const timer = setTimeout(() => {
          this.pending.delete(pingId);
          this.workerBroken = true;
          try {
            worker.terminate();
          } catch {}
          this.worker = null;
          this.workerReadyPromise = null;
          resolve(false);
        }, 1500);

        this.pending.set(pingId, {
          resolve: () => {
            clearTimeout(timer);
            resolve(true);
          },
          reject: () => {
            clearTimeout(timer);
            this.workerBroken = true;
            try {
              worker.terminate();
            } catch {}
            this.worker = null;
            this.workerReadyPromise = null;
            resolve(false);
          },
        });

        try {
          const req: EngineWorkerRequest = { id: pingId, op: 'ping' };
          worker.postMessage(req);
        } catch {
          clearTimeout(timer);
          this.pending.delete(pingId);
          this.workerBroken = true;
          this.worker = null;
          this.workerReadyPromise = null;
          resolve(false);
        }
      });

      const ok = await this.workerReadyPromise;
      return ok ? this.worker : null;
    } catch {
      this.workerBroken = true;
      this.worker = null;
      this.workerReadyPromise = null;
      return null;
    }
  }

  private postToWorker<T extends EngineWorkerResponse>(
    worker: Worker,
    req: EngineWorkerRequest,
    transfer: Transferable[]
  ): Promise<T> {
    const id = req.id;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        worker.postMessage(req, transfer);
      } catch (err) {
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  public async encryptMediaBuffer(buffer: ArrayBuffer): Promise<EngineEncryptMediaResult> {
    if (buffer.byteLength >= OFFLOAD_MEDIA_THRESHOLD_BYTES) {
      const worker = await this.ensureWorker();
      if (worker) {
        const id = `enc-${++this.nextId}`;
        const res = await this.postToWorker<
          Extract<EngineWorkerResponse, { ok: true; op: 'encryptMedia' }>
        >(worker, { id, op: 'encryptMedia', buffer }, [buffer]);
        return {
          encryptedBuffer: res.buffer,
          keyHex: res.keyHex,
          ivHex: res.ivHex,
        };
      }
    }
    return await encryptMediaInline(buffer);
  }

  public async decryptMediaBuffer(
    buffer: ArrayBuffer,
    keyHex: string,
    ivHex: string
  ): Promise<ArrayBuffer> {
    if (buffer.byteLength >= OFFLOAD_MEDIA_THRESHOLD_BYTES) {
      const worker = await this.ensureWorker();
      if (worker) {
        const id = `dec-${++this.nextId}`;
        const res = await this.postToWorker<
          Extract<EngineWorkerResponse, { ok: true; op: 'decryptMedia' }>
        >(worker, { id, op: 'decryptMedia', buffer, keyHex, ivHex }, [buffer]);
        return res.buffer;
      }
    }
    return await decryptMediaInline(buffer, keyHex, ivHex);
  }

  private async runTaskWithFallback<T extends Extract<EngineWorkerResponse, { ok: true }>>(
    req: EngineWorkerRequest,
    transfer: Transferable[]
  ): Promise<T> {
    const worker = await this.ensureWorker();
    if (worker) {
      return await this.postToWorker<T>(worker, req, transfer);
    }
    const { processEngineRequest } = await import('./engine.worker');
    const { response } = await processEngineRequest(req);
    if (!response.ok) {
      throw new Error(response.error || 'Engine task failed');
    }
    return response as T;
  }

  public async blake3SimHash128(
    tokensJoinedUtf8: string | Uint8Array
  ): Promise<{ hash16: Uint8Array; simhashHex: string; usedWasm: boolean }> {
    const bytes =
      typeof tokensJoinedUtf8 === 'string'
        ? new TextEncoder().encode(tokensJoinedUtf8)
        : tokensJoinedUtf8;
    const copyBuf = bytes.slice().buffer;
    const id = `simhash-${++this.nextId}`;
    const res = await this.runTaskWithFallback<
      Extract<EngineWorkerResponse, { ok: true; op: 'blake3SimHash128' }>
    >({ id, op: 'blake3SimHash128', buffer: copyBuf }, [copyBuf]);
    return {
      hash16: new Uint8Array(res.buffer),
      simhashHex: res.simhashHex,
      usedWasm: res.usedWasm,
    };
  }

  public async mlKem768Keygen(
    seed64?: Uint8Array
  ): Promise<{ publicKey: Uint8Array; secretKey: Uint8Array; usedWasm: boolean }> {
    const seedBuf = seed64 ? seed64.slice().buffer : undefined;
    const transfer = seedBuf ? [seedBuf] : [];
    const id = `mlkem-kg-${++this.nextId}`;
    const res = await this.runTaskWithFallback<
      Extract<EngineWorkerResponse, { ok: true; op: 'mlKem768' }>
    >({ id, op: 'mlKem768', action: 'keygen', seed64: seedBuf }, transfer);
    return {
      publicKey: new Uint8Array(res.publicKey!),
      secretKey: new Uint8Array(res.secretKey!),
      usedWasm: res.usedWasm,
    };
  }

  public async mlKem768Encapsulate(
    publicKey1184: Uint8Array,
    seed32?: Uint8Array
  ): Promise<{ ciphertext: Uint8Array; sharedSecret: Uint8Array; usedWasm: boolean }> {
    const pkBuf = publicKey1184.slice().buffer;
    const seedBuf = seed32 ? seed32.slice().buffer : undefined;
    const transfer: Transferable[] = seedBuf ? [pkBuf, seedBuf] : [pkBuf];
    const id = `mlkem-enc-${++this.nextId}`;
    const res = await this.runTaskWithFallback<
      Extract<EngineWorkerResponse, { ok: true; op: 'mlKem768' }>
    >(
      { id, op: 'mlKem768', action: 'encaps', publicKey1184: pkBuf, seed32: seedBuf },
      transfer
    );
    return {
      ciphertext: new Uint8Array(res.ciphertext!),
      sharedSecret: new Uint8Array(res.sharedSecret!),
      usedWasm: res.usedWasm,
    };
  }

  public async mlKem768Decapsulate(
    secretKey2400: Uint8Array,
    ciphertext1088: Uint8Array
  ): Promise<{ sharedSecret: Uint8Array; usedWasm: boolean }> {
    const skBuf = secretKey2400.slice().buffer;
    const ctBuf = ciphertext1088.slice().buffer;
    const id = `mlkem-dec-${++this.nextId}`;
    const res = await this.runTaskWithFallback<
      Extract<EngineWorkerResponse, { ok: true; op: 'mlKem768' }>
    >(
      { id, op: 'mlKem768', action: 'decaps', secretKey2400: skBuf, ciphertext1088: ctBuf },
      [skBuf, ctBuf]
    );
    return {
      sharedSecret: new Uint8Array(res.sharedSecret!),
      usedWasm: res.usedWasm,
    };
  }

  public dispose(): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {}
      this.worker = null;
    }
    this.workerReadyPromise = null;
    this.workerBroken = false;
    this.rejectAllPending(new Error('EngineClient disposed'));
  }
}

export const engineClient = new EngineClient();
