// 文言から（）を減らした箇所が、元に戻っていないか／表示が壊れていないかの確認
import fs from 'fs'; import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
let pass = 0, fail = 0; const ck = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
const src = ['index.html', ...fs.readdirSync('js').map(f => 'js/' + f)].map(f => fs.readFileSync(f, 'utf8')).join('\n');
for (const old of ['（未選択＝すべて）', '（${state.stores.length} / ${slotLimit()} 件）', '（家族の合計）', '（条件あり）', '（${used}店のタグも外れました）', '（10件ごとに100円・買い切り）', '（解約済み）', '（データはこの端末', '（今回は回数に数えません）', '（約1km以内）', '（評価3.5以上', '（例：', '場面（付けなければ', '登録店一覧（', '（家族 ¥', '価格帯：${[...selectedTiers].join(\'・\')}）'])
  ck('旧文言なし: ' + old, !src.includes(old));
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
await ctx.route(/meshi-api|fonts\.g|accounts\.google|gstatic/, r => r.abort());
const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(String(e)));
await pg.addInitScript(() => { localStorage.setItem('meshi-nudge-seen', '1'); localStorage.setItem('meshi-gacha-data', JSON.stringify({ stores: [{ id: 'a', name: '店A', genre: 'ラーメン', budget: 1000, tier: '普通', favorite: 3, visits: 0, lastVisitAt: null, areas: [] }], history: [], visitCounter: 0, genreCooldowns: {}, tierCooldowns: {}, genres: ['ラーメン'], areas: ['家'], monthlyBudget: null, household: { adults: 2, children: 0 } })); });
await pg.goto('file://' + process.cwd() + '/index.html'); await pg.waitForTimeout(400);
ck('一覧見出し', (await pg.textContent('#listTitle')) === '登録店一覧 ・ 1件');
ck('絞り込み見出し（条件なし）', !(await pg.textContent('#filterTitle')).includes('条件あり'));
await pg.evaluate(() => { result = state.stores[0]; phase = 'revealed'; renderMachine(); });
ck('結果の予算表示', (await pg.textContent('.slip-card .budget')).replace(/\s+/g, ' ').includes('1人あたり ¥1,000 ・ 家族 ¥2,000'));
ck('場面ラベルに説明が付く', await pg.evaluate(() => { renderAddAreaPick(); const l = document.querySelector('.area-pick-label'); return !l || /場面付けなければ、どこでも出ます/.test(l.textContent); }));
ck('page errors none', pg.errs.length === 0);
await b.close(); console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
