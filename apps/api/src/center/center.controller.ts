import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Actor } from '../common/actor';
import { CurrentUser, Roles } from '../common/decorators';
import { Role } from '../users/user.entity';
import {
  BranchDto,
  CancelLessonDto,
  CourseDto,
  CreateGroupDto,
  CreateLessonDto,
  CreateStudentDto,
  EnrollDto,
  GenerateLessonsDto,
  GroupQuery,
  LessonQuery,
  NewParentDto,
  StudentQuery,
  TransferDto,
  UnenrollDto,
  UpdateGroupDto,
  UpdateLessonDto,
  UpdateStudentDto,
} from './center.dto';
import { CatalogService } from './catalog.service';
import { AccessService } from '../access/access.service';
import { GroupsService } from './groups.service';
import { LessonsService } from './lessons.service';
import { StudentsService } from './students.service';

type Id = string;
const uuid = new ParseUUIDPipe();

@ApiTags('catalog')
@ApiBearerAuth()
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService, private readonly access: AccessService) {}

  @Get('branches') async branches(@CurrentUser() a: Actor) {
    const branches = await this.catalog.listBranches();
    if (!this.access.isBranchAdmin(a)) return branches;
    const ids = await this.access.branchIds(a);
    return branches.filter((b) => ids.includes(b.id));
  }
  @Roles(Role.ADMIN) @Post('branches') createBranch(@Body() dto: BranchDto, @CurrentUser() a: Actor) {
    return this.catalog.createBranch(dto, a);
  }
  @Roles(Role.ADMIN) @Patch('branches/:id') updateBranch(@Param('id', uuid) id: Id, @Body() dto: BranchDto, @CurrentUser() a: Actor) {
    return this.catalog.updateBranch(id, dto, a);
  }
  @Get('courses') courses() {
    return this.catalog.listCourses();
  }
  @Roles(Role.ADMIN) @Post('courses') createCourse(@Body() dto: CourseDto, @CurrentUser() a: Actor) {
    return this.catalog.createCourse(dto, a);
  }
  @Roles(Role.ADMIN) @Patch('courses/:id') updateCourse(@Param('id', uuid) id: Id, @Body() dto: CourseDto, @CurrentUser() a: Actor) {
    return this.catalog.updateCourse(id, dto, a);
  }
}

@ApiTags('groups')
@ApiBearerAuth()
@Controller('groups')
export class GroupsController {
  constructor(
    private readonly groups: GroupsService,
    private readonly lessons: LessonsService,
  ) {}

  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN, Role.MENTOR) @Get() list(@Query() q: GroupQuery, @CurrentUser() a: Actor) {
    return this.groups.list(a, q);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN, Role.MENTOR) @Get(':id') get(@Param('id', uuid) id: Id, @CurrentUser() a: Actor) {
    return this.groups.get(a, id);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Post() create(@Body() dto: CreateGroupDto, @CurrentUser() a: Actor) {
    return this.groups.create(dto, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Patch(':id') update(@Param('id', uuid) id: Id, @Body() dto: UpdateGroupDto, @CurrentUser() a: Actor) {
    return this.groups.update(id, dto, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Delete(':id') archive(@Param('id', uuid) id: Id, @CurrentUser() a: Actor) {
    return this.groups.archive(id, a);
  }
  /** Removes a group for good (it disappears from every list). Groups with contracts can only be archived. */
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Delete(':id/permanent') removeGroup(@Param('id', uuid) id: Id, @CurrentUser() a: Actor) {
    return this.groups.remove(id, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Post(':id/students') enroll(@Param('id', uuid) id: Id, @Body() dto: EnrollDto, @CurrentUser() a: Actor) {
    return this.groups.enroll(id, dto, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Post(':id/students/:studentId/unenroll') unenroll(
    @Param('id', uuid) id: Id,
    @Param('studentId', uuid) studentId: Id,
    @Body() dto: UnenrollDto,
    @CurrentUser() a: Actor,
  ) {
    return this.groups.unenroll(id, studentId, dto, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Post(':id/transfer') transfer(@Param('id', uuid) id: Id, @Body() dto: TransferDto, @CurrentUser() a: Actor) {
    return this.groups.transfer(id, dto, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Post(':id/lessons/generate') generate(@Param('id', uuid) id: Id, @Body() dto: GenerateLessonsDto, @CurrentUser() a: Actor) {
    return this.lessons.generate(id, dto, a);
  }
}

@ApiTags('students')
@ApiBearerAuth()
@Controller()
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Get('students') list(@Query() q: StudentQuery, @CurrentUser() a: Actor) {
    return this.students.list(a, q);
  }
  @Roles(Role.PARENT) @Get('me/children') myChildren(@CurrentUser() a: Actor) {
    return this.students.myChildren(a);
  }
  @Get('students/:id') get(@Param('id', uuid) id: Id, @CurrentUser() a: Actor) {
    return this.students.get(a, id);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Post('students') create(@Body() dto: CreateStudentDto, @CurrentUser() a: Actor) {
    return this.students.create(dto, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Patch('students/:id') update(@Param('id', uuid) id: Id, @Body() dto: UpdateStudentDto, @CurrentUser() a: Actor) {
    return this.students.update(id, dto, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Delete('students/:id') remove(@Param('id', uuid) id: Id, @CurrentUser() a: Actor) {
    return this.students.remove(id, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Post('students/:id/parents') link(@Param('id', uuid) id: Id, @Body() dto: NewParentDto, @CurrentUser() a: Actor) {
    return this.students.linkParent(id, dto, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Delete('students/:id/parents/:parentId') unlink(
    @Param('id', uuid) id: Id,
    @Param('parentId', uuid) parentId: Id,
    @CurrentUser() a: Actor,
  ) {
    return this.students.unlinkParent(id, parentId, a);
  }
  @Roles(Role.ADMIN, Role.SUPER_ADMIN, Role.BRANCH_ADMIN) @Get('families/:parentId') family(@Param('parentId', uuid) parentId: Id, @CurrentUser() a: Actor) {
    return this.students.family(parentId, a);
  }
}

@ApiTags('lessons')
@ApiBearerAuth()
@Controller('lessons')
export class LessonsController {
  constructor(private readonly lessons: LessonsService) {}

  /** Role-aware: admin — all, mentor — own, parent — children's groups. */
  @Get() list(@Query() q: LessonQuery, @CurrentUser() a: Actor) {
    return this.lessons.list(a, q);
  }
  @Roles(Role.ADMIN) @Post() create(@Body() dto: CreateLessonDto, @CurrentUser() a: Actor) {
    return this.lessons.create(dto, a);
  }
  @Roles(Role.ADMIN) @Patch(':id') update(@Param('id', uuid) id: Id, @Body() dto: UpdateLessonDto, @CurrentUser() a: Actor) {
    return this.lessons.update(id, dto, a);
  }
  @Roles(Role.ADMIN) @Post(':id/cancel') cancel(@Param('id', uuid) id: Id, @Body() dto: CancelLessonDto, @CurrentUser() a: Actor) {
    return this.lessons.cancel(id, dto, a);
  }
  @Roles(Role.ADMIN) @Post(':id/restore') restore(@Param('id', uuid) id: Id, @CurrentUser() a: Actor) {
    return this.lessons.restore(id, a);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', uuid) id: Id, @CurrentUser() a: Actor) {
    return this.lessons.remove(id, a);
  }
}
