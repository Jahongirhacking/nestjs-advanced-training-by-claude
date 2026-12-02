/**
 * BONUS TESTLAR (majburiy emas).
 * Ishga tushirish: npm run test:m02:bonus
 *
 * 1) Poyga holati (race): bir vaqtda bir xil yozilish — bazaning UNIQUE constraint'i xatosini domen xatosiga o'girish.
 * 2) Self-referencing ManyToMany: kurs → "oldindan o'tilishi kerak bo'lgan kurslar" (prerequisites) va sikl aniqlash.
 */
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { testDbOptions } from '../../../shared/testing/test-db';
import { CatalogModule } from '../src/catalog/catalog.module';
import { CatalogService } from '../src/catalog/catalog.service';
import { ENTITIES, Fixtures, resetDb } from './helpers/fixtures';

describe('[BONUS] Catalog: concurrency va self-reference', () => {
  let moduleRef: TestingModule;
  let service: CatalogService;
  let ds: DataSource;
  let fx: Fixtures;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot(testDbOptions(ENTITIES)), CatalogModule],
    }).compile();
    await moduleRef.init();
    service = moduleRef.get(CatalogService);
    ds = moduleRef.get(DataSource);
    fx = new Fixtures(ds);
  });
  afterAll(async () => moduleRef.close());
  beforeEach(async () => resetDb(ds));

  describe('parallel enroll', () => {
    it("8 ta parallel bir xil yozilish: bittasi o'tadi, qolgani ConflictException (QueryFailedError/500 emas)", async () => {
      const s = await fx.student();
      const c = await fx.course({ isPublished: true });

      const results = await Promise.allSettled(Array.from({ length: 8 }, () => service.enroll(s.id, c.id)));
      const ok = results.filter((r) => r.status === 'fulfilled');
      const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

      expect(ok).toHaveLength(1);
      expect(failed).toHaveLength(7);
      failed.forEach((f) => expect(f.reason).toBeInstanceOf(ConflictException));
      const n = (await ds.query('SELECT COUNT(*)::int AS n FROM enrollments'))[0].n;
      expect(n).toBe(1);
    });

    it("8 ta parallel bir xil code bilan createCourse: bittasi o'tadi, qolgani ConflictException", async () => {
      const t = await fx.teacher();
      const results = await Promise.allSettled(
        Array.from({ length: 8 }, () =>
          service.createCourse({ teacherId: t.id, code: 'RACE', title: 'R', price: 1, tags: ['same-tag'], lessons: [{ title: 'l', durationMinutes: 5 }] }),
        ),
      );
      const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      failed.forEach((f) => expect(f.reason).toBeInstanceOf(ConflictException));
      // teg ham dublikat bo'lmasligi kerak
      expect((await ds.query('SELECT COUNT(*)::int AS n FROM tags'))[0].n).toBe(1);
    });
  });

  describe('prerequisites (self-referencing ManyToMany)', () => {
    const codes = async (id: string) => service.getCoursePrerequisites(id);

    it("oldindan talab qo'shadi va kod bo'yicha A→Z qaytaradi", async () => {
      const [main, a, b] = [await fx.course({ code: 'MAIN' }), await fx.course({ code: 'B-BASE' }), await fx.course({ code: 'A-BASE' })];
      await service.addPrerequisite(main.id, a.id);
      await service.addPrerequisite(main.id, b.id);
      expect(await codes(main.id)).toEqual(['A-BASE', 'B-BASE']);
      expect(await codes(a.id)).toEqual([]);
    });

    it('takroriy qo\'shish xato emas (idempotent) va dublikat yaratmaydi', async () => {
      const [x, y] = [await fx.course(), await fx.course()];
      await service.addPrerequisite(x.id, y.id);
      await service.addPrerequisite(x.id, y.id);
      expect(await codes(x.id)).toHaveLength(1);
    });

    it("o'zini o'ziga talab qilib bo'lmaydi → BadRequestException", async () => {
      const x = await fx.course();
      await expect(service.addPrerequisite(x.id, x.id)).rejects.toBeInstanceOf(BadRequestException);
    });

    it("noma'lum kurs → NotFoundException", async () => {
      const x = await fx.course();
      await expect(service.addPrerequisite(x.id, randomUUID())).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.addPrerequisite(randomUUID(), x.id)).rejects.toBeInstanceOf(NotFoundException);
    });

    it("sikl: to'g'ridan-to'g'ri (A→B, B→A) va bilvosita (A→B→C, C→A) → ConflictException", async () => {
      const [a, b, c] = [await fx.course({ code: 'A' }), await fx.course({ code: 'B' }), await fx.course({ code: 'C' })];
      await service.addPrerequisite(a.id, b.id);
      await expect(service.addPrerequisite(b.id, a.id)).rejects.toBeInstanceOf(ConflictException);

      await service.addPrerequisite(b.id, c.id);
      await expect(service.addPrerequisite(c.id, a.id)).rejects.toBeInstanceOf(ConflictException);
      // sikl bo'lmagan qo'shimcha (A→C) mumkin
      await expect(service.addPrerequisite(a.id, c.id)).resolves.not.toThrow();
    });

    it("kurs o'chirilsa, unga bog'liq prerequisite qatorlari ham tozalanadi", async () => {
      const [a, b] = [await fx.course({ code: 'A' }), await fx.course({ code: 'B' })];
      await service.addPrerequisite(a.id, b.id);
      await service.deleteCourse(b.id);
      expect(await codes(a.id)).toEqual([]);
    });
  });
});
