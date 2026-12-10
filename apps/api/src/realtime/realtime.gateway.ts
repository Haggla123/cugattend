import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from './realtime.service';

export interface SocketUser {
  id: string;
  roleName: string;
  lecturerId?: string;
}

const PRIVILEGED_ROLES = new Set(['ADMIN', 'ICT_ADMIN', 'SUPER_ADMIN']);

/**
 * Socket.IO gateway. Authenticates the handshake with the same JWT used for
 * REST, joins each socket to `user:{id}`, and authorises session-room joins
 * (lecturer who owns the session, or privileged admin roles).
 */
@WebSocketGateway({
  cors: {
    origin: (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
      .split(',')
      .map((o) => o.trim()),
    credentials: true,
  },
})
@Injectable()
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  afterInit() {
    this.realtime.setServer(this.server);
  }

  async handleConnection(client: Socket) {
    try {
      const auth = client.handshake.headers?.authorization;
      const token =
        (client.handshake.auth?.token as string | undefined) ??
        (typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : undefined);
      if (!token) throw new Error('no token');
      const payload = await this.jwt.verifyAsync<{ sub: string }>(token);
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: { role: true, lecturer: true },
      });
      if (!user || user.status !== 'ACTIVE') throw new Error('inactive');

      const socketUser: SocketUser = {
        id: user.id,
        roleName: user.role.name,
        lecturerId: user.lecturer?.id,
      };
      client.data.user = socketUser;
      await client.join(`user:${user.id}`);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(_client: Socket) {}

  @SubscribeMessage('session:join')
  async joinSession(client: Socket, sessionId: string) {
    const user = client.data.user as SocketUser | undefined;
    if (!user || typeof sessionId !== 'string') return { ok: false };

    const session = await this.prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      select: { lecturerId: true },
    });
    // Only the owning lecturer or privileged admin roles may join a session room.
    const permitted =
      !!session &&
      (session.lecturerId === user.id || PRIVILEGED_ROLES.has(user.roleName));
    if (!permitted) return { ok: false };
    await client.join(`session:${sessionId}`);
    return { ok: true };
  }

  @SubscribeMessage('session:leave')
  async leaveSession(client: Socket, sessionId: string) {
    if (typeof sessionId === 'string') await client.leave(`session:${sessionId}`);
    return { ok: true };
  }

  @SubscribeMessage('ping')
  ping() {
    return { ok: true };
  }
}
