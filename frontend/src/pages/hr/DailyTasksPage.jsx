import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { formatLongDate } from '../../utils/dateHelper';
import PageLoader from '../../components/PageLoader';
import { TaskHistory, TaskUpdatePanel, CommentsToggle } from '../../components/hr/TaskThread';
import '../itineraries.css';
import '../../components/hr/hrShell.css';
import '../../components/hr/hrCalendar.css';

const STATUS_LABEL = { pending: 'Pending', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };
const PRIORITY_LABEL = { low: 'Low', medium: 'Medium', high: 'High' };

const MyTasks = () => {
  const { showToast } = useToast();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.getMyTasks();
      if (res.success) setTasks(res.data);
      else setLoadError(res.message || 'Your tasks could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Your tasks could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Choosing a new status (or "Add comment") opens a small box for an optional comment; nothing is saved until Save is pressed.
  const [editing, setEditing] = useState(null); // { id, status }
  const [openHistory, setOpenHistory] = useState({});
  const [saving, setSaving] = useState(false);
  const save = async (task, comment) => {
    setSaving(true);
    try {
      const res = await hrService.updateTaskStatus(task._id, editing.status, comment.trim());
      if (res.success) {
        setTasks((list) => list.map((t) => (t._id === task._id ? res.data : t)));
        setOpenHistory((o) => ({ ...o, [task._id]: true }));
        setEditing(null);
        showToast(res.message || 'Task updated.', 'success');
      } else {
        showToast(res.message || 'Could not update the task.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not update the task.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageLoader label="Loading your tasks…" />;
  if (loadError) return <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>;

  return (
    <section className="glass-panel edit-section">
      <div className="edit-section-head">
        <h3>My tasks</h3>
        <button type="button" className="btn btn-outline btn-sm" onClick={load}><RefreshCw size={14} /> Refresh</button>
      </div>
      {tasks.length === 0 ? (
        <div className="hr-empty-center"><p className="hr-soon-tag">Nothing assigned to you right now.</p></div>
      ) : (
        <div className="table-container">
          <table className="luxury-table">
            <thead><tr><th>Task</th><th>Due</th><th>Priority</th><th>Assigned by</th><th>Status</th></tr></thead>
            <tbody>
              {tasks.map((task) => (
                <React.Fragment key={task._id}>
                  <tr>
                    <td>
                      <strong>{task.title}</strong>
                      {task.description && <div className="hr-soon-tag" style={{ marginTop: 4 }}>{task.description}</div>}
                      <CommentsToggle count={(task.history || []).filter((h) => h.comment).length} open={Boolean(openHistory[task._id])} onToggle={() => setOpenHistory((o) => ({ ...o, [task._id]: !o[task._id] }))} />
                    </td>
                    <td>{task.dueDate ? formatLongDate(task.dueDate) : '—'}</td>
                    <td><span className={`hr-cal-tag ${task.priority}`}>{PRIORITY_LABEL[task.priority]}</span></td>
                    <td>{task.assignedByName}</td>
                    <td>
                      <select
                        className="form-select"
                        value={editing?.id === task._id ? editing.status : task.status}
                        aria-label={`Status for ${task.title}`}
                        onChange={(e) => (e.target.value === task.status ? setEditing(null) : setEditing({ id: task._id, status: e.target.value }))}
                      >
                        {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                      <button type="button" className="hr-task-comments-btn" style={{ marginTop: 6 }} onClick={() => setEditing({ id: task._id, status: task.status })}>Add comment</button>
                    </td>
                  </tr>
                  {editing?.id === task._id && (
                    <tr className="hr-task-extra"><td colSpan={5}><TaskUpdatePanel task={task} status={editing.status} saving={saving} onCancel={() => setEditing(null)} onSave={(comment) => save(task, comment)} /></td></tr>
                  )}
                  {openHistory[task._id] && (task.history || []).length > 0 && (
                    <tr className="hr-task-extra"><td colSpan={5}><TaskHistory history={task.history} /></td></tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

const AssignTaskForm = ({ onAssigned }) => {
  const { showToast } = useToast();
  const [employees, setEmployees] = useState([]);
  const [form, setForm] = useState({ assignedTo: '', title: '', description: '', dueDate: '', priority: 'medium' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    hrService.listEmployees().then((res) => { if (res.success) setEmployees(res.data); });
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await hrService.createTask(form);
      if (res.success) {
        showToast('Task assigned.', 'success');
        setForm({ assignedTo: '', title: '', description: '', dueDate: '', priority: 'medium' });
        onAssigned();
      } else {
        showToast(res.message || 'Could not assign the task.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not assign the task.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="glass-panel edit-section">
      <div className="edit-section-head"><h3><Plus size={16} /> Assign a task</h3></div>
      <div className="hr-onboard-grid">
        <div className="form-group">
          <label className="form-label" htmlFor="task-assignee">Assign to</label>
          <select id="task-assignee" className="form-select" value={form.assignedTo} onChange={(e) => setForm((f) => ({ ...f, assignedTo: e.target.value }))} required>
            <option value="">Select an employee</option>
            {employees.map((emp) => <option key={emp._id} value={emp._id}>{emp.firstName} {emp.lastName}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="task-title">Title</label>
          <input id="task-title" className="form-input" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} required />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="task-due">Due date</label>
          <input id="task-due" type="date" className="form-input" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="task-priority">Priority</label>
          <select id="task-priority" className="form-select" value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}>
            {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="task-description">Description</label>
        <textarea id="task-description" className="form-textarea" rows={3} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
      </div>
      <div className="page-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Assigning…' : 'Assign task'}</button>
      </div>
    </form>
  );
};

const AdminTaskBoard = ({ refreshKey }) => {
  const { showToast } = useToast();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.listAllTasks();
      if (res.success) setTasks(res.data);
      else setLoadError(res.message || 'Tasks could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Tasks could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);

  const remove = async (task) => {
    try {
      const res = await hrService.deleteTask(task._id);
      if (res.success) { showToast('Task removed.', 'success'); load(); }
      else showToast(res.message || 'Could not remove the task.', 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not remove the task.'), 'error');
    }
  };

  if (loading) return <PageLoader label="Loading the task board…" />;
  if (loadError) return <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>;

  return (
    <section className="glass-panel edit-section">
      <div className="edit-section-head">
        <h3>Every assigned task</h3>
        <button type="button" className="btn btn-outline btn-sm" onClick={load}><RefreshCw size={14} /> Refresh</button>
      </div>
      {tasks.length === 0 ? (
        <div className="hr-empty-center"><p className="hr-soon-tag">No tasks assigned yet.</p></div>
      ) : (
        <div className="table-container">
          <table className="luxury-table">
            <thead><tr><th>Task</th><th>Assigned to</th><th>Due</th><th>Priority</th><th>Status</th><th /></tr></thead>
            <tbody>
              {tasks.map((task) => (
                <React.Fragment key={task._id}>
                <tr>
                  <td>{task.title}</td>
                  <td>{task.assignedTo ? `${task.assignedTo.firstName} ${task.assignedTo.lastName}` : '—'}</td>
                  <td>{task.dueDate ? formatLongDate(task.dueDate) : '—'}</td>
                  <td><span className={`hr-cal-tag ${task.priority}`}>{PRIORITY_LABEL[task.priority]}</span></td>
                  <td>{task.status === 'done' ? <span className="hr-cal-tag present"><CheckCircle2 size={12} /> Done</span> : STATUS_LABEL[task.status]}</td>
                  <td><button type="button" className="btn btn-outline btn-sm" onClick={() => remove(task)}><Trash2 size={13} /></button></td>
                </tr>
                {(task.history || []).length > 0 && (
                  <tr className="hr-task-extra"><td colSpan={6}><details><summary className="hr-task-comments-btn">Updates and comments ({task.history.length})</summary><TaskHistory history={task.history} /></details></td></tr>
                )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

/** Everyone sees and updates their own tasks; an Admin additionally assigns tasks and sees every one of them. */
export const DailyTasksPage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">Daily Tasks</h2>
          <p className="page-subtitle">{isAdmin ? 'Assign tasks and track the whole team\'s progress.' : 'What has been assigned to you.'}</p>
        </div>
      </div>
      {isAdmin ? (
        <>
          <AssignTaskForm onAssigned={() => setRefreshKey((k) => k + 1)} />
          <AdminTaskBoard refreshKey={refreshKey} />
        </>
      ) : (
        <MyTasks />
      )}
    </div>
  );
};

export default DailyTasksPage;
