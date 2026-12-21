import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

// Reads backend/.env wherever the process was started from (npm start at the repo root, PM2, a hosting panel...).
// ENV_FILE=/some/other/path/.env keeps secrets outside the project folder. Real environment variables always win over the file.
const defaultEnvFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env');
dotenv.config({ path: process.env.ENV_FILE || defaultEnvFile });

const isProduction = process.env.NODE_ENV === 'production';

// Values that must never be used to sign tokens (placeholders from .env.example and the old hard-coded fallback).
const KNOWN_WEAK_SECRETS = new Set([
  'change-me-to-a-long-random-string',
  'seven_heaven_jwt_secret_super_key_2026_luxury_travel',
  'secret',
  'changeme'
]);

const list = (value) =>
  String(value || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

const int = (value, fallback) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

let devSecret;
const resolveJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (isProduction) return '';
  // Development only: a per-process random secret (sessions reset on restart) instead of a secret that lives in the source code.
  devSecret = devSecret || crypto.randomBytes(48).toString('hex');
  return devSecret;
};

let devChatKey;
// AES-256-GCM key for chat messages at rest - 32 raw bytes, given as 64 hex characters. Like JWT_SECRET, a
// temporary per-process key in development only; a restart invalidates previously-sent chat messages there.
const resolveChatEncryptionKey = () => {
  const key = process.env.CHAT_ENCRYPTION_KEY;
  if (key && /^[0-9a-f]{64}$/i.test(key)) return Buffer.from(key, 'hex');
  if (isProduction) return null;
  devChatKey = devChatKey || crypto.randomBytes(32);
  return devChatKey;
};

export const config = {
  isProduction,
  isVercel: Boolean(process.env.VERCEL),
  port: int(process.env.PORT, 5000),
  // Interface to listen on. Behind Nginx on a VPS set HOST=127.0.0.1 so the app is reachable only through the proxy.
  host: process.env.HOST || '0.0.0.0',
  mongoUri: process.env.MONGODB_URI || '',
  jwtSecret: resolveJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  // Comma-separated browser origins allowed to call the API cross-origin. Empty = allow any origin (the API uses
  // Bearer tokens, not cookies, so this is not a CSRF risk). Same-origin deployments never need CORS at all.
  corsOrigins: list(process.env.CORS_ORIGINS),
  // Number of reverse proxies in front of the app (Nginx = 1, Vercel = 1), needed for correct client IPs / rate limiting.
  // Defaults to 1 in production and 0 in development, where nothing sits in front and X-Forwarded-For could be spoofed.
  trustProxy: process.env.TRUST_PROXY !== undefined ? Number(process.env.TRUST_PROXY) || 0 : isProduction ? 1 : 0,
  dnsServers: list(process.env.DNS_SERVERS),
  // Photos live in the same database, so cap them to leave room for the data itself (Atlas free tier = 512 MB in total).
  mediaQuotaMb: int(process.env.MEDIA_QUOTA_MB, 350),
  // How much one person can add per 24 hours, so a single account (or a script using it) cannot fill the storage.
  mediaUserDailyMb: int(process.env.MEDIA_USER_DAILY_MB, 100),
  // Local development and automated tests only (never in production): lets the hotel finder read pretend sites on this computer.
  finderAllowPrivate: !isProduction && process.env.FINDER_ALLOW_PRIVATE === '1',
  // Base URL of the separate Python flight-check service (see flight-service/README.md). Unset = the Flight
  // Check feature answers "not configured" instead of failing; nothing else in the app depends on it.
  flightServiceUrl: (process.env.FLIGHT_SERVICE_URL || '').replace(/\/+$/, ''),
  flightServiceTimeoutMs: int(process.env.FLIGHT_SERVICE_TIMEOUT_MS, 20000),
  // Optional first-run bootstrap: creates this Admin only when the users collection is empty.
  adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  // Chat messages are encrypted at rest with this key (see config/chatCrypto.js) - not end-to-end, so an Admin can
  // still audit a thread. A real deployment should set CHAT_ENCRYPTION_KEY; see resolveChatEncryptionKey above.
  chatEncryptionKey: resolveChatEncryptionKey(),
  // Web Push (VAPID) for browser/PWA notifications when the HR tab isn't focused. Unset = push is skipped silently;
  // in-app + email notifications still work (see utils/notify.js). Generate with `npx web-push generate-vapid-keys`.
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:admin@7heaven.local'
};

/**
 * Fails fast on a misconfigured deployment instead of limping along with an insecure default.
 * Returns a list of non-fatal warnings.
 */
export const validateConfig = () => {
  const errors = [];
  const warnings = [];

  if (!config.mongoUri) errors.push('MONGODB_URI is not set.');

  if (!config.jwtSecret) {
    errors.push('JWT_SECRET is not set. Generate one with: openssl rand -hex 48');
  } else if (KNOWN_WEAK_SECRETS.has(config.jwtSecret)) {
    errors.push('JWT_SECRET is a known placeholder value. Generate a real one with: openssl rand -hex 48');
  } else if (config.jwtSecret.length < 32) {
    warnings.push('JWT_SECRET is shorter than 32 characters; use a longer random value.');
  }

  if (!process.env.JWT_SECRET && !config.isProduction) {
    warnings.push('JWT_SECRET is not set - using a temporary random secret; sessions will reset on every restart.');
  }

  if (config.adminEmail && config.adminPassword.length < 8) {
    errors.push('ADMIN_PASSWORD must be at least 8 characters.');
  }

  if (!config.chatEncryptionKey) {
    errors.push('CHAT_ENCRYPTION_KEY is not set. Generate one with: openssl rand -hex 32');
  } else if (!process.env.CHAT_ENCRYPTION_KEY && !config.isProduction) {
    warnings.push('CHAT_ENCRYPTION_KEY is not set - using a temporary key; chat messages sent before a restart become unreadable after it.');
  }

  if (!config.vapidPublicKey || !config.vapidPrivateKey) {
    warnings.push('VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY are not set - browser push notifications are disabled; in-app and email notifications still work.');
  }

  if (errors.length) {
    const error = new Error(`Invalid configuration:\n - ${errors.join('\n - ')}`);
    error.isConfigError = true;
    throw error;
  }

  return warnings;
};
