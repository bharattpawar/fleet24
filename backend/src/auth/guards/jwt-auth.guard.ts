import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Inject,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { AuthenticatedUserPayload } from '../decorators/auth.decorators';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { and, eq, gt } from 'drizzle-orm';
import { DRIZZLE_CONNECTION } from '../../database/database.constants';
import * as schema from '../../database/schema';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Inject(DRIZZLE_CONNECTION) private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const authHeader = request.headers.authorization;

    if (!authHeader) {
      throw new UnauthorizedException('Missing authorization header');
    }

    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Invalid authorization format. Expected "Bearer <token>"');
    }

    let payload: AuthenticatedUserPayload;
    try {
      const secret = this.configService.get<string>('JWT_ACCESS_SECRET');
      payload = await this.jwtService.verifyAsync<AuthenticatedUserPayload>(token, {
        secret,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Invalid token';
      throw new UnauthorizedException(`Authentication failed: ${message}`);
    }

    if (!payload?.userId || !payload.sessionId) {
      throw new UnauthorizedException('Token payload is missing required identifiers');
    }

    const session = await this.db.query.userSessions.findFirst({
      where: and(
        eq(schema.userSessions.id, payload.sessionId),
        eq(schema.userSessions.userId, payload.userId),
        eq(schema.userSessions.isRevoked, false),
        gt(schema.userSessions.expiresAt, new Date()),
      ),
    });
    const user =
      session &&
      (await this.db.query.users.findFirst({
        where: and(eq(schema.users.id, payload.userId), eq(schema.users.isActive, true)),
      }));
    if (!session || !user)
      throw new UnauthorizedException('Session has ended or account is inactive.');

    // Attach authenticated user to request
    (request as unknown as { user: AuthenticatedUserPayload }).user = payload;
    return true;
  }
}
