import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { loadEnv } from '../config/env';

/**
 * Single adapter for every S3-compatible backend: MinIO (local / own server)
 * or Supabase Storage via its S3 protocol endpoint. Configured by STORAGE_* env only.
 * The bucket is private: files are never exposed by public URL, the API streams them.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly log = new Logger(StorageService.name);
  private readonly env = loadEnv();
  readonly bucket = this.env.STORAGE_BUCKET;
  readonly client = new S3Client({
    endpoint: this.env.STORAGE_ENDPOINT,
    region: this.env.STORAGE_REGION,
    forcePathStyle: this.env.STORAGE_FORCE_PATH_STYLE,
    credentials: { accessKeyId: this.env.STORAGE_ACCESS_KEY, secretAccessKey: this.env.STORAGE_SECRET_KEY },
  });

  onModuleInit() {
    // Do not block app start: storage may come up a few seconds later.
    void this.ensureBucket();
  }

  /** Creates the private bucket if missing (MinIO). On Supabase create the bucket in the dashboard. */
  async ensureBucket(attempts = 10) {
    for (let i = 1; i <= attempts; i++) {
      try {
        await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
        return true;
      } catch (e) {
        const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
        if (status === 404) {
          try {
            await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
            this.log.log(`Created private bucket "${this.bucket}"`);
            return true;
          } catch (ce) {
            this.log.warn(`Cannot create bucket: ${(ce as Error).message}`);
            return false;
          }
        }
        if (i === attempts) {
          this.log.warn(`Storage not reachable (${(e as Error).message}). File features will fail until it is up.`);
          return false;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    return false;
  }

  async put(key: string, body: Buffer | Readable, contentType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
    return key;
  }

  /** Streams a local file (multer disk upload) to storage without loading it into memory. */
  async putFile(key: string, path: string, contentType: string) {
    const { size } = await stat(path);
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: createReadStream(path), ContentLength: size, ContentType: contentType }),
    );
    return key;
  }

  async getObject(key: string): Promise<{ body: Readable; size?: number; contentType?: string }> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return { body: res.Body as Readable, size: res.ContentLength, contentType: res.ContentType };
    } catch (e) {
      if ((e as { name?: string }).name === 'NoSuchKey') throw new NotFoundException('Файл не найден');
      throw e;
    }
  }

  async deletePrefix(prefix: string) {
    let token: string | undefined;
    do {
      const res = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      await Promise.all((res.Contents ?? []).map((o) => (o.Key ? this.delete(o.Key) : undefined)));
      token = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (token);
  }

  async getBuffer(key: string): Promise<Buffer> {
    const stream = await this.getStream(key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
    return Buffer.concat(chunks);
  }

  async getStream(key: string): Promise<Readable> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return res.Body as Readable;
    } catch (e) {
      if ((e as { name?: string }).name === 'NoSuchKey') throw new NotFoundException('Файл не найден');
      throw e;
    }
  }

  async exists(key: string) {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch {
      return false;
    }
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key })).catch(() => undefined);
  }
}
