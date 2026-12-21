import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Clock,
  CalendarCheck,
  ListChecks,
  UsersRound,
  Banknote,
  BarChart3,
  Megaphone,
  MessageSquare,
  Settings as SettingsIcon,
  ShieldCheck,
  UserCheck,
  X
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePendingOnboardingCount } from '../../hooks/usePendingOnboarding';
import logo from '../../assets/logo.webp';

/** The HR Management shell's own navigation - a second, parallel sidebar, separate from the main CRM's. */
export const HrSidebar = ({ isCollapsed, isMobile = false, isOpen = false, onClose = () => {} }) => {
  const location = useLocation();
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';
  const pendingOnboarding = usePendingOnboardingCount(isAdmin);

  // Employee Management and Settings reject anyone but an Admin outright (see their own isAdmin checks) - so a
  // Sales/Ops/Viewer account never even sees an entry point it would just bounce off of.
  const items = [
    { to: '/hr', label: 'Dashboard', icon: LayoutDashboard, end: true },
    ...(isAdmin ? [{ to: '/hr/onboarding', label: 'Onboarding', icon: UserCheck, badge: pendingOnboarding }] : []),
    { to: '/hr/attendance', label: 'Attendance', icon: Clock },
    { to: '/hr/leave', label: 'Leave Management', icon: CalendarCheck },
    { to: '/hr/tasks', label: 'Daily Tasks', icon: ListChecks },
    ...(isAdmin ? [{ to: '/hr/employees', label: 'Employee Management', icon: UsersRound }] : []),
    { to: '/hr/payroll', label: 'Payroll & Salary', icon: Banknote },
    { to: '/hr/reports', label: 'Reports', icon: BarChart3 },
    { to: '/hr/announcements', label: 'Announcements', icon: Megaphone },
    { to: '/hr/chat', label: 'Chat', icon: MessageSquare },
    ...(isAdmin ? [{ to: '/hr/settings', label: 'Settings', icon: SettingsIcon }] : [])
  ];

  // Every employee can message anyone and start their own group chats freely (see Chat above) - this is a separate,
  // deliberate grant so an Admin can open and audit any thread, including those they aren't a participant in.
  const adminItems = isAdmin ? [{ to: '/hr/chat-audit', label: 'Chat Audit', icon: ShieldCheck }] : [];

  return (
    <aside id="hr-sidebar" className={`app-sidebar${isCollapsed ? ' is-collapsed' : ''}${isOpen ? ' is-open' : ''}`} aria-label="HR Management navigation">
      <div className="sidebar-brand">
        <div className="sidebar-brand-main">
          <div className="sidebar-brand-logo">
            <img src={logo} alt="7Heaven Logo" />
          </div>
          {!isCollapsed && (
            <div>
              <div className="sidebar-brand-name">HR Management</div>
              <div className="sidebar-brand-tag">7Heaven Tourism</div>
            </div>
          )}
        </div>
        {isMobile && (
          <button type="button" className="sidebar-icon-btn" onClick={onClose} title="Close menu" aria-label="Close menu" style={{ padding: '9px' }}>
            <X size={18} />
          </button>
        )}
      </div>

      <nav className="sidebar-nav" aria-label="HR navigation">
        <div className="sidebar-section-label">HR Modules</div>
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = item.end ? location.pathname === item.to : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={`sidebar-link${isActive ? ' is-active' : ''}`}
              onClick={() => isMobile && onClose()}
              title={isCollapsed ? item.label : undefined}
              aria-label={isCollapsed ? item.label : undefined}
            >
              <Icon size={18} className="sidebar-icon" />
              <span className="sidebar-label">{item.label}</span>
              {item.badge > 0 && (
                <span className="sidebar-count-badge" aria-label={`${item.badge} waiting`}>{item.badge > 99 ? '99+' : item.badge}</span>
              )}
            </NavLink>
          );
        })}
        {adminItems.length > 0 && (
          <>
            <div className="sidebar-section-label">Admin</div>
            {adminItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={`sidebar-link${isActive ? ' is-active' : ''}`}
                  onClick={() => isMobile && onClose()}
                  title={isCollapsed ? item.label : undefined}
                  aria-label={isCollapsed ? item.label : undefined}
                >
                  <Icon size={18} className="sidebar-icon" />
                  <span className="sidebar-label">{item.label}</span>
                </NavLink>
              );
            })}
          </>
        )}
      </nav>

      <div className="sidebar-footer">
        <NavLink to="/dashboard" className="hr-team-portal-badge" title="Back to the main CRM">
          <ShieldCheck size={16} />
          {!isCollapsed && <span>Team Portal</span>}
        </NavLink>
      </div>
    </aside>
  );
};

export default HrSidebar;
