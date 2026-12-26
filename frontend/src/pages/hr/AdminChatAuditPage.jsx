import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, ShieldAlert, Trash2, Users } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import ConfirmDialog from '../../components/ConfirmDialog';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { API_ORIGIN } from '../../services/api';
import PageLoader from '../../components/PageLoader';
import Avatar from '../../components/hr/Avatar';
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

const threadLabel = (thread) => (thread.type === 'group' ? thread.name || 'Group chat' : thread.participants.map((p) => `${p.firstName} ${p.lastName}`).join(' & '));

const threadAvatarProps = (thread) => {
  if (thread.type === 'group') return { firstName: thread.name || 'G', lastName: '' };
  const [first] = thread.participants;
  return { firstName: first?.firstName, lastName: first?.lastName, avatar: first?.avatar };
};

const DateSeparator = ({ dateKey }) => (
  <div className="hr-chat-date-sep"><span>{dateLabelOf(dateKey)}</span></div>
);

/** Admin-only audit of every chat thread, decrypted - a deliberate, explicit grant separate from ordinary chat
 * access (hr_chat_admin), not something a regular participant has. Every open here should be for a real reason:
 * a complaint, a compliance request, a security review. */
export const AdminChatAuditPage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';
  const { showToast } = useToast();
  // On a phone only one pane fits: the list of conversations, or the open conversation (with a back button) - like the normal chat.
  const isPhone = useMediaQuery('(max-width: 760px)');
  const [pendingDelete, setPendingDelete] = useState(null); // { kind: 'thread' | 'message', thread, message? }
  const [deleting, setDeleting] = useState(false);
  const [threads, setThreads] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadThreads = useCallback(async () => {
    if (!isAdmin) { setLoading(false); return; }
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.adminListThreads();
      if (res.success) setThreads(res.data);
      else setLoadError(res.message || 'Conversations could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Conversations could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);
  useEffect(() => { loadThreads(); }, [loadThreads]);

  const openThread = async (id) => {
    setActiveId(id);
    const res = await hrService.adminListMessages(id);
    if (res.success) setMessages(res.data);
  };

  const confirmDelete = async () => {
    const target = pendingDelete;
    if (!target) return;
    setDeleting(true);
    try {
      const res = target.kind === 'thread'
        ? await hrService.adminDeleteThread(target.thread._id)
        : await hrService.adminDeleteMessage(target.thread._id, target.message._id);
      if (!res.success) { showToast(res.message || 'Could not delete.', 'error'); return; }
      showToast(res.message || 'Deleted.', 'success');
      if (target.kind === 'thread') {
        setThreads((list) => list.filter((t) => String(t._id) !== String(target.thread._id)));
        setActiveId(null);
        setMessages([]);
      } else {
        setMessages((list) => list.filter((m) => String(m._id) !== String(target.message._id)));
        loadThreads();
      }
      setPendingDelete(null);
    } catch (err) {
      showToast(getErrorMessage(err, 'Could not delete.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="hr-soon" role="alert">
        <AlertCircle size={28} />
        <p>Chat audit is for administrators only.</p>
      </div>
    );
  }

  if (loading) return <PageLoader label="Loading conversations…" />;

  const activeThread = threads.find((t) => String(t._id) === String(activeId));
  let lastDateKey = null;

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title"><ShieldAlert size={18} /> Chat Audit</h2>
          <p className="page-subtitle">Every conversation, decrypted. Open one only for a real audit reason - this access is logged by being here.</p>
        </div>
      </div>

      {loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : (
        <div className={`hr-chat-layout hr-chat-audit-layout${isPhone && activeThread ? ' is-chat-open' : ''}`}>
          <div className="hr-chat-threads">
            {threads.length === 0 ? (
              <p className="hr-soon-tag">No conversations yet.</p>
            ) : (
              threads.map((thread) => (
                <button
                  type="button"
                  key={thread._id}
                  className={`hr-chat-thread-row ${String(thread._id) === String(activeId) ? 'is-active' : ''}`}
                  onClick={() => openThread(thread._id)}
                >
                  <Avatar {...threadAvatarProps(thread)} size={34} />
                  <span className="hr-chat-thread-main">
                    <span className="hr-chat-thread-name">{thread.type === 'group' && <Users size={12} />} {threadLabel(thread)}</span>
                    <span className="hr-chat-thread-preview">{thread.lastMessagePreview || 'No messages yet'}</span>
                  </span>
                  {thread.lastMessageAt && <span className="hr-chat-thread-time">{formatTime(thread.lastMessageAt)}</span>}
                </button>
              ))
            )}
          </div>
          <div className="hr-chat-conversation">
            {!activeThread ? (
              <div className="hr-empty-center"><p className="hr-soon-tag">Pick a conversation to audit.</p></div>
            ) : (
              <>
                <div className="hr-chat-conv-head">
                  <button type="button" className="hr-chat-widget-icon-btn hr-chat-back" onClick={() => { setActiveId(null); setMessages([]); }} aria-label="Back to conversations">
                    <ArrowLeft size={20} />
                  </button>
                  <Avatar {...threadAvatarProps(activeThread)} size={36} />
                  <span className="hr-chat-conv-head-info">
                    <span className="hr-chat-conv-head-name">{threadLabel(activeThread)}</span>
                    <span className="hr-chat-conv-head-sub">
                      {activeThread.type === 'group' ? `${activeThread.participants.length} members` : 'Direct message'}
                    </span>
                  </span>
                  <button type="button" className="btn btn-outline btn-sm hr-audit-delete" style={{ marginLeft: 'auto' }} onClick={() => setPendingDelete({ kind: 'thread', thread: activeThread })}>
                    <Trash2 size={14} /> <span className="hr-audit-delete-label">Delete conversation</span>
                  </button>
                </div>
                <div className="hr-chat-messages">
                  {messages.map((m) => {
                    const senderUser = activeThread.participants.find((p) => String(p._id) === String(m.sender?._id || m.sender));
                    const dateKey = dateKeyOf(m.createdAt);
                    const showSep = dateKey !== lastDateKey;
                    lastDateKey = dateKey;
                    return (
                      <React.Fragment key={m._id}>
                        {showSep && <DateSeparator dateKey={dateKey} />}
                        <div className="hr-chat-bubble-row">
                          <Avatar firstName={senderUser?.firstName} lastName={senderUser?.lastName} avatar={senderUser?.avatar} size={26} />
                          <div className="hr-chat-bubble">
                            <span className="hr-chat-bubble-sender">{m.senderName}</span>
                            {m.attachments?.map((a) => (
                              a.mime?.startsWith('image/') ? (
                                <a className="hr-chat-attachment" href={`${API_ORIGIN}/media/${a.token}`} target="_blank" rel="noreferrer" key={a.token}>
                                  <img src={`${API_ORIGIN}/media/${a.token}`} alt="attachment" />
                                </a>
                              ) : null
                            ))}
                            {m.text && <span className="hr-chat-bubble-text">{m.text}</span>}
                            <span className="hr-chat-bubble-time">{formatTime(m.createdAt)}{m.deletedAt ? ' · hidden by sender' : ''}</span>
                            <button type="button" className="hr-chat-bubble-delete hr-audit-msg-delete" aria-label="Delete this message permanently" onClick={() => setPendingDelete({ kind: 'message', thread: activeThread, message: m })}>
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        onClose={() => !deleting && setPendingDelete(null)}
        onConfirm={confirmDelete}
        isLoading={deleting}
        isDanger
        title={pendingDelete?.kind === 'thread' ? 'Delete conversation' : 'Delete message'}
        message={pendingDelete?.kind === 'thread'
          ? `Permanently delete "${pendingDelete ? threadLabel(pendingDelete.thread) : ''}" and every message in it? It disappears for everyone in it and cannot be undone.`
          : 'Permanently delete this message for everyone? This cannot be undone.'}
        confirmText="Yes, delete"
      />
    </div>
  );
};

export default AdminChatAuditPage;
