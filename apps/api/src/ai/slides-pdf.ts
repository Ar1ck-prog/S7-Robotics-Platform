import PDFDocument from 'pdfkit';
import { pdfFonts } from '../finance/contract-pdf';
import type { Slides } from './ai.schemas';

const W = 960;
const H = 540;
const BRAND = '#1E9BE6';
const INK = '#0b2a44';
const MUTED = '#64748b';

/** Accent per slide kind: children read the colour before the words. */
const KIND: Record<Slides['slides'][number]['kind'], { color: string; label: string }> = {
  info: { color: BRAND, label: 'Узнаём' },
  question: { color: '#8B5CF6', label: 'Вопрос' },
  task: { color: '#22A06B', label: 'Задание' },
  game: { color: '#F59E0B', label: 'Игра' },
  summary: { color: '#0EA5E9', label: 'Итог' },
};

export interface SlidesMeta {
  centerName: string;
  course: string;
  lessonNumber: number;
}

/**
 * Renders an AI slide deck to a 16:9 PDF. It is uploaded as a lesson material, so the usual pipeline
 * turns it into protected pages with the personal watermark — the same as a presentation made by hand.
 */
export function renderSlidesPdf(deck: Slides, meta: SlidesMeta): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [W, H], margin: 0, autoFirstPage: false, info: { Title: deck.title, Author: meta.centerName } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const f = pdfFonts();
    doc.registerFont('body', f.regular);
    doc.registerFont('bold', f.bold);
    const total = deck.slides.length + 1;

    // title slide
    doc.addPage();
    doc.rect(0, 0, W, H).fill(BRAND);
    doc
      .circle(W - 120, 90, 220)
      .fillOpacity(0.12)
      .fill('#ffffff')
      .fillOpacity(1);
    doc
      .circle(80, H + 40, 180)
      .fillOpacity(0.1)
      .fill('#ffffff')
      .fillOpacity(1);
    doc.font('bold').fontSize(20).fillColor('#ffffff').text(meta.centerName, 56, 48);
    doc.font('body').fontSize(16).fillColor('#e0f2fe').text(`${meta.course} · урок ${meta.lessonNumber}`, 56, 78);
    doc
      .font('bold')
      .fontSize(48)
      .fillColor('#ffffff')
      .text(deck.title, 56, 190, { width: W - 112, lineGap: 4 });
    doc
      .font('body')
      .fontSize(22)
      .fillColor('#e0f2fe')
      .text(deck.subtitle, 56, doc.y + 18, { width: W - 112 });

    deck.slides.forEach((s, i) => {
      const k = KIND[s.kind] ?? KIND.info;
      doc.addPage();
      doc.rect(0, 0, W, H).fill('#ffffff');
      doc.rect(0, 0, 14, H).fill(k.color);
      // header: kind chip + centre name
      doc.roundedRect(56, 40, doc.font('bold').fontSize(13).widthOfString(k.label) + 28, 28, 14).fill(k.color);
      doc.fillColor('#ffffff').text(k.label, 70, 47);
      doc
        .font('bold')
        .fontSize(13)
        .fillColor(MUTED)
        .text(meta.centerName, 0, 47, { width: W - 56, align: 'right' });
      // title
      doc
        .font('bold')
        .fontSize(38)
        .fillColor(INK)
        .text(s.title, 56, 96, { width: W - 112, lineGap: 2 });
      // bullets
      let y = doc.y + 26;
      for (const b of s.bullets.slice(0, 6)) {
        doc.circle(68, y + 13, 6).fill(k.color);
        doc
          .font('body')
          .fontSize(26)
          .fillColor('#1f2937')
          .text(b, 92, y, { width: W - 160, lineGap: 3 });
        y = doc.y + 16;
        if (y > H - 80) break;
      }
      // footer
      doc
        .font('body')
        .fontSize(11)
        .fillColor('#94a3b8')
        .text(`${deck.title} · ${i + 2} / ${total}`, 56, H - 34, { width: W - 112, lineBreak: false });
    });
    doc.end();
  });
}
