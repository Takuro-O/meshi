// タブ切り替え・ポップアップ背景にフェードが付き、「動きを減らす」では無効になる／表示内容は変わらない
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
let pass = 0, fail = 0; const ck = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
const b = await chromium.launch();
async function open(reduce) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block', reducedMotion: reduce ? 'reduce' : 'no-preference' });
  await ctx.route(/meshi-api|fonts\.g|accounts\.google|gstatic/, r => r.abort());
  const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', e => pg.errs.push(String(e)));
  await pg.addInitScript(() => localStorage.setItem('meshi-nudge-seen', '1'));
  await pg.goto('file://' + process.cwd() + '/index.html'); await pg.waitForTimeout(400); return pg;
}
const anim = (pg, sel) => pg.evaluate(s => getComputedStyle(document.querySelector(s)).animationName, sel);
let pg = await open(false);
await pg.evaluate(() => showTab('log'));
ck('タブ切り替えでフェードが付く', (await anim(pg, '#tab-log.active')) === 'mg-fade');
ck('切り替え後は不透明で表示される', await pg.evaluate(() => new Promise(r => setTimeout(() => r(getComputedStyle(document.getElementById('tab-log')).opacity === '1'), 400))));
ck('他のタブは非表示のまま', await pg.evaluate(() => getComputedStyle(document.getElementById('tab-home')).display === 'none'));
await pg.evaluate(() => { const d = document.createElement('div'); d.className = 'sheet-backdrop'; d.id = 'x'; document.body.appendChild(d); });
ck('ポップアップ背景にフェードが付く', (await anim(pg, '#x')) === 'mg-fade');
await pg.evaluate(() => { const d = document.createElement('div'); d.className = 'sheet'; d.id = 'sh'; document.getElementById('x').appendChild(d); });
ck('シートは下からスライドして出る', (await anim(pg, '#sh')) === 'mg-sheet-up');
await pg.evaluate(() => showTab('home'));
ck('折りたたみを開くとアニメーションが付く', await pg.evaluate(() => { toggleAcc('filterBody', 'filterIcon'); const b = document.getElementById('filterBody'); return b.style.display !== 'none' && getComputedStyle(b).animationName === 'mg-fade-up'; }));
ck('閉じると非表示（従来どおり）', await pg.evaluate(() => { toggleAcc('filterBody', 'filterIcon'); return document.getElementById('filterBody').style.display === 'none'; }));
ck('page errors none', pg.errs.length === 0);
pg = await open(true);
await pg.evaluate(() => { showTab('log'); const d = document.createElement('div'); d.className = 'sheet-backdrop'; d.id = 'x'; document.body.appendChild(d); });
ck('動きを減らす設定ではフェードしない（タブ）', (await anim(pg, '#tab-log.active')) === 'none');
ck('動きを減らす設定ではフェードしない（背景）', (await anim(pg, '#x')) === 'none');
await pg.evaluate(() => { const d = document.createElement('div'); d.className = 'sheet'; d.id = 'sh'; document.getElementById('x').appendChild(d); });
ck('動きを減らす設定ではシートも動かない', (await anim(pg, '#sh')) === 'none');
ck('動きを減らす設定では折りたたみも動かない', await pg.evaluate(() => { showTab('home'); toggleAcc('filterBody', 'filterIcon'); return getComputedStyle(document.getElementById('filterBody')).animationName === 'none'; }));
await b.close(); console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
