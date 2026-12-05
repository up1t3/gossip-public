// frontend/src/core/wasm/__tests__/gossipCoreWasm.test.ts
import assert from 'node:assert';
import {
  getGossipCoreWasmSync,
  initGossipCoreWasm,
  type GossipCoreWasmApi,
} from '../gossipCoreWasm';
import { PostQuantumKEM } from '../../crypto/pqc';
import { calculateX25519SharedSecret, generateX25519KeyPair } from '../../crypto/mls';

function hexToBytes(hex: string): Uint8Array {
  assert.strictEqual(hex.length % 2, 0);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, '0');
  }
  return s;
}

async function runGossipCoreWasmTests(): Promise<void> {
  // 0. Before init, sync accessor returns null; concurrent inits share one singleton
  assert.strictEqual(getGossipCoreWasmSync(), null);
  const [apiA, apiB] = await Promise.all([initGossipCoreWasm(), initGossipCoreWasm()]);
  assert.strictEqual(apiA, apiB);
  assert.strictEqual(apiA.isReady, true);
  const wasm: GossipCoreWasmApi = getGossipCoreWasmSync()!;
  assert.ok(wasm && wasm.isReady);

  // 1. FIPS 203 ML-KEM-768: seeded + CSPRNG keygen, encaps, decaps, IND-CCA2 implicit rejection
  const seed64 = new Uint8Array(64);
  seed64.fill(0x42);
  const kp1 = wasm.mlKem768GenerateKeyPair(seed64);
  const kp2 = wasm.mlKem768GenerateKeyPair(seed64);
  assert.strictEqual(kp1.publicKey.length, 1184);
  assert.strictEqual(kp1.secretKey.length, 2400);
  assert.strictEqual(bytesToHex(kp1.publicKey), bytesToHex(kp2.publicKey));

  // Omitted seed64/seed32 filled via crypto.getRandomValues
  const kpRand = wasm.mlKem768GenerateKeyPair();
  assert.strictEqual(kpRand.publicKey.length, 1184);
  assert.strictEqual(kpRand.secretKey.length, 2400);
  assert.notStrictEqual(bytesToHex(kpRand.publicKey), bytesToHex(kp1.publicKey));

  const enc = wasm.mlKem768Encapsulate(kpRand.publicKey);
  assert.strictEqual(enc.ciphertext.length, 1088);
  assert.strictEqual(enc.sharedSecret.length, 32);

  const dec = wasm.mlKem768Decapsulate(kpRand.secretKey, enc.ciphertext);
  assert.strictEqual(dec.length, 32);
  assert.strictEqual(bytesToHex(dec), bytesToHex(enc.sharedSecret));

  // Tampering any ciphertext byte yields a distinct implicit-rejection 32B secret (IND-CCA2)
  const tamperedCt = enc.ciphertext.slice();
  tamperedCt[17] ^= 0x5a;
  const decTampered = wasm.mlKem768Decapsulate(kpRand.secretKey, tamperedCt);
  assert.strictEqual(decTampered.length, 32);
  assert.notStrictEqual(bytesToHex(decTampered), bytesToHex(enc.sharedSecret));

  // 2. RFC 7748 X25519 KAT vector + low-order point rejection
  const alicePriv = hexToBytes('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a');
  const bobPub = hexToBytes('de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f');
  const expectedShared = '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742';
  const katKp = wasm.x25519GenerateKeyPair(alicePriv);
  assert.strictEqual(
    bytesToHex(katKp.publicKey),
    '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a'
  );
  const katShared = wasm.x25519DiffieHellman(katKp.privateKey, bobPub);
  assert.strictEqual(bytesToHex(katShared), expectedShared);

  // Random X25519 keygen without seed32 + low-order rejection
  const rkp = wasm.x25519GenerateKeyPair();
  assert.strictEqual(rkp.privateKey.length, 32);
  assert.strictEqual(rkp.publicKey.length, 32);
  assert.throws(() => wasm.x25519DiffieHellman(rkp.privateKey, new Uint8Array(32)));
  const onePt = new Uint8Array(32);
  onePt[0] = 1;
  assert.throws(() => wasm.x25519DiffieHellman(rkp.privateKey, onePt));

  // 3. BLAKE3 + 128-bit SimHash + Hamming distance
  const emptyBlake3 = wasm.blake3Hash(new Uint8Array(0));
  assert.strictEqual(
    bytesToHex(emptyBlake3),
    'af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262'
  );

  const encUtf8 = new TextEncoder();
  assert.strictEqual(bytesToHex(wasm.blake3SimHash128(new Uint8Array(0))), '00000000000000000000000000000000');
  const sh1 = wasm.blake3SimHash128(encUtf8.encode('ton usdt p2p moscow escrow fast verified'));
  const sh1Perm = wasm.blake3SimHash128(encUtf8.encode('verified fast escrow moscow p2p usdt ton'));
  const shNear = wasm.blake3SimHash128(encUtf8.encode('ton usdt p2p moscow escrow fast reliable'));
  const shFar = wasm.blake3SimHash128(encUtf8.encode('quantum lattice post-quantum ble mesh radio'));
  assert.strictEqual(sh1.length, 16);
  assert.strictEqual(wasm.hammingDistance128(sh1, sh1Perm), 0);
  const distNear = wasm.hammingDistance128(sh1, shNear);
  const distFar = wasm.hammingDistance128(sh1, shFar);
  assert.ok(distNear < 32, `Expected near Hamming distance < 32, got ${distNear}`);
  assert.ok(distFar > distNear, `Expected far (${distFar}) > near (${distNear})`);

  // Invalid length & invalid key rejection checks
  assert.throws(() => wasm.mlKem768GenerateKeyPair(new Uint8Array(63)));
  assert.throws(() => wasm.mlKem768Encapsulate(new Uint8Array(1183)));
  assert.throws(() => wasm.mlKem768Encapsulate(new Uint8Array(1184).fill(0xff)));
  assert.throws(() => wasm.mlKem768Decapsulate(new Uint8Array(2399), enc.ciphertext));
  assert.throws(() => wasm.hammingDistance128(new Uint8Array(15), sh1));

  // 4. O(log N) TreeKEM: 16-member join + eviction PCS over WASM
  const N = 16;
  const memberKeys = Array.from({ length: N }, () => wasm.x25519GenerateKeyPair());
  const states: Array<Uint8Array | null> = new Array(N).fill(null);

  let creatorState = wasm.treeKemCreate(memberKeys[0].privateKey);
  states[0] = creatorState;
  let lastEpochKey: Uint8Array = new Uint8Array(32);

  for (let i = 1; i < N; i++) {
    const entropy = crypto.getRandomValues(new Uint8Array(32));
    const snapshot = creatorState;
    const addRes = wasm.treeKemAddMember(creatorState, memberKeys[i].publicKey, entropy);
    assert.strictEqual(addRes.epochKey32.length, 32);
    creatorState = addRes.stateBytes;
    states[0] = creatorState;
    lastEpochKey = addRes.epochKey32;

    for (let m = 1; m < i; m++) {
      const processed = wasm.treeKemProcessCommit(
        states[m]!,
        m,
        memberKeys[m].privateKey,
        addRes.commitBytes
      );
      assert.strictEqual(bytesToHex(processed.epochKey32), bytesToHex(lastEpochKey));
      states[m] = processed.stateBytes;
    }

    const newcomer = wasm.treeKemProcessCommit(
      snapshot,
      i,
      memberKeys[i].privateKey,
      addRes.commitBytes
    );
    assert.strictEqual(bytesToHex(newcomer.epochKey32), bytesToHex(lastEpochKey));
    states[i] = newcomer.stateBytes;
  }

  // Evict member 5 and verify surviving 15 members converge while evicted leaf 5 fails closed
  const evictedIdx = 5;
  const evictedOldState = states[evictedIdx]!;
  const remRes = wasm.treeKemRemoveMember(
    creatorState,
    evictedIdx,
    crypto.getRandomValues(new Uint8Array(32))
  );
  assert.notStrictEqual(bytesToHex(remRes.epochKey32), bytesToHex(lastEpochKey));

  for (let m = 0; m < N; m++) {
    if (m === evictedIdx) continue;
    const proc = wasm.treeKemProcessCommit(
      states[m]!,
      m,
      memberKeys[m].privateKey,
      remRes.commitBytes
    );
    assert.strictEqual(bytesToHex(proc.epochKey32), bytesToHex(remRes.epochKey32));
    states[m] = proc.stateBytes;
  }

  assert.throws(() =>
    wasm.treeKemProcessCommit(
      evictedOldState,
      evictedIdx,
      memberKeys[evictedIdx].privateKey,
      remRes.commitBytes
    )
  );
  assert.throws(() =>
    wasm.treeKemProcessCommit(
      evictedOldState,
      4,
      memberKeys[evictedIdx].privateKey,
      remRes.commitBytes
    )
  );
  // Reject removing already-evicted leaf, out-of-range leaf, adding low-order pubkey, or commit replay
  assert.throws(() =>
    wasm.treeKemRemoveMember(states[0]!, evictedIdx, crypto.getRandomValues(new Uint8Array(32)))
  );
  assert.throws(() =>
    wasm.treeKemRemoveMember(states[0]!, 99, crypto.getRandomValues(new Uint8Array(32)))
  );
  assert.throws(() =>
    wasm.treeKemAddMember(states[0]!, new Uint8Array(32), crypto.getRandomValues(new Uint8Array(32)))
  );
  assert.throws(() =>
    wasm.treeKemProcessCommit(states[1]!, 1, memberKeys[1].privateKey, remRes.commitBytes)
  );

  // 5. Timing benchmark: WASM (FIPS 203 ML-KEM-768 + RFC 7748 X25519) vs pure-JS pqc.ts/mls.ts
  const itersKem = 25;
  const tJsKem0 = performance.now();
  for (let i = 0; i < itersKem; i++) {
    const jsKp = PostQuantumKEM.generateKeyPair();
    const jsEnc = PostQuantumKEM.encapsulate(jsKp.publicKeyBytes);
    PostQuantumKEM.decapsulate(jsEnc.ciphertext, jsKp.privateKeyBytes);
  }
  const tJsKemMs = performance.now() - tJsKem0;

  const tWasmKem0 = performance.now();
  for (let i = 0; i < itersKem; i++) {
    const wKp = wasm.mlKem768GenerateKeyPair();
    const wEnc = wasm.mlKem768Encapsulate(wKp.publicKey);
    wasm.mlKem768Decapsulate(wKp.secretKey, wEnc.ciphertext);
  }
  const tWasmKemMs = performance.now() - tWasmKem0;

  const itersX = 200;
  const xSeedA = generateX25519KeyPair();
  const xSeedB = generateX25519KeyPair();
  const tJsX0 = performance.now();
  for (let i = 0; i < itersX; i++) {
    calculateX25519SharedSecret(xSeedA.privateKey, xSeedB.publicKey);
  }
  const tJsXMs = performance.now() - tJsX0;

  const wSeedA = wasm.x25519GenerateKeyPair();
  const wSeedB = wasm.x25519GenerateKeyPair();
  const tWasmX0 = performance.now();
  for (let i = 0; i < itersX; i++) {
    wasm.x25519DiffieHellman(wSeedA.privateKey, wSeedB.publicKey);
  }
  const tWasmXMs = performance.now() - tWasmX0;

  console.log(
    `[BENCH] ML-KEM-768 (${itersKem}x keygen+encaps+decaps): WASM=${tWasmKemMs.toFixed(2)}ms vs JS=${tJsKemMs.toFixed(2)}ms (${(tJsKemMs / Math.max(tWasmKemMs, 0.01)).toFixed(1)}x speedup)`
  );
  console.log(
    `[BENCH] X25519 DH (${itersX}x): WASM=${tWasmXMs.toFixed(2)}ms vs JS=${tJsXMs.toFixed(2)}ms (${(tJsXMs / Math.max(tWasmXMs, 0.01)).toFixed(1)}x speedup)`
  );
  console.log('ALL GOSSIP_CORE_WASM SPEC B TESTS PASSED');
}

runGossipCoreWasmTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
