import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../prisma/prisma.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthUser } from '../decorators/current-user.decorator';
import {
  STUDENT_HISTORY_TOKEN_ALLOWED,
  STUDENT_HISTORY_TOKEN_REQUIRED,
} from '../decorators/student-history-token.decorator';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest();
    const token = this.extractToken(request);
    if (!token) throw new UnauthorizedException('Missing bearer token');

    let payload: { sub: string; tv?: number; scope?: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    const isStudentHistoryToken = payload.scope === 'student-history';
    const historyTokenRequired = this.reflector.getAllAndOverride<boolean>(
      STUDENT_HISTORY_TOKEN_REQUIRED,
      [context.getHandler(), context.getClass()],
    );
    if (historyTokenRequired && !isStudentHistoryToken) {
      throw new UnauthorizedException('Authenticate with your registered student device first.');
    }
    if (payload.scope && !isStudentHistoryToken) {
      throw new UnauthorizedException('Invalid token scope');
    }
    if (
      isStudentHistoryToken &&
      !this.reflector.getAllAndOverride<boolean>(STUDENT_HISTORY_TOKEN_ALLOWED, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      throw new ForbiddenException('This device token can only access student-owned information.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
        student: true,
        lecturer: true,
      },
    });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is not active');
    }
    if ((payload.tv ?? 0) !== user.tokenVersion) {
      throw new UnauthorizedException('Session has been revoked. Please sign in again.');
    }
    if (
      isStudentHistoryToken &&
      (user.role.name !== 'STUDENT' || !user.student || user.student.status !== 'ACTIVE')
    ) {
      throw new UnauthorizedException('Student device access is no longer active.');
    }

    const authUser: AuthUser = {
      ...user,
      roleName: user.role.name,
      permissions: user.role.permissions.map((rp) => rp.permission.code),
      studentId: user.student?.id,
      lecturerId: user.lecturer?.id,
    };
    request.user = authUser;
    return true;
  }

  private extractToken(request: { headers: Record<string, unknown> }): string | null {
    const auth = request.headers['authorization'];
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
      return auth.slice(7);
    }
    return null;
  }
}
