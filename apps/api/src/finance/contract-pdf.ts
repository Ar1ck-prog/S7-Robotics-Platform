import { existsSync } from 'node:fs';
import PDFDocument from 'pdfkit';

const REGULAR = [
  process.env.PDF_FONT,
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', // Debian/Ubuntu, Docker image
  '/usr/share/fonts/TTF/DejaVuSans.ttf', // Arch
  '/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf', // Fedora
  '/usr/share/fonts/noto/NotoSans-Regular.ttf', // Arch noto-fonts
  '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf', // Debian fonts-noto-core
  'C:/Windows/Fonts/arial.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf',
  '/Library/Fonts/Arial.ttf',
];
const BOLD = [
  process.env.PDF_FONT_BOLD,
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/noto/NotoSans-Bold.ttf',
  '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
  'C:/Windows/Fonts/arialbd.ttf',
  '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
  '/Library/Fonts/Arial Bold.ttf',
];

/** Cyrillic + Kazakh need a real TTF: DejaVu in Docker (fonts-dejavu-core), DejaVu/Noto on Linux, Arial on Windows/macOS, or PDF_FONT in .env. */
function font(list: (string | undefined)[]) {
  const f = list.find((p) => p && existsSync(p));
  if (!f) throw new Error('Не найден шрифт с кириллицей для PDF (укажите PDF_FONT в .env)');
  return f;
}

/** Paths of the Cyrillic fonts every generated PDF uses (contracts, AI slides). */
export const pdfFonts = () => ({ regular: font(REGULAR), bold: font(BOLD) });

/** Placeholders the contract generator fills (ContractsService.values); AI-written templates may use only these. */
export const CONTRACT_PLACEHOLDERS = [
  'contract.number',
  'contract.date',
  'contract.start',
  'contract.end',
  'parent.full_name',
  'parent.phone',
  'student.full_name',
  'student.birth_date',
  'group.name',
  'tariff.name',
  'tariff.price',
  'tariff.lessons',
  'discount.name',
  'discount.value',
  'price.final',
  'payment.day',
  'center.legal_name',
  'center.bin',
  'center.bank',
  'center.iban',
  'center.address',
  'center.phone',
] as const;

/** Placeholders in a template that the generator does not know (they would print as-is). */
export function unknownPlaceholders(body: string) {
  const known = new Set<string>(CONTRACT_PLACEHOLDERS);
  return [...new Set([...body.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]))].filter((k) => !known.has(k));
}

/** Replaces {{a.b}} placeholders; unknown ones stay visible so the admin notices them. */
export function fillTemplate(body: string, values: Record<string, string>) {
  return body.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, key: string) => values[key] ?? m);
}

/** Renders the filled contract text to an A4 PDF. "# " lines are headings, blank lines separate paragraphs. */
export function renderContractPdf(title: string, text: string, footer: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 56, bottom: 64, left: 64, right: 64 },
      info: { Title: title, Author: 'S7 Robotics' },
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('body', font(REGULAR));
    doc.registerFont('bold', font(BOLD));
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    for (const block of text.replace(/\r/g, '').split(/\n{2,}/)) {
      const lines = block.split('\n');
      for (const line of lines) {
        if (line.startsWith('# ')) {
          doc.moveDown(0.6).font('bold').fontSize(13).fillColor('#0b2a44').text(line.slice(2).trim(), { width, align: 'center' });
          doc.moveDown(0.3);
        } else if (line.startsWith('## ')) {
          doc.moveDown(0.4).font('bold').fontSize(11).fillColor('#0b2a44').text(line.slice(3).trim(), { width });
          doc.moveDown(0.15);
        } else {
          doc.font('body').fontSize(10.5).fillColor('#1f2937').text(line, { width, align: 'justify', lineGap: 2 });
        }
      }
      doc.moveDown(0.5);
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const y = doc.page.height - 40;
      const bottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0; // footer lives inside the margin; otherwise pdfkit opens a new page
      doc
        .font('body')
        .fontSize(8)
        .fillColor('#94a3b8')
        .text(`${footer} · стр. ${i + 1} из ${range.count}`, doc.page.margins.left, y, { width, align: 'center', lineBreak: false });
      doc.page.margins.bottom = bottom;
    }
    doc.end();
  });
}

export const DEFAULT_CONTRACT_TEMPLATE = `# ДОГОВОР № {{contract.number}}
## на оказание образовательных услуг

г. Актау, {{contract.date}}

{{center.legal_name}} (БИН {{center.bin}}), далее «Центр», и {{parent.full_name}}, далее «Заказчик», заключили настоящий договор о нижеследующем.

## 1. Предмет договора
1.1. Центр проводит для ребёнка Заказчика — {{student.full_name}}, {{student.birth_date}} г. р. — занятия по робототехнике в группе «{{group.name}}».
1.2. Срок действия договора: с {{contract.start}} по {{contract.end}}.

## 2. Стоимость и порядок оплаты
2.1. Тариф: «{{tariff.name}}», {{tariff.price}} ({{tariff.lessons}} занятий в месяц).
2.2. Скидка: {{discount.name}}. Итоговая стоимость в месяц: {{price.final}}.
2.3. Оплата вносится ежемесячно до {{payment.day}} числа текущего месяца наличными или переводом на счёт Центра.
2.4. Занятия, отменённые Центром, а также пропущенные по уважительной причине, засчитываются в счёт следующего месяца. Стоимость одного занятия = стоимость абонемента / число занятий в месяце.

## 3. Права и обязанности сторон
3.1. Центр обеспечивает ребёнка оборудованием на время занятия, сообщает о посещаемости и успехах через личный кабинет.
3.2. Заказчик своевременно вносит оплату и сообщает о пропусках заранее.

## 4. Персональные данные
4.1. Заказчик даёт согласие на обработку персональных данных своих и ребёнка в соответствии с Законом РК «О персональных данных и их защите».

## 5. Реквизиты и подписи сторон
Центр: {{center.legal_name}}, БИН {{center.bin}}, {{center.bank}}, IBAN {{center.iban}}, {{center.address}}, тел. {{center.phone}}

Заказчик: {{parent.full_name}}, тел. {{parent.phone}}

Центр ____________________          Заказчик ____________________`;
