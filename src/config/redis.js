const Redis = require('ioredis');
const env = require('./env');

const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  retryStrategy: (attempt) => Math.min(attempt * 500, 30000)
});

let redisReady = false;
let lastErrorLogAt = 0;
const ERROR_LOG_COOLDOWN_MS = 15000;

redis.on('ready', () => {
  redisReady = true;
  console.log('Redis connected');
});

redis.on('end', () => {
  redisReady = false;
});

redis.on('error', (_err) => {
  redisReady = false;
  const now = Date.now();
  if (now - lastErrorLogAt > ERROR_LOG_COOLDOWN_MS) {
    lastErrorLogAt = now;
    console.warn('Redis unavailable; using in-memory fallback. Set REDIS_URL (for example a Render Key Value instance) for multi-instance deployments.');
  }
});

const isRedisReady = () => redisReady;

// Single-instance fallback used only when Redis is optional and unreachable.
// It keeps logout blacklists, OAuth exchange codes, and refresh-token caching
// working on one process; configure REDIS_URL for multi-instance deployments.
const memoryStore = new Map();

const memoryGet = (key) => {
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
    memoryStore.delete(key);
    return null;
  }
  return entry.value;
};

const memorySet = (key, value, mode, ttlSeconds) => {
  const ttl = mode === 'EX' && Number.isFinite(ttlSeconds) ? ttlSeconds : null;
  memoryStore.set(key, {
    value: String(value),
    expiresAt: ttl === null ? null : Date.now() + ttl * 1000
  });
  return 'OK';
};

const memoryGetDel = (key) => {
  const value = memoryGet(key);
  memoryStore.delete(key);
  return value;
};

const safeGet = async (key) => {
  if (!redisReady) return memoryGet(key);
  try {
    return await redis.get(key);
  } catch (_err) {
    redisReady = false;
    return memoryGet(key);
  }
};

const safeGetDel = async (key) => {
  if (!redisReady) return memoryGetDel(key);
  try {
    return await redis.eval(
      "local value = redis.call('GET', KEYS[1]); if value then redis.call('DEL', KEYS[1]); end; return value",
      1,
      key
    );
  } catch (_err) {
    redisReady = false;
    return memoryGetDel(key);
  }
};

const safeSet = async (key, value, mode, ttlSeconds) => {
  if (!redisReady) return memorySet(key, value, mode, ttlSeconds);
  try {
    return await redis.set(key, value, mode, ttlSeconds);
  } catch (_err) {
    redisReady = false;
    return memorySet(key, value, mode, ttlSeconds);
  }
};

const safeDel = async (key) => {
  if (!redisReady) return memoryStore.delete(key) ? 1 : 0;
  try {
    return await redis.del(key);
  } catch (_err) {
    redisReady = false;
    return memoryStore.delete(key) ? 1 : 0;
  }
};

module.exports = {
  redis,
  isRedisReady,
  safeGet,
  safeGetDel,
  safeSet,
  safeDel
};
