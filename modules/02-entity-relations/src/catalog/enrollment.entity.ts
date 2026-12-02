import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Relation,
} from "typeorm";
import { Course } from "./course.entity";
import { Student } from "./student.entity";

@Entity("enrollments")
export class Enrollment {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column()
  progress: string;

  @CreateDateColumn()
  enrolledAt: Date;

  @Column()
  studentId: string;

  @Column()
  courseId: string;

  @ManyToOne(() => Student, (student) => student.enrollments, {
    onDelete: "RESTRICT",
  })
  @JoinColumn({ name: "studentId" })
  student: Relation<Student>;

  @ManyToOne(() => Course, (course) => course.enrollments, {
    onDelete: "RESTRICT",
  })
  @JoinColumn({ name: "courseId" })
  course: Relation<Course>;
}
