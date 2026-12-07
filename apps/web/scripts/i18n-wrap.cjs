/**
 * One-off codemod (kept for new pages): wraps Russian UI strings in tr().
 *   node scripts/i18n-wrap.cjs [--dry] [files...]
 * - JSX text            Привет           → {tr('Привет')}
 * - JSX attributes      title="Привет"   → title={tr('Привет')}
 * - string literals     'Привет'         → tr('Привет')
 * - templates           `Всего ${n}`     → tr('Всего {0}', n)
 * Skipped: type positions, object keys, imports, comparisons (===, case) — those are data, not UI;
 * arrays handed to plural() (it translates the forms itself); anything inside tr()/console.*; lines with `i18n-ignore`.
 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require(require.resolve('typescript', { paths: [process.cwd(), path.join(__dirname, '..', '..', '..')] }));

const CYR = /[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/;
const root = path.join(__dirname, '..', 'src');
const dry = process.argv.includes('--dry');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const SKIP_FILES = [/lib[\\/]i18n\.ts$/, /locales[\\/]/, /\.test\.tsx?$/, /\.spec\.tsx?$/, /UiKitPage\.tsx$/];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

const q = (s) => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '').replace(/ /g, '\\u00a0') + "'";
const ENT = {
  '&nbsp;': ' ',
  '&quot;': '"',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&laquo;': '«',
  '&raquo;': '»',
  '&mdash;': '—',
  '&ndash;': '–',
  '&apos;': "'",
};
const decode = (s) => s.replace(/&[a-z]+;/g, (m) => ENT[m] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

function isInsideTr(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isCallExpression(p)) {
      const callee = p.expression.getText();
      if (callee === 'tr' || callee === 'pluralForm' || /^console\./.test(callee)) return true;
    }
  }
  return false;
}

function skipLiteral(node, sf) {
  const p = node.parent;
  if (!p) return true;
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isExternalModuleReference(p)) return true;
  if (ts.isLiteralTypeNode(p)) return true;
  if ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isPropertyDeclaration(p) || ts.isMethodDeclaration(p)) && p.name === node) return true;
  if (ts.isEnumMember(p)) return true;
  if (ts.isElementAccessExpression(p) && p.argumentExpression === node) return true;
  if (
    ts.isBinaryExpression(p) &&
    [
      ts.SyntaxKind.EqualsEqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsEqualsToken,
      ts.SyntaxKind.EqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsToken,
    ].includes(p.operatorToken.kind)
  )
    return true;
  if (ts.isCaseClause(p)) return true;
  if (ts.isArrayLiteralExpression(p) && p.parent && ts.isCallExpression(p.parent) && /(^|\.)plural$/.test(p.parent.expression.getText())) return true;
  if (ts.isCallExpression(p) && /\.(includes|startsWith|endsWith|indexOf)$/.test(p.expression.getText())) return true;
  if (isInsideTr(node)) return true;
  const line = sf.text.slice(sf.text.lastIndexOf('\n', node.getStart()) + 1, sf.text.indexOf('\n', node.getEnd()));
  if (/i18n-ignore/.test(line)) return true;
  // the line just above
  const prevEnd = sf.text.lastIndexOf('\n', node.getStart());
  const prevLine = sf.text.slice(sf.text.lastIndexOf('\n', prevEnd - 1) + 1, prevEnd);
  if (/i18n-ignore-next-line/.test(prevLine)) return true;
  return false;
}

function applyEdits(text, base, edits) {
  edits.sort((a, b) => b.start - a.start);
  let out = text;
  for (const e of edits) out = out.slice(0, e.start - base) + e.text + out.slice(e.end - base);
  return out;
}

function processFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  if (!CYR.test(src)) return 0;
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

  /** returns edits for this subtree (non-overlapping) */
  function visit(node) {
    if (ts.isJsxText(node)) {
      const raw = node.getText();
      if (!CYR.test(raw)) return [];
      const m = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
      const body = decode(
        m[2]
          .split(/\r?\n/)
          .map((l, i, a) => (i === 0 ? l.trimEnd() : i === a.length - 1 ? l.trimStart() : l.trim()))
          .filter((l, i, a) => l || i === 0 || i === a.length - 1)
          .join(' '),
      );
      if (/i18n-ignore/.test(body)) return [];
      const start = node.getStart() + m[1].length;
      return [{ start, end: start + m[2].length, text: `{tr(${q(body)})}` }];
    }
    if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer)) {
      const v = node.initializer.text;
      if (!CYR.test(v)) return [];
      return [{ start: node.initializer.getStart(), end: node.initializer.getEnd(), text: `{tr(${q(v)})}` }];
    }
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && CYR.test(node.text)) {
      if (ts.isJsxAttribute(node.parent)) return [];
      if (skipLiteral(node, sf)) return [];
      return [{ start: node.getStart(), end: node.getEnd(), text: `tr(${q(node.text)})` }];
    }
    if (ts.isTemplateExpression(node)) {
      const parts = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)];
      if (parts.some((p) => CYR.test(p)) && !skipLiteral(node, sf)) {
        let key = node.head.text;
        const args = [];
        node.templateSpans.forEach((s, i) => {
          key += `{${i}}` + s.literal.text;
          const inner = visit(s.expression);
          args.push(applyEdits(s.expression.getText(), s.expression.getStart(), inner));
        });
        return [{ start: node.getStart(), end: node.getEnd(), text: `tr(${q(key)}, ${args.join(', ')})` }];
      }
    }
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return [];
    const out = [];
    node.forEachChild((c) => {
      out.push(...visit(c));
    });
    return out;
  }

  const edits = visit(sf);
  if (!edits.length) return 0;
  let next = applyEdits(src, 0, edits);
  if (!/import \{[^}]*\btr\b[^}]*\} from '@\/lib\/i18n'/.test(next)) {
    // after the last import
    const imports = sf.statements.filter(ts.isImportDeclaration);
    const at = imports.length ? imports[imports.length - 1].getEnd() : 0;
    const head = applyEdits(
      src.slice(0, at),
      0,
      edits.filter((e) => e.end <= at),
    );
    const tail = next.slice(head.length);
    next = head + (at ? '\n' : '') + "import { tr } from '@/lib/i18n';" + (at ? '' : '\n') + tail;
  }
  if (!dry) fs.writeFileSync(file, next);
  return edits.length;
}

const files = (only.length ? only.map((f) => path.resolve(f)) : walk(root)).filter((f) => !SKIP_FILES.some((r) => r.test(f)));
let total = 0;
for (const f of files) {
  const n = processFile(f);
  if (n) console.log(String(n).padStart(4), path.relative(root, f));
  total += n;
}
console.log(`${dry ? '[dry] ' : ''}${total} strings wrapped`);
