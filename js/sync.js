  /* ================= アカウント・端末間同期 ================= */
  // Googleログイン（IDトークン）→ APIがセッショントークンを発行 → state全体をクラウドに保存。
  // ログインしない場合は従来どおり localStorage のみで動作する。
  const API_BASE = 'https://meshi-api.takstore.workers.dev';
  const GOOGLE_CLIENT_ID = '276283944715-5uvt5kqpogs9tgg67jpcofm7qpjvgevm.apps.googleusercontent.com';  // 公開して問題ないOAuthクライアントID
  const SESSION_KEY = 'meshi-session';
  const SYNC_META_KEY = 'meshi-sync-meta';   // { version }
  const SYNC_DIRTY_KEY = 'meshi-sync-dirty';

  let session = null;
  try{ session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); }catch(e){}
  let syncing = false;
  let syncTimer = null;

  function getMeta(){ try{ return JSON.parse(localStorage.getItem(SYNC_META_KEY) || 'null'); }catch(e){ return null; } }
  function setMeta(m){ try{ localStorage.setItem(SYNC_META_KEY, JSON.stringify(m)); }catch(e){} }
  function isDirty(){ return localStorage.getItem(SYNC_DIRTY_KEY) === '1'; }
  function markDirty(){ if(session){ try{ localStorage.setItem(SYNC_DIRTY_KEY, '1'); }catch(e){} } }
  function clearDirty(){ try{ localStorage.removeItem(SYNC_DIRTY_KEY); }catch(e){} }

  function setSyncStatus(text, isErr){
    const el = document.getElementById('syncStatus');
    if(!el) return;
    el.textContent = text;
    el.className = 'sync-status' + (isErr ? ' err' : '');
  }

  function hasLocalData(){
    return state.stores.length > 0 || state.history.length > 0;
  }

  // 両方に変更がある場合の統合（削除の完全な伝播はせず、データを失わない方向に倒す）
  function mergeStates(a, b){
    // 別々の端末で同じお店を登録していた場合は、1件にまとめる（同じ端末内の同名は、そのまま残す）
    const aIds = new Set((a.stores||[]).map(s => s.id));
    const bIds = new Set((b.stores||[]).map(s => s.id));
    const idMap = new Map();
    const takenA = new Set();
    const bStores = (b.stores||[]).map(s => {
      if(aIds.has(s.id)) return s;
      const n = normName(s.name);
      const twin = n && (a.stores||[]).find(x => !bIds.has(x.id) && !takenA.has(x.id) && normName(x.name) === n);
      if(!twin) return s;
      takenA.add(twin.id); idMap.set(s.id, twin.id);
      return { ...s, id: twin.id, areas: [...new Set([...(twin.areas||[]), ...(s.areas||[])])] };
    });
    const remapHist = (h) => idMap.has(h.storeId) ? { ...h, storeId: idMap.get(h.storeId) } : h;
    b = { ...b, stores: bStores, history: (b.history||[]).map(remapHist) };
    const byId = new Map();
    for(const s of [...(a.stores||[]), ...(b.stores||[])]){
      const cur = byId.get(s.id);
      const skips = Math.max(s.skips||0, cur ? (cur.skips||0) : 0);
      if(!cur || (s.visits||0) > (cur.visits||0)) byId.set(s.id, { ...s, skips });
      else byId.set(s.id, { ...cur, skips });
    }
    const hist = new Map();
    for(const h of [...(a.history||[]), ...(b.history||[])]){
      const cur = hist.get(h.id);
      if(!cur || (h.editedAt||0) > (cur.editedAt||0)) hist.set(h.id, h);   // 金額を直した方を残す
    }
    const history = [...hist.values()].sort((x,y)=> String(y.date).localeCompare(String(x.date))).slice(0, HISTORY_MAX);
    const genres = [...new Set([...(a.genres||[]), ...(b.genres||[])])];
    const maxMap = (m1, m2) => {
      const out = {...(m1||{})};
      for(const [k,v] of Object.entries(m2||{})) out[k] = Math.max(out[k]||0, v);
      return out;
    };
    return {
      stores: [...byId.values()],
      history,
      genres: genres.length ? genres : DEFAULT_GENRES.slice(),
      areas: normAreas([...(Array.isArray(a.areas) ? a.areas : DEFAULT_AREAS), ...(Array.isArray(b.areas) ? b.areas : [])]),
      visitCounter: Math.max(a.visitCounter||0, b.visitCounter||0),
      genreCooldowns: maxMap(a.genreCooldowns, b.genreCooldowns),
      tierCooldowns: maxMap(a.tierCooldowns, b.tierCooldowns),
      monthlyBudget: a.monthlyBudget > 0 ? a.monthlyBudget : (b.monthlyBudget > 0 ? b.monthlyBudget : null),
      household: normalizeHousehold(a.household || b.household),
    };
  }

  function adoptState(next){
    next.areas = normAreas(next.areas);
    state = next;
    saveLocal();
    refreshGenreSelectOptions();
    renderAll();
  }

  let API_TIMEOUT_MS = 15000;
  async function api(path, opts){
    // 電波が悪いと fetch は長く待ち続け、「同期中…」のまま止まってしまう。時間を区切って失敗扱いにする。
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), API_TIMEOUT_MS);
    try{
      const res = await fetch(API_BASE + path, {
        ...opts,
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: 'Bearer ' + session.token } : {}) },
      });
      let body = null;
      try{ body = await res.json(); }catch(e){}
      return { status: res.status, body };
    }finally{
      clearTimeout(timer);
    }
  }

  function updateAccountUI(){
    const panel = document.getElementById('accountPanel');
    if(!GOOGLE_CLIENT_ID){ panel.style.display = 'none'; return; }
    panel.style.display = '';
    document.getElementById('accountLoggedOut').style.display = session ? 'none' : '';
    document.getElementById('accountLoggedIn').style.display = session ? '' : 'none';
    if(session){
      document.getElementById('accountName').textContent = session.user.name || 'ログイン中';
      document.getElementById('accountEmail').textContent = session.user.email || '';
    }
    document.getElementById('accountTitle').textContent = session ? '☁️ ログイン中' + (session.user.email ? '：' + session.user.email : '') : '☁️ ログインして、データをバックアップ';
    if(session) loadBilling(); else renderPro();
  }

  function scheduleSync(){
    if(!session) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => syncNow(true), 1500);
  }

  // pull → 必要ならマージ → push。サーバー側の version で競合を検出する。
  async function syncNow(silent){
    if(!session || syncing) return;
    syncing = true;
    if(!silent) setSyncStatus('同期中…');
    try{
      let done = false;
      for(let attempt = 0; attempt < 3; attempt++){
        const got = await api('/data', { method: 'GET' });
        if(got.status === 401){ logout(true); return; }
        if(got.status !== 200) throw new Error('pull ' + got.status);
        const server = got.body;
        const meta = getMeta();
        const known = meta ? meta.version : -1;

        if(server.data && server.version !== known){
          // サーバー側に未取得の更新がある
          if(!hasLocalData()) adoptState({ ...state, ...server.data });
          else if(!meta || isDirty()) adoptState({ ...state, ...mergeStates(state, server.data) });
          else adoptState({ ...state, ...server.data });
        }

        const needPush = isDirty() || !server.data || (server.data && !meta);
        if(!needPush){ setMeta({ version: server.version }); done = true; break; }

        const put = await api('/data', { method: 'PUT', body: JSON.stringify({ data: state, baseVersion: server.version }) });
        if(put.status === 200){ setMeta({ version: put.body.version }); clearDirty(); done = true; break; }
        if(put.status === 409) continue;   // 他の端末が先に更新 → 取り直してマージ
        if(put.status === 401){ logout(true); return; }
        throw new Error('push ' + put.status);
      }
      if(!done) throw new Error('conflict');   // 他の端末と更新が重なり続けた。「同期済み」とは表示しない
      setSyncStatus('同期済み ' + new Date().toLocaleTimeString('ja-JP', { hour:'2-digit', minute:'2-digit' }));
    }catch(e){
      setSyncStatus('同期できませんでした。通信を確認してください（データはこの端末に保存されています）', true);
    }finally{
      syncing = false;
    }
  }

  async function onGoogleCredential(resp){
    setSyncStatus('ログイン中…');
    try{
      const r = await fetch(API_BASE + '/auth/google', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: resp.credential }),
      });
      if(!r.ok) throw new Error('auth ' + r.status);
      const body = await r.json();
      session = { token: body.token, user: body.user };
      track('login_success');
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      try{ localStorage.removeItem(SYNC_META_KEY); }catch(e){}   // 初回は必ず統合する
      markDirty();
      updateAccountUI();
      await syncNow();
    }catch(e){
      setSyncStatus('ログインに失敗しました。もう一度お試しください', true);
      showToast('ログインに失敗しました。もう一度お試しください');
    }
  }


