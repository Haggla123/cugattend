import { Injectable } from '@nestjs/common';
import { Server } from 'socket.io';

export interface AttendanceCountPayload {
  sessionId: string;
  present: number;
  late: number;
  absent: number;
  excused: number;
  total: number;
}

@Injectable()
export class RealtimeService {
  private server?: Server;

  setServer(server: Server) {
    this.server = server;
  }

  emitToSession(sessionId: string, event: string, payload: unknown) {
    this.server?.to(`session:${sessionId}`).emit(event, payload);
  }

  emitToUser(userId: string, event: string, payload: unknown) {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }

  emitAttendanceCount(counts: AttendanceCountPayload) {
    this.emitToSession(counts.sessionId, 'attendance:count', counts);
  }

  emitCheckIn(sessionId: string, payload: unknown) {
    this.emitToSession(sessionId, 'attendance:checkin', payload);
  }

  emitSessionStatus(sessionId: string, status: string, extra?: unknown) {
    this.emitToSession(sessionId, 'session:status', { sessionId, status, ...(extra as object) });
  }
}
