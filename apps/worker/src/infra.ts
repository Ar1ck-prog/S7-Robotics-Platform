import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Pool } from 'pg';
import { env } from './env';

export const db = new Pool({ connectionString: env.DATABASE_URL, ssl: env.DATABASE_SSL ? { rejectUnauthorized: false } : undefined, max: 4 });

export const s3 = new S3Client({
  endpoint: env.STORAGE_ENDPOINT,
  region: env.STORAGE_REGION,
  forcePathStyle: env.STORAGE_FORCE_PATH_STYLE,
  credentials: { accessKeyId: env.STORAGE_ACCESS_KEY, secretAccessKey: env.STORAGE_SECRET_KEY },
});

export async function download(key: string, to: string) {
  const res = await s3.send(new GetObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: key }));
  await pipeline(res.Body as Readable, createWriteStream(to));
}

export async function uploadFile(key: string, path: string, contentType: string) {
  const { size } = await stat(path);
  await s3.send(new PutObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: key, Body: createReadStream(path), ContentLength: size, ContentType: contentType }));
}

export async function uploadBuffer(key: string, body: Buffer, contentType: string) {
  await s3.send(new PutObjectCommand({ Bucket: env.STORAGE_BUCKET, Key: key, Body: body, ContentType: contentType }));
}
