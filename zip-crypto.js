// Tạo và giải nén file ZIP có mật khẩu (hỗ trợ ZipCrypto & WinZip AES-128/192/256 + Deflate/Store)
// Không dùng thư viện ngoài, chạy trực tiếp bằng Web Crypto API & DecompressionStream/CompressionStream.

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

class ZipCryptoState {
  constructor(passwordBytes) {
    this.keys = new Uint32Array([0x12345678, 0x23456789, 0x34567890]);
    for (let i = 0; i < passwordBytes.length; i++) {
      this.updateKeys(passwordBytes[i]);
    }
  }

  updateKeys(byteVal) {
    this.keys[0] = CRC32_TABLE[(this.keys[0] ^ byteVal) & 0xff] ^ (this.keys[0] >>> 8);
    this.keys[1] = (this.keys[1] + (this.keys[0] & 0xff)) >>> 0;
    this.keys[1] = (Math.imul(this.keys[1], 134775813) + 1) >>> 0;
    this.keys[2] = CRC32_TABLE[(this.keys[2] ^ (this.keys[1] >>> 24)) & 0xff] ^ (this.keys[2] >>> 8);
  }

  decryptByte() {
    const temp = (this.keys[2] | 2) >>> 0;
    return ((Math.imul(temp, temp ^ 1) >>> 8) & 0xff) >>> 0;
  }

  decryptBytes(cipherBytes) {
    const out = new Uint8Array(cipherBytes.length);
    for (let i = 0; i < cipherBytes.length; i++) {
      const c = cipherBytes[i] ^ this.decryptByte();
      this.updateKeys(c);
      out[i] = c;
    }
    return out;
  }

  encryptBytes(plainBytes) {
    const out = new Uint8Array(plainBytes.length);
    for (let i = 0; i < plainBytes.length; i++) {
      const p = plainBytes[i];
      const c = p ^ this.decryptByte();
      this.updateKeys(p);
      out[i] = c;
    }
    return out;
  }
}

async function inflateRaw(compressedBytes) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("Trình duyệt không hỗ trợ DecompressionStream để giải nén Deflate.");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  writer.write(compressedBytes);
  writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

async function decryptWinZipAes(encryptedPayload, password, aesStrengthByte) {
  const keyLenMap = { 1: 16, 2: 24, 3: 32 };
  const keyLen = keyLenMap[aesStrengthByte];
  if (!keyLen) {
    throw new Error("Định dạng mã hóa AES trong tệp ZIP không được hỗ trợ.");
  }

  const saltLen = keyLen / 2;
  const headerLen = saltLen + 2;
  const macLen = 10;
  if (encryptedPayload.length < headerLen + macLen) {
    throw new Error("Dữ liệu mã hóa AES trong tệp ZIP bị lỗi hoặc thiếu.");
  }

  const salt = encryptedPayload.subarray(0, saltLen);
  const pwVerifier = encryptedPayload.subarray(saltLen, headerLen);
  const cipherText = encryptedPayload.subarray(headerLen, encryptedPayload.length - macLen);
  const storedMac = encryptedPayload.subarray(encryptedPayload.length - macLen);

  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const totalBits = (keyLen * 2 + 2) * 8;
  const derivedBuffer = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: 1000,
      hash: "SHA-1"
    },
    baseKey,
    totalBits
  );

  const derived = new Uint8Array(derivedBuffer);
  const aesKeyBytes = derived.subarray(0, keyLen);
  const hmacKeyBytes = derived.subarray(keyLen, keyLen * 2);
  const derivedVerifier = derived.subarray(keyLen * 2, keyLen * 2 + 2);

  if (derivedVerifier[0] !== pwVerifier[0] || derivedVerifier[1] !== pwVerifier[1]) {
    throw new Error("Mật khẩu file ZIP không chính xác.");
  }

  const hmacKey = await crypto.subtle.importKey(
    "raw",
    hmacKeyBytes,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const macFull = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, cipherText));
  for (let i = 0; i < 10; i++) {
    if (macFull[i] !== storedMac[i]) {
      throw new Error("Xác thực mật khẩu / dữ liệu AES thất bại.");
    }
  }

  const aesKey = await crypto.subtle.importKey(
    "raw",
    aesKeyBytes,
    { name: "AES-CTR" },
    false,
    ["decrypt"]
  );

  // WinZip AES-CTR sử dụng little-endian counter bắt đầu từ 1 ở 8 byte đầu
  const plain = new Uint8Array(cipherText.length);
  const blockSize = 16;
  const totalBlocks = Math.ceil(cipherText.length / blockSize);

  for (let blockIdx = 0; blockIdx < totalBlocks; blockIdx++) {
    const iv = new Uint8Array(16);
    let counter = BigInt(blockIdx + 1);
    for (let b = 0; b < 8; b++) {
      iv[b] = Number(counter & 0xffn);
      counter >>= 8n;
    }
    const start = blockIdx * blockSize;
    const end = Math.min(start + blockSize, cipherText.length);
    const slice = cipherText.subarray(start, end);
    const decChunk = new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-CTR", counter: iv, length: 64 }, aesKey, slice)
    );
    plain.set(decChunk, start);
  }

  return plain;
}

function parseAesExtraField(extraBytes) {
  let offset = 0;
  while (offset + 4 <= extraBytes.length) {
    const headerId = extraBytes[offset] | (extraBytes[offset + 1] << 8);
    const dataSize = extraBytes[offset + 2] | (extraBytes[offset + 3] << 8);
    if (headerId === 0x9901 && offset + 4 + dataSize <= extraBytes.length) {
      const strength = extraBytes[offset + 8];
      const realMethod = extraBytes[offset + 9] | (extraBytes[offset + 10] << 8);
      return { strength, realMethod };
    }
    offset += 4 + dataSize;
  }
  return null;
}

export function inspectZipEntries(zipBuffer) {
  const bytes = new Uint8Array(zipBuffer);
  const view = new DataView(zipBuffer);

  // Tìm End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Tệp không phải định dạng ZIP hợp lệ.");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const entries = [];
  const dec = new TextDecoder("utf-8", { fatal: false });
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error("Cấu trúc Central Directory của tệp ZIP bị hỏng.");
    }

    const flags = view.getUint16(ptr + 8, true);
    const method = view.getUint16(ptr + 10, true);
    const modTime = view.getUint16(ptr + 12, true);
    const modDate = view.getUint16(ptr + 14, true);
    const crc = view.getUint32(ptr + 16, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const uncompressedSize = view.getUint32(ptr + 24, true);
    const fileNameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + fileNameLen));
    const cdExtra = bytes.subarray(ptr + 46 + fileNameLen, ptr + 46 + fileNameLen + extraLen);
    const aesInfo = method === 99 ? parseAesExtraField(cdExtra) : null;

    entries.push({
      fileName,
      encrypted: (flags & 0x0001) !== 0,
      hasDataDescriptor: (flags & 0x0008) !== 0,
      method,
      modTime,
      modDate,
      crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      aesInfo
    });

    ptr += 46 + fileNameLen + extraLen + commentLen;
  }

  return entries;
}

export async function extractZipEntryText(zipBuffer, entry, password = "") {
  const bytes = new Uint8Array(zipBuffer);
  const view = new DataView(zipBuffer);
  const lh = entry.localHeaderOffset;

  if (lh + 30 > bytes.length || view.getUint32(lh, true) !== 0x04034b50) {
    throw new Error("Local File Header của tệp ZIP không hợp lệ.");
  }

  const localNameLen = view.getUint16(lh + 26, true);
  const localExtraLen = view.getUint16(lh + 28, true);
  const localExtra = bytes.subarray(lh + 30 + localNameLen, lh + 30 + localNameLen + localExtraLen);
  const dataStart = lh + 30 + localNameLen + localExtraLen;
  const payload = bytes.subarray(dataStart, dataStart + entry.compressedSize);

  let rawCompressed = payload;
  let actualMethod = entry.method;

  if (entry.encrypted) {
    if (!password) {
      throw new Error("Tệp ZIP có mật khẩu. Vui lòng nhập mật khẩu để mở.");
    }

    if (entry.method === 99) {
      const aesMeta = entry.aesInfo || parseAesExtraField(localExtra);
      if (!aesMeta) {
        throw new Error("Không tìm thấy thông tin giải mã AES trong tệp ZIP.");
      }
      rawCompressed = await decryptWinZipAes(payload, password, aesMeta.strength);
      actualMethod = aesMeta.realMethod;
    } else {
      const enc = new TextEncoder();
      const cryptoState = new ZipCryptoState(enc.encode(password));
      const decHeader = cryptoState.decryptBytes(payload.subarray(0, 12));
      const expectedCheck = entry.hasDataDescriptor
        ? (entry.modTime >>> 8) & 0xff
        : (entry.crc >>> 24) & 0xff;

      if (decHeader[11] !== expectedCheck) {
        throw new Error("Mật khẩu file ZIP không chính xác.");
      }
      rawCompressed = cryptoState.decryptBytes(payload.subarray(12));
    }
  }

  let plainBytes;
  if (actualMethod === 0) {
    plainBytes = rawCompressed;
  } else if (actualMethod === 8) {
    plainBytes = await inflateRaw(rawCompressed);
  } else {
    throw new Error(`Phương thức nén ZIP (${actualMethod}) chưa được hỗ trợ.`);
  }

  if (entry.method !== 99 && entry.crc !== 0 && crc32(plainBytes) !== entry.crc) {
    throw new Error("Mật khẩu không đúng hoặc dữ liệu sau giải nén bị lỗi CRC.");
  }

  return new TextDecoder("utf-8", { fatal: false }).decode(plainBytes);
}

export function createEncryptedTokenZip({ tokenText, password = "", innerFileName = "token.txt" }) {
  const enc = new TextEncoder();
  const nameBytes = enc.encode(innerFileName);
  const plainBytes = enc.encode(tokenText);
  const fileCrc = crc32(plainBytes);

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((Math.floor(now.getSeconds() / 2)) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const usePassword = Boolean(password && password.length > 0);
  const flags = usePassword ? 0x0801 : 0x0800; // bit 0 = encrypted, bit 11 = UTF-8 filename

  let payloadBytes;
  if (usePassword) {
    const zc = new ZipCryptoState(enc.encode(password));
    const header = new Uint8Array(12);
    crypto.getRandomValues(header);
    header[11] = (fileCrc >>> 24) & 0xff;
    const encHeader = zc.encryptBytes(header);
    const encData = zc.encryptBytes(plainBytes);
    payloadBytes = new Uint8Array(12 + encData.length);
    payloadBytes.set(encHeader, 0);
    payloadBytes.set(encData, 12);
  } else {
    payloadBytes = plainBytes;
  }

  const localHeaderSize = 30 + nameBytes.length;
  const centralHeaderSize = 46 + nameBytes.length;
  const eocdSize = 22;
  const totalSize = localHeaderSize + payloadBytes.length + centralHeaderSize + eocdSize;

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  let pos = 0;

  // Local File Header
  view.setUint32(pos, 0x04034b50, true);
  view.setUint16(pos + 4, 20, true);
  view.setUint16(pos + 6, flags, true);
  view.setUint16(pos + 8, 0, true); // STORE
  view.setUint16(pos + 10, dosTime, true);
  view.setUint16(pos + 12, dosDate, true);
  view.setUint32(pos + 14, fileCrc, true);
  view.setUint32(pos + 18, payloadBytes.length, true);
  view.setUint32(pos + 22, plainBytes.length, true);
  view.setUint16(pos + 26, nameBytes.length, true);
  view.setUint16(pos + 28, 0, true);
  out.set(nameBytes, pos + 30);
  pos += localHeaderSize;

  // File Payload
  out.set(payloadBytes, pos);
  pos += payloadBytes.length;

  // Central Directory Header
  const cdOffset = pos;
  view.setUint32(pos, 0x02014b50, true);
  view.setUint16(pos + 4, 20, true);
  view.setUint16(pos + 6, 20, true);
  view.setUint16(pos + 8, flags, true);
  view.setUint16(pos + 10, 0, true);
  view.setUint16(pos + 12, dosTime, true);
  view.setUint16(pos + 14, dosDate, true);
  view.setUint32(pos + 16, fileCrc, true);
  view.setUint32(pos + 20, payloadBytes.length, true);
  view.setUint32(pos + 24, plainBytes.length, true);
  view.setUint16(pos + 28, nameBytes.length, true);
  view.setUint16(pos + 30, 0, true);
  view.setUint16(pos + 32, 0, true);
  view.setUint16(pos + 34, 0, true);
  view.setUint16(pos + 36, 0, true);
  view.setUint32(pos + 38, 0, true);
  view.setUint32(pos + 42, 0, true);
  out.set(nameBytes, pos + 46);
  pos += centralHeaderSize;

  // End of Central Directory
  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, 1, true);
  view.setUint16(pos + 10, 1, true);
  view.setUint32(pos + 12, centralHeaderSize, true);
  view.setUint32(pos + 16, cdOffset, true);
  view.setUint16(pos + 20, 0, true);

  return new Blob([out], { type: "application/zip" });
}
