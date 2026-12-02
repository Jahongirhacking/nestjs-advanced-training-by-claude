import type { Relation } from "typeorm";
import {
  Column,
  Entity,
  JoinTable,
  ManyToMany,
  PrimaryGeneratedColumn,
} from "typeorm";
import { Course } from "./course.entity";

@Entity("tags")
export class Tag {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ unique: true })
  name: string;

  @ManyToMany(() => Course, (course) => course.tags)
  @JoinTable({ name: "course_tag" })
  courses: Relation<Course>[];
}
