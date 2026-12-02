/**
 * SERVICE INTEGRATION TESTLARI — CatalogService haqiqiy PostgreSQL bilan.
 * Asosiy maqsad: relation'larni TO'G'RI yuklash (N+1 yo'q), ko'p jadvalli yozuvlarni atomik saqlash,
 * join'da ko'payib ketadigan qatorlar tufayli noto'g'ri hisob chiqmasligi.
 */
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule, TypeOrmModuleOptions } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { testDbOptions } from '../../../shared/testing/test-db';
import { Course } from '../src/catalog/course.entity';
import { CatalogModule } from '../src/catalog/catalog.module';
import { CatalogService } from '../src/catalog/catalog.service';
import { ENTITIES, Fixtures, resetDb } from './helpers/fixtures';
import { QueryCounter } from './helpers/query-counter';

describe('CatalogService (integration, PostgreSQL)', () => {
  let moduleRef: TestingModule;
  let service: CatalogService;
  let ds: DataSource;
  let fx: Fixtures;
  const counter = new QueryCounter();

  beforeAll(async () => {
    const dbOptions = { ...testDbOptions(ENTITIES), logger: counter, logging: ['query'] } as TypeOrmModuleOptions;
    moduleRef = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot(dbOptions), CatalogModule],
    }).compile();
    await moduleRef.init();
    service = moduleRef.get(CatalogService);
    ds = moduleRef.get(DataSource);
    fx = new Fixtures(ds);
  });
  afterAll(async () => moduleRef.close());
  beforeEach(async () => {
    await resetDb(ds);
    counter.reset();
  });

  const count = async (table: string): Promise<number> =>
    (await ds.query(`SELECT COUNT(*)::int AS n FROM "${table}"`))[0].n;

  // ───────────────────────────────────────────────────────────────────────────
  describe('registerTeacher', () => {
    it("teacher va profile'ni birga yaratadi", async () => {
      const t = await service.registerTeacher({ email: 'ali@edu.uz', fullName: 'Ali Valiyev', bio: 'Mentor', phone: '+998901234567' });
      expect(t.id).toBeDefined();
      expect(t.profile).toMatchObject({ bio: 'Mentor', phone: '+998901234567' });
      expect(await count('teachers')).toBe(1);
      expect(await count('teacher_profiles')).toBe(1);
    });

    it("bio/phone berilmasa ham profile yaratiladi (maydonlari null)", async () => {
      const t = await service.registerTeacher({ email: 'a@edu.uz', fullName: 'A' });
      expect(t.profile).toMatchObject({ bio: null, phone: null });
      expect(await count('teacher_profiles')).toBe(1);
    });

    it("email trim + lowercase qilinadi; takror (harf farqi bilan ham) → ConflictException, yetim profile qolmaydi", async () => {
      const t = await service.registerTeacher({ email: '  Ali@Edu.UZ ', fullName: 'Ali' });
      expect(t.email).toBe('ali@edu.uz');
      await expect(service.registerTeacher({ email: 'ALI@edu.uz', fullName: 'Boshqa' })).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(await count('teachers')).toBe(1);
      expect(await count('teacher_profiles')).toBe(1);
    });
  });

  describe('registerStudent', () => {
    it("yaratadi, email normallashadi; takror email → ConflictException", async () => {
      const s = await service.registerStudent({ email: ' Vali@Edu.uz', fullName: 'Vali' });
      expect(s.email).toBe('vali@edu.uz');
      await expect(service.registerStudent({ email: 'vali@edu.uz', fullName: 'Boshqa' })).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  describe('createCourse', () => {
    it("kursni darslar va teg'lar bilan yaratadi; position = ro'yxat tartibi (1..n); teg'lar normallashadi", async () => {
      const t = await fx.teacher();
      const c = await service.createCourse({
        teacherId: t.id,
        code: 'NEST-101',
        title: 'NestJS asoslari',
        price: 150.5,
        tags: ['NestJS', ' nestjs ', 'TypeORM', ''],
        lessons: [
          { title: 'Kirish', durationMinutes: 20 },
          { title: 'Modullar', durationMinutes: 45 },
          { title: 'DI', durationMinutes: 30 },
        ],
      });

      expect(c).toMatchObject({ code: 'NEST-101', price: 150.5, isPublished: false, teacherId: t.id });
      expect(c.lessons.map((l) => [l.position, l.title])).toEqual([
        [1, 'Kirish'],
        [2, 'Modullar'],
        [3, 'DI'],
      ]);
      expect(c.tags.map((x) => x.name)).toEqual(['nestjs', 'typeorm']);
      expect(await count('lessons')).toBe(3);
    });

    it("tags/lessons berilmasa — bo'sh massivlar", async () => {
      const t = await fx.teacher();
      const c = await service.createCourse({ teacherId: t.id, code: 'X', title: 'X', price: 0 });
      expect(c.lessons).toEqual([]);
      expect(c.tags).toEqual([]);
    });

    it("mavjud teg'lar qayta ishlatiladi — tags jadvalida dublikat bo'lmaydi", async () => {
      const t = await fx.teacher();
      await service.createCourse({ teacherId: t.id, code: 'A', title: 'A', price: 1, tags: ['nestjs', 'sql'] });
      await service.createCourse({ teacherId: t.id, code: 'B', title: 'B', price: 1, tags: ['NestJS', 'redis'] });
      expect(await count('tags')).toBe(3);
      expect(await count('course_tags')).toBe(4);
    });

    it("teacher topilmasa → NotFoundException va hech narsa saqlanmaydi", async () => {
      await expect(
        service.createCourse({ teacherId: randomUUID(), code: 'A', title: 'A', price: 1, tags: ['t'], lessons: [{ title: 'l', durationMinutes: 5 }] }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(await count('courses')).toBe(0);
      expect(await count('tags')).toBe(0);
    });

    it("code band → ConflictException; ATOMIKLIK: muvaffaqiyatsiz urinishdagi yangi teg ham saqlanmaydi", async () => {
      const t = await fx.teacher();
      await service.createCourse({ teacherId: t.id, code: 'DUP', title: 'A', price: 1, tags: ['old'] });
      await expect(
        service.createCourse({ teacherId: t.id, code: 'DUP', title: 'B', price: 1, tags: ['brand-new'], lessons: [{ title: 'l', durationMinutes: 5 }] }),
      ).rejects.toBeInstanceOf(ConflictException);

      const names = (await ds.query('SELECT name FROM tags ORDER BY name')).map((r: { name: string }) => r.name);
      expect(names).toEqual(['old']);
      expect(await count('lessons')).toBe(0);
    });
  });

  describe('publishCourse', () => {
    it("darsi bor kursni nashr qiladi (isPublished = true); qayta chaqirish xato emas", async () => {
      const c = await fx.course();
      await fx.lesson(c.id, 1);
      const published = await service.publishCourse(c.id);
      expect(published.isPublished).toBe(true);
      await expect(service.publishCourse(c.id)).resolves.toMatchObject({ isPublished: true });
    });

    it("darssiz kurs → ConflictException, holat o'zgarmaydi", async () => {
      const c = await fx.course();
      await expect(service.publishCourse(c.id)).rejects.toBeInstanceOf(ConflictException);
      const row = await ds.getRepository(Course).findOneByOrFail({ id: c.id });
      expect(row.isPublished).toBe(false);
    });

    it("noma'lum id → NotFoundException", async () => {
      await expect(service.publishCourse(randomUUID())).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  describe('getCourseDetails', () => {
    it("teacher(+profile), darslar (position bo'yicha), teg'lar (nom bo'yicha), enrollmentCount — hammasi birga", async () => {
      const teacher = await fx.teacher({ fullName: 'Ali Valiyev', profile: { bio: 'Mentor', phone: null } });
      const course = await fx.course({ teacherId: teacher.id, title: 'NestJS' });
      // ataylab teskari tartibda yaratamiz
      await fx.lesson(course.id, 3, { title: 'Uchinchi' });
      await fx.lesson(course.id, 1, { title: 'Birinchi' });
      await fx.lesson(course.id, 2, { title: 'Ikkinchi' });
      await service.setCourseTags(course.id, ['zeta', 'alpha']);
      await fx.enrollment((await fx.student()).id, course.id);
      await fx.enrollment((await fx.student()).id, course.id);

      const d = await service.getCourseDetails(course.id);
      expect(d).toMatchObject({ id: course.id, title: 'NestJS', enrollmentCount: 2 });
      expect(d.teacher).toMatchObject({ id: teacher.id, fullName: 'Ali Valiyev', email: teacher.email });
      expect(d.teacher.profile).toMatchObject({ bio: 'Mentor', phone: null });
      expect(d.lessons.map((l) => l.title)).toEqual(['Birinchi', 'Ikkinchi', 'Uchinchi']);
      expect(d.tags.map((t) => t.name)).toEqual(['alpha', 'zeta']);
    });

    it("hisoblar join'da ko'payib ketmaydi: 3 dars × 2 teg × 2 talaba → enrollmentCount = 2", async () => {
      const course = await fx.course();
      for (const p of [1, 2, 3]) await fx.lesson(course.id, p);
      await service.setCourseTags(course.id, ['a', 'b']);
      await fx.enrollment((await fx.student()).id, course.id);
      await fx.enrollment((await fx.student()).id, course.id);
      const d = await service.getCourseDetails(course.id);
      expect(d.enrollmentCount).toBe(2);
      expect(d.lessons).toHaveLength(3);
      expect(d.tags).toHaveLength(2);
    });

    it("dars/teg/talabasiz kurs: bo'sh massivlar, enrollmentCount = 0, profile bo'lmasa null", async () => {
      const course = await fx.course();
      const d = await service.getCourseDetails(course.id);
      expect(d.lessons).toEqual([]);
      expect(d.tags).toEqual([]);
      expect(d.enrollmentCount).toBe(0);
      expect(d.teacher.profile).toBeNull();
    });

    it("N+1 yo'q: darslar/teg'lar qancha bo'lsa ham ko'pi bilan 3 ta SELECT", async () => {
      const course = await fx.course();
      for (let p = 1; p <= 15; p++) await fx.lesson(course.id, p);
      await service.setCourseTags(course.id, ['t1', 't2', 't3', 't4']);
      counter.reset();
      await service.getCourseDetails(course.id);
      expect(counter.selects).toBeLessThanOrEqual(3);
    });

    it("noma'lum id → NotFoundException", async () => {
      await expect(service.getCourseDetails(randomUUID())).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  describe('listCourses', () => {
    it("standart holda faqat nashr qilingan kurslar; includeUnpublished=true hammasini beradi", async () => {
      await fx.course({ code: 'P', isPublished: true });
      await fx.course({ code: 'D', isPublished: false });
      expect((await service.listCourses({})).map((c) => c.code)).toEqual(['P']);
      expect((await service.listCourses({ includeUnpublished: true })).map((c) => c.code).sort()).toEqual(['D', 'P']);
    });

    it("summary shakli: teacherName, teg nomlari (A→Z), lessonCount, enrollmentCount, price number", async () => {
      const teacher = await fx.teacher({ fullName: 'Ali Valiyev' });
      const course = await fx.course({ teacherId: teacher.id, isPublished: true, price: 99.5, code: 'S1', title: 'Sxema' });
      await fx.lesson(course.id, 1);
      await fx.lesson(course.id, 2);
      await service.setCourseTags(course.id, ['sql', 'db']);
      await fx.enrollment((await fx.student()).id, course.id);

      const [s] = await service.listCourses({});
      expect(s).toEqual({
        id: course.id,
        code: 'S1',
        title: 'Sxema',
        price: 99.5,
        isPublished: true,
        teacherName: 'Ali Valiyev',
        tags: ['db', 'sql'],
        lessonCount: 2,
        enrollmentCount: 1,
      });
    });

    it("INNER JOIN tuzog'i: dars/teg/talabasi yo'q kurs ro'yxatdan YO'QOLMAYDI (0 va [] bilan chiqadi)", async () => {
      await fx.course({ code: 'EMPTY', isPublished: true });
      const list = await service.listCourses({});
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ code: 'EMPTY', tags: [], lessonCount: 0, enrollmentCount: 0 });
    });

    it("hisoblar join'da ko'payib ketmaydi: 3 dars × 2 teg × 2 talaba → lessonCount=3, enrollmentCount=2", async () => {
      const course = await fx.course({ isPublished: true });
      for (const p of [1, 2, 3]) await fx.lesson(course.id, p);
      await service.setCourseTags(course.id, ['a', 'b']);
      await fx.enrollment((await fx.student()).id, course.id);
      await fx.enrollment((await fx.student()).id, course.id);
      const [s] = await service.listCourses({});
      expect(s).toMatchObject({ lessonCount: 3, enrollmentCount: 2, tags: ['a', 'b'] });
    });

    it("teg bo'yicha filtr kursni topadi, lekin kursning BARCHA teg'larini ko'rsatadi (filtr yuklanayotgan relation'ni qirqmaydi)", async () => {
      const a = await fx.course({ code: 'A', isPublished: true });
      const b = await fx.course({ code: 'B', isPublished: true });
      await service.setCourseTags(a.id, ['nestjs', 'sql']);
      await service.setCourseTags(b.id, ['redis']);

      const res = await service.listCourses({ tag: ' NestJS ' });
      expect(res.map((c) => c.code)).toEqual(['A']);
      expect(res[0].tags).toEqual(['nestjs', 'sql']);
    });

    it("teacherId bo'yicha filtr; filtrlar AND bilan birlashadi", async () => {
      const t1 = await fx.teacher();
      const t2 = await fx.teacher();
      const a = await fx.course({ teacherId: t1.id, code: 'A', isPublished: true });
      await fx.course({ teacherId: t1.id, code: 'B', isPublished: true });
      await fx.course({ teacherId: t2.id, code: 'C', isPublished: true });
      await service.setCourseTags(a.id, ['x']);

      expect((await service.listCourses({ teacherId: t1.id })).map((c) => c.code)).toEqual(['A', 'B']);
      expect((await service.listCourses({ teacherId: t1.id, tag: 'x' })).map((c) => c.code)).toEqual(['A']);
      expect(await service.listCourses({ teacherId: t2.id, tag: 'x' })).toEqual([]);
    });

    it("tartib: title A→Z, so'ng code A→Z", async () => {
      await fx.course({ code: 'Z1', title: 'Beta', isPublished: true });
      await fx.course({ code: 'A2', title: 'Beta', isPublished: true });
      await fx.course({ code: 'M1', title: 'Alfa', isPublished: true });
      expect((await service.listCourses({})).map((c) => c.code)).toEqual(['M1', 'A2', 'Z1']);
    });

    it("N+1 yo'q: 2 ta kurs bilan ham, 30 ta kurs bilan ham SELECT soni ko'pi bilan 4 ta va o'smaydi", async () => {
      const teacher = await fx.teacher();
      const student = await fx.student();
      const make = async (i: number) => {
        const c = await fx.course({ teacherId: teacher.id, code: `K${i}`, title: `Kurs ${i}`, isPublished: true });
        await fx.lesson(c.id, 1);
        await fx.lesson(c.id, 2);
        await service.setCourseTags(c.id, [`t${i}`, 'common']);
        await fx.enrollment(student.id, c.id);
      };
      for (let i = 0; i < 2; i++) await make(i);
      counter.reset();
      await service.listCourses({});
      const small = counter.selects;

      for (let i = 2; i < 30; i++) await make(i);
      counter.reset();
      const list = await service.listCourses({});
      const large = counter.selects;

      expect(list).toHaveLength(30);
      expect(large).toBeLessThanOrEqual(4);
      expect(large).toBe(small);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  describe('setCourseTags (ManyToMany to\'plamni almashtirish)', () => {
    it("to'plamni almashtiradi, nomlarni normallashtirib A→Z qaytaradi; olib tashlangan teg tags jadvalida qoladi", async () => {
      const c = await fx.course();
      expect(await service.setCourseTags(c.id, ['Beta', 'alpha', 'ALPHA'])).toEqual(['alpha', 'beta']);
      expect(await service.setCourseTags(c.id, ['gamma', 'beta'])).toEqual(['beta', 'gamma']);

      expect(await count('course_tags')).toBe(2);
      expect(await count('tags')).toBe(3); // alpha ham qoladi
    });

    it("bo'sh massiv — barcha teg'larni uzadi", async () => {
      const c = await fx.course();
      await service.setCourseTags(c.id, ['a', 'b']);
      expect(await service.setCourseTags(c.id, [])).toEqual([]);
      expect(await count('course_tags')).toBe(0);
    });

    it("teg bir nechta kursda umumiy: bittasini o'zgartirish boshqasiga ta'sir qilmaydi", async () => {
      const [a, b] = [await fx.course(), await fx.course()];
      await service.setCourseTags(a.id, ['shared']);
      await service.setCourseTags(b.id, ['shared']);
      await service.setCourseTags(a.id, []);
      expect((await service.getCourseDetails(b.id)).tags.map((t) => t.name)).toEqual(['shared']);
      expect(await count('tags')).toBe(1);
    });

    it("noma'lum kurs → NotFoundException", async () => {
      await expect(service.setCourseTags(randomUUID(), ['a'])).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  describe('enroll', () => {
    it("talabani kursga yozadi: progress 0", async () => {
      const s = await fx.student();
      const c = await fx.course({ isPublished: true });
      const e = await service.enroll(s.id, c.id);
      expect(e).toMatchObject({ studentId: s.id, courseId: c.id, progress: 0 });
      expect(await count('enrollments')).toBe(1);
    });

    it("noma'lum talaba yoki kurs → NotFoundException", async () => {
      const s = await fx.student();
      const c = await fx.course({ isPublished: true });
      await expect(service.enroll(randomUUID(), c.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.enroll(s.id, randomUUID())).rejects.toBeInstanceOf(NotFoundException);
    });

    it("nashr qilinmagan kursga yozilib bo'lmaydi → ConflictException", async () => {
      const s = await fx.student();
      const c = await fx.course({ isPublished: false });
      await expect(service.enroll(s.id, c.id)).rejects.toBeInstanceOf(ConflictException);
      expect(await count('enrollments')).toBe(0);
    });

    it("ikkinchi marta yozilish → ConflictException (500 emas)", async () => {
      const s = await fx.student();
      const c = await fx.course({ isPublished: true });
      await service.enroll(s.id, c.id);
      await expect(service.enroll(s.id, c.id)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('getStudentEnrollments', () => {
    it("yozilishlar yangisidan eskisiga; har birida kurs va teacher nomi", async () => {
      const student = await fx.student();
      const teacher = await fx.teacher({ fullName: 'Ali' });
      const old = await fx.course({ teacherId: teacher.id, code: 'OLD', title: 'Eski' });
      const recent = await fx.course({ teacherId: teacher.id, code: 'NEW', title: 'Yangi' });
      await fx.enrollment(student.id, old.id, { enrolledAt: new Date('2025-01-01T10:00:00Z'), progress: 40 });
      await fx.enrollment(student.id, recent.id, { enrolledAt: new Date('2025-06-01T10:00:00Z') });

      const list = await service.getStudentEnrollments(student.id);
      expect(list.map((e) => e.code)).toEqual(['NEW', 'OLD']);
      expect(list[1]).toMatchObject({ courseId: old.id, title: 'Eski', teacherName: 'Ali', progress: 40 });
      expect(list[1].enrolledAt).toEqual(new Date('2025-01-01T10:00:00Z'));
    });

    it("N+1 yo'q: 12 ta yozilish bilan ko'pi bilan 3 ta SELECT", async () => {
      const student = await fx.student();
      for (let i = 0; i < 12; i++) {
        const c = await fx.course();
        await fx.enrollment(student.id, c.id);
      }
      counter.reset();
      const list = await service.getStudentEnrollments(student.id);
      expect(list).toHaveLength(12);
      expect(counter.selects).toBeLessThanOrEqual(3);
    });

    it("yozilishi yo'q talaba → []; noma'lum talaba → NotFoundException", async () => {
      const s = await fx.student();
      expect(await service.getStudentEnrollments(s.id)).toEqual([]);
      await expect(service.getStudentEnrollments(randomUUID())).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  describe('deleteCourse', () => {
    it("kursni darslari va teg-bog'lanishlari bilan o'chiradi; teg va teacher qoladi", async () => {
      const c = await fx.course();
      await fx.lesson(c.id, 1);
      await service.setCourseTags(c.id, ['keep']);
      await service.deleteCourse(c.id);

      expect(await count('courses')).toBe(0);
      expect(await count('lessons')).toBe(0);
      expect(await count('course_tags')).toBe(0);
      expect(await count('tags')).toBe(1);
      expect(await count('teachers')).toBe(1);
    });

    it("yozilishi bor kurs → ConflictException, kurs joyida qoladi", async () => {
      const c = await fx.course();
      await fx.enrollment((await fx.student()).id, c.id);
      await expect(service.deleteCourse(c.id)).rejects.toBeInstanceOf(ConflictException);
      expect(await count('courses')).toBe(1);
    });

    it("noma'lum id → NotFoundException", async () => {
      await expect(service.deleteCourse(randomUUID())).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
