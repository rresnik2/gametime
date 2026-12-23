"use strict";
/* ============ The host panel (P3-GAME-08) ============
   H opens it in a window of its own, so an OBS Window Capture of the game window never shows the
   streamer's email, the sign-in form or the switches (docs/obs-setup.md). Its parts:
   - sign-in with the streamer's GameTime account (public settings only: host-config.js),
   - the connection: stream, game_sessions row, channel biosphere:<stream_id> (host.js),
   - the switches: viewer omens and chaos omens, saved to game_sessions,
   - the last omens and refusals.
   Nothing here runs until the streamer presses H, or a sign-in kept in this tab is picked up after a
   reload. Signed out or offline the game plays exactly as without it. */
(()=>{
  if(typeof window==='undefined'||typeof document==='undefined'||typeof HOST==='undefined')return;
  const configured=()=>typeof HOST_CONFIG!=='undefined'&&!!HOST_CONFIG.url&&!!HOST_CONFIG.key;
  const LIB='vendor/supabase-js-2.119.0.umd.js';
  let conn=null,connecting=null,startError='',game=null,popup=null,ui=null,keepalive=null,stateTimer=null,saveNote='';
  const recent=[]; /* the last omens and refusals, newest first */

  /* ---------- starting the connection ---------- */
  let libLoading=null;
  function loadLib(){
    if(window.supabase&&window.supabase.createClient)return Promise.resolve(window.supabase);
    return libLoading||(libLoading=new Promise((ok,no)=>{
      const s=document.createElement('script');s.src=LIB;s.async=true;
      s.onload=()=>window.supabase?ok(window.supabase):no(new Error('supabase-js did not load'));
      s.onerror=()=>{libLoading=null;no(new Error('Could not load the sign-in library'))};
      document.head.appendChild(s);
    }));
  }
  function ensureConnection(){
    if(conn)return Promise.resolve(conn);
    return connecting||(connecting=(async()=>{
      const c=HOST.createConnection(onState);
      c.onOmen=p=>{if(game)note(game.receive(p))};
      if(!configured()){conn=c;await c.start(null);return c}
      try{c.backend=HOST_SUPABASE.createBackend(HOST_CONFIG.url,HOST_CONFIG.key,await loadLib())}
      catch(e){startError=e.message;render();return null} /* H tries again */
      finally{connecting=null}
      startError='';conn=c;
      window.addEventListener('online',()=>c.setOnline(true));
      window.addEventListener('offline',()=>c.setOnline(false));
      await c.start(c.backend);
      return c;
    })());
  }

  /* ---------- the game side: a session with the host in it, made when first connected ---------- */
  const HOST_ID='host';
  function ensureGame(){
    if(game)return game;
    if(typeof SESSION.create!=='function')return null; /* the engine didn't load: no shared session */
    const S=SESSION.live||SESSION.create();
    if(!S.host())S.join({id:HOST_ID,role:'host',name:'Host'});
    const hostId=S.host().id;
    game=HOST.createGameHost({
      session:S,hostId,chaos:SESSION.chaos,
      paused:()=>typeof speed!=='undefined'&&speed===0&&!(typeof warpLeft!=='undefined'&&warpLeft>0),
      send:(ev,p)=>conn&&conn.send(ev,p),
      save:sw=>{
        const st=conn&&conn.state;
        if(!st||st.kind!=='connected'||!conn.backend)return;
        return conn.backend.saveSwitches(st.stream.id,sw)
          .then(()=>{saveNote='';render()})
          .catch(e=>{saveNote=`Not saved yet (${e.message}); saved again when you reconnect.`;render()});
      },
    });
    /* applied omens, for the panel's list */
    S.on('applied',e=>{if(e.action==='omen'&&e.member)note({by:e.member.name,kind:e.args.kind,kingdom:e.result&&e.result.kingdom,result:'applied'})});
    return game;
  }

  function onState(s){
    if(s.kind==='joining'||s.kind==='connected'){
      const g=ensureGame();
      if(g&&s.kind==='connected'){
        g.connected(s.stream.id,s.switches);
        g.syncState(true);
        if(!stateTimer)stateTimer=setInterval(()=>{if(game)game.syncState(false)},1000);
        if(!keepalive)keepalive=setInterval(()=>{if(game)game.syncState(true)},HOST.STATE_KEEPALIVE_MS);
      }
    }else{
      if(game)game.disconnected();
      clearInterval(stateTimer);clearInterval(keepalive);stateTimer=keepalive=null;
    }
    render();
  }
  function note(r){
    if(!r||r.result==='queued')return;
    recent.unshift({...r,at:Date.now()});
    if(recent.length>8)recent.length=8;
    render();
  }

  /* ---------- the panel's window ---------- */
  const CSS=`body{margin:0;background:#17110d;color:#f4e7c8;font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}
  main{padding:12px 14px}h1{margin:0 0 8px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#c8b48f}
  .status{display:flex;align-items:center;gap:8px;font-weight:600}.dot{width:9px;height:9px;border-radius:50%;flex:none;background:#8a7a62}
  .dot.ok{background:#8cc7a8}.dot.warn{background:#e98a3c}.dot.busy{background:#e8cea0}
  .detail,.who,.note{margin:4px 0 0;color:#c8b48f;overflow-wrap:anywhere}.note.warn{color:#ffb38a}
  form{display:grid;gap:6px;margin-top:10px}input{font:inherit;padding:6px 8px;border-radius:5px;border:1px solid #6b5640;background:#0f0b08;color:#f4e7c8}
  button{font:inherit;font-weight:600;padding:6px 10px;border-radius:5px;border:0;cursor:pointer;background:#e98a3c;color:#17110d}
  button.secondary{background:transparent;color:#c8b48f;border:1px solid #6b5640}button:disabled{opacity:.5;cursor:default}
  fieldset{border:1px solid #6b5640;border-radius:6px;margin:12px 0 0;padding:8px 10px}legend{color:#c8b48f;padding:0 4px}
  label{display:flex;gap:8px;align-items:center;margin:4px 0}ol{margin:6px 0 0;padding-left:18px}li{margin:2px 0}
  .muted{color:#8a7a62}[hidden]{display:none!important}`;

  function openPanel(){
    const w=window.open('','biosphere-host','popup,width=380,height=640');
    if(!w){if(typeof toast==='function')toast('Allow pop-ups for this page to open the host panel (it opens in its own window so OBS doesn’t show it).');return}
    popup=w;build(w);w.focus();
    ensureConnection().then(render);
  }
  function build(w){
    const d=w.document;
    d.title='The Biosphere Realm: host';
    d.head.replaceChildren();d.body.replaceChildren();
    const st=d.createElement('style');st.textContent=CSS;d.head.appendChild(st);
    const mk=(tag,props={},kids=[])=>{const e=Object.assign(d.createElement(tag),props);e.append(...kids);return e};
    const dot=mk('span',{className:'dot'}),label=mk('span');
    const detail=mk('p',{className:'detail'}),who=mk('p',{className:'who'});
    const email=mk('input',{type:'email',placeholder:'GameTime email',autocomplete:'username',required:true});
    const pass=mk('input',{type:'password',placeholder:'Password',autocomplete:'current-password',required:true});
    const signInBtn=mk('button',{type:'submit',textContent:'Sign in'});
    const form=mk('form',{},[email,pass,signInBtn]);
    form.addEventListener('submit',e=>{e.preventDefault();if(conn){conn.signIn(email.value,pass.value);pass.value=''}});
    const signOutBtn=mk('button',{type:'button',className:'secondary',textContent:'Sign out'});
    signOutBtn.addEventListener('click',()=>conn&&conn.signOut());
    const omens=mk('input',{type:'checkbox'}),chaos=mk('input',{type:'checkbox'});
    omens.addEventListener('change',()=>{const S=SESSION.live;if(S&&S.host())S.control(S.host().id,'set',{key:'viewersEnabled',value:omens.checked});render()});
    chaos.addEventListener('change',()=>{const S=SESSION.live;if(S&&S.host())S.control(S.host().id,'chaos',{on:chaos.checked});render()});
    const saveP=mk('p',{className:'note warn'});
    const kingdoms=mk('p',{className:'note'});
    const switches=mk('fieldset',{},[mk('legend',{textContent:'Viewers'}),
      mk('label',{},[omens,d.createTextNode('Viewer omens (the Omen button in the app)')]),
      mk('label',{},[chaos,d.createTextNode('Chaos omens (lightning)')]),saveP,kingdoms]);
    const list=mk('ol');
    const log=mk('fieldset',{},[mk('legend',{textContent:'Last omens'}),list]);
    const foot=mk('p',{className:'note muted',textContent:'This window stays out of a Window Capture of the game. Closing it keeps the connection; H opens it again.'});
    d.body.append(mk('main',{},[mk('h1',{textContent:'Host · The Biosphere Realm'}),mk('div',{className:'status'},[dot,label]),detail,who,form,signOutBtn,switches,log,foot]));
    ui={w,dot,label,detail,who,form,signInBtn,signOutBtn,omens,chaos,saveP,kingdoms,switches,list,log};
    render();
  }
  function render(){
    if(!ui||!popup||popup.closed)return;
    const s=conn?conn.state:{kind:configured()?'signed-out':'unconfigured'};
    const t=!conn&&startError?{label:'Sign-in unavailable',detail:`${startError}. Press H to try again.`,tone:'warn'}:HOST.describeState(s);
    ui.dot.className=`dot ${t.tone}`;ui.label.textContent=t.label;ui.detail.textContent=t.detail;
    ui.who.textContent=s.user?`Signed in as ${s.user.email||'your GameTime account'}`:'';
    ui.form.hidden=!conn||(s.kind!=='signed-out'&&s.kind!=='signing-in');
    ui.signInBtn.disabled=s.kind==='signing-in';
    ui.signOutBtn.hidden=!s.user;
    const S=SESSION.live,on=s.kind==='connected'&&S&&S.host();
    ui.switches.hidden=ui.log.hidden=!on;
    if(on){
      ui.omens.checked=!!S.settings().viewersEnabled;ui.chaos.checked=!!SESSION.chaos();
      ui.saveP.textContent=saveNote;ui.saveP.hidden=!saveNote;
      const st=game?game.state():null;
      ui.kingdoms.textContent=st?`Kingdoms viewers can pick: ${st.kingdoms.map(k=>k.name).join(', ')||'none yet'}`:'';
      ui.list.replaceChildren(...(recent.length?recent:[{none:true}]).map(r=>{
        const li=ui.w.document.createElement('li');
        li.textContent=r.none?'None yet.':r.result==='applied'?`${r.by}: ${r.kind} → ${r.kingdom}`:r.result==='dropped'?'A malformed omen was dropped':`${r.by}: ${r.kind} refused (${r.reason})`;
        return li;
      }));
    }
  }

  /* ---------- wiring ---------- */
  document.addEventListener('keydown',e=>{
    if(e.key!=='h'&&e.key!=='H')return;
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    const t=e.target;
    if(t&&t.closest&&t.closest('input,textarea,[contenteditable]'))return;
    openPanel();
  });
  window.addEventListener('pagehide',()=>{try{if(popup&&!popup.closed)popup.close()}catch(e){}});
  /* a sign-in kept in this tab (a reload mid-stream): reconnect without waiting for H */
  if(configured()&&HOST_SUPABASE.hasKeptSignIn())ensureConnection();
  window.gtHost={open:openPanel,get state(){return conn?conn.state:null}}; /* for the console */
})();
