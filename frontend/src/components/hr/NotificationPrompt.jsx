import React, { useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { enableBrowserPush, isNotificationSupported, needsIosInstall, notificationPermission } from '../../services/webPush';
import './hrShell.css';

const SNOOZE_KEY = 'hr:notif-prompt-until';
const snoozed = () => { try { return Date.now() < Number(localStorage.getItem(SNOOZE_KEY) || 0); } catch { return false; } };
const snooze = (days) => { try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + days * 86400000)); } catch { /* ignore */ } };

/** A friendly one-line invitation to get notifications, shown only while the browser has not been asked yet (never after
 * the person allowed or blocked them, and not for 3 days after "Not now"). The permission itself is requested only when the
 * button is pressed - browsers require that, and it is the polite way. On an iPhone browser tab (which cannot receive
 * them) it explains the Home Screen step instead. */
export const NotificationPrompt = () => {
  const { showToast } = useToast();
  const [hidden, setHidden] = useState(snoozed());
  const iosTab = needsIosInstall();

  if (hidden || (!iosTab && (!isNotificationSupported() || notificationPermission() !== 'default'))) return null;

  const turnOn = async () => {
    const ok = await enableBrowserPush();
    if (ok) showToast('Notifications are on. You will get a popup for new messages, even when this tab is in the background.', 'success');
    else snooze(3);
    setHidden(true);
  };
  const later = () => { snooze(3); setHidden(true); };

  return (
    <div className="hr-notify-prompt" role="region" aria-label="Turn on notifications">
      <BellRing size={18} aria-hidden="true" />
      <span className="hr-notify-prompt-text">
        {iosTab
          ? 'To get message notifications on iPhone: tap Share, choose "Add to Home Screen", then open the app from your Home Screen.'
          : 'Get a popup when someone messages you - even when this tab is in the background or closed.'}
      </span>
      {!iosTab && <button type="button" className="btn btn-primary btn-sm" onClick={turnOn}>Turn on</button>}
      <button type="button" className="hr-popup-close" onClick={later} aria-label="Not now"><X size={16} /></button>
    </div>
  );
};

export default NotificationPrompt;
