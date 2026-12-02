/**
 * E2E TESTLAR — HTTP qatlamidan bazagacha. Shartnoma: URL, status kod, JSON shakli, validatsiya.
 * ValidationPipe testda global yoqiladi (main.ts dagi kabi).
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { testDbOptions } from '../../../shared/testing/test-db';
import { CatalogModule } from '../src/catalog/catalog.module';
import { ENTITIES, Fixtures, resetDb } from './helpers/fixtures';

describe('Catalog API (e2e)', () => {
  let app: INestApplication;
  let fx: Fixtures;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot(testDbOptions(ENTITIES)), CatalogModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    fx = new Fixtures(app.get(DataSource));
  });
  afterAll(async () => app.close());
  beforeEach(async () => resetDb(app.get(DataSource)));

  const newTeacher = async () =>
    (await http().post('/teachers').send({ email: 'ali@edu.uz', fullName: 'Ali Valiyev', bio: 'Mentor' }).expect(201)).body;

  describe('POST /teachers', () => {
    it('201: teacher + profile', async () => {
      const res = await http().post('/teachers').send({ email: 'ali@edu.uz', fullName: 'Ali', bio: 'Mentor', phone: '+998901234567' }).expect(201);
      expect(res.body).toMatchObject({ email: 'ali@edu.uz', fullName: 'Ali', profile: { bio: 'Mentor', phone: '+998901234567' } });
      expect(res.body.id).toBeDefined();
    });

    it('409: email band', async () => {
      await newTeacher();
      await http().post('/teachers').send({ email: 'ALI@edu.uz', fullName: 'Boshqa' }).expect(409);
    });

    it.each([
      ["email noto'g'ri", { email: 'ali', fullName: 'Ali' }],
      ["fullName bo'sh", { email: 'a@edu.uz', fullName: '' }],
      ['bio matn emas', { email: 'a@edu.uz', fullName: 'A', bio: 123 }],
      ['ruxsat etilmagan maydon', { email: 'a@edu.uz', fullName: 'A', role: 'admin' }],
    ])('400: %s', async (_n, body) => {
      await http().post('/teachers').send(body).expect(400);
    });
  });

  describe('POST /students', () => {
    it('201 va 409 (takror email)', async () => {
      const body = { email: 'vali@edu.uz', fullName: 'Vali' };
      const res = await http().post('/students').send(body).expect(201);
      expect(res.body).toMatchObject(body);
      await http().post('/students').send(body).expect(409);
    });

    it('400: email noto\'g\'ri', async () => {
      await http().post('/students').send({ email: 'x', fullName: 'V' }).expect(400);
    });
  });

  describe('POST /courses', () => {
    const body = (teacherId: string) => ({
      teacherId,
      code: 'NEST-101',
      title: 'NestJS',
      price: 150.5,
      tags: ['NestJS', 'backend'],
      lessons: [
        { title: 'Kirish', durationMinutes: 20 },
        { title: 'DI', durationMinutes: 40 },
      ],
    });

    it("201: kurs darslar va teg'lar bilan", async () => {
      const t = await newTeacher();
      const res = await http().post('/courses').send(body(t.id)).expect(201);
      expect(res.body).toMatchObject({ code: 'NEST-101', price: 150.5, isPublished: false });
      expect(res.body.lessons.map((l: { position: number }) => l.position)).toEqual([1, 2]);
      expect(res.body.tags.map((x: { name: string }) => x.name)).toEqual(['backend', 'nestjs']);
    });

    it("404: teacher yo'q; 409: code band", async () => {
      await http().post('/courses').send(body(randomUUID())).expect(404);
      const t = await newTeacher();
      await http().post('/courses').send(body(t.id)).expect(201);
      await http().post('/courses').send(body(t.id)).expect(409);
    });

    it.each([
      ['teacherId UUID emas', { teacherId: 'abc' }],
      ["code bo'sh", { code: '' }],
      ['price manfiy', { price: -5 }],
      ['price matn', { price: 'arzon' }],
      ['tags massiv emas', { tags: 'nestjs' }],
      ["tags ichida son", { tags: [1, 2] }],
      ['dars davomiyligi 0', { lessons: [{ title: 'x', durationMinutes: 0 }] }],
      ["dars sarlavhasi yo'q", { lessons: [{ durationMinutes: 10 }] }],
      ['ruxsat etilmagan maydon', { isPublished: true }],
    ])('400: %s', async (_n, patch) => {
      const t = await newTeacher();
      await http().post('/courses').send({ ...body(t.id), ...patch }).expect(400);
    });
  });

  describe('POST /courses/:id/publish', () => {
    it('200: nashr qiladi; 409: darssiz; 404: yo\'q; 400: UUID emas', async () => {
      const withLesson = await fx.course();
      await fx.lesson(withLesson.id, 1);
      const empty = await fx.course();

      const res = await http().post(`/courses/${withLesson.id}/publish`).expect(200);
      expect(res.body.isPublished).toBe(true);
      await http().post(`/courses/${empty.id}/publish`).expect(409);
      await http().post(`/courses/${randomUUID()}/publish`).expect(404);
      await http().post('/courses/not-a-uuid/publish').expect(400);
    });
  });

  describe('GET /courses/:id', () => {
    it('200: to\'liq tafsilot', async () => {
      const t = await newTeacher();
      const c = (
        await http()
          .post('/courses')
          .send({ teacherId: t.id, code: 'C1', title: 'Kurs', price: 10, tags: ['b', 'a'], lessons: [{ title: 'L', durationMinutes: 5 }] })
          .expect(201)
      ).body;
      const res = await http().get(`/courses/${c.id}`).expect(200);
      expect(res.body).toMatchObject({ code: 'C1', enrollmentCount: 0 });
      expect(res.body.teacher).toMatchObject({ fullName: 'Ali Valiyev', profile: { bio: 'Mentor' } });
      expect(res.body.tags.map((x: { name: string }) => x.name)).toEqual(['a', 'b']);
      expect(res.body.lessons).toHaveLength(1);
    });

    it('404 va 400', async () => {
      await http().get(`/courses/${randomUUID()}`).expect(404);
      await http().get('/courses/123').expect(400);
    });
  });

  describe('GET /courses', () => {
    beforeEach(async () => {
      const a = await fx.course({ code: 'A', title: 'Alfa', isPublished: true });
      await fx.course({ code: 'B', title: 'Beta', isPublished: false });
      await http().put(`/courses/${a.id}/tags`).send({ tags: ['nestjs', 'sql'] }).expect(200);
    });

    it("200: faqat nashr qilinganlar (standart)", async () => {
      const res = await http().get('/courses').expect(200);
      expect(res.body.map((c: { code: string }) => c.code)).toEqual(['A']);
      expect(res.body[0]).toMatchObject({ tags: ['nestjs', 'sql'], lessonCount: 0, enrollmentCount: 0 });
    });

    it("includeUnpublished=true hammasini, =false faqat nashr qilinganlarni beradi (string → boolean)", async () => {
      const all = await http().get('/courses?includeUnpublished=true').expect(200);
      expect(all.body).toHaveLength(2);
      const published = await http().get('/courses?includeUnpublished=false').expect(200);
      expect(published.body).toHaveLength(1);
    });

    it("tag bo'yicha filtr", async () => {
      expect((await http().get('/courses?tag=SQL').expect(200)).body).toHaveLength(1);
      expect((await http().get('/courses?tag=redis').expect(200)).body).toHaveLength(0);
    });

    it("400: teacherId UUID emas, noma'lum query parametr", async () => {
      await http().get('/courses?teacherId=abc').expect(400);
      await http().get('/courses?foo=bar').expect(400);
    });
  });

  describe('PUT /courses/:id/tags', () => {
    it("200: to'plamni almashtiradi va nomlar massivini qaytaradi", async () => {
      const c = await fx.course();
      const res = await http().put(`/courses/${c.id}/tags`).send({ tags: ['B', 'a'] }).expect(200);
      expect(res.body).toEqual(['a', 'b']);
    });

    it('404 va 400', async () => {
      await http().put(`/courses/${randomUUID()}/tags`).send({ tags: [] }).expect(404);
      const c = await fx.course();
      await http().put(`/courses/${c.id}/tags`).send({ tags: 'x' }).expect(400);
      await http().put(`/courses/${c.id}/tags`).send({}).expect(400);
    });
  });

  describe('Enrollments', () => {
    it('POST /courses/:id/enrollments → 201; takror → 409; nashr qilinmagan → 409; yo\'q → 404', async () => {
      const s = await fx.student();
      const published = await fx.course({ isPublished: true });
      const draft = await fx.course({ isPublished: false });

      const res = await http().post(`/courses/${published.id}/enrollments`).send({ studentId: s.id }).expect(201);
      expect(res.body).toMatchObject({ studentId: s.id, courseId: published.id, progress: 0 });
      await http().post(`/courses/${published.id}/enrollments`).send({ studentId: s.id }).expect(409);
      await http().post(`/courses/${draft.id}/enrollments`).send({ studentId: s.id }).expect(409);
      await http().post(`/courses/${published.id}/enrollments`).send({ studentId: randomUUID() }).expect(404);
      await http().post(`/courses/${randomUUID()}/enrollments`).send({ studentId: s.id }).expect(404);
    });

    it("POST: 400 — studentId UUID emas yoki yo'q", async () => {
      const c = await fx.course({ isPublished: true });
      await http().post(`/courses/${c.id}/enrollments`).send({ studentId: 'abc' }).expect(400);
      await http().post(`/courses/${c.id}/enrollments`).send({}).expect(400);
    });

    it('GET /students/:id/enrollments → 200, yangisi birinchi', async () => {
      const s = await fx.student();
      const [a, b] = [await fx.course({ code: 'OLD' }), await fx.course({ code: 'NEW' })];
      await fx.enrollment(s.id, a.id, { enrolledAt: new Date('2025-01-01T00:00:00Z') });
      await fx.enrollment(s.id, b.id, { enrolledAt: new Date('2025-02-01T00:00:00Z') });
      const res = await http().get(`/students/${s.id}/enrollments`).expect(200);
      expect(res.body.map((e: { code: string }) => e.code)).toEqual(['NEW', 'OLD']);
      expect(res.body[0]).toMatchObject({ progress: 0 });
      expect(typeof res.body[0].teacherName).toBe('string');
    });

    it('GET: 404 va 400', async () => {
      await http().get(`/students/${randomUUID()}/enrollments`).expect(404);
      await http().get('/students/abc/enrollments').expect(400);
    });
  });

  describe('DELETE /courses/:id', () => {
    it('204: o\'chiradi; qayta — 404', async () => {
      const c = await fx.course();
      await http().delete(`/courses/${c.id}`).expect(204);
      await http().delete(`/courses/${c.id}`).expect(404);
    });

    it('409: yozilishi bor kurs', async () => {
      const c = await fx.course();
      await fx.enrollment((await fx.student()).id, c.id);
      await http().delete(`/courses/${c.id}`).expect(409);
    });

    it('400: UUID emas', async () => {
      await http().delete('/courses/abc').expect(400);
    });
  });
});
