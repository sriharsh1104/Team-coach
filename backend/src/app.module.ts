import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { AppUpdateController } from './app-update/app-update.controller';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AdminModule } from './admin/admin.module';
import { AnnouncementsModule } from './announcements/announcements.module';
import { AuthModule } from './auth/auth.module';
import { OrgModule } from './org/org.module';
import { UsersModule } from './users/users.module';
import { MediaModule } from './media/media.module';
import { ChatModule } from './chat/chat.module';
import { ScrimsModule } from './scrims/scrims.module';
import { StatsModule } from './stats/stats.module';
import { VoiceModule } from './voice/voice.module';
import { RealtimeModule } from './realtime/realtime.module';
import { WebsiteModule } from './website/website.module';
import { MapsModule } from './maps/maps.module';
import { GamesModule } from './games/games.module';
// TODO(phone-verify): re-enable Telegram phone verification when ready.
// import { PhoneVerifyModule } from './phone-verify/phone-verify.module';
import { LiveModule } from './live/live.module';
import { TrackerModule } from './tracker/tracker.module';
import { StatusModule } from './status/status.module';
import { TryoutsModule } from './tryouts/tryouts.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: `.env.${process.env.NODE_ENV ?? 'development'}`,
    }),
    ThrottlerModule.forRoot([
      {
        // Chat screens fire several HTTP calls per open (history, read,
        // receipts). 20/min was too tight and 429'd after a few channel
        // switches. Auth/org-join still use stricter per-route @Throttle.
        // Effectively unlimited in tests (--runInBand fires many back-to-back).
        ttl: 60000,
        limit: process.env.NODE_ENV === 'test' ? 100000 : 120,
      },
    ]),
    PrismaModule,
    AdminModule,
    AnnouncementsModule,
    AuthModule,
    OrgModule,
    UsersModule,
    MediaModule,
    ChatModule,
    ScrimsModule,
    StatsModule,
    VoiceModule,
    RealtimeModule,
    WebsiteModule,
    MapsModule,
    GamesModule,
    // TODO(phone-verify): PhoneVerifyModule,
    LiveModule,
    TrackerModule,
    StatusModule,
    TryoutsModule,
  ],
  controllers: [AppController, AppUpdateController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
