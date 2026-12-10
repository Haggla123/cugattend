import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Human-friendly authorisation code (unambiguous alphabet, no 0/O/1/I). */
export function generateAuthCode(length = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < length; i++) code += alphabet[randomInt(alphabet.length)];
  // Format as XXXX-XXXX for readability when length >= 8
  if (length >= 8) {
    return `${code.slice(0, 4)}-${code.slice(4, 8)}`;
  }
  return code;
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
