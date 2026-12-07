import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, Repository } from 'typeorm';
import { SettingsService } from '../settings/settings.service';
import { Role, User, UserStatus } from './user.entity';

/**
 * Server-side cap on admin accounts (setting `admins.maxActive`, default 7).
 * Invited admins count too, so a pending invite cannot be used to exceed the limit later.
 */
@Injectable()
export class AdminLimitService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly settings: SettingsService,
  ) {}

  async countAdmins(excludeUserId?: string) {
    return this.users.count({
      where: {
        role: Role.ADMIN,
        status: In([UserStatus.ACTIVE, UserStatus.INVITED]),
        ...(excludeUserId ? { id: Not(excludeUserId) } : {}),
      },
    });
  }

  async assertCanActivate(excludeUserId?: string) {
    const max = await this.settings.get('admins.maxActive');
    const current = await this.countAdmins(excludeUserId);
    if (current >= max) {
      throw new ConflictException(`Достигнут лимит администраторов (${max}). Заблокируйте неактивного админа или увеличьте лимит в настройках.`);
    }
  }
}
