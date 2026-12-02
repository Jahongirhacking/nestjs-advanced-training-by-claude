import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { CatalogService } from "./catalog.service";
import { Course } from "./course.entity";
import { Enrollment } from "./enrollment.entity";
import { Lesson } from "./lesson.entity";
import { Student } from "./student.entity";
import { Tag } from "./tag.entity";
import { TeacherProfile } from "./teacher-profile.entity";
import { Teacher } from "./teacher.entity";

@Module({
  providers: [CatalogService],
  imports: [
    TypeOrmModule.forFeature([
      Course,
      Enrollment,
      Lesson,
      Student,
      Tag,
      Teacher,
      TeacherProfile,
    ]),
  ],
})
export class CatalogModule {}
