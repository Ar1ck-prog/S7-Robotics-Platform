import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { OnGatewayConnection, OnGatewayDisconnect, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { createHash } from 'node:crypto';
import { Namespace, Socket } from 'socket.io';
import { IsNull, Repository } from 'typeorm';
import type { AccessPayload } from '../auth/auth.guard';
import { Role, User, UserStatus } from '../users/user.entity';
import { TabletStatusDto } from './classroom.dto';
import { ClassTablet, ScreenWithMeta, TabletTimer } from './classroom.entities';

export const tabletRoom = (id: string) => `tablet:${id}`;
/** Mentors and admins who have the «Класс» screen open. They only receive ids + online flags. */
const STAFF_ROOM = 'staff';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * Realtime channel of the classroom: namespace /classroom on the existing socket.io endpoint.
 * A tablet connects with its device token, a mentor/admin with the usual access token.
 * Presence lives in memory: the API runs as one process (same as the main RealtimeGateway).
 */
@WebSocketGateway({ namespace: '/classroom', path: '/socket.io', cors: { origin: true, credentials: true } })
export class ClassroomGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly log = new Logger('Classroom');
  @WebSocketServer() server: Namespace;
  /** tabletId → number of open sockets (a tablet may open the page twice) */
  private readonly online = new Map<string, number>();
  /** last report of the «S7 Планшет» app; gone after a restart, the tablets send it again within a minute */
  private readonly info = new Map<string, TabletStatusDto>();
  /** tabletId → since when a child waits for the mentor */
  private readonly hands = new Map<string, string>();

  constructor(
    private readonly jwt: JwtService,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(ClassTablet) private readonly tablets: Repository<ClassTablet>,
  ) {}

  async handleConnection(client: Socket) {
    const auth = (client.handshake.auth ?? {}) as { tablet?: string; token?: string };
    try {
      if (auth.tablet) {
        const t = await this.tablets.findOne({ where: { tokenHash: sha256(String(auth.tablet)), deletedAt: IsNull() } });
        if (!t) throw new Error('unknown tablet');
        client.data.tabletId = t.id;
        await client.join(tabletRoom(t.id));
        this.online.set(t.id, (this.online.get(t.id) ?? 0) + 1);
        await this.tablets.update(t.id, { lastSeenAt: new Date() });
        client.emit('hello', { id: t.id, name: t.name, now: new Date().toISOString(), hand: this.hands.has(t.id) });
        client.emit('screen', t.screen);
        this.presence(t.id);
        return;
      }
      if (!auth.token) throw new Error('no token');
      const payload = await this.jwt.verifyAsync<AccessPayload>(auth.token);
      const user = await this.users.findOne({ where: { id: payload.sub }, select: { id: true, status: true, role: true } });
      if (!user || user.status !== UserStatus.ACTIVE || user.role === Role.PARENT) throw new Error('forbidden');
      client.data.userId = user.id;
      await client.join(STAFF_ROOM);
    } catch {
      client.emit('auth_error');
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: Socket) {
    const id = client.data.tabletId as string | undefined;
    if (!id) return;
    const n = (this.online.get(id) ?? 1) - 1;
    if (n > 0) this.online.set(id, n);
    else this.online.delete(id);
    await this.tablets.update(id, { lastSeenAt: new Date() }).catch(() => undefined);
    this.presence(id);
  }

  isOnline(id: string) {
    return (this.online.get(id) ?? 0) > 0;
  }

  /** Battery, app, raised hand — what is known about the tablet beyond its row. */
  live(id: string) {
    return { info: this.info.get(id) ?? null, hand: this.hands.get(id) ?? null };
  }

  report(id: string, info: TabletStatusDto) {
    this.info.set(id, info);
    this.staff(id);
  }

  /** The child calls the mentor, or the mentor has come. Every copy of the tablet page hears it. */
  hand(id: string, up: boolean) {
    if (up === this.hands.has(id)) return;
    if (up) this.hands.set(id, new Date().toISOString());
    else this.hands.delete(id);
    this.server?.to(tabletRoom(id)).emit('hand', { up });
    this.staff(id);
  }

  timer(id: string, timer: TabletTimer | null) {
    this.server?.to(tabletRoom(id)).emit('timer', { timer, now: new Date().toISOString() });
  }

  command(id: string, command: string, value?: number) {
    this.server?.to(tabletRoom(id)).emit('command', { command, value: value ?? null });
  }

  private staff(id: string) {
    this.server?.to(STAFF_ROOM).emit('tablet', { id, online: this.isOnline(id), ...this.live(id) });
  }

  /** Pushes a new screen to a tablet and tells the staff screens what it shows now. */
  show(tabletId: string, screen: ScreenWithMeta) {
    this.server?.to(tabletRoom(tabletId)).emit('screen', screen);
    this.server?.to(STAFF_ROOM).emit('tablet', { id: tabletId, online: this.isOnline(tabletId), screen });
  }

  /** The tablet was unpaired or deleted: it drops its token and goes back to the code screen. */
  kick(tabletId: string) {
    this.server?.to(tabletRoom(tabletId)).emit('unpaired');
    this.server?.in(tabletRoom(tabletId)).disconnectSockets(true);
    this.online.delete(tabletId);
    this.info.delete(tabletId);
    this.hands.delete(tabletId);
    this.changed();
  }

  /** Tablet list changed (added, renamed, paired): staff screens reload it. */
  changed() {
    this.server?.to(STAFF_ROOM).emit('tablets_changed');
  }

  private presence(id: string) {
    this.server?.to(STAFF_ROOM).emit('tablet', { id, online: this.isOnline(id) });
  }
}
