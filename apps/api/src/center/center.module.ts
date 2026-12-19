import { Module } from '@nestjs/common';
import { TrialsController } from './trials.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CatalogService } from './catalog.service';
import { CatalogController, GroupsController, LessonsController, StudentsController } from './center.controller';
import { Branch, Course, Group, GroupEnrollment, Lesson, ParentStudent, Student } from './center.entities';
import { GroupsService } from './groups.service';
import { LessonsService } from './lessons.service';
import { StudentsService } from './students.service';

@Module({
  imports: [TypeOrmModule.forFeature([Branch, Course, Group, GroupEnrollment, Lesson, ParentStudent, Student])],
  controllers: [CatalogController, GroupsController, StudentsController, LessonsController, TrialsController],
  providers: [CatalogService, GroupsService, StudentsService, LessonsService],
  exports: [GroupsService, StudentsService, LessonsService, TypeOrmModule],
})
export class CenterModule {}
