import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ChatModule } from '../chat/chat.module';
import { MediasoupModule } from '../voice/mediasoup.module';
import { PushNotificationService } from '../common/push-notification.service';
import { GamesLinkController } from './games-link.controller';
import { GamesStatsController } from './games-stats.controller';
import { GamesStatsService } from './games-stats.service';
import { GamesGateway } from './games.gateway';
import { GamesService } from './games.service';

/**
 * In-app Games section: seven live mini-games over Socket.IO (/games), plus
 * the REST leaderboard/stats read off the match history they leave behind.
 */
@Module({
  // MediasoupModule (not VoiceModule) — VoiceModule itself imports
  // GamesModule for roster/membership checks, so depending on VoiceModule
  // back would be a module import cycle.
  imports: [AuthModule, ChatModule, MediasoupModule],
  controllers: [GamesLinkController, GamesStatsController],
  providers: [
    GamesService,
    GamesGateway,
    GamesStatsService,
    PushNotificationService,
  ],
  // VoiceModule reads live room membership to authorise joining a game's
  // voice channel (who's currently playing or watching that room).
  exports: [GamesService],
})
export class GamesModule {}
