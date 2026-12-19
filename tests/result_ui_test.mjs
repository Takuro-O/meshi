// おみくじを引いた後の画面（結果カード・「決まり」画面）で、店名と支店名が2行に分かれることを確かめる
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
let pass = 0, fail = 0; const ck = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
await ctx.route(/meshi-api|fonts\.g|accounts\.google|gstatic/, r => r.abort());
const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(String(e)));
const st = (id, name) => ({ id, name, genre: 'ラーメン', budget: 1000, tier: '普通', favorite: 3, visits: 0, lastVisitAt: null, areas: [] });
await pg.addInitScript((s) => { localStorage.setItem('meshi-nudge-seen', '1'); localStorage.setItem('meshi-gacha-data', JSON.stringify(s)); },
  { stores: [st('a', '麺屋 一番星 渋谷店'), st('b', 'ラーメン二郎（三田本店）'), st('c', 'ラーメン一番渋谷店'), st('d', '<img src=x onerror="window.__pwn=1"> 新宿店')], history: [], visitCounter: 0, genreCooldowns: {}, tierCooldowns: {}, genres: ['ラーメン'], areas: ['家'], monthlyBudget: null, household: { adults: 1, children: 0 } });
await pg.goto('file://' + process.cwd() + '/index.html'); await pg.waitForTimeout(400);
const card = (i) => pg.evaluate((i) => { result = state.stores[i]; phase = 'revealed'; renderMachine(); const c = document.querySelector('.slip-card'); return { name: c.querySelector('.name').textContent, branch: c.querySelector('.branch')?.textContent ?? null, order: [...c.children].map(e => e.className.split(' ')[0]).join(',') }; }, i);
let r = await card(0);
ck('結果カード: 店名と支店名が別の行', r.name === '麺屋 一番星' && r.branch === '渋谷店');
ck('結果カード: 並び順は 店名 → 支店名 → ジャンル', /name,branch,genre/.test(r.order));
r = await card(1); ck('結果カード: 括弧書きの支店も分かれる', r.name === 'ラーメン二郎' && r.branch === '三田本店');
r = await card(2); ck('結果カード: 区切りのない名前は分けず、支店の行も出ない', r.name === 'ラーメン一番渋谷店' && r.branch === null);
r = await card(3); ck('結果カード: 名前のタグは文字として出る（実行されない）', r.branch === '新宿店' && await pg.evaluate(() => !document.querySelector('.slip-card img') && !window.__pwn));
// 「ここに決めた」後の画面
const dec = await pg.evaluate(() => { result = state.stores[0]; phase = 'revealed'; confirmVisit(); const d = document.querySelector('.decided'); return d ? { name: d.querySelector('.decided-name').textContent, branch: d.querySelector('.decided-branch')?.textContent ?? null } : null; });
ck('決まり画面: 店名と支店名が別の行', !!dec && dec.name === '麺屋 一番星' && dec.branch === '渋谷店');
// 履歴・登録時の名前は元のまま
ck('記録される店名は元のまま', await pg.evaluate(() => state.history[0].name === '麺屋 一番星 渋谷店'));
ck('page errors none', pg.errs.length === 0);
await b.close(); console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
