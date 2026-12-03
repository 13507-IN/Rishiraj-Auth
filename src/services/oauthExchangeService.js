const crypto = require('crypto');
const prisma = require('../config/prisma');
const { safeGetDel, safeSet } = require('../config/redis');
const { issueTokens } = require('./tokenService');
const { hashToken } = require('../utils/crypto');
const { ApiError } = require('../utils/errors');

const CODE_TTL_SECONDS = 60;

const createOAuthExchangeCode = async ({ userId, clientOrigin }) => {
  const code = crypto.randomBytes(32).toString('base64url');
  const key = `oauth:exchange:${hashToken(code)}`;
  const record = JSON.stringify({
    userId,
    clientOrigin,
    expiresAt: Date.now() + CODE_TTL_SECONDS * 1000
  });

  try {
    const stored = await safeSet(key, record, 'EX', CODE_TTL_SECONDS);
    if (stored !== 'OK') throw new ApiError(503, 'OAuth exchange is temporarily unavailable');
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(503, 'OAuth exchange is temporarily unavailable');
  }

  return code;
};

const exchangeOAuthCode = async ({ code, clientOrigin }) => {
  if (typeof code !== 'string' || code.length < 40 || code.length > 100) {
    throw new ApiError(400, 'Invalid or expired OAuth code');
  }

  const key = `oauth:exchange:${hashToken(code)}`;
  let record = null;

  let stored;
  try {
    // Consume the code atomically so concurrent requests cannot both redeem it.
    stored = await safeGetDel(key);
  } catch (_err) {
    throw new ApiError(503, 'OAuth exchange is temporarily unavailable');
  }
  if (!stored) throw new ApiError(400, 'Invalid or expired OAuth code');

  try {
    record = JSON.parse(stored);
  } catch (_err) {
    throw new ApiError(400, 'Invalid or expired OAuth code');
  }
  if (record.clientOrigin !== clientOrigin) {
    throw new ApiError(403, 'OAuth code is bound to a different application');
  }

  if (record.expiresAt <= Date.now()) {
    throw new ApiError(400, 'Invalid or expired OAuth code');
  }

  const user = await prisma.user.findUnique({
    where: { id: record.userId },
    select: {
      id: true,
      email: true,
      name: true,
      avatarUrl: true,
      role: true,
      tenantId: true,
      isVerified: true,
      tokenVersion: true
    }
  });
  if (!user || !user.isVerified) throw new ApiError(401, 'OAuth account is no longer available');

  const tokens = await issueTokens({ user });
  return { user, tokens };
};

module.exports = {
  createOAuthExchangeCode,
  exchangeOAuthCode
};
