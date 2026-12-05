// frontend/src/core/crypto/pq-hybrid-v3.ts
import { bytesToHex, hexToBytes } from "../tdlib/crypto";
import { hkdfDeriveKey } from "./mls";

/**
 * Locked Spec B contract (`frontend/src/core/wasm/gossipCoreWasm.ts`).
 */
export interface GossipCoreWasmApi {
  readonly isReady: boolean;
  mlKem768GenerateKeyPair(seed64?: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array };
  mlKem768Encapsulate(
    publicKey1184: Uint8Array,
    seed32?: Uint8Array
  ): { ciphertext: Uint8Array; sharedSecret: Uint8Array };
  mlKem768Decapsulate(secretKey2400: Uint8Array, ciphertext1088: Uint8Array): Uint8Array;
  x25519GenerateKeyPair(seed32?: Uint8Array): { privateKey: Uint8Array; publicKey: Uint8Array };
  x25519DiffieHellman(privateKey32: Uint8Array, publicKey32: Uint8Array): Uint8Array;
  blake3Hash(data: Uint8Array): Uint8Array;
  blake3SimHash128(tokensJoinedUtf8: Uint8Array): Uint8Array;
  hammingDistance128(a16: Uint8Array, b16: Uint8Array): number;
  treeKemCreate(creatorLeafSecret32: Uint8Array): Uint8Array;
  treeKemAddMember(
    stateBytes: Uint8Array,
    newMemberPub32: Uint8Array,
    entropy32: Uint8Array
  ): { stateBytes: Uint8Array; commitBytes: Uint8Array; epochKey32: Uint8Array };
  treeKemRemoveMember(
    stateBytes: Uint8Array,
    leafIndex: number,
    entropy32: Uint8Array
  ): { stateBytes: Uint8Array; commitBytes: Uint8Array; epochKey32: Uint8Array };
  treeKemProcessCommit(
    stateBytes: Uint8Array,
    myLeafIndex: number,
    myLeafPriv32: Uint8Array,
    commitBytes: Uint8Array
  ): { stateBytes: Uint8Array; epochKey32: Uint8Array };
}

export interface GossipCoreWasmModule {
  initGossipCoreWasm: () => Promise<GossipCoreWasmApi>;
  getGossipCoreWasmSync: () => GossipCoreWasmApi | null;
}

const WASM_MODULE_ID = "../wasm/gossipCoreWasm";

let testOverrideModule: GossipCoreWasmModule | null = null;
let cachedWasmApi: GossipCoreWasmApi | null = null;

/**
 * Registers a test Spec B harness when running pre-merge in an isolated worktree
 * where `../wasm/gossipCoreWasm` is provided by a sibling branch at merge.
 */
export function setGossipCoreWasmModuleForTests(mod: GossipCoreWasmModule | null): void {
  testOverrideModule = mod;
  cachedWasmApi = null;
}

export async function loadGossipCoreWasmModule(): Promise<GossipCoreWasmModule> {
  if (testOverrideModule) {
    return testOverrideModule;
  }
  try {
    const matches = import.meta.glob<GossipCoreWasmModule>(
      "../wasm/gossipCoreWasm.{ts,js}",
      { eager: true }
    );
    const loaded = Object.values(matches);
    if (loaded.length > 0 && loaded[0]) {
      return loaded[0];
    }
  } catch {
    // Non-Vite runtime (e.g. raw Node/tsx): fall back to dynamic import below
  }
  return (await import(/* @vite-ignore */ WASM_MODULE_ID)) as GossipCoreWasmModule;
}

async function initWasm(): Promise<GossipCoreWasmApi> {
  const mod = await loadGossipCoreWasmModule();
  const api = await mod.initGossipCoreWasm();
  cachedWasmApi = api;
  return api;
}

function getWasmSync(): GossipCoreWasmApi | null {
  if (testOverrideModule) {
    return testOverrideModule.getGossipCoreWasmSync();
  }
  return cachedWasmApi;
}

export const PQ_HYBRID_PROTOCOL_VERSION = 3 as const;
export const MLKEM768_EK_BYTES = 1184;
export const MLKEM768_DK_BYTES = 2400;
export const MLKEM768_CT_BYTES = 1088;
export const X25519_KEY_BYTES = 32;
export const HYBRID_ROOT_SECRET_BYTES = 32;

const HYBRID_V3_HKDF_INFO = "Gossip-PQ-Hybrid-X3DH-v3";

export interface X25519Rfc7748KeyPair {
  privateKey: Uint8Array;
  publicKey: Uint8Array;
}

export interface HybridV3LocalKeys {
  v: 3;
  identityX25519: X25519Rfc7748KeyPair;
  signedPrekeyX25519: X25519Rfc7748KeyPair;
  mlKem768: { publicKey: Uint8Array; secretKey: Uint8Array };
  oneTimePrekeyX25519?: {
    id: number | string;
    privateKey: Uint8Array;
    publicKey: Uint8Array;
  };
}

export interface HybridV3PublicBundle {
  v: 3;
  userId?: string;
  ikX25519PubHex: string;
  spkX25519PubHex: string;
  mlKem768PubHex: string;
  opkX25519?: { id: number | string; pubHex: string } | null;
}

export interface HybridV3BundleResult {
  v: 3;
  localKeys: HybridV3LocalKeys;
  publicBundle: HybridV3PublicBundle;
}

export interface HybridV3Header {
  v: 3;
  ikAPubHex: string;
  ikaPubHex: string;
  ikAPub: string;
  ekAPubHex: string;
  ekAPub: string;
  opkId: number | string | null;
  pqKemCiphertextHex: string;
}

export interface HybridV3HandshakeInitResult {
  v: 3;
  rootSecret: Uint8Array;
  rootSecretHex: string;
  ephemeralX25519PubHex: string;
  pqKemCiphertextHex: string;
  header: HybridV3Header;
}

export interface HybridV3HandshakeRespondResult {
  v: 3;
  rootSecret: Uint8Array;
  rootSecretHex: string;
}

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (let i = 0; i < chunks.length; i++) {
    total += chunks[i].length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return out;
}

function decodeHexExact(hex: unknown, expectedBytes: number, label: string): Uint8Array {
  if (typeof hex !== "string" || !/^[0-9a-fA-F]+$/.test(hex) || hex.length !== expectedBytes * 2) {
    throw new Error(
      `[PQ-Hybrid-V3] Invalid ${label}: expected ${expectedBytes * 2} hex chars (${expectedBytes} B)`
    );
  }
  return hexToBytes(hex);
}

function assertBytesLength(bytes: Uint8Array, expected: number, label: string): void {
  if (!(bytes instanceof Uint8Array) || bytes.length !== expected) {
    throw new Error(
      `[PQ-Hybrid-V3] Invalid ${label}: expected ${expected} B, got ${bytes?.length ?? 0} B`
    );
  }
}

/**
 * Generates a v: 3 hybrid prekey bundle combining FIPS 203 ML-KEM-768
 * and RFC 7748 X25519 via gossip-core WASM.
 * Legacy v: 2 sessions remain untouched in e2ee.ts.
 */
export async function generateHybridV3Bundle(
  userId?: string,
  includeOpk = true,
  opkId: number | string = 1
): Promise<HybridV3BundleResult> {
  const wasm = await initWasm();
  const identityX25519 = wasm.x25519GenerateKeyPair();
  const signedPrekeyX25519 = wasm.x25519GenerateKeyPair();
  const mlKem768 = wasm.mlKem768GenerateKeyPair();

  assertBytesLength(identityX25519.publicKey, X25519_KEY_BYTES, "identity X25519 publicKey");
  assertBytesLength(signedPrekeyX25519.publicKey, X25519_KEY_BYTES, "signedPrekey X25519 publicKey");
  assertBytesLength(mlKem768.publicKey, MLKEM768_EK_BYTES, "ML-KEM-768 encapsulation key");
  assertBytesLength(mlKem768.secretKey, MLKEM768_DK_BYTES, "ML-KEM-768 decapsulation key");

  let opkPair:
    | { id: number | string; privateKey: Uint8Array; publicKey: Uint8Array }
    | undefined;
  if (includeOpk) {
    const generated = wasm.x25519GenerateKeyPair();
    assertBytesLength(generated.publicKey, X25519_KEY_BYTES, "OPK X25519 publicKey");
    opkPair = {
      id: opkId,
      privateKey: generated.privateKey,
      publicKey: generated.publicKey,
    };
  }

  const localKeys: HybridV3LocalKeys = {
    v: PQ_HYBRID_PROTOCOL_VERSION,
    identityX25519,
    signedPrekeyX25519,
    mlKem768,
    ...(opkPair ? { oneTimePrekeyX25519: opkPair } : {}),
  };

  const publicBundle: HybridV3PublicBundle = {
    v: PQ_HYBRID_PROTOCOL_VERSION,
    ...(userId !== undefined ? { userId } : {}),
    ikX25519PubHex: bytesToHex(identityX25519.publicKey),
    spkX25519PubHex: bytesToHex(signedPrekeyX25519.publicKey),
    mlKem768PubHex: bytesToHex(mlKem768.publicKey),
    opkX25519: opkPair
      ? { id: opkPair.id, pubHex: bytesToHex(opkPair.publicKey) }
      : null,
  };

  return {
    v: PQ_HYBRID_PROTOCOL_VERSION,
    localKeys,
    publicBundle,
  };
}

/**
 * Initiates a v: 3 hybrid PQ-X3DH handshake:
 * Combines FIPS 203 ML-KEM-768 shared secret || RFC 7748 X25519 DH outputs
 * and derives a 32-byte root secret via HKDF-SHA256.
 * Strictly gated to v: 3 bundles.
 */
export async function initiateHybridV3Handshake(
  senderIdentity: X25519Rfc7748KeyPair | HybridV3LocalKeys,
  recipientBundle: HybridV3PublicBundle
): Promise<HybridV3HandshakeInitResult> {
  if (!recipientBundle || recipientBundle.v !== PQ_HYBRID_PROTOCOL_VERSION) {
    throw new Error(
      `[PQ-Hybrid-V3] Unsupported bundle version ${(recipientBundle as any)?.v}; v: 3 required (v: 2 uses legacy e2ee.ts)`
    );
  }

  const ikA = "identityX25519" in senderIdentity ? senderIdentity.identityX25519 : senderIdentity;
  assertBytesLength(ikA.privateKey, X25519_KEY_BYTES, "sender identity X25519 privateKey");
  assertBytesLength(ikA.publicKey, X25519_KEY_BYTES, "sender identity X25519 publicKey");

  const ikBPub = decodeHexExact(recipientBundle.ikX25519PubHex, X25519_KEY_BYTES, "ikX25519PubHex");
  const spkBPub = decodeHexExact(recipientBundle.spkX25519PubHex, X25519_KEY_BYTES, "spkX25519PubHex");
  const kemEkB = decodeHexExact(recipientBundle.mlKem768PubHex, MLKEM768_EK_BYTES, "mlKem768PubHex");

  const wasm = await initWasm();
  const ekA = wasm.x25519GenerateKeyPair();
  assertBytesLength(ekA.publicKey, X25519_KEY_BYTES, "ephemeral X25519 publicKey");

  const dh1 = wasm.x25519DiffieHellman(ikA.privateKey, spkBPub);
  const dh2 = wasm.x25519DiffieHellman(ekA.privateKey, ikBPub);
  const dh3 = wasm.x25519DiffieHellman(ekA.privateKey, spkBPub);

  let x25519Combined: Uint8Array;
  let usedOpkId: number | string | null = null;
  if (recipientBundle.opkX25519 && recipientBundle.opkX25519.pubHex) {
    const opkBPub = decodeHexExact(recipientBundle.opkX25519.pubHex, X25519_KEY_BYTES, "opkX25519.pubHex");
    const dh4 = wasm.x25519DiffieHellman(ekA.privateKey, opkBPub);
    x25519Combined = concatBytes(dh1, dh2, dh3, dh4);
    usedOpkId = recipientBundle.opkX25519.id;
  } else {
    x25519Combined = concatBytes(dh1, dh2, dh3);
  }

  const kemResult = wasm.mlKem768Encapsulate(kemEkB);
  assertBytesLength(kemResult.ciphertext, MLKEM768_CT_BYTES, "ML-KEM-768 ciphertext");
  assertBytesLength(kemResult.sharedSecret, HYBRID_ROOT_SECRET_BYTES, "ML-KEM-768 sharedSecret");

  const ikm = concatBytes(kemResult.sharedSecret, x25519Combined);
  const rootSecret = await hkdfDeriveKey(ikm, HYBRID_V3_HKDF_INFO, HYBRID_ROOT_SECRET_BYTES);

  const ikAPubHex = bytesToHex(ikA.publicKey);
  const ekAPubHex = bytesToHex(ekA.publicKey);
  const pqKemCiphertextHex = bytesToHex(kemResult.ciphertext);

  return {
    v: PQ_HYBRID_PROTOCOL_VERSION,
    rootSecret,
    rootSecretHex: bytesToHex(rootSecret),
    ephemeralX25519PubHex: ekAPubHex,
    pqKemCiphertextHex,
    header: {
      v: PQ_HYBRID_PROTOCOL_VERSION,
      ikAPubHex,
      ikaPubHex: ikAPubHex,
      ikAPub: ikAPubHex,
      ekAPubHex,
      ekAPub: ekAPubHex,
      opkId: usedOpkId,
      pqKemCiphertextHex,
    },
  };
}

/**
 * Responder side of a v: 3 hybrid PQ-X3DH handshake:
 * Decapsulates ML-KEM-768 ciphertext, computes RFC 7748 X25519 DHs,
 * and derives the matching 32-byte HKDF-SHA256 root secret from ML-KEM-768 || X25519.
 */
export async function respondHybridV3Handshake(
  recipientKeys: HybridV3LocalKeys,
  header: HybridV3Header
): Promise<HybridV3HandshakeRespondResult> {
  if (!recipientKeys || recipientKeys.v !== PQ_HYBRID_PROTOCOL_VERSION) {
    throw new Error(
      `[PQ-Hybrid-V3] Invalid recipient keys version ${(recipientKeys as any)?.v}; v: 3 required`
    );
  }
  if (!header || header.v !== PQ_HYBRID_PROTOCOL_VERSION) {
    throw new Error(
      `[PQ-Hybrid-V3] Invalid handshake header version ${(header as any)?.v}; v: 3 required`
    );
  }

  const rawIkA =
    header.ikAPubHex ||
    (header as any).ikaPubHex ||
    (header as any).ikAPub ||
    (header as any).ik_a_pub_hex;
  const rawEkA =
    header.ekAPubHex ||
    (header as any).ekapubHex ||
    (header as any).ekAPub ||
    (header as any).ek_a_pub_hex;

  const ikAPubHex = typeof rawIkA === "string" && rawIkA.length > 64 ? rawIkA.substring(0, 64) : rawIkA;
  const ikAPub = decodeHexExact(ikAPubHex, X25519_KEY_BYTES, "header.ikAPubHex");
  const ekAPub = decodeHexExact(rawEkA, X25519_KEY_BYTES, "header.ekAPubHex");
  const kemCt = decodeHexExact(header.pqKemCiphertextHex, MLKEM768_CT_BYTES, "header.pqKemCiphertextHex");

  assertBytesLength(recipientKeys.identityX25519.privateKey, X25519_KEY_BYTES, "recipient identity privateKey");
  assertBytesLength(recipientKeys.signedPrekeyX25519.privateKey, X25519_KEY_BYTES, "recipient SPK privateKey");
  assertBytesLength(recipientKeys.mlKem768.secretKey, MLKEM768_DK_BYTES, "recipient ML-KEM-768 secretKey");

  const wasm = await initWasm();
  const dh1 = wasm.x25519DiffieHellman(recipientKeys.signedPrekeyX25519.privateKey, ikAPub);
  const dh2 = wasm.x25519DiffieHellman(recipientKeys.identityX25519.privateKey, ekAPub);
  const dh3 = wasm.x25519DiffieHellman(recipientKeys.signedPrekeyX25519.privateKey, ekAPub);

  let x25519Combined: Uint8Array;
  const opkId = header.opkId !== undefined ? header.opkId : (header as any).opkid;
  if (opkId !== null && opkId !== undefined) {
    const localOpk = recipientKeys.oneTimePrekeyX25519;
    if (!localOpk || String(localOpk.id) !== String(opkId)) {
      throw new Error(`[PQ-Hybrid-V3] Missing or mismatched OPK id ${opkId} (Fail-Closed)`);
    }
    const dh4 = wasm.x25519DiffieHellman(localOpk.privateKey, ekAPub);
    x25519Combined = concatBytes(dh1, dh2, dh3, dh4);
  } else {
    x25519Combined = concatBytes(dh1, dh2, dh3);
  }

  const kemSs = wasm.mlKem768Decapsulate(recipientKeys.mlKem768.secretKey, kemCt);
  assertBytesLength(kemSs, HYBRID_ROOT_SECRET_BYTES, "ML-KEM-768 decapsulated secret");

  const ikm = concatBytes(kemSs, x25519Combined);
  const rootSecret = await hkdfDeriveKey(ikm, HYBRID_V3_HKDF_INFO, HYBRID_ROOT_SECRET_BYTES);

  return {
    v: PQ_HYBRID_PROTOCOL_VERSION,
    rootSecret,
    rootSecretHex: bytesToHex(rootSecret),
  };
}

/**
 * O(log N) Binary Ratchet Tree (TreeKEM v: 3) wrapper backed by gossip-core WASM.
 */
export class TreeKemGroupV3 {
  public readonly v = PQ_HYBRID_PROTOCOL_VERSION;
  private readonly wasm: GossipCoreWasmApi;
  private stateBytes: Uint8Array;
  private epochKey32: Uint8Array | null;

  private constructor(
    wasm: GossipCoreWasmApi,
    stateBytes: Uint8Array,
    epochKey32: Uint8Array | null = null
  ) {
    this.wasm = wasm;
    this.stateBytes = stateBytes;
    this.epochKey32 = epochKey32;
  }

  public static async create(creatorLeafSecret32?: Uint8Array): Promise<TreeKemGroupV3> {
    const wasm = await initWasm();
    const secret = creatorLeafSecret32 ?? randomBytes(32);
    assertBytesLength(secret, 32, "creatorLeafSecret32");
    const stateBytes = wasm.treeKemCreate(secret);
    return new TreeKemGroupV3(wasm, stateBytes, null);
  }

  public static createSync(creatorLeafSecret32?: Uint8Array): TreeKemGroupV3 {
    const wasm = getWasmSync();
    if (!wasm || !wasm.isReady) {
      throw new Error("[TreeKemGroupV3] gossip-core WASM is not initialized yet");
    }
    const secret = creatorLeafSecret32 ?? randomBytes(32);
    assertBytesLength(secret, 32, "creatorLeafSecret32");
    const stateBytes = wasm.treeKemCreate(secret);
    return new TreeKemGroupV3(wasm, stateBytes, null);
  }

  public static async fromState(
    stateBytes: Uint8Array,
    epochKey32: Uint8Array | null = null
  ): Promise<TreeKemGroupV3> {
    const wasm = await initWasm();
    return new TreeKemGroupV3(
      wasm,
      new Uint8Array(stateBytes),
      epochKey32 ? new Uint8Array(epochKey32) : null
    );
  }

  public getStateBytes(): Uint8Array {
    return this.stateBytes;
  }

  public getEpochKey(): Uint8Array | null {
    return this.epochKey32;
  }

  public addMember(
    newMemberPub32: Uint8Array,
    entropy32?: Uint8Array
  ): { stateBytes: Uint8Array; commitBytes: Uint8Array; epochKey32: Uint8Array } {
    assertBytesLength(newMemberPub32, 32, "newMemberPub32");
    const entropy = entropy32 ?? randomBytes(32);
    assertBytesLength(entropy, 32, "entropy32");
    const res = this.wasm.treeKemAddMember(this.stateBytes, newMemberPub32, entropy);
    this.stateBytes = res.stateBytes;
    this.epochKey32 = res.epochKey32;
    return res;
  }

  public removeMember(
    leafIndex: number,
    entropy32?: Uint8Array
  ): { stateBytes: Uint8Array; commitBytes: Uint8Array; epochKey32: Uint8Array } {
    if (!Number.isInteger(leafIndex) || leafIndex < 0) {
      throw new Error(`[TreeKemGroupV3] Invalid leafIndex: ${leafIndex}`);
    }
    const entropy = entropy32 ?? randomBytes(32);
    assertBytesLength(entropy, 32, "entropy32");
    const res = this.wasm.treeKemRemoveMember(this.stateBytes, leafIndex, entropy);
    this.stateBytes = res.stateBytes;
    this.epochKey32 = res.epochKey32;
    return res;
  }

  public processCommit(
    myLeafIndex: number,
    myLeafPriv32: Uint8Array,
    commitBytes: Uint8Array
  ): { stateBytes: Uint8Array; epochKey32: Uint8Array } {
    if (!Number.isInteger(myLeafIndex) || myLeafIndex < 0) {
      throw new Error(`[TreeKemGroupV3] Invalid myLeafIndex: ${myLeafIndex}`);
    }
    assertBytesLength(myLeafPriv32, 32, "myLeafPriv32");
    const res = this.wasm.treeKemProcessCommit(
      this.stateBytes,
      myLeafIndex,
      myLeafPriv32,
      commitBytes
    );
    this.stateBytes = res.stateBytes;
    this.epochKey32 = res.epochKey32;
    return res;
  }
}
