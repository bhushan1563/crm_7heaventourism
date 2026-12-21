import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessageCircle, X, ArrowLeft, Send, Users, ExternalLink } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import hrService from '../../services/hrService';
import { getSocket } from '../../services/socket';
import { setActiveChat } from '../../utils/activeChat';
import { usePresence } from '../../hooks/usePresence';
import { API_ORIGIN } from '../../services/api';
import Avatar from './Avatar';
import './hrShell.css';

const formatTime = (iso) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

const threadLabel = (thread, myId) => {
  if (thread.type === 'group') return thread.name || 'Group chat';
  const other = thread.participants.find((p) => String(p._id) !== String(myId));
  return other ? `${other.firstName} ${other.lastName}` : 'Conversation';
};

/** A small floating chat popup, available from anywhere in HR Management (not just the Chat page itself) - the
 * same conversations, in a quick-access widget, matching the reference dashboard's chat bubble. */
export const HrChatWidget = () => {
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const online = usePresence();
  const [isOpen, setIsOpen] = useState(false);
  const [threads, setThreads] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const panelRef = useRef(null);
  const bottomRef = useRef(null);

  const loadThreads = useCallback(async () => {
    const res = await hrService.listThreads();
    if (res.success) setThreads(res.data);
  }, []);

  useEffect(() => { loadThreads(); }, [loadThreads]);
  useEffect(() => {
    const id = setInterval(loadThreads, 30000);
    return () => clearInterval(id);
  }, [loadThreads]);

  const openThread = async (threadId) => {
    setActiveId(threadId);
    const res = await hrService.listMessages(threadId);
    if (res.success) setMessages(res.data);
    hrService.markThreadRead(threadId).then(() => {
      setThreads((list) => list.map((t) => (t._id === threadId ? { ...t, unreadCount: 0 } : t)));
    });
  };

  useEffect(() => { bottomRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [messages]);

  useEffect(() => {
    let active = true;
    let socket = null;
    const onMessage = async (message) => {
      // Only a conversation that is open on screen counts as seen; a closed panel must leave it unread.
      if (isOpen && String(message.thread) === String(activeId)) {
        setMessages((list) => (list.some((m) => String(m._id) === String(message._id)) ? list : [...list, message]));
        if (document.visibilityState === 'visible') {
          // wait for the read to be recorded before refreshing the list, or the unread badge would come straight back
          try { await hrService.markThreadRead(message.thread); } catch { /* the refresh shows the truth */ }
        }
      }
      loadThreads();
    };
    Promise.resolve(getSocket(token)).then((s) => {
      if (!s || !active) return;
      socket = s;
      socket.on('chat:message', onMessage);
    });
    return () => {
      active = false;
      socket?.off('chat:message', onMessage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, activeId, isOpen]);

  // Tell the notification bell which conversation is on screen (none while the panel is closed).
  useEffect(() => {
    setActiveChat(isOpen ? activeId : '');
    return () => setActiveChat('');
  }, [isOpen, activeId]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onPointerDown = (event) => {
      if (panelRef.current && !panelRef.current.contains(event.target) && !event.target.closest('.hr-chat-widget-bubble')) setIsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [isOpen]);

  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || !activeId) return;
    setText('');
    const res = await hrService.sendMessage(activeId, { text: body });
    if (res.success) {
      setMessages((list) => [...list, res.data]);
      loadThreads();
    }
  };

  const unreadTotal = threads.reduce((sum, t) => sum + (t.unreadCount || 0), 0);
  const activeThread = threads.find((t) => String(t._id) === String(activeId));

  return (
    <div className="hr-chat-widget">
      {isOpen && (
        <div className="hr-chat-widget-panel" ref={panelRef}>
          {!activeThread ? (
            <>
              <div className="hr-chat-widget-head">
                <span className="hr-chat-widget-head-name">Chats</span>
                <button type="button" className="hr-chat-widget-icon-btn" title="Open full chat" onClick={() => { setIsOpen(false); navigate('/hr/chat'); }}>
                  <ExternalLink size={15} />
                </button>
                <button type="button" className="hr-chat-widget-icon-btn" aria-label="Close chat" onClick={() => setIsOpen(false)}><X size={16} /></button>
              </div>
              <div className="hr-chat-widget-body">
                <div className="hr-chat-widget-threads">
                  {threads.length === 0 ? (
                    <p className="hr-bell-empty">No conversations yet.</p>
                  ) : (
                    threads.map((thread) => (
                      <button type="button" key={thread._id} className="hr-chat-widget-thread-row" onClick={() => openThread(thread._id)}>
                        {thread.type === 'group' ? <Avatar firstName="G" lastName="" size={32} /> : (() => {
                          const other = thread.participants.find((p) => String(p._id) !== String(user?._id));
                          return <Avatar firstName={other?.firstName} lastName={other?.lastName} avatar={other?.avatar} size={32} online={other ? online.has(String(other._id)) : undefined} />;
                        })()}
                        <span className="hr-chat-widget-thread-main">
                          <span className="hr-chat-widget-thread-name">{thread.type === 'group' && <Users size={11} />} {threadLabel(thread, user?._id)}</span
                          ><span className="hr-chat-widget-thread-preview">{thread.lastMessagePreview || 'No messages yet'}</span>
                        </span>
                        {thread.unreadCount > 0 && <span className="hr-bell-badge" style={{ position: 'static' }}>{thread.unreadCount}</span>}
                      </button>
                    ))
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="hr-chat-widget-head">
                <button type="button" className="hr-chat-widget-icon-btn" aria-label="Back to conversations" onClick={() => setActiveId(null)}><ArrowLeft size={16} /></button>
                <span className="hr-chat-widget-head-info">
                  <span className="hr-chat-widget-head-name">{threadLabel(activeThread, user?._id)}</span>
                  <span className="hr-chat-widget-head-sub">{activeThread.type === 'group' ? `${activeThread.participants.length} members` : 'Direct message'}</span>
                </span>
                <button type="button" className="hr-chat-widget-icon-btn" aria-label="Close chat" onClick={() => setIsOpen(false)}><X size={16} /></button>
              </div>
              <div className="hr-chat-widget-body hr-chat-messages" style={{ padding: 10 }}>
                {messages.map((m) => {
                  const mine = String(m.sender?._id || m.sender) === String(user?._id);
                  return (
                    <div key={m._id} className={`hr-chat-bubble ${mine ? 'is-mine' : ''}`}>
                      {!mine && activeThread.type === 'group' && <span className="hr-chat-bubble-sender">{m.senderName}</span>}
                      {m.attachments?.map((a) => (
                        a.mime?.startsWith('image/') ? (
                          <span className="hr-chat-attachment" key={a.token}>
                            <img src={`${API_ORIGIN}/media/${a.token}`} alt="attachment" />
                          </span>
                        ) : null
                      ))}
                      {m.text && <span className="hr-chat-bubble-text">{m.text}</span>}
                      <span className="hr-chat-bubble-time">{formatTime(m.createdAt)}</span>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>
              <form className="hr-chat-composer" onSubmit={send}>
                <input className="form-input" placeholder="Write a message…" value={text} onChange={(e) => setText(e.target.value)} />
                <button type="submit" className="btn btn-primary btn-sm" disabled={!text.trim()} aria-label="Send message"><Send size={14} /></button>
              </form>
            </>
          )}
        </div>
      )}
      <button type="button" className="hr-chat-widget-bubble" aria-label={unreadTotal ? `Open chat, ${unreadTotal} unread` : 'Open chat'} onClick={() => setIsOpen((v) => !v)}>
        <MessageCircle size={22} />
        {unreadTotal > 0 && <span className="hr-bell-badge">{unreadTotal > 9 ? '9+' : unreadTotal}</span>}
      </button>
    </div>
  );
};

export default HrChatWidget;
