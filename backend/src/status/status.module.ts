import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { ChatModule } from '../chat/chat.module';
import { PushNotificationService } from '../common/push-notification.service';
import { StatusController } from './status.controller';
import { StatusService } from './status.service';

@Module({
  imports: [AuthModule, MediaModule, ChatModule],
  controllers: [StatusController],
  providers: [StatusService, PushNotificationService],
})
export class StatusModule {}
