import DepartmentModel from '../models/Department.js';
import UserModel from '../models/User.js';
import { friendlyMessage } from '../utils/errors.js';

const fail = (res, message) => res.status(200).json({ success: false, message });

export const listDepartments = async (req, res) => {
  try {
    const departments = await DepartmentModel.find({}).populate('managerId', 'firstName lastName email').sort({ name: 1 });
    res.json({ success: true, data: departments });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load departments'));
  }
};

export const createDepartment = async (req, res) => {
  try {
    const { name, code, managerId } = req.body;
    if (!name || !String(name).trim()) return fail(res, 'Department name is required.');
    const department = await DepartmentModel.create({ name: String(name).trim(), code: code || '', managerId: managerId || null });
    res.json({ success: true, data: department });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to create the department'));
  }
};

export const updateDepartment = async (req, res) => {
  try {
    const { name, code, managerId, active } = req.body;
    const update = {};
    if (name !== undefined) update.name = String(name).trim();
    if (code !== undefined) update.code = code;
    if (managerId !== undefined) update.managerId = managerId || null;
    if (active !== undefined) update.active = Boolean(active);

    const department = await DepartmentModel.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
    if (!department) return fail(res, 'Department not found.');
    res.json({ success: true, data: department });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update the department'));
  }
};

export const deleteDepartment = async (req, res) => {
  try {
    const department = await DepartmentModel.findByIdAndDelete(req.params.id);
    if (!department) return fail(res, 'Department not found.');
    await UserModel.updateMany({ department: department._id }, { $set: { department: null } }); // no dangling references
    res.json({ success: true, message: 'Department removed.' });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to remove the department'));
  }
};
