import { Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { InjectRepository } from '@nestjs/typeorm';
import { Server, Socket } from 'socket.io';
import { Repository } from 'typeorm';
import type { AccessPayload } from '../auth/auth.guard';
import { Notification } from '../notifications/notification.entity';
import { NOTIFICATION_CREATED } from '../notifications/notifications.service';
import { User, UserStatus } from '../users/user.entity';

export const userRoom = (id: string) => `user:${id}`;

/** Realtime channel: one room per user. Other modules emit through `RealtimeGateway.toUser`. */
@WebSocketGateway({ path: '/socket.io', cors: { origin: true, credentials: true } })
export class RealtimeGateway implements OnGatewayConnection {
  private readonly log = new Logger('Realtime');
  @WebSocketServer() server: Server;

  constructor(
    private readonly jwt: JwtService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token = (client.handshake.auth as { token?: string })?.token;
      if (!token) throw new Error('no token');
      const payload = await this.jwt.verifyAsync<AccessPayload>(token);
      const user = await this.users.findOne({ where: { id: payload.sub }, select: { id: true, status: true, role: true } });
      if (!user || user.status !== UserStatus.ACTIVE) throw new Error('inactive');
      client.data.userId = user.id;
      client.data.role = user.role;
      await client.join(userRoom(user.id));
    } catch {
      client.emit('auth_error');
      client.disconnect(true);
    }
  }

  toUser(userId: string, event: string, payload: unknown) {
    this.server?.to(userRoom(userId)).emit(event, payload);
  }

  toUsers(userIds: string[], event: string, payload: unknown) {
    if (!userIds.length) return;
    this.server?.to(userIds.map(userRoom)).emit(event, payload);
  }

  @OnEvent(NOTIFICATION_CREATED)
  onNotification(n: Notification) {
    this.toUser(n.userId, 'notification', { id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, createdAt: n.createdAt });
  }
}
