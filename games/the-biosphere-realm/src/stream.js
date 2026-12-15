"use strict";
/* ============ Stream view (P3-GAME-07, #131): readable on a phone through OBS ============
   ?stream (or V) turns it on. The GameTime feed fits a 1920x1080 capture into a ~390 px wide card
   (about a fifth of its size) and a landscape phone shows it at about 0.4x, so the desktop layout's
   11-15 px map labels and 13 px panel text can't be read there. In the stream view:
   - a banner over the top of the map carries the status line someone who swipes in reads first
     (decision 012): the year, how many kingdoms, whether there is war, the largest kingdom and the
     war, and for a few seconds the latest big event (an omen with the viewer's name, a war, a fall).
     Its first line is sized to stay readable in the feed card;
   - kingdom labels and floating texts on the map are drawn about twice as large;
   - the overview panel on the right is folded away (the Overview button opens it), so the map gets
     the width.
   The banner sits at the top: the app draws the streamer's name and title over the bottom of the
   video and its buttons down the right edge. */
const STREAM=(()=>{
  const EVENT_MS=9000;
  /* the banner's lines from the world as it is; pure, so tested headless */
  function lines(){
    const live=tribes.filter(T=>T.alive&&T.pop>0).sort((a,b)=>b.pop-a.pop);
    const y=year();
    if(!live.length)return {main:`Year ${y} · the world waits for its first people`,detail:''};
    const n=wars.length;
    const main=`Year ${y} · ${live.length} ${live.length===1?'kingdom':'kingdoms'} · ${n?`${n} ${n===1?'war':'wars'}`:'at peace'}`;
    const top=live[0],w=wars[0];
    const detail=`Largest: ${top.title} (${top.pop})`+(w?` · War: ${tribes[w.a].title} vs ${tribes[w.b].title}`:'');
    return {main,detail};
  }
  /* a log line worth a banner: big news (red/gold lines from the sim) and viewers' omens */
  const OMEN=/ sent (rain|harvest|festival|a herd|lightning) to the /;
  const news=e=>e&&(OMEN.test(e.m)||/war broke out|holy war|has fallen into ruin|made peace|sealed an alliance|decrees for|golden age dawned|all wars ended/i.test(e.m));

  let on=false,bar=null,mainEl=null,detailEl=null,eventEl=null,shown=null,shownAt=0,timer=null;
  function build(){
    if(bar||typeof document==='undefined')return;
    const stage=document.getElementById('stage');if(!stage)return;
    bar=document.createElement('div');bar.className='stream-bar';bar.setAttribute('aria-live','off');
    mainEl=document.createElement('p');mainEl.className='sb-main';
    detailEl=document.createElement('p');detailEl.className='sb-detail';
    eventEl=document.createElement('p');eventEl.className='sb-event';
    bar.append(mainEl,detailEl,eventEl);stage.appendChild(bar);
  }
  function paint(){
    if(!on||!bar)return;
    const l=lines();
    mainEl.textContent=l.main;detailEl.textContent=l.detail;detailEl.hidden=!l.detail;
    const e=typeof logs!=='undefined'?logs.find(news):null;
    if(e&&e!==shown){shown=e;shownAt=Date.now();eventEl.textContent=e.m}
    eventEl.hidden=!shown||Date.now()-shownAt>EVENT_MS;
  }
  function set(v){
    on=!!v;
    if(typeof document==='undefined')return;
    const app=document.querySelector('.app');if(app)app.classList.toggle('stream',on);
    build();if(bar)bar.hidden=!on;
    /* the event already in the log when the view turns on isn't news */
    shown=typeof logs!=='undefined'?logs.find(news)||null:null;
    clearInterval(timer);timer=on?setInterval(paint,500):null;paint();
    if(typeof resize==='function')try{resize()}catch(e){}
  }
  /* sizes the map draws with: larger in the stream view */
  const labelPx=(pz,dpr)=>on?Math.round(Math.max(22*dpr,Math.min(30*dpr,pz*9))):Math.round(Math.max(11*dpr,Math.min(15*dpr,pz*5)));
  const floatMinPx=dpr=>(on?20:9)*dpr;

  return {lines,news,set,toggle:()=>set(!on),get on(){return on},labelPx,floatMinPx};
})();
if(typeof location!=='undefined'&&/[?&]stream(=|&|$)/.test(location.search||''))setTimeout(()=>STREAM.set(true),0);
