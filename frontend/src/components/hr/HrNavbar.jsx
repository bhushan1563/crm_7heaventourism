import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, ArrowLeftRight, Menu, Sun, Moon, ChevronDown, UserRound, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import Avatar from '../Avatar';
import ConfirmDialog from '../ConfirmDialog';
import NotificationBell from './NotificationBell';

// [path prefix, page title] - the HR shell's own small set of screens.
const PAGES = [
  ['/hr/attendance', 'Attendance'],
  ['/hr/leave', 'Leave Management'],
  ['/hr/tasks', 'Daily Tasks'],
  ['/hr/employees', 'Employee Management'],
  ['/hr/payroll', 'Payroll & Salary'],
  ['/hr/reports', 'Reports'],
  ['/hr/announcements', 'Announcements'],
  ['/hr/chat', 'Chat'],
  ['/hr/settings', 'Settings'],
  ['/hr/onboarding', 'Onboarding'],
  ['/hr', 'Dashboard']
];

export const HrNavbar = ({ onToggleSidebar, isMenuOpen = false }) => {
  const { user, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const menuRef = useRef(null);

  const [, title] = PAGES.find(([prefix]) => location.pathname === prefix || location.pathname.startsWith(`${prefix}/`)) || [null, 'HR Management'];
  const crumb = title === 'Dashboard' ? 'Overview' : 'HR Management';
  const fullName = user ? `${user.firstName} ${user.lastName}` : 'Admin';

  useEffect(() => setMenuOpen(false), [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <header className="app-navbar">
      <div className="navbar-left">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="navbar-menu-btn"
          aria-label="Toggle navigation menu"
          aria-expanded={isMenuOpen}
          aria-controls="hr-sidebar"
        >
          <Menu size={20} />
        </button>

        {location.pathname !== '/hr' && (
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="navbar-icon-btn navbar-back-btn"
            aria-label="Go back"
            title="Go back"
          >
            <ArrowLeft size={18} />
          </button>
        )}

        <div className="navbar-title">
          <div className="navbar-crumb">{crumb}</div>
          <h1>{title}</h1>
        </div>
      </div>

      <div className="navbar-right">
        <button type="button" onClick={() => navigate('/dashboard')} className="btn btn-secondary btn-sm navbar-crm-btn" aria-label="Back to CRM" title="Back to CRM">
          <ArrowLeftRight size={15} />
          <span className="navbar-crm-label">Back to CRM</span>
        </button>

        <NotificationBell />

        <button
          type="button"
          onClick={toggleTheme}
          className="navbar-icon-btn"
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <div className="navbar-divider" aria-hidden="true" />

        <div className="profile-menu" ref={menuRef}>
          <button
            type="button"
            className="navbar-user-pill"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Account menu"
          >
            <Avatar user={user} size={30} />
            <span className="navbar-user-text">
              <span className="navbar-user-name">{fullName}</span>
              <span className="navbar-user-role">{user?.role || 'Administrator'}</span>
            </span>
            <ChevronDown size={15} className="navbar-user-caret" aria-hidden="true" />
          </button>

          {menuOpen && (
            <div className="profile-dropdown animate-fade-in" role="menu" aria-label="Account">
              <div className="profile-dropdown-head">
                <Avatar user={user} size={42} />
                <div style={{ minWidth: 0 }}>
                  <div className="profile-dropdown-name">{fullName}</div>
                  <div className="profile-dropdown-email">{user?.email}</div>
                </div>
              </div>

              <button type="button" role="menuitem" className="profile-dropdown-item" onClick={() => navigate('/profile')}>
                <UserRound size={16} />
                <span>My Profile</span>
              </button>

              <div className="profile-dropdown-sep" />

              <button
                type="button"
                role="menuitem"
                className="profile-dropdown-item is-danger"
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmLogout(true);
                }}
              >
                <LogOut size={16} />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          logout();
        }}
        title="Sign Out"
        message="Are you sure you want to sign out from 7Heaven?"
        confirmText="Yes, Sign Out"
        cancelText="Cancel"
        isDanger={true}
      />
    </header>
  );
};

export default HrNavbar;
