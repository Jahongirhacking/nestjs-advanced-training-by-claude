/**
 * Test ma'lumoti yasovchi — to'g'ridan-to'g'ri ENTITY'lar orqali (service'siz).
 * Shuning uchun entity testlari service'ga bog'liq emas.
 */
import { DataSource, DeepPartial } from 'typeorm';
import { Course } from '../../src/catalog/course.entity';
import { Enrollment } from '../../src/catalog/enrollment.entity';
import { Lesson } from '../../src/catalog/lesson.entity';
import { Student } from '../../src/catalog/student.entity';
import { Tag } from '../../src/catalog/tag.entity';
import { TeacherProfile } from '../../src/catalog/teacher-profile.entity';
import { Teacher } from '../../src/catalog/teacher.entity';

export const ENTITIES = [Teacher, TeacherProfile, Course, Lesson, Student, Tag, Enrollment];

/** Barcha jadvallarni tozalaydi (FK zanjiri bo'ylab CASCADE, join jadvallar ham). */
export async function resetDb(ds: DataSource): Promise<void> {
  await ds.query('TRUNCATE TABLE "teachers", "students", "tags" CASCADE');
}

export class Fixtures {
  private n = 0;
  constructor(private readonly ds: DataSource) {}

  private next(): number {
    return ++this.n;
  }

  async teacher(o: DeepPartial<Teacher> = {}): Promise<Teacher> {
    const i = this.next();
    const repo = this.ds.getRepository(Teacher);
    return repo.save(repo.create({ email: `teacher${i}@edu.uz`, fullName: `Teacher ${i}`, ...o }));
  }

  async student(o: DeepPartial<Student> = {}): Promise<Student> {
    const i = this.next();
    const repo = this.ds.getRepository(Student);
    return repo.save(repo.create({ email: `student${i}@edu.uz`, fullName: `Student ${i}`, ...o }));
  }

  async tag(name?: string): Promise<Tag> {
    const i = this.next();
    const repo = this.ds.getRepository(Tag);
    return repo.save(repo.create({ name: name ?? `tag-${i}` }));
  }

  async course(o: DeepPartial<Course> = {}): Promise<Course> {
    const i = this.next();
    const teacherId = o.teacherId ?? (await this.teacher()).id;
    const repo = this.ds.getRepository(Course);
    return repo.save(repo.create({ code: `C-${i}`, title: `Course ${i}`, price: 100, ...o, teacherId }));
  }

  async lesson(courseId: string, position: number, o: DeepPartial<Lesson> = {}): Promise<Lesson> {
    const repo = this.ds.getRepository(Lesson);
    return repo.save(
      repo.create({ title: `Lesson ${position}`, position, durationMinutes: 30, ...o, courseId }),
    );
  }

  async enrollment(studentId: string, courseId: string, o: DeepPartial<Enrollment> = {}): Promise<Enrollment> {
    const repo = this.ds.getRepository(Enrollment);
    return repo.save(repo.create({ ...o, studentId, courseId }));
  }
}
