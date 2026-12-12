import * as crypto from 'crypto';
import { decryptAes256Gcm, deriveAes256Key, encryptAes256Gcm } from './encryption.util';

describe('encryption.util (AES-256-GCM)', () => {
  const hexKey = crypto.randomBytes(32).toString('hex');
  const passphraseKey = 'p'.repeat(40);

  it('derives a 32-byte key from 64-hex or >= 32-char passphrase and rejects short secrets', () => {
    expect(deriveAes256Key(hexKey)).toHaveLength(32);
    expect(deriveAes256Key(passphraseKey)).toHaveLength(32);
    expect(() => deriveAes256Key('too-short-secret')).toThrow(/at least 32 characters/);
  });

  it('round-trips plaintext with iv:authTag:ciphertext format and detects tampering', () => {
    const sealed = encryptAes256Gcm('482910', hexKey);
    const parts = sealed.split(':');
    expect(parts).toHaveLength(3);
    expect(decryptAes256Gcm(sealed, hexKey)).toBe('482910');

    // Flip ciphertext bit and ensure GCM authentication rejects it
    const tampered = `${parts[0]}:${parts[1]}:${parts[2].slice(0, -1)}${parts[2].endsWith('A') ? 'B' : 'A'}`;
    expect(() => decryptAes256Gcm(tampered, hexKey)).toThrow();
    expect(() => decryptAes256Gcm(sealed, passphraseKey)).toThrow();
  });
});
