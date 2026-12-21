import { Encrypter, Decrypter } from 'age-encryption';
import { decryptBackup } from './backup-crypto.mjs';

// Only one native X25519 public recipient. Reject private keys and recipient lists.
export function backupRecipient(value) {
  if (typeof value !== 'string' || !/^age1[a-z0-9]{58}$/.test(value.trim())) {
    throw Error('Expected one age X25519 public key');
  }
  const recipient = value.trim();
  const encrypter = new Encrypter();
  encrypter.addRecipient(recipient); // Also validates the Bech32 checksum.
  return {recipient, encrypter};
}

export async function sealSnapshot(snapshot, publicKey) {
  const {encrypter} = backupRecipient(publicKey);
  return Buffer.from(await encrypter.encrypt(JSON.stringify(snapshot)));
}

// Offline recovery accepts an age-keygen identity file or the original binary AES key.
export async function openArchive(archive, key) {
  const legacy = Buffer.from('VALCARE-BACKUP-1\n');
  if (archive.subarray(0, legacy.length).equals(legacy)) {
    return decryptBackup(archive, key);
  }
  const lines = key.toString('utf8').split(/\r?\n/).map(s => s.trim())
    .filter(s => s && !s.startsWith('#'));
  if (lines.length !== 1 || !lines[0].startsWith('AGE-SECRET-KEY-1')) {
    throw Error('Expected a single age identity');
  }
  const decrypter = new Decrypter();
  decrypter.addIdentity(lines[0]);
  return JSON.parse(await decrypter.decrypt(archive, 'text'));
}
