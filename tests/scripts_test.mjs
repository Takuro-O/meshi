// index.html の <script src> の並びと、読み込み時の依存（ファイル分割で壊れていないか）を確かめる
import * as acorn from '/opt/npm-tools/node_modules/acorn/dist/acorn.mjs';
import { readFileSync, existsSync } from 'node:fs';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
let pass = 0, fail = 0; const ck = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
const html = read('index.html');
const files = [...html.matchAll(/<script src="(js\/[^"]+)"><\/script>/g)].map(m => m[1]);
ck('index.html has script files (' + files.length + ')', files.length > 0);
ck('no inline app script left in index.html', !/<script>\s*(const|let|function|var)\b/.test(html));
ck('all script files exist', files.every(f => existsSync(new URL('../' + f, import.meta.url))));
ck('no duplicate script tags', new Set(files).size === files.length);
const sw = read('sw.js');
ck('every script and style.css is in the offline cache list', [...files, 'style.css'].every(f => sw.includes("'" + f + "'")));
ck('stylesheet linked', html.includes('<link rel="stylesheet" href="style.css">'));

// 各ファイルを読み込み順に解析して、「読み込み時に実行される処理」が、まだ読み込まれていないファイルの関数を呼ばないか調べる
const idsIn = (node) => { const out = new Set(); (function w(x){ if(!x||typeof x!=='object') return; if(Array.isArray(x)){x.forEach(w);return;} if(x.type==='Identifier') out.add(x.name); for(const k in x){ if(k==='type'||k==='start'||k==='end') continue; w(x[k]); } })(node); return out; };
const isFn = (n) => n && (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression');
const funcFile = new Map(), funcNode = new Map(), roots = [], dupes = [];
files.forEach((f, i) => {
  const ast = acorn.parse(read(f), { ecmaVersion: 'latest', sourceType: 'script' });
  for (const n of ast.body) {
    if (n.type === 'FunctionDeclaration') { if (funcFile.has(n.id.name)) dupes.push(n.id.name); funcFile.set(n.id.name, i); funcNode.set(n.id.name, n); }
    else if (n.type === 'VariableDeclaration') { for (const d of n.declarations) if (d.init && !isFn(d.init)) roots.push({ node: d.init, file: i, what: f }); }
    else roots.push({ node: n, file: i, what: f });
  }
});
ck('no function declared twice across files', dupes.length === 0);
const bodyIds = new Map([...funcNode].map(([k, v]) => [k, idsIn(v.body)]));
const bad = [];
for (const r of roots) {
  const seen = new Set(), st = [...idsIn(r.node)].filter(x => funcFile.has(x));
  while (st.length) { const f = st.pop(); if (seen.has(f)) continue; seen.add(f); for (const x of bodyIds.get(f)) if (funcFile.has(x) && !seen.has(x)) st.push(x); }
  for (const f of seen) if (funcFile.get(f) > r.file) bad.push(`${r.what} → ${f} (${files[funcFile.get(f)]})`);
}
ck('load-time code only calls functions from the same or earlier files' + (bad.length ? ' [' + bad.slice(0,3).join('; ') + ']' : ''), bad.length === 0);
console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
