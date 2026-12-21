import DailyTaskModel from '../models/DailyTask.js';
import UserModel from '../models/User.js';
import { notifyUser } from '../utils/notify.js';
import { friendlyMessage } from '../utils/errors.js';
import { isAdminRole } from '../utils/security.js';

const fail = (res, message) => res.status(200).json({ success: false, message });
const PRIORITIES = ['low', 'medium', 'high'];
const STATUSES = ['pending', 'in_progress', 'done', 'cancelled'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const STATUS_WORDS = { pending: 'Pending', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };
const MAX_COMMENT = 500;
const MAX_HISTORY = 100;

export const createTask = async (req, res) => {
  try {
    const { assignedTo, title, description, dueDate, priority } = req.body;
    if (!String(title || '').trim()) return fail(res, 'Please give the task a title.');

    const employee = await UserModel.findOne({ _id: assignedTo, deleted: false });
    if (!employee) return fail(res, 'Please choose who this task is for.');

    const task = await DailyTaskModel.create({
      title: String(title).trim(),
      description: String(description || '').trim(),
      assignedTo,
      assignedBy: req.user._id,
      assignedByName: `${req.user.firstName} ${req.user.lastName}`.trim(),
      dueDate: DATE_PATTERN.test(dueDate || '') ? dueDate : '',
      priority: PRIORITIES.includes(priority) ? priority : 'medium'
    });
    notifyUser(assignedTo, {
      type: 'task_assigned',
      title: `New task: ${task.title}`,
      body: task.dueDate ? `Due ${task.dueDate}` : '',
      link: '/hr/tasks'
    }).catch(() => {});
    res.json({ success: true, message: 'Task assigned.', data: task });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to assign the task'));
  }
};

export const listMyTasks = async (req, res) => {
  try {
    const tasks = await DailyTaskModel.find({ assignedTo: req.user._id }).sort({ createdAt: -1 });
    res.json({ success: true, data: tasks });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load your tasks'));
  }
};

/** Every task, for the admin board - optionally filtered to one person. */
export const listAllTasks = async (req, res) => {
  try {
    const query = {};
    if (req.query.assignedTo) query.assignedTo = req.query.assignedTo;
    if (req.query.status && STATUSES.includes(req.query.status)) query.status = req.query.status;
    const tasks = await DailyTaskModel.find(query).populate('assignedTo', 'firstName lastName email avatar').sort({ createdAt: -1 });
    res.json({ success: true, data: tasks });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load tasks'));
  }
};

export const updateTask = async (req, res) => {
  try {
    const { title, description, dueDate, priority, assignedTo } = req.body;
    const update = {};
    if (title !== undefined) {
      if (!String(title).trim()) return fail(res, 'Please give the task a title.');
      update.title = String(title).trim();
    }
    if (description !== undefined) update.description = String(description).trim();
    if (dueDate !== undefined) update.dueDate = DATE_PATTERN.test(dueDate || '') ? dueDate : '';
    if (priority !== undefined && PRIORITIES.includes(priority)) update.priority = priority;
    if (assignedTo !== undefined) update.assignedTo = assignedTo;

    const task = await DailyTaskModel.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
    if (!task) return fail(res, 'Task not found.');
    res.json({ success: true, message: 'Task updated.', data: task });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update the task'));
  }
};

/** The assignee updates their own task's status; an Admin may update anyone's - not a role-based right, so no
 * checkRights here (see routes/dailyTaskRoutes.js and routes-rights.test.js's NO_RIGHTS_TAG). */
export const updateTaskStatus = async (req, res) => {
  try {
    const { status, comment } = req.body;
    if (!STATUSES.includes(status)) return fail(res, 'That is not a valid status.');
    const note = String(comment ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, MAX_COMMENT);

    const task = await DailyTaskModel.findById(req.params.id);
    if (!task) return fail(res, 'Task not found.');
    if (!isAdminRole(req.user.role) && String(task.assignedTo) !== String(req.user._id)) {
      return fail(res, 'Permission Denied: this task was not assigned to you.');
    }

    const changed = task.status !== status;
    if (!changed && !note) return res.json({ success: true, message: 'Nothing to change.', data: task });

    // Keep what happened: the status change (if any) and the comment (if any), with who and when.
    const actorName = `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || 'Someone';
    task.history.push({ at: new Date(), by: req.user._id, byName: actorName, fromStatus: task.status, toStatus: status, comment: note });
    if (task.history.length > MAX_HISTORY) task.history = task.history.slice(-MAX_HISTORY);
    task.status = status;
    task.completedAt = status === 'done' ? new Date() : null;
    await task.save();

    // Tell the other person: the assignee updating their task tells whoever gave it to them; an Admin updating someone's task
    // tells the assignee.
    const toNotify = String(task.assignedTo) === String(req.user._id) ? task.assignedBy : task.assignedTo;
    if (toNotify && String(toNotify) !== String(req.user._id)) {
      notifyUser(toNotify, {
        type: 'task_updated',
        title: changed ? `${actorName} marked "${task.title}" as ${STATUS_WORDS[status]}` : `${actorName} commented on "${task.title}"`,
        body: note.slice(0, 120),
        link: '/hr/tasks',
        meta: { senderName: actorName }
      }).catch(() => {});
    }
    res.json({ success: true, message: changed ? 'Task updated.' : 'Comment added.', data: task });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update the task'));
  }
};

export const deleteTask = async (req, res) => {
  try {
    const task = await DailyTaskModel.findByIdAndDelete(req.params.id);
    if (!task) return fail(res, 'Task not found.');
    res.json({ success: true, message: 'Task removed.' });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to remove the task'));
  }
};
