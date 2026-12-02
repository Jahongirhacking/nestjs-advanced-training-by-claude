import type { Relation } from "typeorm";
import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { Course } from "./course.entity";
import { TeacherProfile } from "./teacher-profile.entity";

@Entity("teachers")
export class Teacher {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ unique: true })
  email: string;

  @Column()
  fullName: string;

  @OneToOne(() => TeacherProfile, (profile) => profile.teacher)
  profile: Relation<TeacherProfile>;

  @OneToMany(() => Course, (course) => course.teacher)
  courses: Relation<Course>[];

  @CreateDateColumn()
  createdAt: Date;
}
