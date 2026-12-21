import crypto from 'crypto';
import { config } from '../config/env.js';

// Chat messages are encrypted at rest (AES-256-GCM) with a server-held key, not end-to-end - an Admin can still
// open a thread to audit or back it up (see chatController.js's admin endpoints), which is a deliberate,
// explicitly-logged exception to ordinary chat privacy, not an oversight.

export const encryptText = (plainText) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', config.chatEncryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), authTag: cipher.getAuthTag().toString('base64') };
};

export const decryptText = ({ ciphertext, iv, authTag }) => {
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', config.chatEncryptionKey, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(authTag, 'base64'));
    const plain = Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]);
    return plain.toString('utf8');
  } catch {
    return '[This message could not be decrypted]';
  }
};
