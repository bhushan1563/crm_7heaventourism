import React from 'react';
import { Edit2, UserPlus, X } from 'lucide-react';
import Avatar from '../Avatar';
import { API_ORIGIN } from '../../../services/api';

/** "Contact info" / "Group info", like WhatsApp: who is in the conversation, and every photo shared in it. */
export const ChatInfoSheet = ({ thread, title, subtitle, avatarProps, meId, online, photos, onClose, onRename, onManageMembers }) => (
  <div className="hr-chat-info-backdrop" role="presentation" onClick={onClose}>
    <aside className="hr-chat-info" role="dialog" aria-label={thread.type === 'group' ? 'Group info' : 'Contact info'} onClick={(e) => e.stopPropagation()}>
      <div className="hr-chat-info-head">
        <strong>{thread.type === 'group' ? 'Group info' : 'Contact info'}</strong>
        <button type="button" className="hr-chat-widget-icon-btn" onClick={onClose} aria-label="Close info"><X size={18} /></button>
      </div>

      <div className="hr-chat-info-hero">
        <Avatar {...avatarProps} size={84} />
        <h3>{title}</h3>
        {subtitle && <p>{subtitle}</p>}
      </div>

      {thread.type === 'group' && (
        <div className="hr-chat-info-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={onRename}><Edit2 size={14} /> Rename group</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={onManageMembers}><UserPlus size={14} /> Add or remove people</button>
        </div>
      )}

      <section className="hr-chat-info-section" aria-label="Members">
        <h4>{thread.type === 'group' ? `${thread.participants.length} members` : 'About'}</h4>
        {thread.participants.map((p) => (
          <div className="hr-chat-info-person" key={p._id}>
            <Avatar firstName={p.firstName} lastName={p.lastName} avatar={p.avatar} size={38} online={online.has(String(p._id))} />
            <span>
              <strong>{`${p.firstName || ''} ${p.lastName || ''}`.trim()}{String(p._id) === String(meId) ? ' (You)' : ''}</strong>
              {p.email && <small>{p.email}</small>}
            </span>
          </div>
        ))}
      </section>

      <section className="hr-chat-info-section" aria-label="Photos shared">
        <h4>Photos shared ({photos.length})</h4>
        {photos.length === 0 ? (
          <p className="hr-chat-info-empty">No photos have been shared in this conversation yet.</p>
        ) : (
          <div className="hr-chat-info-photos">
            {photos.map((token) => (
              <a key={token} href={`${API_ORIGIN}/media/${token}`} target="_blank" rel="noreferrer" aria-label="Open photo">
                <img src={`${API_ORIGIN}/media/${token}/thumb`} alt="" loading="lazy" />
              </a>
            ))}
          </div>
        )}
      </section>
    </aside>
  </div>
);

export default ChatInfoSheet;
