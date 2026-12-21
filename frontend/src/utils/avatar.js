// A stable, deterministic "avatar" for a person: initials + a background color picked from their name, so the
// same person always gets the same look without storing anything extra.
const PALETTE = ['#2563EB', '#D97706', '#16A34A', '#DB2777', '#7C3AED', '#0891B2', '#DC2626', '#4B5563'];

export const initialsOf = (firstName = '', lastName = '') => `${firstName.trim()[0] || ''}${lastName.trim()[0] || ''}`.toUpperCase() || '?';

export const colorFor = (seed = '') => {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return PALETTE[hash % PALETTE.length];
};
