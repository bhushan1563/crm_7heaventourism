import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import UserModel from '../models/User.js';
import ChatThreadModel from '../models/ChatThread.js';

// One socket.io server for the whole app. Every connected socket joins a room named after its own user id, so
// "send this to user X" is just `io.to('user:<id>').emit(...)` - no per-socket bookkeeping needed elsewhere.
// Not available on Vercel/serverless (no persistent connection there) - callers must treat a null return as
// "no realtime push available right now", the same way the payslip cron is skipped there.
let io = null;

// How many open sockets each user currently has (a second browser tab counts twice) - only the transition
// between zero and one is "online"/"offline", so a tab closing doesn't wrongly mark a still-connected user away.
const onlineCounts = new Map();

export const initIO = (httpServer) => {
  io = new Server(httpServer, {
    // Same-origin deployments need no CORS at all; when allowed origins are configured, only those may connect.
    cors: { origin: config.corsOrigins?.length ? config.corsOrigins : true, methods: ['GET', 'POST'] }
  });

  // Why a live connection was refused before it was even opened (bad path, bad handshake) - for the server log.
  io.engine.on('connection_error', (err) => {
    console.warn(`[7Heaven] Live connection refused: ${err.message} (code ${err.code})`);
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || '';
      const decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
      if (typeof decoded.id !== 'string' || !/^[0-9a-f]{24}$/i.test(decoded.id)) return next(new Error('Invalid session'));
      const user = await UserModel.findById(decoded.id).select('_id deleted active');
      if (!user || user.deleted || !user.active) return next(new Error('Invalid session'));
      socket.userId = String(user._id);
      next();
    } catch (error) {
      console.warn(`[7Heaven] Live connection rejected: ${error.name === 'TokenExpiredError' ? 'session expired' : 'invalid session'}`);
      next(new Error('Invalid session'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.userId}`);

    const nextCount = (onlineCounts.get(socket.userId) || 0) + 1;
    onlineCounts.set(socket.userId, nextCount);
    socket.emit('presence:snapshot', { userIds: Array.from(onlineCounts.keys()) });
    if (nextCount === 1) io.emit('presence:online', { userId: socket.userId });

    // Typing indicator: relayed only to the OTHER members of a conversation the sender really belongs to, and at most
    // a few times a second per connection so a script cannot flood people.
    let lastTypingAt = 0;
    socket.on('chat:typing', async (payload = {}) => {
      try {
        const now = Date.now();
        if (payload.typing && now - lastTypingAt < 800) return;
        lastTypingAt = now;
        if (typeof payload.thread !== 'string' || !/^[0-9a-f]{24}$/i.test(payload.thread)) return;
        const thread = await ChatThreadModel.findById(payload.thread).select('participants');
        if (!thread || !thread.participants.some((p) => String(p._id || p) === socket.userId)) return;
        for (const p of thread.participants) {
          const id = String(p._id || p);
          if (id !== socket.userId) io.to(`user:${id}`).emit('chat:typing', { thread: payload.thread, userId: socket.userId, typing: Boolean(payload.typing) });
        }
      } catch {
        // a typing hint is never worth an error
      }
    });

    socket.on('disconnect', () => {
      const count = (onlineCounts.get(socket.userId) || 1) - 1;
      if (count <= 0) {
        onlineCounts.delete(socket.userId);
        io.emit('presence:offline', { userId: socket.userId });
      } else {
        onlineCounts.set(socket.userId, count);
      }
    });
  });

  return io;
};

export const getIO = () => io;

export const emitToUser = (userId, event, payload) => {
  if (!io) return;
  io.to(`user:${String(userId)}`).emit(event, payload);
};
