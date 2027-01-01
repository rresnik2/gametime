"use strict";
/* ============ Hosting on GameTime: sign-in, the stream channel and viewer omens (P3-GAME-08) ============
   The streamer's page hosts, as Ringward's does (P2-GAME-06, P2-GAME-07). The host signs in with their
   GameTime account, finds their stream of The Biosphere Realm, creates or reuses its game_sessions row and
   joins the private channel biosphere:<stream_id> (migration 20261208000300).

   Messages on that channel (payloads in snake_case, like the database):
   - in  omen         {request_id, viewer_id, kind, kingdom, by}   from the biosphere-omen Edge Function
                                            (P3-DATA-09, #179) with the service role; `by` is the viewer's
                                            username from profiles. request_id and viewer_id are optional.
   - out state        {kingdoms:[{name,people}], omens:[kind], omens_enabled, chaos_enabled, paused}
                                            what the app's Omen sheet shows; sent when it changes and
                                            every STATE_KEEPALIVE_MS for viewers who join late.
   - out omen_result  {request_id?, viewer_id?, by, kind, kingdom, result:'queued'|'refused', reason?}

   Every omen goes through the session adapter (src/session.js) like any viewer action: the kingdom and
   the kind must be on its lists, chaos needs the host's say-so, and the engine's cooldown and audience
   budget apply. The Chronicle names the viewer exactly as the function sent `by`; a `by` that isn't a
   valid GameTime username is dropped, never cleaned up into something else.

   No DOM and no Supabase here (host-panel.js and host-supabase.js do those), so this is tested in Node.
   Signed out or offline nothing here runs, and the game plays as it always has. */
const HOST=(()=>{
  /* profiles.username's own check (initial schema) */
  const USERNAME=/^[a-z0-9_]{3,20}$/;
  const KEY_MAX=24,KINGDOM_MAX=80;
  const NO_STREAM_RECHECK_MS=15000,STREAM_RECHECK_MS=30000,STATE_KEEPALIVE_MS=15000;
  const SESSION_ENDED='Your sign-in ended (signed out elsewhere or expired). Sign in again to keep hosting.';
  const GAME_SLUG='the-biosphere-realm';
  /* the engine member id of a viewer who sent omens over the channel */
  const viewerId=o=>`viewer:${o.viewer_id||o.by}`;

  /* backoff between reconnect attempts: 1 s, 2 s, 4 s … capped at 30 s */
  const retryDelayMs=attempt=>Math.min(30000,1000*2**Math.max(0,attempt-1));
  const message=err=>err&&err.message?err.message:'Something went wrong';

  /* an incoming omen payload, checked for shape only (the adapter checks what it means); null drops it */
  function parseOmen(p){
    if(!p||typeof p!=='object'||Array.isArray(p))return null;
    const {kind,kingdom,by}=p;
    if(typeof kind!=='string'||!kind||kind.length>KEY_MAX)return null;
    if(typeof kingdom!=='string'||!kingdom||kingdom.length>KINGDOM_MAX)return null;
    if(typeof by!=='string'||!USERNAME.test(by))return null;
    const o={kind,kingdom,by};
    /* the function also sends request_id and viewer_id (#179): kept to answer and to key the viewer */
    const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(v);
    if(p.request_id!=null){if(!id(p.request_id))return null;o.request_id=p.request_id}
    if(p.viewer_id!=null){if(!id(p.viewer_id))return null;o.viewer_id=p.viewer_id}
    return o;
  }

  /* ---------- the game side: omens in, state out, the host's switches ----------
     session: a GTEngine session of the Biosphere adapter, with the host joined as hostId.
     send(event,payload): broadcasts on the stream channel (a no-op while not connected).
     save({omens_enabled,chaos_enabled}): writes the switches to game_sessions; may return a promise.
     chaos(): whether chaos omens are on (SESSION.chaos); paused(): whether the world is paused. */
  function createGameHost({session,send,save,hostId='host',chaos,paused=()=>false}){
    let lastState='',applying=false,streamId=null;
    const switches=()=>({omens_enabled:!!session.settings().viewersEnabled,chaos_enabled:!!chaos()});

    function state(){
      const o=session.observe(null)||{};
      return {
        kingdoms:(o.kingdoms||[]).map(k=>({name:k.name,people:k.people})),
        omens:(o.omens||[]).slice(),
        ...switches(),
        /* a paused world refuses omens (the adapter's `available`), so the sheet can say so */
        paused:!!paused(),
      };
    }
    /* sends the state if it changed since the last send (or always, with force) */
    function syncState(force=false){
      const s=state();
      const json=JSON.stringify(s);
      if(!force&&json===lastState)return false;
      lastState=json;send('state',s);return true;
    }
    function persist(){
      if(applying||!streamId)return;
      try{const r=save(switches());if(r&&typeof r.catch==='function')r.catch(()=>{})}catch(e){}
    }
    /* the host flipped a switch (from the host panel or the local session panel): save it */
    const offControl=session.on('control',e=>{
      if(e.cmd==='chaos'||(e.cmd==='set'&&e.args&&e.args.key==='viewersEnabled'))persist();
    });

    /* connected to a stream. The first time for this stream, the switches saved in game_sessions win
       (a reload mid-stream keeps them); after a reconnect, what the host set in the meantime is saved. */
    const seen=new Set();
    function connected(id,saved){
      streamId=id;
      if(!seen.has(id)&&saved){
        seen.add(id);applying=true;
        try{
          session.control(hostId,'set',{key:'viewersEnabled',value:saved.omens_enabled!==false});
          session.control(hostId,'chaos',{on:!!saved.chaos_enabled});
        }finally{applying=false}
      }else{seen.add(id);persist()}
      lastState='';
    }
    function disconnected(){streamId=null}

    /* one omen from the channel: dropped if malformed, else submitted like any viewer's action */
    function receive(payload){
      const o=parseOmen(payload);
      if(!o)return {result:'dropped'};
      const id=viewerId(o);
      if(!session.member(id)){
        const j=session.join({id,role:'viewer',name:o.by});
        if(!j.ok)return reply(o,{ok:false,reasons:j.reasons||['cannot join']});
      }
      /* only kind and kingdom reach the game; nothing else in the payload does */
      return reply(o,session.submit(id,'omen',{kind:o.kind,kingdom:o.kingdom}));
    }
    function reply(o,r){
      const out={...(o.request_id?{request_id:o.request_id}:{}),...(o.viewer_id?{viewer_id:o.viewer_id}:{}),
        by:o.by,kind:o.kind,kingdom:o.kingdom,result:r.ok?'queued':'refused'};
      if(!r.ok)out.reason=(r.reasons&&r.reasons[0])||'refused';
      send('omen_result',out);
      return out;
    }

    return {state,syncState,receive,connected,disconnected,switches,stop(){offControl()}};
  }

  /* ---------- the connection: sign-in, stream, game_sessions row, channel ----------
     The same state machine as Ringward's host (games/ringward/src/host/host.ts), in plain JS.
     backend: {currentUser, onSignedOut, signIn, signOut, findStream, ensureSession, joinChannel(id,onStatus,onOmen)}
     (host-supabase.js; a fake in the tests). States:
       unconfigured | signed-out {error?} | signing-in | finding-stream {user} | no-stream {user}
       | joining {user,stream,switches} | connected {user,stream,switches}
       | reconnecting {user,stream,attempt,error} */
  function createConnection(onChange,timers={setTimeout:(f,ms)=>setTimeout(f,ms),clearTimeout:id=>clearTimeout(id)}){
    let backend=null,channel=null,timer=null,online=true,generation=0,stopAuth=null;
    /* self.onOmen(payload): set by the page; gets each `omen` broadcast from the current channel */
    const self={state:{kind:'unconfigured'},start,signIn,signOut,setOnline,send,onOmen:null};
    const set=s=>{self.state=s;onChange(s)};
    const hasUser=()=>'user' in self.state;

    async function start(b){
      backend=b;
      if(!b)return set({kind:'unconfigured'});
      if(stopAuth)stopAuth();
      stopAuth=b.onSignedOut(sessionEnded);
      const gen=generation;
      let user=null;
      try{user=await b.currentUser()}catch(e){user=null}
      if(gen!==generation)return;
      if(user)await connect(user);else set({kind:'signed-out'});
    }
    async function signIn(email,password){
      if(!backend||self.state.kind!=='signed-out')return;
      email=String(email||'').trim();
      if(!email||!password)return set({kind:'signed-out',error:'Enter your GameTime email and password.'});
      const gen=++generation;
      set({kind:'signing-in'});
      try{
        const user=await backend.signIn(email,password);
        if(gen!==generation)return;
        await connect(user);
      }catch(e){if(gen===generation)set({kind:'signed-out',error:message(e)})}
    }
    async function signOut(){
      if(!backend)return;
      reset();set({kind:'signed-out'});
      try{await backend.signOut()}catch(e){/* signed out here either way: the session was only kept in this tab */}
    }
    function sessionEnded(){
      if(!hasUser())return;
      reset();set({kind:'signed-out',error:SESSION_ENDED});
    }
    /* from the window's online/offline events */
    function setOnline(on){
      if(on===online)return;
      online=on;
      const user=hasUser()?self.state.user:null;
      if(!user)return;
      if(!on){const stream=self.state.stream||null;reset();set({kind:'reconnecting',user,stream,attempt:0,error:'Offline'})}
      else{reset();connect(user)}
    }
    /* sends on the channel when connected; false otherwise */
    function send(event,payload){
      if(self.state.kind!=='connected'||!channel)return false;
      channel.send(event,payload);return true;
    }

    async function connect(user){
      if(!backend)return;
      const attempt=self.state.kind==='reconnecting'?self.state.attempt:0;
      reset();
      const gen=generation;
      set({kind:'finding-stream',user});
      let stream,switches;
      try{
        /* a revoked or expired session still finds the stream (streams are public) but fails RLS on
           game_sessions, so check the session first instead of retrying forever */
        const current=await backend.currentUser();
        if(gen!==generation)return;
        if(!current)return sessionEnded();
        stream=await backend.findStream(user.id);
        if(gen!==generation)return;
        if(!stream){
          set({kind:'no-stream',user});
          timer=timers.setTimeout(()=>connect(user),NO_STREAM_RECHECK_MS);
          return;
        }
        switches=await backend.ensureSession(stream.id,user.id);
        if(gen!==generation)return;
      }catch(e){
        if(gen!==generation)return;
        return retry(user,null,attempt+1,message(e));
      }
      set({kind:'joining',user,stream,switches});
      let tries=attempt;
      channel=backend.joinChannel(stream.id,(status,detail)=>{
        if(gen!==generation)return;
        if(status==='joined'){
          tries=0;
          set({kind:'connected',user,stream,switches});
          scheduleRecheck(user,stream,switches,gen);
        }else retry(user,stream,tries+1,detail||(status==='closed'?'Channel closed':'Channel error'));
      },payload=>{if(gen===generation&&self.onOmen)self.onOmen(payload)});
    }
    function scheduleRecheck(user,stream,switches,gen){
      if(timer!==null)timers.clearTimeout(timer);
      timer=timers.setTimeout(()=>recheck(user,stream,switches,gen),STREAM_RECHECK_MS);
    }
    /* while connected, looks again now and then: the stream may have ended, or a newer one gone live */
    async function recheck(user,stream,switches,gen){
      if(!backend||gen!==generation)return;
      timer=null;
      let now;
      try{now=await backend.findStream(user.id)}
      catch(e){if(gen===generation)scheduleRecheck(user,stream,switches,gen);return}
      if(gen!==generation)return;
      if(!now||now.id!==stream.id)return void connect(user);
      if(now.status!==stream.status||now.title!==stream.title)set({kind:'connected',user,stream:now,switches});
      scheduleRecheck(user,now,switches,gen);
    }
    function retry(user,stream,attempt,error){
      reset();
      set({kind:'reconnecting',user,stream,attempt,error});
      if(!online)return; /* the 'online' event reconnects */
      timer=timers.setTimeout(()=>connect(user),retryDelayMs(attempt));
    }
    /* abandons whatever is in flight: timers, the channel and any pending async step */
    function reset(){
      generation++;
      if(timer!==null)timers.clearTimeout(timer);
      timer=null;
      const c=channel;channel=null;
      if(c)c.leave();
    }
    return self;
  }

  /* one status line and a detail line for the host panel */
  function describeState(s){
    const line=st=>`${st.title} (${st.status}) · biosphere:${st.id.slice(0,8)}…`;
    switch(s.kind){
      case 'unconfigured':return {label:'Host sign-in not set up',detail:'This build has no Supabase settings (SUPABASE_URL when it was built). The game plays as usual.',tone:'off'};
      case 'signed-out':return {label:'Signed out',detail:s.error||'Sign in with your GameTime account to take viewers’ omens. The game plays as usual without it.',tone:s.error?'warn':'off'};
      case 'signing-in':return {label:'Signing in…',detail:'',tone:'busy'};
      case 'finding-stream':return {label:'Looking for your stream…',detail:'',tone:'busy'};
      case 'no-stream':return {label:'No stream yet',detail:`Start a stream in GameTime with The Biosphere Realm as its game. Checking again every ${NO_STREAM_RECHECK_MS/1000} s.`,tone:'warn'};
      case 'joining':return {label:'Joining the channel…',detail:line(s.stream),tone:'busy'};
      case 'connected':return {label:'Connected',detail:line(s.stream),tone:'ok'};
      case 'reconnecting':return {label:s.attempt>0?`Reconnecting (try ${s.attempt})…`:'Reconnecting…',detail:`${s.error}. The world keeps going.`,tone:'warn'};
    }
    return {label:s.kind,detail:'',tone:'off'};
  }

  return {USERNAME,GAME_SLUG,NO_STREAM_RECHECK_MS,STREAM_RECHECK_MS,STATE_KEEPALIVE_MS,SESSION_ENDED,
    viewerId,retryDelayMs,parseOmen,createGameHost,createConnection,describeState};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=HOST;
