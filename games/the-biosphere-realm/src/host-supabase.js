"use strict";
/* ============ The host's Supabase side (P3-GAME-08) ============
   The same project as the GameTime app, with only the public URL and publishable key (host-config.js).
   RLS and the Realtime policies (P2-DATA-08, P3-DATA-08) decide what the streamer may do; nothing here
   needs a secret. Uses supabase-js's browser build (vendor/), loaded by host-panel.js only when the
   streamer opens the host panel or a sign-in is already kept in this tab, so solo play never loads it.
   Ported from Ringward's games/ringward/src/host/supabase.ts. */
const HOST_SUPABASE=(()=>{
  const STORAGE_KEY='biosphere.host-auth';

  /* the sign-in is kept for this tab only (sessionStorage), so a reload mid-stream doesn't sign the host
     out, but nothing outlives the tab. Storage can be blocked (some OBS browser sources); then it lasts
     until the page reloads. */
  function tabStorage(){
    const memory=new Map();
    const session=()=>{try{return window.sessionStorage}catch(e){return null}};
    return {
      getItem:k=>{try{const v=session()&&session().getItem(k);return v!=null?v:memory.has(k)?memory.get(k):null}catch(e){return memory.has(k)?memory.get(k):null}},
      setItem:(k,v)=>{memory.set(k,v);try{session()&&session().setItem(k,v)}catch(e){}},
      removeItem:k=>{memory.delete(k);try{session()&&session().removeItem(k)}catch(e){}},
    };
  }
  /* whether this tab already holds a sign-in, without loading supabase-js */
  function hasKeptSignIn(){try{return !!window.sessionStorage.getItem(STORAGE_KEY)}catch(e){return false}}

  const toUser=u=>({id:u.id,email:u.email||null});
  /* Supabase auth errors, in words a streamer can act on */
  function signInMessage(status,text){
    if(/invalid login credentials/i.test(text))return 'Wrong email or password.';
    if(/email not confirmed/i.test(text))return 'Confirm your email first (check your inbox), then sign in.';
    if(status===429)return 'Too many tries. Wait a minute and try again.';
    if(/fetch|network/i.test(text))return 'Can’t reach GameTime. Check your connection.';
    return text||'Sign-in failed.';
  }
  /* errors that mean the session is gone for good (sign in again), not a network failure */
  const isAuthEnded=e=>e.name==='AuthSessionMissingError'||(e.status!==undefined&&e.status>=400&&e.status<500);

  /* lib: the supabase-js global (window.supabase) */
  function createBackend(url,key,lib){
    const client=lib.createClient(url,key,{auth:{storage:tabStorage(),storageKey:STORAGE_KEY,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
    let gameId=null;
    async function biosphereGameId(){
      if(gameId)return gameId;
      const {data,error}=await client.from('games').select('id').eq('slug',HOST.GAME_SLUG).maybeSingle();
      if(error)throw new Error(error.message);
      if(!data)throw new Error('The Biosphere Realm is missing from the games list');
      return gameId=data.id;
    }
    return {
      async currentUser(){
        /* getSession refreshes an expired token first; a revoked or expired refresh token clears the
           session (null, and SIGNED_OUT fires); a network failure is an error, not a sign-out */
        const {data,error}=await client.auth.getSession();
        if(data.session)return toUser(data.session.user);
        if(error&&!isAuthEnded(error))throw new Error(error.message||'Can’t reach GameTime');
        return null;
      },
      onSignedOut(fn){
        /* defer: Supabase holds a lock while it calls listeners */
        const {data}=client.auth.onAuthStateChange(ev=>{if(ev==='SIGNED_OUT')setTimeout(fn,0)});
        return ()=>data.subscription.unsubscribe();
      },
      async signIn(email,password){
        const {data,error}=await client.auth.signInWithPassword({email,password});
        if(error||!data.user)throw new Error(signInMessage(error&&error.status,(error&&error.message)||''));
        return toUser(data.user);
      },
      /* local scope: signs out this tab only, not the streamer's app sessions elsewhere */
      async signOut(){await client.auth.signOut({scope:'local'})},
      async findStream(userId){
        const game=await biosphereGameId();
        /* a live stream wins; else the newest pending one (created in the app, OBS not sending yet),
           which the channel policies let the owner join before going live */
        const newest=async status=>{
          const {data,error}=await client.from('streams').select('id, title, status')
            .eq('user_id',userId).eq('game_id',game).eq('status',status)
            .order('created_at',{ascending:false}).limit(1).maybeSingle();
          if(error)throw new Error(error.message);
          return data||null;
        };
        return (await newest('live'))||(await newest('pending'));
      },
      /* creates the stream's game_sessions row if it has none (ON CONFLICT DO NOTHING) and returns its switches */
      async ensureSession(streamId,userId){
        const up=await client.from('game_sessions').upsert({stream_id:streamId,host_id:userId},{onConflict:'stream_id',ignoreDuplicates:true});
        if(up.error)throw new Error(up.error.message);
        const {data,error}=await client.from('game_sessions').select('omens_enabled, chaos_enabled').eq('stream_id',streamId).maybeSingle();
        if(error)throw new Error(error.message);
        return data?{omens_enabled:data.omens_enabled!==false,chaos_enabled:!!data.chaos_enabled}:null;
      },
      /* the host panel's switches (column grants allow only these two, on the host's own row) */
      async saveSwitches(streamId,sw){
        const {error}=await client.from('game_sessions').update({omens_enabled:!!sw.omens_enabled,chaos_enabled:!!sw.chaos_enabled}).eq('stream_id',streamId);
        if(error)throw new Error(error.message);
      },
      /* joins biosphere:<stream_id>; onOmen gets every `omen` broadcast's payload */
      joinChannel(streamId,onStatus,onOmen){
        const channel=client.channel(`biosphere:${streamId}`,{config:{private:true,broadcast:{self:false}}});
        let left=false;
        channel.on('broadcast',{event:'omen'},msg=>{if(!left&&onOmen)onOmen(msg.payload)});
        (async()=>{
          /* private channels check the user's JWT against the Realtime policies */
          const {data}=await client.auth.getSession();
          await client.realtime.setAuth(data.session?data.session.access_token:null);
          if(left)return;
          channel.subscribe((status,err)=>{
            if(left)return;
            const s={SUBSCRIBED:'joined',CHANNEL_ERROR:'error',TIMED_OUT:'error',CLOSED:'closed'}[status];
            if(s)onStatus(s,(err&&err.message)||(status==='TIMED_OUT'?'Timed out joining the channel':undefined));
          });
        })().catch(e=>{if(!left)onStatus('error',e&&e.message||'Channel error')});
        return {
          send(event,payload){if(!left)channel.send({type:'broadcast',event,payload}).catch(()=>{})},
          leave(){left=true;client.removeChannel(channel)},
        };
      },
    };
  }
  return {STORAGE_KEY,createBackend,hasKeptSignIn};
})();
