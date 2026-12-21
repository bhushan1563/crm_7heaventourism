// Mirrors backend/src/utils/hrValidators.js exactly, so the onboarding form can reject (and restrict typing
// of) a bad Aadhaar/PAN/mobile number before it ever reaches the server, instead of only finding out after a
// round trip. Each "problem" function returns a plain-language string, or null when the value is fine.

const D_TABLE = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
];
const P_TABLE = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]
];

const verhoeffValid = (digits) => {
  let checksum = 0;
  const reversed = digits.split('').reverse();
  for (let i = 0; i < reversed.length; i += 1) {
    checksum = D_TABLE[checksum][P_TABLE[i % 8][Number(reversed[i])]];
  }
  return checksum === 0;
};

/** Strips everything but digits - used for the as-you-type filter, so a paste with spaces/dashes still works. */
export const digitsOnly = (value) => String(value || '').replace(/\D+/g, '');

/** Aadhaar: exactly 12 digits, never starting 0 or 1, and a valid Verhoeff check digit. */
export const aadhaarProblem = (value) => {
  const digits = String(value || '').replace(/\s+/g, '');
  if (!/^\d{12}$/.test(digits)) return 'Aadhaar number must be exactly 12 digits.';
  if (/^[01]/.test(digits)) return 'Aadhaar number cannot start with 0 or 1.';
  if (!verhoeffValid(digits)) return 'This Aadhaar number does not look valid. Please check and re-enter it.';
  return null;
};

/** PAN: the standard AAAAA9999A format (five letters, four digits, one letter). */
export const panProblem = (value) => {
  const text = String(value || '').trim().toUpperCase();
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(text)) return 'PAN must be in the format AAAAA9999A (five letters, four digits, one letter).';
  return null;
};

/** Strips a leading +91/91/0 so "9876543210", "+91 98765 43210" and "09876543210" compare equal. */
export const bareMobile = (value) => {
  let digits = String(value || '').replace(/[\s-]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
  return digits;
};

/** A plain 10-digit Indian mobile number starting 6-9, with an optional +91/91/0 prefix stripped first. */
export const mobileProblem = (value, label = 'Mobile number') => {
  const digits = bareMobile(value);
  if (!/^[6-9]\d{9}$/.test(digits)) return `${label} must be a valid 10-digit Indian mobile number.`;
  return null;
};

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const bloodGroupProblem = (value) => (BLOOD_GROUPS.includes(String(value || '').trim().toUpperCase()) ? null : 'Please choose a valid blood group.');

/** Same rule as the backend's isValidEmail (security.js) - kept in sync by hand since the two apps don't share code. */
export const emailProblem = (value) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim()) ? null : 'Please enter a valid email address.');
