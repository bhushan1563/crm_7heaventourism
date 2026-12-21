// Which conversation the person is looking at right now (empty when none is on screen). The notification bell reads
// it so a message that arrives in the chat they already have open is never added to the bell.
let activeThreadId = '';
export const setActiveChat = (id) => { activeThreadId = id ? String(id) : ''; };
export const getActiveChat = () => activeThreadId;
