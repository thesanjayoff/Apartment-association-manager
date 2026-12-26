import crypto from 'node:crypto';

const APP_SECRET = process.env.APP_SECRET || 'dev-only-kuzhu-kanakku-secret-change-in-production-32b';
const BACKUP_KEY_RAW = process.env.BACKUP_ENCRYPTION_KEY || APP_SECRET;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function sha256(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function generateNumericOtp(): string {
  const num = crypto.randomInt(100000, 1000000);
  return String(num);
}

export function computeHashChain(prevHash: string, payload: Record<string, unknown>): string {
  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  return sha256(`${prevHash}|${canonical}`);
}

function getBackupKey(): Buffer {
  return crypto.createHash('sha256').update(BACKUP_KEY_RAW).digest();
}

export function encryptBuffer(plain: Buffer): Buffer {
  const key = getBackupKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Format: [magic 4B "KKBK"][iv 12B][tag 16B][ciphertext]
  return Buffer.concat([Buffer.from('KKBK'), iv, tag, enc]);
}

export function decryptBuffer(data: Buffer): Buffer {
  if (data.length < 32 || data.subarray(0, 4).toString('ascii') !== 'KKBK') {
    throw new Error('Invalid encrypted backup format.');
  }
  const key = getBackupKey();
  const iv = data.subarray(4, 16);
  const tag = data.subarray(16, 32);
  const enc = data.subarray(32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]);
}

export function getEnvSecretWarning(): string | null {
  if (process.env.NODE_ENV === 'production' && !process.env.APP_SECRET) {
    return 'APP_SECRET is not set in environment; set a strong random secret for production.';
  }
  return null;
}
