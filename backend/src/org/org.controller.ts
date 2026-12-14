import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { createReadStream, existsSync } from 'fs';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { mediaFileInterceptorOptions } from '../media/multer-options';
import {
  MediaStorageService,
  localMediaType,
} from '../media/media-storage.service';
import { OrgService } from './org.service';
import { CreateOrgDto } from './dto/create-org.dto';
import { CreateAchievementDto } from './dto/create-achievement.dto';
import { AddContentCreatorDto } from './dto/add-content-creator.dto';
import { AssignStaffDto } from './dto/assign-staff.dto';
import { JoinOrgDto } from './dto/join-org.dto';
import {
  CancelGuildJoinDto,
  DecideGuildJoinDto,
  RequestGuildJoinDto,
} from './dto/guild-join-request.dto';
import { TransferOwnershipDto } from './dto/transfer-ownership.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { UpdateMemberGameDto } from './dto/update-member-game.dto';
import { RemoveMemberDto } from './dto/remove-member.dto';
import { AddRosterMemberDto } from './dto/add-roster-member.dto';
import { UpdateOrgSettingsDto } from './dto/update-org-settings.dto';
import { UpdateFreeFireGuildDto } from './dto/update-freefire-guild.dto';
import { UpdateOrgSocialHandlesDto } from './dto/update-org-social-handles.dto';
import { SetOwnRosterRoleDto } from './dto/set-own-roster-role.dto';

// An org code is guessable by brute force without a limit here — tighter
// than the app-wide default. Relaxed in tests, see app.module.ts.
const joinThrottleLimit = () => (process.env.NODE_ENV === 'test' ? 100000 : 5);

@UseGuards(JwtAuthGuard)
@Controller('orgs')
export class OrgController {
  constructor(
    private readonly orgService: OrgService,
    private readonly storage: MediaStorageService,
  ) {}

  /**
   * Production: queues an OrgCreationRequest for platform-admin approval.
   * E2E (NODE_ENV=test): still creates immediately unless
   * FORCE_ORG_CREATE_APPROVAL=1.
   */
  @Post()
  create(@CurrentUser() user: { userId: string }, @Body() dto: CreateOrgDto) {
    return this.orgService.submitOrgCreate(user.userId, dto);
  }

  /** Caller's outstanding org-creation request, if any. */
  @Get('creation-request')
  myCreationRequest(@CurrentUser() user: { userId: string }) {
    return this.orgService.getMyOrgCreationRequest(user.userId);
  }

  /** Attach a logo to the pending create-org request (applied on approve). */
  @Post('creation-request/logo')
  @UseInterceptors(
    FileInterceptor('file', mediaFileInterceptorOptions(8 * 1024 * 1024)),
  )
  async uploadPendingOrgLogo(
    @CurrentUser() user: { userId: string },
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file) throw new BadRequestException('Image file is required');
    if (!file.mimetype.startsWith('image/')) {
      throw new BadRequestException('Only image files are allowed for logos');
    }
    const stored = await this.storage.storeUploadedFile(file);
    return this.orgService.attachPendingOrgLogo(user.userId, stored);
  }

  /**
   * Owner default logo → Team + Guild + Organization chats (same starting
   * photo). Later each chat can set its own photo via /chat/meta/avatar.
   */
  @Post('me/default-logo')
  @UseInterceptors(
    FileInterceptor('file', mediaFileInterceptorOptions(8 * 1024 * 1024)),
  )
  async uploadOwnerDefaultLogo(
    @CurrentUser() user: { userId: string },
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file) throw new BadRequestException('Image file is required');
    if (!file.mimetype.startsWith('image/')) {
      throw new BadRequestException('Only image files are allowed for logos');
    }
    const stored = await this.storage.storeUploadedFile(file);
    return this.orgService.setOwnerDefaultLogo(user.userId, stored);
  }

  @Throttle({ default: { limit: joinThrottleLimit, ttl: 60000 } })
  @Post('join')
  join(@CurrentUser() user: { userId: string }, @Body() dto: JoinOrgDto) {
    return this.orgService.joinOrg(user.userId, dto);
  }

  @Get('me')
  getMine(@CurrentUser() user: { userId: string }) {
    return this.orgService.getMyOrgWithMembers(user.userId);
  }

  @Patch('me/role')
  setOwnRole(
    @CurrentUser() user: { userId: string },
    @Body() dto: SetOwnRosterRoleDto,
  ) {
    return this.orgService.setOwnRosterRole(user.userId, dto);
  }

  /** Guild logo for the browse list — streamed from this host, not storage. */
  @Get('guild/logo/:orgId')
  async guildLogo(@Param('orgId') orgId: string, @Res() res: Response) {
    const key = await this.orgService.guildLogoFileKey(orgId);
    if (!key) throw new NotFoundException('Logo not found');
    if (this.storage.isCloudinaryKey(key)) {
      await this.storage.pipeCloudinaryFile(key, res);
      return;
    }
    const filePath = this.storage.localFilePath(key);
    if (!existsSync(filePath)) throw new NotFoundException('Logo not found');
    res.setHeader('Content-Type', localMediaType(key));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    createReadStream(filePath).pipe(res);
  }

  /** Searchable guild list for users who are not in a guild yet. */
  @Get('guild/browse')
  browseGuilds(
    @CurrentUser() user: { userId: string },
    @Query('q') q?: string,
  ) {
    return this.orgService.browseGuilds(user.userId, q);
  }

  @Throttle({ default: { limit: joinThrottleLimit, ttl: 60000 } })
  @Post('guild/join')
  joinGuild(@CurrentUser() user: { userId: string }, @Body() dto: JoinOrgDto) {
    return this.orgService.joinGuild(user.userId, dto);
  }

  /**
   * Same pending-request flow as joinGuild (a code/invite link just finds
   * the org directly instead of asking which one) — the owner still has to
   * approve either way (see OrgService.joinGuild).
   */
  @Throttle({ default: { limit: joinThrottleLimit, ttl: 60000 } })
  @Post('guild/request')
  requestGuildJoin(
    @CurrentUser() user: { userId: string },
    @Body() dto: RequestGuildJoinDto,
  ) {
    return this.orgService.requestGuildJoin(user.userId, dto.orgId, dto.game);
  }

  /** The caller's own outstanding / decided requests. */
  @Get('guild/requests/mine')
  myGuildJoinRequests(@CurrentUser() user: { userId: string }) {
    return this.orgService.myGuildJoinRequests(user.userId);
  }

  @Post('guild/requests/cancel')
  cancelGuildJoinRequest(
    @CurrentUser() user: { userId: string },
    @Body() dto: CancelGuildJoinDto,
  ) {
    return this.orgService.cancelGuildJoinRequest(user.userId, dto.requestId);
  }

  /** Pending requests waiting on this org's leadership. */
  @Get('guild/requests')
  listGuildJoinRequests(@CurrentUser() user: { userId: string }) {
    return this.orgService.listGuildJoinRequests(user.userId);
  }

  @Post('guild/requests/decide')
  decideGuildJoinRequest(
    @CurrentUser() user: { userId: string },
    @Body() dto: DecideGuildJoinDto,
  ) {
    return this.orgService.decideGuildJoinRequest(
      user.userId,
      dto.requestId,
      dto.accept,
    );
  }

  /** Leave guild (+ roster seat for that org). Owner must transfer first. */
  @Post('guild/leave')
  leaveGuild(@CurrentUser() user: { userId: string }) {
    return this.orgService.leaveGuild(user.userId);
  }

  @Get('guild/me')
  getMyGuild(@CurrentUser() user: { userId: string }) {
    return this.orgService.getMyGuild(user.userId);
  }

  @Post('guild/roster')
  addToRoster(
    @CurrentUser() user: { userId: string },
    @Body() dto: AddRosterMemberDto,
  ) {
    return this.orgService.addGuildMemberToRoster(user.userId, dto);
  }

  @Post('guild/roster/remove')
  removeFromRoster(
    @CurrentUser() user: { userId: string },
    @Body() dto: RemoveMemberDto,
  ) {
    return this.orgService.removeFromRoster(user.userId, dto);
  }

  @Patch('members/role')
  changeMemberRole(
    @CurrentUser() user: { userId: string },
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.orgService.changeMemberRole(user.userId, dto);
  }

  @Patch('members/game')
  changeMemberGame(
    @CurrentUser() user: { userId: string },
    @Body() dto: UpdateMemberGameDto,
  ) {
    return this.orgService.changeMemberGame(user.userId, dto);
  }

  @Post('transfer-ownership')
  async transferOwnership(
    @CurrentUser() user: { userId: string },
    @Body() dto: TransferOwnershipDto,
  ) {
    await this.orgService.transferOwnership(user.userId, dto);
    return { success: true };
  }

  @Post('members/remove')
  async removeMember(
    @CurrentUser() user: { userId: string },
    @Body() dto: RemoveMemberDto,
  ) {
    await this.orgService.removeMember(user.userId, dto);
    return { success: true };
  }

  @Patch('settings')
  updateSettings(
    @CurrentUser() user: { userId: string },
    @Body() dto: UpdateOrgSettingsDto,
  ) {
    return this.orgService.updateHistorySetting(
      user.userId,
      dto.historyVisibleToNewMembers,
    );
  }

  @Patch('guild/freefire')
  updateFreeFireGuild(
    @CurrentUser() user: { userId: string },
    @Body() dto: UpdateFreeFireGuildDto,
  ) {
    return this.orgService.updateFreeFireGuildId(
      user.userId,
      dto.freeFireGuildId,
    );
  }

  /** Owner-only — this org's Social Handles (not a global Sacred default). */
  @Patch('social-handles')
  updateSocialHandles(
    @CurrentUser() user: { userId: string },
    @Body() dto: UpdateOrgSocialHandlesDto,
  ) {
    return this.orgService.updateSocialHandles(user.userId, dto);
  }

  @Get('guild/achievements/candidates')
  listAchievementCandidates(@CurrentUser() user: { userId: string }) {
    return this.orgService.listAchievementCandidates(user.userId);
  }

  @Post('guild/achievements')
  @UseInterceptors(
    FileInterceptor('pointsTable', mediaFileInterceptorOptions(8 * 1024 * 1024)),
  )
  createAchievement(
    @CurrentUser() user: { userId: string },
    @Body() dto: CreateAchievementDto,
    @UploadedFile() pointsTable?: Express.Multer.File,
  ) {
    return this.orgService.createAchievement(user.userId, dto, pointsTable);
  }

  @Delete('guild/achievements/:id')
  deleteAchievement(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.orgService.deleteAchievement(user.userId, id);
  }

  /** Visible to anyone in the org; optional ?game= narrows to one title. */
  @Get('content-creators')
  listContentCreators(
    @CurrentUser() user: { userId: string },
    @Query('game') game?: string,
  ) {
    return this.orgService.listContentCreators(user.userId, game);
  }

  @Get('content-creators/:userId')
  getContentCreatorProfile(
    @CurrentUser() user: { userId: string },
    @Param('userId') userId: string,
  ) {
    return this.orgService.getContentCreatorProfile(user.userId, userId);
  }

  /** Owner-only. */
  @Post('content-creators')
  addContentCreator(
    @CurrentUser() user: { userId: string },
    @Body() dto: AddContentCreatorDto,
  ) {
    return this.orgService.addContentCreator(user.userId, dto.userId, dto.games);
  }

  /** Owner-only. */
  @Delete('content-creators/:userId')
  removeContentCreator(
    @CurrentUser() user: { userId: string },
    @Param('userId') userId: string,
  ) {
    return this.orgService.removeContentCreator(user.userId, userId);
  }

  /** Visible to anyone in the org. */
  @Get('staff')
  listStaff(@CurrentUser() user: { userId: string }) {
    return this.orgService.listStaff(user.userId);
  }

  /** Owner-only. Assigns or changes a manager / editor role. */
  @Post('staff')
  assignStaff(
    @CurrentUser() user: { userId: string },
    @Body() dto: AssignStaffDto,
  ) {
    return this.orgService.assignStaff(user.userId, dto.userId, dto.role);
  }

  /** Owner-only. */
  @Delete('staff/:userId')
  removeStaff(
    @CurrentUser() user: { userId: string },
    @Param('userId') userId: string,
  ) {
    return this.orgService.removeStaff(user.userId, userId);
  }
}
