  function confirmVisit(){
    if(!result) return;
    track('visit');
    const tier = result.tier;
    state.visitCounter += 1;
    state.stores = state.stores.map(s => s.id === result.id ? {...s, visits: s.visits+1, lastVisitAt: state.visitCounter, skips: 0} : s);
    state.genreCooldowns[result.genre] = state.visitCounter;
    if(tier === '高め'){
      state.tierCooldowns[tier] = state.visitCounter;
    }
    const histId = uid();
    state.history.unshift({ id: histId, storeId: result.id, name: result.name, genre: result.genre, budget: result.budget, total: result.budget ? partyTotal(result.budget) : 0, party: normalizeHousehold(state.household), tier, date: new Date().toISOString() });
    state.history = state.history.slice(0, HISTORY_MAX);
    save();
    haptic('heavy');
    const visited = result;
    phase = 'idle';
    result = null;
    renderAll();
    const total = visited.budget ? partyTotal(visited.budget) : 0;
    const pace = budgetPace();
    decided = { name: visited.name, url: routeUrl(visited), total, histId, sub: '記録しました' + (total ? '（¥' + total.toLocaleString() + '）' : '') + (pace.status !== 'none' ? (pace.remaining >= 0 ? ' ・今月の残り ¥' + pace.remaining.toLocaleString() : ' ・今月の予算を超えました') : '') };
    renderMachine();
    if(!total){ openAmountSheet(histId, true); return; }   // 予算なしの店は、金額を聞く
  }

  /* ---- 金額の入力・修正（実際に払った合計） ---- */
  function closeAmountSheet(){ const el = document.getElementById('amountSheet'); if(el) el.remove(); }
  function openAmountSheet(histId, first){
    const h = state.history.find(x => x.id === histId);
    if(!h) return;
    closeAmountSheet();
    const cur = histAmount(h);
    const back = document.createElement('div');
    back.className = 'sheet-backdrop';
    back.id = 'amountSheet';
    back.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="金額">
      <h2>${first ? 'いくらでしたか？' : '金額を直す'}</h2>
      <p>${esc(h.name)} で払った、家族ぜんぶの合計（円）を入れてください。${first ? '分からなければ、金額なしで記録できます。' : ''}</p>
      <input id="amountInput" type="number" inputmode="numeric" min="0" max="1000000" step="1" placeholder="例：2400" value="${cur > 0 ? Number(cur) : ''}" style="padding:12px;border:1px solid var(--c-line);border-radius:12px;font-size:16px;">
      <div class="sheet-actions">
        <button class="primary tappable" onclick="saveAmount('${jsArg(histId)}')">記録する</button>
        <button class="text tappable" onclick="closeAmountSheet()">${first ? '金額なしで記録' : '閉じる'}</button>
      </div></div>`;
    back.addEventListener('click', (e) => { if(e.target === back) closeAmountSheet(); });
    document.body.appendChild(back);
    const input = document.getElementById('amountInput');
    if(input) setTimeout(() => input.focus(), 50);
  }
  function saveAmount(histId){
    const h = state.history.find(x => x.id === histId);
    if(!h) return;
    const v = Number(document.getElementById('amountInput').value);
    if(!Number.isFinite(v) || v < 0 || v > 1000000){ showToast('0〜1,000,000円で入れてください'); return; }
    h.total = Math.round(v);
    h.actual = true;
    h.editedAt = Date.now();
    save();
    closeAmountSheet();
    renderAll();
    showToast('金額を ¥' + h.total.toLocaleString() + ' にしました');
  }

  function closeDecided(){ decided = null; renderMachine(); }
  function dismissResult(){
    if(result) addSkip(result.id, 1);   // やめる＝その店は今日は気分じゃない
    phase = 'idle';
    result = null;
    renderMachine();
  }

