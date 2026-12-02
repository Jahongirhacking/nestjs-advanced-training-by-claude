/**
 * ENTITY / SXEMA TESTLARI — haqiqiy PostgreSQL bilan, service'siz.
 * Maqsad: sizning entity'laringiz bazada TO'G'RI MODEL hosil qilishini tekshirish:
 * relation turlari, FK, unique/check/not-null, cascade (ORM) va onDelete (DB) xatti-harakati.
 *
 * PostgreSQL xato kodlari:  23505 unique · 23503 foreign key · 23502 not null · 23514 check
 */
import { TestingModule, Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { testDbOptions } from '../../../shared/testing/test-db';
import { Course } from '../src/catalog/course.entity';
import { Enrollment } from '../src/catalog/enrollment.entity';
import { Lesson } from '../src/catalog/lesson.entity';
import { Student } from '../src/catalog/student.entity';
import { Tag } from '../src/catalog/tag.entity';
import { TeacherProfile } from '../src/catalog/teacher-profile.entity';
import { Teacher } from '../src/catalog/teacher.entity';
import { ENTITIES, Fixtures, resetDb } from './helpers/fixtures';

const pg = (code: string) => ({ driverError: { code } });

describe('Entity relations (integration, PostgreSQL)', () => {
  let moduleRef: TestingModule;
  let ds: DataSource;
  let fx: Fixtures;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot(testDbOptions(ENTITIES))],
    }).compile();
    await moduleRef.init();
    ds = moduleRef.get(DataSource);
    fx = new Fixtures(ds);
  });
  afterAll(async () => moduleRef.close());
  beforeEach(async () => resetDb(ds));

  const count = async (table: string): Promise<number> =>
    (await ds.query(`SELECT COUNT(*)::int AS n FROM "${table}"`))[0].n;

  describe('jadval nomlari', () => {
    it('shartnomadagi jadvallar mavjud', async () => {
      const rows: { table_name: string }[] = await ds.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
      );
      const names = rows.map((r) => r.table_name);
      expect(names).toEqual(
        expect.arrayContaining([
          'teachers',
          'teacher_profiles',
          'courses',
          'lessons',
          'students',
          'tags',
          'enrollments',
          'course_tags',
        ]),
      );
    });

    it('M:N uchun tag-lar va course_tags alohida jadval; enrollments — oddiy (explicit) jadval', async () => {
      // course_tags'da faqat 2 ustun (FK'lar) bo'ladi — qo'shimcha ma'lumot yo'q
      const cols: { column_name: string }[] = await ds.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'course_tags'`,
      );
      expect(cols).toHaveLength(2);
    });
  });

  describe('Teacher ↔ TeacherProfile (OneToOne)', () => {
    it("teacher'ni profile bilan birga saqlaydi (cascade insert) va FK to'g'ri qo'yiladi", async () => {
      const t = await fx.teacher({ profile: { bio: 'NestJS mentor', phone: '+998901112233' } });
      expect(await count('teacher_profiles')).toBe(1);
      const profile = await ds.getRepository(TeacherProfile).findOneByOrFail({ teacherId: t.id });
      expect(profile.bio).toBe('NestJS mentor');
    });

    it("relation orqali ikkala tomonga ham o'tish mumkin", async () => {
      const t = await fx.teacher({ profile: { bio: 'bio' } });
      const withProfile = await ds.getRepository(Teacher).findOneOrFail({
        where: { id: t.id },
        relations: { profile: true },
      });
      expect(withProfile.profile?.bio).toBe('bio');

      const profile = await ds.getRepository(TeacherProfile).findOneOrFail({
        where: { teacherId: t.id },
        relations: { teacher: true },
      });
      expect(profile.teacher.id).toBe(t.id);
    });

    it("bitta teacher'da 2 ta profile bo'la olmaydi (OneToOne → UNIQUE FK)", async () => {
      const t = await fx.teacher({ profile: { bio: 'birinchi' } });
      await expect(ds.getRepository(TeacherProfile).insert({ teacherId: t.id, bio: 'ikkinchi' })).rejects.toMatchObject(
        pg('23505'),
      );
    });

    it("profile teacher'siz bo'la olmaydi (NOT NULL)", async () => {
      await expect(ds.getRepository(TeacherProfile).insert({ bio: 'yetim' })).rejects.toMatchObject(pg('23502'));
    });

    it("mavjud bo'lmagan teacher'ga profile bog'lab bo'lmaydi (FK)", async () => {
      await expect(
        ds.getRepository(TeacherProfile).insert({ teacherId: randomUUID(), bio: 'x' }),
      ).rejects.toMatchObject(pg('23503'));
    });

    it("teacher o'chirilsa, profile ham bazaning o'zi tomonidan o'chadi (ON DELETE CASCADE)", async () => {
      const t = await fx.teacher({ profile: { bio: 'bio' } });
      await ds.getRepository(Teacher).delete(t.id);
      expect(await count('teacher_profiles')).toBe(0);
    });

    it('email unikal', async () => {
      await fx.teacher({ email: 'same@edu.uz' });
      await expect(fx.teacher({ email: 'same@edu.uz' })).rejects.toMatchObject(pg('23505'));
    });
  });

  describe('Teacher → Course (OneToMany / ManyToOne)', () => {
    it("course teacher'siz bo'la olmaydi (NOT NULL)", async () => {
      await expect(ds.getRepository(Course).insert({ code: 'X', title: 'X', price: 1 })).rejects.toMatchObject(
        pg('23502'),
      );
    });

    it("mavjud bo'lmagan teacher'ga course bog'lab bo'lmaydi (FK)", async () => {
      await expect(
        ds.getRepository(Course).insert({ code: 'X', title: 'X', price: 1, teacherId: randomUUID() }),
      ).rejects.toMatchObject(pg('23503'));
    });

    it("teacher'ning kurslarini inverse tomondan yuklash mumkin", async () => {
      const t = await fx.teacher();
      await fx.course({ teacherId: t.id, code: 'A' });
      await fx.course({ teacherId: t.id, code: 'B' });
      const loaded = await ds.getRepository(Teacher).findOneOrFail({ where: { id: t.id }, relations: { courses: true } });
      expect(loaded.courses.map((c) => c.code).sort()).toEqual(['A', 'B']);
    });

    it("course'ning teacher'ini yuklash mumkin", async () => {
      const c = await fx.course();
      const loaded = await ds.getRepository(Course).findOneOrFail({ where: { id: c.id }, relations: { teacher: true } });
      expect(loaded.teacher.id).toBe(c.teacherId);
    });

    it("kursi bor teacher'ni o'chirib bo'lmaydi (ON DELETE RESTRICT) — kurslar yetim qolmaydi", async () => {
      const c = await fx.course();
      await expect(ds.getRepository(Teacher).delete(c.teacherId)).rejects.toMatchObject(pg('23503'));
      expect(await count('courses')).toBe(1);
    });

    it("relation'lar standart holda YUKLANMAYDI (eager emas)", async () => {
      const c = await fx.course();
      await fx.lesson(c.id, 1);
      const loaded = await ds.getRepository(Course).findOneByOrFail({ id: c.id });
      expect(loaded.teacher).toBeUndefined();
      expect(loaded.lessons).toBeUndefined();
      expect(loaded.tags).toBeUndefined();
      expect(loaded.enrollments).toBeUndefined();
    });
  });

  describe('Course ustunlari va constraint', () => {
    it('code unikal', async () => {
      const t = await fx.teacher();
      await fx.course({ teacherId: t.id, code: 'NEST-101' });
      await expect(fx.course({ teacherId: t.id, code: 'NEST-101' })).rejects.toMatchObject(pg('23505'));
    });

    it("price numeric (kasr qismi aniq) — JS'da NUMBER bo'lib qaytadi", async () => {
      const c = await fx.course({ price: 199.99 });
      const loaded = await ds.getRepository(Course).findOneByOrFail({ id: c.id });
      expect(typeof loaded.price).toBe('number');
      expect(loaded.price).toBe(199.99);
    });

    it("price manfiy bo'la olmaydi (CHECK)", async () => {
      await expect(fx.course({ price: -1 })).rejects.toMatchObject(pg('23514'));
    });

    it('isPublished standart qiymati false, createdAt — Date', async () => {
      const c = await fx.course();
      const loaded = await ds.getRepository(Course).findOneByOrFail({ id: c.id });
      expect(loaded.isPublished).toBe(false);
      expect(loaded.createdAt).toBeInstanceOf(Date);
    });
  });

  describe('Course → Lesson (OneToMany, cascade)', () => {
    it("course'ni darslari bilan birga saqlaydi (cascade insert), courseId avtomatik", async () => {
      const t = await fx.teacher();
      const repo = ds.getRepository(Course);
      const saved = await repo.save(
        repo.create({
          code: 'C1',
          title: 'Kurs',
          price: 10,
          teacherId: t.id,
          lessons: [
            { title: 'Kirish', position: 1, durationMinutes: 20 },
            { title: 'Asoslar', position: 2, durationMinutes: 40 },
          ],
        }),
      );
      const loaded = await repo.findOneOrFail({ where: { id: saved.id }, relations: { lessons: true } });
      expect(loaded.lessons).toHaveLength(2);
      expect(loaded.lessons.every((l) => l.courseId === saved.id)).toBe(true);
    });

    it('(courseId, position) juftligi unikal; boshqa kursda xuddi shu position mumkin', async () => {
      const a = await fx.course();
      const b = await fx.course();
      await fx.lesson(a.id, 1);
      await expect(fx.lesson(a.id, 1)).rejects.toMatchObject(pg('23505'));
      await expect(fx.lesson(b.id, 1)).resolves.toBeDefined();
    });

    it('position >= 1 va durationMinutes > 0 (CHECK)', async () => {
      const c = await fx.course();
      await expect(fx.lesson(c.id, 0)).rejects.toMatchObject(pg('23514'));
      await expect(fx.lesson(c.id, 1, { durationMinutes: 0 })).rejects.toMatchObject(pg('23514'));
    });

    it("mavjud bo'lmagan kursga dars bog'lab bo'lmaydi (FK)", async () => {
      await expect(fx.lesson(randomUUID(), 1)).rejects.toMatchObject(pg('23503'));
    });

    it("course o'chirilsa, darslari ham o'chadi (ON DELETE CASCADE)", async () => {
      const c = await fx.course();
      await fx.lesson(c.id, 1);
      await fx.lesson(c.id, 2);
      await ds.getRepository(Course).delete(c.id);
      expect(await count('lessons')).toBe(0);
    });
  });

  describe('Course ↔ Tag (ManyToMany, course_tags)', () => {
    it("course'ga teg'lar biriktiriladi va ikkala tomondan o'qiladi", async () => {
      const c = await fx.course();
      const [a, b] = [await fx.tag('nestjs'), await fx.tag('typeorm')];
      const repo = ds.getRepository(Course);
      const full = await repo.findOneOrFail({ where: { id: c.id }, relations: { tags: true } });
      full.tags = [a, b];
      await repo.save(full);

      expect(await count('course_tags')).toBe(2);
      const loaded = await repo.findOneOrFail({ where: { id: c.id }, relations: { tags: true } });
      expect(loaded.tags.map((t) => t.name).sort()).toEqual(['nestjs', 'typeorm']);
    });

    it("bitta teg bir nechta kursda — tags jadvalida bitta qator", async () => {
      const tag = await fx.tag('shared');
      const repo = ds.getRepository(Course);
      for (const code of ['A', 'B']) {
        const c = await fx.course({ code });
        const full = await repo.findOneOrFail({ where: { id: c.id }, relations: { tags: true } });
        full.tags = [tag];
        await repo.save(full);
      }
      expect(await count('tags')).toBe(1);
      expect(await count('course_tags')).toBe(2);
    });

    it('tag nomi unikal', async () => {
      await fx.tag('dup');
      await expect(fx.tag('dup')).rejects.toMatchObject(pg('23505'));
    });

    it("course o'chirilsa — join qatorlari o'chadi, teg'ning o'zi qoladi", async () => {
      const c = await fx.course();
      const tag = await fx.tag('keep');
      const repo = ds.getRepository(Course);
      const full = await repo.findOneOrFail({ where: { id: c.id }, relations: { tags: true } });
      full.tags = [tag];
      await repo.save(full);

      await repo.delete(c.id);
      expect(await count('course_tags')).toBe(0);
      expect(await count('tags')).toBe(1);
    });

    it("tag o'chirilsa — join qatorlari o'chadi, kurs qoladi", async () => {
      const c = await fx.course();
      const tag = await fx.tag('gone');
      const repo = ds.getRepository(Course);
      const full = await repo.findOneOrFail({ where: { id: c.id }, relations: { tags: true } });
      full.tags = [tag];
      await repo.save(full);

      await ds.getRepository(Tag).delete(tag.id);
      expect(await count('course_tags')).toBe(0);
      expect(await count('courses')).toBe(1);
    });
  });

  describe('Student ↔ Course: Enrollment (explicit join entity)', () => {
    it("yozilish yaratiladi: progress=0, enrolledAt — Date; ikkala tomonni yuklash mumkin", async () => {
      const s = await fx.student();
      const c = await fx.course();
      const e = await fx.enrollment(s.id, c.id);
      const loaded = await ds.getRepository(Enrollment).findOneOrFail({
        where: { id: e.id },
        relations: { student: true, course: true },
      });
      expect(loaded.progress).toBe(0);
      expect(loaded.enrolledAt).toBeInstanceOf(Date);
      expect(loaded.student.id).toBe(s.id);
      expect(loaded.course.id).toBe(c.id);
    });

    it('inverse tomonlar: student.enrollments va course.enrollments', async () => {
      const c = await fx.course();
      const [s1, s2] = [await fx.student(), await fx.student()];
      await fx.enrollment(s1.id, c.id);
      await fx.enrollment(s2.id, c.id);
      await fx.enrollment(s1.id, (await fx.course()).id);

      const course = await ds.getRepository(Course).findOneOrFail({ where: { id: c.id }, relations: { enrollments: true } });
      expect(course.enrollments).toHaveLength(2);
      const student = await ds.getRepository(Student).findOneOrFail({ where: { id: s1.id }, relations: { enrollments: true } });
      expect(student.enrollments).toHaveLength(2);
    });

    it("bir talaba bir kursga ikki marta yozila olmaydi (UNIQUE studentId+courseId)", async () => {
      const s = await fx.student();
      const c = await fx.course();
      await fx.enrollment(s.id, c.id);
      await expect(fx.enrollment(s.id, c.id)).rejects.toMatchObject(pg('23505'));
    });

    it('progress 0..100 oralig\'ida (CHECK)', async () => {
      const s = await fx.student();
      const c = await fx.course();
      await expect(fx.enrollment(s.id, c.id, { progress: 101 })).rejects.toMatchObject(pg('23514'));
      await expect(fx.enrollment(s.id, c.id, { progress: -1 })).rejects.toMatchObject(pg('23514'));
      await expect(fx.enrollment(s.id, c.id, { progress: 100 })).resolves.toBeDefined();
    });

    it("talaba o'chirilsa, uning yozilishlari ham o'chadi (CASCADE)", async () => {
      const s = await fx.student();
      await fx.enrollment(s.id, (await fx.course()).id);
      await ds.getRepository(Student).delete(s.id);
      expect(await count('enrollments')).toBe(0);
      expect(await count('courses')).toBe(1);
    });

    it("yozilishi bor kursni o'chirib bo'lmaydi (RESTRICT)", async () => {
      const s = await fx.student();
      const c = await fx.course();
      await fx.enrollment(s.id, c.id);
      await expect(ds.getRepository(Course).delete(c.id)).rejects.toMatchObject(pg('23503'));
      expect(await count('enrollments')).toBe(1);
    });

    it('email unikal', async () => {
      await fx.student({ email: 'dup@edu.uz' });
      await expect(fx.student({ email: 'dup@edu.uz' })).rejects.toMatchObject(pg('23505'));
    });
  });
});
