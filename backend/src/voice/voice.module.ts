import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ChatModule } from '../chat/chat.module';
import { MembershipModule } from '../membership/membership.module';
import { GamesModule } from '../games/games.module';
import { PushNotificationService } from '../common/push-notification.service';
import { VoiceService } from './voice.service';
import { VoiceController } from './voice.controller';
import { VoiceGateway } from './voice.gateway';
import { MediasoupModule } from './mediasoup.module';

@Module({
  imports: [AuthModule, ChatModule, MembershipModule, GamesModule, MediasoupModule],
  providers: [VoiceService, VoiceGateway, PushNotificationService],
  controllers: [VoiceController],
})
export class VoiceModule {}
