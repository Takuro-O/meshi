  function openSettings(){
    showTab('settings');
    const body = document.getElementById('settingsBody');
    body.style.display = 'flex';
    const fam = document.querySelector('#settingsBody .set-acc'); if(fam) fam.open = true;
    document.getElementById('settingsPanel').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderBudgetGoal(){
    const box = document.getElementById('goalBox');
    const goal = state.monthlyBudget;
    // 設定欄（折りたたみの中）の入力値を、入力中でなければ現在値に合わせる
    const gi = document.getElementById('goalInput');
    if(gi && document.activeElement !== gi) gi.value = goal > 0 ? String(goal) : '';
    document.getElementById('goalClearBtn').style.display = goal > 0 ? '' : 'none';

    if(!(goal > 0)){
      box.innerHTML = `<button class="goal-link tappable" onclick="openSettings()">🎯 今月の予算を決める ›</button>`;
      return;
    }
    const spent = monthSpent();
    const pct = Math.min(100, Math.round(spent / goal * 100));
    const pace = budgetPace();
    const remainText = pace.remaining >= 0
      ? `残り ¥${pace.remaining.toLocaleString()}`
      : `¥${Math.abs(pace.remaining).toLocaleString()} オーバー`;
    const notes = {
      relaxed: 'ペースは余裕あり。ご褒美の店も少し出やすくしています。',
      ok: 'ペースは順調です。',
      tight: 'ペースが速めです。ご褒美の店を出にくくしています。',
      over: '今月の予算を超えました。お手軽の店を優先して出しています。',
    };
    box.innerHTML = `
      <div class="goal-head"><span>🎯 今月の予算 ¥${goal.toLocaleString()}</span><button class="account-btn tappable" onclick="openSettings()">変更</button></div>
      <div class="goal-bar"><span class="${pace.status==='over'?'over':pace.status==='tight'?'warn':''}" style="width:${pct}%"></span></div>
      <div class="goal-sub"><b>¥${spent.toLocaleString()}</b> 使用（${pct}%）・${remainText}<br>${notes[pace.status] || ''}</div>`;
  }
  function saveGoal(){
    const v = Number(document.getElementById('goalInput').value);
    if(!(v > 0)){ showToast('金額を入力してください'); return; }
    state.monthlyBudget = Math.round(v);
    save();
    haptic();
    renderAll();
    showToast('今月の予算を ¥' + state.monthlyBudget.toLocaleString() + ' に設定しました');
  }
  function clearGoal(){
    state.monthlyBudget = null;
    save();
    renderAll();
  }

  function updateSetSummaries(){
    const set = (id, txt) => { const el = document.getElementById(id); if(el) el.textContent = txt; };
    const h = normalizeHousehold(state.household);
    set('sumFamily', `大人${h.adults}・子ども${h.children}／今月 ${state.monthlyBudget ? '¥' + state.monthlyBudget.toLocaleString() : '予算なし'}`);
    set('sumAreas', state.areas.length ? state.areas.join('・') : 'なし');
    set('sumGenres', `${state.genres.length}個`);
  }

  function renderHousehold(){
    const h = normalizeHousehold(state.household);
    document.getElementById('adultCount').textContent = h.adults;
    document.getElementById('childCount').textContent = h.children;
    const f = partyFactor();
    document.getElementById('householdNote').textContent = f === 1
      ? '予算は大人1人あたりで登録します。人数を入れると、家族の合計金額で記録します（子どもは大人の半額）。'
      : `1人あたりの金額の ${f} 倍で計算します（子どもは大人の半額）。例：1人 ¥1,000 → 家族 ¥${partyTotal(1000).toLocaleString()}`;
    updateSetSummaries();
  }
  function changeParty(kind, delta){
    const h = normalizeHousehold(state.household);
    h[kind] = h[kind] + delta;
    state.household = normalizeHousehold(h);
    save();
    haptic();
    renderAll();
  }

  function renderHow(){
    const c = document.getElementById('howCooldown'), t = document.getElementById('howTiers');
    if(c) c.textContent = COOLDOWN;
    if(t) t.textContent = `1人あたり ¥${TIER_LOW_MAX.toLocaleString()} 以下は「お手軽」、¥${TIER_HIGH_MIN.toLocaleString()} 以上は「ご褒美」、その間は「普通」です。`;
  }
  function closeAcc(bodyId, iconId){
    document.getElementById(bodyId).style.display = 'none';
    document.getElementById(iconId).style.transform = '';
  }
  let addPanelInit = false;
  function renderFilterPanel(){
    const wrap = document.getElementById('filterPanel');
    wrap.style.display = state.stores.length === 0 ? 'none' : 'block';
    const n = selectedTiers.size + excludedGenres.size;
    document.getElementById('filterTitle').textContent = '🎯 今日の絞り込み' + (n ? ' ・ 条件あり' : '');
  }
  /* ---- Pro・登録枠の共通設定（起動時の描画より前に必要なので、ここに置く） ---- */
  // 有料機能がそろうまで、購入ボタンと上限は出さない。テストするときだけ localStorage.setItem('meshi-pro-ui','1') で有効化。
  const PRO_UI_ENABLED = false;
  // テスト用: アドレスの末尾に ?pro-ui=1 を付けて開くと有効、?pro-ui=0 で無効（公開前に削除する）
  try{
    const q = new URLSearchParams(location.search).get('pro-ui');
    if(q === '1' || q === '0'){
      if(q === '1') localStorage.setItem('meshi-pro-ui','1'); else localStorage.removeItem('meshi-pro-ui');
      const u = new URL(location.href); u.searchParams.delete('pro-ui');
      history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
    }
  }catch(e){}
  const proUiOn = () => { if(PRO_UI_ENABLED) return true; try{ return localStorage.getItem('meshi-pro-ui') === '1'; }catch(e){ return false; } };
  let billing = null;   // { enabled, slotsEnabled, extraSlots, pro, status, cancelAtPeriodEnd, periodEnd }
  const FREE_STORES = 30;
  const EXTRA_SLOTS_KEY = 'meshi-extra-slots';   // 通信できないときも購入済みの枠を使えるよう、直近の値を控えておく
  const cachedExtraSlots = () => { try{ return Math.max(0, parseInt(localStorage.getItem(EXTRA_SLOTS_KEY), 10) || 0); }catch(e){ return 0; } };
  const extraSlots = () => (billing && Number.isInteger(billing.extraSlots)) ? billing.extraSlots : cachedExtraSlots();
  const slotLimit = () => FREE_STORES + extraSlots();
  const canAddStore = () => !proUiOn() || state.stores.length < slotLimit();
  const slotsLeft = () => Math.max(0, slotLimit() - state.stores.length);

  function renderSlotInfo(){
    const el = document.getElementById('slotInfo');
    if(!el) return;
    if(!proUiOn()){ el.style.display = 'none'; return; }
    el.style.display = '';
    const n = state.stores.length, lim = slotLimit();
    el.innerHTML = `登録 ${n} / ${lim} 件` + '<button class="tappable" onclick="openSlotsSheet()">枠を追加</button>';
  }

  /* ---- 場面（家・職場など） ---- */
  let addAreas = new Set(newStoreAreas());
  const sceneUsed = () => state.stores.some(s => storeAreas(s).length > 0);
  function sceneCount(a){ return state.stores.filter(s => !a || storeAreas(s).length === 0 || storeAreas(s).includes(a)).length; }
  function renderScene(){
    if(activeArea && !state.areas.includes(activeArea)){ activeArea = null; try{ localStorage.removeItem(AREA_KEY); }catch(e){} }
    const row = document.getElementById('sceneRow');
    const show = state.stores.length > 0 && state.areas.length > 0 && (sceneUsed() || activeArea);
    row.style.display = show ? '' : 'none';
    if(!show){ row.innerHTML = ''; return; }
    row.innerHTML = [`<button class="scene-chip tappable${activeArea ? '' : ' active'}" onclick="setScene(null)">すべて</button>`]
      .concat(state.areas.map(a => `<button class="scene-chip tappable${activeArea === a ? ' active' : ''}" onclick="setScene('${jsArg(a)}')">${esc(a)}<small>${sceneCount(a)}</small></button>`)).join('');
  }
  function setScene(a){
    activeArea = (a && a !== activeArea) ? a : null;
    if(activeArea) track('scene_set');
    try{ if(activeArea) localStorage.setItem(AREA_KEY, activeArea); else localStorage.removeItem(AREA_KEY); }catch(e){}
    addAreas = new Set(newStoreAreas());
    haptic();
    renderAll();
  }
  function renderAddAreaPick(){
    const el = document.getElementById('addAreaPick');
    if(!state.areas.length){ el.style.display = 'none'; return; }
    addAreas = new Set([...addAreas].filter(a => state.areas.includes(a)));
    el.style.display = '';
    el.innerHTML = `<span class="area-pick-label">場面<small>付けなければ、どこでも出ます</small></span>` + state.areas.map(a =>
      `<button type="button" class="scene-chip tappable${addAreas.has(a) ? ' active' : ''}" onclick="toggleAddArea('${jsArg(a)}')">${esc(a)}</button>`).join('');
  }
  function toggleAddArea(a){
    if(addAreas.has(a)) addAreas.delete(a); else addAreas.add(a);
    haptic();
    renderAddAreaPick();
  }
  function renderAreaSettings(){
    document.getElementById('areaChips').innerHTML = state.areas.map(a =>
      `<span class="genre-chip">${esc(a)}<button class="tappable" onclick="removeArea('${jsArg(a)}')">×</button></span>`).join('')
      || '<span class="budget-hint" style="margin:0;">場面はまだありません</span>';
    updateSetSummaries();
  }
  function addArea(){
    const input = document.getElementById('newAreaInput');
    const msgEl = document.getElementById('areaSettingsMsg');
    const val = input.value.trim();
    if(!val) return;
    const say = (t) => { msgEl.textContent = t; msgEl.style.display = 'block'; };
    if(state.areas.includes(val)) return say(`「${val}」はすでにあります`);
    if(state.areas.length >= AREA_MAX) return say(`場面は${AREA_MAX}個までです`);
    state.areas.push(val);
    save();
    haptic();
    input.value = '';
    msgEl.style.display = 'none';
    renderAll();
  }
  function removeArea(a){
    const used = state.stores.filter(s => storeAreas(s).includes(a)).length;
    state.areas = state.areas.filter(x => x !== a);
    state.stores = state.stores.map(s => storeAreas(s).includes(a) ? { ...s, areas: storeAreas(s).filter(x => x !== a) } : s);
    addAreas.delete(a);
    save();
    haptic('heavy');
    document.getElementById('areaSettingsMsg').style.display = 'none';
    renderAll();
    showToast(`場面「${a}」を削除しました` + (used ? `。${used}店のタグも外れました` : ''));
  }

  function renderAll(){
    renderScene();
    renderAddAreaPick();
    renderAreaSettings();
    renderSlotInfo();
    addPanelInit = true;
    renderFilterPanel();
    renderHow();
    renderMachine();
    renderHousehold();
    renderMonthSummary();
    renderBudgetGoal();
    renderTierFilter();
    renderExclude();
    renderGenreSettings();
    renderList();
    renderHistory();
  }

  document.getElementById('nameInput').addEventListener('input', updateAddBtn);
  document.getElementById('genreInput').addEventListener('change', updateAddBtn);

  // 予算系の入力欄（新規登録フォーム＋一覧の編集フォーム）は数字以外を弾く。
  // 編集フォームは動的に生成されるため、#app に委譲して1箇所でまとめて処理する。
  document.getElementById('app').addEventListener('input', (e) => {
    if(!e.target.matches('.numeric-input')) return;
    e.target.value = e.target.value.replace(/[^0-9]/g,'');
    if(e.target.id === 'budgetInput'){ updateAddBtn(); renderBudgetChips(); }
  });

  function updateAddBtn(){
    const nameInput = document.getElementById('nameInput');
    const budgetInput = document.getElementById('budgetInput');
    const genreInput = document.getElementById('genreInput');
    const parsed = parseStoreInput(nameInput.value, budgetInput.value, genreInput.value);
    document.getElementById('addBtn').disabled = !parsed;
  }

  refreshGenreSelectOptions();
  renderBudgetChips();
  renderAll();



