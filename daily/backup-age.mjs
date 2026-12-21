import { Encrypter } from 'age-encryption';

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
