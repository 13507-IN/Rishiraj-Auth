const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const env = require('../config/env');
const { redis, isRedisReady } = require('../config/redis');

// Build the limiter on first use so we only attach the Redis store when Redis
// is actually connected. Otherwise express-rate-limit keeps its in-process
// store, which works on a single instance without Redis.
const createLimiter = ({ windowMs, max, prefix }) => {
  let limiter = null;
  return (req, res, next) => {
    if (!limiter) {
      limiter = rateLimit({
        windowMs,
        limit: max,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: { message: 'Too many requests, please try again later.' },
        passOnStoreError: true,
        store: env.REDIS_REQUIRED && isRedisReady()
          ? new RedisStore({
            prefix,
            sendCommand: (command, ...args) => redis.call(command, ...args)
          })
          : undefined
      });
    }
    return limiter(req, res, next);
  };
};

const authRateLimiter = createLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  prefix: 'rl:auth:'
});

const loginRateLimiter = createLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.LOGIN_RATE_LIMIT_MAX,
  prefix: 'rl:login:'
});

const recoveryRateLimiter = createLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RECOVERY_RATE_LIMIT_MAX,
  prefix: 'rl:recovery:'
});

const apiKeyValidateRateLimiter = createLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.API_KEY_VALIDATE_RATE_LIMIT_MAX,
  prefix: 'rl:api-key-validate:'
});

module.exports = {
  authRateLimiter,
  loginRateLimiter,
  recoveryRateLimiter,
  apiKeyValidateRateLimiter
};
