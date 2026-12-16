import type { IncomingMessage } from 'node:http';
import { INestApplicationContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { ServerOptions } from 'socket.io';
import { isAllowedOrigin, socketOrigins } from './cors-origins';

/**
 * Enforces the configured HTTP CORS origin policy across Socket.IO polling and WebSocket upgrades
 * while preserving native mobile clients that omit a browser Origin header.
 *
 * Uses the default in-memory Socket.IO adapter (single-instance). When horizontally scaling
 * beyond one backend instance, attach a shared adapter (e.g. @socket.io/redis-adapter) here.
 */
export class CorsIoAdapter extends IoAdapter {
  private readonly allowedOrigins: string[];
  private readonly isDevelopment: boolean;

  constructor(appOrHttpServer: INestApplicationContext) {
    super(appOrHttpServer);
    const configService = appOrHttpServer.get(ConfigService);
    this.allowedOrigins = socketOrigins(
      configService.get<string>('CORS_ORIGINS'),
      configService.get<string>('PUBLIC_API_URL'),
    );
    this.isDevelopment = configService.get<string>('NODE_ENV') === 'development';
  }

  createIOServer(port: number, options?: ServerOptions) {
    return super.createIOServer(port, {
      ...options,
      cors: {
        origin: (
          origin: string | undefined,
          callback: (err: Error | null, allow?: boolean) => void,
        ) => {
          if (isAllowedOrigin(origin, this.allowedOrigins, this.isDevelopment)) {
            return callback(null, true);
          }
          return callback(new Error(`Origin '${origin}' is not allowed by WebSocket CORS policy.`));
        },
        methods: ['GET', 'POST'],
        credentials: true,
      },
      allowRequest: (
        req: IncomingMessage,
        callback: (err: string | null | undefined, success: boolean) => void,
      ) => {
        const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : undefined;
        if (isAllowedOrigin(origin, this.allowedOrigins, this.isDevelopment)) {
          return callback(null, true);
        }
        return callback(`Origin '${origin}' is not allowed by WebSocket policy.`, false);
      },
    });
  }
}
