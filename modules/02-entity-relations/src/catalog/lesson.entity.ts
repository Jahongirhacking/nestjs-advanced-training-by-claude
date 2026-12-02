import type { Relation } from "typeorm";
import {
  Check,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { Course } from "./course.entity";

@Entity("lessons")
@Check("position>=1 AND 'durationMinutes'>0")
export class Lesson {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "varchar" })
  title: string;

  @Column({
    type: "int",
  })
  position: number;

  @Column({
    type: "int",
  })
  durationMinutes: number;

  @Column({ type: "uuid", nullable: false })
  courseId: string;

  @ManyToOne(() => Course, (course) => course.lessons, {
    onDelete: "RESTRICT",
  })
  @JoinColumn({ name: "courseId" })
  course: Relation<Course>;
}
