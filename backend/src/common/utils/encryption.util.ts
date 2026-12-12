import * as crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

/**
 * Derives a 32-byte AES-256 key from either a 64-character hex string or a >= 32-character secret.
 */
export function deriveAes256Key(secret: string): Buffer {
  const trimmed = secret.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  if (trimmed.length < 32) {
    throw new Error('ENCRYPTION_KEY must be a 64-character hex key or at least 32 characters.');
  }
  return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
}

/**
 * Encrypts sensitive UTF-8 plaintext using AES-256-GCM.
 * Returns `iv:authTag:ciphertext` (base64url segments).
 */
export function encryptAes256Gcm(plaintext: string, secret: string): string {
  const key = deriveAes256Key(secret);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    iv.toString('base64url'),
    authTag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

/**
 * Decrypts and authenticates an `iv:authTag:ciphertext` payload produced by `encryptAes256Gcm`.
 */
export function decryptAes256Gcm(payload: string, secret: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload format.');
  }
  const [ivB64, tagB64, cipherB64] = parts;
  const key = deriveAes256Key(secret);
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const encrypted = Buffer.from(cipherB64, 'base64url');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}
