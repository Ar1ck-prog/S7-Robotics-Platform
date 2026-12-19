import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import sharp from 'sharp';
import { env } from './env';
import { db, download, uploadBuffer, uploadFile } from './infra';

export interface ConversionJob {
  materialId: string;
  /** keep in sync with apps/api/src/queue/queues.ts */
  table?: 'materials' | 'class_files';
  sourceKey: string;
  mimeType: string;
  kind: 'document' | 'image' | 'video';
}

const MAX_WIDTH = 1920;

function run(bin: string, args: string[], timeoutMs: number, cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d.toString()).slice(-2000)));
    const t = setTimeout(() => {
      p.kill('SIGKILL');
      reject(new Error(`${bin}: превышено время обработки`));
    }, timeoutMs);
    p.on('error', (e) => {
      clearTimeout(t);
      reject(new Error((e as NodeJS.ErrnoException).code === 'ENOENT' ? `${bin} не установлен на сервере обработки` : e.message));
    });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) resolve();
      else reject(new Error(`${bin} завершился с кодом ${code}: ${err.trim().split('\n').slice(-3).join(' ')}`));
    });
  });
}

const toWebp = (input: string | Buffer) =>
  sharp(input, { limitInputPixels: 268_402_689 })
    .rotate()
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .webp({ quality: 85 })
    .toBuffer();

/** Converts one uploaded material into pages (document/image) or HLS (video) and updates its row. */
export async function convert(job: ConversionJob) {
  // whitelisted: the name goes into SQL
  const table = job.table === 'class_files' ? 'class_files' : 'materials';
  const prefix = `${job.sourceKey.replace(/\/[^/]+$/, '')}/out`;
  const dir = await mkdtemp(join(tmpdir(), 's7-conv-'));
  await db.query(`UPDATE ${table} SET status = 'processing', error = NULL, updated_at = now() WHERE id = $1`, [job.materialId]);
  try {
    const src = join(dir, `src${extname(job.sourceKey).toLowerCase()}`);
    await download(job.sourceKey, src);
    let pages = 0;

    if (job.kind === 'image') {
      await uploadBuffer(`${prefix}/p/1.webp`, await toWebp(src), 'image/webp');
      pages = 1;
    } else if (job.kind === 'document') {
      let pdf = src;
      if (extname(src) !== '.pdf') {
        // isolated LibreOffice profile per job → safe to run several conversions in parallel
        await run(
          env.SOFFICE_BIN,
          [`-env:UserInstallation=file://${dir.replace(/\\/g, '/')}/lo`, '--headless', '--convert-to', 'pdf', '--outdir', dir, src],
          240_000,
        );
        pdf = join(dir, 'src.pdf');
      }
      await run(env.PDFTOPPM_BIN, ['-r', String(env.PAGE_DPI), '-png', pdf, join(dir, 'page')], 300_000);
      const files = (await readdir(dir)).filter((f) => /^page-\d+\.png$/.test(f)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
      if (!files.length) throw new Error('В документе не найдено страниц');
      for (const [i, f] of files.entries()) {
        await uploadBuffer(`${prefix}/p/${i + 1}.webp`, await toWebp(join(dir, f)), 'image/webp');
      }
      pages = files.length;
    } else {
      const out = join(dir, 'hls');
      await import('node:fs/promises').then((fs) => fs.mkdir(out));
      await run(
        env.FFMPEG_BIN,
        [
          '-y',
          '-i',
          src,
          '-vf',
          "scale='min(1280,iw)':-2",
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '24',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-hls_time',
          '6',
          '-hls_playlist_type',
          'vod',
          '-hls_segment_filename',
          join(out, 'seg_%04d.ts'),
          join(out, 'index.m3u8'),
        ],
        3_600_000,
      );
      for (const f of await readdir(out)) {
        await uploadFile(`${prefix}/hls/${f}`, join(out, f), f.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t');
      }
    }

    await db.query(`UPDATE ${table} SET status = 'ready', pages = $2, output_prefix = $3, error = NULL, updated_at = now() WHERE id = $1`, [
      job.materialId,
      pages,
      prefix,
    ]);
    return { pages };
  } catch (e) {
    await db.query(`UPDATE ${table} SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`, [
      job.materialId,
      (e as Error).message.slice(0, 1000),
    ]);
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
