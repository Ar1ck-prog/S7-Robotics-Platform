import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthService } from '../auth/auth.service';
import { normalizePhone } from '../common/phone';
import { loadEnv } from '../config/env';
import { Role, User, UserStatus } from '../users/user.entity';

/** Creates the very first admin from BOOTSTRAP_ADMIN_* env when the database has no admin yet. */
@Injectable()
export class BootstrapAdminService implements OnApplicationBootstrap {
  private readonly log = new Logger('BootstrapAdmin');

  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  async onApplicationBootstrap() {
    const env = loadEnv();
    if (env.NODE_ENV === 'test') return;
    const phone = normalizePhone(env.BOOTSTRAP_ADMIN_PHONE);
    if (!phone || !env.BOOTSTRAP_ADMIN_PASSWORD) return;
    try {
      const exists = await this.users.count({ where: { role: Role.ADMIN } });
      if (exists) return;
      await this.users.save(
        this.users.create({
          role: Role.ADMIN,
          fullName: env.BOOTSTRAP_ADMIN_NAME || 'Администратор',
          phone,
          status: UserStatus.ACTIVE,
          passwordHash: await AuthService.hashPassword(env.BOOTSTRAP_ADMIN_PASSWORD),
          consentAt: new Date(),
        }),
      );
      this.log.log(`First admin created: ${phone}. Change the password after the first login.`);
    } catch (e) {
      this.log.error(`Cannot create first admin: ${(e as Error).message}`);
    }
  }
}
