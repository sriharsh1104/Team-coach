import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { StatusController } from './status.controller';
import { StatusService } from './status.service';

@Module({
  imports: [AuthModule, MediaModule],
  controllers: [StatusController],
  providers: [StatusService],
})
export class StatusModule {}
