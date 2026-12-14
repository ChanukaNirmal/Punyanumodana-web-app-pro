/**
 * Offline activation handshake shared with the Android build.
 *
 * Request key: PNM-XXXXX-XXXXX-XXXXX-XXXXX
 * Approval:    PNMA1.<URL-safe DER ECDSA signature>
 *
 * The browser only ever holds the public key. The Android Admin app holds
 * the matching private key and signs the same canonical request string.
 */

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const REQUEST_PREFIX = "PNM";
const APPROVAL_PREFIX = "PNMA1.";
const REQUEST_CHECK_DOMAIN = "PNM-REQUEST-CHECK-V1|";
const SIGNING_DOMAIN = "PNM-ACTIVATION-V1|";
const PUBLIC_KEY_B64 =
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEACnnZIXWAdE2nC5jYbhVx/9q/k68Mp1enhkLs9fg506fydhhd/bGzf9EZPoYYlz7jXEzaNYmuHK8TvzcF2Mihg==";

const encoder = new TextEncoder();

function toBytes(value) {
  return value instanceof Uint8Array ? value : new Uint8Array(value);
}

function concatBytes(...parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function base64UrlEncode(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlDecode(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function base64Decode(value) {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function base32Encode(bytes) {
  let buffer = 0;
  let bits = 0;
  let out = "";
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) >>> 0;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(buffer >>> bits) & 31];
    }
  }
  if (bits > 0) {
    out += ALPHABET[(buffer << (5 - bits)) & 31];
  }
  return out;
}

function base32Decode(input) {
  let buffer = 0;
  let bits = 0;
  const out = new Uint8Array(Math.floor((input.length * 5) / 8));
  let index = 0;
  for (const char of input) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) {
      throw new Error("Invalid base32 character");
    }
    buffer = ((buffer << 5) | value) >>> 0;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[index] = (buffer >>> bits) & 0xff;
      index += 1;
    }
  }
  return out.slice(0, index);
}

export function formatRequest(body) {
  let out = REQUEST_PREFIX;
  for (let i = 0; i < body.length; i += 5) {
    out += "-" + body.slice(i, i + 5);
  }
  return out;
}

async function checksum(nonce) {
  const prefix = encoder.encode(REQUEST_CHECK_DOMAIN);
  const digest = await crypto.subtle.digest("SHA-256", concatBytes(prefix, nonce));
  return new Uint8Array(digest).slice(0, 2);
}

export async function createRequestKey() {
  if (!crypto || !crypto.subtle || !crypto.getRandomValues) {
    throw new Error("මෙම බ්‍රවුසරයේ Web Crypto සහාය නැත");
  }
  const nonce = new Uint8Array(10);
  crypto.getRandomValues(nonce);
  const check = await checksum(nonce);
  const packed = concatBytes(nonce, check);
  return formatRequest(base32Encode(packed));
}

export function canonicalRequest(input) {
  if (input == null) return null;
  let raw = String(input).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (raw.startsWith(REQUEST_PREFIX)) raw = raw.slice(REQUEST_PREFIX.length);
  if (raw.length !== 20) return null;
  let packed;
  try {
    packed = base32Decode(raw);
  } catch (error) {
    return null;
  }
  if (packed.length !== 12) return null;
  const nonce = packed.slice(0, 10);
  return checksum(nonce).then((check) => {
    if (packed[10] !== check[0] || packed[11] !== check[1]) return null;
    return formatRequest(raw);
  });
}

export async function isValidRequestKey(input) {
  return (await canonicalRequest(input)) !== null;
}

export function signingPayload(canonical) {
  return SIGNING_DOMAIN + canonical;
}

function readDerLength(bytes, offset) {
  if (offset >= bytes.length) throw new Error("Truncated DER length");
  const first = bytes[offset];
  if (first < 0x80) return { length: first, offset: offset + 1 };
  const count = first & 0x7f;
  if (count === 0 || count > 2) throw new Error("Unsupported DER length");
  let length = 0;
  for (let i = 0; i < count; i += 1) {
    if (offset + 1 + i >= bytes.length) throw new Error("Truncated DER length");
    length = (length << 8) | bytes[offset + 1 + i];
  }
  if (length < 0x80) throw new Error("Non-minimal DER length");
  return { length, offset: offset + 1 + count };
}

function readDerInteger(bytes, offset) {
  if (bytes[offset] !== 0x02) throw new Error("Expected DER INTEGER");
  const parsed = readDerLength(bytes, offset + 1);
  const start = parsed.offset;
  const end = start + parsed.length;
  if (parsed.length === 0 || end > bytes.length) throw new Error("Bad DER INTEGER");
  let value = bytes.slice(start, end);
  if ((value[0] & 0x80) !== 0) throw new Error("Negative DER INTEGER");
  while (value.length > 1 && value[0] === 0) value = value.slice(1);
  if (value.length > 32) throw new Error("ECDSA integer too large");
  const out = new Uint8Array(32);
  out.set(value, 32 - value.length);
  return { value: out, offset: end };
}

/** Android emits DER; Web Crypto verifies the 64-byte P1363 form. */
export function derSignatureToRaw(der) {
  const bytes = toBytes(der);
  if (bytes.length < 8 || bytes[0] !== 0x30) throw new Error("Not an ECDSA DER signature");
  const seq = readDerLength(bytes, 1);
  if (seq.offset + seq.length !== bytes.length) throw new Error("Bad DER sequence");
  const r = readDerInteger(bytes, seq.offset);
  const s = readDerInteger(bytes, r.offset);
  if (s.offset !== bytes.length) throw new Error("Trailing DER data");
  return concatBytes(r.value, s.value);
}

let cachedPublicKey = null;

async function publicKey() {
  if (!cachedPublicKey) {
    const keyBytes = base64Decode(PUBLIC_KEY_B64);
    cachedPublicKey = await crypto.subtle.importKey(
      "spki",
      keyBytes,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"]
    );
  }
  return cachedPublicKey;
}

export async function verifyApproval(canonical, code) {
  if (!canonical || !code) return false;
  const normalized = String(code).trim().replace(/\s+/g, "");
  if (!normalized.startsWith(APPROVAL_PREFIX)) return false;
  try {
    const der = base64UrlDecode(normalized.slice(APPROVAL_PREFIX.length));
    const raw = derSignatureToRaw(der);
    const key = await publicKey();
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      raw,
      encoder.encode(signingPayload(canonical))
    );
  } catch (error) {
    return false;
  }
}

export function isSecureCryptoAvailable() {
  return Boolean(window.isSecureContext && window.crypto && window.crypto.subtle &&
    window.crypto.getRandomValues);
}