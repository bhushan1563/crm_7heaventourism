// Single source of truth for the permission model. The API middleware, the rights screen, the Right model and the
// tests all read from here, so adding a module means editing one list.

export const RIGHT_FLAGS = ['canCreate', 'canRead', 'canUpdate', 'canDelete', 'canDownload', 'canEditOthers'];

export const RIGHT_MODULES = [
  'guest_list',
  'supplier_list',
  'quotations',
  'hotels',
  'itineraries',
  'visas',
  'confirmations',
  'users',
  'rights',
  'scanner',
  'reports',
  'flight_check',
  'hr_onboarding',
  'hr_attendance',
  'hr_leave',
  'hr_employees',
  'hr_payroll',
  'hr_reports',
  'hr_announcements',
  'hr_chat',
  'hr_chat_admin',
  'hr_settings',
  'hr_tasks'
];

const flagsFrom = (enabled = []) => Object.fromEntries(RIGHT_FLAGS.map((flag) => [flag, enabled.includes(flag)]));

// Team data that Sales and Ops maintain together (the hotel list and the itinerary library) works out of the box for them;
// everything else stays "everyone can read, nothing else" until an Admin grants more on the Rights screen.
const TEAM_EDITOR = ['canCreate', 'canRead', 'canUpdate', 'canEditOthers'];
const ROLE_DEFAULTS = {
  hotels: { Sales: TEAM_EDITOR, Ops: TEAM_EDITOR },
  visas: { Sales: TEAM_EDITOR, Ops: TEAM_EDITOR },
  itineraries: { Sales: [...TEAM_EDITOR, 'canDownload'], Ops: [...TEAM_EDITOR, 'canDownload'] },
  // Booking confirmations are cancelled, never deleted, so nobody but an Admin ever needs canDelete.
  confirmations: { Sales: [...TEAM_EDITOR, 'canDownload'], Ops: [...TEAM_EDITOR, 'canDownload'] },
  // Searching flights and saving a price alert on one's own account - not team-shared data, so no canEditOthers.
  flight_check: { Sales: ['canRead', 'canCreate'], Ops: ['canRead', 'canCreate'] },
  // HR: like flight_check, Sales/Ops use these on their own record (submit onboarding docs, check in/out, request
  // leave, use chat) - canCreate, never canEditOthers (nobody edits a colleague's attendance/leave/chat by default).
  // Viewer stays read-only here too, same as every other module (see rights-defaults.test.js).
  // hr_employees/hr_payroll/hr_reports/hr_announcements are read-only for everyone by the normal canRead fallback
  // below and stay create/update/delete-free until an Admin grants more on the Rights screen. hr_chat_admin and
  // hr_settings are gated by canUpdate everywhere (including reads - see routes), so the canRead fallback never
  // exposes them.
  hr_onboarding: { Sales: ['canRead', 'canCreate'], Ops: ['canRead', 'canCreate'] },
  hr_attendance: { Sales: ['canRead', 'canCreate'], Ops: ['canRead', 'canCreate'] },
  hr_leave: { Sales: ['canRead', 'canCreate'], Ops: ['canRead', 'canCreate'] },
  // Chat is how the whole team talks inside the CRM, so every role - Viewer included - may read and write messages. It is not
  // business data, and an Admin can still narrow it per person on the Rights screen.
  hr_chat: { Sales: ['canRead', 'canCreate'], Ops: ['canRead', 'canCreate'], Viewer: ['canRead', 'canCreate'] }
};

/** Rights a role gets for a module when nothing has been stored for it. Never grants delete to anyone but Admin. */
export const defaultRightsFor = (role, moduleName) => flagsFrom(ROLE_DEFAULTS[moduleName]?.[role] ?? ['canRead']);

export const allRights = () => flagsFrom(RIGHT_FLAGS);

const FLAG_WORDS = { canRead: 'read', canCreate: 'create', canUpdate: 'update', canDelete: 'delete', canDownload: 'download', canEditOthers: 'edit others' };
export const RIGHT_ROLES = ['Admin', 'Sales', 'Ops', 'Viewer'];

/** What each role may do in each module when nothing has been stored on the Rights screen, as a markdown table (see docs/RIGHTS.md). */
export const defaultRightsTable = () => {
  const cell = (role, moduleName) => {
    if (role === 'Admin') return 'everything';
    const words = RIGHT_FLAGS.filter((flag) => defaultRightsFor(role, moduleName)[flag]).map((flag) => FLAG_WORDS[flag]);
    return words.join(', ') || 'nothing';
  };
  return [
    `| Module | ${RIGHT_ROLES.join(' | ')} |`,
    `|---|${RIGHT_ROLES.map(() => '---').join('|')}|`,
    ...RIGHT_MODULES.map((m) => `| \`${m}\` | ${RIGHT_ROLES.map((role) => cell(role, m)).join(' | ')} |`)
  ].join('\n');
};
