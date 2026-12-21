import React from 'react';
import { initialsOf, colorFor } from '../../utils/avatar';

/** A person's uploaded photo, or a round colored-initials avatar when they have not set one. Pass `online` to add
 * the small green presence dot (see usePresence) - omitted entirely when the caller doesn't track presence. */
export const Avatar = ({ firstName = '', lastName = '', avatar = '', size = 36, online }) => {
  const inner = avatar ? (
    <img
      className="hr-avatar hr-avatar-photo"
      src={avatar}
      alt=""
      draggable={false}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="hr-avatar"
      style={{ width: size, height: size, fontSize: size * 0.38, background: colorFor(`${firstName}${lastName}`) }}
    >
      {initialsOf(firstName, lastName)}
    </span>
  );

  if (online === undefined) return inner;
  return (
    <span className="hr-avatar-wrap">
      {inner}
      {online && <span className="hr-avatar-dot" aria-label="Online" />}
    </span>
  );
};

export default Avatar;
