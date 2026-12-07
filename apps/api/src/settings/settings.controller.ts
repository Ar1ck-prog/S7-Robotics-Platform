import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import { SettingsService } from './settings.service';

@ApiTags('settings')
@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Roles(Role.ADMIN)
  @Get()
  all() {
    return this.settings.getAll();
  }

  /** Requisites, payment methods and center name — visible to every signed-in user. */
  @Get('public')
  publicSettings() {
    return this.settings.getPublic();
  }

  @Roles(Role.ADMIN)
  @Patch()
  update(@Body() patch: Record<string, unknown>, @CurrentUser() actor: Actor) {
    return this.settings.update(patch, actor);
  }
}
