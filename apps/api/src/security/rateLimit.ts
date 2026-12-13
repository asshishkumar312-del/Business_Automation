import type { FastifyReply, FastifyRequest } from 'fastify';
import { getRedisClient } from '../queue/worker.js';

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Fixed-window rate limiter backed by Upstash Redis when available,
 * falling back to an in-memory bucket for offline/test runs.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const redis = getRedisClient();
  if (redis) {
    const redisKey = `rl:${key}`;
    const count = await redis.incr(redisKey);
    if (count === 1) {
      await redis.expire(redisKey, windowSeconds);
    }
    const ttl = await redis.ttl(redisKey);
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: ttl > 0 ? ttl : windowSeconds,
    };
  }

  const now = Date.now();
  const existing = memoryBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    memoryBuckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: windowSeconds };
  }

  existing.count += 1;
  const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  return {
    allowed: existing.count <= limit,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds,
  };
}

export function createRateLimitHook(bucketName: string, limit = 30, windowSeconds = 3600) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const clientIp = req.ip || 'unknown';
    const res = await checkRateLimit(`${bucketName}:${clientIp}`, limit, windowSeconds);
    reply.header('X-RateLimit-Limit', limit);
    reply.header('X-RateLimit-Remaining', res.remaining);
    if (!res.allowed) {
      reply.header('Retry-After', res.retryAfterSeconds);
      return reply.status(429).send({
        error: `Rate limit exceeded (${limit} requests per ${Math.round(windowSeconds / 60)}m). Try again in ${res.retryAfterSeconds}s.`,
      });
    }
  };
}
