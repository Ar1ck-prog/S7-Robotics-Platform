import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap-app';
import { loadEnv } from './config/env';

async function bootstrap() {
  const env = loadEnv();
  process.env.TZ = env.TZ;
  const app = await NestFactory.create(AppModule, { bufferLogs: false, rawBody: true });
  configureApp(app);
  await app.listen(env.PORT, '0.0.0.0');
  Logger.log(`API on :${env.PORT} — docs at /api/docs`, 'Bootstrap');
}

bootstrap();
