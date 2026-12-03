const app = require('./app');
const env = require('./config/env');
const prisma = require('./config/prisma');
const { redis, isRedisReady } = require('./config/redis');

const startServer = async () => {
  for (const warning of env.warnings || []) {
    console.warn(`Configuration warning: ${warning}`);
  }

  try {
    await prisma.$connect();
  } catch (_err) {
    console.error('Failed to start: PostgreSQL is unavailable. Check DATABASE_URL and confirm the database is running.');
    process.exit(1);
  }

  try {
    await redis.ping();
  } catch (_err) {
    if (env.REDIS_REQUIRED) {
      console.error('Failed to start: Redis is required but unavailable. Check REDIS_URL and confirm Redis is running.');
      process.exit(1);
    }
    console.warn('Redis is unavailable; starting with the in-memory fallback. Set REDIS_URL for multi-instance deployments.');
  }

  const port = env.PORT;
  app.listen(port, env.HOST, () => {
    console.log(`Auth server running on ${env.HOST}:${port}`);
    if (!env.REDIS_REQUIRED && !isRedisReady()) {
      console.log('Redis fallback enabled: rate limits, token revocation, and OAuth exchange codes use in-memory storage on this instance.');
    }
  });
};

startServer();
