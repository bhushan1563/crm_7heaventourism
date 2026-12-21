import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import Avatar from './Avatar';
import './hrShell.css';

const POPUP_MS = 7000;

const clock = (iso) => {
  const d = new Date(iso || Date.now());
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

const splitName = (full = '') => {
  const [first = '', ...rest] = String(full).trim().split(/\s+/);
  return { first, last: rest.join(' ') };
};

const Popup = ({ item, onOpen, onDismiss }) => {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(item._id), POPUP_MS);
    return () => clearTimeout(timer);
  }, [item._id, onDismiss]);

  const sender = item.meta?.senderName || '';
  const { first, last } = splitName(sender || item.title);
  return (
    <div className="hr-popup" role="status">
      <button type="button" className="hr-popup-main" onClick={() => onOpen(item)} aria-label={`Open: ${item.title}`}>
        <Avatar firstName={first} lastName={last} avatar={item.meta?.senderAvatar || ''} size={38} />
        <span className="hr-popup-text">
          <span className="hr-popup-title">{sender || item.title}</span>
          {item.meta?.conversationName && <span className="hr-popup-conv">in {item.meta.conversationName}</span>}
          {item.body && <span className="hr-popup-body">{item.body}</span>}
          <span className="hr-popup-time">{clock(item.createdAt)}</span>
        </span>
      </button>
      <span className="hr-popup-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpen(item)}>View</button>
        <button type="button" className="hr-popup-close" onClick={() => onDismiss(item._id)} aria-label="Dismiss"><X size={15} /></button>
      </span>
    </div>
  );
};

/** In-app notification popups: a small stack at the top of the screen (a full-width strip on phones) for an event that
 * arrives while the person is using the app. Rendered into <body> so no header or panel can clip or cover it. */
export const NotificationPopups = ({ items, onOpen, onDismiss }) => {
  if (!items.length || typeof document === 'undefined') return null;
  return createPortal(
    <div className="hr-popup-stack" aria-live="polite">
      {items.map((item) => <Popup key={item._id} item={item} onOpen={onOpen} onDismiss={onDismiss} />)}
    </div>,
    document.body
  );
};

export default NotificationPopups;
