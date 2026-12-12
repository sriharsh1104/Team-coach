import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsArray, IsOptional, IsString } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { LiveService } from './live.service';

class StartLiveSessionDto {
  /** youtube / twitch / kick — multi-select when streaming to several at once. */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  platforms?: string[];
}

@Controller('live')
@UseGuards(JwtAuthGuard)
export class LiveController {
  constructor(private readonly liveService: LiveService) {}

  /**
   * Poll YouTube Live Chat for an active broadcast.
   * Query: videoId (or watch/live URL), optional pageToken from the prior response.
   */
  @Get('youtube-chat')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  youtubeChat(
    @Query('videoId') videoId: string,
    @Query('pageToken') pageToken?: string,
  ) {
    return this.liveService.fetchYoutubeLiveChat(videoId ?? '', pageToken);
  }

  /** Called by GoLiveScreen right as the RTMP broadcast starts. */
  @Post('sessions/start')
  startSession(
    @CurrentUser() user: { userId: string },
    @Body() body: StartLiveSessionDto,
  ) {
    return this.liveService.startLiveSession(user.userId, body?.platforms ?? []);
  }

  /** Called by GoLiveScreen right as the RTMP broadcast stops. */
  @Post('sessions/:id/end')
  endSession(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.liveService.endLiveSession(user.userId, id);
  }
}
