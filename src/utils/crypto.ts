import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { getEnv } from "../config/env";

let activeDerivations = 0;

async function deriveScrypt(password: string, salt: string): Promise<Buffer> {
  if (activeDerivations >= 8) {
    throw Object.assign(new Error("Authentication service busy, please retry shortly."), {
      statusCode: 503,
      code: "AUTH_BUSY",
    });
  }
  activeDerivations += 1;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(
        password,
        salt,
        64,
        { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
        (err, derived) => (err ? reject(err) : resolve(derived))
      );
    });
  } finally {
    activeDerivations -= 1;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = await deriveScrypt(password, salt);
  return `${salt}:${key.toString("hex")}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const parts = encoded.split(":");
  if (parts.length !== 2) return false;
  const [salt, storedHex] = parts;
  if (!salt || !storedHex) return false;
  const actual = await deriveScrypt(password, salt);
  const stored = Buffer.from(storedHex, "hex");
  if (actual.length !== stored.length) return false;
  return timingSafeEqual(actual, stored);
}

export function hashSessionToken(token: string): string {
  const env = getEnv();
  return createHmac("sha256", env.SESSION_SECRET).update(token).digest("hex");
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export type KeyEnvironment = "development" | "production";

export function generateApiKey(environment: KeyEnvironment): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const envPrefix = environment === "production" ? "cm_live_" : "cm_test_";
  const secretPart = randomBytes(24).toString("hex");
  const rawKey = `${envPrefix}${secretPart}`;
  const keyPrefix = rawKey.slice(0, 16);
  const keyHash = hashApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export function hashApiKey(rawKey: string): string {
  const env = getEnv();
  return createHmac("sha256", env.API_KEY_PEPPER).update(rawKey).digest("hex");
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}
