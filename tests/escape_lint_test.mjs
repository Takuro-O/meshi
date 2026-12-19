// HTMLの属性（onclick="…"・id="…"・value="…" など）の中に、無害化していない値を埋め込んでいないか、ソースを解析して調べる。
// onclick の中は JS の文字列なので jsArg()、それ以外の属性は esc() が必要（esc() だけでは onclick の中は守れない）。
import * as acorn from '/opt/npm-tools/node_modules/acorn/dist/acorn.mjs';
import * as walk from '/opt/npm-tools/node_modules/acorn-walk/dist/walk.mjs';
import { readFileSync, readdirSync } from 'node:fs';
let pass = 0, fail = 0; const ck = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };

// 画面の文字・数字だけでできていて、利用者のデータが入らないと確認済みの式（ファイル:式）。増やすときは理由を書くこと。
const ALLOW = new Set([
  'gacha.js:t',            // 'tier' の固定3種（安め/普通/高め）をループしている
  'nearby.js:i',           // 配列の添え字（数）
  'stores.js:v',           // BUDGET_PRESETS の数
  'settings.js:pct',       // 計算した割合（数）
  'ui.js:tier',            // { 高め, 普通, 安め } の固定キー
  'render.js:tier',        // s.tier は normalizeData が classifyTier で必ず3種に直す
  'render.js:i',           // ★の番号（1〜5）
  'nearby.js:JSON.stringify(k).replace(/"/g,\'&quot;\')',   // NEARBY_QUICK の固定文字（JSON化し、"だけHTML用に直す）
]);
const SAFE_CALL = /^(esc|jsArg|Number|Math\.\w+)\(/;   // Math.* は数しか返さない
const isLit = (n) => n.type === 'Literal' || (n.type === 'TemplateLiteral' && n.expressions.length === 0);
function safe(n, src, file) {
  const t = src.slice(n.start, n.end).replace(/\s+/g, ' ');
  if (isLit(n)) return true;
  if (n.type === 'ConditionalExpression') return safe(n.consequent, src, file) && safe(n.alternate, src, file);
  if (n.type === 'LogicalExpression') return safe(n.left, src, file) && safe(n.right, src, file);
  if (n.type === 'CallExpression' && SAFE_CALL.test(t)) return true;
  if (ALLOW.has(file + ':' + t)) return true;
  return false;
}
const bad = []; let checked = 0;
for (const f of readdirSync('js').filter(x => x.endsWith('.js')).sort()) {
  const src = readFileSync('js/' + f, 'utf8');
  walk.simple(acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', locations: true }), {
    TemplateLiteral(n) {
      n.expressions.forEach((e, i) => {
        const prefix = n.quasis.slice(0, i + 1).map(q => q.value.raw).join('§');
        const m = /<[a-zA-Z][^<>]*?\s([a-zA-Z-]+)="[^"]*$/.exec(prefix) || /<[a-zA-Z][^<>]*?\s([a-zA-Z-]+)='[^']*$/.exec(prefix);   // 属性の値の途中か
        if (!m) return;
        checked++;
        const attr = m[1];
        const t = src.slice(e.start, e.end).replace(/\s+/g, ' ');
        if (/^on/.test(attr)) {   // イベント属性: JS文字列として評価されるので jsArg / Number / 固定値のみ
          const ok = /^(jsArg|Number)\(/.test(t) || isLit(e) || ALLOW.has(f + ':' + t);
          if (!ok) bad.push(`${f}:${e.loc.start.line} ${attr}="…\${${t.slice(0, 60)}}…"  ← onclick内は jsArg() が必要`);
        } else if (!safe(e, src, f)) {
          bad.push(`${f}:${e.loc.start.line} ${attr}="…\${${t.slice(0, 60)}}…"  ← esc() が必要`);
        }
      });
    },
  });
}
// ページ移動（location.href への代入）は、飛び先を isSafeRedirect() で検査した行でだけ行う
{
  const offenders = [];
  for (const f of readdirSync('js').filter(x => x.endsWith('.js')).sort())
    readFileSync('js/' + f, 'utf8').split('\n').forEach((l, i) => { if (/location\.href\s*=(?!=)/.test(l) && !/isSafeRedirect\(/.test(l)) offenders.push(`${f}:${i + 1}`); });
  ck('location.href への代入はすべて isSafeRedirect() つき' + (offenders.length ? ' ← ' + offenders.join(', ') : ''), offenders.length === 0);
}
ck('属性への埋め込みを ' + checked + ' か所確認した', checked > 30);
ck('無害化していない属性への埋め込みがない' + (bad.length ? '\n   ' + bad.join('\n   ') : ''), bad.length === 0);
console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
