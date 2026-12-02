# Modul 02 — Entity Relations va DB Modeling

> **Bu modulda:** jadvallar orasidagi bog'lanishlarni (OneToOne / OneToMany / ManyToOne / ManyToMany) to'g'ri modellashni,
> bazaning o'zini constraint'lar bilan himoyalashni, `cascade` va `onDelete` farqini, relation'larni yuklash strategiyalarini
> va **N+1 muammosi**ni o'rganasiz.

**Prerequisite:** [Modul 01](../01-repository-pattern/README.md) (Repository, Query Builder), asosiy SQL (`JOIN`, `GROUP BY`).
**Keyin:** [`assignment.md`](assignment.md) — amaliy topshiriq (testlar `tests/` da tayyor).

Bu hujjatdagi misollar **Blog (Author / Post / Comment / Tag)** domeni bilan. Topshiriq esa **o'quv markazi** domenida — misollarni nusxalab yechim yozib bo'lmaydi.

---

## 1. Oddiy tushuntirish

Relatsion bazada ma'lumot **jadvallarga** bo'lingan, jadvallar esa bir-biriga **havola (Foreign Key)** orqali bog'lanadi.

- Post jadvalida muallifning **butun ma'lumoti** takrorlanmaydi — faqat `authorId` (havola) turadi.
- Muallif o'zgarsa, bir joyda o'zgaradi.

**ORM relation** — bu havolani kodda *obyektlar orasidagi bog'lanish* sifatida ko'rsatish: `post.author.name`.
Lekin esda tuting: bazada obyekt yo'q, faqat **ustun + FK + constraint**. Relation — qulaylik; haqiqat — baza sxemasi.

## 2. Hayotiy analogiya

**Kutubxona kartotekasi.**

- Har bir kitob kartochkasida muallifning *to'liq tarjimai holi* yozilmaydi — faqat "Muallif № 17" deb yoziladi (FK).
- Muallif kartochkasi alohida javonda (alohida jadval).
- «Muallif № 17 ni yo'q qilsak, uning kitoblari-chi?» — bu **onDelete** savoli: kitoblar ham yo'qoladimi (CASCADE),
  yoki «avval kitoblarni olib tashlang» deb to'xtatamizmi (RESTRICT)?
- «Kitobni janrlar bo'yicha belgilash»: bitta kitob ko'p janrga, bitta janr ko'p kitobga tegishli → alohida **bog'lovchi varaq** kerak (ManyToMany).

## 3. Nima uchun kerak?

Relation'siz yoki noto'g'ri modellashda:

1. **Ma'lumot takrorlanadi** → bir joyda yangilab, boshqasini unutasiz (anomaliya).
2. **Yetim yozuvlar** (orphan): muallifi yo'q postlar. FK bo'lmasa baza buni to'xtata olmaydi.
3. **Noto'g'ri nom/qoida faqat kodda** — boshqa servis, skript yoki `psql` orqali kirgan odam uni buzadi.
4. **N+1 so'rovlar:** 100 ta postning mualliflarini yuklash uchun 101 ta so'rov → sekin API.

## 4. Qanday muammolarni hal qiladi?

| Muammo | Yechim |
|--------|--------|
| Bog'liq ma'lumotni qayerda saqlash? | To'g'ri relation turi + FK ustun |
| Yetim yozuvlar | `NOT NULL` FK + `onDelete` strategiyasi |
| Takroriy bog'lanish (bir talaba bir kursga 2 marta) | Composite `UNIQUE` constraint |
| Noto'g'ri qiymat (manfiy narx, 150% progress) | `CHECK` constraint |
| N+1 | `relations` / `JOIN` / `IN (...)` bilan **ommaviy** yuklash |
| Bog'lanishning o'zida ma'lumot (qachon yozildi, progress) | M:N o'rniga **explicit join entity** |

---

## 5. Relation turlari

### 5.1 ManyToOne / OneToMany (eng ko'p uchraydi)

Ko'p `Post` — bitta `Author`ga tegishli.

```ts
@Entity('authors')
export class Author {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() name: string;

  @OneToMany(() => Post, (post) => post.author)   // inverse tomon: ustun YARATMAYDI
  posts: Post[];
}

@Entity('posts')
export class Post {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column() title: string;

  @Column({ type: 'uuid' })                       // FK qiymatini to'g'ridan-to'g'ri ishlatish uchun
  authorId: string;

  @ManyToOne(() => Author, (a) => a.posts, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'authorId' })               // FK ustun aynan shu yerda (owner side)
  author: Author;
}
```

**Qoida:** FK ustun **har doim "ko'p" tomonda** (`posts.authorId`). `ManyToOne` — *owner side* (ustun shunda), `OneToMany` — *inverse side* (faqat o'qish qulayligi uchun, bazada hech narsa qo'shmaydi).

### 5.2 OneToOne

`Author` ↔ `AuthorProfile` (bio, avatar). Ma'lumot ikki jadvalga bo'linadi: kam ishlatiladigan/katta maydonlar alohida.

```ts
@Entity('author_profiles')
export class AuthorProfile {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'text', nullable: true }) bio: string | null;

  @Column({ type: 'uuid', unique: true })         // UNIQUE — "bittadan ortiq bo'lmasin" ni baza kafolatlaydi
  authorId: string;

  @OneToOne(() => Author, (a) => a.profile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'authorId' })               // OneToOne'da @JoinColumn MAJBURIY — FK qaysi tomonda ekanini aytadi
  author: Author;
}
```

> **Eng ko'p xato:** `@JoinColumn`ni noto'g'ri tomonga qo'yish. FK **bog'liqligi "ikkinchi darajali" bo'lgan** jadvalda turadi
> (profile Author'siz yashamaydi → FK profile'da).
> Va OneToOne ≠ ManyToOne: FK ustunda `UNIQUE` bo'lmasa, bazada aslida "ko'pga bir" bo'lib qoladi.

### 5.3 ManyToMany

`Post` ↔ `Tag`: post ko'p tegga, teg ko'p postga ega. SQL'da to'g'ridan-to'g'ri ifodalab bo'lmaydi — **bog'lovchi (join) jadval** kerak.

```ts
@Entity('posts')
export class Post {
  // ...
  @ManyToMany(() => Tag)
  @JoinTable({ name: 'post_tags' })               // join jadval FAQAT bitta tomonda e'lon qilinadi
  tags: Tag[];
}
```

Natija: `post_tags(postsId, tagsId)` — ikkala ustun FK, ikkalasi birgalikda PK. TypeORM join jadval FK'larini **`ON DELETE CASCADE`** qilib yaratadi:
post yoki teg o'chsa, faqat bog'lanish qatori o'chadi (ikkinchi tomon qoladi).

### 5.4 ManyToMany + qo'shimcha ma'lumot = alohida entity

«Talaba kursga yozildi» — bu faqat bog'lanish emas: **qachon**, **progress** nechchi? `@ManyToMany` ichiga qo'shimcha ustun qo'yib bo'lmaydi.
Yechim: bog'lanishning o'zini **entity** qiling va ikkita `ManyToOne` bilan bog'lang.

```ts
@Entity('likes')
@Unique(['userId', 'postId'])                      // bir user bir postga bir marta like bosadi
export class Like {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'uuid' }) postId: string;
  @CreateDateColumn() likedAt: Date;               // <-- bog'lanishning o'z ma'lumoti

  @ManyToOne(() => User, (u) => u.likes, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'userId' }) user: User;
  @ManyToOne(() => Post, (p) => p.likes, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'postId' }) post: Post;
}
```

> **Qoida:** bog'lanishning *o'z atributi* bor → explicit entity. Yo'q (faqat «bog'liq») → `@ManyToMany` + `@JoinTable`.

### 5.5 Self-referencing

Entity o'ziga havola qilishi mumkin: `Comment.parent` (javob), `Category.parent` (daraxt), kursning «oldindan talab qilinadigan kurslari». Texnik jihatdan oddiy `ManyToOne`/`ManyToMany`, lekin **sikl**ga (A→B→A) qarshi himoya endi sizning mas'uliyatingiz.

---

## 6. Ichki mexanizm

### 6.1 Owner side va inverse side

Har bir ikki tomonlama relation'da **bitta** tomon "egasi" (FK shu yerda). Ikkinchisi — faqat `(x) => x.field` orqali bog'langan «ko'zgu».

| Tur | Owner side | FK qayerda |
|-----|------------|------------|
| ManyToOne ↔ OneToMany | `ManyToOne` | "ko'p" jadvalida |
| OneToOne | `@JoinColumn` turgan tomon | o'sha jadvalda |
| ManyToMany | `@JoinTable` turgan tomon | alohida join jadvalda |

Saqlashda TypeORM **faqat owner side**ni hisobga oladi. `author.posts.push(post)` qilib `save(author)` desangiz FK yozilmaydi (cascade bo'lmasa) — `post.author` yoki `post.authorId` kerak.

### 6.2 `cascade` va `onDelete` — ikki XIL narsa!

Bu eng ko'p aralashtiriladigan joy.

| | `cascade` | `onDelete` |
|---|-----------|-----------|
| Kim bajaradi | **TypeORM** (JS tomonda) | **PostgreSQL** (FK constraint) |
| Qachon | `save()` / `remove()` chaqirilganda | har qanday `DELETE` (SQL, QB, `delete()`, `psql`) |
| Nima qiladi | bog'liq obyektlarni ham **insert/update/remove** qiladi | bog'liq **qatorlar**ni o'chiradi / to'xtatadi / `NULL` qiladi |
| Ishonchlilik | faqat shu ORM yo'li orqali | **har doim** |

```ts
@OneToMany(() => Post, (p) => p.author, { cascade: ['insert'] })   // author bilan postlarni birga INSERT
posts: Post[];                                                       // (ORM darajasi)

@ManyToOne(() => Author, (a) => a.posts, { onDelete: 'CASCADE' })  // author o'chsa postlar bazada o'chadi
author: Author;                                                      // (DB darajasi)
```

`onDelete` variantlari:

| Variant | Ma'nosi | Qachon |
|---------|---------|--------|
| `CASCADE` | Ota o'chsa, bola ham o'chadi | **Egalik** bog'lanishi: post → komment, kurs → dars |
| `RESTRICT` / `NO ACTION` | Bolasi bor otani o'chirib bo'lmaydi (xato `23503`) | **Qimmatli** ma'lumot: to'lovi bor mijoz, talabasi bor kurs |
| `SET NULL` | Bola qoladi, havola `NULL` bo'ladi (ustun `nullable` bo'lishi shart) | «Ixtiyoriy» bog'lanish: komment muallifi o'chsa ham komment qolsin |

> **Tavsiya:** `cascade: true` (hammasi) ni odat qilmang — `remove` ham cascade bo'ladi va tasodifan ko'p narsa o'chib ketadi. Faqat kerakligini yozing: `['insert']`.
> **Qimmatli ma'lumot uchun CASCADE ishlatmang.**

### 6.3 Relation'larni yuklash — to'rt usul

Standart holda relation **yuklanmaydi** (`post.author === undefined`).

| Usul | SQL | Qachon |
|------|-----|--------|
| `find({ relations: { author: true } })` | `LEFT JOIN` (yoki bir nechta so'rov) | Oddiy hollar |
| `createQueryBuilder().leftJoinAndSelect(...)` | `LEFT JOIN` | Filtr/tartib/agregat kerak bo'lganda |
| Alohida so'rov + `IN (:...ids)` | 2 ta so'rov | Ko'p `OneToMany` bo'lganda (join ko'payib ketmasligi uchun) |
| `eager: true` | har `find` da avtomatik | ⚠️ **Odatda yomon** — hamma joyda kerak bo'lmasa ham yuklaydi, QB'da ishlamaydi |
| `lazy` (Promise) | birinchi murojaatda | ⚠️ Yashirin so'rovlar, N+1 ni yashiradi. Tavsiya etilmaydi |

### 6.4 N+1 muammosi

```ts
const posts = await postRepo.find();                  // 1 ta so'rov
for (const p of posts) {
  p.author = await authorRepo.findOneBy({ id: p.authorId });   // +N ta so'rov  ← N+1
}
```

100 post = 101 so'rov. Har biri alohida tarmoq «safari» (round-trip). Kod kichik ma'lumotda tez ishlaydi, productionda sekin.

**Yechimlar:**

```ts
// 1) JOIN — bitta so'rov
postRepo.find({ relations: { author: true } });

// 2) Ommaviy IN — "ko'p" tomon uchun
const posts = await postRepo.find();
const ids = posts.map((p) => p.id);
const comments = await commentRepo.find({ where: { postId: In(ids) } });   // +1 so'rov, N emas
// keyin Map bilan JS'da guruhlang

// 3) Agregat — faqat son kerak bo'lsa, butun qatorlarni yuklamang
commentRepo.createQueryBuilder('c')
  .select('c.postId', 'postId').addSelect('COUNT(*)', 'n')
  .where('c.postId IN (:...ids)', { ids }).groupBy('c.postId').getRawMany();
```

**Qanday aniqlash:** SQL log (`logging: true`) yoki so'rovlarni sanash. Qoida: **so'rovlar soni ma'lumot hajmiga bog'liq bo'lmasin** (siz bu modulda aynan shuni testlar bilan tekshirasiz).

---

## 7. Keng tarqalgan xatolar (va tuzoqlar)

1. **`cascade` ≠ `onDelete`.** `cascade: ['remove']` yozib, DB tomonda hech narsa qo'ymaslik → `psql` orqali o'chirsangiz yetim yozuv qoladi.
2. **FK ustun `nullable` (standart!).** `@ManyToOne` standart holda `nullable: true`. «Postning muallifi bo'lishi shart» bo'lsa `nullable: false` deb yozing.
3. **`@JoinColumn` yo'q / noto'g'ri tomonda** (OneToOne).
4. **OneToOne'da `UNIQUE` yo'qligi** → bir muallifga 2 ta profile kirib ketadi.
5. **JOIN ko'paytirishi (row multiplication).** Post → 3 komment × 2 teg ni ikkalasini `LEFT JOIN` qilsangiz — 6 qator. `COUNT(*)` endi 6 chiqadi, 3 emas.
   Agregatni **alohida so'rovda** (yoki `COUNT(DISTINCT ...)`, subquery) hisoblang.
6. **`INNER JOIN` bilan ro'yxat «yo'qolishi».** Kommentsiz post `INNER JOIN comments` da chiqib ketadi. Ixtiyoriy relation → `LEFT JOIN`.
7. **Filtr yuklanayotgan relation'ni ham qirqadi.** `leftJoinAndSelect('p.tags','t').where('t.name = :n')` → postlar topiladi, lekin `post.tags` faqat mos kelgan tegni o'z ichiga oladi (boshqa teglar yo'qoladi). Filtr uchun `EXISTS` subquery yoki alohida alias ishlating.
8. **`take`/`skip` + `OneToMany` join** → TypeORM qatorlarni emas, *ildiz entity*larni sahifalash uchun ikki bosqichli so'rov qiladi; ko'p qiymatli joinlarda kutilmagan natija beradi. (Modul 03 da chuqur.)
9. **`eager: true` ni hamma joyda ishlatish** → har so'rovda keraksiz JOIN.
10. **Ketma-ket `save` o'rniga bitta tranzaksiya yo'qligi.** Author → Profile → Post'larni 3 ta alohida `save` bilan yozsangiz, o'rtada xato bo'lsa yarim-yorti ma'lumot qoladi. Bog'liq yozuvlar bitta tranzaksiyada (yoki cascade orqali bitta `save`da).
11. **Sikl.** O'ziga havola qiluvchi relation'da (`A→B→A`) baza buni o'zi to'xtatmaydi — qoida service'da.
12. **Production'da `synchronize: true`.** Sxemani avtomatik o'zgartiradi, ma'lumotni yo'qotishi mumkin. Testda qulay; production'da **migratsiya** (`typeorm migration:generate`) ishlatiladi. (Modul 30 da.)

## 8. Qisqa xulosa

- FK — **"ko'p" tomonda**; `@JoinColumn` o'sha tomonda.
- OneToOne = FK + **UNIQUE**.
- ManyToMany = join jadval; bog'lanishning o'z ma'lumoti bor → **explicit entity**.
- `cascade` (ORM) ≠ `onDelete` (baza). Himoya uchun **bazaga** tayaning.
- Qoidalarni (`UNIQUE`, `CHECK`, `NOT NULL`, FK) **bazada** ifodalang — kod buzilishi mumkin, constraint buzilmaydi.
- Relation'ni **ommaviy** yuklang; so'rovlar soni ma'lumot hajmiga bog'liq bo'lmasin.
- Join'da qator ko'payishini va filtr relation'ni qirqishini unutmang.

## 9. O'zingizni tekshiring

1. Nega FK "ko'p" tomonda turadi? Aksincha bo'lsa nima bo'lardi?
2. `cascade: ['remove']` bilan `onDelete: 'CASCADE'` orasida nima farq? `psql` da `DELETE FROM authors` desangiz qaysi biri ishlaydi?
3. Qachon `CASCADE`, qachon `RESTRICT`, qachon `SET NULL`?
4. `Order` ↔ `Product` bog'lanishida har bir qatorda **miqdor** va **o'sha paytdagi narx** saqlanadi. `@ManyToMany` yetadimi?
5. Post ro'yxatida har bir postning mualliflar nomi, teglari va komment soni kerak. Eng kamida nechta SQL so'rov bilan va qanday qilasiz?
6. `LEFT JOIN comments` va `LEFT JOIN tags` ni birga qilib `COUNT(c.id)` olsangiz nega son noto'g'ri chiqadi?

Tayyor bo'lsangiz — [`assignment.md`](assignment.md).
