import React from 'react';
import { Link } from 'react-router-dom';
import { Settings, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import DataExportPanel from '../components/hr/DataExportPanel';
import './itineraries.css';
import '../components/hr/hrShell.css';

/** The CRM's own Settings screen (Admins only). For now it holds "Download all app data"; the HR policy settings stay under HR Management. */
export const SettingsPage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';

  if (!isAdmin) {
    return (
      <div className="hr-page">
        <div className="glass-panel edit-section"><p className="hr-queue-meta"><ShieldAlert size={14} /> Settings are for administrators only.</p></div>
      </div>
    );
  }

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title"><Settings size={18} /> Settings</h2>
          <p className="page-subtitle">App-wide options for administrators. Work week, shifts and the email account are under <Link to="/hr/settings">HR Settings</Link>.</p>
        </div>
      </div>
      <DataExportPanel />
    </div>
  );
};

export default SettingsPage;
