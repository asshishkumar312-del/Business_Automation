import crypto from 'node:crypto';

export interface EncryptedSecret {
  encryptedValue: string;
  iv: string;
  authTag: string;
}

function deriveKey(rawKey: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }
  return crypto.createHash('sha256').update(rawKey).digest();
}

/**
 * Encrypt user API keys / webhook secrets with AES-256-GCM before storing in Postgres.
 */
export function encryptSecret(plaintext: string, masterKey: string): EncryptedSecret {
  if (!masterKey) {
    throw new Error('MASTER_ENCRYPTION_KEY is required to encrypt secrets.');
  }
  const key = deriveKey(masterKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    encryptedValue: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptSecret(secret: EncryptedSecret, masterKey: string): string {
  if (!masterKey) {
    throw new Error('MASTER_ENCRYPTION_KEY is required to decrypt secrets.');
  }
  const key = deriveKey(masterKey);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(secret.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(secret.authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(secret.encryptedValue, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
