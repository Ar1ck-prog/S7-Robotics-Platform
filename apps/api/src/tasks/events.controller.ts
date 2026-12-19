import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, ArrayMaxSize, IsBoolean, IsDateString, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { DataSource } from 'typeorm';
import { CurrentUser, Roles } from '../common/decorators';
import { Actor } from '../common/actor';
import { Role, isAdminRole } from '../users/user.entity';
import { TasksService } from './tasks.service';
import { AuditService } from '../audit/audit.service';

class Item {
  @IsString() @MaxLength(200) title: string;
  @IsUUID() assigneeId: string;
  @IsDateString() dueAt: string;
}
class Checklist {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({each:true}) @Type(()=>Item) items: Item[];
}
class Plan extends Checklist {
  @IsString() @MaxLength(160) title: string;
  @IsDateString() startsAt: string;
}
class Summary {
  @IsBoolean() closed: boolean;
  @IsString() @MaxLength(4000) recap: string;
}

@Controller('task-events')
@Roles(Role.ADMIN,Role.MENTOR)
export class EventsController {
  constructor(private ds:DataSource, private tasks:TasksService, private audit:AuditService) {}

  @Get('staff') @Roles(Role.ADMIN)
  staff() {
    return this.ds.query("SELECT id,full_name AS \"fullName\",role FROM users WHERE deleted_at IS NULL AND status='active' AND role IN ('ADMIN','SUPER_ADMIN','MENTOR') ORDER BY full_name,id");
  }

  @Get()
  async list(@CurrentUser() a:Actor) {
    const admin=isAdminRole(a.role);
    return this.ds.query(`SELECT e.id,e.title,e.starts_at AS "startsAt",e.closed_at AS "closedAt",
       CASE WHEN $1 THEN e.recap ELSE '' END AS recap,
       COALESCE(json_agg(json_build_object('id',t.id,'title',t.title,'status',t.status,'dueAt',t.due_at,
          'assigneeId',t.assignee_id,'assigneeName',u.full_name)
          ORDER BY t.due_at,t.created_at,t.title) FILTER (WHERE t.id IS NOT NULL),'[]') AS items
      FROM task_events e LEFT JOIN tasks t ON t.event_id=e.id AND t.deleted_at IS NULL AND ($1 OR t.assignee_id=$2)
      LEFT JOIN users u ON u.id=t.assignee_id GROUP BY e.id HAVING $1 OR count(t.id)>0
      ORDER BY e.closed_at IS NOT NULL, e.starts_at,e.id`,[admin,a.id]);
  }

  @Post() @Roles(Role.ADMIN)
  create(@CurrentUser() a:Actor,@Body() p:Plan) {
    if(!p.title.trim()) throw new BadRequestException('Введите название события');
    return this.tasks.plan(a,p.items,p);
  }

  @Post(':id/items') @Roles(Role.ADMIN)
  append(@CurrentUser() a:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() p:Checklist) {
    if(!p.items.length) throw new BadRequestException('Добавьте хотя бы одну задачу');
    return this.tasks.plan(a,p.items,undefined,id);
  }

  @Patch(':id') @Roles(Role.ADMIN)
  async finish(@CurrentUser() a:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() p:Summary) {
    return this.ds.transaction(async m=>{
      const [e]=await m.query('SELECT id FROM task_events WHERE id=$1 FOR UPDATE',[id]);
      if(!e) throw new BadRequestException('Событие не найдено');
      await m.query('UPDATE task_events SET closed_at=CASE WHEN $2 THEN COALESCE(closed_at,now()) ELSE NULL END, recap=$3 WHERE id=$1',[id,p.closed,p.recap.trim()]);
      await this.audit.log(a,'event.summary','event',id,{closed:p.closed},m);
      return e;
    });
  }
}
