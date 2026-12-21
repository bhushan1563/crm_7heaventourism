import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, BellRing, Check, Settings as SettingsIcon, ArrowLeft } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import notificationService from '../../services/notificationService';
import hrService from '../../services/hrService';
import { getSocket } from '../../services/socket';
import { getActiveChat } from '../../utils/activeChat';
import { refreshBrowserPush, showSystemNotification } from '../../services/webPush';
import NotificationPopups from './NotificationPopups';
import NotificationSettings from './NotificationSettings';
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
  const location = useLocation();
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState('list'); // 'list' | 'settings'
  const [popups, setPopups] = useState([]);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const menuRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const res = await notificationService.list();
      if (res.success) {
        // Notifications for the page the person is already on are done with (they can see it): drop them right away.
        const here = pathRef.current;
        const onThisPage = res.data.notifications.filter((n) => n.link === here);
        if (onThisPage.length) notificationService.seen(here).catch(() => {});
        setItems(onThisPage.length ? res.data.notifications.filter((n) => n.link !== here) : res.data.notifications);
        setUnreadCount(Math.max(0, res.data.unreadCount - onThisPage.filter((n) => !n.read).length));
      }
    } catch {
      // the bell staying stale for a moment is not worth bothering the person with an error
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Keeps an already-allowed device's push subscription fresh (the browser may have dropped it).
  useEffect(() => { refreshBrowserPush(); }, []);

  useEffect(() => {
    let active = true;
    let socket = null;
    const onNotification = (notification) => {
      // A chat message for the conversation that is open and in front of the person is already being read: it
      // never reaches the bell (and whatever the server stored for it is cleared).
      const openChat = getActiveChat();
      if (notification.type === 'chat_message' && openChat && notification.link === `/hr/chat/${openChat}` && document.visibilityState === 'visible') {
        hrService.markThreadRead(openChat).catch(() => {});
        return;
      }
      setItems((list) => [notification, ...list.filter((n) => n._id !== notification._id)].slice(0, 50));
      setUnreadCount((count) => count + 1);
      // The popup: inside the app (never twice for the same notification), and a system notification when the app is
      // switched away from.
      if (document.visibilityState === 'visible') {
        setPopups((list) => (list.some((p) => p._id === notification._id) ? list : [notification, ...list].slice(0, 3)));
      }
      showSystemNotification(notification);
    };
    // The person read the conversation (here or on another device): its notifications leave the bell.
    const onRemoved = ({ link }) => {
      setPopups((list) => list.filter((p) => p.link !== link));
      setItems((list) => {
        const kept = list.filter((n) => n.link !== link);
        setUnreadCount(kept.filter((n) => !n.read).length);
        return kept;
      });
    };
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    Promise.resolve(getSocket(token)).then((s) => {
      if (!s || !active) return;
      socket = s;
      socket.on('notification', onNotification);
      socket.on('notification:removed', onRemoved);
      socket.on('connect', load); // anything missed while the connection was down
    });
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
      socket?.off('notification', onNotification);
      socket?.off('notification:removed', onRemoved);
      socket?.off('connect', load);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, load]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const dismissPopup = useCallback((id) => setPopups((list) => list.filter((p) => p._id !== id)), []);

  // Opening the page a notification points to (from the sidebar, a popup, a phone tap, anywhere) finishes every
  // notification for that page: they leave the bell and the popups, here and on the person's other devices.
  // Runs when the person ARRIVES at a page, not when something new arrives while they are on it (a page that does not
  // refresh itself would otherwise swallow the news unseen).
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => {
    const here = location.pathname;
    const matching = itemsRef.current.filter((n) => n.link === here);
    setPopups((list) => (list.some((p) => p.link === here) ? list.filter((p) => p.link !== here) : list));
    if (!matching.length) return;
    setItems((list) => list.filter((n) => n.link !== here));
    setUnreadCount((count) => Math.max(0, count - matching.filter((n) => !n.read).length));
    notificationService.seen(here).catch(() => {});
  }, [location.pathname]);

  // The service worker talks to the open app: a notification was tapped (go there), or a push arrived while the app
  // is in front (refresh the list in case the live connection was down).
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    const onMessage = (event) => {
      if (event.data?.type === 'navigate' && event.data.link) navigate(event.data.link);
      if (event.data?.type === 'push-received') load();
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate, load]);

  // Checking a notification takes it out of the bell (it is not kept around as "read").
  const openItem = async (item) => {
    setItems((list) => list.filter((n) => n._id !== item._id));
    if (!item.read) setUnreadCount((count) => Math.max(0, count - 1));
    dismissPopup(item._id);
    setOpen(false);
    notificationService.remove(item._id).catch(() => { /* best-effort: it is already gone from view */ });
    if (item.link) navigate(item.link);
  };

  const markAll = async () => {
    setItems([]);
    setUnreadCount(0);
    try { await notificationService.clearAll(); } catch { /* best-effort */ }
  };

  return (
    <div className="profile-menu" ref={menuRef}>
      <button
        type="button"
        className="navbar-icon-btn"
        onClick={() => { setOpen((v) => !v); setView('list'); }}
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
            <strong>{view === 'settings' ? 'Notification settings' : 'Notifications'}</strong>
            <span style={{ display: 'flex', gap: 6 }}>
              {view === 'settings' ? (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setView('list')}><ArrowLeft size={13} /> Back</button>
              ) : (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setView('settings')} aria-label="Notification settings" title="Notification settings"><SettingsIcon size={13} /></button>
              )}
              {view === 'list' && items.length > 0 && (
                <button type="button" className="btn btn-outline btn-sm" onClick={markAll}><Check size={13} /> Clear all</button>
              )}
            </span>
          </div>
          {view === 'settings' ? (
            <NotificationSettings />
          ) : items.length === 0 ? (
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
      <NotificationPopups items={popups} onOpen={openItem} onDismiss={dismissPopup} />
    </div>
  );
};

export default NotificationBell;
