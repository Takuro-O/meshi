  const BUDGET_PRESETS = [500, 1000, 2000];   // お手軽 / 普通 / ご褒美 の目安
  function renderBudgetChips(){
    const cur = Number(document.getElementById('budgetInput').value) || 0;
    document.getElementById('budgetChips').innerHTML = BUDGET_PRESETS.map(v =>
      `<button type="button" class="budget-chip tappable${cur===v?' active':''}" onclick="pickBudget(${v})">約¥${v.toLocaleString()}</button>`
    ).join('');
  }
  function pickBudget(v){
    const el = document.getElementById('budgetInput');
    el.value = (Number(el.value) === v) ? '' : String(v);   // もう一度押すと解除
    renderBudgetChips();
    updateAddBtn();
    haptic();
  }

  function storeCooldownLeft(store){
    if(store.lastVisitAt == null) return 0;
    return Math.max(0, COOLDOWN - (state.visitCounter - store.lastVisitAt));
  }

  function genreCooldownLeft(store){
    const g = state.genreCooldowns[store.genre];
    if(g == null) return 0;
    return Math.max(0, COOLDOWN - (state.visitCounter - g));
  }

  function tierCooldownLeft(store){
    if(store.tier !== '高め') return 0; // 高め以外は連続してもOKとする（ユーザーの意向）
    const t = state.tierCooldowns[store.tier];
    if(t == null) return 0;
    return Math.max(0, COOLDOWN - (state.visitCounter - t));
  }

  function cooldownLeft(store){
    return Math.max(storeCooldownLeft(store), genreCooldownLeft(store), tierCooldownLeft(store));
  }

  function isEligible(store){
    return cooldownLeft(store) === 0;
  }

  function candidates(){
    return state.stores.filter(s => inScene(s) && !excludedGenres.has(s.genre) && (selectedTiers.size === 0 || selectedTiers.has(s.tier)) && isEligible(s));
  }

  function refreshGenreSelectOptions(){
    const sel = document.getElementById('genreInput');
    const current = state.genres.includes(sel.value) ? sel.value : null;
    sel.innerHTML = `<option value="" disabled${current ? '' : ' selected'}>ジャンルを選択</option>` + genreOptionsHtml(current);
    updateAddBtn();
  }

  // 一覧の編集フォームを開いたままジャンル設定を変更した場合、
  // 入力中の店名・予算はそのままに、ジャンルの選択肢だけをその場で更新する
  function refreshOpenEditGenreSelect(){
    if(editingId == null) return;
    const sel = document.getElementById('edit-genre-' + editingId);
    if(!sel) return;
    const current = state.genres.includes(sel.value) ? sel.value : state.genres[0];
    sel.innerHTML = genreOptionsHtml(current);
  }

  function renderGenreSettings(){
    updateSetSummaries();
    const chips = document.getElementById('genreChips');
    chips.innerHTML = state.genres.map(g => {
      const locked = g === 'その他';
      return `<span class="genre-chip${locked ? ' locked' : ''}">${esc(g)}${locked ? '' : `<button class="tappable" onclick="removeGenre('${jsArg(g)}')">×</button>`}</span>`;
    }).join('');
  }

  function addGenre(){
    const input = document.getElementById('newGenreInput');
    const msgEl = document.getElementById('genreSettingsMsg');
    const val = input.value.trim();
    if(!val) return;
    if(state.genres.includes(val)){
      msgEl.textContent = `「${val}」はすでにあります`;
      msgEl.style.display = 'block';
      return;
    }
    const otherIdx = state.genres.indexOf('その他');
    if(otherIdx >= 0) state.genres.splice(otherIdx, 0, val);
    else state.genres.push(val);
    save();
    haptic();
    input.value = '';
    msgEl.style.display = 'none';
    renderGenreSettings();
    refreshGenreSelectOptions();
    refreshOpenEditGenreSelect();
  }

  function removeGenre(g){
    if(g === 'その他') return;
    const msgEl = document.getElementById('genreSettingsMsg');
    const inUse = state.stores.filter(s => s.genre === g).length;
    if(inUse > 0){
      msgEl.textContent = `「${g}」は${inUse}店で使われているため削除できません。先に一覧でジャンルを変更してください`;
      msgEl.style.display = 'block';
      return;
    }
    state.genres = state.genres.filter(x => x !== g);
    save();
    haptic('heavy');
    msgEl.style.display = 'none';
    renderGenreSettings();
    refreshGenreSelectOptions();
    refreshOpenEditGenreSelect();
  }
  function setFavorite(id, level){
    state.stores = state.stores.map(s => s.id === id ? { ...s, favorite: level } : s);
    save();
    haptic();
    renderAll();
  }

  function parseStoreInput(name, budgetStr, genre){
    const trimmedName = (name || '').trim();
    const raw = String(budgetStr || '').trim();
    const budget = raw === '' ? null : Number(raw);
    if(!trimmedName || !genre) return null;
    if(budget !== null && (Number.isNaN(budget) || budget <= 0)) return null;
    return { name: trimmedName, budget, genre };
  }

  // 同じお店かどうかの判定用。全角/半角・大文字/小文字・空白・記号の違いを無視する
  function normName(s){
    return String(s || '').normalize('NFKC').toLowerCase().replace(/[\s・･·\-–—_.,，、。()（）「」『』"'!！?？~〜]/g, '');
  }
  function findDuplicate(name, exceptId){
    const n = normName(name);
    if(!n) return null;
    return state.stores.find(s => s.id !== exceptId && normName(s.name) === n) || null;
  }
  function closeDupSheet(){ const el = document.getElementById('dupSheet'); if(el) el.remove(); }
  function openDupSheet(dup, okLabel, onOk){
    closeDupSheet();
    const back = document.createElement('div');
    back.className = 'sheet-backdrop';
    back.id = 'dupSheet';
    const info = [dup.genre, dup.budget ? '¥' + dup.budget.toLocaleString() : null, dup.visits ? dup.visits + '回行った' : null].filter(Boolean).join('・');
    back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="同じ名前のお店">
      <h2>同じ名前のお店があります</h2>
      <p>「${esc(dup.name)}」は、すでに登録されています。<br>${esc(info)}</p>
      <p>支店など、別のお店なら、そのまま登録できます。</p>
      <div class="sheet-actions">
        <button class="text tappable" onclick="closeDupSheet()">登録しない</button>
        <button class="primary tappable" id="dupOk">${esc(okLabel)}</button>
      </div></div>`;
    back.addEventListener('click', (e) => { if(e.target === back) closeDupSheet(); });
    document.body.appendChild(back);
    document.getElementById('dupOk').onclick = () => { closeDupSheet(); onOk(); };
  }

  function addStore(){
    const nameInput = document.getElementById('nameInput');
    const budgetInput = document.getElementById('budgetInput');
    const genreInput = document.getElementById('genreInput');
    const parsed = parseStoreInput(nameInput.value, budgetInput.value, genreInput.value);
    if(!parsed) return;
    if(!canAddStore()){ openSlotsSheet(); return; }
    const dup = findDuplicate(parsed.name);
    if(dup){ openDupSheet(dup, '別のお店として登録', () => commitAddStore(parsed)); return; }
    commitAddStore(parsed);
  }
  function commitAddStore(parsed){
    const nameInput = document.getElementById('nameInput');
    const budgetInput = document.getElementById('budgetInput');
    const genreInput = document.getElementById('genreInput');
    const tier = classifyTier(parsed.budget);
    state.stores.push({ id: uid(), ...parsed, tier, visits: 0, favorite: 3, lastVisitAt: null, areas: [...addAreas] });
    track('store_add');
    save();
    nameInput.value = '';
    budgetInput.value = '';
    renderBudgetChips();
    genreInput.selectedIndex = 0;
    addAreas = new Set(newStoreAreas());
    haptic();
    renderAll();
    showToast('「' + parsed.name + '」を登録しました');
    maybeShowNudge();
  }

  function removeStore(id){
    const idx = state.stores.findIndex(s => s.id === id);
    if(idx < 0) return;
    const removed = state.stores[idx];
    state.stores = state.stores.filter(s => s.id !== id);
    if(editingId === id) editingId = null;
    save();
    haptic('heavy');
    renderAll();
    showToast('「' + removed.name + '」を削除しました', '元に戻す', () => {
      if(state.stores.some(s => s.id === removed.id)) return;
      state.stores.splice(Math.min(idx, state.stores.length), 0, removed);
      save();
      refreshGenreSelectOptions();
      renderAll();
    });
  }

  function startEdit(id){
    editingId = id;
    renderList();
  }

  function cancelEdit(){
    editingId = null;
    renderList();
  }

  function saveEdit(id){
    const nameEl = document.getElementById('edit-name-' + id);
    const budgetEl = document.getElementById('edit-budget-' + id);
    const genreEl = document.getElementById('edit-genre-' + id);
    const parsed = parseStoreInput(nameEl.value, budgetEl.value, genreEl.value);
    if(!parsed) return;
    const dup = findDuplicate(parsed.name, id);
    const cur = state.stores.find(s => s.id === id);
    if(dup && cur && normName(cur.name) !== normName(parsed.name)){ openDupSheet(dup, 'このまま保存', () => commitEdit(id, parsed)); return; }
    commitEdit(id, parsed);
  }
  function commitEdit(id, parsed){
    const tier = classifyTier(parsed.budget);
    const areasBox = document.getElementById('edit-areas-' + id);   // IDに記号が含まれても動くよう、セレクターではなくIDで探す
    const areas = areasBox ? [...areasBox.querySelectorAll('.scene-chip.active')].map(b => b.dataset.area) : [];
    state.stores = state.stores.map(s => s.id === id ? { ...s, ...parsed, tier, areas } : s);
    save();
    haptic();
    editingId = null;
    renderAll();
  }

  function toggleExcludeGenre(genre){
    if(excludedGenres.has(genre)) excludedGenres.delete(genre); else excludedGenres.add(genre);
    haptic();
    renderAll();
  }

