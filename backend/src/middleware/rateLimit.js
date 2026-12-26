import { rateLimit, ipKeyGenerator } from 'express-rate-limit';

// Same JSON envelope the rest of the API uses, so the web app can show `message` as-is.
const limiter = ({ windowMs, limit, message, keyGenerator }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator,
    handler: (req, res) => res.status(429).json({ success: false, message })
  });

/** Whole API: generous, only stops runaway clients / scrapers. */
export const apiLimiter = limiter({
  windowMs: 60 * 1000,
  limit: 300,
  message: 'Too many requests. Please slow down and try again in a minute.'
});

/**
 * Login: keyed per IP + email so one attacker can't lock out everybody behind a shared office IP,
 * and one account can't be brute-forced from many addresses at the same rate. Only failures count.
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
    return `${ipKeyGenerator(req.ip)}|${email}`;
  },
  // The login endpoint answers failures with HTTP 200 + success:false, so count those as failures.
  requestWasSuccessful: (req, res) => res.statusCode < 400 && res.locals.loginSucceeded === true,
  handler: (req, res) =>
    res.status(429).json({ success: false, message: 'Too many failed login attempts. Please try again in 15 minutes.' })
});

/**
 * Changing a password needs the current one, so a stolen session could be used to guess it. Wrong guesses are counted per
 * account; a successful change is not.
 */
export const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (req.user ? `u:${req.user._id}` : ipKeyGenerator(req.ip)),
  requestWasSuccessful: (req, res) => res.locals.passwordChanged === true,
  handler: (req, res) =>
    res.status(429).json({ success: false, message: 'Too many failed attempts. Please try again in 15 minutes.' })
});

/** Downloading all of the app's data reads every table: a few times an hour is plenty for a person, and stops a runaway script. */
export const dataExportLimiter = limiter({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  message: 'You have downloaded all the data 10 times in the last hour. Please try again a little later.',
  keyGenerator: (req) => (req.user ? `u:${req.user._id}` : ipKeyGenerator(req.ip))
});

/** OCR is CPU and memory heavy: cap it per user/IP. */
export const scanLimiter = limiter({
  windowMs: 60 * 1000,
  limit: 12,
  message: 'Too many scans in a short time. Please wait a minute and try again.',
  keyGenerator: (req) => (req.user ? `u:${req.user._id}` : ipKeyGenerator(req.ip))
});

/** Photo uploads: generous for a person filling in a gallery, small enough to stop a runaway script filling the database. */
export const mediaUploadLimiter = limiter({
  windowMs: 10 * 60 * 1000,
  limit: 120,
  message: 'Too many photo uploads in a short time. Please wait a few minutes and try again.',
  keyGenerator: (req) => (req.user ? `u:${req.user._id}` : ipKeyGenerator(req.ip))
});

/** Public photo URLs: a page, a PDF or a Word export may load dozens at once, repeat views come from the browser cache. */
/** The hotel finder reads other people's websites, so it is limited per person: a few finds an hour, not a crawler. */
export const finderLimiter = limiter({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  message: 'You have used the hotel finder 30 times in the last hour. Please try again a little later.',
  keyGenerator: (req) => (req.user?._id ? `user:${req.user._id}` : ipKeyGenerator(req.ip))
});

/** The flight-check service already paces its own calls to Google; this just stops one account from hammering it. */
export const flightCheckLimiter = limiter({
  windowMs: 60 * 1000,
  limit: 20,
  message: 'Too many flight searches in a short time. Please wait a minute and try again.',
  keyGenerator: (req) => (req.user?._id ? `user:${req.user._id}` : ipKeyGenerator(req.ip))
});

export const mediaServeLimiter = limiter({
  windowMs: 60 * 1000,
  limit: 600,
  message: 'Too many requests. Please slow down and try again in a minute.'
});
