import { Module } from '@nestjs/common';
import { MailerModule } from '../mailer/mailer.module';
import { TryoutsController } from './tryouts.controller';
import { TryoutsService } from './tryouts.service';

@Module({
  imports: [MailerModule],
  controllers: [TryoutsController],
  providers: [TryoutsService],
})
export class TryoutsModule {}
