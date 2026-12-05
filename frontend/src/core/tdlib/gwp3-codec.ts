// frontend/src/core/tdlib/gwp3-codec.ts
import { bytesToHex, hexToBytes } from "./crypto";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const MAX_DECODE_DEPTH = 64;
const EVEN_HEX_RE = /^[0-9a-fA-F]+$/;

export interface PackedX3dhHeader {
  ik: Uint8Array;
  ek: Uint8Array;
  opk?: number | string | null;
  pq?: Uint8Array;
}

export interface PackedCipherEnvelope {
  v: number;
  ct: Uint8Array;
  iv: Uint8Array;
  sct?: Uint8Array;
  siv?: Uint8Array;
  dh?: Uint8Array;
  ns?: number;
  pn?: number;
  x?: PackedX3dhHeader;
  extra?: Record<string, unknown>;
}

export interface Gwp3RequestFrame {
  id: string;
  m: string;
  p: Record<string, unknown>;
}

export type DecodedGwp3Frame =
  | { kind: "response"; id: string; result: unknown; error?: string }
  | { kind: "push"; type: string; data: unknown };

class MsgPackWriter {
  private buf: Uint8Array;
  private view: DataView;
  private pos = 0;

  constructor(initialCapacity = 512) {
    this.buf = new Uint8Array(initialCapacity);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(extra: number): void {
    const needed = this.pos + extra;
    if (needed <= this.buf.length) return;
    let nextCap = this.buf.length * 2;
    while (nextCap < needed) {
      nextCap *= 2;
    }
    const next = new Uint8Array(nextCap);
    next.set(this.buf.subarray(0, this.pos), 0);
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  private writeU8(b: number): void {
    this.ensure(1);
    this.buf[this.pos++] = b & 0xff;
  }

  private writeU16(v: number): void {
    this.ensure(2);
    this.view.setUint16(this.pos, v, false);
    this.pos += 2;
  }

  private writeU32(v: number): void {
    this.ensure(4);
    this.view.setUint32(this.pos, v >>> 0, false);
    this.pos += 4;
  }

  private writeU64(v: bigint): void {
    this.ensure(8);
    this.view.setBigUint64(this.pos, v, false);
    this.pos += 8;
  }

  private writeI8(v: number): void {
    this.ensure(1);
    this.view.setInt8(this.pos, v);
    this.pos += 1;
  }

  private writeI16(v: number): void {
    this.ensure(2);
    this.view.setInt16(this.pos, v, false);
    this.pos += 2;
  }

  private writeI32(v: number): void {
    this.ensure(4);
    this.view.setInt32(this.pos, v, false);
    this.pos += 4;
  }

  private writeI64(v: bigint): void {
    this.ensure(8);
    this.view.setBigInt64(this.pos, v, false);
    this.pos += 8;
  }

  private writeF64(v: number): void {
    this.ensure(9);
    this.buf[this.pos++] = 0xcb;
    this.view.setFloat64(this.pos, v, false);
    this.pos += 8;
  }

  private writeBytesRaw(bytes: Uint8Array): void {
    this.ensure(bytes.length);
    this.buf.set(bytes, this.pos);
    this.pos += bytes.length;
  }

  private writeString(str: string): void {
    const utf8 = textEncoder.encode(str);
    const len = utf8.length;
    if (len <= 31) {
      this.writeU8(0xa0 | len);
    } else if (len <= 0xff) {
      this.writeU8(0xd9);
      this.writeU8(len);
    } else if (len <= 0xffff) {
      this.writeU8(0xda);
      this.writeU16(len);
    } else {
      this.writeU8(0xdb);
      this.writeU32(len);
    }
    this.writeBytesRaw(utf8);
  }

  private writeBin(bytes: Uint8Array): void {
    const len = bytes.length;
    if (len <= 0xff) {
      this.writeU8(0xc4);
      this.writeU8(len);
    } else if (len <= 0xffff) {
      this.writeU8(0xc5);
      this.writeU16(len);
    } else {
      this.writeU8(0xc6);
      this.writeU32(len);
    }
    this.writeBytesRaw(bytes);
  }

  private writeIntNumber(n: number): void {
    if (n >= 0) {
      if (n <= 0x7f) {
        this.writeU8(n);
      } else if (n <= 0xff) {
        this.writeU8(0xcc);
        this.writeU8(n);
      } else if (n <= 0xffff) {
        this.writeU8(0xcd);
        this.writeU16(n);
      } else if (n <= 0xffffffff) {
        this.writeU8(0xce);
        this.writeU32(n);
      } else if (n <= Number.MAX_SAFE_INTEGER) {
        this.writeU8(0xcf);
        this.writeU64(BigInt(n));
      } else {
        this.writeF64(n);
      }
      return;
    }

    if (n >= -32) {
      this.writeU8(n & 0xff);
    } else if (n >= -128) {
      this.writeU8(0xd0);
      this.writeI8(n);
    } else if (n >= -32768) {
      this.writeU8(0xd1);
      this.writeI16(n);
    } else if (n >= -2147483648) {
      this.writeU8(0xd2);
      this.writeI32(n);
    } else if (n >= Number.MIN_SAFE_INTEGER) {
      this.writeU8(0xd3);
      this.writeI64(BigInt(n));
    } else {
      this.writeF64(n);
    }
  }

  private writeBigInt(v: bigint): void {
    if (v >= 0n) {
      if (v <= 0x7fn) {
        this.writeU8(Number(v));
      } else if (v <= 0xffn) {
        this.writeU8(0xcc);
        this.writeU8(Number(v));
      } else if (v <= 0xffffn) {
        this.writeU8(0xcd);
        this.writeU16(Number(v));
      } else if (v <= 0xffffffffn) {
        this.writeU8(0xce);
        this.writeU32(Number(v));
      } else if (v <= 0xffffffffffffffffn) {
        this.writeU8(0xcf);
        this.writeU64(v);
      } else {
        throw new RangeError("[GWP3 MsgPack] bigint exceeds uint64 range");
      }
      return;
    }

    if (v >= -32n) {
      this.writeU8(Number(v) & 0xff);
    } else if (v >= -128n) {
      this.writeU8(0xd0);
      this.writeI8(Number(v));
    } else if (v >= -32768n) {
      this.writeU8(0xd1);
      this.writeI16(Number(v));
    } else if (v >= -2147483648n) {
      this.writeU8(0xd2);
      this.writeI32(Number(v));
    } else if (v >= -0x8000000000000000n) {
      this.writeU8(0xd3);
      this.writeI64(v);
    } else {
      throw new RangeError("[GWP3 MsgPack] bigint exceeds int64 range");
    }
  }

  private writeMapHeader(len: number): void {
    if (len <= 15) {
      this.writeU8(0x80 | len);
    } else if (len <= 0xffff) {
      this.writeU8(0xde);
      this.writeU16(len);
    } else {
      this.writeU8(0xdf);
      this.writeU32(len);
    }
  }

  private writeArrayHeader(len: number): void {
    if (len <= 15) {
      this.writeU8(0x90 | len);
    } else if (len <= 0xffff) {
      this.writeU8(0xdc);
      this.writeU16(len);
    } else {
      this.writeU8(0xdd);
      this.writeU32(len);
    }
  }

  encode(value: unknown, depth = 0): void {
    if (depth > MAX_DECODE_DEPTH) {
      throw new Error("[GWP3 MsgPack] Max encoding depth exceeded");
    }
    if (value === null || value === undefined) {
      this.writeU8(0xc0);
      return;
    }
    if (typeof value === "boolean") {
      this.writeU8(value ? 0xc3 : 0xc2);
      return;
    }
    if (typeof value === "number") {
      if (Number.isInteger(value)) {
        this.writeIntNumber(value);
      } else {
        this.writeF64(value);
      }
      return;
    }
    if (typeof value === "bigint") {
      this.writeBigInt(value);
      return;
    }
    if (typeof value === "string") {
      this.writeString(value);
      return;
    }
    if (value instanceof Uint8Array) {
      this.writeBin(value);
      return;
    }
    if (value instanceof ArrayBuffer) {
      this.writeBin(new Uint8Array(value));
      return;
    }
    if (ArrayBuffer.isView(value)) {
      this.writeBin(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
      return;
    }
    if (value instanceof Date) {
      this.writeString(value.toISOString());
      return;
    }
    if (Array.isArray(value)) {
      this.writeArrayHeader(value.length);
      for (let i = 0; i < value.length; i++) {
        this.encode(value[i], depth + 1);
      }
      return;
    }
    if (value instanceof Map) {
      const entries: Array<[unknown, unknown]> = [];
      for (const [k, v] of value.entries()) {
        if (v !== undefined) entries.push([k, v]);
      }
      this.writeMapHeader(entries.length);
      for (let i = 0; i < entries.length; i++) {
        this.encode(entries[i][0], depth + 1);
        this.encode(entries[i][1], depth + 1);
      }
      return;
    }
    if (typeof value === "object") {
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj);
      const definedKeys: string[] = [];
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (obj[k] !== undefined) {
          definedKeys.push(k);
        }
      }
      this.writeMapHeader(definedKeys.length);
      for (let i = 0; i < definedKeys.length; i++) {
        const k = definedKeys[i];
        this.writeString(k);
        this.encode(obj[k], depth + 1);
      }
      return;
    }

    throw new TypeError(`[GWP3 MsgPack] Unsupported value type: ${typeof value}`);
  }

  finish(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

class MsgPackReader {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  public pos = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private requireBytes(count: number): void {
    if (this.pos + count > this.bytes.length) {
      throw new Error(`[GWP3 MsgPack] Truncated input at offset ${this.pos} (need ${count} bytes)`);
    }
  }

  private readU8(): number {
    this.requireBytes(1);
    return this.bytes[this.pos++];
  }

  private readU16(): number {
    this.requireBytes(2);
    const val = this.view.getUint16(this.pos, false);
    this.pos += 2;
    return val;
  }

  private readU32(): number {
    this.requireBytes(4);
    const val = this.view.getUint32(this.pos, false);
    this.pos += 4;
    return val;
  }

  private readI8(): number {
    this.requireBytes(1);
    const val = this.view.getInt8(this.pos);
    this.pos += 1;
    return val;
  }

  private readI16(): number {
    this.requireBytes(2);
    const val = this.view.getInt16(this.pos, false);
    this.pos += 2;
    return val;
  }

  private readI32(): number {
    this.requireBytes(4);
    const val = this.view.getInt32(this.pos, false);
    this.pos += 4;
    return val;
  }

  private readString(len: number): string {
    this.requireBytes(len);
    const slice = this.bytes.subarray(this.pos, this.pos + len);
    this.pos += len;
    return textDecoder.decode(slice);
  }

  private readBin(len: number): Uint8Array {
    this.requireBytes(len);
    const out = this.bytes.slice(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }

  private readArray(len: number, depth: number): unknown[] {
    const out = new Array<unknown>(len);
    for (let i = 0; i < len; i++) {
      out[i] = this.decode(depth + 1);
    }
    return out;
  }

  private readMap(len: number, depth: number): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < len; i++) {
      const rawKey = this.decode(depth + 1);
      const key = typeof rawKey === "string" ? rawKey : String(rawKey);
      const val = this.decode(depth + 1);
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        Object.defineProperty(out, key, {
          value: val,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      } else {
        out[key] = val;
      }
    }
    return out;
  }

  decode(depth = 0): unknown {
    if (depth > MAX_DECODE_DEPTH) {
      throw new Error("[GWP3 MsgPack] Max decoding depth exceeded");
    }
    const b = this.readU8();

    if (b <= 0x7f) return b;
    if (b >= 0xe0) return b - 256;
    if (b >= 0x80 && b <= 0x8f) return this.readMap(b & 0x0f, depth);
    if (b >= 0x90 && b <= 0x9f) return this.readArray(b & 0x0f, depth);
    if (b >= 0xa0 && b <= 0xbf) return this.readString(b & 0x1f);

    switch (b) {
      case 0xc0:
        return null;
      case 0xc1:
        throw new Error("[GWP3 MsgPack] Encountered reserved 0xc1 byte");
      case 0xc2:
        return false;
      case 0xc3:
        return true;
      case 0xc4:
        return this.readBin(this.readU8());
      case 0xc5:
        return this.readBin(this.readU16());
      case 0xc6:
        return this.readBin(this.readU32());
      case 0xc7: {
        const len = this.readU8();
        const extType = this.readI8();
        return { _extType: extType, data: this.readBin(len) };
      }
      case 0xc8: {
        const len = this.readU16();
        const extType = this.readI8();
        return { _extType: extType, data: this.readBin(len) };
      }
      case 0xc9: {
        const len = this.readU32();
        const extType = this.readI8();
        return { _extType: extType, data: this.readBin(len) };
      }
      case 0xca: {
        this.requireBytes(4);
        const val = this.view.getFloat32(this.pos, false);
        this.pos += 4;
        return val;
      }
      case 0xcb: {
        this.requireBytes(8);
        const val = this.view.getFloat64(this.pos, false);
        this.pos += 8;
        return val;
      }
      case 0xcc:
        return this.readU8();
      case 0xcd:
        return this.readU16();
      case 0xce:
        return this.readU32();
      case 0xcf: {
        this.requireBytes(8);
        const big = this.view.getBigUint64(this.pos, false);
        this.pos += 8;
        return big <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(big) : big;
      }
      case 0xd0:
        return this.readI8();
      case 0xd1:
        return this.readI16();
      case 0xd2:
        return this.readI32();
      case 0xd3: {
        this.requireBytes(8);
        const big = this.view.getBigInt64(this.pos, false);
        this.pos += 8;
        return big >= BigInt(Number.MIN_SAFE_INTEGER) && big <= BigInt(Number.MAX_SAFE_INTEGER)
          ? Number(big)
          : big;
      }
      case 0xd4:
      case 0xd5:
      case 0xd6:
      case 0xd7:
      case 0xd8: {
        const len = 1 << (b - 0xd4);
        const extType = this.readI8();
        return { _extType: extType, data: this.readBin(len) };
      }
      case 0xd9:
        return this.readString(this.readU8());
      case 0xda:
        return this.readString(this.readU16());
      case 0xdb:
        return this.readString(this.readU32());
      case 0xdc:
        return this.readArray(this.readU16(), depth);
      case 0xdd:
        return this.readArray(this.readU32(), depth);
      case 0xde:
        return this.readMap(this.readU16(), depth);
      case 0xdf:
        return this.readMap(this.readU32(), depth);
      default:
        throw new Error(`[GWP3 MsgPack] Unknown format byte 0x${b.toString(16)}`);
    }
  }
}

export function encodeMsgPack(value: unknown): Uint8Array {
  const writer = new MsgPackWriter();
  writer.encode(value);
  return writer.finish();
}

export function decodeMsgPack(input: Uint8Array | ArrayBuffer): unknown {
  let bytes: Uint8Array;
  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array((input as ArrayBufferView).buffer, (input as ArrayBufferView).byteOffset, (input as ArrayBufferView).byteLength);
  } else {
    throw new TypeError("[GWP3 MsgPack] Expected Uint8Array or ArrayBuffer");
  }
  if (bytes.length === 0) {
    throw new Error("[GWP3 MsgPack] Empty buffer");
  }
  const reader = new MsgPackReader(bytes);
  const result = reader.decode();
  if (reader.pos !== bytes.length) {
    throw new Error(`[GWP3 MsgPack] Trailing bytes at offset ${reader.pos}/${bytes.length}`);
  }
  return result;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val) && !(val instanceof Uint8Array);
}

function isEvenHex(val: unknown): val is string {
  return typeof val === "string" && val.length > 0 && (val.length & 1) === 0 && EVEN_HEX_RE.test(val);
}

function toBytes(val: unknown): Uint8Array {
  if (val instanceof Uint8Array) return val;
  if (val instanceof ArrayBuffer) return new Uint8Array(val);
  if (ArrayBuffer.isView(val)) return new Uint8Array(val.buffer, val.byteOffset, val.byteLength);
  if (Array.isArray(val)) return Uint8Array.from(val as number[]);
  throw new TypeError("[GWP3 Codec] Expected binary byte field");
}

const KNOWN_ENVELOPE_KEYS = new Set([
  "v",
  "ciphertextHex",
  "ivHex",
  "selfCiphertextHex",
  "selfIvHex",
  "dhLocalPubHex",
  "dhPubHex",
  "ns",
  "pn",
  "x3dh",
]);

const KNOWN_X3DH_KEYS = new Set([
  "ikAPubHex",
  "ikaPubHex",
  "ikAPub",
  "ik_a_pub_hex",
  "ekAPubHex",
  "ekapubHex",
  "ekAPub",
  "ek_a_pub_hex",
  "opkId",
  "opkid",
  "pqKemCiphertextHex",
  "pq_kem_ciphertext_hex",
]);

/**
 * Locked Spec A: packs a valid v2/v3 CipherEnvelope JSON string (or object)
 * into raw binary MsgPack `Uint8Array` fields (`_ce`).
 * Returns null if the input is not a valid CipherEnvelope so plain/legacy texts pass verbatim.
 */
export function packCipherEnvelope(textOrObj: string | Record<string, unknown>): PackedCipherEnvelope | null {
  let obj: unknown = textOrObj;
  if (typeof textOrObj === "string") {
    const trimmed = textOrObj.trim();
    if (!trimmed.startsWith("{")) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!isPlainObject(obj)) return null;

  const v = obj.v;
  if (v !== 2 && v !== 3) return null;
  if (!isEvenHex(obj.ciphertextHex) || !isEvenHex(obj.ivHex)) return null;

  const packed: PackedCipherEnvelope = {
    v,
    ct: hexToBytes(obj.ciphertextHex),
    iv: hexToBytes(obj.ivHex),
  };

  const extra: Record<string, unknown> = {};

  if (obj.selfCiphertextHex !== undefined) {
    if (isEvenHex(obj.selfCiphertextHex)) {
      packed.sct = hexToBytes(obj.selfCiphertextHex);
    } else if (obj.selfCiphertextHex !== "") {
      extra.selfCiphertextHex = obj.selfCiphertextHex;
    }
  }

  if (obj.selfIvHex !== undefined) {
    if (isEvenHex(obj.selfIvHex)) {
      packed.siv = hexToBytes(obj.selfIvHex);
    } else if (obj.selfIvHex !== "") {
      extra.selfIvHex = obj.selfIvHex;
    }
  }

  // Canonical DH field in e2ee.ts is dhLocalPubHex (fallback dhPubHex per Spec A #56)
  const rawDh = obj.dhLocalPubHex !== undefined ? obj.dhLocalPubHex : obj.dhPubHex;
  if (rawDh !== undefined) {
    if (isEvenHex(rawDh)) {
      packed.dh = hexToBytes(rawDh);
      if (obj.dhLocalPubHex !== undefined && obj.dhPubHex !== undefined && obj.dhPubHex !== obj.dhLocalPubHex) {
        extra.dhPubHex = obj.dhPubHex;
      }
    } else if (rawDh !== "") {
      if (obj.dhLocalPubHex !== undefined) extra.dhLocalPubHex = obj.dhLocalPubHex;
      if (obj.dhPubHex !== undefined) extra.dhPubHex = obj.dhPubHex;
    }
  }

  if (obj.ns !== undefined) {
    if (typeof obj.ns === "number" && Number.isInteger(obj.ns) && obj.ns >= 0) {
      packed.ns = obj.ns;
    } else {
      extra.ns = obj.ns;
    }
  }

  if (obj.pn !== undefined) {
    if (typeof obj.pn === "number" && Number.isInteger(obj.pn) && obj.pn >= 0) {
      packed.pn = obj.pn;
    } else {
      extra.pn = obj.pn;
    }
  }

  if (obj.x3dh !== undefined) {
    if (isPlainObject(obj.x3dh)) {
      const x = obj.x3dh;
      const ikHex = x.ikAPubHex ?? x.ikaPubHex ?? x.ikAPub ?? x.ik_a_pub_hex;
      const ekHex = x.ekAPubHex ?? x.ekapubHex ?? x.ekAPub ?? x.ek_a_pub_hex;
      if (isEvenHex(ikHex) && isEvenHex(ekHex)) {
        const packedX: PackedX3dhHeader = {
          ik: hexToBytes(ikHex),
          ek: hexToBytes(ekHex),
        };
        const opk = x.opkId !== undefined ? x.opkId : x.opkid;
        if (opk !== undefined) {
          packedX.opk = opk as number | string | null;
        }
        const pqHex = x.pqKemCiphertextHex ?? x.pq_kem_ciphertext_hex;
        if (isEvenHex(pqHex)) {
          packedX.pq = hexToBytes(pqHex);
        } else if (pqHex !== undefined && pqHex !== "") {
          extra._x3dhExtra = { ...(extra._x3dhExtra as Record<string, unknown> || {}), pqKemCiphertextHex: pqHex };
        }
        for (const xKey of Object.keys(x)) {
          if (!KNOWN_X3DH_KEYS.has(xKey) && x[xKey] !== undefined) {
            if (!extra._x3dhExtra) extra._x3dhExtra = {};
            (extra._x3dhExtra as Record<string, unknown>)[xKey] = x[xKey];
          }
        }
        packed.x = packedX;
      } else {
        extra.x3dh = obj.x3dh;
      }
    } else {
      extra.x3dh = obj.x3dh;
    }
  }

  for (const key of Object.keys(obj)) {
    if (!KNOWN_ENVELOPE_KEYS.has(key) && obj[key] !== undefined) {
      extra[key] = obj[key];
    }
  }

  if (Object.keys(extra).length > 0) {
    packed.extra = extra;
  }

  return packed;
}

/**
 * Locked Spec A: unpacks binary `_ce` map back into canonical JSON CipherEnvelope string,
 * reconstructing `dhLocalPubHex` and ALL 5 AGENTS.md §12.1 Dual-Casing X3DH keys.
 */
export function unpackCipherEnvelope(packed: PackedCipherEnvelope | Record<string, unknown>): string {
  if (!isPlainObject(packed)) {
    throw new TypeError("[GWP3 Codec] Invalid packed _ce envelope");
  }
  const p = packed as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  let x3dhExtra: Record<string, unknown> | undefined;
  if (isPlainObject(p.extra)) {
    for (const [k, val] of Object.entries(p.extra)) {
      if (k === "_x3dhExtra" && isPlainObject(val)) {
        x3dhExtra = val;
      } else {
        out[k] = val;
      }
    }
  }

  out.v = p.v;
  out.ciphertextHex = bytesToHex(toBytes(p.ct));
  out.ivHex = bytesToHex(toBytes(p.iv));

  if (p.sct !== undefined && p.sct !== null) {
    out.selfCiphertextHex = bytesToHex(toBytes(p.sct));
  }
  if (p.siv !== undefined && p.siv !== null) {
    out.selfIvHex = bytesToHex(toBytes(p.siv));
  }
  if (p.dh !== undefined && p.dh !== null) {
    out.dhLocalPubHex = bytesToHex(toBytes(p.dh));
  }
  if (p.ns !== undefined && p.ns !== null) {
    out.ns = p.ns;
  }
  if (p.pn !== undefined && p.pn !== null) {
    out.pn = p.pn;
  }

  if (isPlainObject(p.x)) {
    const px = p.x;
    const ikHex = bytesToHex(toBytes(px.ik));
    const ekHex = bytesToHex(toBytes(px.ek));
    const x3dh: Record<string, unknown> = {
      ikAPubHex: ikHex,
      ikaPubHex: ikHex,
      ikAPub: ikHex,
      ekAPubHex: ekHex,
      ekAPub: ekHex,
    };
    if (px.opk !== undefined) {
      x3dh.opkId = px.opk;
    }
    if (px.pq !== undefined && px.pq !== null) {
      x3dh.pqKemCiphertextHex = bytesToHex(toBytes(px.pq));
    }
    if (x3dhExtra) {
      Object.assign(x3dh, x3dhExtra);
    }
    out.x3dh = x3dh;
  }

  return JSON.stringify(out);
}

function packTextFieldInPlace(target: Record<string, unknown>): void {
  if (typeof target.text !== "string") return;
  const packed = packCipherEnvelope(target.text);
  if (packed) {
    target._ce = packed;
    delete target.text;
  }
}

function unpackCeFieldInPlace(target: Record<string, unknown>): void {
  if (isPlainObject(target._ce) && typeof target.text !== "string") {
    target.text = unpackCipherEnvelope(target._ce);
    delete target._ce;
  }
}

export function unpackIncomingDataCe(data: Record<string, unknown>): Record<string, unknown> {
  unpackCeFieldInPlace(data);
  if (isPlainObject(data.message)) {
    unpackCeFieldInPlace(data.message);
  }
  if (Array.isArray(data.messages)) {
    for (const item of data.messages) {
      if (isPlainObject(item)) unpackCeFieldInPlace(item);
    }
  }
  if (Array.isArray(data.updates)) {
    for (const upd of data.updates) {
      if (isPlainObject(upd)) unpackIncomingDataCe(upd);
    }
  }
  return data;
}

export function encodeGwp3Request(
  id: string,
  method: string,
  params?: Record<string, unknown>
): Uint8Array {
  const clonedParams: Record<string, unknown> = params ? { ...params } : {};
  if (method === "send_message") {
    packTextFieldInPlace(clonedParams);
  }
  const frame: Gwp3RequestFrame = {
    id,
    m: method,
    p: clonedParams,
  };
  return encodeMsgPack(frame);
}

export function encodeGwp3Push(type: string, data: Record<string, unknown>): Uint8Array {
  const clonedData: Record<string, unknown> = { ...data };
  packTextFieldInPlace(clonedData);
  if (isPlainObject(clonedData.message)) {
    clonedData.message = { ...clonedData.message };
    packTextFieldInPlace(clonedData.message as Record<string, unknown>);
  }
  return encodeMsgPack({ t: type, d: clonedData });
}

export function decodeGwp3Frame(raw: Uint8Array | ArrayBuffer): DecodedGwp3Frame {
  const decoded = decodeMsgPack(raw);
  if (!isPlainObject(decoded)) {
    throw new Error("[GWP3 Codec] Decoded frame is not a map");
  }

  if (typeof decoded.id === "string" || "r" in decoded || "e" in decoded) {
    const result = isPlainObject(decoded.r) ? unpackIncomingDataCe({ ...decoded.r }) : decoded.r;
    return {
      kind: "response",
      id: String(decoded.id ?? ""),
      result,
      error: decoded.e !== undefined && decoded.e !== null ? String(decoded.e) : undefined,
    };
  }

  if (typeof decoded.t === "string") {
    const data = isPlainObject(decoded.d) ? unpackIncomingDataCe({ ...decoded.d }) : decoded.d;
    return {
      kind: "push",
      type: decoded.t,
      data,
    };
  }

  throw new Error("[GWP3 Codec] Unrecognized GWP/3.0 MsgPack frame structure");
}
