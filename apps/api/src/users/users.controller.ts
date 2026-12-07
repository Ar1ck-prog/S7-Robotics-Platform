import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { SettingsService } from '../settings/settings.service';
import { CreateUserDto, ParentInvitesDto, UpdateProfileDto, UpdateUserDto, UserQuery } from './users.dto';
import { Role, toPublicUser } from './user.entity';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly settings: SettingsService,
  ) {}

  @Patch('me')
  updateMe(@CurrentUser() actor: Actor, @Body() dto: UpdateProfileDto) {
    return this.users.updateProfile(actor, dto);
  }

  @Roles(Role.ADMIN)
  @Get()
  list(@Query() q: UserQuery) {
    return this.users.list(q);
  }

  @Roles(Role.ADMIN)
  @Get('admin-limit')
  async adminLimit() {
    const [{ admins }, max] = await Promise.all([this.users.adminStats(), this.settings.get('admins.maxActive')]);
    return { current: admins, max };
  }

  @Roles(Role.ADMIN)
  @Get('parent-access')
  parentAccess() {
    return this.users.parentAccess();
  }

  @Roles(Role.ADMIN)
  @Post('parent-invites')
  parentInvites(@Body() dto: ParentInvitesDto, @CurrentUser() actor: Actor) {
    return this.users.parentInvites(dto, actor);
  }

  @Roles(Role.ADMIN)
  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return toPublicUser(await this.users.get(id));
  }

  @Roles(Role.ADMIN)
  @Post()
  create(@Body() dto: CreateUserDto, @CurrentUser() actor: Actor) {
    return this.users.create(dto, actor);
  }

  @Roles(Role.ADMIN)
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto, @CurrentUser() actor: Actor) {
    return this.users.update(id, dto, actor);
  }

  @Roles(Role.ADMIN)
  @Post(':id/invite')
  reinvite(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: Actor) {
    return this.users.reinvite(id, actor);
  }

  @Roles(Role.ADMIN)
  @Post(':id/reset-password')
  reset(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: Actor) {
    return this.users.resetPasswordLink(id, actor);
  }

  @Roles(Role.ADMIN)
  @Post(':id/block')
  block(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: Actor) {
    return this.users.block(id, actor);
  }

  @Roles(Role.ADMIN)
  @Post(':id/unblock')
  unblock(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: Actor) {
    return this.users.unblock(id, actor);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: Actor) {
    return this.users.remove(id, actor);
  }
}
