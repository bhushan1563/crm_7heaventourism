import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Plus, Trash2 } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import '../../pages/itineraries.css';
import './hrShell.css';

/** Admin-only: the list of departments people can be assigned to (on Employee Management and when approving an
 * onboarding). Until at least one exists, every department dropdown in HR is empty. */
export const DepartmentsPanel = () => {
  const { showToast } = useToast();
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await hrService.listDepartments();
      if (res.success) setDepartments(res.data);
      else showToast(res.message || 'Departments could not be loaded.', 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'Departments could not be loaded.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);
  useEffect(() => { load(); }, [load]);

  const add = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const res = await hrService.createDepartment({ name: name.trim(), code: code.trim() });
      if (res.success) {
        setName('');
        setCode('');
        await load();
        showToast('Department added.', 'success');
      } else {
        showToast(res.message || 'Could not add the department.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not add the department.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (department) => {
    if (!window.confirm(`Remove the "${department.name}" department? People in it will become unassigned.`)) return;
    try {
      const res = await hrService.deleteDepartment(department._id);
      if (res.success) {
        setDepartments((list) => list.filter((d) => d._id !== department._id));
        showToast('Department removed.', 'success');
      } else {
        showToast(res.message || 'Could not remove the department.', 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not remove the department.'), 'error');
    }
  };

  return (
    <section className="glass-panel edit-section" aria-label="Departments">
      <div className="edit-section-head"><h3><Building2 size={15} /> Departments</h3></div>
      <p className="hr-queue-meta">The teams people can be assigned to. They appear in the Department dropdowns on Employee Management and when approving an onboarding.</p>

      <form onSubmit={add} className="hr-queue-actions-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div className="form-group" style={{ flex: '2 1 200px' }}>
          <label className="form-label" htmlFor="dept-name">Department name</label>
          <input id="dept-name" className="form-input" placeholder="e.g. Operations" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </div>
        <div className="form-group" style={{ flex: '1 1 100px' }}>
          <label className="form-label" htmlFor="dept-code">Code (optional)</label>
          <input id="dept-code" className="form-input" placeholder="OPS" value={code} onChange={(e) => setCode(e.target.value)} maxLength={10} />
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()} style={{ flex: '0 0 auto' }}><Plus size={15} /> Add</button>
      </form>

      {loading ? null : departments.length === 0 ? (
        <p className="hr-queue-meta">No departments yet - add your first one above.</p>
      ) : (
        <ul className="hr-dept-list">
          {departments.map((d) => (
            <li key={d._id}>
              <span><strong>{d.name}</strong>{d.code ? <span className="hr-queue-meta"> · {d.code}</span> : null}</span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => remove(d)} aria-label={`Remove ${d.name}`}><Trash2 size={13} /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default DepartmentsPanel;
