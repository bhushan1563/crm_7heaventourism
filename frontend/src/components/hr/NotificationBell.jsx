import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, Check, BellPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import notificationService from '../../services/notificationService';
import { getSocket } from '../../services/socket';
import { isPushSupported, enableBrowserPush } from '../../services/webPush';
import './hrShell.css';

const timeAgo = (iso) => {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
};

/** The notification bell: polls on open/mount, and - when a live socket connection is available - updates the
 * moment something happens (a chat message, a leave decision, a new payslip, an announcement). Works perfectly
 * well on polling alone where no socket connection is available (e.g. a serverless deployment). */
export const NotificationBell = () => {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const menuRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const res = await notificationService.list();
      if (res.success) {
        setItems(res.data.notifications);
        setUnreadCount(res.data.unreadCount);
      }
    } catch {
      // the bell staying stale for a moment is not worth bothering the person with an error
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let active = true;
    let socket = null;
    const onNotification = (notification) => {
      setItems((list) => [notification, ...list].slice(0, 50));
      setUnreadCount((count) => count + 1);
    };
    Promise.resolve(getSocket(token)).then((s) => {
      if (!s || !active) return;
      socket = s;
      socket.on('notification', onNotification);
    });
    return () => {
      active = false;
      socket?.off('notification', onNotification);
    };
  }, [token]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const openItem = async (item) => {
    if (!item.read) {
      try { await notificationService.markRead(item._id); } catch { /* best-effort */ }
      setItems((list) => list.map((n) => (n._id === item._id ? { ...n, read: true } : n)));
      setUnreadCount((count) => Math.max(0, count - 1));
    }
    setOpen(false);
    if (item.link) navigate(item.link);
  };

  const markAll = async () => {
    try {
      await notificationService.markAllRead();
      setItems((list) => list.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
    } catch { /* best-effort */ }
  };

  const [pushEnabled, setPushEnabled] = useState(false);
  const enablePush = async () => {
    const ok = await enableBrowserPush();
    setPushEnabled(ok);
  };

  return (
    <div className="profile-menu" ref={menuRef}>
      <button
        type="button"
        className="navbar-icon-btn"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
      >
        {unreadCount > 0 ? <BellRing size={18} /> : <Bell size={18} />}
        {unreadCount > 0 && <span className="hr-bell-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>}
      </button>

      {open && (
        <div className="profile-dropdown animate-fade-in hr-bell-dropdown" role="menu" aria-label="Notifications">
          <div className="hr-bell-head">
            <strong>Notifications</strong>
            <span style={{ display: 'flex', gap: 6 }}>
              {isPushSupported() && !pushEnabled && (
                <button type="button" className="btn btn-outline btn-sm" onClick={enablePush}><BellPlus size={13} /> Enable</button>
              )}
              {unreadCount > 0 && (
                <button type="button" className="btn btn-outline btn-sm" onClick={markAll}><Check size={13} /> Mark all read</button>
              )}
            </span>
          </div>
          {items.length === 0 ? (
            <p className="hr-bell-empty">No notifications yet.</p>
          ) : (
            <div className="hr-bell-list">
              {items.map((item) => (
                <button type="button" key={item._id} className={`hr-bell-item ${item.read ? '' : 'is-unread'}`} onClick={() => openItem(item)}>
                  <span className="hr-bell-item-title">{item.title}</span>
                  {item.body && <span className="hr-bell-item-body">{item.body}</span>}
                  <span className="hr-bell-item-time">{timeAgo(item.createdAt)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
