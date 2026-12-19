import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CreateTryoutDto } from './dto/create-tryout.dto';
import { TryoutsService } from './tryouts.service';

const applyThrottleLimit = process.env.NODE_ENV === 'test' ? 100000 : 8;

@Controller()
export class TryoutsController {
  constructor(private readonly tryouts: TryoutsService) {}

  /** Public marketing form — no account required. */
  @Throttle({ default: { limit: applyThrottleLimit, ttl: 60000 } })
  @Post('public/tryouts')
  submit(@Body() dto: CreateTryoutDto) {
    return this.tryouts.submit(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('tryouts')
  list(@CurrentUser() user: { userId: string }) {
    return this.tryouts.listForOwner(user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('tryouts/:id/reviewed')
  markReviewed(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.tryouts.markReviewed(user.userId, id);
  }
}
