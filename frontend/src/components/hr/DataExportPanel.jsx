import React, { useState } from 'react';
import { Database, FileSpreadsheet, FileText, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { saveAllData } from '../../utils/fullExport';
import ConfirmDialog from '../ConfirmDialog';
import './hrShell.css';

const isAdmin = (user) => user?.role === 'Admin' || user?.role === 'SuperAdmin';

/** Settings card, Admins only: one click saves every table of the app (customers, quotations, staff, attendance, chats, ...) as an
 * Excel workbook (a sheet per table) or as a single CSV. Asks first, because the file holds private details. */
export const DataExportPanel = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [kind, setKind] = useState(null); // 'xlsx' | 'csv' while the question is open
  const [busy, setBusy] = useState(false);

  if (!isAdmin(user)) return null;

  const run = async () => {
    const chosen = kind;
    setBusy(true);
    try {
      const res = await hrService.getAllAppData();
      if (!res.success) throw new Error(res.message || 'Could not prepare the data.');
      await saveAllData(res, chosen);
      const rows = res.collections.reduce((n, c) => n + c.rows.length, 0);
      showToast(`Downloaded ${res.collections.length} tables (${rows.toLocaleString()} rows).`, 'success');
      setKind(null);
    } catch (error) {
      showToast(getErrorMessage(error, 'Could not download the data. Please try again.'), 'error');
      setKind(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass-panel edit-section hr-data-export-card" aria-labelledby="data-export-title">
      <div className="edit-section-head">
        <h3 id="data-export-title"><Database size={15} /> Download all app data</h3>
        <span className="hr-status-chip is-pending">Admins only</span>
      </div>
      <p className="hr-queue-meta">
        One click saves everything in the app: clients, quotations, bookings, staff and their login emails, attendance, leave, payslips, chats and more.
        Excel gives one sheet per table; the CSV puts every table, one after another, in a single file.
      </p>
      <p className="hr-queue-meta hr-data-export-note">
        <ShieldAlert size={13} /> Passwords are stored scrambled, so the file shows the scrambled form - not the real password. Photos and the email password are not included. Keep the file private.
      </p>
      <div className="page-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setKind('xlsx')}><FileSpreadsheet size={15} /> Download Excel (all sheets)</button>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setKind('csv')}><FileText size={15} /> Download single CSV</button>
      </div>

      <ConfirmDialog
        isOpen={Boolean(kind)}
        onClose={() => !busy && setKind(null)}
        onConfirm={run}
        isLoading={busy}
        title="Download all app data?"
        message="The file contains your customers' and staff members' private details and the scrambled passwords. Only save it somewhere safe, and never send it to anyone you do not trust. The other Admins will be told that you downloaded it."
        confirmText={busy ? 'Preparing…' : 'Yes, download'}
        cancelText="Cancel"
      />
    </section>
  );
};

export default DataExportPanel;
