'use client';

import { io, type Socket } from 'socket.io-client';
import { getSocketBaseUrl } from './env';
import { getStoredToken } from './auth';

export function connectSessionSocket(sessionId: string): Socket | null {
  const token = getStoredToken();
  if (!token) return null;
  const socket = io(getSocketBaseUrl(), {
    auth: { token },
    transports: ['websocket', 'polling'],
  });
  socket.on('connect', () => {
    socket.emit('session:join', sessionId);
  });
  return socket;
}
