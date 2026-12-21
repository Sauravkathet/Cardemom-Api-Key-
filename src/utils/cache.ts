import Redis from "ioredis";
import { getEnv } from "../config/env";
import { logger } from "../config/logger";

export interface CacheAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  delPattern(prefix: string): Promise<void>;
  incrRateLimit(key: string, windowSeconds: number): Promise<{ count: number; resetEpochSec: number }>;
  isRedisConnected(): boolean;
  close(): Promise<void>;
}

class MemoryCacheStore implements CacheAdapter {
  private readonly cache = new Map<string, { value: string; expiresAt: number }>();
  private readonly rateBuckets = new Map<string, { count: number; resetAtMs: number }>();
  private readonly maxEntries = 5000;

  async get(key: string): Promise<string | null> {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async delPattern(prefix: string): Promise<void> {
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) this.cache.delete(key);
    }
  }

  async incrRateLimit(key: string, windowSeconds: number): Promise<{ count: number; resetEpochSec: number }> {
    const now = Date.now();
    const existing = this.rateBuckets.get(key);
    if (!existing || existing.resetAtMs <= now) {
      if (this.rateBuckets.size >= 20000) {
        for (const [k, v] of this.rateBuckets) {
          if (v.resetAtMs <= now) this.rateBuckets.delete(k);
        }
      }
      const resetAtMs = now + windowSeconds * 1000;
      this.rateBuckets.set(key, { count: 1, resetAtMs });
      return { count: 1, resetEpochSec: Math.ceil(resetAtMs / 1000) };
    }
    existing.count += 1;
    return { count: existing.count, resetEpochSec: Math.ceil(existing.resetAtMs / 1000) };
  }

  isRedisConnected(): boolean {
    return false;
  }

  async close(): Promise<void> {
    this.cache.clear();
    this.rateBuckets.clear();
  }
}

class RedisCacheStore implements CacheAdapter {
  private readonly client: Redis;
  private readonly fallback = new MemoryCacheStore();
  private connected = false;

  constructor(redisUrl: string) {
    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
    });
    this.client.on("ready", () => {
      this.connected = true;
      logger.info("Redis cache connected");
    });
    this.client.on("error", (err) => {
      this.connected = false;
      logger.warn({ err: err.message }, "Redis unavailable, falling back to in-memory store");
    });
    this.client.connect().catch(() => {
      this.connected = false;
    });
  }

  async get(key: string): Promise<string | null> {
    if (!this.connected) return this.fallback.get(key);
    try {
      return await this.client.get(key);
    } catch {
      return this.fallback.get(key);
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (!this.connected) return this.fallback.set(key, value, ttlSeconds);
    try {
      await this.client.set(key, value, "EX", ttlSeconds);
    } catch {
      await this.fallback.set(key, value, ttlSeconds);
    }
  }

  async delPattern(prefix: string): Promise<void> {
    await this.fallback.delPattern(prefix);
    if (!this.connected) return;
    try {
      const keys = await this.client.keys(`${prefix}*`);
      if (keys.length > 0) await this.client.del(...keys);
    } catch {
      // ignore fallback
    }
  }

  async incrRateLimit(key: string, windowSeconds: number): Promise<{ count: number; resetEpochSec: number }> {
    if (!this.connected) return this.fallback.incrRateLimit(key, windowSeconds);
    try {
      const count = await this.client.incr(key);
      if (count === 1) {
        await this.client.expire(key, windowSeconds);
      }
      const ttl = await this.client.ttl(key);
      const resetEpochSec = Math.ceil(Date.now() / 1000) + Math.max(1, ttl);
      return { count, resetEpochSec };
    } catch {
      return this.fallback.incrRateLimit(key, windowSeconds);
    }
  }

  isRedisConnected(): boolean {
    return this.connected;
  }

  async close(): Promise<void> {
    await this.fallback.close();
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}

let cacheInstance: CacheAdapter | null = null;

export function getCache(): CacheAdapter {
  if (!cacheInstance) {
    const env = getEnv();
    cacheInstance = env.REDIS_URL ? new RedisCacheStore(env.REDIS_URL) : new MemoryCacheStore();
  }
  return cacheInstance;
}

export async function closeCache(): Promise<void> {
  if (cacheInstance) {
    await cacheInstance.close();
    cacheInstance = null;
  }
}
