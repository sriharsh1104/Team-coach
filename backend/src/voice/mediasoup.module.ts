import { Module } from '@nestjs/common';
import { MediasoupSfuService } from './mediasoup-sfu.service';

/**
 * Split out from VoiceModule so GamesModule can read live voice-room
 * occupancy (for the Games hub's "voice is live here" indicator) without
 * creating a GamesModule ↔ VoiceModule import cycle — VoiceModule already
 * imports GamesModule for roster/membership checks on who may join a game's
 * voice channel.
 */
@Module({
  providers: [MediasoupSfuService],
  exports: [MediasoupSfuService],
})
export class MediasoupModule {}
