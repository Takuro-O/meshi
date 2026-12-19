  // ---- 学習：「やめる」が多い店は出にくく、「行った」が多い店は出やすく ----
  const SKIP_PENALTY = 0.25;   // やめる1回ぶんの減衰
  const VISIT_BONUS = 0.1;     // 行った1回ぶんの加点（最大8回）
  function learnFactor(store){
    const skips = Math.min(store.skips || 0, 4);
    const visits = Math.min(store.visits || 0, 8);
    return Math.min(2, Math.max(0.2, 1 + VISIT_BONUS * visits - SKIP_PENALTY * skips));
  }

  // ---- 月の予算：ペースが速いときは高めの店を出にくくする ----
  function monthSpent(){
    return thisMonthHistory().reduce((a,h) => a + histAmount(h), 0);
  }
  // 戻り値: { status: 'none'|'relaxed'|'ok'|'tight'|'over', pace, remaining }
  function budgetPace(now = new Date()){
    const goal = state.monthlyBudget;
    if(!(goal > 0)) return { status: 'none' };
    const spent = monthSpent();
    const remaining = goal - spent;
    if(remaining <= 0) return { status: 'over', pace: 0, remaining };
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const daysLeft = daysInMonth - now.getDate() + 1;   // 今日を含む
    const pace = (remaining / goal) / (daysLeft / daysInMonth);   // 1 = 予定どおり
    const status = pace >= 1.2 ? 'relaxed' : pace >= 0.8 ? 'ok' : 'tight';
    return { status, pace, remaining };
  }
  const TIER_WEIGHT_BY_STATUS = {
    none:    { '高め':1,    '普通':1,   '安め':1   },
    relaxed: { '高め':1.3,  '普通':1,   '安め':1   },
    ok:      { '高め':1,    '普通':1,   '安め':1   },
    tight:   { '高め':0.3,  '普通':1,   '安め':1.3 },
    over:    { '高め':0.05, '普通':0.5, '安め':1.5 },
  };
  function weightOf(store, pace){
    const base = store.favorite || 1;
    const tierW = (TIER_WEIGHT_BY_STATUS[pace.status] || TIER_WEIGHT_BY_STATUS.none)[store.tier] ?? 1;
    return base * learnFactor(store) * tierW;
  }

  function addSkip(id, amount){
    state.stores = state.stores.map(s => s.id === id ? { ...s, skips: (s.skips || 0) + amount } : s);
    save();
  }
  function resetSkips(id){
    state.stores = state.stores.map(s => s.id === id ? { ...s, skips: 0 } : s);
    save();
    haptic();
    renderAll();
  }

  function pickWeighted(list){
    const pace = budgetPace();
    const weights = list.map(s => weightOf(s, pace));
    const total = weights.reduce((a,b)=>a+b,0);
    let r = Math.random()*total;
    for(let i=0;i<list.length;i++){
      r -= weights[i];
      if(r<=0) return list[i];
    }
    return list[list.length-1];
  }

  function filterSpin(){
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const b = document.getElementById('spinBtn');
    if(b && !b.disabled) setTimeout(() => b.click(), 250);
  }

  function spin(excludeId){
    let list = candidates();
    if(excludeId) list = list.filter(s => s.id !== excludeId);   // 引き直しでは直前の店を除く
    if(list.length === 0 || phase !== 'idle') return;
    track(excludeId ? 'reroll' : 'spin');
    decided = null;
    result = null;
    shakeText = SHAKE_TEXTS[Math.floor(Math.random() * SHAKE_TEXTS.length)];
    phase = 'drawing';
    renderMachine();
    setTimeout(()=>{
      result = pickWeighted(list);
      resultPhrase = pickPhrase(result.tier);
      resultWhy = whyText(result);
      phase = 'revealed';
      renderMachine();
    }, 700);
  }

  // おみくじの一言（価格帯ごと）。結果が出たときに1つ選んで固定する
  const FORTUNES = {
    '安め': ['お財布にやさしい、ほっとする一軒','ささっと満足、コスパの一軒','軽やかに行こう、今日の一軒'],
    '普通': ['ちょうどいい、今日の一軒','いつもの安心、きっとはずれなし','気分に合いそうな一軒'],
    '高め': ['今日はちょっとご褒美の一軒','がんばった日にぴったりの一軒','たまには奮発、特別な一軒'],
  };
  const SHAKE_TEXTS = ['ふりふり…','むむむ…','出るかな…','ころころ…'];
  let resultPhrase = '';
  let resultWhy = '';
  let shakeText = SHAKE_TEXTS[0];
  // 「なぜこのお店？」を1つだけ、当てはまるものがあれば表示
  function whyText(store){
    const pace = budgetPace();
    if(pace.status === 'tight' || pace.status === 'over'){
      if(store.tier === '安め') return '今月の予算ペースにあわせて、お手軽のお店が出やすくなっています';
    }
    if((store.favorite || 0) >= 4) return '★が高いので、出やすいお店です';
    if((store.visits || 0) >= 3) return 'よく行くお店なので、出やすくなっています';
    return '';
  }
  function pickPhrase(tier){
    const arr = FORTUNES[tier] || FORTUNES['普通'];
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function reroll(){
    if(phase !== 'revealed' || !result) return;
    const prevId = result.id;
    if(candidates().filter(s => s.id !== prevId).length === 0) return;
    addSkip(prevId, 1);   // 引き直し＝その店は今日は気分じゃない（出にくくなる）
    phase = 'idle';
    spin(prevId);
    haptic();
  }

  // 初回用のサンプル（あとから自由に編集・削除できる）
  const SAMPLE_STORES = [
    ['駅前のラーメン屋','ラーメン',900], ['いつものうどん屋','うどん',700], ['牛丼チェーン','牛丼',600],
    ['回転寿司','寿司',1800], ['ご褒美の焼肉','焼肉',4000], ['カレー屋さん','カレー',1000],
    ['ファミレス','ファミレス',1200], ['中華の定食屋','中華',1000], ['カフェでランチ','カフェ',1300],
    ['洋食屋さん','洋食',1600],
  ];
  const SAMPLE_NAMES = new Set(SAMPLE_STORES.map(x => x[0]));
  function isSampleStore(s){ return SAMPLE_NAMES.has(s.name) && s.visits === 0; }
  function renderSampleBanner(){
    const el = document.getElementById('sampleBanner');
    if(!el) return;
    const n = state.stores.filter(isSampleStore).length;
    el.style.display = n > 0 ? 'flex' : 'none';
    if(n > 0) el.innerHTML = `<span>サンプルのお店が${n}件入っています。自分のお店を登録したら、消せます。</span><button class="account-btn tappable" onclick="removeSamples()">サンプルを消す</button>`;
  }
  function removeSamples(){
    const removed = state.stores.filter(isSampleStore);
    if(removed.length === 0) return;
    const before = state.stores.slice();
    state.stores = state.stores.filter(s => !isSampleStore(s));
    editingId = null;
    save(); haptic('heavy'); renderAll();
    showToast('サンプルのお店を消しました', '元に戻す', () => {
      state.stores = before; save(); refreshGenreSelectOptions(); renderAll();
    });
  }

  function addSamples(){
    if(state.stores.length > 0) return;
    SAMPLE_STORES.forEach(([name, genre, budget]) => {
      if(!state.genres.includes(genre)) state.genres.push(genre);
      state.stores.push({ id: uid(), name, budget, genre, tier: classifyTier(budget), visits: 0, favorite: 3, lastVisitAt: null, areas: [] });
    });
    save();
    haptic();
    refreshGenreSelectOptions();
    renderAll();
    showToast('サンプルを入れました。おみくじを引いてみましょう');
  }

  function toggleTier(tier){
    if(selectedTiers.has(tier)) selectedTiers.delete(tier); else selectedTiers.add(tier);
    haptic();
    renderAll();
  }

  function renderTierFilter(){
    const panel = document.getElementById('tierPanel');
    if(state.stores.length === 0){ panel.style.display = 'none'; return; }
    panel.style.display = 'block';
    const counts = { '安め':0, '普通':0, '高め':0 };
    state.stores.filter(s => inScene(s) && isEligible(s) && !excludedGenres.has(s.genre)).forEach(s => { if(counts[s.tier] != null) counts[s.tier]++; });
    const labels = { '安め':`お手軽<small class="tier-range">〜¥${TIER_LOW_MAX.toLocaleString()}</small>`, '普通':'普通<small class="tier-range">その間</small>', '高め':`ご褒美<small class="tier-range">¥${TIER_HIGH_MIN.toLocaleString()}〜</small>` };
    document.getElementById('tierChips').innerHTML = ['安め','普通','高め'].map(t => `
      <button class="chip tappable${selectedTiers.has(t)?' excluded':''}" onclick="toggleTier('${t}')">
        <span class="box">${selectedTiers.has(t) ? '✓' : ''}</span>
        <span>${labels[t]}</span>
        <span class="pct">${counts[t]}店</span>
      </button>`).join('');
  }

