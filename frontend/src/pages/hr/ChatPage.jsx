import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, ArrowLeft, Bell, BellOff, ChevronDown, ChevronUp, Download, Eraser, Info, Pin, PinOff, Palette, Edit2, ImagePlus, LogOut, MessageSquarePlus, MoreVertical,
  Search, Send, Smile, Trash2, UserPlus, Users, X
} from 'lucide-react';
import { useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import hrService from '../../services/hrService';
import mediaService from '../../services/mediaService';
import { getErrorMessage } from '../../services/api';
import { getSocket } from '../../services/socket';
import { usePresence } from '../../hooks/usePresence';
import { useLiveStatus } from '../../hooks/useLiveStatus';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { setActiveChat } from '../../utils/activeChat';
import { API_ORIGIN } from '../../services/api';
import PageLoader from '../../components/PageLoader';
import Avatar from '../../components/hr/Avatar';
import EmojiPicker from '../../components/hr/chat/EmojiPicker';
import ChatInfoSheet from '../../components/hr/chat/ChatInfoSheet';
import '../itineraries.css';
import '../../components/hr/hrShell.css';

const DAY_MS = 86400000;
const formatTime = (iso) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const dateKeyOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));
const dateLabelOf = (key) => {
  if (key === dateKeyOf(new Date().toISOString())) return 'Today';
  if (key === dateKeyOf(new Date(Date.now() - DAY_MS).toISOString())) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(Date.UTC(y, m - 1, d, 12)));
};

const threadLabel = (thread, myId) => {
  if (thread.type === 'group') return thread.name || 'Group chat';
  const other = thread.participants.find((p) => String(p._id) !== String(myId));
  return other ? `${other.firstName} ${other.lastName}` : 'Conversation';
};

const otherParticipant = (thread, myId) => (thread.type === 'group' ? null : thread.participants.find((p) => String(p._id) !== String(myId)));

const threadAvatarProps = (thread, myId) => {
  if (thread.type === 'group') return { firstName: thread.name || 'G', lastName: '' };
  const other = otherParticipant(thread, myId);
  return { firstName: other?.firstName, lastName: other?.lastName, avatar: other?.avatar };
};

const NewConversation = ({ onCancel, onCreated }) => {
  const { showToast } = useToast();
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [picked, setPicked] = useState([]);
  const [groupName, setGroupName] = useState('');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    hrService.listChatPeople()
      .then((res) => { if (res.success) setPeople(res.data); else setLoadError(res.message || 'The people list could not be loaded.'); })
      .catch((err) => setLoadError(getErrorMessage(err, 'The people list could not be loaded.')))
      .finally(() => setLoading(false));
  }, []);

  const toggle = (id) => setPicked((list) => (list.includes(id) ? list.filter((p) => p !== id) : [...list, id]));

  const start = async () => {
    if (!picked.length || starting) return;
    setStarting(true);
    try {
      const isGroup = picked.length > 1;
      const res = await hrService.createThread({
        participantIds: picked,
        type: isGroup ? 'group' : 'direct',
        name: isGroup ? groupName : undefined
      });
      if (res.success) onCreated(res.data);
      else showToast(res.message || 'Could not start the conversation.', 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not start the conversation.'), 'error');
    } finally {
      setStarting(false);
    }
  };

  if (loading) return <PageLoader label="Loading people…" />;

  return (
    <div className="hr-status-card">
      <h3>New message</h3>
      <p className="page-subtitle" style={{ margin: 0 }}>Pick one person for a direct message, or several to start a group.</p>
      {loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={24} /><p>{loadError}</p></div>
      ) : people.length === 0 ? (
        <p className="hr-soon-tag">Nobody else is available to message yet - once a colleague's HR onboarding is verified, they will show up here.</p>
      ) : (
        <div className="hr-chat-people-list">
          {people.map((p) => (
            <label className="hr-chat-people-row" key={p._id}>
              <Avatar firstName={p.firstName} lastName={p.lastName} avatar={p.avatar} size={30} />
              <span>{p.firstName} {p.lastName}</span>
              <input type="checkbox" checked={picked.includes(p._id)} onChange={() => toggle(p._id)} />
            </label>
          ))}
        </div>
      )}
      {picked.length > 1 && (
        <div className="form-group">
          <label className="form-label" htmlFor="chat-group-name">Group name</label>
          <input id="chat-group-name" className="form-input" placeholder="e.g. Marketing Team" value={groupName} onChange={(e) => setGroupName(e.target.value)} />
        </div>
      )}
      <div className="page-actions">
        <button type="button" className="btn btn-primary" disabled={!picked.length || starting} onClick={start}>
          {starting ? 'Starting…' : picked.length > 1 ? 'Create group' : 'Start chat'}
        </button>
        <button type="button" className="btn btn-outline" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
};

/** Group-only: rename handled inline in the header, this panel is just "who's in it" plus add/remove. */
const ManageMembers = ({ thread, onClose, onUpdated }) => {
  const { showToast } = useToast();
  const [people, setPeople] = useState([]);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    hrService.listChatPeople().then((res) => { if (res.success) setPeople(res.data); });
  }, []);

  const memberIds = new Set(thread.participants.map((p) => String(p._id)));
  const addable = people.filter((p) => !memberIds.has(String(p._id)));

  const togglePick = (id) => setPicked((list) => (list.includes(id) ? list.filter((p) => p !== id) : [...list, id]));

  const addPicked = async () => {
    if (!picked.length) return;
    setBusy(true);
    try {
      const res = await hrService.updateThread(thread._id, { addParticipantIds: picked });
      if (res.success) { onUpdated(res.data); setPicked([]); setAdding(false); }
      else showToast(res.message || 'Could not add them to the group.', 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not add them to the group.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Remove this person from the group?')) return;
    setBusy(true);
    try {
      const res = await hrService.updateThread(thread._id, { removeParticipantIds: [id] });
      if (res.success) onUpdated(res.data);
      else showToast(res.message || 'Could not remove them.', 'error');
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not remove them.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hr-status-card">
      <h3>Group members</h3>
      <div className="hr-chat-people-list">
        {thread.participants.map((p) => (
          <div className="hr-chat-people-row" key={p._id}>
            <Avatar firstName={p.firstName} lastName={p.lastName} avatar={p.avatar} size={30} />
            <span>{p.firstName} {p.lastName}</span>
            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => remove(p._id)}>Remove</button>
          </div>
        ))}
      </div>
      {adding ? (
        <>
          {addable.length === 0 ? (
            <p className="hr-soon-tag">Everyone available is already in this group.</p>
          ) : (
            <div className="hr-chat-people-list">
              {addable.map((p) => (
                <label className="hr-chat-people-row" key={p._id}>
                  <Avatar firstName={p.firstName} lastName={p.lastName} avatar={p.avatar} size={30} />
                  <span>{p.firstName} {p.lastName}</span>
                  <input type="checkbox" checked={picked.includes(p._id)} onChange={() => togglePick(p._id)} />
                </label>
              ))}
            </div>
          )}
          <div className="page-actions">
            <button type="button" className="btn btn-primary" disabled={!picked.length || busy} onClick={addPicked}>Add selected</button>
            <button type="button" className="btn btn-outline" onClick={() => { setAdding(false); setPicked([]); }}>Cancel</button>
          </div>
        </>
      ) : (
        <div className="page-actions">
          <button type="button" className="btn btn-outline" onClick={() => setAdding(true)}><UserPlus size={14} /> Add people</button>
          <button type="button" className="btn btn-outline" onClick={onClose}>Done</button>
        </div>
      )}
    </div>
  );
};

const ReadTicks = ({ message, thread, myId }) => {
  const others = thread.participants.filter((p) => String(p._id) !== String(myId));
  const readCount = (message.readBy || []).filter((r) => String(r.user?._id || r.user) !== String(myId)).length;
  const allRead = others.length > 0 && readCount >= others.length;
  return <span className={`hr-chat-bubble-ticks ${allRead ? 'is-read' : ''}`}>{allRead ? '✓✓' : '✓'}</span>;
};

const DateSeparator = ({ dateKey }) => (
  <div className="hr-chat-date-sep"><span>{dateLabelOf(dateKey)}</span></div>
);

const AttachmentView = ({ attachment }) => {
  if (!attachment.mime?.startsWith('image/')) return null;
  return (
    <a className="hr-chat-attachment" href={`${API_ORIGIN}/media/${attachment.token}`} target="_blank" rel="noreferrer">
      <img src={`${API_ORIGIN}/media/${attachment.token}`} alt="attachment" />
    </a>
  );
};

const WALLPAPER_KEY = 'hr:chat-wallpaper';
const WALLPAPERS = [
  { id: 'dots', label: 'Dots', color: '#eef1f6' },
  { id: 'plain', label: 'Plain', color: '#ffffff' },
  { id: 'sand', label: 'Sand', color: '#efeae2' },
  { id: 'mint', label: 'Mint', color: '#dcf2e4' },
  { id: 'night', label: 'Night', color: '#0b1220' }
];

/** 1:1 and group chat. Messages are decrypted server-side for the signed-in participant only; an Admin's audit
 * view (HR Settings) is a separate, explicitly-logged screen, not this one. */
export const ChatPage = () => {
  const { user, token } = useAuth();
  const { threadId: routeThreadId } = useParams(); // /hr/chat/:threadId - where a chat notification leads
  const online = usePresence();
  const live = useLiveStatus(token);
  const isPhone = useMediaQuery('(max-width: 760px)');
  const [threads, setThreads] = useState([]);
  const [activeId, setActiveId] = useState(null);
  // Phones show the conversation list OR one conversation (like a messaging app); this says which. Wider screens show both.
  const [chatOpen, setChatOpen] = useState(Boolean(routeThreadId));
  const [wallpaper, setWallpaper] = useState(() => { try { return localStorage.getItem(WALLPAPER_KEY) || 'dots'; } catch { return 'dots'; } });
  const [infoOpen, setInfoOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [matchIdx, setMatchIdx] = useState(0);
  const [typingBy, setTypingBy] = useState({}); // threadId -> userId currently typing there
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [attachError, setAttachError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [starting, setStarting] = useState(false);
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [managingMembers, setManagingMembers] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const msgsRef = useRef(null);
  const stickRef = useRef(true); // true while the person is at the newest message: new messages then keep it in view
  const lastCountRef = useRef(0);
  const [showJump, setShowJump] = useState(false);
  const [newBelow, setNewBelow] = useState(0);
  const fileInputRef = useRef(null);
  const { showToast } = useToast();

  // Only the very first load shows the full-page loader; refreshes triggered by a live message are silent, so the
  // open conversation never flashes away each time someone writes.
  const loadedOnce = useRef(false);
  const loadThreads = useCallback(async () => {
    const quiet = loadedOnce.current;
    if (!quiet) { setLoading(true); setLoadError(''); }
    try {
      const res = await hrService.listThreads();
      if (res.success) {
        loadedOnce.current = true;
        setThreads(res.data);
        setActiveId((id) => id || res.data[0]?._id || null);
      } else if (!quiet) {
        setLoadError(res.message || 'Conversations could not be loaded.');
      }
    } catch (err) {
      if (!quiet) setLoadError(getErrorMessage(err, 'Conversations could not be loaded.'));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);
  useEffect(() => { loadThreads(); }, [loadThreads]);

  // Opening a chat from a notification (or a shared link): jump straight to that conversation.
  useEffect(() => {
    if (routeThreadId && threads.some((t) => String(t._id) === String(routeThreadId))) { setActiveId(routeThreadId); setChatOpen(true); }
  }, [routeThreadId, threads]);

  // Tell the notification bell which conversation is on screen, so its messages are not added to the bell.
  useEffect(() => {
    setActiveChat(activeId);
    return () => setActiveChat('');
  }, [activeId]);

  const loadMessages = useCallback(async (threadId) => {
    if (!threadId) return;
    const res = await hrService.listMessages(threadId);
    if (res.success) setMessages(res.data);
    // Awaited: callers refresh the conversation list right after, and it must see the read already recorded.
    try { await hrService.markThreadRead(threadId); } catch { /* the next refresh will correct the badge */ }
    setThreads((list) => list.map((t) => (String(t._id) === String(threadId) ? { ...t, unreadCount: 0 } : t)));
  }, []);
  useEffect(() => { loadMessages(activeId); }, [activeId, loadMessages]);

  // Safety net, only while the live connection is down (a network that blocks it): re-check the open chat every few
  // seconds so messages still arrive, a little late, instead of not at all. Stops the moment the connection is back.
  useEffect(() => {
    if (!live.down) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      loadThreads();
      loadMessages(activeId);
    }, 8000);
    return () => clearInterval(timer);
  }, [live.down, activeId, loadThreads, loadMessages]);
  useEffect(() => { setMenuOpen(false); setManagingMembers(false); setRenaming(false); }, [activeId]);

  const phoneConversation = isPhone && chatOpen && Boolean(threads.find((t) => String(t._id) === String(activeId)));

  // Scrolling like a messaging app: a conversation opens at its newest message; new messages keep it in view while the
  // person is at the bottom (and always for their own sends); if they scrolled up to read, a "jump to latest" button
  // appears with how many arrived meanwhile, instead of yanking the page.
  const scrollToBottom = useCallback((smooth = false) => {
    const el = msgsRef.current;
    if (!el) return;
    if (el.scrollTo) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    else el.scrollTop = el.scrollHeight;
    stickRef.current = true;
    setShowJump(false);
    setNewBelow(0);
  }, []);
  const onMessagesScroll = () => {
    const el = msgsRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    stickRef.current = near;
    setShowJump(!near);
    if (near) setNewBelow(0);
  };
  useEffect(() => { stickRef.current = true; lastCountRef.current = 0; setShowJump(false); setNewBelow(0); }, [activeId]);
  // When the message area changes size (the screen goes full-size, the keyboard opens or closes, the phone turns), a person who
  // is at the newest message stays at it - the box never slides away from under them.
  useEffect(() => {
    const el = msgsRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => { if (stickRef.current) el.scrollTop = el.scrollHeight; });
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeId, phoneConversation]);
  useLayoutEffect(() => {
    if (!msgsRef.current) return;
    const added = messages.length - lastCountRef.current;
    lastCountRef.current = messages.length;
    const last = messages[messages.length - 1];
    const mineLast = last && String(last.sender?._id || last.sender) === String(user?._id);
    if (stickRef.current || mineLast) scrollToBottom(false);
    else if (added > 0) setNewBelow((n) => n + added);
  }, [messages, user, scrollToBottom]);

  // On a phone an open conversation takes the whole screen (no app bar, banners or card around it), and follows the
  // keyboard: its height is the visible height, so the message box is never hidden behind the keyboard.
  useEffect(() => {
    document.documentElement.classList.toggle('hr-chat-fullscreen', phoneConversation);
    return () => document.documentElement.classList.remove('hr-chat-fullscreen');
  }, [phoneConversation]);
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!phoneConversation || !vv) return undefined;
    const set = () => {
      document.documentElement.style.setProperty('--chat-vh', `${vv.height}px`);
      document.documentElement.style.setProperty('--chat-top', `${vv.offsetTop}px`);
    };
    set();
    vv.addEventListener('resize', set);
    vv.addEventListener('scroll', set);
    return () => {
      vv.removeEventListener('resize', set);
      vv.removeEventListener('scroll', set);
      document.documentElement.style.removeProperty('--chat-vh');
      document.documentElement.style.removeProperty('--chat-top');
    };
  }, [phoneConversation]);

  useEffect(() => {
    let active = true;
    let socket = null;
    const onMessage = async (message) => {
      if (String(message.thread) === String(activeId)) {
        setMessages((list) => (list.some((m) => String(m._id) === String(message._id)) ? list : [...list, message]));
        if (document.visibilityState === 'visible') {
          // Read only once it is actually on screen: clear its unread badge at once, then tell the server and WAIT for it, so
          // the list refresh below cannot bring the badge back from a count that was fetched before the read was recorded.
          setThreads((list) => list.map((t) => (String(t._id) === String(message.thread) ? { ...t, unreadCount: 0 } : t)));
          try { await hrService.markThreadRead(message.thread); } catch { /* the refresh below shows the truth */ }
        }
      }
      loadThreads();
    };
    const onMessageDeleted = ({ thread, messageId }) => {
      if (String(thread) === String(activeId)) {
        setMessages((list) => list.map((m) => (String(m._id) === String(messageId) ? { ...m, text: null, attachments: [], deletedAt: new Date().toISOString() } : m)));
      }
      loadThreads();
    };
    // Someone is typing (cleared when they stop, send, or - in case the "stopped" hint is lost - after a few seconds).
    const typingTimers = {};
    const onTyping = ({ thread, userId, typing }) => {
      clearTimeout(typingTimers[thread]);
      setTypingBy((m) => {
        const next = { ...m };
        if (typing) next[thread] = userId; else delete next[thread];
        return next;
      });
      if (typing) typingTimers[thread] = setTimeout(() => setTypingBy((m) => { const n = { ...m }; delete n[thread]; return n; }), 5000);
    };
    // Someone read the conversation: the ticks on my messages in it turn blue without a refresh.
    const onRead = ({ thread, userId }) => {
      if (String(thread) !== String(activeId)) return;
      setMessages((list) => list.map((m) => ((m.readBy || []).some((r) => String(r.user?._id || r.user) === String(userId)) ? m : { ...m, readBy: [...(m.readBy || []), { user: userId }] })));
    };
    // After a dropped connection (phone locked, network change) anything sent meanwhile is fetched again.
    const resync = () => { Promise.resolve(loadMessages(activeId)).finally(() => loadThreads()); }; // read first, then refresh the list
    const onVisible = () => { if (document.visibilityState === 'visible') resync(); };
    document.addEventListener('visibilitychange', onVisible);
    Promise.resolve(getSocket(token)).then((s) => {
      if (!s || !active) return;
      socket = s;
      socket.on('chat:message', onMessage);
      socket.on('chat:message-deleted', onMessageDeleted);
      socket.on('connect', resync);
      socket.on('chat:typing', onTyping);
      socket.on('chat:read', onRead);
    });
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
      socket?.off('chat:message', onMessage);
      socket?.off('chat:message-deleted', onMessageDeleted);
      socket?.off('connect', resync);
      socket?.off('chat:typing', onTyping);
      socket?.off('chat:read', onRead);
      Object.values(typingTimers).forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, activeId]);

  // "typing…" hint to the other members: sent while typing (at most every 2.5 s), and cleared after a pause or on send.
  const typingRef = useRef({ last: 0, timer: null });
  const emitTyping = useCallback((typing) => {
    if (!activeId) return;
    Promise.resolve(getSocket(token)).then((s) => s?.emit('chat:typing', { thread: String(activeId), typing }));
  }, [activeId, token]);
  const onType = (value) => {
    setText(value);
    const t = typingRef.current;
    clearTimeout(t.timer);
    if (!value.trim()) { emitTyping(false); t.last = 0; return; }
    if (Date.now() - t.last > 2500) { emitTyping(true); t.last = Date.now(); }
    t.timer = setTimeout(() => { emitTyping(false); t.last = 0; }, 2000);
  };
  useEffect(() => () => clearTimeout(typingRef.current.timer), []);

  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || !activeId) return;
    clearTimeout(typingRef.current.timer);
    emitTyping(false);
    typingRef.current.last = 0;
    setText('');
    setAttachError('');
    // The message shows up at once (greyed, no ticks) and is swapped for the saved one when the server answers, so
    // chatting feels instant even on a slow connection. If it fails the text goes back into the box - nothing is lost.
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setMessages((list) => [...list, { _id: tempId, thread: activeId, sender: user?._id, senderName: `${user?.firstName || ''} ${user?.lastName || ''}`.trim(), text: body, attachments: [], readBy: [], createdAt: new Date().toISOString(), pending: true }]);
    const undo = (message) => {
      setMessages((list) => list.filter((m) => m._id !== tempId));
      setText((current) => current || body);
      setAttachError(message);
    };
    try {
      const res = await hrService.sendMessage(activeId, { text: body });
      if (res.success) {
        // the live "chat:message" echo can beat this answer: keep exactly one copy
        setMessages((list) => (list.some((m) => String(m._id) === String(res.data._id)) ? list.filter((m) => m._id !== tempId) : list.map((m) => (m._id === tempId ? res.data : m))));
        loadThreads();
      } else {
        undo(res.message || 'The message could not be sent. Please try again.');
      }
    } catch (err) {
      undo(getErrorMessage(err, 'The message could not be sent. Please try again.'));
    }
  };

  const sendPhoto = async (file) => {
    if (!activeId) return;
    setAttachError('');
    setUploading(true);
    try {
      const uploaded = await mediaService.uploadPhoto(file, 'hr_chat');
      const body = text.trim();
      const res = await hrService.sendMessage(activeId, { ...(body ? { text: body } : {}), attachments: [uploaded] });
      if (res.success) {
        setText('');
        setMessages((list) => [...list, res.data]);
        loadThreads();
      } else {
        setAttachError(res.message || 'The photo could not be sent.');
      }
    } catch (err) {
      setAttachError(getErrorMessage(err, 'The photo could not be sent.'));
    } finally {
      setUploading(false);
    }
  };

  const onPickFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) sendPhoto(file);
  };

  const applyThreadUpdate = (updated) => {
    setThreads((list) => list.map((t) => (String(t._id) === String(updated._id) ? { ...t, ...updated } : t)));
  };

  const toggleMute = async (thread) => {
    setMenuOpen(false);
    const res = await hrService.setThreadMuted(thread._id, !thread.muted);
    if (res.success) applyThreadUpdate({ _id: thread._id, muted: res.data.muted });
    else showToast(res.message || 'Could not update notifications for this chat.', 'error');
  };

  const togglePin = async (thread) => {
    setMenuOpen(false);
    const res = await hrService.setThreadPinned(thread._id, !thread.pinned);
    if (res.success) { applyThreadUpdate({ _id: thread._id, pinned: res.data.pinned }); loadThreads(); }
    else showToast(res.message || 'Could not pin this chat.', 'error');
  };

  const clearChat = async (thread) => {
    setMenuOpen(false);
    if (!window.confirm('Clear this chat? The messages disappear for you only; the other people still have them.')) return;
    const res = await hrService.clearThread(thread._id);
    if (res.success) { setMessages([]); loadThreads(); showToast('Chat cleared.', 'success'); }
    else showToast(res.message || 'Could not clear this chat.', 'error');
  };

  // Export: what is loaded in the conversation, as a plain text file the person can keep or send.
  const exportChat = (thread) => {
    setMenuOpen(false);
    const lines = messages
      .filter((m) => !m.deletedAt)
      .map((m) => `[${new Date(m.createdAt).toLocaleString()}] ${m.senderName}: ${m.text || ''}${m.attachments?.length ? ` [${m.attachments.length} photo${m.attachments.length > 1 ? 's' : ''}]` : ''}`);
    const blob = new Blob([`Chat: ${threadLabel(thread, user?._id)}\n\n${lines.join('\n')}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Chat - ${threadLabel(thread, user?._id).replace(/[^\w .-]+/g, '')}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  // Opening the emoji panel on a phone puts the phone's keyboard away first (the panel takes its place, like Google's keyboard);
  // tapping the message box again brings the letters keyboard back and closes the panel.
  const toggleEmoji = () => {
    if (!showEmoji && isPhone) document.activeElement?.blur?.();
    setShowEmoji((v) => !v);
  };

  const chooseWallpaper = (id) => {
    setWallpaper(id);
    try { localStorage.setItem(WALLPAPER_KEY, id); } catch { /* the choice just will not be remembered */ }
  };

  const startRename = (thread) => {
    setRenameValue(threadLabel(thread, user?._id));
    setRenaming(true);
    setMenuOpen(false);
  };
  const cancelRename = () => { setRenaming(false); setRenameValue(''); };
  const saveRename = async (thread) => {
    const name = renameValue.trim();
    if (!name) return;
    const res = await hrService.updateThread(thread._id, { name });
    if (res.success) {
      applyThreadUpdate(res.data);
      setRenaming(false);
    } else {
      showToast(res.message || 'Could not rename this group.', 'error');
    }
  };

  const leaveOrDeleteThread = async (thread) => {
    setMenuOpen(false);
    const isGroup = thread.type === 'group';
    const confirmMsg = isGroup ? 'Leave this group? You will no longer receive its messages.' : 'Delete this conversation? It stays visible to the other person.';
    if (!window.confirm(confirmMsg)) return;
    const res = await hrService.removeThread(thread._id);
    if (res.success) {
      setThreads((list) => list.filter((t) => String(t._id) !== String(thread._id)));
      setActiveId((id) => (String(id) === String(thread._id) ? null : id));
    } else {
      showToast(res.message || 'Could not remove this conversation.', 'error');
    }
  };

  const deleteMsg = async (threadId, messageId) => {
    if (!window.confirm('Delete this message? This cannot be undone.')) return;
    const res = await hrService.deleteMessage(threadId, messageId);
    if (res.success) {
      setMessages((list) => list.map((m) => (String(m._id) === String(messageId) ? { ...m, text: null, attachments: [], deletedAt: res.data.deletedAt } : m)));
    } else {
      showToast(res.message || 'Could not delete this message.', 'error');
    }
  };

  const visibleThreads = useMemo(() => {
    let list = threads;
    if (tab === 'direct') list = list.filter((t) => t.type === 'direct');
    if (tab === 'groups') list = list.filter((t) => t.type === 'group');
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((t) => threadLabel(t, user?._id).toLowerCase().includes(q));
    }
    return list;
  }, [threads, tab, search, user]);

  // Search inside the open conversation (over the messages loaded in it): which messages match, and scrolling to the current one.
  const matchIds = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!searching || !q) return [];
    return messages.filter((m) => !m.deletedAt && m.text && m.text.toLowerCase().includes(q)).map((m) => String(m._id));
  }, [messages, searching, searchText]);
  useEffect(() => { setMatchIdx(0); }, [searchText]);
  useEffect(() => {
    if (!matchIds.length) return;
    const id = matchIds[Math.min(matchIdx, matchIds.length - 1)];
    const el = msgsRef.current?.querySelector(`[data-mid="${id}"]`);
    if (el) { stickRef.current = false; el.scrollIntoView?.({ block: 'center' }); }
  }, [matchIds, matchIdx]);
  useEffect(() => { setSearching(false); setSearchText(''); setInfoOpen(false); }, [activeId]);

  const activeThread = threads.find((t) => String(t._id) === String(activeId));
  const directCount = threads.filter((t) => t.type === 'direct').length;
  const groupCount = threads.filter((t) => t.type === 'group').length;
  const headOther = activeThread ? otherParticipant(activeThread, user?._id) : null;

  if (loading) return <PageLoader label="Loading your conversations…" />;

  let lastDateKey = null;

  return (
    <div className={`hr-page hr-chat-page${chatOpen && activeThread ? ' is-chat-open' : ''}`}>
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">Chat</h2>
          <p className="page-subtitle">Messages are encrypted and visible only to the people in the conversation.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={() => setStarting(true)}><MessageSquarePlus size={15} /> New chat</button>
        </div>
      </div>

      {live.down && !loadError && (
        <div className="hr-live-banner" role="status">
          <span>Live updates are not connected{live.error ? ` (${live.error})` : ''}. New messages may take a few seconds to appear.</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={live.retry}>Retry</button>
        </div>
      )}

      {loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : starting ? (
        <NewConversation onCancel={() => setStarting(false)} onCreated={(thread) => { setStarting(false); setActiveId(thread._id); setChatOpen(true); loadThreads(); }} />
      ) : (
        <div className={`hr-chat-layout${chatOpen && activeThread ? ' is-chat-open' : ''}`}>
          <div className="hr-chat-threads">
            <div className="hr-chat-tabs">
              <button type="button" className={`hr-chat-tab ${tab === 'all' ? 'is-active' : ''}`} onClick={() => setTab('all')}>
                All chats<span className="hr-chat-tab-count">{threads.length}</span>
              </button>
              <button type="button" className={`hr-chat-tab ${tab === 'direct' ? 'is-active' : ''}`} onClick={() => setTab('direct')}>
                Direct<span className="hr-chat-tab-count">{directCount}</span>
              </button>
              <button type="button" className={`hr-chat-tab ${tab === 'groups' ? 'is-active' : ''}`} onClick={() => setTab('groups')}>
                Groups<span className="hr-chat-tab-count">{groupCount}</span>
              </button>
            </div>
            <input
              className="form-input hr-chat-search"
              placeholder="Search people, groups…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search conversations"
            />
            {visibleThreads.length === 0 ? (
              <p className="hr-soon-tag">No conversations yet.</p>
            ) : (
              visibleThreads.map((thread) => {
                const other = otherParticipant(thread, user?._id);
                return (
                  <button
                    type="button"
                    key={thread._id}
                    className={`hr-chat-thread-row ${String(thread._id) === String(activeId) ? 'is-active' : ''}`}
                    onClick={() => { setActiveId(thread._id); setChatOpen(true); }}
                  >
                    <Avatar {...threadAvatarProps(thread, user?._id)} size={isPhone ? 42 : 34} online={other ? online.has(String(other._id)) : undefined} />
                    <span className="hr-chat-thread-main">
                      <span className="hr-chat-thread-name">{thread.type === 'group' && <Users size={12} />} {threadLabel(thread, user?._id)}{thread.pinned && <Pin size={11} aria-label="Pinned" style={{ marginLeft: 4, opacity: 0.6 }} />}</span>
                      <span className="hr-chat-thread-preview">{thread.lastMessagePreview || 'No messages yet'}</span>
                    </span>
                    <span className="hr-chat-thread-meta">
                      {thread.lastMessageAt && <span className="hr-chat-thread-time">{formatTime(thread.lastMessageAt)}</span>}
                      {thread.unreadCount > 0 && <span className="hr-bell-badge" style={{ position: 'static' }}>{thread.unreadCount}</span>}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {isPhone && !chatOpen && (
            <button type="button" className="hr-chat-fab" onClick={() => setStarting(true)} aria-label="Write to someone">
              <MessageSquarePlus size={24} />
            </button>
          )}

          <div className="hr-chat-conversation">
            {!activeThread ? (
              <p className="hr-soon-tag">Pick a conversation, or start a new one.</p>
            ) : (
              <>
                <div className="hr-chat-conv-head">
                  <button type="button" className="hr-chat-widget-icon-btn hr-chat-back" onClick={() => setChatOpen(false)} aria-label="Back to conversations">
                    <ArrowLeft size={20} />
                  </button>
                  <Avatar {...threadAvatarProps(activeThread, user?._id)} size={36} online={headOther ? online.has(String(headOther._id)) : undefined} />
                  {renaming ? (
                    <span className="hr-chat-conv-head-info" style={{ flexDirection: 'row', gap: 6 }}>
                      <input
                        className="form-input"
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') saveRename(activeThread); if (e.key === 'Escape') cancelRename(); }}
                      />
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => saveRename(activeThread)}>Save</button>
                      <button type="button" className="btn btn-outline btn-sm" onClick={cancelRename}>Cancel</button>
                    </span>
                  ) : (
                    <span className="hr-chat-conv-head-info">
                      <span className="hr-chat-conv-head-name">
                        {threadLabel(activeThread, user?._id)}
                        {activeThread.muted && <BellOff size={13} style={{ marginLeft: 6, verticalAlign: 'middle', color: 'var(--text-muted)' }} />}
                      </span>
                      <span className="hr-chat-conv-head-sub">
                        {activeThread.type === 'group'
                          ? (typingBy[String(activeId)] ? `${(activeThread.participants.find((p) => String(p._id) === String(typingBy[String(activeId)])) || {}).firstName || 'Someone'} is typing…` : `${activeThread.participants.length} members`)
                          : typingBy[String(activeId)] ? 'typing…' : (headOther && online.has(String(headOther._id))) ? 'Online' : 'Direct message'}
                      </span>
                    </span>
                  )}
                  <button type="button" className="hr-chat-widget-icon-btn" aria-label="Search in conversation" aria-pressed={searching} onClick={() => setSearching((v) => !v)}><Search size={15} /></button>
                  <div className="profile-menu">
                    <button type="button" className="hr-chat-widget-icon-btn" aria-label="Conversation options" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
                      <MoreVertical size={16} />
                    </button>
                    {menuOpen && (
                      <>
                        <div style={{ position: 'fixed', inset: 0, zIndex: 59 }} onClick={() => setMenuOpen(false)} />
                        <div className="profile-dropdown hr-chat-menu">
                          <button type="button" className="profile-dropdown-item" onClick={() => { setMenuOpen(false); setInfoOpen(true); }}>
                            <Info size={15} /> {activeThread.type === 'group' ? 'Group info' : 'Contact info'}
                          </button>
                          <button type="button" className="profile-dropdown-item" onClick={() => { setMenuOpen(false); setSearching(true); }}>
                            <Search size={15} /> Search
                          </button>
                          <button type="button" className="profile-dropdown-item" onClick={() => { setMenuOpen(false); setInfoOpen(true); }}>
                            <ImagePlus size={15} /> Photos shared
                          </button>
                          <button type="button" className="profile-dropdown-item" onClick={() => togglePin(activeThread)}>
                            {activeThread.pinned ? <PinOff size={15} /> : <Pin size={15} />}
                            {activeThread.pinned ? 'Unpin chat' : 'Pin chat'}
                          </button>
                          <button type="button" className="profile-dropdown-item" onClick={() => toggleMute(activeThread)}>
                            {activeThread.muted ? <Bell size={15} /> : <BellOff size={15} />}
                            {activeThread.muted ? 'Unmute notifications' : 'Mute notifications'}
                          </button>
                          <div className="hr-chat-menu-wallpaper" role="group" aria-label="Chat wallpaper">
                            <span><Palette size={15} /> Wallpaper</span>
                            <span className="hr-chat-swatches">
                              {WALLPAPERS.map((w) => (
                                <button type="button" key={w.id} className={`hr-chat-swatch${wallpaper === w.id ? ' is-active' : ''}`} style={{ background: w.color }} aria-label={`Wallpaper: ${w.label}`} aria-pressed={wallpaper === w.id} onClick={() => chooseWallpaper(w.id)} />
                              ))}
                            </span>
                          </div>
                          {activeThread.type === 'group' && (
                            <>
                              <button type="button" className="profile-dropdown-item" onClick={() => startRename(activeThread)}>
                                <Edit2 size={15} /> Rename group
                              </button>
                              <button type="button" className="profile-dropdown-item" onClick={() => { setManagingMembers(true); setMenuOpen(false); }}>
                                <UserPlus size={15} /> Manage members
                              </button>
                            </>
                          )}
                          <div className="profile-dropdown-sep" />
                          <button type="button" className="profile-dropdown-item" onClick={() => exportChat(activeThread)}>
                            <Download size={15} /> Export chat
                          </button>
                          <button type="button" className="profile-dropdown-item is-danger" onClick={() => clearChat(activeThread)}>
                            <Eraser size={15} /> Clear chat
                          </button>
                          <button type="button" className="profile-dropdown-item is-danger" onClick={() => leaveOrDeleteThread(activeThread)}>
                            <LogOut size={15} /> {activeThread.type === 'group' ? 'Leave group' : 'Delete conversation'}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
                {searching && (
                  <div className="hr-chat-searchbar" role="search">
                    <Search size={15} aria-hidden="true" />
                    <input
                      autoFocus
                      type="search"
                      placeholder="Search in this conversation"
                      aria-label="Search in this conversation"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') setMatchIdx((i) => (matchIds.length ? (i + (e.shiftKey ? -1 : 1) + matchIds.length) % matchIds.length : 0)); if (e.key === 'Escape') { setSearching(false); setSearchText(''); } }}
                    />
                    <span className="hr-chat-search-count" aria-live="polite">{searchText.trim() ? (matchIds.length ? `${Math.min(matchIdx, matchIds.length - 1) + 1} of ${matchIds.length}` : 'No results') : ''}</span>
                    <button type="button" className="hr-chat-widget-icon-btn" aria-label="Previous result" disabled={!matchIds.length} onClick={() => setMatchIdx((i) => (i - 1 + matchIds.length) % matchIds.length)}><ChevronUp size={16} /></button>
                    <button type="button" className="hr-chat-widget-icon-btn" aria-label="Next result" disabled={!matchIds.length} onClick={() => setMatchIdx((i) => (i + 1) % matchIds.length)}><ChevronDown size={16} /></button>
                    <button type="button" className="hr-chat-widget-icon-btn" aria-label="Close search" onClick={() => { setSearching(false); setSearchText(''); }}><X size={16} /></button>
                  </div>
                )}
                {managingMembers ? (
                  <ManageMembers
                    thread={activeThread}
                    onClose={() => setManagingMembers(false)}
                    onUpdated={(updated) => { applyThreadUpdate(updated); if (updated.type === 'group' && updated.participants && !updated.participants.some((p) => String(p._id) === String(user?._id))) setActiveId(null); }}
                  />
                ) : (
                  <>
                    <div className={`hr-chat-messages-wrap is-${activeThread.type}`}>
                    <div className="hr-chat-messages" data-wallpaper={wallpaper} ref={msgsRef} onScroll={onMessagesScroll} onLoadCapture={() => { if (stickRef.current) scrollToBottom(false); }}>
                      {messages.map((m, idx) => {
                        const senderId = String(m.sender?._id || m.sender);
                        const mine = senderId === String(user?._id);
                        const senderUser = activeThread.participants.find((p) => String(p._id) === senderId);
                        const dateKey = dateKeyOf(m.createdAt);
                        const showSep = dateKey !== lastDateKey;
                        lastDateKey = dateKey;
                        // a run of messages from the same person within 5 minutes reads as one group, like WhatsApp
                        const prev = messages[idx - 1];
                        const cont = Boolean(prev) && !showSep && String(prev.sender?._id || prev.sender) === senderId && new Date(m.createdAt) - new Date(prev.createdAt) < 5 * 60 * 1000;
                        return (
                          <React.Fragment key={m._id}>
                            {showSep && <DateSeparator dateKey={dateKey} />}
                            <div className={`hr-chat-bubble-row ${mine ? 'is-mine' : ''}${cont ? ' is-cont' : ''}`} data-mid={m._id}>
                              {!mine && (cont ? <span className="hr-chat-avatar-gap" /> : <Avatar firstName={m.senderName?.split(' ')[0]} lastName={m.senderName?.split(' ')[1]} avatar={senderUser?.avatar} size={26} online={online.has(String(senderUser?._id))} />)}
                              <div className={`hr-chat-bubble ${mine ? 'is-mine' : ''}${m.pending ? ' is-pending' : ''}${matchIds.includes(String(m._id)) ? ' is-match' : ''}${matchIds[Math.min(matchIdx, matchIds.length - 1)] === String(m._id) ? ' is-current' : ''}`}>
                                {!mine && !cont && activeThread.type === 'group' && <span className="hr-chat-bubble-sender">{m.senderName}</span>}
                                {m.deletedAt ? (
                                  <span className="hr-chat-bubble-text hr-chat-bubble-deleted">Message deleted.</span>
                                ) : (
                                  <>
                                    {m.attachments?.map((a) => <AttachmentView attachment={a} key={a.token} />)}
                                    {m.text && <span className="hr-chat-bubble-text">{m.text}</span>}
                                  </>
                                )}
                                <span className="hr-chat-bubble-time">
                                  {formatTime(m.createdAt)}
                                  {mine && (m.pending ? <span className="hr-chat-bubble-ticks" aria-label="Sending">🕓</span> : <ReadTicks message={m} thread={activeThread} myId={user?._id} />)}
                                </span>
                                {mine && !m.deletedAt && !m.pending && (
                                  <button type="button" className="hr-chat-bubble-delete" aria-label="Delete message" onClick={() => deleteMsg(activeThread._id, m._id)}>
                                    <Trash2 size={12} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </React.Fragment>
                        );
                      })}
                    </div>
                    {showJump && (
                      <button type="button" className="hr-chat-jump" onClick={() => scrollToBottom(true)} aria-label={newBelow ? `Jump to the latest message (${newBelow} new)` : 'Jump to the latest message'}>
                        {newBelow > 0 && <span className="hr-chat-jump-count">{newBelow}</span>}
                        <ChevronDown size={20} />
                      </button>
                    )}
                    </div>
                  </>
                )}
                {!managingMembers && attachError && (
                  <p className="hr-chat-attach-error" role="alert">
                    {attachError}
                    <button type="button" onClick={() => setAttachError('')} aria-label="Dismiss"><X size={13} /></button>
                  </p>
                )}
                {!managingMembers && (
                  <div className="hr-chat-composer-wrap">
                  <form className="hr-chat-composer" onSubmit={send}>
                    <div className="hr-chat-composer-icons">
                      <button type="button" className="hr-chat-composer-icon-btn" aria-label="Add emoji" data-emoji-toggle aria-expanded={showEmoji} onClick={toggleEmoji}>
                        <Smile size={18} />
                      </button>
                      <button type="button" className="hr-chat-composer-icon-btn" aria-label="Attach a photo" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
                        <ImagePlus size={18} />
                      </button>
                      <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={onPickFile} />
                    </div>
                    <input className="form-input" placeholder="Write a message…" value={text} onChange={(e) => onType(e.target.value)} onFocus={() => { if (isPhone) setShowEmoji(false); }} />
                    <button type="submit" className="hr-chat-send-btn" disabled={!text.trim()} aria-label="Send message"><Send size={16} /></button>
                  </form>
                  {showEmoji && <EmojiPicker panel={isPhone} onPick={(emoji) => setText((t) => t + emoji)} onClose={() => setShowEmoji(false)} />}
                  </div>
                )}
                {infoOpen && (
                  <ChatInfoSheet
                    thread={activeThread}
                    title={threadLabel(activeThread, user?._id)}
                    subtitle={activeThread.type === 'group' ? `${activeThread.participants.length} members` : (headOther?.email || '')}
                    avatarProps={threadAvatarProps(activeThread, user?._id)}
                    meId={user?._id}
                    online={online}
                    photos={messages.flatMap((m) => (m.deletedAt ? [] : (m.attachments || []).filter((a) => a.mime?.startsWith('image/')).map((a) => a.token))).reverse()}
                    onClose={() => setInfoOpen(false)}
                    onRename={() => { setInfoOpen(false); startRename(activeThread); }}
                    onManageMembers={() => { setInfoOpen(false); setManagingMembers(true); }}
                  />
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ChatPage;
