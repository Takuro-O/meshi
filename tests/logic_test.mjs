// 画面なしで、計算・判定の部分だけを確かめるテスト（Node だけで動く。速い）
// 期待値は、コードの仕様（コメント・計算式）から手で出したもの。「いま」は 2026-12-15 12:00 に固定。
import { loadApp } from './_load.mjs';
let pass = 0, fail = 0;
const ck = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
const eq = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); ck(n + (ok ? '' : `  got ${JSON.stringify(a)} want ${JSON.stringify(b)}`), ok); };
const near = (n, a, b, tol = 1e-9) => ck(n + (Math.abs(a - b) <= tol ? '' : `  got ${a} want ${b}`), Math.abs(a - b) <= tol);

const app = loadApp();
const { call, run, setState } = app;
const baseState = (o = {}) => ({ stores: [], history: [], visitCounter: 0, genreCooldowns: {}, tierCooldowns: {}, genres: ['ラーメン', '寿司'], areas: ['家', '職場'], monthlyBudget: null, household: { adults: 1, children: 0 }, ...o });
const reset = (o) => { setState(baseState(o)); run('excludedGenres.clear(); selectedTiers.clear(); activeArea = null;'); };

// ---------- 価格帯 ----------
eq('tier: 予算なし→普通', ['0', 'null', 'undefined', '-5'].map(x => call(`classifyTier(${x})`)), ['普通', '普通', '普通', '普通']);
eq('tier: 境界 800=安め / 801=普通 / 1999=普通 / 2000=高め', [800, 801, 1999, 2000, 500, 5000].map(x => call(`classifyTier(${x})`)), ['安め', '普通', '普通', '高め', '安め', '高め']);

// ---------- 世帯人数と合計 ----------
eq('household: 未指定は大人1人', call('normalizeHousehold(undefined)'), { adults: 1, children: 0 });
eq('household: 下限（大人0→1、子ども負→0）', call('normalizeHousehold({adults:0,children:-3})'), { adults: 1, children: 0 });
eq('household: 上限9', call('normalizeHousehold({adults:20,children:20})'), { adults: 9, children: 9 });
eq('household: 文字・小数は丸める', call("normalizeHousehold({adults:'2',children:'1.6'})"), { adults: 2, children: 2 });
eq('household: 数字でない値は既定', call("normalizeHousehold({adults:'abc',children:'x'})"), { adults: 1, children: 0 });
reset({ household: { adults: 2, children: 1 } });
near('party factor: 大人2+子ども1×0.5 = 2.5', call('partyFactor()'), 2.5);
eq('party total: 1000円→2500円', call('partyTotal(1000)'), 2500);
eq('party total: 四捨五入 999×2.5=2497.5→2498', call('partyTotal(999)'), 2498);
eq('histAmount: total があれば total（0でも）', [call('histAmount({total:3000,budget:1000})'), call('histAmount({total:0,budget:500})')], [3000, 0]);
eq('histAmount: 古い履歴は budget / 何もなければ0', [call('histAmount({budget:1000})'), call('histAmount({})')], [1000, 0]);

// ---------- 保存データの正規化 ----------
{
  const d = call(`normalizeData({ stores:[{id:'a',name:'A',budget:0,tier:'安め'},{id:'b',name:'B',budget:2500,tier:'安め',favorite:5,areas:'x'}], areas:[' 家 ','家','', 3], monthlyBudget:-1 })`);
  eq('normalize: 予算0→null・価格帯は予算から再計算', [d.stores[0].budget, d.stores[0].tier, d.stores[1].tier], [null, '普通', '高め']);
  eq('normalize: 既定値（好み3・ジャンル・最終来店）', [d.stores[0].favorite, d.stores[0].genre, d.stores[0].lastVisitAt, d.stores[1].favorite], [3, 'その他', null, 5]);
  eq('normalize: areas が配列でなければ空', d.stores[1].areas, []);
  eq('normalize: 場面は空白除去・重複除去・文字以外を除く', d.areas, ['家']);
  eq('normalize: 月の予算が負ならnull', d.monthlyBudget, null);
  ck('normalize: 空のジャンルは既定の一覧になる', d.genres.length > 5 && d.genres.includes('ラーメン'));
  eq('normalize: 世帯・カウンタ・履歴の既定', [d.household, d.visitCounter, d.history], [{ adults: 1, children: 0 }, 0, []]);
}

// ---------- 連続を避ける仕組み（クールダウン） ----------
reset({ visitCounter: 10, genreCooldowns: { ラーメン: 9 }, tierCooldowns: { 高め: 9, 普通: 9 } });
eq('cooldown(店): 直前=2 / 2回前=1 / 3回前=0 / 未来店=0', [9, 8, 7, null].map(v => call(`storeCooldownLeft({lastVisitAt:${v}})`)), [2, 1, 0, 0]);
eq('cooldown(ジャンル): 同じジャンル=2 / 別ジャンル=0', [call("genreCooldownLeft({genre:'ラーメン'})"), call("genreCooldownLeft({genre:'寿司'})")], [2, 0]);
eq('cooldown(価格帯): 高めだけ効く（普通は連続OK）', [call("tierCooldownLeft({tier:'高め'})"), call("tierCooldownLeft({tier:'普通'})")], [2, 0]);
eq('cooldown: 3つのうち最大 / eligible', [call("cooldownLeft({genre:'寿司',tier:'安め',lastVisitAt:8})"), call("isEligible({genre:'寿司',tier:'安め',lastVisitAt:7})"), call("isEligible({genre:'ラーメン',tier:'安め',lastVisitAt:null})")], [1, true, false]);

// ---------- 抽選の候補 ----------
reset({
  visitCounter: 10, genreCooldowns: { 焼肉: 9 },
  stores: [
    { id: '1', name: 'どこでも', genre: 'ラーメン', tier: '普通', areas: [], lastVisitAt: null },
    { id: '2', name: '職場だけ', genre: 'ラーメン', tier: '普通', areas: ['職場'], lastVisitAt: null },
    { id: '3', name: '家だけ', genre: '寿司', tier: '高め', areas: ['家'], lastVisitAt: null },
    { id: '4', name: '直前に行った', genre: '寿司', tier: '安め', areas: [], lastVisitAt: 10 },
    { id: '5', name: '焼肉クールダウン中', genre: '焼肉', tier: '普通', areas: [], lastVisitAt: null },
  ],
});
const names = () => call('candidates().map(s => s.name)');
eq('candidates: 場面なしなら、クールダウン中を除く全部', names(), ['どこでも', '職場だけ', '家だけ']);
run("activeArea = '家'");
eq('candidates: 場面=家 → タグなしと家だけ', names(), ['どこでも', '家だけ']);
run("activeArea = null; excludedGenres.add('寿司')");
eq('candidates: ジャンル除外', names(), ['どこでも', '職場だけ']);
run("excludedGenres.clear(); selectedTiers.add('高め')");
eq('candidates: 価格帯の絞り込み', names(), ['家だけ']);

// ---------- 店名の入力・同じ店の判定 ----------
eq('parseStoreInput: 空白除去・予算なし→null', call("parseStoreInput('  店 ', '', 'ラーメン')"), { name: '店', budget: null, genre: 'ラーメン' });
eq('parseStoreInput: 予算あり', call("parseStoreInput('店', '1200', '寿司')"), { name: '店', budget: 1200, genre: '寿司' });
eq('parseStoreInput: 不正はnull（名前なし・ジャンルなし・0・負・文字）', [call("parseStoreInput('', '500', 'x')"), call("parseStoreInput('a', '500', '')"), call("parseStoreInput('a', '0', 'x')"), call("parseStoreInput('a', '-5', 'x')"), call("parseStoreInput('a', 'abc', 'x')")], [null, null, null, null, null]);
ck('normName: 全角半角・大文字小文字・記号・空白を無視', call("normName('Ａ店')") === call("normName('a店')") && call("normName('ラーメン・一番！')") === call("normName('ラーメン一番')") && call("normName('（本店）うどん')") === call("normName('本店 うどん')"));
ck('normName: 違う店は違う', call("normName('ラーメン一番')") !== call("normName('ラーメン二番')"));
reset({ stores: [{ id: 's1', name: 'ラーメン・一番' }, { id: 's2', name: 'うどん' }] });
eq('findDuplicate: 表記ゆれでも見つかる / 自分自身は除く / なし', [call("findDuplicate('ラーメン一番')?.id"), call("findDuplicate('ラーメン一番', 's1')"), call("findDuplicate('')"), call("findDuplicate('そば')")], ['s1', null, null, null]);

// ---------- 学習（出やすさ） ----------
near('learn: 初期は1', call('learnFactor({})'), 1);
near('learn: 行った3回で1.3', call('learnFactor({visits:3})'), 1.3);
near('learn: やめる2回で0.5', call('learnFactor({skips:2})'), 0.5);
near('learn: 行った回数は8回で頭打ち（1.8）', call('learnFactor({visits:100})'), 1.8);
near('learn: 下限0.2', call('learnFactor({skips:100})'), 0.2);
near('learn: 行った・やめるの両方', call('learnFactor({visits:2,skips:1})'), 1 + 0.2 - 0.25);

// ---------- 月の予算ペース ----------
const hist = (date, total) => ({ id: date + total, date, total, name: 'x', genre: 'ラーメン' });
reset({ monthlyBudget: 30000, history: [hist('2026-12-02T12:00:00', 10000), hist('2026-12-10T12:00:00', 5000), hist('2026-11-20T12:00:00', 99999)] });
eq('monthSpent: 今月の分だけ合計', call('monthSpent()'), 15000);
{
  const p = call('budgetPace(new Date(2026, 11, 15))');
  eq('pace: 15000使用・12/15 → ok', [p.status, p.remaining], ['ok', 15000]);
  near('pace: 値 = (15000/30000)/(17/31)', p.pace, 0.5 / (17 / 31), 1e-9);
}
reset({ monthlyBudget: 30000, history: [] });
eq('pace: 未使用 → relaxed', call('budgetPace(new Date(2026, 11, 15)).status'), 'relaxed');
reset({ monthlyBudget: 30000, history: [hist('2026-12-05T12:00:00', 20000)] });
eq('pace: 20000使用 → tight', call('budgetPace(new Date(2026, 11, 15)).status'), 'tight');
reset({ monthlyBudget: 30000, history: [hist('2026-12-05T12:00:00', 30000)] });
eq('pace: ちょうど使い切り → over（残り0）', [call('budgetPace(new Date(2026, 11, 15)).status'), call('budgetPace(new Date(2026, 11, 15)).remaining')], ['over', 0]);
reset({ monthlyBudget: 30000, history: [hist('2026-12-05T12:00:00', 35000)] });
eq('pace: 超過 → over（残りは負）', [call('budgetPace(new Date(2026, 11, 15)).status'), call('budgetPace(new Date(2026, 11, 15)).remaining')], ['over', -5000]);
// 境界（12/15は 17/31。pace=1.2 になるのは使用額が予算の約34.2%、0.8 になるのは約56.1%のとき）
{
  const st = (spent) => { reset({ monthlyBudget: 100000, history: [hist('2026-12-05T12:00:00', spent)] }); return call('budgetPace(new Date(2026, 11, 15)).status'); };
  eq('pace境界: 1.2 をわずかに超える→relaxed / わずかに下回る→ok', [st(34000), st(34400)], ['relaxed', 'ok']);
  eq('pace境界: 0.8 をわずかに超える→ok / わずかに下回る→tight', [st(56000), st(56300)], ['ok', 'tight']);
}
near('learn: 行った回数と、やめる回数の上限（8回・4回）が同時に効く = 1.8 - 1.0', call('learnFactor({visits:8,skips:100})'), 0.8);
reset({ monthlyBudget: null });
eq('pace: 予算未設定 → none', call('budgetPace()'), { status: 'none' });
reset({ monthlyBudget: 30000, history: [{ id: 'old', date: '2026-12-03T12:00:00', budget: 4000 }] });
eq('monthSpent: 古い履歴は budget を使う', call('monthSpent()'), 4000);
reset({ monthlyBudget: 31000, history: [hist('2026-12-01T12:00:00', 0)] });
eq('pace: 月初日（12/1）は予定どおり扱い → relaxed でなく ok', call('budgetPace(new Date(2026, 11, 1)).status'), 'ok');

// ---------- 重み（出やすさ）と抽選 ----------
const W = (store, status) => call(`weightOf(${JSON.stringify(store)}, {status:'${status}'})`);
near('weight: 好み×学習×価格帯（高め・tight）= 4×0.3', W({ favorite: 4, tier: '高め' }, 'tight'), 1.2);
near('weight: over の高め=0.05 / 安め=1.5', W({ favorite: 1, tier: '高め' }, 'over') + W({ favorite: 1, tier: '安め' }, 'over'), 1.55);
near('weight: 好みなしは1、予算なしは価格帯の影響なし', W({}, 'none'), 1);
near('weight: 不明な状態・価格帯は影響なし', W({ favorite: 2 }, 'zzz') + W({ favorite: 2, tier: '??' }, 'tight'), 4);
near('weight: 学習が掛かる（行った3回）', W({ favorite: 2, visits: 3 }, 'none'), 2.6);

reset();
const A = { id: 'a', name: 'A', favorite: 1, tier: '普通' }, B = { id: 'b', name: 'B', favorite: 5, tier: '普通' }, C = { id: 'c', name: 'C', favorite: 1, tier: '普通' };
const pick = (list, r) => { app.setRandom([r]); return call(`pickWeighted(${JSON.stringify(list)}).id`); };
eq('pickWeighted: 重み同じ→境界で順に選ぶ', [0, 0.34, 0.67, 0.999, 1].map(r => pick([A, C, { ...A, id: 'd' }], r)), ['a', 'c', 'd', 'd', 'd']);
eq('pickWeighted: 重み 1:5（合計6）→ 境界 1/6', [0.16, 0.17, 0.99].map(r => pick([A, B], r)), ['a', 'b', 'b']);
eq('pickWeighted: 1件ならそれ', pick([A], 0.5), 'a');
{
  app.seedRandom(12345);
  let b = 0; const N = 6000;
  for (let i = 0; i < N; i++) if (call(`pickWeighted(${JSON.stringify([A, B])}).id`) === 'b') b++;
  near('pickWeighted: 1:5 で B が約 5/6 出る（6000回）', b / N, 5 / 6, 0.02);
}
reset({ monthlyBudget: 30000, history: [hist('2026-12-05T12:00:00', 20000)] });   // tight
{
  const hi = { id: 'h', favorite: 3, tier: '高め' }, lo = { id: 'l', favorite: 3, tier: '安め' };
  app.seedRandom(777);
  let l = 0; const N = 6000;
  for (let i = 0; i < N; i++) if (call(`pickWeighted(${JSON.stringify([hi, lo])}).id`) === 'l') l++;
  near('pickWeighted: ペースが速いと安めが出やすい（0.9 : 3.9）', l / N, 3.9 / 4.8, 0.02);
}
reset({ stores: [] });
eq('whyText: 好み4以上 / よく行く / なし', [call("whyText({favorite:4})"), call("whyText({visits:3})"), call("whyText({favorite:3,visits:1})")], ['★が高いので、出やすいお店です', 'よく行くお店なので、出やすくなっています', '']);
reset({ monthlyBudget: 30000, history: [hist('2026-12-05T12:00:00', 30000)] });
ck('whyText: 予算が厳しいと安めの店に理由が出る', call("whyText({tier:'安め'})").includes('予算'));

// ---------- 月ごとの集計・レポート ----------
eq('monthKey: 月は0始まり（12月=11）', [call('monthKey(new Date(2026, 11, 1))'), call('monthKey(new Date(2027, 0, 31))')], ['2026-11', '2027-0']);
eq('prevMonthKey: 年またぎ / 通常', [call("prevMonthKey('2026-0')"), call("prevMonthKey('2026-5')")], ['2025-11', '2026-4']);
eq('monthLabel: 画面表示は+1', call("monthLabel('2026-11')"), '2026年12月');
reset({
  history: [
    { id: '1', date: '2026-12-03T12:00:00', total: 3000, name: 'A', genre: 'ラーメン' },
    { id: '2', date: '2026-12-09T12:00:00', total: 2000, name: 'A', genre: 'ラーメン' },
    { id: '3', date: '2026-12-11T12:00:00', total: 0, name: 'B', genre: '寿司' },
    { id: '4', date: '2026-12-12T12:00:00', budget: 1000, name: 'C' },
    { id: '5', date: '2026-10-05T12:00:00', total: 500, name: 'D', genre: 'カフェ' },
    { id: '6', date: '2026-09-05T12:00:00', total: 700, name: 'E', genre: 'カフェ' },
  ],
});
{
  const s = call('monthlySummary()');
  eq('summary: 新しい月が先頭（「2026-9」と「2026-11」を数として比べる）', s.map(m => m.month), ['2026-11', '2026-9', '2026-8']);
  eq('summary: 12月の合計・回数・金額なし', [s[0].total, s[0].count, s[0].unknown], [6000, 4, 1]);
  eq('summary: ジャンル別（ジャンルなしはその他、金額なしは加えない）', s[0].byGenre, { ラーメン: 5000, その他: 1000 });
}
{
  const r = call("monthReport('2026-11')");
  eq('report: 件数・合計・金額あり/なし・平均', [r.count, r.total, r.known, r.unknown, r.avg], [4, 6000, 3, 1, 2000]);
  eq('report: よく行く店（回数の多い順、同数なら金額の多い順、3件まで）', r.topStores.map(x => [x.name, x.count, x.total]), [['A', 2, 5000], ['C', 1, 1000], ['B', 1, 0]]);
  eq('report: 月が空なら0', call("monthReport('2025-0')").avg, 0);
}
{
  const many = Array.from({ length: 7 }, (_, i) => ({ id: 'g' + i, date: '2026-12-05T12:00:00', total: (7 - i) * 100, name: 'S' + i, genre: 'G' + i }));
  reset({ history: many });
  const r = call("monthReport('2026-11')");
  eq('report: ジャンルは5つまで、残りは「その他」にまとめる', [r.genres.length, r.genres[5].name, r.genres[5].amt], [6, 'その他', 100 + 200]);
}
eq('reportMonths: 履歴の月＋今月、新しい順', (reset({ history: [{ id: 'x', date: '2026-09-05T12:00:00', total: 1, name: 'x' }] }), call('reportMonths()')), ['2026-11', '2026-8']);
reset({ history: [{ id: 'a', date: '2026-12-05T12:00:00', total: 5000, name: 'x' }, { id: 'b', date: '2026-11-05T12:00:00', total: 4000, name: 'x' }] });
ck('reportDiff: 先月より多い（¥1,000・25%）', call("reportDiffText(monthReport('2026-11'))") === '先月より ¥1,000 多い（25%）');
reset({ history: [{ id: 'a', date: '2026-12-05T12:00:00', total: 3000, name: 'x' }, { id: 'b', date: '2026-11-05T12:00:00', total: 4000, name: 'x' }] });
ck('reportDiff: 先月より少ない', call("reportDiffText(monthReport('2026-11'))") === '先月より ¥1,000 少ない（25%）');
reset({ history: [{ id: 'a', date: '2026-12-05T12:00:00', total: 3000, name: 'x' }, { id: 'b', date: '2026-11-05T12:00:00', total: 3000, name: 'x' }] });
ck('reportDiff: 同額', call("reportDiffText(monthReport('2026-11'))") === '先月と同じ金額です');
reset({ history: [{ id: 'a', date: '2026-12-05T12:00:00', total: 3000, name: 'x' }] });
ck('reportDiff: 先月が0なら出さない', call("reportDiffText(monthReport('2026-11'))") === '');

// ---------- 端末間の統合（mergeStates） ----------
{
  const m = (a, b) => call(`mergeStates(${JSON.stringify(a)}, ${JSON.stringify(b)})`);
  let r = m({ stores: [{ id: 's', name: 'A', visits: 2, skips: 5 }] }, { stores: [{ id: 's', name: 'A', visits: 7, skips: 1 }] });
  eq('merge: 同じ店は行った回数が多い方・やめる回数は最大', [r.stores.length, r.stores[0].visits, r.stores[0].skips], [1, 7, 5]);

  r = m({ stores: [{ id: 'a1', name: 'ラーメン一番', areas: ['家'] }], history: [{ id: 'h1', storeId: 'a1', date: '2026-12-01T00:00:00' }] },
        { stores: [{ id: 'b9', name: 'ラーメン・一番', visits: 5, areas: ['職場'] }], history: [{ id: 'h2', storeId: 'b9', date: '2026-12-02T00:00:00' }] });
  eq('merge: 別端末の同名店は1件にまとめ、場面は合わせる', [r.stores.length, r.stores[0].id, r.stores[0].areas.sort()], [1, 'a1', ['家', '職場']]);
  eq('merge: まとめた店の履歴は参照先を付け替える', r.history.map(h => h.storeId), ['a1', 'a1']);

  r = m({ stores: [{ id: 'a1', name: '同名' }, { id: 'a2', name: '同名' }] }, { stores: [] });
  eq('merge: 同じ端末内の同名は、そのまま残す', r.stores.length, 2);

  r = m({ history: [{ id: 'h', date: '2026-12-01T00:00:00', total: 100, editedAt: 5 }, { id: 'old', date: '2026-01-01T00:00:00' }] },
        { history: [{ id: 'h', date: '2026-12-01T00:00:00', total: 999, editedAt: 9 }, { id: 'new', date: '2026-12-20T00:00:00' }] });
  eq('merge: 履歴は同じIDなら金額を直した方・新しい日付が先頭', [r.history.map(h => h.id), r.history.find(h => h.id === 'h').total], [['new', 'h', 'old'], 999]);

  const many = (p) => Array.from({ length: 500 }, (_, i) => ({ id: p + i, date: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}T00:00:00` }));
  eq('merge: 履歴は800件まで', m({ history: many('a') }, { history: many('b') }).history.length, 800);

  r = m({ visitCounter: 4, genreCooldowns: { 寿司: 3, 焼肉: 1 }, tierCooldowns: { 高め: 2 }, monthlyBudget: 20000, household: { adults: 2, children: 0 }, genres: ['寿司'] },
        { visitCounter: 9, genreCooldowns: { 寿司: 8 }, tierCooldowns: { 高め: 1 }, monthlyBudget: 50000, household: { adults: 1, children: 3 }, genres: ['寿司', 'カフェ'] });
  eq('merge: カウンタ・クールダウンは大きい方', [r.visitCounter, r.genreCooldowns, r.tierCooldowns], [9, { 寿司: 8, 焼肉: 1 }, { 高め: 2 }]);
  eq('merge: 月の予算・世帯はこの端末（a）優先、ジャンルは合わせる', [r.monthlyBudget, r.household, r.genres], [20000, { adults: 2, children: 0 }, ['寿司', 'カフェ']]);
  r = m({}, { monthlyBudget: 50000 });
  eq('merge: aに月の予算がなければbを使う / ジャンル空なら既定', [r.monthlyBudget, r.genres.length > 5], [50000, true]);
}

// ---------- 読み込んだデータの無害化（バックアップの取り込み） ----------
{
  const s = (d) => call(`sanitizeImport(${JSON.stringify(d)})`);
  let r = s({
    stores: [
      { id: 'x', name: '  ' }, { id: 'n', name: 123 }, null, 'str',
      { id: 'dup', name: 'A', budget: -5, favorite: 0, visits: -3, skips: 2.6, genre: 'x'.repeat(50), areas: ['家', 5, 'とても長い場面名ですよ'] },
      { id: 'dup', name: 'B'.repeat(300), budget: 1234.6, favorite: 99, lastVisitAt: 'a' },
    ],
  });
  eq('import: 名前が空・文字でない・オブジェクトでない店は捨てる', r.stores.length, 2);
  ck('import: 同じIDは付け直して一意にする', r.stores[0].id === 'dup' && r.stores[1].id !== 'dup' && r.stores[1].id.length > 0);
  eq('import: 予算は正の数だけ（四捨五入）、好みは1〜5（0は3）', [r.stores[0].budget, r.stores[1].budget, r.stores[0].favorite, r.stores[1].favorite], [null, 1235, 3, 5]);
  eq('import: 回数は0以上の整数、最終来店は数のみ', [r.stores[0].visits, r.stores[0].skips, r.stores[1].lastVisitAt], [0, 3, null]);
  eq('import: 文字数の上限（名前100・ジャンル20・場面8）', [r.stores[1].name.length, r.stores[0].genre.length, r.stores[0].areas], [100, 20, ['家', 'とても長い場面名']]);
  ck('import: 店のジャンルと「その他」がジャンル一覧に入る', r.genres.includes('その他') && r.genres.includes(r.stores[0].genre));

  r = s({ stores: [{ id: `a');alert(1);//`, name: 'S1' }, { id: 'ok_id-1', name: 'S2' }, { id: '"><img src=x>', name: 'S3' }],
          history: [{ id: `h"x`, storeId: `a');alert(1);//`, name: 'S1', date: '2026-12-01T00:00:00' }] });
  ck('import: IDは英数字・_・- だけになる', r.stores.every(x => /^[A-Za-z0-9_-]+$/.test(x.id)) && r.history.every(h => /^[A-Za-z0-9_-]+$/.test(h.id) && /^[A-Za-z0-9_-]*$/.test(h.storeId)));
  eq('import: 安全なIDはそのまま', r.stores[1].id, 'ok_id-1');
  eq('import: 履歴の参照先（storeId）も同じ変換で店とつながったまま', r.history[0].storeId, r.stores[0].id);

  r = s({ history: [
    { id: 'h1', name: 'A', date: '2026-12-01T00:00:00', total: 1234.5, actual: true, editedAt: 7, budget: -9 },
    { id: 'h2', name: 'B', date: 'not a date' }, { id: 'h3', name: 5, date: '2026-12-01T00:00:00' }, { id: 'h4', date: '2026-12-01T00:00:00' },
    { id: 'h1', name: 'C', date: '2026-12-02T00:00:00' },
  ] });
  eq('import: 日付が不正・名前が文字でない履歴は捨てる', r.history.length, 2);
  eq('import: 金額は整数・負は0・フラグは保持', [r.history[0].total, r.history[0].budget, r.history[0].actual, r.history[0].editedAt], [1235, 0, true, 7]);
  ck('import: 履歴の同じIDも一意にする', r.history[0].id !== r.history[1].id);

  r = s({ stores: Array.from({ length: 1200 }, (_, i) => ({ id: 's' + i, name: 'n' + i })), history: Array.from({ length: 900 }, (_, i) => ({ id: 'h' + i, name: 'n', date: '2026-12-01T00:00:00' })) });
  eq('import: 店は1000件・履歴は800件まで', [r.stores.length, r.history.length], [1000, 800]);
  r = s({});
  eq('import: 空でも壊れない（既定の世帯・カウンタ）', [r.stores, r.history, r.household, r.visitCounter, r.monthlyBudget], [[], [], { adults: 1, children: 0 }, 0, null]);
  r = s({ visitCounter: -4, monthlyBudget: 'abc', household: { adults: 99 } });
  eq('import: 負のカウンタは0、不正な月の予算はnull、人数は上限', [r.visitCounter, r.monthlyBudget, r.household.adults], [0, null, 9]);
  ck('import: 取り込み後は連続回避の記録を持ち越さない', JSON.stringify([r.genreCooldowns, r.tierCooldowns]) === '[{},{}]');
}

// ---------- 店名の表示用の分割（○○店を2行目に） ----------
{
  const sp = (n) => call(`splitStoreName(${JSON.stringify(n)})`);
  eq('split: 空白の後ろの「○○店」を分ける', sp('ラーメン一番 渋谷店'), { main: 'ラーメン一番', branch: '渋谷店' });
  eq('split: 全角空白・複数語', sp('焼肉　牛角　池袋東口店'), { main: '焼肉　牛角', branch: '池袋東口店' });
  eq('split: 括弧の中の「○○店」', [sp('麺屋ほぼ（新宿本店）'), sp('麺屋ほぼ (新宿本店)')], [{ main: '麺屋ほぼ', branch: '新宿本店' }, { main: '麺屋ほぼ', branch: '新宿本店' }]);
  eq('split: 英字の店名・本店', [sp('Starbucks Coffee 渋谷駅前店'), sp('○○食堂 本店')], [{ main: 'Starbucks Coffee', branch: '渋谷駅前店' }, { main: '○○食堂', branch: '本店' }]);
  eq('split: 「コメダ珈琲店 渋谷店」は店名側の「店」を切らない', sp('コメダ珈琲店 渋谷店'), { main: 'コメダ珈琲店', branch: '渋谷店' });
  eq('split: 区切りがない名前は分けない', sp('ラーメン一番渋谷店'), { main: 'ラーメン一番渋谷店', branch: '' });
  eq('split: 末尾が店でない・「店」だけ・空は分けない', [sp('珈琲店 ベルク'), sp('居酒屋 店'), sp('店'), sp(''), sp(null)], [{ main: '珈琲店 ベルク', branch: '' }, { main: '居酒屋 店', branch: '' }, { main: '店', branch: '' }, { main: '', branch: '' }, { main: '', branch: '' }]);
  eq('split: 前後の空白は除く', sp('  ラーメン一番   渋谷店  '), { main: 'ラーメン一番', branch: '渋谷店' });
}

eq('tidyAddress: 頭の「日本、」だけ消す（途中の「日本」・別の国・空は触らない）', [call("tidyAddress('日本、東京都渋谷区道玄坂1-2-3')"), call("tidyAddress('日本、〒150-0043 東京都渋谷区')"), call("tidyAddress('東京都 日本橋')"), call("tidyAddress('日本橋1-1')"), call("tidyAddress('')"), call("tidyAddress(null)")], ['東京都渋谷区道玄坂1-2-3', '〒150-0043 東京都渋谷区', '東京都 日本橋', '日本橋1-1', '', '']);

// ---------- 文字の無害化・ルートURL ----------
eq('esc: HTMLの特殊文字', call(`esc('<a href="x" onclick=\\'y\\'>&')`), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;');
eq('esc: 数字なども文字として扱う', call('esc(123)'), '123');
eq("jsArg: ' と \\ をJS用にエスケープしてからHTML用に", [call(`jsArg("O'Brien")`), call(`jsArg('a\\\\b')`)], ["O\\&#39;Brien", 'a\\\\b']);
ck('jsArg: タグも無害化', !call(`jsArg('<img src=x onerror=1>')`).includes('<'));
eq('routeUrl: 店名のみ', call("routeUrl({name:'ラーメン 一番'})"), 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent('ラーメン 一番'));
eq('routeUrl: 住所・場所IDつき', call("routeUrl({name:'店',addr:'東京都1-2',placeId:'ChIJ&x'})"), 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent('店 東京都1-2') + '&destination_place_id=' + encodeURIComponent('ChIJ&x'));

console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
