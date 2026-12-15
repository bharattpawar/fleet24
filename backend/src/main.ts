import { isAllowedOrigin, parseCorsOrigins } from './config/cors-origins';
import { activeDevLoginShortcuts } from './config/env.validation';
import { buildHelmetOptions } from './config/security-headers';
import { parseTrustProxySetting } from './config/trust-proxy';
import { CorsIoAdapter } from './config/cors-io.adapter';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log'],
    rawBody: true, // Enables req.rawBody on all routes without breaking body parsers
  });

  const configService = app.get(ConfigService);
  const isDevelopment = configService.get<string>('NODE_ENV') === 'development';

  const trustProxy = parseTrustProxySetting(configService.get<string>('TRUST_PROXY'));
  app.set('trust proxy', trustProxy);
  app.use(helmet(buildHelmetOptions(!isDevelopment)));
  app.enableShutdownHooks();

  // Global uncaught exception protection against transient network drops (e.g. Supabase connection resets)
  process.on('uncaughtException', (err: any) => {
    if (
      err?.code === 'ECONNRESET' ||
      err?.code === 'ETIMEDOUT' ||
      err?.code === 'ENOTFOUND' ||
      err?.message?.includes('ECONNRESET')
    ) {
      logger.warn(`[TransientNetworkError] Handled socket drop gracefully: ${err.message}`);
      return;
    }
    logger.error('[FatalUncaughtException]', err);
  });

  // Global API routing prefix
  app.setGlobalPrefix('api/v1');

  // Input validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // Global filters and interceptors
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());

  // CORS Configuration
  const allowedOrigins = parseCorsOrigins(configService.get<string>('CORS_ORIGINS'));
  const publicApiUrl = configService.get<string>('PUBLIC_API_URL');
  if (publicApiUrl) allowedOrigins.push(new URL(publicApiUrl).origin);

  app.enableCors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin, allowedOrigins, isDevelopment)) {
        return callback(null, true);
      }
      callback(new Error(`Origin '${origin}' is not allowed by CORS policy.`));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: true,
  });

  app.useWebSocketAdapter(new CorsIoAdapter(app));

  const port = configService.get<number>('PORT', 4000);
  // 0.0.0.0 so a container host (Render sets PORT) can reach it.
  await app.listen(port, '0.0.0.0');

  const devShortcuts = activeDevLoginShortcuts({
    NODE_ENV: configService.get<string>('NODE_ENV'),
    ALLOW_DEV_AUTH_BYPASS: configService.get<string>('ALLOW_DEV_AUTH_BYPASS'),
    DEV_FIXED_OTP: configService.get<string>('DEV_FIXED_OTP'),
    SMS_PROVIDER: configService.get<string>('SMS_PROVIDER'),
  });
  if (devShortcuts.length > 0) {
    logger.warn('================================================================');
    logger.warn('DEVELOPMENT LOGIN SHORTCUTS ARE ON. Anyone can sign in to any account:');
    devShortcuts.forEach((shortcut) => logger.warn(`  - ${shortcut}`));
    logger.warn('Never run a public server like this: set NODE_ENV=production.');
    logger.warn('================================================================');
  }

  logger.log(`Fleet24 backend is listening on http://localhost:${port}/api/v1`);
  logger.log(`Health endpoint: http://localhost:${port}/api/v1/health`);
  logger.log(`Readiness endpoint: http://localhost:${port}/api/v1/health/ready`);
}

bootstrap().catch((err) => {
  console.error('[Fleet24 Backend Startup Failure]', err);
  process.exit(1);
});
