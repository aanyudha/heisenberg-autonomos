import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export type Owner = { salt: string; hash: string };
export type Session = { exp: number; epoch: number };
export const passwordLimits = { minLength: 14, maxLength: 160 };

function derive(password: string, salt: string) {
  return scryptSync(password, salt, 64, {
    N: 65536,
    maxmem: 128 * 1024 * 1024,
  });
}

export function newOwner(password: string): Owner {
  const salt = randomBytes(32).toString("hex");
  const key = derive(password, salt);
  try {
    return { salt, hash: key.toString("hex") };
  } finally {
    key.fill(0);
  }
}

export function matchesOwner(password: string, owner: Owner) {
  const key = derive(password, owner.salt);
  try {
    return timingSafeEqual(key, Buffer.from(owner.hash, "hex"));
  } finally {
    key.fill(0);
  }
}

export function sessionValid(
  sessions: Map<string, Session>,
  id: string,
  epoch: number,
  now = Date.now(),
) {
  const session = sessions.get(id);
  return (
    session !== undefined && session.exp > now && session.epoch === epoch
  );
}
