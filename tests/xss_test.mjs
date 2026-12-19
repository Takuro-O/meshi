// 悪意のあるデータ（バックアップの取り込み・保存データ）が、画面の操作で実行されないことを確かめる
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
let pass = 0, fail = 0; const ck = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
const b = await chromium.launch();

// ID・名前・ジャンル・場面に、コードや壊れたHTMLを入れたデータ
const EVIL_IDS = [`x');window.__pwn=(window.__pwn||0)+1;//`, `y"onfocus="window.__pwn=(window.__pwn||0)+10" autofocus="`, `z"><img src=x onerror="window.__pwn=(window.__pwn||0)+100">`];
const evilState = () => ({
  stores: EVIL_IDS.map((id, i) => ({ id, name: `店${i}<img src=x onerror="window.__pwn=1000">`, genre: `ジ'ャ"ン<b>ル${i}`, budget: 1000, tier: '普通', favorite: 3, visits: 0, lastVisitAt: null, areas: [`場'面"${i}<i>`] })),
  history: EVIL_IDS.map((id, i) => ({ id, storeId: EVIL_IDS[i], name: `店${i}<script>window.__pwn=2000</script>`, genre: `ジ'ャ"ン<b>ル${i}`, date: '2026-12-10T12:00:00', total: 1200, tier: '普通', budget: 1200 })),
  visitCounter: 0, genreCooldowns: {}, tierCooldowns: {}, genres: ['ラーメン', `ジ'ャ"ン<b>ル0`, `ジ'ャ"ン<b>ル1`, `ジ'ャ"ン<b>ル2`], areas: ['家', `場'面"0<i>`, `場'面"1<i>`, `場'面"2<i>`], monthlyBudget: 30000, household: { adults: 1, children: 0 },
});

async function open(state, { viewport = { width: 420, height: 900 } } = {}) {
  const ctx = await b.newContext({ viewport, serviceWorkers: 'block' });
  const pg = await ctx.newPage();
  pg.dialogs = 0; pg.errs = [];
  pg.on('dialog', d => { pg.dialogs++; d.dismiss(); });
  pg.on('pageerror', e => pg.errs.push(String(e)));
  await pg.addInitScript((s) => { localStorage.setItem('meshi-nudge-seen', '1'); localStorage.setItem('meshi-gacha-data', JSON.stringify(s)); }, state);
  await pg.route(/meshi-api|fonts\.g|accounts\.google|gstatic/, r => r.abort());
  await pg.goto('file://' + process.cwd() + '/index.html'); await pg.waitForTimeout(400);
  return pg;
}
const pwn = (pg) => pg.evaluate(() => window.__pwn || 0);

// 1) 画面に出すだけでは、何も実行されない（IDの属性の外れ・名前のタグ）
let pg = await open(evilState());
await pg.evaluate(() => { showTab('stores'); }); await pg.waitForTimeout(200);
await pg.evaluate(() => { showTab('log'); }); await pg.waitForTimeout(200);
await pg.evaluate(() => { showTab('settings'); document.querySelectorAll('.set-acc').forEach(d => d.open = true); }); await pg.waitForTimeout(200);
ck('render only: nothing executed', (await pwn(pg)) === 0);
ck('render only: no injected elements (img/script from names)', await pg.evaluate(() => !document.querySelector('#app img[src="x"], #app script')));

// 2) 登録店の一覧の操作（★・編集・保存・削除・引き直し解除）を全部押しても、実行されない
await pg.evaluate(() => showTab('stores')); await pg.waitForTimeout(200);
for (let i = 0; i < 3; i++) {
  await pg.evaluate((i) => { const rows = [...document.querySelectorAll('#listBody .store-row')]; const r = rows[i]; if (r) r.querySelector('.star')?.click(); }, i);
}
await pg.evaluate(() => { document.querySelectorAll('#listBody .star, #listBody .icon-btn.edit').forEach(e => e.click()); });
await pg.waitForTimeout(200);
await pg.evaluate(() => { document.querySelectorAll('#listBody .btn-save-edit, #listBody .btn-cancel-edit').forEach(e => e.click()); });
await pg.waitForTimeout(200);
ck('stores tab: star/edit/save clicks execute nothing', (await pwn(pg)) === 0);
ck('stores tab: all 3 stores still listed (ids with quotes work as keys)', await pg.evaluate(() => document.querySelectorAll('#listBody .store-row').length) === 3);
// 編集を開いて、実際に保存できる（IDに記号があっても動く）
await pg.evaluate(() => { document.querySelector('#listBody .icon-btn.edit')?.click(); }); await pg.waitForTimeout(150);
const editOk = await pg.evaluate(() => { const i = document.querySelector('#listBody input[id^="edit-name-"]'); if (!i) return false; i.value = '編集後の店'; document.querySelector('#listBody .btn-save-edit').click(); return true; });
await pg.waitForTimeout(200);
ck('edit & save works for an id with quotes', editOk && await pg.evaluate(() => state.stores.some(s => s.name === '編集後の店')));
ck('edit & save executes nothing', (await pwn(pg)) === 0);

// 3) 行った記録の「金額を直す」→ 保存
await pg.evaluate(() => showTab('log')); await pg.waitForTimeout(200);
await pg.evaluate(() => { document.querySelectorAll('#histBody .hist-amt').forEach(e => e.click()); });
await pg.waitForTimeout(200);
const saved = await pg.evaluate(() => { const i = document.getElementById('amountInput'); if (!i) return 'no-sheet'; i.value = '999'; const btn = [...document.querySelectorAll('#amountSheet button')].find(x => /記録する/.test(x.textContent)); if (!btn) return 'no-btn'; btn.click(); return 'ok'; });
await pg.waitForTimeout(200);
ck('history amount sheet opens and saves for an id with quotes (' + saved + ')', saved === 'ok');
ck('history clicks execute nothing', (await pwn(pg)) === 0);
ck('no dialogs / page errors ' + JSON.stringify([pg.dialogs, pg.errs.slice(0,3)]), pg.dialogs === 0 && pg.errs.length === 0);
await pg.context().close();

// 4) 悪意のあるバックアップを「取り込み」しても、IDが安全な文字だけになり、何も実行されない
pg = await open({ stores: [], history: [], visitCounter: 0, genreCooldowns: {}, tierCooldowns: {}, genres: ['ラーメン'], areas: ['家'], monthlyBudget: null, household: { adults: 1, children: 0 } });
const imported = await pg.evaluate((ev) => { const d = sanitizeImport(ev); return { ids: d.stores.map(s => s.id), hids: d.history.map(h => h.id), sids: d.history.map(h => h.storeId), n: d.stores.length }; }, evilState());
ck('import: store/history ids contain only safe characters', [...imported.ids, ...imported.hids, ...imported.sids].every(x => /^[A-Za-z0-9_-]*$/.test(x)));
ck('import: history still points at its own store', imported.sids.every(x => imported.ids.includes(x)));
ck('import: nothing dropped', imported.n === 3);
await pg.context().close();

// 4b) 近くのお店の検索結果に、タグ入りの店名・住所・ジャンルが来ても、タグとして解釈されない（店名を2行に分ける処理も含む）
{
  const p = await open({ stores: [], history: [], visitCounter: 0, genreCooldowns: {}, tierCooldowns: {}, genres: ['ラーメン'], areas: ['家'], monthlyBudget: null, household: { adults: 1, children: 0 } });
  await p.evaluate(() => renderNearby([
    { id: 'a', name: '<img src=x onerror="window.__pwn=7"> 渋谷店', genre: '<b>x</b>', address: '<script>window.__pwn=8</script>', rating: 4.2, reviews: 100, openNow: true },
    { id: 'b', name: '普通のラーメン 新宿店', genre: 'ラーメン', address: '東京都', rating: 4, reviews: 50, openNow: null },
  ], 5, '<i>kw</i>'));
  await p.waitForTimeout(150);
  ck('nearby: tags in name/address/genre/keyword are shown as text', await p.evaluate(() => !document.querySelector('#nearbySheet img, #nearbySheet script, #nearbySheet b, #nearbySheet i')) && (await pwn(p)) === 0);
  ck('nearby: name and branch on separate lines', await p.evaluate(() => { const n = [...document.querySelectorAll('#nearbySheet .nearby-item')][1]; return n.querySelector('.nearby-name').textContent === '普通のラーメン' && n.querySelector('.nearby-branch').textContent === '新宿店'; }));
  ck('nearby: 「日本、」が住所の頭から消える（登録する住所は元のまま）', await p.evaluate(() => { renderNearby([{ id: 'z', name: '店 渋谷店', genre: 'ラーメン', address: '日本、東京都渋谷区1-2-3', rating: 4, reviews: 50, openNow: null }], 3, ''); const t = document.querySelector('#nearbySheet .nearby-item').textContent; return t.includes('東京都渋谷区1-2-3') && !t.includes('日本、') && nearbyPlaces[0].address === '日本、東京都渋谷区1-2-3'; }));
  await p.context().close();
}

// 5) 課金などの飛び先URLは https のものだけを開く
const urlOk = await (async () => {
  const p = await open({ stores: [], history: [], visitCounter: 0, genreCooldowns: {}, tierCooldowns: {}, genres: ['ラーメン'], areas: ['家'], monthlyBudget: null, household: { adults: 1, children: 0 } });
  const r = await p.evaluate(() => [isSafeRedirect('https://checkout.stripe.com/c/pay/x'), isSafeRedirect('javascript:alert(1)'), isSafeRedirect('http://evil.test/'), isSafeRedirect(''), isSafeRedirect(null), isSafeRedirect('data:text/html,x')]);
  await p.context().close(); return r;
})();
ck('isSafeRedirect: https only', JSON.stringify(urlOk) === JSON.stringify([true, false, false, false, false, false]));

await b.close();
console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
