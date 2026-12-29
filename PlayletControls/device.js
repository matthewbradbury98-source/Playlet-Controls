'use strict';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const clean = (v, max) => typeof v === 'string' ? v.replace(/[\x00-\x1f]/g,' ').trim().slice(0,max) : '';
function videoPayload(m) {
  if (!['play','queue'].includes(m?.action) || typeof m.videoId !== 'string' ||
      !/^[A-Za-z0-9_-]{11}$/.test(m.videoId)) throw Error('Select a YouTube video first.');
  const item = {type:'video', videoId:m.videoId, title:clean(m.title,200) || m.videoId};
  if (clean(m.author,120)) item.author=clean(m.author,120);
  if (m.action==='play' && Number.isFinite(m.timestamp) && m.timestamp>0)
    item.timestamp=Math.min(604800, Math.floor(m.timestamp));
  if (Number.isFinite(m.duration) && m.duration>=1 && m.duration<604800)
    item.lengthSeconds=Math.round(m.duration);
  return item;
}
async function request(url, init={}, timeout=3500) {
  if(!url.startsWith('https://www.youtube.com/api/lounge/')){
    if(!roku)throw Error(setupHint);
    const dest=new URL(url);
    if(dest.protocol!=='http:'||dest.hostname!==roku||dest.username||dest.password||
       !(dest.port==='8888'||dest.port==='8060'&&appId)||!await chrome.permissions.contains(hostGrant(roku)))
      throw Error('Reconnect your Roku in Settings.');
  }
  return fetch(url,{ ...init, signal:AbortSignal.timeout(timeout), redirect:'error',
    credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store' });
}
async function readQueue() {
  if(!roku)throw Error(setupHint);
  try {
    const r=await request(base);
    if (r.ok) {
      const q=await r.json();
      if (validQueue(q)) {
        // Roku's JSON encoder can lower-case associative array keys.
        const normalise = v => v && ({...v,videoId:v.videoId ?? v.videoid});
        return {items:q.items.map(normalise),index:q.index,nowPlaying:normalise(q.nowPlaying ?? q.nowplaying)};
      }
    }
  } catch {}
  throw Error('Open Playlet on your Roku and check your Wi-Fi. Expected '+roku+'.');
}
const currentId = q => q.nowPlaying?.videoId || q.items[q.index]?.videoId;
const ahead = (q,id) => q.items.findIndex((v,i)=> i>q.index && v?.videoId===id);
async function change(m, allowLaunch=true) {
  const item=videoPayload(m), play=m.action==='play';
  const before=await connected(allowLaunch);
  if (!play && ahead(before,item.videoId)>=0) return {ok:true,duplicate:true};
  let r;
  try {
    r=await request(base+(play?'/play':''),{
      method:'POST', headers:{'Content-Type':'application/json','X-Playlet':'1'},
      body:JSON.stringify(item)
    },5500);
  } catch {} // Never retry a write if the response was lost.
  if (r && !r.ok) throw Error('Playlet declined the request ('+r.status+').');
  for (const pause of [130,300,600,950,1400]) {
    await wait(pause);
    let q;
    try {q=await readQueue();} catch {break;}
    if (play && currentId(q)===item.videoId && (currentId(before)!==item.videoId ||
        q.index!==before.index || q.items.length>before.items.length))
      return {ok:true};
    if (!play && (ahead(q,item.videoId)>=0 ||
        (q.items.length>before.items.length && currentId(q)===item.videoId))) return {ok:true};
  }
  throw Error('Could not confirm the change. Check the Playlet queue before retrying.');
}
const validId=x=>typeof x==='string'&&/^[-_a-zA-Z0-9]{11}$/.test(x);
const fmtTime=s=>[Math.floor(s/3600),Math.floor(s/60)%60,Math.floor(s)%60].slice(s>=3600?0:1).map((n,i)=>i?String(n).padStart(2,'0'):String(n)).join(':');
async function rokuRequest(path,post=false){
  if(!appId)throw Error('Advanced remote controls are off. Open Playlet on your TV.');
  const r=await request(ecp+path,post?{method:'POST',body:''}:{},3000);
  if(!r.ok)throw Error('Roku rejected the remote request ('+r.status+'). Check mobile app control on Roku.');
  return r.text();
}
async function foreground(){
  return activeChannel(await rokuRequest('query/active-app'));
}
async function requirePlaylet(){
  if(!appId){await readQueue();return}
  const app=await foreground();
  if(app.id!==appId||app.name.toLowerCase()!=='playlet')throw Error('Open Playlet first. Other Roku apps are protected.');
}
async function launch(explicit){
  const app=await foreground();
  if(app.id!==appId||app.name.toLowerCase()!=='playlet'){
    const home=app.home||/^(Roku|Home|Roku Home|Home Screen)$/i.test(app.name)||app.id==='Roku';
    if(app.id==='dev'||!home)throw Error('Other apps are protected. Return to Roku Home to launch Playlet.');
    await rokuRequest('launch/'+appId,true);
  }
  for(let i=0;i<25;i++){
    await wait(500);
    try{return await readQueue()}catch{}
  }
  throw Error('Playlet has not connected yet. Check the TV.');
}
async function connected(allowLaunch){
  try{return await readQueue()}catch(e){
    if(!appId||!allowLaunch||!chrome.storage?.local||(await chrome.storage.local.get('autoLaunch')).autoLaunch===false)throw e;
    return launch(false);
  }
}
function parsePlayer(xml){
  const ms=key=>Number(xml.match(new RegExp('<'+key+'>\\s*([0-9]+)'))?.[1]||0)/1000;
  return {state:xml.match(/<player\b[^>]*\bstate="([a-z]+)"/i)?.[1]||'unknown',
    app:xml.match(/<plugin\b[^>]*\bid="([^"]+)"/i)?.[1],position:ms('position'),duration:ms('duration'),
    live:/<is_live[^>]*>\s*true/i.test(xml),error:/<player\b[^>]*error="true"/i.test(xml)};
}
async function player(){return parsePlayer(await rokuRequest('query/media-player'))}
const ready=p=>!!appId&&p?.app===appId&&!p.error&&['play','pause'].includes(p.state);
const playable=p=>ready(p)&&!p.live&&p.duration>0&&p.position>=0&&p.position<p.duration;
const compact=x=>x&&({videoId:x.videoId,title:clean(x.title,200)||x.videoId,author:clean(x.author,120)});
const stamp=q=>JSON.stringify([q.index,q.nowPlaying?.videoId||'',q.items.map(x=>x?.videoId)]);
const upcoming=q=>q.items.slice(Math.max(0,q.index+1));
async function queueView(){
  const [q,p]=await Promise.all([readQueue(),player().catch(()=>null)]);
  return {ok:true,current:compact(q.nowPlaying),upcoming:upcoming(q).map(compact),stamp:stamp(q),history:Math.max(0,q.index+(q.nowPlaying?0:1)),player:ready(p)&&q.nowPlaying?p:null};
}
async function remoteKey(key){
  if(!['Play','InstantReplay','Back'].includes(key))throw Error('Unsupported remote action.');
  await requirePlaylet();
  await rokuRequest('keypress/'+key,true);
}
async function togglePlayback(id,from){
  const [q,p]=await Promise.all([readQueue(),player()]);
  if(!id||q.nowPlaying?.videoId!==id||!ready(p)||p.state!==from)throw Error('Playback changed. Refresh the controls.');
  await remoteKey('Play');
  for(let i=0;i<8;i++){await wait(300);const a=await player();if(ready(a)&&a.state===(from==='play'?'pause':'play'))return a}
  throw Error('Roku did not confirm the playback change.');
}
async function control(m){
  const [q,p]=await Promise.all([readQueue(),player()]);
  if(!m.videoId||q.nowPlaying?.videoId!==m.videoId||!ready(p))throw Error('Refresh the current video first.');
  if(m.key==='toggle'){
    const after=await togglePlayback(m.videoId,m.from);
    return {ok:true,message:after.state==='play'?'Playing on Roku':'Paused on Roku'};
  }
  if(m.key==='rewind'){
    if(!playable(p)||p.state!=='play'||p.position<2)throw Error('Start the video and wait a few seconds first.');
    await remoteKey('InstantReplay');
    for(let i=0;i<8;i++){await wait(300);const a=await player();if(ready(a)&&a.position<p.position-1)return {ok:true,message:'Rewound to '+fmtTime(a.position)}}
    throw Error('Replay sent. Roku did not confirm a backward seek.');
  }
  if(m.key==='mac'){
    if(!playable(p))throw Error('Resume is available for recorded videos.');
    const at=p.state==='play'?await togglePlayback(m.videoId,'play'):p;
    if(!playable(at)||(await readQueue()).nowPlaying?.videoId!==m.videoId)throw Error('The video changed. Try again.');
    const url='https://www.youtube.com/watch?v='+m.videoId+'&t='+Math.floor(at.position)+'s';
    try{await chrome.tabs.create({url,active:true})}catch(e){if(p.state==='play')await togglePlayback(m.videoId,'pause').catch(()=>{});throw e}
    return {ok:true,message:'Opened here at '+fmtTime(at.position)};
  }
  throw Error('Unknown playback control.');
}
// Playlet 0.48 has append/play/clear but no atomic move or removal.
// Only accept a subsequence/permutation of the current upcoming IDs.
function plan(q,p,m){
  if(m.stamp!==stamp(q))throw Error('The queue changed on the TV. Refresh before editing.');
  if(q.items.some(v=>!validId(v?.videoId)||v.type&&v.type!=='video')||q.index< -1||q.index>=q.items.length)throw Error('Cannot safely edit these queue entries.');
  if(q.nowPlaying&&(!playable(p)||q.items[q.index]?.videoId!==q.nowPlaying.videoId))throw Error('Wait for a recorded video to start before editing.');
  if(!q.nowPlaying&&(!p||!['close','stop','none'].includes(p.state)))throw Error('Cannot safely confirm an idle player.');
  let rest=upcoming(q).map(compact);
  const ordered=m.order;
  if(!Array.isArray(ordered)||new Set(ordered).size!==ordered.length||ordered.some(i=>!Number.isInteger(i)||i<0||i>=rest.length))throw Error('Invalid selection.');
  const initial={current:compact(q.nowPlaying),position:p?.position||0,paused:p?.state==='pause',items:rest};
  const desired={...initial,items:ordered.map(i=>rest[i])};
  if(m.skip){
    if(!q.nowPlaying||ordered[0]!==0||!rest.length||ordered.length!==rest.length||ordered.some((x,i)=>x!==i))throw Error('No next video.');
    desired.current=desired.items.shift();desired.position=0;desired.paused=false;
  }
  return {initial,desired};
}
async function clearChecked(expected){
  await requirePlaylet();
  if(stamp(await readQueue())!==expected)throw Error('Queue changed. No edit applied.');
  const response=await request(base,{method:'DELETE',headers:{'X-Playlet':'1'}});
  if(!response.ok)throw Error('Playlet refused the edit.');
  for(let i=0;i<10;i++){await wait(130);let q=await readQueue();if(!q.nowPlaying&&q.index===-1&&!q.items.length)return}
  throw Error('Cannot confirm that Playlet is ready.');
}
function represents(q,s){
  const expected=[...(s.current?[s.current]:[]),...s.items].map(x=>x.videoId);
  return q.index===(s.current?0:-1)&&(q.nowPlaying?.videoId||null)===(s.current?.videoId||null)&&JSON.stringify(q.items.map(x=>x.videoId))===JSON.stringify(expected);
}
async function rebuild(target){
  let running={current:null,items:[]};
  async function add(v,play){
    if(!represents(await readQueue(),running))throw Error('The queue changed during the edit.');
    const item=videoPayload({...v,action:play?'play':'queue',timestamp:play?target.position:0});
    const r=await request(base+(play?'/play':''),{method:'POST',headers:{'Content-Type':'application/json','X-Playlet':'1'},body:JSON.stringify(item)},5500).catch(()=>null);
    if(r&&!r.ok)throw Error('Playlet refused this video.');
    if(play)running.current=v;else running.items.push(v);
    for(let i=0;i<10;i++){await wait(160);if(represents(await readQueue(),running))return}
    throw Error('Playlet did not confirm the new order.');
  }
  if(target.current)await add(target.current,true);
  if(target.current&&target.paused){
    let confirmed=false;
    for(let i=0;i<35;i++){
      await wait(400);const p=await player();if(!ready(p)||p.position+3<target.position)continue;
      if(p.state==='play')await togglePlayback(target.current.videoId,'play');
      confirmed=true;break;
    }
    if(!confirmed)throw Error('Check the pause state on the TV.');
  }
  for(const v of target.items)await add(v,false);
  if(!represents(await readQueue(),target))throw Error('Queue changed. Check the new order.');
}
function partialOf(q,target){
  if(!q.items.length)return !q.nowPlaying;
  const count=q.items.length-(target.current?1:0);
  return count>=0&&count<=target.items.length&&represents(q,{...target,items:target.items.slice(0,count)});
}
async function revise(m){
  const [q,p]=await Promise.all([readQueue(),player()]);
  const {initial,desired}=plan(q,p,m);
  if(!m.skip&&m.order.length===initial.items.length&&m.order.every((x,i)=>x===i))return {ok:true,message:'No changes.'};
  await chrome.storage.session.set({repair:{initial,desired,until:Date.now()+600000}});
  try{
    await clearChecked(stamp(q));
    await rebuild(desired);
  }catch(err){
    const cur=await readQueue().catch(()=>null);
    if(cur&&stamp(cur)===stamp(q)){await chrome.storage.session.remove('repair');throw err}
    if(cur&&partialOf(cur,desired)){
      try{
        if(cur.items.length)await clearChecked(stamp(cur));
        await rebuild(initial);
        await chrome.storage.session.remove('repair');
        throw Error('Could not apply the edit. Restored the original up next list.');
      }catch(e){if(e.message.includes('Restored the original'))throw e}
    }
    throw Error('Edit interrupted. Check the TV and use Restore queue if available.');
  }
  await chrome.storage.session.remove('repair');
  return {ok:true,message:m.skip?'Skipped to the next video.':'New order verified on Roku.'};
}
async function repair(){
  const x=(await chrome.storage.session.get('repair')).repair;
  const q=await readQueue();
  if(!x||Date.now()>x.until||!partialOf(q,x.desired))throw Error('The queue changed or the recovery period expired.');
  if(q.items.length)await clearChecked(stamp(q));
  await rebuild(x.initial);
  await chrome.storage.session.remove('repair');
  return {ok:true,message:'Restored the previous up next list.'};
}
