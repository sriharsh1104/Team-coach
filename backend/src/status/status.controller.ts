import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { mediaFileInterceptorOptions } from '../media/multer-options';
import { StatusService } from './status.service';

@UseGuards(JwtAuthGuard)
@Controller('status')
export class StatusController {
  constructor(private readonly status: StatusService) {}

  @Get()
  list(@CurrentUser() user: { userId: string }) {
    return this.status.list(user.userId);
  }

  @Put()
  @UseInterceptors(
    FileInterceptor('file', mediaFileInterceptorOptions(8 * 1024 * 1024)),
  )
  upsert(
    @CurrentUser() user: { userId: string },
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: { text?: string; keepImage?: string },
  ) {
    if (file && !file.mimetype.toLowerCase().startsWith('image/')) {
      throw new BadRequestException('Status can only include an image');
    }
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
}
