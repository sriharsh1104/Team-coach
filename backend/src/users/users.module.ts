import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { IncompleteProfileCleanupService } from './incomplete-profile-cleanup.service';

@Module({
  imports: [AuthModule, MediaModule],
  providers: [UsersService, IncompleteProfileCleanupService],
  controllers: [UsersController],
})
export class UsersModule {}
