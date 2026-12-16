import {
  scryptSync,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
export function seal(data: Buffer, password: string) {
  if (password.length < 16)
    throw Error("Use at least 16 characters for backup password");
  const salt = randomBytes(16),
    nonce = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    scryptSync(password, salt, 32, { N: 65536, maxmem: 128 * 1024 * 1024 }),
    nonce,
  );
  return Buffer.concat([
    salt,
    nonce,
    cipher.update(data),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}
export function unseal(data: Buffer, password: string) {
  const key = scryptSync(password, data.subarray(0, 16), 32, {
    N: 65536,
    maxmem: 128 * 1024 * 1024,
  });
  const cipher = createDecipheriv("aes-256-gcm", key, data.subarray(16, 28));
  cipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([cipher.update(data.subarray(28, -16)), cipher.final()]);
}
