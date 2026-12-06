import 'reflect-metadata';
import { DataSource, DataSourceOptions } from 'typeorm';
import { loadEnv } from '../config/env';
import { SnakeNamingStrategy } from './snake-naming.strategy';

/**
 * One builder for the Nest app, the TypeORM CLI (migrations) and the seed script.
 * Plain PostgreSQL only — works with docker Postgres and Supabase Postgres alike.
 */
export function buildDataSourceOptions(databaseUrl?: string): DataSourceOptions {
  const env = loadEnv();
  return {
    type: 'postgres',
    url: databaseUrl ?? env.DATABASE_URL,
    ssl: env.DATABASE_SSL ? { rejectUnauthorized: false } : false,
    entities: [`${__dirname}/../**/*.entity.{ts,js}`],
    migrations: [`${__dirname}/migrations/*.{ts,js}`],
    migrationsTableName: 'typeorm_migrations',
    namingStrategy: new SnakeNamingStrategy(),
    // gen_random_uuid() is built into PostgreSQL 13+ (and Supabase) — no extension needed
    uuidExtension: 'pgcrypto',
    installExtensions: false,
    synchronize: false,
    logging: env.NODE_ENV === 'development' ? ['error', 'warn', 'migration'] : ['error'],
    extra: { max: 10 },
  };
}

export default new DataSource(buildDataSourceOptions());
