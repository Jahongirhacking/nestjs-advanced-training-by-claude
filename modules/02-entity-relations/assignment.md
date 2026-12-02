# Topshiriq 02 — «Bilimdon»: o'quv markazi katalogi

**Qiyinlik:** Medium–Hard · **Taxminiy vaqt:** 4–7 kun · **Mavzu:** Entity Relations, constraint'lar, cascade/onDelete, N+1

> ⚠️ Yechim berilmaydi. Siz entity'lar, service, DTO, controller va modulni **o'zingiz** yozasiz.
> Testlar tayyor (`tests/`) — ularni **o'zgartirmang**.

---

## 1. Vaziyat

Siz **«Bilimdon»** o'quv markazi uchun kurslar katalogi yozmoqdasiz. Hozir hamma narsa bitta katta Excel jadvalda:
har bir qatorda kurs nomi, o'qituvchining ismi, telefoni, barcha teglar vergul bilan, talabalar ro'yxati — hammasi bir katakda.
Natijada:

1. **Ma'lumot takrorlanadi:** o'qituvchining telefoni o'zgarsa, 14 ta qatorni qo'lda tuzatish kerak. Birini unutishadi.
2. **Yetim yozuvlar:** o'qituvchi ishdan ketdi — uning kurslari «egasiz» qolib ketdi; talabasi bor kurs tasodifan o'chirib yuborildi.
3. **Bir talaba bir kursga ikki marta yozilgan** — bitta joy ikki marta to'langan.
4. **Katalog sahifasi sekin:** har bir kurs uchun alohida so'rovlar yuborilib, 50 ta kursli sahifa bazani 150+ so'rov bilan «urmoqda».

Sizning vazifangiz — ma'lumotni **to'g'ri modellaydigan** (bazaning o'zi qoidalarni himoya qiladi) va katalogni **bir necha so'rov bilan** yuklaydigan modul.

---

## 2. Domen modeli

```text
Teacher 1 ───── 1 TeacherProfile            (OneToOne)
Teacher 1 ───── * Course                    (OneToMany / ManyToOne)
Course  1 ───── * Lesson                    (OneToMany / ManyToOne, darslar kursning "ichki" qismi)
Course  * ───── * Tag                       (ManyToMany, join jadval: course_tags)
Student 1 ───── * Enrollment * ───── 1 Course   (explicit join entity: qo'shimcha ma'lumoti bor)
Course  * ───── * Course                    (faqat bonus: prerequisites, self-reference)
```

### 2.1 Entity'lar va ustunlar

| Entity | Jadval | Ustunlar | Constraint'lar |
|--------|--------|----------|----------------|
| `Teacher` | `teachers` | `id` (uuid), `email`, `fullName`, `createdAt` | `email` **unikal** |
| `TeacherProfile` | `teacher_profiles` | `id`, `bio` (text, null mumkin), `phone` (null mumkin), `teacherId` | Bir teacher'da **bitta** profile; profile teacher'siz bo'lmaydi |
| `Course` | `courses` | `id`, `code`, `title`, `price` (`numeric`, JS'da `number`), `isPublished` (standart `false`), `createdAt`, `teacherId` | `code` unikal; `price >= 0` (CHECK); `teacherId` NOT NULL |
| `Lesson` | `lessons` | `id`, `title`, `position` (int), `durationMinutes` (int), `courseId` | `(courseId, position)` unikal; `position >= 1`; `durationMinutes > 0`; `courseId` NOT NULL |
| `Student` | `students` | `id`, `email`, `fullName`, `createdAt` | `email` unikal |
| `Tag` | `tags` | `id`, `name` | `name` unikal |
| `Enrollment` | `enrollments` | `id`, `progress` (int, standart `0`), `enrolledAt` (yaratilgan vaqt), `studentId`, `courseId` | `(studentId, courseId)` unikal; `progress` 0..100 (CHECK); ikkala FK NOT NULL |
| (join jadval) | `course_tags` | Course ↔ Tag M:N, **faqat 2 ustun** (FK'lar) | — |

### 2.2 O'chirish qoidalari (baza darajasida!)

| Nima o'chirilsa | Natija | Sabab |
|------------------|--------|-------|
| `Teacher` | profile ham o'chadi · **kursi bo'lsa — o'chirib bo'lmaydi** (xato) | Profile — teacher'ning bir qismi; kurs — qimmatli ma'lumot |
| `Course` | darslari va `course_tags` qatorlari o'chadi · **yozilishi (enrollment) bo'lsa — o'chirib bo'lmaydi** | Dars kursning ichki qismi; talabaning to'lagan yozilishini yo'qotib bo'lmaydi |
| `Student` | uning yozilishlari o'chadi | Talaba ketsa, yozilish ma'nosiz |
| `Tag` | faqat `course_tags` qatorlari o'chadi (kurslar qoladi) | |
| Kurs yoki Tag (bog'lanishdan) | Ikkinchi tomon (Tag yoki Course) **qoladi** | |

> Bu qoidalar `cascade` (ORM) bilan emas, **`onDelete` (PostgreSQL)** bilan ta'minlanishi kerak — testlar to'g'ridan-to'g'ri `repository.delete(id)` chaqiradi.

### 2.3 Relation'larni yuklash qoidasi

Relation'lar **standart holda yuklanmaydi** (`eager` yo'q). Faqat so'ralganda yuklanadi.

---

## 3. Funksional talablar (`CatalogService`)

| # | Imkoniyat | Qisqacha |
|---|-----------|----------|
| F1 | Teacher ro'yxatdan o'tkazish | Profile bilan **birga** (bitta amalda) |
| F2 | Student ro'yxatdan o'tkazish | |
| F3 | Kurs yaratish | O'qituvchi, darslar va teglar bilan **atomik** |
| F4 | Kursni nashr qilish | Kamida 1 ta dars bo'lsa |
| F5 | Kurs tafsilotlari | Teacher+profile, darslar, teglar, yozilganlar soni |
| F6 | Kurslar ro'yxati (katalog) | Filtr, hisoblagichlar, **N+1 siz** |
| F7 | Kurs teglarini almashtirish | M:N to'plamni sinxronlash |
| F8 | Kursga yozilish | |
| F9 | Talabaning yozilishlari | **N+1 siz** |
| F10 | Kursni o'chirish | O'chirish qoidalariga mos |

### 3.1 Qoidalar (batafsil)

**Normallashtirish.** `email` — `trim()` + `toLowerCase()` (saqlashda ham, takrorni aniqlashda ham). Teg nomi — `trim()` + `toLowerCase()`; bo'sh nomlar tashlab yuboriladi; takrorlar bitta deb hisoblanadi.

**F1 `registerTeacher`.** Profile **har doim** yaratiladi (`bio`/`phone` berilmasa `null`). Email band → `ConflictException`; bunda `teachers` ham, `teacher_profiles` ham bo'sh qolmaydi (yetim profile yo'q). Qaytadi: `Teacher` (`profile` yuklangan).

**F3 `createCourse`.** Bitta tranzaksiyada: teacher mavjudligini tekshirish → teglarni **topish yoki yaratish** (mavjud teg qayta ishlatiladi, `tags` jadvalida dublikat bo'lmaydi) → kurs + darslar. Dars `position`i — massivdagi tartib (`1..n`).
- Teacher yo'q → `NotFoundException`, hech narsa saqlanmaydi.
- `code` band → `ConflictException`; **muvaffaqiyatsiz urinishda yaratilishi mumkin bo'lgan yangi teglar ham saqlanmaydi** (atomiklik).
- Qaytadi: `Course`, `lessons` (position bo'yicha) va `tags` (nom bo'yicha A→Z) yuklangan holda.

**F4 `publishCourse(id)`.** Noma'lum → `NotFoundException`; dars yo'q → `ConflictException`; qayta chaqirish xato emas.

**F5 `getCourseDetails(id)`.** Shakli — `CourseDetails` (4-bo'lim). `lessons` — `position` o'sish bo'yicha, `tags` — `name` bo'yicha. `profile` yo'q bo'lsa `null`. **Ko'pi bilan 3 ta SELECT** (darslar/teglar qancha bo'lishidan qat'i nazar).

**F6 `listCourses(filter)`.**
- Standart: faqat nashr qilinganlar; `includeUnpublished: true` → hammasi.
- `teacherId` — shu o'qituvchining kurslari. `tag` — shu tegga ega kurslar (nomi normallashtiriladi). Filtrlar `AND`.
- Har bir element — `CourseSummary`: kursning **barcha** teglari (A→Z), `lessonCount`, `enrollmentCount`.
- Tartib: `title` A→Z, so'ng `code` A→Z.
- ⚠️ Teg bo'yicha filtrlansa ham, kursning **hamma** teglari ko'rsatiladi.
- ⚠️ Darssiz / tegsiz / yozilishsiz kurs ro'yxatdan **yo'qolmaydi** (`0` va `[]` bilan chiqadi).
- ⚠️ Hisoblar to'g'ri bo'lsin: 3 dars × 2 teg × 2 talaba → `lessonCount = 3`, `enrollmentCount = 2` (join'da ko'payib ketmasin).
- **SELECT soni ko'pi bilan 4 ta va kurslar soniga bog'liq emas** (2 kursda ham, 30 kursda ham bir xil).

**F7 `setCourseTags(courseId, names)`.** Kursning teglar to'plamini `names` bilan **almashtiradi**; yangi teglar yaratiladi, mavjudlari qayta ishlatiladi, olib tashlangan teg `tags` jadvalida **qoladi**. Qaytadi: normallashtirilgan nomlar (A→Z). Bo'sh massiv — barchasini uzadi. Noma'lum kurs → `NotFoundException`.

**F8 `enroll(studentId, courseId)`.** Talaba/kurs yo'q → `NotFoundException`; kurs nashr qilinmagan → `ConflictException`; takror yozilish → `ConflictException` (**500 emas** — baza xatosi domen xatosiga o'girilsin).

**F9 `getStudentEnrollments(studentId)`.** `enrolledAt` bo'yicha **yangisi birinchi**; har bir element `EnrollmentSummary`. Noma'lum talaba → `NotFoundException`; yozilishi yo'q → `[]`. **Ko'pi bilan 3 ta SELECT.**

**F10 `deleteCourse(id)`.** Noma'lum → `NotFoundException`; yozilishi bor → `ConflictException` (kurs joyida qoladi); aks holda darslari va tegga bog'lanishlari bilan o'chadi (teg va teacher qoladi).

---

## 4. Shartnoma (testlar shuni import qiladi)

Hamma fayl `modules/02-entity-relations/src/catalog/` ichida. **Nomlar va imzolar aniq shunday bo'lishi kerak.** Ichki implementatsiya — sizniki.

| Fayl | Eksport |
|------|---------|
| `teacher.entity.ts` | `class Teacher` — `profile: TeacherProfile \| null` (inverse), `courses: Course[]` |
| `teacher-profile.entity.ts` | `class TeacherProfile` — `teacherId: string`, `teacher: Teacher` |
| `course.entity.ts` | `class Course` — `teacherId`, `teacher`, `lessons: Lesson[]`, `tags: Tag[]`, `enrollments: Enrollment[]` |
| `lesson.entity.ts` | `class Lesson` — `courseId`, `course` |
| `student.entity.ts` | `class Student` — `enrollments: Enrollment[]` |
| `tag.entity.ts` | `class Tag` |
| `enrollment.entity.ts` | `class Enrollment` — `studentId`, `courseId`, `student`, `course` |
| `catalog.types.ts` | Tiplar (pastda) |
| `catalog.service.ts` | `class CatalogService` |
| `catalog.module.ts` | `class CatalogModule` — controller, service, `TypeOrmModule.forFeature([...])`; **exports**: `CatalogService` |
| (controller, DTO) | Nomi va joyi erkin — faqat HTTP shartnomasi (6-bo'lim) muhim |

Maydon nomlari 2.1-jadvaldagi bilan **bir xil** (testlar `teacherId`, `courseId`, `isPublished`... ni to'g'ridan-to'g'ri ishlatadi).
`Course.lessons`, `Course.tags`, `Teacher.profile` kabi relation'lar **cascade** va **join jadval** nomini (`course_tags`) shartnomaga mos qilib sozlang.

### `catalog.types.ts`

```ts
export interface NewTeacher  { email: string; fullName: string; bio?: string; phone?: string }
export interface NewLesson   { title: string; durationMinutes: number }
export interface NewCourse   { teacherId: string; code: string; title: string; price: number;
                               tags?: string[]; lessons?: NewLesson[] }
export interface NewStudent  { email: string; fullName: string }
export interface ListCoursesFilter { tag?: string; teacherId?: string; includeUnpublished?: boolean }

export interface CourseSummary {
  id: string; code: string; title: string; price: number; isPublished: boolean;
  teacherName: string; tags: string[]; lessonCount: number; enrollmentCount: number;
}
export interface CourseDetails {
  id: string; code: string; title: string; price: number; isPublished: boolean;
  teacher: { id: string; fullName: string; email: string;
             profile: { bio: string | null; phone: string | null } | null };
  lessons: { id: string; title: string; position: number; durationMinutes: number }[];
  tags: { id: string; name: string }[];
  enrollmentCount: number;
}
export interface EnrollmentSummary {
  courseId: string; code: string; title: string; teacherName: string;
  progress: number; enrolledAt: Date;
}
```

### `CatalogService`

```ts
registerTeacher(dto: NewTeacher): Promise<Teacher>                        // profile yuklangan
registerStudent(dto: NewStudent): Promise<Student>
createCourse(dto: NewCourse): Promise<Course>                             // lessons + tags yuklangan
publishCourse(id: string): Promise<Course>
getCourseDetails(id: string): Promise<CourseDetails>
listCourses(filter: ListCoursesFilter): Promise<CourseSummary[]>
setCourseTags(courseId: string, names: string[]): Promise<string[]>
enroll(studentId: string, courseId: string): Promise<Enrollment>
getStudentEnrollments(studentId: string): Promise<EnrollmentSummary[]>
deleteCourse(id: string): Promise<void>
// bonus:
addPrerequisite(courseId: string, prerequisiteId: string): Promise<void>
getCoursePrerequisites(courseId: string): Promise<string[]>               // kurs kodlari, A→Z
```

---

## 5. Xatolar jadvali

| Holat | Xato | HTTP |
|-------|------|------|
| Email / kurs `code` band | `ConflictException` | 409 |
| Teacher / Student / Course topilmadi | `NotFoundException` | 404 |
| Darssiz kursni nashr qilish; nashr qilinmagan kursga yozilish; takror yozilish; yozilishi bor kursni o'chirish | `ConflictException` | 409 |
| Noto'g'ri kiruvchi ma'lumot (validatsiya) | `ValidationPipe` | 400 |
| Kutilmagan xato (masalan, baza uzildi) | **o'zgarishsiz** tashlanadi | 500 |

> Eslatma: bu modulda service HTTP xatolarini **to'g'ridan-to'g'ri** tashlaydi (Modul 01 dagi kabi alohida domen-xato qatlami talab qilinmaydi — buni Modul 05 da, service arxitekturasida ko'rib chiqamiz). Lekin **baza xatosini** (`QueryFailedError`, PostgreSQL kodi `23505`/`23503`) HTTP'ga o'girib, **boshqa** kutilmagan xatolarni yutib yubormang.

## 6. HTTP shartnomasi

| Metod va yo'l | Tavsif | Muvaffaqiyat |
|---------------|--------|--------------|
| `POST /teachers` | `{ email, fullName, bio?, phone? }` | 201 + teacher (`profile` bilan) |
| `POST /students` | `{ email, fullName }` | 201 + student |
| `POST /courses` | `NewCourse` | 201 + kurs (`lessons`, `tags` bilan) |
| `GET /courses` | Query: `tag`, `teacherId`, `includeUnpublished` | 200 + `CourseSummary[]` |
| `GET /courses/:id` | `id` UUID bo'lmasa 400 | 200 + `CourseDetails` |
| `POST /courses/:id/publish` | | **200** + kurs |
| `PUT /courses/:id/tags` | `{ tags: string[] }` | **200** + `string[]` (nomlar) |
| `DELETE /courses/:id` | | **204** |
| `POST /courses/:id/enrollments` | `{ studentId }` | 201 + enrollment |
| `GET /students/:id/enrollments` | | 200 + `EnrollmentSummary[]` |

Validatsiya (400): noto'g'ri `email`; bo'sh `fullName/code/title`; `price` manfiy yoki raqam emas; `teacherId`/`studentId`/path `:id` UUID emas;
`tags` massiv emas yoki ichida matn bo'lmagan element; dars `durationMinutes < 1` yoki `title` yo'q; ruxsat etilmagan maydon (`whitelist` + `forbidNonWhitelisted`);
`GET /courses` da noma'lum query parametr; `includeUnpublished=true|false` (matn) → haqiqiy `boolean`.

---

## 7. Qabul mezonlari (Acceptance Criteria)

- [ ] `npm run test:m02` — **barcha majburiy testlar o'tdi** (entity + service + e2e).
- [ ] `npm run typecheck` xatosiz.
- [ ] `eager: true` **ishlatilmagan**.
- [ ] Qoidalar (UNIQUE, CHECK, NOT NULL, FK, `onDelete`) **entity'da, bazada** ifodalangan — faqat service'dagi `if` bilan emas.
- [ ] `cascade: true` (hammasi) ishlatilmagan — faqat kerakli amallar.
- [ ] `listCourses` da `for` ichida `await` bilan so'rov yo'q.
- [ ] Hamma SQL qiymatlari parametrlashtirilgan.
- [ ] Menga o'z kodingizni **review** uchun yuboring (men arxitektura, xavfsizlik va performance bo'yicha fikr bildiraman).

*Ixtiyoriy:* `npm run test:m02:bonus` (pastda «Qo'shimcha vazifalar»).

---

## 8. Ishni qayerdan boshlash (tavsiya etilgan tartib)

```bash
npm run db:up                       # agar ishga tushmagan bo'lsa
npm run test:m02                    # hammasi qizil bo'ladi — bu NORMAL ("Cannot find module ...")
```

Kichik-kichik qadam bilan yuring:

1. **Entity'lar** (`entities.int.spec.ts`). Avval faqat `Teacher` + `TeacherProfile` → so'ng qolganlari. Fayllar bir-biriga havola qiladi (aylanma import) — bu normal, `() => Course` shaklidagi lazy funksiya shu uchun.
   `npx jest --runInBand entities`
   *Test fayli `ds.query('TRUNCATE ...')` va `Fixtures` ishlatadi — ular uchun hamma 7 ta entity import qilinadigan bo'lishi kerak, shuning uchun avval **hamma entity fayllarini** bo'sh bo'lsa ham yarating.*
2. `catalog.types.ts`, `CatalogService` — metodma-metod, har birini `catalog.int.spec.ts` bilan: `npx jest --runInBand catalog.int -t "registerTeacher"`
3. N+1 testlari (`getCourseDetails`, `listCourses`, `getStudentEnrollments`) — **oxirida**, avval to'g'ri ishlasin, keyin tezlashtiring.
4. DTO + Controller + Module, so'ng E2E: `npx jest --runInBand e2e`
5. Hammasi: `npm run test:m02`

> Testda biror yiqilsa, avval xato matnini **diqqat bilan o'qing**. PostgreSQL xato kodlari testlarda ochiq yozilgan: `23505` (unique), `23503` (foreign key), `23502` (not null), `23514` (check) — qaysi constraint yetishmayotganini shundan bilib olasiz.
> Tushunmasangiz — menga xato matni va tegishli kodni yuboring; men avval **sababini** tushuntiraman.

---

## 9. Progressiv hintlar

Hintlarni **ketma-ket** oching. Avval o'zingiz urinib ko'ring — 20–30 daqiqa qotib qolsangina keyingisini oching.

### A. Entity'lar va relation'lar

<details><summary>Hint 1 — muammo</summary>

Testlar bazaning o'ziga murojaat qiladi: «teacher'siz kurs», «ikkinchi profile», «yozilishi bor kursni o'chirish» — baza ularni **rad etishi** kerak. Faqat maydonlarni yozish yetmaydi; har bir relation'ning **FK qoidasi** (NOT NULL, UNIQUE, onDelete) ham kerak.
</details>
<details><summary>Hint 2 — tushunchalar</summary>

`@OneToOne`, `@OneToMany`, `@ManyToOne`, `@ManyToMany`, `@JoinColumn`, `@JoinTable({ name })`, relation opsiyalari `nullable`, `onDelete`, `cascade`, klass dekoratorlari `@Unique([...])`, `@Check(...)`.
</details>
<details><summary>Hint 3 — yo'nalish</summary>

- Har bir bog'lanish uchun so'rang: FK qaysi jadvalda turadi (**owner side**)? Qaysi tomon "ko'p"?
- 2.2-jadvaldagi har bir qatorni bitta `onDelete` qiymatiga tarjima qiling: «ichki qism» → `CASCADE`, «qimmatli ma'lumot» → `RESTRICT`.
- `TeacherProfile.teacherId` — oddiy `@Column` + `@JoinColumn` **bir xil ustun nomi** bilan: qiymatni `teacherId` orqali ham o'qish/yozish mumkin bo'ladi (testlar shunday ishlatadi).
- OneToOne'ni «bittadan ortiq bo'lmasin» qiladigan narsa — FK ustundagi **UNIQUE**.
- `cascade` faqat `Teacher.profile` va `Course.lessons` uchun kerak (INSERT). Qolganlari uchun kerak emas.
</details>
<details><summary>Hint 4 — qadamlar</summary>

1. `@Entity('jadval_nomi')` — nomlar 2.1-jadvalda.
2. `price` uchun Modul 01 dagi `numeric` + `transformer` yondashuvi.
3. FK ustunlarini aniq e'lon qiling: `@Column({ type: 'uuid' }) courseId: string;` + `@ManyToOne(...) @JoinColumn({ name: 'courseId' })`.
4. `@Check('"price" >= 0')` — ustun nomi qo'shtirnoq ichida; bir klassda bir nechta `@Check` bo'lishi mumkin.
5. Testlar jadvalni `synchronize` bilan yaratadi. Natijani ko'rish uchun vaqtincha `logging: true` qilib `CREATE TABLE`/`ALTER TABLE ... FOREIGN KEY ... ON DELETE ...` satrlarini o'qing.
6. ManyToMany'da `@JoinTable` faqat **bitta** tomonda. `Tag` tomonida relation yozish shart emas.
</details>

### B. Atomik yozuvlar: `registerTeacher`, `createCourse`

<details><summary>Hint 1 — muammo</summary>

«Avval teglarni yarat, keyin kursni yarat» — agar kursni yaratish xato bersa, teglar **bazada qolib ketadi**. Va «avval tekshir, keyin yarat» (check-then-act) parallel so'rovlarda ham ishonchsiz.
</details>
<details><summary>Hint 2 — tushunchalar</summary>

`DataSource.transaction(cb)` va callback'dagi `manager`, `INSERT ... ON CONFLICT DO NOTHING` (TypeORM QB: `.orIgnore()`), `In([...])`, cascade orqali bitta `save`, `QueryFailedError.driverError.code`.
</details>
<details><summary>Hint 3 — yo'nalish</summary>

- Teglar uchun «topish yoki yaratish»: *avval yarat (mavjudini e'tiborsiz qoldir), keyin nom bo'yicha hammasini o'qi* — bu race'siz.
- Kursni darslar bilan **bitta `save`** bilan yozsangiz, cascade hamma narsani bir tranzaksiyada yozadi. Lekin tranzaksiya sizning qo'lingizda bo'lsin: teglar ham shu `manager` orqali.
- Unique buzilishini ushlash: `e instanceof QueryFailedError` va `e.driverError.code === '23505'`. Boshqa xatolarni **qayta tashlang**.
</details>
<details><summary>Hint 4 — qadamlar</summary>

1. `registerTeacher`: `repository.create({ ..., profile: {...} })` + `save` (cascade). Email'ni oldin normallashtiring. `23505` → `ConflictException`.
2. `createCourse`: `ds.transaction(async (m) => { ... })`.
   - teacher'ni `m.exists(Teacher, ...)` bilan tekshiring;
   - teglar: `m.createQueryBuilder().insert().into(Tag).values(...).orIgnore().execute()`, so'ng `m.find(Tag, { where: { name: In(names) } })`;
   - kurs: `m.create(Course, { ..., tags, lessons: [...position: i + 1] })` → `m.save(...)`;
   - oxirida yuklangan holda qaytaring (`relations` + `order`).
3. Xatoni **tranzaksiya ichida** `ConflictException`ga o'giring (tashlansa — rollback avtomatik).
</details>

### C. N+1: `getCourseDetails`, `getStudentEnrollments`

<details><summary>Hint 1 — muammo</summary>

Kurs + o'qituvchi + profile + darslar + teglar + yozilganlar soni. Har birini alohida `findOne` bilan olsangiz 6 ta so'rov. Kurs ro'yxatida bu 6 × N bo'ladi.
</details>
<details><summary>Hint 2 — tushunchalar</summary>

`find({ relations: { teacher: { profile: true }, lessons: true, tags: true }, order: {...} })` (ichma-ich relation + tartib), `count({ where })`, `innerJoinAndSelect`, relation bo'yicha `order`.
</details>
<details><summary>Hint 3 — yo'nalish</summary>

- Bitta `find` ichma-ich relation'larni yuklaydi — bu **ko'pi bilan 1–2 so'rov**. Qolgan hisoblar (`enrollmentCount`) — alohida `count`.
- `getStudentEnrollments`: `Enrollment`dan boshlang → kurs → o'qituvchi'ni `JOIN` qiling. Talabani tekshirish uchun yana 1 so'rov. **Jami 2.**
- Natijani entity'ni emas, `CourseDetails` / `EnrollmentSummary` shakliga **map** qiling (ichki maydonlar tashqariga chiqib ketmasin).
</details>
<details><summary>Hint 4 — qadamlar</summary>

1. `getCourseDetails`: bitta `find` + bitta `count` → 2 so'rov. `null` bo'lsa → `NotFoundException`.
2. `getStudentEnrollments`: talaba mavjudligi (`exists`) → `Enrollment` QB: `innerJoinAndSelect('e.course','c').innerJoinAndSelect('c.teacher','t')`, `orderBy('e.enrolledAt','DESC')`.
3. Test `counter.selects` ni o'lchaydi — `QueryCounter` (`tests/helpers/query-counter.ts`) ni o'qib chiqing.
</details>

### D. `listCourses` — katalog (eng qiyin qism)

<details><summary>Hint 1 — muammo</summary>

Bitta so'rovda kurs + teacher + **teglar** + **darslar soni** + **yozilganlar soni** — hammasini `LEFT JOIN` qilsangiz, qatorlar ko'payib ketadi (3 dars × 2 teg × 2 talaba = 12 qator) va `COUNT(*)` noto'g'ri chiqadi. `INNER JOIN` bo'lsa tegsiz kurs yo'qoladi. Teg bo'yicha filtr esa yuklanayotgan teglarni ham qirqadi.
</details>
<details><summary>Hint 2 — tushunchalar</summary>

Ko'p qiymatli relation'ni **alohida** yuklash (`IN (:...ids)`), `GROUP BY` bilan alohida agregat so'rovlar, `getRawMany`, `Map` bilan JS'da yig'ish, `EXISTS (subquery)` filtri, `leftJoin` vs `innerJoin`.
</details>
<details><summary>Hint 3 — yo'nalish</summary>

Strategiya: **«asosiy ro'yxat + har bir ko'p tomon uchun bittadan ommaviy so'rov»**.
1. Asosiy: kurslar + teacher (bu `ManyToOne`, qator ko'paytirmaydi) — filtr va tartib shu yerda. Teg filtri uchun `EXISTS` subquery: u asosiy so'rovni **ko'paytirmaydi** va yuklanayotgan teglarni **qirqmaydi**.
2. Olingan kurs `id`lari bilan: (a) teglar (kurs-nom juftliklari), (b) `COUNT(*) GROUP BY courseId` darslar, (c) xuddi shunday yozilishlar.
3. JS'da `Map<courseId, ...>` bilan yig'ib chiqing; mavjud bo'lmagan kalit → `0` / `[]`.
Jami: **4 ta so'rov** — kurslar soni qancha bo'lsa ham. `COUNT` natijasi `string` kelishini unutmang.
</details>
<details><summary>Hint 4 — qadamlar</summary>

1. `createQueryBuilder('c').innerJoinAndSelect('c.teacher','t')` (kurs teacher'siz bo'lmaydi — `INNER` xavfsiz).
2. Shartli `andWhere` (`isPublished`, `teacherId`); `EXISTS` uchun `qb.subQuery()` (yoki `andWhere((q) => ...)`) va unda `c2.id = c.id`.
3. `ids` bo'sh bo'lsa — darhol `[]` qaytaring (`IN ()` SQL xato beradi).
4. Teglar: `Course` QB, `innerJoin('c.tags','tg')`, `select('c.id','id').addSelect('tg.name','name')`, `orderBy('tg.name')`.
5. Sonlar: `Lesson`/`Enrollment` QB, `select('x.courseId','id').addSelect('COUNT(*)','n').groupBy('x.courseId')`.
6. `Number(row.n)`.
</details>

### E. `setCourseTags`, `enroll`, `deleteCourse`

<details><summary>Hint 1 — muammo</summary>

M:N to'plamni «almashtirish» — qaysi qatorlarni qo'shish, qaysilarini olib tashlash? Parallel yozilishda ikkita so'rov ikkalasi ham «hali yozilmagan» deb o'ylaydi. `deleteCourse` da «yozilishi bor-yo'qligini» oldindan tekshirish ham race.
</details>
<details><summary>Hint 2 — tushunchalar</summary>

`save()` M:N'da yuklangan massivni **solishtirib** farqini yozadi (relation'ni `relations: { tags: true }` bilan yuklash shart), unique/FK xatolari kodlari, «xatoga tayanish» (EAFP) vs «avval tekshirish» (LBYL).
</details>
<details><summary>Hint 3 — yo'nalish</summary>

- `setCourseTags`: kursni teglari bilan yuklang → `course.tags = yangiTeglar` → `save`. TypeORM farqni o'zi hisoblaydi. Hammasi bitta tranzaksiyada.
- `enroll`: unikal constraint — **haqiqat manbai**. Qaytib kelgan `23505` ni `ConflictException`ga o'giring (bonus test aynan shuni parallel sinaydi).
- `deleteCourse`: bazaning `RESTRICT`i xato beradi (`23503`) — uni ushlang. Oldindan `count` tekshiruvi ixtiyoriy va ishonchsiz.
</details>
<details><summary>Hint 4 — qadamlar</summary>

1. `setCourseTags`: `findOne({ relations: { tags: true } })` → yo'q bo'lsa 404 → teglarni upsert qiling (B-bo'limdagi usul) → `course.tags = ...` → `save` → nomlarni sort qilib qaytaring.
2. `enroll`: mavjudlik va `isPublished` tekshiruvlari → `save` → `23505` ushlash.
3. `deleteCourse`: `delete(id)` → `affected === 0` bo'lsa 404; `23503` → 409.
</details>

### F. Controller, DTO, Module

<details><summary>Hint 1 — muammo</summary>

Query'dan hamma narsa **string**: `includeUnpublished=false` → `"false"`. Ichma-ich DTO (`lessons[]`) validatsiyasi ham alohida e'lon qilinishi kerak.
</details>
<details><summary>Hint 2 — tushunchalar</summary>

`class-validator` (`@IsEmail`, `@IsUUID`, `@IsArray`, `@IsString({ each: true })`, `@ValidateNested({ each: true })`), `@Type(() => LessonDto)`, `@Transform`, `ParseUUIDPipe`, `@HttpCode(...)`.
</details>
<details><summary>Hint 3 — yo'nalish</summary>

⚠️ Modul 01 dagi tuzoq: `@Type(() => Boolean)` `"false"` ni `true` ga aylantiradi. `includeUnpublished` uchun `@Transform` bilan o'zingiz o'giring.
Ichki DTO'da `@ValidateNested` **va** `@Type` ikkalasi kerak — birisi bo'lmasa ichki obyekt tekshirilmaydi.
`POST` ning standart statusi 201; `publish` va `PUT tags` uchun 200 kerak, `DELETE` uchun 204.
</details>
<details><summary>Hint 4 — qadamlar</summary>

1. DTO'lar: `CreateTeacherDto`, `CreateStudentDto`, `CreateCourseDto` (+ `LessonDto`), `SetTagsDto`, `EnrollDto`, `ListCoursesQuery`.
2. Controller metodlari faqat service'ni chaqiradi.
3. `CatalogModule`: `imports: [TypeOrmModule.forFeature([...7 ta entity])]`, `controllers`, `providers`, `exports`.
</details>

---

## 10. Qo'shimcha vazifalar (ixtiyoriy)

`npm run test:m02:bonus`:

1. **Parallel yozilish.** 8 ta bir vaqtda bir xil `enroll` — bittasi o'tadi, qolganlari `ConflictException` (500 emas).
   Va 8 ta parallel bir xil `code` bilan `createCourse` — bittasi o'tadi, teg ham dublikat bo'lmaydi.
   *Savol: nega «avval `exists`, keyin `insert`» bu yerda yetarli emas?*
2. **Self-referencing M:N: prerequisites.** `Course.prerequisites` (join jadval `course_prerequisites`), `addPrerequisite` — o'zini o'ziga (`BadRequest`), noma'lum kurs (`NotFound`), **sikl** (`A→B→A` yoki `A→B→C→A` — `Conflict`), takror qo'shish — xato emas.
   *Maslahat: sikl bazaning o'zi tomonidan to'xtatilmaydi — `A` dan boshlab prerequisite'lar bo'ylab yuring va `courseId`ga duch kelasizmi, tekshiring (DFS/BFS).*

Yana (testsiz, o'zingiz uchun):

3. `ON DELETE SET NULL`: `Course.teacherId` ni `nullable` qilib, «teacher ketsa kurs `teacherId = NULL` bo'lib qolsin» variantini sinab ko'ring. Qaysi biznes talabda bu `RESTRICT`dan yaxshi?
4. Entity'lardagi `synchronize` o'rniga **migratsiya** yozing: `typeorm migration:generate` bilan sxemani chiqarib, SQL'ni o'qing. Nega production'da `synchronize: true` xavfli?
5. `EXPLAIN ANALYZE` bilan `listCourses` dagi `EXISTS` so'rovini ko'ring. `course_tags` bo'yicha indeks bormi? FK ustunlarida PostgreSQL **avtomatik** indeks yaratadimi? (Javob: yo'q — faqat PK/UNIQUE uchun. Modul 22 da.)

---

## 11. Topshirish tartibi

1. `npm run test:m02` — chiqishini (yashil bo'lsa) menga yuboring.
2. Kodingiz (yoki GitHub/diff) — review uchun.
3. Men tekshiraman va `PROGRESS.md` ni yangilayman. **Faqat shundan keyin** Modul 03 (Pagination va Advanced Query Building) boshlanadi.

Omad! 💪
