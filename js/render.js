  function renderMachine(){
    const box = document.getElementById('box');
    const resultArea = document.getElementById('resultArea');
    const spinBtn = document.getElementById('spinBtn');
    const list = candidates();

    box.classList.toggle('shaking', phase === 'drawing');
    // 結果を出している間は、おみくじ箱と押せない「引く」ボタンを隠して、結果を主役にする
    const revealed = phase === 'revealed' && !!result;
    box.style.display = revealed ? 'none' : '';
    spinBtn.style.display = revealed ? 'none' : '';

    if(phase === 'drawing') resultArea.innerHTML = `<div class="slip-rising"></div>`;
    else if(revealed) resultArea.innerHTML = revealedHtml(list);
    else if(decided) resultArea.innerHTML = decidedHtml();
    else if(state.stores.length === 0) resultArea.innerHTML = firstGuideHtml();
    else resultArea.innerHTML = idleStatusHtml(list);

    spinBtn.disabled = list.length === 0 || phase !== 'idle';
    spinBtn.textContent = phase === 'drawing' ? shakeText : 'おみくじを引く';
    spinBtn.style.opacity = phase === 'drawing' ? '0.85' : '1';
  }

  // 結果（おみくじの紙とボタン）
  function revealedHtml(list){
    const tier = result.tier;
    const resultName = splitStoreName(result.name);   // ○○店は2行目に
    return `
      <div class="reveal-wrap">
        <div class="slip-card">
          <div class="hanko">${TIER_MARK[tier] || '並'}</div>
          <span class="fortune">${esc(resultPhrase)}</span>
          <span class="name mg-display">${esc(resultName.main)}</span>
          ${resultName.branch ? `<span class="branch">${esc(resultName.branch)}</span>` : ''}
          <span class="genre">${esc(result.genre)}</span>
          ${resultWhy ? `<span class="why">${esc(resultWhy)}</span>` : ''}
          ${result.budget ? `<span class="budget">1人あたり ¥${result.budget.toLocaleString()}${partyFactor() !== 1 ? ` ・ 家族 ¥${partyTotal(result.budget).toLocaleString()}` : ''}</span>` : ''}
        </div>
        <div class="reveal-actions">
          <button class="btn-confirm tappable" onclick="confirmVisit()">✔ ここに決めた</button>
        </div>
        <p class="reveal-hint">決めると、行った記録に残ります</p>
        <div class="reveal-links">
          <a class="btn-route tappable" href="${esc(routeUrl(result))}" target="_blank" rel="noopener noreferrer" onclick="track('route_click')">🧭 ルート</a>
          ${list.some(s => s.id !== result.id) ? `<button class="btn-route tappable" onclick="reroll()">🔄 引き直す</button>` : ''}
          <button class="btn-route tappable" onclick="shareResult(this)">📤 シェア</button>
          ${list.some(s => s.id !== result.id) ? '' : `<button class="btn-skip-link tappable" onclick="dismissResult()">今日はやめる</button>`}
        </div>
      </div>`;
  }

  // 「ここに決めた」直後の案内
  function decidedHtml(){
    const decidedName = splitStoreName(decided.name);
    return `
      <div class="decided">
        <div class="decided-title">✔ 決まり！いってらっしゃい</div>
        <div class="decided-name mg-display">${esc(decidedName.main)}</div>
        ${decidedName.branch ? `<div class="decided-branch">${esc(decidedName.branch)}</div>` : ''}
        <div class="decided-sub">${esc(decided.sub)}</div>
        <div class="decided-actions">
          <a class="btn-route tappable" href="${esc(decided.url)}" target="_blank" rel="noopener noreferrer" onclick="track('route_click')">🧭 ルートを開く</a>
          ${decided.histId ? `<button class="btn-route tappable" onclick="openAmountSheet('${jsArg(decided.histId)}', false)">${decided.total ? '金額を直す' : '金額をあとで入れる'}</button>` : ''}
          <button class="btn-skip-link tappable" onclick="closeDecided()">閉じる</button>
        </div>
      </div>`;
  }

  // お店が1件もないときの、はじめての案内
  function firstGuideHtml(){
    return `
      <div class="guide">
        <div class="guide-title mg-display">はじめての方へ</div>
        <ol class="guide-steps">
          <li><b>お店を登録</b><span>よく行く・行きたいお店を入れます</span></li>
          <li><b>おみくじを引く</b><span>★が多いお店ほど出やすくなります</span></li>
          <li><b>行ったら「行った」</b><span>記録が残って、続けて同じ店が出ません</span></li>
        </ol>
        <button class="btn-sample-main tappable" onclick="addSamples()">まずはサンプルで試す</button>
        <button class="btn-sample tappable" onclick="showTab('stores')">自分のお店を登録する</button>
      </div>`;
  }

  // 引く前の一言（候補の数・絞り込みの状況）
  function idleStatusHtml(list){
    // お店が0件のときは、はじめての案内（firstGuideHtml）を出すので、ここには来ない
    const msg = list.length > 0
      ? `候補 ${list.length} 店` + (excludedGenres.size > 0 ? ` ・ ${excludedGenres.size}ジャンル除外中` : '') + (selectedTiers.size > 0 ? ` ・ 価格帯：${[...selectedTiers].join('・')}` : '') + (activeArea ? ` ・ 場面：${esc(activeArea)}` : '')
      : 'いまの条件に合うお店がありません。場面・ジャンル・価格帯の絞り込みを外してみましょう';
    const few = state.stores.length < 3 && !state.stores.some(isSampleStore)
      ? `<span class="guide-more">あと${3 - state.stores.length}店ほど登録すると、選ぶ楽しさが出ます</span>` : '';
    return `<span class="status-text">${msg}</span>${few}`;
  }

  function eligibleGenres(){
    const counts = new Map();
    state.stores.filter(s => inScene(s) && isEligible(s)).forEach(s => {
      counts.set(s.genre, (counts.get(s.genre) || 0) + 1);
    });
    return [...counts.entries()]
      .map(([genre, count]) => ({ genre, count }))
      .sort((a,b) => b.count - a.count);
  }

  function renderExclude(){
    const panel = document.getElementById('excludePanel');
    const chips = document.getElementById('excludeChips');
    if(state.stores.length === 0){
      panel.style.display = 'none';
      return;
    }
    panel.style.display = 'block';
    const genres = eligibleGenres();
    if(genres.length === 0){
      chips.innerHTML = `<p class="empty-text">最近行ったお店ばかりです。新しいお店を登録するか、条件を変えてみましょう</p>`;
      return;
    }
    chips.innerHTML = genres.map(({genre, count}) => `
      <button class="chip tappable${excludedGenres.has(genre)?' excluded':''}" onclick="toggleExcludeGenre('${jsArg(genre)}')">
        <span class="box">${excludedGenres.has(genre) ? '✓' : ''}</span>
        <span>${esc(genre)}</span>
        <span class="pct">${count}店</span>
      </button>`).join('');
  }

  function renderList(){
    renderSampleBanner();
    document.getElementById('listTitle').textContent = `登録店一覧 ・ ${state.stores.length}件`;
    const body = document.getElementById('listBody');
    if(state.stores.length === 0){
      body.innerHTML = `<p class="empty-text">まだお店が登録されていません</p>`;
      return;
    }
    const sorted = [...state.stores].sort((a,b)=>(b.favorite||1)-(a.favorite||1));
    body.innerHTML = sorted.map(s => {
      if(s.id === editingId){
        return `
        <div class="store-row">
          <div class="store-edit">
            <input id="edit-name-${esc(s.id)}" type="text" value="${esc(s.name)}" placeholder="店名">
            <select id="edit-genre-${esc(s.id)}">${genreOptionsHtml(s.genre)}</select>
            <input id="edit-budget-${esc(s.id)}" type="text" inputmode="numeric" class="numeric-input" value="${esc(s.budget || '')}" placeholder="1人あたりの予算（円）">
            ${state.areas.length ? `<div id="edit-areas-${esc(s.id)}" class="area-pick"><span class="area-pick-label">場面<small>付けなければ、どこでも出ます</small></span>${state.areas.map(a => `<button type="button" class="scene-chip tappable${storeAreas(s).includes(a) ? ' active' : ''}" data-area="${esc(a)}" onclick="this.classList.toggle('active')">${esc(a)}</button>`).join('')}</div>` : ''}
            <div class="store-edit-actions">
              <button class="btn-save-edit tappable" onclick="saveEdit('${jsArg(s.id)}')">保存</button>
              <button class="btn-cancel-edit tappable" onclick="cancelEdit()">キャンセル</button>
            </div>
          </div>
        </div>`;
      }

      const storeLeft = storeCooldownLeft(s);
      const genreLeft = genreCooldownLeft(s);
      const tierLeft = tierCooldownLeft(s);
      const tier = s.tier;
      const stars = [1,2,3,4,5].map(i =>
        `<span class="star tappable${i<=(s.favorite||0)?' filled':''}" onclick="setFavorite('${jsArg(s.id)}',${i})">★</span>`
      ).join('');

      let cooldownHtml = '';
      if(storeLeft > 0){
        cooldownHtml = `<span class="cooldown-tag">最近行ったので、あと${storeLeft}回は出ません</span>`;
      }else if(genreLeft > 0){
        cooldownHtml = `<span class="cooldown-tag">同じジャンルが続かないよう、あと${genreLeft}回は出ません</span>`;
      }else if(tierLeft > 0){
        cooldownHtml = `<span class="cooldown-tag">ご褒美が続かないよう、あと${tierLeft}回は出ません</span>`;
      }

      return `
      <div class="store-row">
        <div class="store-row-top">
          <span class="name">${esc(s.name)}</span>
          <div class="store-row-actions">
            <a class="icon-btn map tappable" href="${esc(routeUrl(s))}" target="_blank" rel="noopener noreferrer" aria-label="ルートを検索" onclick="track('route_click')">🧭</a>
            <button class="icon-btn edit tappable" onclick="startEdit('${jsArg(s.id)}')">✏️</button>
            <button class="icon-btn del tappable" onclick="removeStore('${jsArg(s.id)}')">🗑</button>
          </div>
        </div>
        <div class="store-row-sub">
        <div class="store-row-meta">
          <span class="nw"><span class="tier-dot ${tier}" style="display:inline-block;margin-right:5px;vertical-align:middle"></span>${esc(s.genre)} ・ ${s.budget ? '¥' + s.budget.toLocaleString() + (partyFactor() !== 1 ? '/人' : '') : '予算未設定'} ・ ${Number(s.visits) || 0}回</span>
          ${s.budget && partyFactor() !== 1 ? `<span>家族 ¥${partyTotal(s.budget).toLocaleString()}</span>` : ''}
          ${storeAreas(s).filter(a => state.areas.includes(a)).map(a => `<span class="area-tag">${esc(a)}</span>`).join('')}
        </div>
        <span class="stars" role="group" aria-label="好み">${stars}</span>
        </div>
        ${cooldownHtml}
        ${(s.skips||0) >= 2 ? `<button class="skip-tag tappable" onclick="resetSkips('${jsArg(s.id)}')" title="タップで元に戻す">「引き直す」が続いたので出にくくなっています（タップで戻す）</button>` : ''}
      </div>`;
    }).join('');
  }

  let histShowAll = false;
  function renderHistory(){
    const body = document.getElementById('histBody');
    if(state.history.length === 0){
      body.innerHTML = `<p class="empty-text">まだ行った記録がありません</p>`;
      return;
    }
    const rows = histShowAll ? state.history : state.history.slice(0, 30);
    body.innerHTML = rows.map(h => {
      const d = new Date(h.date);
      const dateStr = d.toLocaleDateString('ja-JP', { month:'short', day:'numeric' });
      const amt = histAmount(h);
      const amtLabel = amt > 0 ? (h.actual ? '¥' : '約¥') + amt.toLocaleString() : '金額なし';
      return `<div class="hist-row"><span class="name">${esc(h.name)}${h.genre ? `<span class="genre-txt">${esc(h.genre)}</span>` : ''}</span><button class="hist-amt tappable${amt > 0 ? '' : ' none'}" onclick="openAmountSheet('${jsArg(h.id)}', false)" aria-label="金額を直す">${amtLabel}</button><span class="date">${dateStr}</span></div>`;
    }).join('') + (!histShowAll && state.history.length > 30 ? `<button class="text tappable" style="padding:10px;font-size:13px;color:var(--c-sub);" onclick="histShowAll=true;renderHistory()">さらに表示（残り${state.history.length - 30}件）</button>` : '');
  }

