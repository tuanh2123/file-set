// Mã hóa và giải mã AES-GCM 256-bit với PBKDF2-SHA256 (250,000 iterations)
// Salt: 16 bytes, IV: 12 bytes, Ciphertext: Base64

const PBKDF2_ITERATIONS = 250000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

function bytesToBase64(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64Str) {
  const cleaned = String(base64Str || "").trim();
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesGcmKey(password, saltBytes) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Mã hóa plaintext token bằng mật khẩu két.
 * Trả về object chứa { salt, iv, ciphertext } đều ở dạng Base64.
 */
export async function encryptTokenWithVaultPassword(plainToken, vaultPassword) {
  if (!plainToken || !vaultPassword) {
    throw new Error("Thiếu token hoặc mật khẩu két.");
  }

  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveAesGcmKey(vaultPassword, salt);

  const enc = new TextEncoder();
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    enc.encode(plainToken)
  );

  return {
    alg: "AES-GCM-256",
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer))
  };
}

/**
 * Giải mã payload { salt, iv, ciphertext } (hoặc trường lồng bên trong) bằng mật khẩu két.
 */
export async function decryptTokenWithVaultPassword(encryptedPayload, vaultPassword) {
  if (!vaultPassword) {
    throw new Error("Vui lòng nhập mật khẩu két.");
  }

  const payload = encryptedPayload?.ciphertext
    ? encryptedPayload
    : encryptedPayload?.token?.ciphertext
    ? encryptedPayload.token
    : null;

  if (!payload || !payload.salt || !payload.iv || !payload.ciphertext) {
    throw new Error("Dữ liệu mã hóa thiếu salt, iv hoặc ciphertext.");
  }

  const salt = base64ToBytes(payload.salt);
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.ciphertext);

  if (salt.length !== SALT_BYTES) {
    throw new Error(`Salt phải dài ${SALT_BYTES} bytes.`);
  }
  if (iv.length !== IV_BYTES) {
    throw new Error(`IV phải dài ${IV_BYTES} bytes.`);
  }

  const key = await deriveAesGcmKey(vaultPassword, salt);

  try {
    const plainBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext
    );
    const dec = new TextDecoder();
    return dec.decode(plainBuffer).trim();
  } catch {
    throw new Error("Mật khẩu két không đúng hoặc dữ liệu mã hóa đã bị thay đổi.");
  }
}
