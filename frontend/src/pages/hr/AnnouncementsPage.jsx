import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Megaphone, Pencil, Pin, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { timeAgo } from '../../utils/timeAgo';
import Avatar from '../../components/hr/Avatar';
import PageLoader from '../../components/PageLoader';
import '../itineraries.css';
import '../../components/hr/hrShell.css';

const EMPTY_FORM = { title: '', body: '', pinned: false };
const TONES = ['blue', 'purple', 'green', 'orange', 'pink'];
const toneFor = (id) => TONES[[...String(id)].reduce((sum, c) => sum + c.charCodeAt(0), 0) % TONES.length];

const AnnouncementForm = ({ initial, onCancel, onSave }) => {
  const [form, setForm] = useState(initial || EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try { await onSave(form); } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="glass-panel edit-section">
      <div className="form-group">
        <label className="form-label" htmlFor="ann-title">Title</label>
        <input id="ann-title" className="form-input" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} required />
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor="ann-body">Announcement</label>
        <textarea id="ann-body" className="form-textarea" rows={4} value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} required />
      </div>
      <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input type="checkbox" checked={form.pinned} onChange={(e) => setForm((f) => ({ ...f, pinned: e.target.checked }))} /> Pin to top
      </label>
      <div className="page-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button type="button" className="btn btn-outline" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
};

/** Announcements list for everyone; admins can post, edit, pin and delete. */
export const AnnouncementsPage = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.listAnnouncements();
      if (res.success) setItems(res.data);
      else setLoadError(res.message || 'Announcements could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Announcements could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (form) => {
    try {
      const res = await hrService.createAnnouncement(form);
      if (res.success) { showToast('Announcement posted.', 'success'); setCreating(false); load(); }
      else showToast(res.message || 'Could not post the announcement.', 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not post the announcement.'), 'error');
    }
  };

  const update = async (form) => {
    try {
      const res = await hrService.updateAnnouncement(editing._id, form);
      if (res.success) { showToast('Announcement updated.', 'success'); setEditing(null); load(); }
      else showToast(res.message || 'Could not update the announcement.', 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not update the announcement.'), 'error');
    }
  };

  const remove = async (item) => {
    try {
      const res = await hrService.deleteAnnouncement(item._id);
      if (res.success) { showToast('Announcement removed.', 'success'); load(); }
      else showToast(res.message || 'Could not remove the announcement.', 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not remove the announcement.'), 'error');
    }
  };

  const quickTogglePin = async (item) => {
    try {
      const res = await hrService.updateAnnouncement(item._id, { pinned: !item.pinned });
      if (res.success) load();
      else showToast(res.message || 'Could not update the announcement.', 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not update the announcement.'), 'error');
    }
  };

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">Announcements</h2>
          <p className="page-subtitle">Company-wide updates, pinned ones first.</p>
        </div>
        {isAdmin && !creating && (
          <div className="page-actions">
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} /> New announcement</button>
          </div>
        )}
      </div>

      {creating && <AnnouncementForm onCancel={() => setCreating(false)} onSave={create} />}
      {editing && <AnnouncementForm initial={editing} onCancel={() => setEditing(null)} onSave={update} />}

      {loading ? (
        <PageLoader label="Loading announcements…" />
      ) : loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : items.length === 0 ? (
        <div className="hr-panel-empty"><Sparkles size={22} /><p className="hr-soon-tag">No announcements yet - the team page is quiet for now.</p></div>
      ) : (
        <div className="hr-announce-grid">
          {items.map((item) => {
            const [first, ...rest] = (item.createdByName || '').split(' ');
            const tone = toneFor(item._id);
            return (
              <div className={`hr-announce-card tone-${tone}${item.pinned ? ' is-pinned' : ''}`} key={item._id}>
                <div className="hr-announce-head">
                  <span className={`hr-announce-icon tone-${tone}`}><Megaphone size={18} /></span>
                  <h3>{item.title}</h3>
                  {item.pinned && <span className="hr-announce-pin-tag"><Pin size={11} /> Pinned</span>}
                </div>
                <p className="hr-announce-body">{item.body}</p>
                <div className="hr-announce-foot">
                  <span className="hr-announce-author">
                    <Avatar firstName={first} lastName={rest.join(' ')} size={24} />
                    <span>{item.createdByName}</span>
                  </span>
                  <span className="hr-announce-time" title={item.createdAt ? new Date(item.createdAt).toLocaleString() : undefined}>{timeAgo(item.createdAt)}</span>
                </div>
                {isAdmin && (
                  <div className="hr-announce-actions">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditing(item)}><Pencil size={13} /> Edit</button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => quickTogglePin(item)}><Pin size={13} /> {item.pinned ? 'Unpin' : 'Pin'}</button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => remove(item)}><Trash2 size={13} /> Delete</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AnnouncementsPage;
