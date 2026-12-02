import type { Relation } from "typeorm";
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from "typeorm";
import { Enrollment } from "./enrollment.entity";
import { Lesson } from "./lesson.entity";
import { Tag } from "./tag.entity";
import { Teacher } from "./teacher.entity";

@Entity("courses")
@Check("price>=0")
export class Course {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "varchar", unique: true })
  code: string;

  @Column({ type: "varchar" })
  title: string;

  @Column({
    type: "numeric",
    transformer: { from: (value) => Number(value), to: (value) => value },
  })
  price: number;

  @Column({ type: "boolean", default: false })
  isPublished: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @Column({ type: "uuid", nullable: false })
  teacherId: string;

  @ManyToOne(() => Teacher, (teacher) => teacher.courses, {
    onDelete: "RESTRICT",
  })
  @JoinColumn({ name: "teacherId" })
  teacher: Relation<Teacher>;

  @OneToMany(() => Lesson, (lesson) => lesson.course)
  lessons: Relation<Lesson>[];

  @OneToMany(() => Enrollment, (enrollment) => enrollment.course)
  enrollments: Relation<Enrollment>[];

  @ManyToMany(() => Tag, (tag) => tag.courses)
  tags: Relation<Tag>[];
}
