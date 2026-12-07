import { DataSource } from 'typeorm';

/** Fresh schema for every e2e run: drop everything, run all migrations. */
export default async function globalSetup() {
  require('./env-setup');
  const { buildDataSourceOptions } = require('../src/database/data-source');
  const ds = new DataSource({ ...buildDataSourceOptions(process.env.DATABASE_URL), logging: false });
  await ds.initialize();
  await ds.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await ds.runMigrations();
  await ds.destroy();
}
