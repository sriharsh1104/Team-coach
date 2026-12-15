import { Module } from '@nestjs/common';
import { ChatModule } from '../chat/chat.module';
import { OrgModule } from '../org/org.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { AdminController, HelpController } from './admin.controller';
import { AdminService } from './admin.service';

// ChatModule is imported for ChatPresenceTracker alone — it is where
// "who is connected right now" actually lives, and the admin dashboard
// reads it rather than keeping a second, inevitably divergent copy.
// RealtimeModule: push directVoice.changed to the grantee so their app
// redraws the 1-on-1 entry without a logout.
// OrgModule: approve/reject org-creation requests through OrgService.
@Module({
  imports: [PrismaModule, ChatModule, RealtimeModule, OrgModule],
  controllers: [AdminController, HelpController],
  providers: [AdminService],
})
export class AdminModule {}
