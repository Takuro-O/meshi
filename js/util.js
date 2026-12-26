  /* ---- 匿名の利用統計（どの機能が何回使われたかだけ。お店・位置・メールは送らない） ---- */
  const STATS_OFF_KEY = 'meshi-analytics-off';
  const DEVICE_KEY = 'meshi-did';
  function statsOn(){ try{ return localStorage.getItem(STATS_OFF_KEY) !== '1'; }catch(e){ return true; } }
  function setStats(on){
    try{ if(on) localStorage.removeItem(STATS_OFF_KEY); else localStorage.setItem(STATS_OFF_KEY, '1'); }catch(e){}
  }
  function deviceId(){
    try{
      let d = localStorage.getItem(DEVICE_KEY);
      if(!d){ d = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem(DEVICE_KEY, d); }
      return d;
    }catch(e){ return ''; }
  }
  function track(name){
    try{
      if(!statsOn() || !/^https?:$/.test(location.protocol) || ['localhost','127.0.0.1'].includes(location.hostname)) return;
      fetch(API_BASE + '/event', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ name, did: deviceId() }), keepalive: true }).catch(() => {});
    }catch(e){}
  }

  const TABS = ['home','stores','log','settings'];
  function showTab(name){
    if(!TABS.includes(name)) name = 'home';
    if(name !== 'home') track('tab_' + name);
    TABS.forEach(t => document.getElementById('tab-' + t).classList.toggle('active', t === name));
    document.querySelectorAll('#tabBar .tab-btn').forEach(b => {
      const on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      if(on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if(name === 'stores') syncAddPanel();
    window.scrollTo(0, 0);
  }

  // 自分のお店があれば登録フォームを閉じて一覧を見せる。0件・サンプルだけのときは開いておく
  function syncAddPanel(){
    const open = !state.stores.some(s => !SAMPLE_NAMES.has(s.name));
    document.getElementById('addBody').style.display = open ? 'flex' : 'none';
    document.getElementById('addIcon').style.transform = open ? 'rotate(180deg)' : '';
  }

  function toggleAcc(bodyId, iconId){
    const body = document.getElementById(bodyId);
    const icon = document.getElementById(iconId);
    const isOpen = body.style.display !== 'none';
    body.style.display = isOpen ? 'none' : 'flex';
    icon.style.transform = isOpen ? '' : 'rotate(180deg)';
    haptic();
  }

  // テキスト内容・属性値のどちらに埋め込んでも安全なようにエスケープする。
  // （DOM経由のtextContent→innerHTML変換だとクォートがエスケープされず、
  //   value="..." のような属性内に埋め込むと壊れることがあったため手動実装）
  function esc(str){
    return String(str)
      .replace(/&/g,'&amp;')
      .replace(/</g,'&lt;')
      .replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;')
      .replace(/'/g,'&#39;');
  }

  // onclick="fn('...')" のようにJS文字列リテラルの引数として埋め込む場合、
  // JS文字列としてのエスケープ（バックスラッシュ・シングルクォート）→
  // HTML属性としてのエスケープ（esc）の2段階が必要になる
  function jsArg(str){
    return esc(String(str).replace(/\\/g,'\\\\').replace(/'/g,"\\'"));
  }

  // お店の名前を「店名」と「支店名（○○店）」に分けて見せるための関数（表示専用。登録する名前は元のまま）。
  // 分けるのは、末尾が「○○店」で、その前が空白か（　）のとき。「ラーメン一番渋谷店」のように区切りがない名前は分けない。
  function splitStoreName(name){
    const full = String(name == null ? '' : name).trim();
    const done = (main, branch) => (main && branch) ? { main: main.trim(), branch: branch.trim() } : { main: full, branch: '' };
    let m = full.match(/^(.+?)\s*[（(]\s*([^（）()]{1,12}店)\s*[）)]$/);
    if(m) return done(m[1], m[2]);
    m = full.match(/^(.+?)[\s\u3000|｜/／]+([^\s\u3000|｜/／]{1,12}店)$/);
    if(m && m[2].length >= 2) return done(m[1], m[2]);
    return { main: full, branch: '' };
  }

  // 住所の頭の「日本、」を消して短くする（表示専用。登録する住所は元のまま）
  function tidyAddress(a){ return String(a == null ? '' : a).trim().replace(/^日本[、,]\s*/, ''); }

  // 課金などの飛び先は https のURLだけを開く（javascript: や data: は開かない）
  function isSafeRedirect(u){ return typeof u === 'string' && /^https:\/\//i.test(u); }

  // 現在地からのルート検索を開くURL（APIキー不要・無料）。出発地は省略＝現在地。
  // 近くの検索から登録した店は住所も付けて、同名店との取り違えを減らす。
  function routeUrl(store){
    const dest = store.addr ? store.name + ' ' + store.addr : store.name;
    // 場所IDがあれば、同名の別店舗と取り違えず、その店を指定できる
    return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(dest)
      + (store.placeId ? '&destination_place_id=' + encodeURIComponent(store.placeId) : '');
  }

