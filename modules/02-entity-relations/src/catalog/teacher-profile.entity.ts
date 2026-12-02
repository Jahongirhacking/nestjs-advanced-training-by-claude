import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  Relation,
} from "typeorm";
import { Teacher } from "./teacher.entity";

@Entity("teacher_profiles")
export class TeacherProfile {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "varchar", nullable: true })
  bio?: string;

  @Column({ type: "varchar", nullable: true })
  phone?: string;

  @Column({ type: "varchar", unique: true })
  teacherId: string;

  @OneToOne(() => Teacher, (teacher) => teacher.profile)
  @JoinColumn({ name: "teacherId" })
  teacher: Relation<Teacher>;
}
