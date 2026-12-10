import type { Logger, QueryRunner } from 'typeorm';

/**
 * TypeORM's default error logger prints a failed SQL statement and its
 * parameters. Those parameters often contain phone numbers, names, or tokens,
 * so database failures must be logged without either value.
 */
export class SafeTypeOrmLogger implements Logger {
  logQuery(_query: string, _parameters?: unknown[], _queryRunner?: QueryRunner): void {}

  logQueryError(error: string | Error, _query: string, _parameters?: unknown[], _queryRunner?: QueryRunner): void {
    const code = error instanceof Error && typeof (error as Error & { code?: unknown }).code === 'string'
      ? (error as Error & { code: string }).code
      : undefined;
    const suffix = code && /^[A-Za-z0-9_]{1,16}$/.test(code) ? ` (${code})` : '';
    console.error(`[Database] query failed${suffix}`);
  }

  logQuerySlow(time: number, _query: string, _parameters?: unknown[], _queryRunner?: QueryRunner): void {
    console.warn(`[Database] slow query (${Math.round(time)} ms)`);
  }

  logSchemaBuild(_message: string, _queryRunner?: QueryRunner): void {
    console.log('[Database] schema operation');
  }

  logMigration(_message: string, _queryRunner?: QueryRunner): void {
    console.log('[Database] migration operation');
  }

  log(level: 'log' | 'info' | 'warn', _message: unknown, _queryRunner?: QueryRunner): void {
    if (level === 'warn') console.warn('[Database] TypeORM warning');
  }
}
