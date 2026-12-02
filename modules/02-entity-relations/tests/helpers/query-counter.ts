import { Logger } from 'typeorm';

/**
 * TypeORM Logger: bazaga ketgan so'rovlarni sanaydi.
 * N+1 muammosini ushlash uchun: "ro'yxat 25 ta elementli bo'lsa ham SELECT soni o'smasligi kerak".
 */
export class QueryCounter implements Logger {
  queries: string[] = [];

  logQuery(query: string): void {
    this.queries.push(query);
  }
  logQueryError(): void {}
  logQuerySlow(): void {}
  logSchemaBuild(): void {}
  logMigration(): void {}
  log(): void {}

  reset(): void {
    this.queries = [];
  }

  /** Faqat SELECT so'rovlar soni (START TRANSACTION, INSERT va h.k. hisobga olinmaydi). */
  get selects(): number {
    return this.queries.filter((q) => /^\s*SELECT/i.test(q)).length;
  }
}
