import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PlatformAdminGuard } from '../auth/guards/platform-admin.guard';
import { AdminService } from './admin.service';
import {
  BlockUserDto,
  CreateHelpFaqDto,
  DeleteOrgDto,
  DeleteUserDto,
  ListOrgCreationQueryDto,
  ListOrgsQueryDto,
  RejectOrgCreationDto,
  SetDirectVoiceDto,
} from './dto';

/**
 * Platform admin. Read-only apart from the 1-on-1 voice permission and the
 * guild deletion below.
 *
 * Both guards are applied at the controller level so a route added later
 * cannot be published unguarded by forgetting a decorator. PlatformAdminGuard
 * reads a flag JwtStrategy loaded from the database on this request, so there
 * is nothing here a caller can spoof by editing a token or a payload.
 */
@Controller('admin')
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('overview')
  overview() {
    return this.adminService.overview();
  }

  /**
   * Backend service health. Separate from the public GET /health, which is
   * deliberately dumb (uptime only, no DB) because an uptime pinger hits it
   * every few minutes. This one actually probes the database and reports the
   * configuration of every dependent service, so it stays behind the guards.
   */
  @Get('health')
  health() {
    return this.adminService.health();
  }

  @Get('org-creation-requests')
  listOrgCreationRequests(@Query() query: ListOrgCreationQueryDto) {
    return this.adminService.listOrgCreationRequests(query);
  }

  @Post('org-creation-requests/:id/approve')
  approveOrgCreation(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
  ) {
    return this.adminService.approveOrgCreationRequest(user.userId, id);
  }

  @Post('org-creation-requests/:id/reject')
  rejectOrgCreation(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
    @Body() dto: RejectOrgCreationDto,
  ) {
    return this.adminService.rejectOrgCreationRequest(user.userId, id, {
      reason: dto.reason,
      ban: dto.ban,
    });
  }

  @Get('orgs')
  listOrgs(@Query() query: ListOrgsQueryDto) {
    return this.adminService.listOrgs(query);
  }

  @Get('orgs/:id')
  orgDetail(@Param('id') id: string) {
    return this.adminService.orgDetail(id);
  }

  /**
   * Delete a guild and everything in it. The only destructive route here —
   * the body must carry the guild's exact name, so this cannot happen by
   * mis-tapping a row.
   */
  @Delete('orgs/:id')
  deleteOrg(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
    @Body() dto: DeleteOrgDto,
  ) {
    return this.adminService.deleteOrg(user.userId, id, dto);
  }

  /**
   * Account moderation. Neither route will touch your own account or another
   * platform admin — see AdminService.targetUser for why.
   */
  @Post('users/:id/block')
  blockUser(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
    @Body() dto: BlockUserDto,
  ) {
    return this.adminService.blockUser(user.userId, id, dto);
  }

  @Post('users/:id/unblock')
  unblockUser(@CurrentUser() user: { userId: string }, @Param('id') id: string) {
    return this.adminService.unblockUser(user.userId, id);
  }

  /** Permanent. The body must carry the account's exact email. */
  @Delete('users/:id')
  deleteUser(
    @CurrentUser() user: { userId: string },
    @Param('id') id: string,
    @Body() dto: DeleteUserDto,
  ) {
    return this.adminService.deleteUser(user.userId, id, dto);
  }

  @Get('admins')
  listAdmins() {
    return this.adminService.listAdmins();
  }

  /** Who can use 1-on-1 voice today. */
  @Get('direct-voice')
  listDirectVoiceUsers() {
    return this.adminService.listDirectVoiceUsers();
  }

  /**
   * Grant or revoke 1-on-1 voice for one person. Granting to one side alone
   * opens nothing — a call needs the flag on both.
   */
  @Post('direct-voice')
  setDirectVoice(@Body() dto: SetDirectVoiceDto) {
    return this.adminService.setDirectVoice(dto);
  }

  /** Add one Help & Support question. Any signed-in user can read the list. */
  @Post('help-faqs')
  createHelpFaq(@Body() dto: CreateHelpFaqDto) {
    return this.adminService.createHelpFaq(dto);
  }

  @Delete('help-faqs/:id')
  deleteHelpFaq(@Param('id') id: string) {
    return this.adminService.deleteHelpFaq(id);
  }
}

/**
 * Help copy for signed-in users. Separate from AdminController so the read
 * is not limited to platform admins — only creating and deleting is.
 */
@Controller('help')
@UseGuards(JwtAuthGuard)
export class HelpController {
  constructor(private readonly adminService: AdminService) {}

  @Get('faqs')
  listFaqs() {
    return this.adminService.listHelpFaqs();
  }
}
