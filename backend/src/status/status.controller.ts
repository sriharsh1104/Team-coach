import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { mediaFileInterceptorOptions } from '../media/multer-options';
import { StatusService } from './status.service';
import {
  CreateStatusDto,
  StatusReactionDto,
  StatusReplyDto,
  StatusReportDto,
  UpdateStatusPrivacyDto,
} from './dto/status.dto';

@UseGuards(JwtAuthGuard)
@Controller('status')
export class StatusController {
  constructor(private readonly status: StatusService) {}

  @Get()
  list(@CurrentUser() user: { userId: string }) {
    return this.status.list(user.userId);
  }

  @Get('contacts')
  contacts(@CurrentUser() user: { userId: string }) {
    return this.status.contacts(user.userId);
  }

  @Get('privacy')
  privacy(@CurrentUser() user: { userId: string }) {
    return this.status.getPrivacy(user.userId);
  }

  @Put('privacy')
  updatePrivacy(
    @CurrentUser() user: { userId: string },
    @Body() dto: UpdateStatusPrivacyDto,
  ) {
    return this.status.updatePrivacy(user.userId, dto);
  }

  @Get('archive')
  archive(@CurrentUser() user: { userId: string }) {
    return this.status.archive(user.userId);
  }

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @UseInterceptors(
    FileInterceptor('file', mediaFileInterceptorOptions(32 * 1024 * 1024)),
  )
  create(
    @CurrentUser() user: { userId: string },
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: CreateStatusDto,
  ) {
    return this.status.create(user.userId, dto, file);
  }

  /** Legacy clients that still PUT a single status. Creates a new item. */
  @Put()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @UseInterceptors(
    FileInterceptor('file', mediaFileInterceptorOptions(32 * 1024 * 1024)),
  )
  upsert(
    @CurrentUser() user: { userId: string },
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: CreateStatusDto,
  ) {
    const keep =
      body.keepImage === '1' ||
      body.keepImage === 'true' ||
      body.keepImage === 'yes';
    return this.status.upsert(user.userId, body.text, file, keep);
  }

  @Delete()
  clear(@CurrentUser() user: { userId: string }) {
    return this.status.clear(user.userId);
  }

  @Post('mute/:userId')
  mute(
    @CurrentUser() user: { userId: string },
    @Param('userId') mutedUserId: string,
  ) {
    return this.status.mute(user.userId, mutedUserId);
  }

  @Delete('mute/:userId')
  unmute(
    @CurrentUser() user: { userId: string },
    @Param('userId') mutedUserId: string,
  ) {
    return this.status.unmute(user.userId, mutedUserId);
  }

  @Get('item/:id')
  getItem(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.status.getItem(user.userId, id);
  }

  @Post('item/:id/view')
  view(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.status.markViewed(user.userId, id);
  }

  @Get('item/:id/viewers')
  viewers(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.status.viewers(user.userId, id);
  }

  @Put('item/:id/reaction')
  react(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
    @Body() dto: StatusReactionDto,
  ) {
    return this.status.react(user.userId, id, dto);
  }

  @Delete('item/:id/reaction')
  unreact(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.status.unreact(user.userId, id);
  }

  @Get('item/:id/reactions')
  reactions(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.status.reactionList(user.userId, id);
  }

  @Post('item/:id/reply')
  reply(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
    @Body() dto: StatusReplyDto,
  ) {
    return this.status.reply(user.userId, id, dto);
  }

  @Post('item/:id/report')
  report(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
    @Body() dto: StatusReportDto,
  ) {
    return this.status.report(user.userId, id, dto.reason);
  }

  @Delete('item/:id')
  deleteOne(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.status.deleteOne(user.userId, id);
  }
}
