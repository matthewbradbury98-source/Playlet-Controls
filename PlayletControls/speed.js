'use strict';
// Playlet's normal queue API has no speed method. Pair only to a Playlet TV
// session, and match its current video with the local player before each write.
const rates=[1,1.25,1.5,1.75,2],loungeRoot='https://www.youtube.com/api/lounge/';
const linkHint='Open Settings to reconnect automatically or enter a TV code.';
const speedKey=q=>q.index+':'+q.nowPlaying?.videoId;
const validSpeed=value=>rates.includes(value);
async function loungeRequest(path,body){
  let r;
  try{
    r=await request(loungeRoot+path,body?{method:'POST',body:new URLSearchParams(body)}:{},8500);
  }catch{throw Error('Could not reach YouTube TV controls. Check your connection.')}
  if(!r.ok){
    if(path.startsWith('pairing/'))throw Error('TV code refused. Get a fresh code from Playlet.');
    if(!body?.clientDisconnectReason&&[400,401,403,410].includes(r.status)&&!await savedRoku())await session.remove('tvLink');
    throw Error('YouTube TV connection failed ('+r.status+'). Link Playlet again in Settings.');
  }
  return r;
}
async function pairSpeed(input){
  if(!appId)throw Error('Enable advanced controls in Set up Roku.');
  if(rateBusy||linking||await savedRoku())throw Error('Unlink the saved Roku before manual pairing.');
  const code=typeof input==='string'?input.replace(/[\s-]/g,''):'';
  if(!/^\d{12}$/.test(code))throw Error('Enter the 12 digits displayed by Playlet.');
  await requirePlaylet();
  const r=await loungeRequest('pairing/get_screen',{pairing_code:code});
  const {screen}=await r.json().catch(()=>({}));
  if(!/^Playlet on .+/i.test(screen?.name||'')||typeof screen?.loungeToken!=='string'||!screen.loungeToken)
    throw Error('No matching Playlet screen. Get a fresh TV code in Playlet.');
  await requirePlaylet();
  await session.set({tvLink:{token:screen.loungeToken,id:crypto.randomUUID()}});
  await session.remove(['speedResult','handledRate','speedCheck']);
  await scheduleRates();
  return {ok:true,message:'Playlet linked for this session. Start a recorded video to change speed.'};
}
function readFrames(data,c){
  // BrowserChannel frames are length-prefixed JSON arrays. They may span
  // network reads or contain line breaks. Consume only complete arrays.
  let rest=data;
  while(rest.length){
    const prefix=rest.match(/^\s*\d+\r?\n/);
    if(!prefix)break;
    const raw=rest.slice(prefix[0].length);
    let events,end=0;
    for(let i=raw.indexOf(']');i>=0;i=raw.indexOf(']',i+1)){
      if(raw[i+1]&&!/\s/.test(raw[i+1]))continue;
      try{events=JSON.parse(raw.slice(0,i+1));end=i+1;break}catch{}
    }
    if(!events)break;
    rest=raw.slice(end);
    for(const row of events){
      if(!Array.isArray(row)||!Number.isInteger(row[0])||!Array.isArray(row[1]))continue;
      const [type,arg]=row[1];c.aid=Math.max(c.aid,row[0]);
      if(type==='c')c.sid=arg;
      if(type==='S')c.gsid=arg;
      if(type==='nowPlaying'&&validId(arg?.videoId))c.video=arg.videoId;
      if(type==='loungeScreenDisconnected')c.gone=true;
    }
  }
  return rest;
}
const remoteName='Playlet Controls';
async function openLounge(link){
  const r=await loungeRequest('bc/bind?RID=1&VER=8&CVER=1&auth_failure_option=send_error',{
    app:'web','mdx-version':'3',name:remoteName,id:link.id,device:'REMOTE_CONTROL',
    capabilities:'que,dsdtr,atp,vsp',magnaKey:'cloudPairedDevice',ui:'false',
    deviceContext:'user_agent=Chromium&ms=',theme:'cl',loungeIdToken:link.token
  });
  const c={aid:0,offset:1,link};
  readFrames(await r.text(),c);
  if(!c.sid||!c.gsid||c.gone)throw Error('Playlet is no longer connected. Link it again in Settings.');
  return c;
}
function channel(c,extra){
  return 'bc/bind?'+new URLSearchParams({name:remoteName,loungeIdToken:c.link.token,SID:c.sid,AID:c.aid,
    gsessionid:c.gsid,device:'REMOTE_CONTROL',app:'youtube-desktop',VER:8,v:2,...extra});
}
async function loungeCommand(c,name,params={}){
  const body={count:1,ofs:c.offset,req0__sc:name,...params};
  const r=await loungeRequest(channel(c,{RID:++c.offset}),body);
  await r.text();
}
async function matchScreen(c,id){
  c.video=null;
  await loungeCommand(c,'getNowPlaying');
  const r=await loungeRequest(channel(c,{RID:'rpc',CI:0,TYPE:'xmlhttp'}));
  const reader=r.body.getReader(),decoder=new TextDecoder();
  try{
    let pending='';
    while(!c.video&&!c.gone){
      const {done,value}=await reader.read();if(done)break;
      pending=readFrames(pending+decoder.decode(value,{stream:true}),c);
      if(pending.length>128000)break;
    }
  }catch{throw Error('No response from Playlet. Check the TV code and try again.')}
  finally{await reader.cancel().catch(()=>{})}
  if(c.gone||!c.video)throw Error('The linked screen is offline. Reconnect it in Settings.');
  if(c.video!==id)throw Error('The linked TV is playing a different video. Speed was left alone.');
}
async function speedSample(key){
  await requirePlaylet();
  const start=performance.now();
  const p=await player();
  const time=(performance.now()+start)/2;
  const q=await readQueue();
  if(!validId(q.nowPlaying?.videoId)||speedKey(q)!==key||!playable(p)||p.state!=='play')
    throw Error('Play a recorded video in Playlet and keep it playing during the check.');
  return {time,position:p.position,duration:p.duration,id:q.nowPlaying.videoId};
}
// Remember the physical Roku, never the one-time TV code or a bearer token.
// Playlet changes its DIAL UUID and creates a new Lounge on every launch.
const discoveryHost='org.playletcontrols.companion';
const dialUUID=s=>typeof s==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s);
const dialUrl=id=>'http://'+roku+':8888/dial/'+id+'/YouTube';
const xmlValue=(xml,k)=>xml.match(new RegExp('<'+k+'>\\s*([^<]*?)\\s*</'+k+'>','i'))?.[1]?.replace(/&amp;/g,'&')||'';
async function rokuMark(){
  const xml=await rokuRequest('query/device-info');
  const uid=xmlValue(xml,'device-id')||xmlValue(xml,'serial-number')||xmlValue(xml,'udn');
  if(!/^[a-zA-Z0-9:_-]{4,128}$/.test(uid))throw Error('Cannot verify the Roku identity.');
  const hash=await crypto.subtle.digest('SHA-256',Uint8Array.from(uid,ch=>ch.charCodeAt(0)));
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
async function savedRoku(){
  const p=(await local?.get('rememberRoku'))?.rememberRoku;
  return p&&p.address===roku&&dialUUID(p.id)&&/^[a-f0-9]{64}$/.test(p.mark)?p:null;
}
async function hasPairing(){return !!(await savedRoku()||await sessionValue('tvLink'))}
async function discoverPlaylet(){
  let d;
  try{d=await chrome.runtime.sendNativeMessage(discoveryHost,{action:'discover',address:roku})}
  catch(e){throw Error('Playlet discovery helper · '+(e.message||'Check the Mac installation.').slice(0,150))}
  if(!dialUUID(d?.id))throw Error('Playlet did not answer discovery. Open Playlet and check local network access on the Mac.');
  return d.id;
}
async function dialState(uuid){
  if(!dialUUID(uuid))return null;
  const r=await request(dialUrl(uuid),{},3500);
  if(!r.ok)return null;
  const xml=await r.text();
  if(xml.length>32768||xmlValue(xml,'name')!=='YouTube'||xmlValue(xml,'state')!=='running')return null;
  const device=xmlValue(xml,'deviceId'),token=xmlValue(xml,'loungeToken'),screen=xmlValue(xml,'screenId');
  if(device&&device!==uuid)throw Error('The Playlet session changed. Try again.');
  if(!token||!screen)return {};
  if(!device||/[\s<>]/.test(token)||token.length>8192)throw Error('Playlet returned an invalid session.');
  return {token,screen};
}
async function findLink(pin,renew=false){
  await requirePlaylet();
  if(await rokuMark()!==pin.mark)throw Error('Different Roku detected. Unlink first to change devices.');
  const previous=await sessionValue('tvLink');
  let uuid=previous?.id===pin.id&&!renew?previous.uuid:null;
  let info=uuid?await dialState(uuid).catch(()=>null):null;
  if(!info){uuid=await discoverPlaylet();info=await dialState(uuid)}
  if(!info)throw Error('Playlet is still starting. Try again in a moment.');
  if(!info.token||renew){
    // Standard DIAL launch asks the active Playlet service to join its lounge.
    // The random registration code is never displayed, saved or reused.
    await requirePlaylet();
    let accepted=false;
    try{
      const r=await request(dialUrl(uuid),{method:'POST',body:new URLSearchParams({
        theme:'cl',pairingCode:crypto.randomUUID()
      })},13500);
      accepted=r.ok;
    }catch{}
    info=await dialState(uuid);
    if(!info?.token)throw Error('Playlet could not reconnect to YouTube. Check the TV connection and retry.');
    if(accepted)await wait(1150);
  }
  await requirePlaylet();
  if(await rokuMark()!==pin.mark)throw Error('Roku identity changed during pairing.');
  return {id:pin.id,uuid,token:info.token};
}
let linking=false;
async function autoPair(){
  if(!appId)throw Error('Enable advanced controls in Set up Roku.');
  if(rateBusy||linking)throw Error('Wait for the current TV check.');
  linking=true;
  try{
    await requirePlaylet();
    // Only an explicit click may dismiss the screensaver, never a background poll.
    if(/<screensaver\b/i.test(await rokuRequest('query/active-app'))){
      await requirePlaylet();
      await rokuRequest('keypress/Up',true);
      await wait(1300);
      await requirePlaylet();
    }
    const pin=await savedRoku()||{mark:await rokuMark(),address:roku,id:crypto.randomUUID()};
    const link=await findLink(pin);
    await local.set({rememberRoku:pin});
    await session.set({tvLink:link});
    await session.remove(['speedResult','handledRate','speedCheck','speedRetry']);
    await scheduleRates();
    return {ok:true,message:'Roku verified. Speed will reconnect automatically.'};
  }finally{linking=false}
}
async function liveLink(pin,renew){
  if(!pin)return sessionValue('tvLink');
  const link=await findLink(pin,renew);
  if((await savedRoku())?.id!==pin.id)throw Error('TV link changed.');
  await session.set({tvLink:link});
  return link;
}
async function sendRate(key,rate){
  if(!validSpeed(rate))throw Error('Invalid playback speed.');
  const pin=await savedRoku();
  if(!pin&&!await sessionValue('tvLink'))throw Error(linkHint);
  const sample=await speedSample(key);
  for(let attempt=0;attempt<2;attempt++){
    const link=await liveLink(pin,attempt>0);
    if(!link)throw Error(linkHint);
    let c;
    try{
      try{
        c=await openLounge(link);
        await matchScreen(c,sample.id);
      }catch(e){
        // Retry only the read-only handshake, never a write or mismatched TV.
        if(!pin||attempt||/different video/.test(e.message))throw e;
        await wait(900);continue;
      }
      await speedSample(key);
      if((await sessionValue('tvLink'))?.id!==link.id)throw Error('TV link changed.');
      await loungeCommand(c,'setPlaybackSpeed',{req0_playbackSpeed:rate});
      return;
    }finally{
      if(c)loungeRequest(channel(c,{RID:++c.offset,CVER:1}),{TYPE:'terminate',ui:'',
        clientDisconnectReason:'MDX_SESSION_DISCONNECT_REASON_DISCONNECTED_BY_USER'}).catch(()=>{});
    }
  }
}
function analyseSpeed(rate,samples){
  const a=samples[0],b=samples.at(-1);
  const elapsed=(b.time-a.time)/1000,advance=b.position-a.position;
  if(elapsed<7||elapsed>16||samples.some((p,i)=>{
    if(p.duration!==a.duration||p.id!==a.id)return true;
    if(!i)return false;
    const prev=samples[i-1],s=(p.time-prev.time)/1000,d=p.position-prev.position;
    return s<=0||s>5||d<0.65*s-0.55||d>2.25*s+0.55||Math.abs(d-advance*s/elapsed)>1.25;
  }))throw Error('Playback jumped or stalled. Try again without seeking.');
  const measured=advance/elapsed,ok=Math.abs(measured-rate)<0.115;
  return {ok,rate,measured,elapsed,advance,message:rate+'× requested · '+measured.toFixed(2)+'× measured'+(ok?'':' · speed not confirmed')};
}
let rateBusy=false,rateTimer;
async function measureRate(key,rate){
  await session.set({handledRate:key,speedResult:{key,rate,pending:true,message:'Checking '+rate+'× on Roku…'}});
  try{
    await sendRate(key,rate);
    await wait(1800);
    const samples=[await speedSample(key)];
    for(let i=0;i<4;i++){await wait(2100);samples.push(await speedSample(key))}
    const result={...analyseSpeed(rate,samples),key,at:Date.now()};
    await session.set({speedResult:result});return result;
  }catch(e){
    await session.set({speedResult:{key,rate,ok:false,message:e.message,at:Date.now()}});throw e;
  }
}
async function adjustRate(m){
  if(rateBusy||linking)throw Error('A speed check is in progress.');
  if(!validSpeed(m.rate))throw Error('Choose a supported speed.');
  rateBusy=true;
  try{
    const result=await guardedRate(m.key,()=>measureRate(m.key,m.rate));
    await session.set({speedResult:result});return result;
  }
  finally{rateBusy=false}
}
async function scheduleRates(){
  clearTimeout(rateTimer);
  const speed=(await local.get('defaultSpeed')).defaultSpeed;
  if(!validSpeed(speed)||speed===1||!await hasPairing()){
    await chrome.alarms.clear('speed');return;
  }
  await chrome.alarms.create('speed',{periodInMinutes:0.5});
  rateTimer=setTimeout(pollRate,1200);
}
let pollingRate=false;
async function pollRate(){
  if(pollingRate||rateBusy||linking)return;
  pollingRate=true;
  clearTimeout(rateTimer);
  let delay=0;
  try{
    const rate=(await local.get('defaultSpeed')).defaultSpeed;
    if(!validSpeed(rate)||rate===1||!await hasPairing()){await chrome.alarms.clear('speed');return}
    const q=await readQueue();
    if(!q.nowPlaying){await session.remove(['handledRate','speedRetry']);return}
    const p=await player(),key=speedKey(q);
    delay=playable(p)?Math.max(1800,Math.min(11000,(p.duration-p.position)*490)):5000;
    if(!playable(p)||p.state!=='play'||rateBusy||key===await sessionValue('handledRate'))return;
    if((await sessionValue('mixItems'))?.includes(q.nowPlaying.videoId)){
      await session.set({handledRate:key});return;
    }
    if(p.position<0.5){delay=1500;return}
    if(p.duration-p.position<rate*13)return;
    const retry=await sessionValue('speedRetry');
    if(retry?.key===key&&Date.now()<retry.after)return;
    try{await adjustRate({key,rate});await session.remove('speedRetry')}
    catch(e){
      if(await savedRoku()&&/discovery|still starting|could not reconnect|no response|screen is offline|no longer connected|could not reach/i.test(e.message)){
        const tries=retry?.key===key?retry.tries+1:1;
        if(tries<=3){
          await session.set({speedRetry:{key,tries,after:Date.now()+tries*10000}});
          await session.remove('handledRate');
        }
      }
    }
  }catch{}finally{
    pollingRate=false;
    if(delay)rateTimer=setTimeout(pollRate,delay);
  }
}
async function saveDefault(rate){
  if(!validSpeed(rate))throw Error('Invalid playback speed.');
  const current=await readQueue().catch(()=>null);
  if(current?.nowPlaying)await session.set({handledRate:speedKey(current)});
  await local.set({defaultSpeed:rate});
  await scheduleRates();
  return {ok:true,message:'Default saved for new videos.'};
}
async function forgetTV(){
  if(rateBusy||linking)throw Error('Wait for the current check to finish.');
  await local.remove?.('rememberRoku');
  await session.remove(['tvLink','handledRate','speedResult','speedRetry']);
  await scheduleRates();
  return {ok:true,message:'TV link removed from this browser.'};
}
