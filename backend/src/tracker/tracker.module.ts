import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PushNotificationService } from '../common/push-notification.service';
import { TrackerController } from './tracker.controller';
import { TrackerService } from './tracker.service';

@Module({
  imports: [PrismaModule],
  controllers: [TrackerController],
  providers: [TrackerService, PushNotificationService],
})
export class TrackerModule {}
