// frontend/src/core/wasm/gossipCoreWasm.ts

export interface GossipCoreWasmApi {
  readonly isReady: boolean;
  mlKem768GenerateKeyPair(seed64?: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array }; // 1184 B, 2400 B
  mlKem768Encapsulate(publicKey1184: Uint8Array, seed32?: Uint8Array): { ciphertext: Uint8Array; sharedSecret: Uint8Array }; // 1088 B, 32 B
  mlKem768Decapsulate(secretKey2400: Uint8Array, ciphertext1088: Uint8Array): Uint8Array; // 32 B
  x25519GenerateKeyPair(seed32?: Uint8Array): { privateKey: Uint8Array; publicKey: Uint8Array }; // 32 B, 32 B (RFC 7748)
  x25519DiffieHellman(privateKey32: Uint8Array, publicKey32: Uint8Array): Uint8Array; // 32 B (RFC 7748, throws on all-zero low-order output)
  blake3Hash(data: Uint8Array): Uint8Array; // 32 B
  blake3SimHash128(tokensJoinedUtf8: Uint8Array): Uint8Array; // 16 B
  hammingDistance128(a16: Uint8Array, b16: Uint8Array): number; // 0..128
  treeKemCreate(creatorLeafSecret32: Uint8Array): Uint8Array;
  treeKemAddMember(stateBytes: Uint8Array, newMemberPub32: Uint8Array, entropy32: Uint8Array): { stateBytes: Uint8Array; commitBytes: Uint8Array; epochKey32: Uint8Array };
  treeKemRemoveMember(stateBytes: Uint8Array, leafIndex: number, entropy32: Uint8Array): { stateBytes: Uint8Array; commitBytes: Uint8Array; epochKey32: Uint8Array };
  treeKemProcessCommit(stateBytes: Uint8Array, myLeafIndex: number, myLeafPriv32: Uint8Array, commitBytes: Uint8Array): { stateBytes: Uint8Array; epochKey32: Uint8Array };
}

interface GossipCoreWasmExports {
  memory: WebAssembly.Memory;
  gossip_alloc(size: number): number;
  gossip_dealloc(ptr: number, size: number): void;
  gossip_mlkem768_keygen(seed64Ptr: number, ekOutPtr: number, dkOutPtr: number): number;
  gossip_mlkem768_encaps(ekPtr: number, seed32Ptr: number, ctOutPtr: number, ssOutPtr: number): number;
  gossip_mlkem768_decaps(dkPtr: number, ctPtr: number, ssOutPtr: number): number;
  gossip_x25519_keygen(seed32Ptr: number, privOutPtr: number, pubOutPtr: number): number;
  gossip_x25519_dh(priv32Ptr: number, pub32Ptr: number, ssOutPtr: number): number;
  gossip_blake3_hash(dataPtr: number, dataLen: number, out32Ptr: number): number;
  gossip_simhash128(tokensPtr: number, tokensLen: number, out16Ptr: number): number;
  gossip_hamming128(a16Ptr: number, b16Ptr: number): number;
  gossip_treekem_create(creatorSecret32Ptr: number, outStatePtr: number, outStateLen: number): number;
  gossip_treekem_add(
    statePtr: number,
    stateLen: number,
    newPub32Ptr: number,
    entropy32Ptr: number,
    outEpochKey32Ptr: number,
    outStatePtr: number,
    outStateLen: number,
    outCommitPtr: number,
    outCommitLen: number
  ): number;
  gossip_treekem_remove(
    statePtr: number,
    stateLen: number,
    leafIndex: number,
    entropy32Ptr: number,
    outEpochKey32Ptr: number,
    outStatePtr: number,
    outStateLen: number,
    outCommitPtr: number,
    outCommitLen: number
  ): number;
  gossip_treekem_process_commit(
    statePtr: number,
    stateLen: number,
    myLeafIndex: number,
    myLeafPriv32Ptr: number,
    commitPtr: number,
    commitLen: number,
    outEpochKey32Ptr: number,
    outStatePtr: number,
    outStateLen: number
  ): number;
}

const MLKEM768_EK_LEN = 1184;
const MLKEM768_DK_LEN = 2400;
const MLKEM768_CT_LEN = 1088;
const MLKEM768_SS_LEN = 32;
const KEY_LEN_32 = 32;
const SIMHASH_LEN_16 = 16;

const ERROR_MESSAGES: Record<number, string> = {
  [-1]: 'Invalid argument or null pointer',
  [-2]: 'Invalid key or buffer length',
  [-3]: 'Non-contributory X25519 low-order point rejected',
  [-4]: 'AEAD encryption failed',
  [-5]: 'AEAD authentication tag mismatch',
  [-6]: 'Corrupt or incompatible TreeKEM state',
  [-7]: 'Corrupt or epoch-mismatched TreeKEM commit',
  [-8]: 'TreeKEM member leaf is blank or evicted',
  [-9]: 'TreeKEM no decryptable copath secret for member',
  [-10]: 'Invalid FIPS 203 ML-KEM-768 encapsulation key',
};

let cachedApi: GossipCoreWasmApi | null = null;
let initPromise: Promise<GossipCoreWasmApi> | null = null;

function randomBytes(len: number): Uint8Array {
  const out = new Uint8Array(len);
  globalThis.crypto.getRandomValues(out);
  return out;
}

function resolveBytes(bytes: Uint8Array | undefined, expectedLen: number, label: string): Uint8Array {
  if (bytes === undefined) {
    return randomBytes(expectedLen);
  }
  if (!(bytes instanceof Uint8Array) || bytes.length !== expectedLen) {
    throw new Error(`[gossip-core] Invalid ${label} length: expected ${expectedLen}, got ${bytes?.length ?? 0}`);
  }
  return bytes;
}

function assertExactBytes(bytes: Uint8Array, expectedLen: number, label: string): void {
  if (!(bytes instanceof Uint8Array) || bytes.length !== expectedLen) {
    throw new Error(`[gossip-core] Invalid ${label} length: expected ${expectedLen}, got ${bytes?.length ?? 0}`);
  }
}

function assertBytes(bytes: Uint8Array, label: string): void {
  if (!(bytes instanceof Uint8Array)) {
    throw new Error(`[gossip-core] Expected Uint8Array for ${label}`);
  }
}

function throwOnWasmError(rc: number, op: string): void {
  if (rc === 0) return;
  const detail = ERROR_MESSAGES[rc] ?? `error code ${rc}`;
  throw new Error(`[gossip-core] ${op} failed: ${detail}`);
}

function createApi(instance: WebAssembly.Instance): GossipCoreWasmApi {
  const exports = instance.exports as unknown as GossipCoreWasmExports;

  const allocScratch = (
    allocs: Array<{ ptr: number; size: number; secret: boolean }>,
    size: number,
    secret: boolean
  ): number => {
    if (size === 0) return 0;
    const ptr = exports.gossip_alloc(size);
    if (!ptr) {
      throw new Error(`[gossip-core] WASM allocation failed (${size} bytes)`);
    }
    allocs.push({ ptr, size, secret });
    return ptr;
  };

  const writeScratch = (
    allocs: Array<{ ptr: number; size: number; secret: boolean }>,
    data: Uint8Array,
    secret: boolean
  ): number => {
    if (data.length === 0) return 0;
    const ptr = allocScratch(allocs, data.length, secret);
    new Uint8Array(exports.memory.buffer, ptr, data.length).set(data);
    return ptr;
  };

  const readCopy = (ptr: number, size: number, secret: boolean): Uint8Array => {
    if (size === 0 || ptr === 0) return new Uint8Array(0);
    const view = new Uint8Array(exports.memory.buffer, ptr, size);
    const out = view.slice();
    if (secret) {
      view.fill(0);
    }
    return out;
  };

  const freeAll = (allocs: Array<{ ptr: number; size: number; secret: boolean }>): void => {
    for (let i = allocs.length - 1; i >= 0; i--) {
      const { ptr, size, secret } = allocs[i];
      if (ptr && size > 0) {
        if (secret) {
          new Uint8Array(exports.memory.buffer, ptr, size).fill(0);
        }
        exports.gossip_dealloc(ptr, size);
      }
    }
  };

  const readAndFreeOutBuf = (metaPtr: number, metaOffsetBytes: number, secret: boolean): Uint8Array => {
    const dv = new DataView(exports.memory.buffer);
    const ptr = dv.getUint32(metaPtr + metaOffsetBytes, true);
    const len = dv.getUint32(metaPtr + metaOffsetBytes + 4, true);
    if (!ptr || len === 0) {
      return new Uint8Array(0);
    }
    try {
      return readCopy(ptr, len, secret);
    } finally {
      if (secret) {
        new Uint8Array(exports.memory.buffer, ptr, len).fill(0);
      }
      exports.gossip_dealloc(ptr, len);
    }
  };

  return {
    isReady: true,

    mlKem768GenerateKeyPair(seed64?: Uint8Array) {
      const seed = resolveBytes(seed64, 64, 'seed64');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const seedPtr = writeScratch(allocs, seed, true);
        const ekPtr = allocScratch(allocs, MLKEM768_EK_LEN, false);
        const dkPtr = allocScratch(allocs, MLKEM768_DK_LEN, true);
        const rc = exports.gossip_mlkem768_keygen(seedPtr, ekPtr, dkPtr);
        throwOnWasmError(rc, 'mlKem768GenerateKeyPair');
        return {
          publicKey: readCopy(ekPtr, MLKEM768_EK_LEN, false),
          secretKey: readCopy(dkPtr, MLKEM768_DK_LEN, true),
        };
      } finally {
        freeAll(allocs);
      }
    },

    mlKem768Encapsulate(publicKey1184: Uint8Array, seed32?: Uint8Array) {
      assertExactBytes(publicKey1184, MLKEM768_EK_LEN, 'publicKey1184');
      const seed = resolveBytes(seed32, KEY_LEN_32, 'seed32');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const ekPtr = writeScratch(allocs, publicKey1184, false);
        const seedPtr = writeScratch(allocs, seed, true);
        const ctPtr = allocScratch(allocs, MLKEM768_CT_LEN, false);
        const ssPtr = allocScratch(allocs, MLKEM768_SS_LEN, true);
        const rc = exports.gossip_mlkem768_encaps(ekPtr, seedPtr, ctPtr, ssPtr);
        throwOnWasmError(rc, 'mlKem768Encapsulate');
        return {
          ciphertext: readCopy(ctPtr, MLKEM768_CT_LEN, false),
          sharedSecret: readCopy(ssPtr, MLKEM768_SS_LEN, true),
        };
      } finally {
        freeAll(allocs);
      }
    },

    mlKem768Decapsulate(secretKey2400: Uint8Array, ciphertext1088: Uint8Array): Uint8Array {
      assertExactBytes(secretKey2400, MLKEM768_DK_LEN, 'secretKey2400');
      assertExactBytes(ciphertext1088, MLKEM768_CT_LEN, 'ciphertext1088');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const dkPtr = writeScratch(allocs, secretKey2400, true);
        const ctPtr = writeScratch(allocs, ciphertext1088, false);
        const ssPtr = allocScratch(allocs, MLKEM768_SS_LEN, true);
        const rc = exports.gossip_mlkem768_decaps(dkPtr, ctPtr, ssPtr);
        throwOnWasmError(rc, 'mlKem768Decapsulate');
        return readCopy(ssPtr, MLKEM768_SS_LEN, true);
      } finally {
        freeAll(allocs);
      }
    },

    x25519GenerateKeyPair(seed32?: Uint8Array) {
      const seed = resolveBytes(seed32, KEY_LEN_32, 'seed32');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const seedPtr = writeScratch(allocs, seed, true);
        const privPtr = allocScratch(allocs, KEY_LEN_32, true);
        const pubPtr = allocScratch(allocs, KEY_LEN_32, false);
        const rc = exports.gossip_x25519_keygen(seedPtr, privPtr, pubPtr);
        throwOnWasmError(rc, 'x25519GenerateKeyPair');
        return {
          privateKey: readCopy(privPtr, KEY_LEN_32, true),
          publicKey: readCopy(pubPtr, KEY_LEN_32, false),
        };
      } finally {
        freeAll(allocs);
      }
    },

    x25519DiffieHellman(privateKey32: Uint8Array, publicKey32: Uint8Array): Uint8Array {
      assertExactBytes(privateKey32, KEY_LEN_32, 'privateKey32');
      assertExactBytes(publicKey32, KEY_LEN_32, 'publicKey32');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const privPtr = writeScratch(allocs, privateKey32, true);
        const pubPtr = writeScratch(allocs, publicKey32, false);
        const ssPtr = allocScratch(allocs, KEY_LEN_32, true);
        const rc = exports.gossip_x25519_dh(privPtr, pubPtr, ssPtr);
        throwOnWasmError(rc, 'x25519DiffieHellman');
        return readCopy(ssPtr, KEY_LEN_32, true);
      } finally {
        freeAll(allocs);
      }
    },

    blake3Hash(data: Uint8Array): Uint8Array {
      assertBytes(data, 'data');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const dataPtr = writeScratch(allocs, data, false);
        const outPtr = allocScratch(allocs, KEY_LEN_32, false);
        const rc = exports.gossip_blake3_hash(dataPtr, data.length, outPtr);
        throwOnWasmError(rc, 'blake3Hash');
        return readCopy(outPtr, KEY_LEN_32, false);
      } finally {
        freeAll(allocs);
      }
    },

    blake3SimHash128(tokensJoinedUtf8: Uint8Array): Uint8Array {
      assertBytes(tokensJoinedUtf8, 'tokensJoinedUtf8');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const tokPtr = writeScratch(allocs, tokensJoinedUtf8, false);
        const outPtr = allocScratch(allocs, SIMHASH_LEN_16, false);
        const rc = exports.gossip_simhash128(tokPtr, tokensJoinedUtf8.length, outPtr);
        throwOnWasmError(rc, 'blake3SimHash128');
        return readCopy(outPtr, SIMHASH_LEN_16, false);
      } finally {
        freeAll(allocs);
      }
    },

    hammingDistance128(a16: Uint8Array, b16: Uint8Array): number {
      assertExactBytes(a16, SIMHASH_LEN_16, 'a16');
      assertExactBytes(b16, SIMHASH_LEN_16, 'b16');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const aPtr = writeScratch(allocs, a16, false);
        const bPtr = writeScratch(allocs, b16, false);
        const rc = exports.gossip_hamming128(aPtr, bPtr);
        if (rc < 0) {
          throwOnWasmError(rc, 'hammingDistance128');
        }
        return rc;
      } finally {
        freeAll(allocs);
      }
    },

    treeKemCreate(creatorLeafSecret32: Uint8Array): Uint8Array {
      const secret = resolveBytes(creatorLeafSecret32, KEY_LEN_32, 'creatorLeafSecret32');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const secPtr = writeScratch(allocs, secret, true);
        const metaPtr = allocScratch(allocs, 8, false);
        new Uint8Array(exports.memory.buffer, metaPtr, 8).fill(0);
        const rc = exports.gossip_treekem_create(secPtr, metaPtr, metaPtr + 4);
        const outState = readAndFreeOutBuf(metaPtr, 0, true);
        throwOnWasmError(rc, 'treeKemCreate');
        return outState;
      } finally {
        freeAll(allocs);
      }
    },

    treeKemAddMember(stateBytes: Uint8Array, newMemberPub32: Uint8Array, entropy32: Uint8Array) {
      assertBytes(stateBytes, 'stateBytes');
      assertExactBytes(newMemberPub32, KEY_LEN_32, 'newMemberPub32');
      const ent = resolveBytes(entropy32, KEY_LEN_32, 'entropy32');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const statePtr = writeScratch(allocs, stateBytes, true);
        const pubPtr = writeScratch(allocs, newMemberPub32, false);
        const entPtr = writeScratch(allocs, ent, true);
        const epochKeyPtr = allocScratch(allocs, KEY_LEN_32, true);
        const metaPtr = allocScratch(allocs, 16, false);
        new Uint8Array(exports.memory.buffer, metaPtr, 16).fill(0);
        const rc = exports.gossip_treekem_add(
          statePtr,
          stateBytes.length,
          pubPtr,
          entPtr,
          epochKeyPtr,
          metaPtr,
          metaPtr + 4,
          metaPtr + 8,
          metaPtr + 12
        );
        const outState = readAndFreeOutBuf(metaPtr, 0, true);
        const outCommit = readAndFreeOutBuf(metaPtr, 8, false);
        throwOnWasmError(rc, 'treeKemAddMember');
        return {
          stateBytes: outState,
          commitBytes: outCommit,
          epochKey32: readCopy(epochKeyPtr, KEY_LEN_32, true),
        };
      } finally {
        freeAll(allocs);
      }
    },

    treeKemRemoveMember(stateBytes: Uint8Array, leafIndex: number, entropy32: Uint8Array) {
      assertBytes(stateBytes, 'stateBytes');
      if (!Number.isInteger(leafIndex) || leafIndex < 0 || leafIndex > 0xffffffff) {
        throw new Error(`[gossip-core] Invalid leafIndex: ${leafIndex}`);
      }
      const ent = resolveBytes(entropy32, KEY_LEN_32, 'entropy32');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const statePtr = writeScratch(allocs, stateBytes, true);
        const entPtr = writeScratch(allocs, ent, true);
        const epochKeyPtr = allocScratch(allocs, KEY_LEN_32, true);
        const metaPtr = allocScratch(allocs, 16, false);
        new Uint8Array(exports.memory.buffer, metaPtr, 16).fill(0);
        const rc = exports.gossip_treekem_remove(
          statePtr,
          stateBytes.length,
          leafIndex >>> 0,
          entPtr,
          epochKeyPtr,
          metaPtr,
          metaPtr + 4,
          metaPtr + 8,
          metaPtr + 12
        );
        const outState = readAndFreeOutBuf(metaPtr, 0, true);
        const outCommit = readAndFreeOutBuf(metaPtr, 8, false);
        throwOnWasmError(rc, 'treeKemRemoveMember');
        return {
          stateBytes: outState,
          commitBytes: outCommit,
          epochKey32: readCopy(epochKeyPtr, KEY_LEN_32, true),
        };
      } finally {
        freeAll(allocs);
      }
    },

    treeKemProcessCommit(
      stateBytes: Uint8Array,
      myLeafIndex: number,
      myLeafPriv32: Uint8Array,
      commitBytes: Uint8Array
    ) {
      assertBytes(stateBytes, 'stateBytes');
      if (!Number.isInteger(myLeafIndex) || myLeafIndex < 0 || myLeafIndex > 0xffffffff) {
        throw new Error(`[gossip-core] Invalid myLeafIndex: ${myLeafIndex}`);
      }
      assertExactBytes(myLeafPriv32, KEY_LEN_32, 'myLeafPriv32');
      assertBytes(commitBytes, 'commitBytes');
      const allocs: Array<{ ptr: number; size: number; secret: boolean }> = [];
      try {
        const statePtr = writeScratch(allocs, stateBytes, true);
        const privPtr = writeScratch(allocs, myLeafPriv32, true);
        const commitPtr = writeScratch(allocs, commitBytes, false);
        const epochKeyPtr = allocScratch(allocs, KEY_LEN_32, true);
        const metaPtr = allocScratch(allocs, 8, false);
        new Uint8Array(exports.memory.buffer, metaPtr, 8).fill(0);
        const rc = exports.gossip_treekem_process_commit(
          statePtr,
          stateBytes.length,
          myLeafIndex >>> 0,
          privPtr,
          commitPtr,
          commitBytes.length,
          epochKeyPtr,
          metaPtr,
          metaPtr + 4
        );
        const outState = readAndFreeOutBuf(metaPtr, 0, true);
        throwOnWasmError(rc, 'treeKemProcessCommit');
        return {
          stateBytes: outState,
          epochKey32: readCopy(epochKeyPtr, KEY_LEN_32, true),
        };
      } finally {
        freeAll(allocs);
      }
    },
  };
}

async function instantiateGossipCoreWasm(): Promise<WebAssembly.Instance> {
  const proc = (
    globalThis as {
      process?: {
        versions?: { node?: string };
        getBuiltinModule?: (id: string) => unknown;
      };
    }
  ).process;

  if (
    proc?.versions?.node &&
    typeof proc.getBuiltinModule === 'function' &&
    import.meta.url.startsWith('file://')
  ) {
    const fsMod = proc.getBuiltinModule('node:fs') as {
      readFileSync: (p: string) => Uint8Array;
    };
    const urlMod = proc.getBuiltinModule('node:url') as {
      fileURLToPath: (u: URL) => string;
    };
    const wasmFileUrl = new URL('./gossip_core.wasm', import.meta.url);
    const wasmPath = urlMod.fileURLToPath(wasmFileUrl);
    const rawBuf = fsMod.readFileSync(wasmPath);
    const wasmAb = rawBuf.buffer.slice(
      rawBuf.byteOffset,
      rawBuf.byteOffset + rawBuf.byteLength
    ) as ArrayBuffer;
    const { instance } = await WebAssembly.instantiate(wasmAb, {});
    return instance;
  }

  const wasmUrl: string = new URL('./gossip_core.wasm', import.meta.url).href;
  const response = await fetch(wasmUrl);
  if (!response.ok) {
    throw new Error(`[gossip-core] Failed to fetch ${wasmUrl}: ${response.status} ${response.statusText}`);
  }

  if (typeof WebAssembly.instantiateStreaming === 'function') {
    try {
      const { instance } = await WebAssembly.instantiateStreaming(response.clone(), {});
      return instance;
    } catch {
      // Fallback if Content-Type is not application/wasm (e.g. file:// Electron or dev proxy)
    }
  }

  const buffer = await response.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(buffer, {});
  return instance;
}

export async function initGossipCoreWasm(): Promise<GossipCoreWasmApi> {
  if (cachedApi) {
    return cachedApi;
  }
  if (!initPromise) {
    initPromise = instantiateGossipCoreWasm()
      .then((instance) => {
        const api = createApi(instance);
        cachedApi = api;
        return api;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return await initPromise;
}

export function getGossipCoreWasmSync(): GossipCoreWasmApi | null {
  return cachedApi;
}
