import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { GifService } from './gif.service';

/** Trending/search GIFs for the chat attachment picker, proxied through
 * Giphy so the API key never ships inside the client. */
@Controller('chat/gifs')
@UseGuards(JwtAuthGuard)
export class GifController {
  constructor(private readonly gifs: GifService) {}

  @Get('trending')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  trending() {
    return this.gifs.trending();
  }

  @Get('search')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  search(@Query('q') q?: string) {
    return this.gifs.search(q ?? '');
  }
}
