const dotenv = require('dotenv');

dotenv.config();

const getEnv = (key, fallback) => {
  const value = process.env[key] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
};

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PRODUCTION = !['development', 'test'].includes(NODE_ENV);

const warnings = [];
const platformUrl = (process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || '').trim();
const isLocalHostUrl = (value) => {
  try {
    const host = new URL(value).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch (_err) {
    return false;
  }
};
const explicitFrontendUrl = (process.env.FRONTEND_URL || '').trim();
let resolvedFrontendUrl = explicitFrontendUrl;
if ((!resolvedFrontendUrl || (IS_PRODUCTION && isLocalHostUrl(resolvedFrontendUrl))) && platformUrl) {
  if (resolvedFrontendUrl && resolvedFrontendUrl !== platformUrl) {
    warnings.push(`Ignoring FRONTEND_URL=${resolvedFrontendUrl} in production; using the platform URL ${platformUrl} instead.`);
  }
  resolvedFrontendUrl = platformUrl;
}
if (!resolvedFrontendUrl) resolvedFrontendUrl = 'http://localhost:4000';
const resolvedAllowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS
  : IS_PRODUCTION
    ? resolvedFrontendUrl
    : 'http://localhost:3000,http://localhost:4000';

const env = {
  NODE_ENV,
  IS_PRODUCTION,
  HOST: process.env.HOST || (IS_PRODUCTION ? '0.0.0.0' : '127.0.0.1'),
  PORT: Number(process.env.PORT || 4000),
  DATABASE_URL: getEnv('DATABASE_URL'),
  JWT_ACCESS_SECRET: getEnv('JWT_ACCESS_SECRET'),
  JWT_REFRESH_SECRET: getEnv('JWT_REFRESH_SECRET'),
  OAUTH_STATE_SECRET: process.env.OAUTH_STATE_SECRET || '',
  ACCESS_TOKEN_TTL: process.env.ACCESS_TOKEN_TTL || '15m',
  REFRESH_TOKEN_TTL: process.env.REFRESH_TOKEN_TTL || '7d',
  REDIS_URL: getEnv('REDIS_URL'),
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  GOOGLE_CALLBACK_URL: process.env.GOOGLE_CALLBACK_URL || '',
  GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID || '',
  GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET || '',
  GITHUB_CALLBACK_URL: process.env.GITHUB_CALLBACK_URL || '',
  FACEBOOK_CLIENT_ID: process.env.FACEBOOK_CLIENT_ID || '',
  FACEBOOK_CLIENT_SECRET: process.env.FACEBOOK_CLIENT_SECRET || '',
  FACEBOOK_CALLBACK_URL: process.env.FACEBOOK_CALLBACK_URL || '',
  FACEBOOK_GRAPH_API_VERSION: process.env.FACEBOOK_GRAPH_API_VERSION || 'v26.0',
  FRONTEND_URL: resolvedFrontendUrl,
  RATE_LIMIT_WINDOW_MS: Number(process.env.RATE_LIMIT_WINDOW_MS || 900000),
  RATE_LIMIT_MAX: Number(process.env.RATE_LIMIT_MAX || 100),
  LOGIN_RATE_LIMIT_MAX: Number(process.env.LOGIN_RATE_LIMIT_MAX || 10),
  RECOVERY_RATE_LIMIT_MAX: Number(process.env.RECOVERY_RATE_LIMIT_MAX || 5),
  API_KEY_VALIDATE_RATE_LIMIT_MAX: Number(process.env.API_KEY_VALIDATE_RATE_LIMIT_MAX || 1000),
  DEV_AUTH_TOKENS: process.env.DEV_AUTH_TOKENS === 'true',
  EMAIL_VERIFY_TTL_HOURS: Number(process.env.EMAIL_VERIFY_TTL_HOURS || 24),
  PASSWORD_RESET_TTL_MINUTES: Number(process.env.PASSWORD_RESET_TTL_MINUTES || 30),
  // Redis is recommended but optional for single-instance deployments, which
  // fall back to an in-memory store. Set REDIS_REQUIRED=true to use Redis for
  // shared rate limiting when it is reachable.
  REDIS_REQUIRED: process.env.REDIS_REQUIRED === 'true',
  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: Number(process.env.SMTP_PORT || 587),
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || 'noreply@rishiraj-auth.dev',
  ALLOWED_ORIGINS: resolvedAllowedOrigins,
  TRUST_PROXY: process.env.TRUST_PROXY || '',
  DEFAULT_ENVIRONMENT: process.env.DEFAULT_ENVIRONMENT || 'DEVELOPMENT'
};

if (!Number.isInteger(env.PORT) || env.PORT < 1 || env.PORT > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

if (!/^v\d+\.\d+$/.test(env.FACEBOOK_GRAPH_API_VERSION)) {
  throw new Error('FACEBOOK_GRAPH_API_VERSION must look like v26.0');
}

for (const [name, value] of [
  ['RATE_LIMIT_WINDOW_MS', env.RATE_LIMIT_WINDOW_MS],
  ['RATE_LIMIT_MAX', env.RATE_LIMIT_MAX],
  ['LOGIN_RATE_LIMIT_MAX', env.LOGIN_RATE_LIMIT_MAX],
  ['RECOVERY_RATE_LIMIT_MAX', env.RECOVERY_RATE_LIMIT_MAX],
  ['API_KEY_VALIDATE_RATE_LIMIT_MAX', env.API_KEY_VALIDATE_RATE_LIMIT_MAX]
]) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
}

// OAuth is optional and customer-provided. When a provider's client ID and
// secret are present, its callback URL is derived from FRONTEND_URL unless the
// deployment explicitly overrides it. A half-configured or invalid provider is
// disabled with a warning instead of blocking the whole deployment.

for (const provider of ['GOOGLE', 'GITHUB', 'FACEBOOK']) {
  const id = provider.toLowerCase();
  const clientID = env[`${provider}_CLIENT_ID`];
  const clientSecret = env[`${provider}_CLIENT_SECRET`];
  let callbackURL = env[`${provider}_CALLBACK_URL`];

  if ((clientID && !clientSecret) || (!clientID && clientSecret)) {
    warnings.push(`${provider} OAuth is incomplete: set both ${provider}_CLIENT_ID and ${provider}_CLIENT_SECRET to enable it.`);
    env[`${provider}_CALLBACK_URL`] = '';
    continue;
  }
  if (!clientID) {
    env[`${provider}_CALLBACK_URL`] = '';
    continue;
  }
  if (!callbackURL) {
    callbackURL = `${env.FRONTEND_URL.replace(/\/+$/, '')}/auth/${id}/callback`;
  }

  try {
    const callback = new URL(callbackURL);
    const invalid = !['http:', 'https:'].includes(callback.protocol) ||
      callback.username || callback.password || callback.search || callback.hash ||
      (IS_PRODUCTION && callback.protocol !== 'https:');
    if (invalid) throw new Error('invalid callback URL');
    env[`${provider}_CALLBACK_URL`] = callbackURL;
  } catch (_err) {
    warnings.push(`${provider}_CALLBACK_URL must be a clean ${IS_PRODUCTION ? 'HTTPS' : 'HTTP(S)'} URL. ${provider} sign-in stays disabled until it is fixed.`);
    env[`${provider}_CALLBACK_URL`] = '';
  }
}


if (env.DEV_AUTH_TOKENS && NODE_ENV !== 'development') {
  throw new Error('DEV_AUTH_TOKENS may only be enabled in development');
}

if (IS_PRODUCTION) {
  if (env.JWT_ACCESS_SECRET.length < 32 || env.JWT_REFRESH_SECRET.length < 32) {
    throw new Error('Production JWT secrets must each be at least 32 characters long');
  }
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('Production access and refresh JWT secrets must be different');
  }
  if (env.OAUTH_STATE_SECRET.length < 32 ||
      env.OAUTH_STATE_SECRET === env.JWT_ACCESS_SECRET ||
      env.OAUTH_STATE_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('Production OAUTH_STATE_SECRET must be a distinct secret of at least 32 characters');
  }
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    throw new Error('Production email requires SMTP_HOST, SMTP_USER, and SMTP_PASS');
  }
  const rawOrigins = [...new Set(
    env.ALLOWED_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)
  )];
  if (rawOrigins.includes('*')) {
    throw new Error('Production ALLOWED_ORIGINS must list trusted origins; wildcard CORS is not allowed');
  }
  const validOrigins = new Set();
  for (const origin of [...rawOrigins, platformUrl].filter(Boolean)) {
    try {
      const parsed = new URL(origin);
      if (
        parsed.protocol !== 'https:' ||
        parsed.username ||
        parsed.password ||
        parsed.pathname !== '/' ||
        parsed.search ||
        parsed.hash
      ) {
        throw new Error('invalid origin');
      }
      validOrigins.add(parsed.origin);
    } catch (_err) {
      warnings.push(`Ignoring CORS origin "${origin}": production origins must be clean HTTPS origins.`);
    }
  }
  if (!validOrigins.size) validOrigins.add(env.FRONTEND_URL);
  env.ALLOWED_ORIGINS = [...validOrigins].join(',');

  if (!env.FRONTEND_URL.startsWith('https://')) {
    throw new Error('Production FRONTEND_URL must use HTTPS');
  }
  let frontendUrl;
  try {
    frontendUrl = new URL(env.FRONTEND_URL);
  } catch (_err) {
    throw new Error('Production FRONTEND_URL must be a valid HTTPS origin');
  }
  if (
    frontendUrl.protocol !== 'https:' ||
    frontendUrl.username ||
    frontendUrl.password ||
    frontendUrl.pathname !== '/' ||
    frontendUrl.search ||
    frontendUrl.hash
  ) {
    throw new Error('Production FRONTEND_URL must be an HTTPS origin without a path or credentials');
  }
}

env.warnings = warnings;

module.exports = env;
