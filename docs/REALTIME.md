# Live chat and notifications

How messages and alerts reach people without a refresh, on desktop and phone.

## How it works (one pipeline)

1. A person sends a message (`POST /api/hr/chat/threads/:id/messages`). The server checks the login and that they belong to
   the conversation, **saves it to the database first**, and only then publishes anything.
2. Every other member gets `chat:message` over the live connection (socket.io, one room per person, `user:<id>`), so all of
   their open tabs and devices update at once.
3. A bell notification is stored and sent live as `notification` (unless that member **muted** the conversation), and a Web
   Push is sent to every subscribed device of that member.
4. The browser decides what to show:
   * the conversation is open and in front → the chat just updates (no popup, and it is marked read);
   * another page of the app is in front → an in-app popup (sender, avatar, text, time, **View**, **Dismiss**);
   * the app is in another tab / minimised / closed / phone locked → a system notification from the service worker
     (`frontend/public/sw.js`). When the app *is* in front the service worker deliberately shows nothing, so nothing pops up twice.
5. Reading a conversation deletes its bell items on every device (`notification:removed`) and tells the others their ticks are
   read (`chat:read`).

The database is the source of truth. After a dropped connection or when a tab becomes visible again, the chat page and the bell
re-fetch, so nothing is lost; messages and notifications are de-duplicated by id.

## Live events (socket.io)

| Event | Direction | Meaning |
| --- | --- | --- |
| `chat:message` | server → members | new message (already saved) |
| `chat:message-deleted` | server → members | a message was deleted |
| `chat:read` | server → other members | someone read the conversation (ticks) |
| `chat:typing` | client → server → other members | typing hint; only for conversations the sender belongs to, throttled |
| `notification` | server → person | a new bell item (`meta`: senderName, senderAvatar, conversationName…) |
| `notification:removed` | server → person | the bell items for a conversation were cleared |
| `presence:snapshot/online/offline` | server → everyone | online dots (a person is offline only when their last tab/device disconnects) |

One shared connection (`frontend/src/services/socket.js`) serves the whole signed-in app; it is closed on sign-out.

## Push (system notifications)

* Needs HTTPS, the VAPID keys and the user pressing **Turn on notifications** (bell → gear). The browser permission is never
  requested automatically and never re-requested after a refusal.
* A device (push endpoint) belongs to **one** person: subscribing on a device detaches it from anyone who used it before, and
  signing out removes the device's subscription. Expired devices (HTTP 404/410) are deleted automatically.
* "Hide who wrote and the text" (bell → gear) makes system notifications say only *New notification*.
* **Test notification** (bell → gear) sends to your own devices only.

### Setup

1. Once: `cd backend && npx web-push generate-vapid-keys`.
2. Server `backend/.env`: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:you@yourdomain`.
3. Build environment (`frontend/.env`): `REACT_APP_VAPID_PUBLIC_KEY=<the same public key>`, then rebuild/redeploy.
4. nginx: copy `deploy/nginx/7heaven-proxy.conf` to `/etc/nginx/snippets/` and `nginx -s reload` (WebSocket upgrade headers).
5. If the site is served on several origins, set `CORS_ORIGINS` (socket.io honours it).

### Android
Chrome (and installed PWAs): open the bell → gear → **Turn on notifications** → Allow. Notifications appear in the notification
panel and, depending on the phone's settings, as heads-up popups and on the lock screen.

### iPhone / iPad (16.4 or newer)
A normal Safari tab **cannot** receive web push. Open the site in Safari → Share → **Add to Home Screen** → open the app from
the Home Screen → bell → gear → **Turn on notifications**. The settings panel shows these steps automatically on iOS.

### Android
There is no separate Android app file any more. An old prebuilt APK used to be served from this server; it was an outdated build
whose source was never in this repository (it talked to a different server address), so it was withdrawn for good and
`/static/*.apk` now answers "410 Gone" with instructions. On Android the app is the website installed from Chrome
(menu > **Install app**): it always opens the current version and receives Web Push like any installed site.

## Rollback
Everything is additive: new optional fields (`User.notificationPrefs`, subscription device info, `Notification.meta`) and new
routes (`/hr/notifications/prefs`, `/push-test`, `DELETE /:id`). Reverting the commit restores the previous behaviour; no data
migration is needed or has to be undone.

## Limits
Background delivery depends on the browser, the phone's battery/notification settings and the push provider (Google/Apple/Mozilla);
it is usually within seconds but is not guaranteed. Live delivery while the app is open is near-instant.

## Testing it yourself

* `npm test` - unit, property-based (random senders/texts over real socket connections) and database integration tests.
* `node scripts/e2e-live.mjs` - real Chrome browsers (a desktop and a phone-sized one, each its own login) against the real
  backend and a throwaway database, with the production build behind a proxy that refuses WebSocket upgrades (like nginx
  without the Upgrade headers). Build first: `cd frontend && npx vite build`. Needs Chrome (`CHROME_PATH` if not found).
  It checks: live delivery, popups on the HR dashboard, read ticks, typing, replies, previews, unread badge, no duplicates, two
  sessions of one person, network loss and recovery, group chat vs an outsider, announcement and onboarding popups, the phone
  chat layout, and that every HR page renders for an Admin and for an employee.
* Not covered by any automated test: a real phone, and system notifications while the browser is closed or the phone is locked
  (they need the push keys and a physical device - see "Push" above).
