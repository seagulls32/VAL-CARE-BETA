import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

const header = Buffer.from('VALCARE-BACKUP-1\n');
function validateKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('A 32-byte recovery key is required');
}
export function encryptBackup(payload, key) {
  validateKey(key);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(header);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(payload), 'utf8')), cipher.final()]);
  return Buffer.concat([header, iv, cipher.getAuthTag(), encrypted]);
}
export function decryptBackup(archive, key) {
  validateKey(key);
  if (!Buffer.isBuffer(archive) || archive.length <= header.length + 28 || !archive.subarray(0, header.length).equals(header)) throw new Error('Invalid backup format');
  const offset = header.length;
  const decipher = createDecipheriv('aes-256-gcm', key, archive.subarray(offset, offset + 12));
  decipher.setAAD(header);
  decipher.setAuthTag(archive.subarray(offset + 12, offset + 28));
  const plain = Buffer.concat([decipher.update(archive.subarray(offset + 28)), decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}
