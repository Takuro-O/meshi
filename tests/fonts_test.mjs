// フォントは <link> で読み込む（CSSの @import だと、CSS→フォント一覧→フォント本体と順番待ちになる）
import fs from 'fs';
let pass = 0, fail = 0; const ck = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
const html = fs.readFileSync('index.html', 'utf8'), css = fs.readFileSync('style.css', 'utf8');
ck('style.css に @import がない', !/@import/.test(css));
const font = html.indexOf('fonts.googleapis.com/css2'), own = html.indexOf('href="style.css"');
ck('フォントの <link> がある', font > 0 && /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2[^"]*display=swap"/.test(html));
ck('フォントの <link> は style.css より前', font > 0 && font < own);
ck('fonts.googleapis.com に preconnect', /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">/.test(html));
ck('fonts.gstatic.com に preconnect（crossorigin 付き）', /<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin>/.test(html));
ck('使っているフォント名が URL に含まれる', ['Zen+Maru+Gothic', 'Noto+Sans+JP'].every(f => html.includes(f)) && /Zen Maru Gothic/.test(css) && /Noto Sans JP/.test(css));
console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
