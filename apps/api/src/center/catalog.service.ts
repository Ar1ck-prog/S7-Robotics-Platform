import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Actor } from '../common/actor';
import { BranchDto, CourseDto } from './center.dto';
import { Branch, Course } from './center.entities';

@Injectable()
export class CatalogService {
  constructor(
    @InjectRepository(Branch) private readonly branches: Repository<Branch>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    private readonly audit: AuditService,
  ) {}

  listBranches() {
    return this.branches.find({ order: { name: 'ASC' } });
  }

  async createBranch(dto: BranchDto, actor: Actor) {
    const b = await this.branches.save(this.branches.create(dto));
    await this.audit.log(actor, 'branch.create', 'branch', b.id, { ...dto });
    return b;
  }

  async updateBranch(id: string, dto: Partial<BranchDto>, actor: Actor) {
    const b = await this.branches.findOne({ where: { id } });
    if (!b) throw new NotFoundException('Филиал не найден');
    await this.branches.update(id, dto);
    await this.audit.log(actor, 'branch.update', 'branch', id, { before: b, after: dto });
    return this.branches.findOneOrFail({ where: { id } });
  }

  listCourses() {
    return this.courses.find({ order: { direction: 'ASC', name: 'ASC' } });
  }

  async createCourse(dto: CourseDto, actor: Actor) {
    const c = await this.courses.save(this.courses.create(dto));
    await this.audit.log(actor, 'course.create', 'course', c.id, { ...dto });
    return c;
  }

  async updateCourse(id: string, dto: Partial<CourseDto>, actor: Actor) {
    const c = await this.courses.findOne({ where: { id } });
    if (!c) throw new NotFoundException('Курс не найден');
    await this.courses.update(id, dto);
    await this.audit.log(actor, 'course.update', 'course', id, { before: c, after: dto });
    return this.courses.findOneOrFail({ where: { id } });
  }
}
