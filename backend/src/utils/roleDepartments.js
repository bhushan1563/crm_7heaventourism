import DepartmentModel from '../models/Department.js';
import UserModel from '../models/User.js';
import HrSettingsModel, { HR_SETTINGS_KEY } from '../models/HrSettings.js';
import { escapeRegex } from './security.js';

// Everyone who comes from the CRM already has a role (Sales, Ops, ...), and that is the team they work in. So each role is also a
// department: it is created when it is missing, a new user is put into the one matching their role, and when their role changes
// they move with it - unless an Admin has put them into some other department on purpose, which is never touched.

export const ROLE_DEPARTMENTS = ['Admin', 'Sales', 'Ops', 'Viewer'];

/** The department called `role` (any capitals), created if there is none yet. Returns its document, or null for a role that is not a team. */
export const departmentForRole = async (role) => {
  if (!ROLE_DEPARTMENTS.includes(role)) return null;
  const found = await DepartmentModel.findOne({ name: new RegExp(`^\\s*${escapeRegex(role)}\\s*$`, 'i') });
  if (found) return found;
  try {
    return await DepartmentModel.create({ name: role });
  } catch (error) {
    if (error?.code === 11000) return DepartmentModel.findOne({ name: role }); // two requests created it at once
    throw error;
  }
};

/** Puts everyone who has no department into the department of their role. Returns how many people were assigned. */
export const assignRoleDepartments = async () => {
  let assigned = 0;
  for (const role of ROLE_DEPARTMENTS) {
    const missing = { role, deleted: { $ne: true }, $or: [{ department: null }, { department: { $exists: false } }] };
    if (!(await UserModel.exists(missing))) continue;
    const department = await departmentForRole(role);
    if (!department) continue;
    const result = await UserModel.updateMany(missing, { $set: { department: department._id } });
    assigned += result.modifiedCount || 0;
  }
  return assigned;
};

/** Once, the first time this runs: make the role departments and fill in everyone who has none. A department an Admin deletes later does not come back by itself. */
export const syncRoleDepartmentsOnce = async () => {
  const settings = await HrSettingsModel.findOne({ key: HR_SETTINGS_KEY }).select('roleDepartmentsSyncedAt').lean();
  if (settings?.roleDepartmentsSyncedAt) return 0;
  for (const role of ROLE_DEPARTMENTS) await departmentForRole(role);
  const assigned = await assignRoleDepartments();
  await HrSettingsModel.updateOne({ key: HR_SETTINGS_KEY }, { $set: { roleDepartmentsSyncedAt: new Date() }, $setOnInsert: { key: HR_SETTINGS_KEY } }, { upsert: true });
  return assigned;
};

/** For a role change: the department the person should have afterwards (undefined = leave it as it is). */
export const departmentAfterRoleChange = async (user, newRole) => {
  const target = await departmentForRole(newRole);
  if (!target) return undefined;
  if (!user.department) return target._id;
  const current = await DepartmentModel.findById(user.department).select('name').lean();
  const wasAutomatic = !current || ROLE_DEPARTMENTS.some((r) => r.toLowerCase() === String(current.name).trim().toLowerCase() && r === user.role);
  return wasAutomatic ? target._id : undefined;
};
