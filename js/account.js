  function logout(expired){
    session = null;
    billing = null;
    try{
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SYNC_META_KEY);
      localStorage.removeItem(SYNC_DIRTY_KEY);
      localStorage.removeItem(EXTRA_SLOTS_KEY);
      localStorage.removeItem(PRO_CACHE_KEY);
    }catch(e){}
    updateAccountUI();
    renderGoogleButton();
    if(expired){
      showToast('ログインの有効期限が切れました。設定からもう一度ログインしてください（データはこの端末に残っています）', null, null, 8000);
    }
  }

  function renderGoogleButton(){
    if(!GOOGLE_CLIENT_ID || session || !window.google || !google.accounts) return;
    google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: onGoogleCredential });
    const el = document.getElementById('googleBtn');
    el.innerHTML = '';
    google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'ja' });
  }

  function initAccount(){
    updateAccountUI();
    if(!GOOGLE_CLIENT_ID) return;
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client';
    sc.async = true;
    sc.onload = renderGoogleButton;
    document.head.appendChild(sc);
    if(session) syncNow(true);
    handleBillingReturn();
    window.addEventListener('online', () => { if(session && isDirty()) syncNow(true); });
    document.addEventListener('visibilitychange', () => {
      if(document.visibilityState === 'visible' && session){ syncNow(true); loadBilling(); }
    });
  }

  initAccount();
  document.getElementById('statsChk').checked = statsOn();
  track('app_open');

