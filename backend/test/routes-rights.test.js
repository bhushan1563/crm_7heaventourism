import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { RIGHT_FLAGS, RIGHT_MODULES } from '../src/config/rights.js';
import { protect } from '../src/middleware/auth.js';

// The rights of every route, read from the real routers. A new route that forgets its guard, or one that asks for the wrong right
// (a GET that needs "delete", a DELETE that only needs "read"), fails here instead of being found in production.

const ROUTERS = {
  auth: () => import('../src/routes/authRoutes.js'),
  guests: () => import('../src/routes/guestRoutes.js'),
  suppliers: () => import('../src/routes/supplierRoutes.js'),
  quotations: () => import('../src/routes/quotationRoutes.js'),
  users: () => import('../src/routes/userRoutes.js'),
  rights: () => import('../src/routes/rightsRoutes.js'),
  scanner: () => import('../src/routes/scannerRoutes.js'),
  media: () => import('../src/routes/mediaRoutes.js'),
  itineraries: () => import('../src/routes/itineraryRoutes.js'),
  hotels: () => import('../src/routes/hotelRoutes.js'),
  hotelFinder: () => import('../src/routes/hotelFinderRoutes.js'),
  visas: () => import('../src/routes/visaRoutes.js'),
  confirmations: () => import('../src/routes/confirmationRoutes.js'),
  masterText: () => import('../src/routes/masterTextRoutes.js'),
  calendar: () => import('../src/routes/calendarRoutes.js'),
  clients: () => import('../src/routes/clientRoutes.js'),
  flightCheck: () => import('../src/routes/flightCheckRoutes.js'),
  departments: () => import('../src/routes/departmentRoutes.js'),
  hrSettings: () => import('../src/routes/hrSettingsRoutes.js'),
  dataExport: () => import('../src/routes/dataExportRoutes.js'),
  hrOnboarding: () => import('../src/routes/hrOnboardingRoutes.js'),
  attendance: () => import('../src/routes/attendanceRoutes.js'),
  leave: () => import('../src/routes/leaveRoutes.js'),
  employees: () => import('../src/routes/employeeRoutes.js'),
  payroll: () => import('../src/routes/payrollRoutes.js'),
  hrReports: () => import('../src/routes/hrReportsRoutes.js'),
  announcements: () => import('../src/routes/announcementRoutes.js'),
  dailyTasks: () => import('../src/routes/dailyTaskRoutes.js'),
  chat: () => import('../src/routes/chatRoutes.js'),
  notifications: () => import('../src/routes/notificationRoutes.js')
};

// Routes without a rights tag, and why that is right.
const NO_RIGHTS_TAG = {
  'auth POST /login': 'public: this is how people sign in',
  'auth POST /logout': 'a person signs themself out; this just logs where/when',
  'hrSettings GET /location-enabled': 'public: the login page needs this before anyone is signed in, and it is not sensitive',
  'auth GET /me': 'a person reads their own account',
  'auth PUT /profile': 'a person edits their own account',
  'auth PUT /password': 'a person changes their own password',
  'auth PUT /avatar': 'a person changes their own picture',
  'auth DELETE /avatar': 'a person removes their own picture',
  'calendar GET /': 'reads three modules: each source of events is left out unless the person may read it (see calendar.test.js)',
  'calendar POST /manual': 'any logged-in user may add a manual calendar entry',
  'calendar DELETE /manual/:id': 'any logged-in user may delete their own manual calendar entry',
  'media POST /': 'guarded by requireMediaRights: what the photo is for decides the module, and it runs before the file is read (see media.test.js)',
  'flightCheck DELETE /alerts/:id': "any signed-in user may delete their own price alert; the flight-check service only deletes it when the id belongs to the caller's own user id",
  'leave GET /for-approval': "guarded in the controller: an Admin, or whoever manages the requester's department - not a role-based right (see leaveController.js)",
  'leave PATCH /:id/decide': 'same: approving or rejecting leave is based on managing that department, not a role-based right',
  'notifications GET /': 'a person reads their own notifications',
  'notifications PATCH /:id/read': 'a person marks their own notification read',
  'notifications PATCH /read-all': 'a person marks all of their own notifications read',
  'notifications DELETE /:id': 'a person removes one of their own notifications',
  'notifications DELETE /': 'a person clears all of their own notifications',
  'notifications POST /seen': 'a person marks the notifications of a page they opened as done (their own only)',
  'notifications GET /prefs': 'a person reads their own notification settings',
  'notifications PATCH /prefs': 'a person changes their own notification settings',
  'notifications POST /push-test': 'a person sends a test notification to their own devices',
  'notifications POST /push-subscribe': 'a person registers push for their own account',
  'notifications DELETE /push-subscribe': 'a person removes push from their own account',
  'dailyTasks PATCH /:id/status': "guarded in the controller: the task's own assignee, or an Admin - not a role-based right (see dailyTaskController.js)",
  'chat DELETE /threads/:id/messages/:messageId': 'a person deletes their own chat message',
  'chat DELETE /threads/:id': 'a person removes a conversation from their own list, or leaves a group they belong to',
  'chat PATCH /threads/:id/pin': 'a person pins or unpins a conversation on their own list',
  'chat POST /threads/:id/clear': 'a person clears a conversation for themselves only',
  'chat PATCH /threads/:id/mute': 'a person mutes or unmutes their own notifications for a conversation they are in'
};

// What each kind of request needs. Anything outside this table is a deliberate exception that has to be written down here.
const ALLOWED = { GET: ['canRead'], POST: ['canCreate', 'canUpdate'], PUT: ['canUpdate'], PATCH: ['canUpdate'], DELETE: ['canDelete'] };
const EXCEPTIONS = {
  'rights GET /': 'the rights screen is for people who may change rights; reading it needs the same',
  'rights GET /matrix': 'same',
  'rights GET /effective': 'same',
  'media GET /usage': 'the storage meter is for administrators (rights.canUpdate)',
  'departments GET /': 'departments are an HR setting; reading needs the same right as changing them (hr_settings.canUpdate)',
  'hrSettings GET /': 'HR settings reading needs the same right as changing them (hr_settings.canUpdate)',
  'dataExport GET /': 'copying every table of the app is for administrators: it needs the HR-settings change right, and the controller then insists on the Admin role itself (see dataExport.test.js)',
  'hrOnboarding GET /pending': 'the pending-verification queue is for administrators (hr_onboarding.canEditOthers)',
  'attendance GET /report': 'everyone else\'s attendance, across any date range, is for administrators (hr_attendance.canEditOthers)',
  'employees GET /': 'the full employee roster is for administrators (hr_employees.canUpdate)',
  'payroll GET /form': 'the payslip lines and an employee\'s latest payslip are for the Admin who generates payslips (hr_payroll.canCreate)',
  'hrReports GET /team': "every employee's summary at once is for administrators (hr_reports.canUpdate)",
  'chat PATCH /threads/:id/read': 'marking messages read never changes what anyone wrote, so it only needs hr_chat.canRead',
  'chat GET /admin/threads': 'auditing every conversation is a separate, explicit grant (hr_chat_admin.canUpdate)',
  'chat GET /admin/threads/:id/messages': 'same',
  'attendance GET /login-activity': 'where everyone signed in and out is the admin-only team view, so it asks for hr_attendance.canEditOthers like the team report, not canRead',
  'chat DELETE /admin/threads/:id': 'permanently deleting a conversation from the audit needs the audit grant\'s own delete right (hr_chat_admin.canDelete)',
  'chat DELETE /admin/threads/:id/messages/:messageId': 'same, for a single message',
  'dailyTasks GET /': 'every task of every person is for administrators (hr_tasks.canUpdate)',
  'chat PATCH /threads/:id': 'renaming or managing a group chat you belong to only needs hr_chat.canCreate, the same right used to start one'
};

const routesOf = async () => {
  const rows = [];
  for (const [name, load] of Object.entries(ROUTERS)) {
    const router = (await load()).default;
    const protectedByRouter = router.stack.some((layer) => !layer.route && layer.handle === protect);
    for (const layer of router.stack.filter((l) => l.route)) {
      for (const method of Object.keys(layer.route.methods)) {
        const handlers = layer.route.stack.map((s) => s.handle);
        rows.push({
          key: `${name} ${method.toUpperCase()} ${layer.route.path}`,
          router: name,
          method: method.toUpperCase(),
          rights: handlers.map((h) => h.rights).filter(Boolean),
          signedIn: protectedByRouter || handlers.includes(protect)
        });
      }
    }
  }
  return rows;
};

test('every route needs a signed-in user, except signing in', async () => {
  const rows = await routesOf();
  assert.ok(rows.length > 40, `found ${rows.length} routes`);
  for (const row of rows) {
    if (row.key === 'auth POST /login' || row.key === 'hrSettings GET /location-enabled') continue;
    assert.equal(row.signedIn, true, `${row.key} can be called without signing in`);
  }
});

test('every business route is guarded by a right, and the exceptions are written down', async () => {
  for (const row of await routesOf()) {
    if (row.key in NO_RIGHTS_TAG) {
      assert.equal(row.rights.length, 0, `${row.key} is listed as having no rights tag but has one: update NO_RIGHTS_TAG`);
      continue;
    }
    assert.ok(row.rights.length >= 1, `${row.key} has no rights check. Add checkRights(module, action), or list it in NO_RIGHTS_TAG with the reason.`);
  }
});

test('every right names a real module and a real action, in the module the router belongs to', async () => {
  const ownModule = { guests: 'guest_list', suppliers: 'supplier_list', quotations: 'quotations', users: 'users', rights: 'rights', scanner: 'scanner', itineraries: 'itineraries', hotels: 'hotels', visas: 'visas', confirmations: 'confirmations', clients: 'guest_list', flightCheck: 'flight_check', departments: 'hr_settings', hrSettings: 'hr_settings', hrOnboarding: 'hr_onboarding', attendance: 'hr_attendance', leave: 'hr_leave', employees: 'hr_employees', payroll: 'hr_payroll', hrReports: 'hr_reports', announcements: 'hr_announcements', chat: 'hr_chat', dailyTasks: 'hr_tasks' };
  for (const row of await routesOf()) {
    for (const { moduleName, action } of row.rights) {
      assert.ok(RIGHT_MODULES.includes(moduleName), `${row.key}: "${moduleName}" is not a rights module`);
      assert.ok(RIGHT_FLAGS.includes(action), `${row.key}: "${action}" is not a right`);
    }
    const primary = row.rights[0];
    if (primary && row.router in ownModule && !(row.key in EXCEPTIONS)) {
      assert.equal(primary.moduleName, ownModule[row.router], `${row.key} checks the ${primary.moduleName} module, not ${ownModule[row.router]}`);
    }
  }
});

test('reading needs "read", creating needs "create", changing needs "update", deleting needs "delete"', async () => {
  for (const row of await routesOf()) {
    if (row.key in NO_RIGHTS_TAG || row.key in EXCEPTIONS) continue;
    const primary = row.rights[0];
    assert.ok(ALLOWED[row.method].includes(primary.action), `${row.key} asks for ${primary.action}; a ${row.method} should ask for ${ALLOWED[row.method].join(' or ')}`);
  }
});

test('confirming a booking also needs permission to read quotations (it reads and locks one)', async () => {
  const row = (await routesOf()).find((r) => r.key === 'confirmations POST /');
  const needs = row.rights.map((r) => `${r.moduleName}.${r.action}`);
  assert.ok(needs.includes('confirmations.canCreate') && needs.includes('quotations.canRead'), needs.join(', '));
});

test('nothing can be deleted by a right other than "delete", and deleting a booking needs confirmations.canDelete', async () => {
  const rows = await routesOf();
  assert.deepEqual(rows.filter((r) => r.method === 'DELETE' && r.rights.some((x) => x.action !== 'canDelete')).map((r) => r.key), []);
  const deletes = rows.filter((r) => r.router === 'confirmations' && r.method === 'DELETE');
  assert.deepEqual(deletes.map((r) => r.key), ['confirmations DELETE /:id']);
  assert.deepEqual(deletes[0].rights.map((r) => `${r.moduleName}.${r.action}`), ['confirmations.canDelete']);
});

test('the standard notes and policies: anyone who can read quotations reads them, only people who may change rights change them', async () => {
  const rows = await routesOf();
  const needs = (key) => rows.find((r) => r.key === key)?.rights.map((r) => `${r.moduleName}.${r.action}`);
  assert.deepEqual(needs('masterText GET /'), ['quotations.canRead']);
  assert.deepEqual(needs('masterText PUT /'), ['rights.canUpdate']);
  assert.deepEqual(needs('masterText POST /reset'), ['rights.canUpdate']);
});
