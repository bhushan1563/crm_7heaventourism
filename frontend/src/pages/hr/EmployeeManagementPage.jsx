import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, LayoutGrid, List, RefreshCw, Save, Search, UserCog, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { todayIso } from '../../utils/calendarGrid';
import PageLoader from '../../components/PageLoader';
import Avatar from '../../components/hr/Avatar';
import ExportButton from '../../components/ExportButton';
import '../itineraries.css';
import '../../components/hr/hrShell.css';

const HR_STATUS_LABEL = { not_started: 'Not started', pending_verification: 'Pending', verified: 'Verified', rejected: 'Rejected' };
const HR_STATUS_TAG = { not_started: 'is-pending', pending_verification: 'is-pending', verified: 'is-verified', rejected: 'is-rejected' };

const formatTime = (iso) => (iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—');

/** A small Keka-style "in today / not in yet" presence chip - the at-a-glance fact admins actually want, without
 * having to open the full attendance report. */
const PresenceChip = ({ record }) => {
  const inToday = Boolean(record?.checkIn?.time);
  return (
    <span className={`hr-presence-chip${inToday ? ' is-in' : ' is-out'}`}>
      <span className="hr-presence-dot" aria-hidden="true" />
      {inToday ? `In · ${formatTime(record.checkIn.time)}` : 'Not in yet'}
    </span>
  );
};

const EditableCell = ({ value, onSave, placeholder }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value || '');
  const [saving, setSaving] = useState(false);

  if (!editing) {
    return (
      <button type="button" className="btn btn-outline btn-sm" onClick={() => { setDraft(value || ''); setEditing(true); }}>
        {value || placeholder}
      </button>
    );
  }
  return (
    <span style={{ display: 'inline-flex', gap: 6 }}>
      <input className="form-input" value={draft} onChange={(e) => setDraft(e.target.value)} disabled={saving} />
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={saving}
        onClick={async () => { setSaving(true); await onSave(draft); setSaving(false); setEditing(false); }}
      >
        <Save size={13} />
      </button>
    </span>
  );
};

const norm = (s) => String(s || '').trim().toLowerCase();
/** True when the department is just the role again ("Ops" / "Ops"), so showing both would repeat the same word. */
const sameWords = (department, role) => Boolean(norm(department)) && norm(department) === norm(role);

/** The detail flyout for one employee - department, employee ID and notification email, editable in place. */
const EmployeeFlyout = ({ row, departments, onSave, onClose }) => (
  <aside className="hr-emp-flyout">
    <div className="hr-emp-flyout-head">
      <Avatar firstName={row.firstName} lastName={row.lastName} avatar={row.avatar} size={48} />
      <div className="hr-emp-flyout-headtext">
        <h3>{row.firstName} {row.lastName}</h3>
        <p>{row.role}</p>
      </div>
      <button type="button" className="hr-chat-widget-icon-btn" onClick={onClose} aria-label="Close details"><X size={18} /></button>
    </div>
    <dl className="hr-emp-flyout-list">
      <div><dt>Employee Code</dt><dd><EditableCell value={row.employeeId} placeholder="Set ID" onSave={(v) => onSave(row, { employeeId: v })} /></dd></div>
      <div>
        <dt>Department</dt>
        <dd>
          <select className="form-select" value={row.department?._id || ''} aria-label={`Department for ${row.firstName} ${row.lastName}`} onChange={(e) => onSave(row, { department: e.target.value })}>
            <option value="">{departments.length ? '—' : 'No departments yet - add them in HR Settings'}</option>
            {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
          </select>
        </dd>
      </div>
      <div><dt>Email</dt><dd>{row.email}</dd></div>
      <div><dt>HR status</dt><dd><span className={`hr-status-chip ${HR_STATUS_TAG[row.hrStatus]}`}>{HR_STATUS_LABEL[row.hrStatus]}</span></dd></div>
      <div><dt>Notification email</dt><dd><EditableCell value={row.notificationEmail} placeholder="Set email" onSave={(v) => onSave(row, { notificationEmail: v })} /></dd></div>
    </dl>
  </aside>
);

/** Admin-only: the HR view of every account - department, employee ID and notification email. Creating a new
 * account itself stays on the existing Users screen. Card View (Keka-style directory) is the default, with a
 * Table View for a dense, all-at-once look at the same data. */
export const EmployeeManagementPage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';
  const { showToast } = useToast();
  const [rows, setRows] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [todayByUser, setTodayByUser] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [view, setView] = useState('card');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [presenceFilter, setPresenceFilter] = useState('all');
  const [selectedId, setSelectedId] = useState(null);

  const load = useCallback(async () => {
    if (!isAdmin) { setLoading(false); return; }
    setLoading(true);
    setLoadError('');
    try {
      const today = todayIso();
      const [employees, depts, attendance] = await Promise.all([
        hrService.listEmployees(),
        hrService.listDepartments(),
        hrService.getAttendanceReport({ from: today, to: today })
      ]);
      if (employees.success) setRows(employees.data);
      else setLoadError(employees.message || 'The employee list could not be loaded.');
      if (depts.success) setDepartments(depts.data);
      if (attendance.success) setTodayByUser(Object.fromEntries(attendance.data.map((r) => [String(r.user?._id || r.user), r])));
    } catch (err) {
      setLoadError(getErrorMessage(err, 'The employee list could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);
  useEffect(() => { load(); }, [load]);

  const save = async (row, patch) => {
    try {
      const res = await hrService.updateEmployee(row._id, patch);
      if (res.success) {
        showToast('Employee updated.', 'success');
        setRows((list) => list.map((r) => (r._id === row._id ? res.data : r)));
      } else {
        showToast(res.message || 'Could not update the employee.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not update the employee.'), 'error');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (deptFilter && String(row.department?._id || '') !== deptFilter) return false;
      const inToday = Boolean(todayByUser[String(row._id)]?.checkIn?.time);
      if (presenceFilter === 'in' && !inToday) return false;
      if (presenceFilter === 'out' && inToday) return false;
      if (!q) return true;
      return `${row.firstName} ${row.lastName} ${row.email}`.toLowerCase().includes(q);
    });
  }, [rows, search, deptFilter, presenceFilter, todayByUser]);

  const inTodayCount = useMemo(() => rows.filter((r) => todayByUser[String(r._id)]?.checkIn?.time).length, [rows, todayByUser]);

  const selected = rows.find((r) => r._id === selectedId) || null;

  const exportData = useMemo(() => filtered.map((row) => ({
    'Name': `${row.firstName} ${row.lastName}`,
    'Email': row.email,
    'Role': row.role,
    'HR status': HR_STATUS_LABEL[row.hrStatus] || row.hrStatus,
    'Department': row.department?.name || '',
    'Employee ID': row.employeeId || '',
    'Notification email': row.notificationEmail || ''
  })), [filtered]);

  if (!isAdmin) {
    return (
      <div className="hr-soon" role="alert">
        <AlertCircle size={28} />
        <p>Employee Management is for administrators only.</p>
      </div>
    );
  }

  if (loading) return <PageLoader label="Loading employees…" />;

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">Employee Management</h2>
          <p className="page-subtitle">Department, employee ID and notification email for every account. To add a brand new account, use <Link to="/users">User Management</Link>.</p>
        </div>
        <div className="page-actions">
          <ExportButton
            moduleName="hr_employees"
            data={exportData}
            excelFilename="7Heaven_Employees.xlsx"
            csvFilename="7Heaven_Employees.csv"
            pdfTitle="7Heaven Employee Directory"
          />
          <button type="button" className="btn btn-outline" onClick={load}><RefreshCw size={15} /> Refresh</button>
        </div>
      </div>

      {loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : (
        <>
          <div className="hr-emp-presence-bar" role="group" aria-label="Filter by today's presence">
            <button type="button" className={`hr-emp-presence-tab${presenceFilter === 'all' ? ' is-active' : ''}`} onClick={() => setPresenceFilter('all')}>
              All <span className="hr-chat-tab-count">{rows.length}</span>
            </button>
            <button type="button" className={`hr-emp-presence-tab is-in${presenceFilter === 'in' ? ' is-active' : ''}`} onClick={() => setPresenceFilter('in')}>
              <span className="hr-presence-dot" aria-hidden="true" /> In today <span className="hr-chat-tab-count">{inTodayCount}</span>
            </button>
            <button type="button" className={`hr-emp-presence-tab is-out${presenceFilter === 'out' ? ' is-active' : ''}`} onClick={() => setPresenceFilter('out')}>
              <span className="hr-presence-dot" aria-hidden="true" /> Not in yet <span className="hr-chat-tab-count">{rows.length - inTodayCount}</span>
            </button>
          </div>

          <div className="hr-emp-toolbar">
            <div className="hr-emp-search">
              <Search size={15} />
              <input className="form-input" placeholder="Search by name or email" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search employees" />
            </div>
            <select className="form-select" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} aria-label="Filter by department">
              <option value="">All departments</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
            <div className="hr-view-toggle" role="group" aria-label="Choose view">
              <button type="button" className={`hr-view-toggle-btn${view === 'card' ? ' is-active' : ''}`} onClick={() => setView('card')}><LayoutGrid size={14} /> Card View</button>
              <button type="button" className={`hr-view-toggle-btn${view === 'table' ? ' is-active' : ''}`} onClick={() => setView('table')}><List size={14} /> Table View</button>
            </div>
          </div>

          <div className="hr-emp-layout">
            {view === 'card' ? (
              <div className="hr-emp-grid">
                {filtered.map((row) => (
                  <button type="button" key={row._id} className={`hr-emp-card${selectedId === row._id ? ' is-selected' : ''}`} onClick={() => setSelectedId(row._id)}>
                    <Avatar firstName={row.firstName} lastName={row.lastName} avatar={row.avatar} size={44} />
                    <span className="hr-emp-card-name">{row.firstName} {row.lastName}</span>
                    <span className="hr-emp-card-role">{row.role}</span>
                    {/* A person who came from the CRM already has their department as their role ("Ops"): say it once, not twice. */}
                    {sameWords(row.department?.name, row.role) ? null : <span className="hr-emp-card-dept">{row.department?.name || 'Unassigned'}</span>}
                    <PresenceChip record={todayByUser[String(row._id)]} />
                    <span className={`hr-status-chip ${HR_STATUS_TAG[row.hrStatus]}`}>{HR_STATUS_LABEL[row.hrStatus]}</span>
                  </button>
                ))}
                {filtered.length === 0 && <div className="hr-panel-empty" style={{ gridColumn: '1 / -1' }}><p className="hr-soon-tag">No employees match that search.</p></div>}
              </div>
            ) : (
              <div className="table-container">
                <table className="luxury-table">
                  <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Today</th><th>HR status</th><th>Department</th><th>Employee ID</th><th>Notification email</th></tr></thead>
                  <tbody>
                    {filtered.map((row) => (
                      <tr key={row._id}>
                        <td><UserCog size={14} /> {row.firstName} {row.lastName}</td>
                        <td>{row.email}</td>
                        <td>{row.role}</td>
                        <td><PresenceChip record={todayByUser[String(row._id)]} /></td>
                        <td>{HR_STATUS_LABEL[row.hrStatus]}</td>
                        <td>
                          <select className="form-select" value={row.department?._id || ''} aria-label={`Department for ${row.firstName} ${row.lastName}`} onChange={(e) => save(row, { department: e.target.value })}>
                            <option value="">{departments.length ? "—" : "No departments yet"}</option>
                            {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                          </select>
                        </td>
                        <td><EditableCell value={row.employeeId} placeholder="Set ID" onSave={(v) => save(row, { employeeId: v })} /></td>
                        <td><EditableCell value={row.notificationEmail} placeholder="Set email" onSave={(v) => save(row, { notificationEmail: v })} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {view === 'card' && selected && (
              <EmployeeFlyout row={selected} departments={departments} onSave={save} onClose={() => setSelectedId(null)} />
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default EmployeeManagementPage;
