/**
 * Lists strings without a Kazakh or English translation.
 *   npm run i18n:check                 — report; exits 1 when something is missing
 *   npm run i18n:check -- --missing out.json   — also writes the missing keys (to translate)
 *   npm run i18n:check -- --prune      — drops translations whose Russian text is no longer used
 * Keys: the first argument of every tr('…') in the web app, plus the API's error messages
 * (exceptions and validation `message`s), which the web app translates when it shows them.
 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require(require.resolve('typescript', { paths: [process.cwd(), path.join(__dirname, '..', '..', '..')] }));

const web = path.join(__dirname, '..', 'src');
const api = path.join(__dirname, '..', '..', 'api', 'src');
const CYR = /[А-Яа-яЁё]/;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e.name) && !/\.(spec|test|d)\.tsx?$/.test(e.name) && !/[\\/](seed|migrations)[\\/]/.test(p)) out.push(p);
  }
  return out;
}
const parse = (f) =>
  ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const isStr = (n) => n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n));

const keys = new Map(); // key → first file
const add = (k, f) => keys.has(k) || keys.set(k, f);

for (const f of walk(web)) {
  const sf = parse(f);
  (function visit(n) {
    if (ts.isCallExpression(n) && ['tr', 'pluralForm'].includes(n.expression.getText())) {
      const a = n.arguments[0];
      if (isStr(a)) add(a.text, f);
      else if (a && ts.isArrayLiteralExpression(a)) a.elements.forEach((e) => isStr(e) && add(e.text, f));
    }
    // plural(n, ['год', 'года', 'лет']) translates its forms
    if (ts.isCallExpression(n) && /(^|\.)plural$/.test(n.expression.getText())) {
      const a = n.arguments[1];
      if (a && ts.isArrayLiteralExpression(a)) a.elements.forEach((e) => isStr(e) && CYR.test(e.text) && add(e.text, f));
    }
    // stored values shown through tr(variable): lists marked «i18n-ignore: stored values»
    if (ts.isArrayLiteralExpression(n)) {
      const line = sf.text.slice(sf.text.lastIndexOf('\n', n.getStart()) + 1, sf.text.indexOf('\n', n.getEnd()));
      if (/i18n-ignore: stored values/.test(line)) n.elements.forEach((e) => isStr(e) && CYR.test(e.text) && add(e.text, f));
    }
    ts.forEachChild(n, visit);
  })(sf);
}

for (const f of walk(api)) {
  const sf = parse(f);
  (function visit(n) {
    if (isStr(n) && CYR.test(n.text)) {
      const p = n.parent;
      const inException = ts.isNewExpression(p) && /Exception$/.test(p.expression.getText());
      const isMessage = ts.isPropertyAssignment(p) && p.name.getText() === 'message' && p.initializer === n;
      if (inException || isMessage) add(n.text, f);
    }
    ts.forEachChild(n, visit);
  })(sf);
}

const args = process.argv.slice(2);
let missingAny = false;
const missing = {};
for (const lang of ['kk', 'en']) {
  const file = path.join(web, 'locales', `${lang}.json`);
  const dict = JSON.parse(fs.readFileSync(file, 'utf8'));
  const absent = [...keys.keys()].filter((k) => !(k in dict));
  const unused = Object.keys(dict).filter((k) => !keys.has(k));
  const bad = Object.entries(dict).filter(([k, v]) => (k.match(/\{\d+\}/g) || []).sort().join() !== (v.match(/\{\d+\}/g) || []).sort().join());
  console.log(
    `${lang}: ${keys.size - absent.length}/${keys.size} translated, ${absent.length} missing, ${unused.length} unused, ${bad.length} with broken {placeholders}`,
  );
  bad.forEach(([k]) => console.log(`   placeholder mismatch: ${k}`));
  if (absent.length || bad.length) missingAny = true;
  missing[lang] = absent;
  if (args.includes('--prune') && unused.length) {
    unused.forEach((k) => delete dict[k]);
    fs.writeFileSync(file, JSON.stringify(dict, null, 1) + '\n');
    console.log(`   pruned ${unused.length}`);
  }
}
module.exports = { keys };
const out = args[args.indexOf('--missing') + 1];
if (args.includes('--missing') && out) {
  const all = [...new Set([...missing.kk, ...missing.en])];
  fs.writeFileSync(out, JSON.stringify(all, null, 1));
  console.log(`missing keys → ${out} (${all.length})`);
}
process.exitCode = missingAny ? 1 : 0;
