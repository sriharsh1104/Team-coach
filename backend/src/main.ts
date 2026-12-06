import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Logger, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { corsOrigin } from './common/cors-origin';

const bootstrapLogger = new Logger('Bootstrap');

/**
 * mediasoup leave races used to reject with "Producer not found" outside any
 * await — Node's default unhandledRejection=throw killed the whole API and
 * every other voice peer with it. Swallow only that known leave noise.
 */
function isBenignMediasoupLeaveRace(reason: unknown): boolean {
  const msg = reason instanceof Error ? reason.message : String(reason);
  return (
    msg.includes('Producer not found') &&
    (msg.includes('rtpObserver') || msg.includes('removeProducer'))
  );
}

process.on('unhandledRejection', (reason) => {
  if (isBenignMediasoupLeaveRace(reason)) {
    bootstrapLogger.warn(
      `Ignored mediasoup leave race (room peers keep talking): ${
        reason instanceof Error ? reason.message : String(reason)
      }`,
    );
    return;
  }
  // Registering this listener disables Node's default crash — exit ourselves
  // for unknown rejections so the orchestrator can restart a clean process.
  bootstrapLogger.error(
    `Unhandled promise rejection — exiting: ${
      reason instanceof Error ? reason.stack ?? reason.message : String(reason)
    }`,
  );
  process.exit(1);
});

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Baseline security headers (CSP, HSTS, X-Frame-Options, nosniff, ...).
  // crossOriginResourcePolicy is relaxed from helmet's 'same-origin' default
  // to 'cross-origin' — web/mobile run on a different origin than this API
  // and load media/chat files (<img>/<video> src) directly from it; the
  // default would make browsers block exactly those loads.
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  // Trust exactly one hop (the reverse proxy/load balancer in front of this
  // app in every deployment this project documents). Without this, Express's
  // default req.ip resolves to the proxy's own address for every request,
  // which collapses the global ThrottlerGuard's per-IP rate limiting (login,
  // signup, org-join, 2FA, ...) into one shared bucket for all real clients —
  // a no-op locally, where there's no proxy and no X-Forwarded-For header to
  // trust in the first place.
  app.set('trust proxy', 1);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // '*' is fine for local/dev/stage testing, but a production deployment
  // must set CORS_ORIGIN explicitly rather than silently falling back to it.
  if (process.env.NODE_ENV === 'production' && !process.env.CORS_ORIGIN) {
    throw new Error('CORS_ORIGIN must be set when NODE_ENV=production');
  }
  // Invite / QR links are built from WEB_PUBLIC_URL; without it they silently
  // become http://localhost:5173/join/... on a live API.
  if (
    process.env.NODE_ENV === 'production' &&
    !process.env.WEB_PUBLIC_URL?.trim()
  ) {
    throw new Error('WEB_PUBLIC_URL must be set when NODE_ENV=production');
  }
  app.enableCors({
    origin: corsOrigin(),
  });

  // Uploaded screenshots/clips are served through a guarded route
  // (GET /media/files/:fileKey in media.controller.ts) that checks the
  // requester shares an org with the upload, not through a public static
  // mount — see that controller for the access-control logic.

  // SIGTERM/SIGINT from Docker stop → finish in-flight HTTP before exit so
  // zero-downtime deploys don't cut open requests mid-response.
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  bootstrapLogger.log(`Listening on ${port}`);
}
bootstrap();
