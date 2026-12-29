'use strict';
importScripts('config.js','device.js','music.js','preserve.js','speed.js');
const yt='https://www.youtube.com/',watchList=yt+'playlist?list=WL';
const session=chrome.storage.session,local=chrome.storage.local;
const sessionValue=async k=>(await session.get(k))[k];
let writes=Promise.resolve(),busyBatch=false,monitorTimer;
function serial(fn){let r=writes.then(fn);writes=r.catch(()=>{});return r}
function videoFrom(href){
  try{
    const url=new URL(href);
    if(url.origin+'/'!==yt)return;
    const v=url.pathname==='/watch'?url.searchParams.get('v'):url.pathname.match(/^\/(?:shorts|live)\/([^/]+)/)?.[1];
    if(validId(v))return v;
  }catch{}
}
function isList(url){try{return url?.startsWith(yt+'playlist?')&&new URL(url).searchParams.get('list')==='WL'}catch{return false}}
async function tabList(windowId){
  if(!Number.isInteger(windowId)||windowId<0)throw Error('Choose a browser window.');
  const tabs=await chrome.tabs.query({windowId,url:yt+'*'});
  return tabs.filter(t=>!t.incognito&&videoFrom(t.url)).sort((a,b)=>a.index-b.index).map(t=>({
    tabId:t.id,videoId:videoFrom(t.url),url:t.url,title:clean(t.title,180).replace(/ - YouTube$/,'')||videoFrom(t.url),pinned:t.pinned,discarded:t.discarded
  }));
}
const send=(id,msg)=>chrome.tabs.sendMessage(id,msg,{frameId:0});
async function prepare(t){
  if(!t||t.incognito||!t.url?.startsWith(yt)||t.discarded||t.pendingUrl)throw Error('Open the video tab once, then try again.');
  const probe=await send(t.id,{action:'probe'}).catch(()=>null);
  if(probe?.version===chrome.runtime.getManifest().version)return;
  const target={tabId:t.id,frameIds:[0]};
  await chrome.scripting.insertCSS({target,files:['cards.css']});
  await chrome.scripting.executeScript({target,files:['later.js','youtube.js']});
}
async function runTab(tabId,id,action,forceSave=false,inspectOnly=false,expectedURL){
  if(!['play','queue','later'].includes(action)||!validId(id))throw Error('Open a YouTube video.');
  const t=await chrome.tabs.get(tabId);
  if(videoFrom(t.url)!==id||expectedURL&&t.url!==expectedURL)throw Error('The video changed. Refresh the list.');
  await prepare(t);
  const r=await send(t.id,{action,id,forceSave,inspectOnly});
  if(!r?.message)throw Error('Check the YouTube tab and try again.');
  return {ok:!r.warning,...r};
}
function canClose(t,entry,result){
  return !!(result?.ok&&result.queued===true&&result.saved===true&&!result.warning&&
    t?.id===entry.tabId&&t.windowId===entry.windowId&&t.url===entry.url&&videoFrom(t.url)===entry.videoId&&
    !t.pendingUrl&&!t.discarded&&!t.pinned&&!t.audible&&!t.incognito&&t.status==='complete'&&
    (t.groupId===undefined||t.groupId===-1));
}
async function closeVerified(entry,r){
  const q=await readQueue();
  if(!q.items.some(v=>v.videoId===entry.videoId))return false;
  const tabs=await chrome.tabs.query({windowId:entry.windowId});
  if(tabs.length<2)return false;
  const tab=await chrome.tabs.get(entry.tabId);
  if(!canClose(tab,entry,r))return false;
  const check=await send(tab.id,{action:'closeCheck',id:entry.videoId});
  if(check?.safe!==true)return false;
  const now=await chrome.tabs.get(entry.tabId);
  if(!canClose(now,entry,r))return false;
  const old=await sessionValue('undo');
  const undo={until:Date.now()+300000,entries:[...(old?.until>Date.now()?old.entries:[]),{url:now.url,index:now.index,windowId:now.windowId}]};
  await session.set({undo});
  try{
    const finalTabs=await chrome.tabs.query({windowId:entry.windowId});
    if(finalTabs.length<2||!canClose(await chrome.tabs.get(entry.tabId),entry,r))throw Error('Tab changed.');
    await chrome.tabs.remove(entry.tabId);
    return true;
  }catch{undo.entries.pop();await session.set({undo});return false}
}
async function undoClose(){
  if(busyBatch)throw Error('Wait for the transfer to finish.');
  const undo=await sessionValue('undo');
  if(!undo||undo.until<Date.now())throw Error('Use your browser’s Recently Closed menu.');
  let count=0;
  while(undo.entries.length){
    const t=undo.entries.at(-1);
    if(!videoFrom(t.url))throw Error('Invalid tab link.');
    await chrome.tabs.create({...t,active:false}).catch(()=>chrome.tabs.create({url:t.url,active:false}));
    undo.entries.pop();await session.set({undo});count++;
  }
  await session.remove('undo');return {ok:true,message:'Reopened '+count+' video tab(s).'};
}
async function batch(m){
  if(busyBatch)throw Error('Another transfer is in progress.');
  if(!Array.isArray(m.entries)||!m.entries.length)throw Error('Choose at least one video.');
  busyBatch=true;
  try{
    const available=await tabList(m.windowId),seen=new Set(),done=[];
    const close=m.close===true&&m.confirm==='queue-save-close';
    if(m.close&&!close)throw Error('Confirm closing selected tabs first.');
    const results={done,total:m.entries.length,running:true,windowId:m.windowId,at:Date.now()};
    const save=close||(await local.get('queueAlsoSaves')).queueAlsoSaves===true;
    // YouTube does not lay out its native playlist picker reliably in background tabs.
    // Make one tab visible at a time. Stop if the user takes over.
    const getActive=async()=> (await chrome.tabs.query({windowId:m.windowId,active:true}))[0]?.id;
    const original=await getActive();
    let last=original,interrupted=false;
    await session.set({batchState:results});
    for(const selected of m.entries){
      const entry=available.find(t=>t.tabId===selected.tabId&&t.url===selected.url&&t.videoId===selected.videoId);
      let result;
      try{
        if(!entry||seen.has(entry.tabId))throw Error('Tab moved or changed.');
        seen.add(entry.tabId);
        if(save){
          if(interrupted||await getActive()!==last){
            interrupted=true;throw Error('Transfer stopped when the active tab changed.');
          }
          const current=await chrome.tabs.get(entry.tabId);
          if(current.windowId!==m.windowId||current.url!==entry.url||current.pendingUrl)throw Error('Tab changed.');
          if(last!==entry.tabId){
            await chrome.tabs.update(entry.tabId,{active:true});last=entry.tabId;
            await wait(220);
          }
          for(let i=0;i<25;i++){
            const t=await chrome.tabs.get(entry.tabId);
            if(t.status==='complete'&&!t.discarded)break;
            await wait(200);
          }
          if(await getActive()!==last){interrupted=true;throw Error('Transfer interrupted.');}
        }
        result=await runTab(entry.tabId,entry.videoId,'queue',save,false,entry.url);
        if(close){
          const closed=await closeVerified({...entry,windowId:m.windowId},result).catch(()=>false);
          if(closed)last=await getActive();
          result.message+=closed?' · Tab closed':' · Tab kept open';
        }
      }catch(e){result={ok:false,message:e.message}}
      done.push({tabId:selected.tabId,ok:result.ok,message:result.message});
      results.running=done.length<results.total;
      await session.set({batchState:results});
    }
    if(save&&!interrupted&&original&&last!==original&&await getActive()===last){
      const start=await chrome.tabs.get(original).catch(()=>null);
      if(start?.windowId===m.windowId)await chrome.tabs.update(original,{active:true}).catch(()=>{});
    }
    const good=done.filter(x=>x.ok).length;
    return {ok:good===done.length,done,message:good+' of '+done.length+' confirmed. '+(close?'Check each tab below.':'Tabs left open.')};
  }finally{busyBatch=false}
}
async function readLater(m){
  const lists=(await chrome.tabs.query({url:yt+'playlist*'})).filter(t=>isList(t.url)&&!t.incognito&&!t.discarded);
  let tab=lists.find(t=>t.windowId===m.windowId)||lists[0];
  if(!tab){
    tab=await chrome.tabs.create({url:watchList,active:false,windowId:m.windowId});
    await session.set({ownList:tab.id});
  }else if(m.refresh&&!m.more&&tab.id===await sessionValue('ownList')&&!tab.active&&tab.url===watchList){
    await chrome.tabs.reload(tab.id);await wait(600);
  }
  for(let i=0;i<23;i++){
    const t=await chrome.tabs.get(tab.id);
    if(isList(t.url)&&t.status==='complete'){
      await prepare(t);
      const r=await send(t.id,{action:'readLater',more:m.more===true&&i===0});
      if(r?.items?.length||r?.empty)return {ok:true,items:r.items,tabId:t.id};
    }
    await wait(420);
  }
  throw Error('Open Watch Later in YouTube, check your sign-in, then refresh here.');
}
async function listCast(m){
  const t=await chrome.tabs.get(m.tabId);
  if(!isList(t.url)||!['play','queue'].includes(m.mode)||!validId(m.videoId))throw Error('Refresh Watch Later first.');
  await prepare(t);
  const r=await send(t.id,{action:'readLater'});
  const video=r?.items?.find(v=>v.videoId===m.videoId);
  if(!video)throw Error('Refresh Watch Later first.');
  const res=await serial(()=>change({...video,action:m.mode}));
  if(m.mode==='play'){await session.remove('lastSample');scheduleWatch(1300)}
  return {ok:true,message:res.duplicate?'Already queued':m.mode==='queue'?'Queued from Watch Later':'Playing from Watch Later'};
}
// Track only new auto-saves made while cleanup is enabled. Forget them at browser exit.
async function remember(m){
  if(!validId(m.videoId)||!(await local.get('cleanup')).cleanup)return {ok:true};
  if(!m.profile||m.profile.length>256){await session.set({cleanupNote:'Could not verify your YouTube profile. This save will stay in Watch Later.'});return {ok:false}}
  await session.set({['auto_'+m.videoId]:{profile:m.profile,until:Date.now()+86400000}});
  await session.set({cleanupNote:'Tracking this session’s new auto-saves.'});
  await chrome.alarms.create('watch',{periodInMinutes:0.5});
  scheduleWatch(500);
  return {ok:true};
}
function scheduleWatch(ms){
  clearTimeout(monitorTimer);
  monitorTimer=setTimeout(()=>monitor().catch(()=>{scheduleWatch(8000)}),ms);
}
async function removeFinished(id){
  const tag='auto_'+id,rec=await sessionValue(tag);
  if(!rec||Date.now()>rec.until||!(await local.get('cleanup')).cleanup)return;
  const all=await chrome.tabs.query({url:yt+'*'});
  const candidates=all.filter(t=>!t.discarded&&!t.incognito&&(videoFrom(t.url)===id||isList(t.url)))
    .sort((a,b)=>Number(isList(a.url))-Number(isList(b.url)));
  for(const t of candidates){
    try{
      await prepare(t);
      const r=await send(t.id,{action:'removeFinished',id,profile:rec.profile});
      if(r?.attempted){
        await session.remove(tag);
        await session.set({cleanupNote:r.removed?'Finished video removed from Watch Later.':'Check the finished video in Watch Later.'});
        return;
      }
    }catch{}
  }
  await session.set({[tag]:{...rec,finished:true},cleanupNote:'Open Watch Later in the same YouTube account to finish cleanup.'});
}
function finished(prev,next,now){
  if(!prev?.id||prev.state!=='play'||prev.duration<5||prev.duration-prev.position>3||prev.duration<=prev.position||now-prev.time>45000)return false;
  return !!(next&&next.id!==prev.id&&now-prev.time>=Math.max(0,(prev.duration-prev.position-0.65)*1000)&&
    (!next.id&&next.state==='close'||next.index===prev.index+1&&next.id===prev.next&&next.state==='play'));
}
let watching=false;
async function monitor(){
  if(watching){scheduleWatch(1500);return;}
  watching=true;
  try{
    const data=await session.get(null),now=Date.now();
    const tags=Object.keys(data).filter(k=>/^auto_[-\w]{11}$/.test(k));
    const enabled=(await local.get('cleanup')).cleanup;
    const expired=tags.filter(k=>!enabled||data[k].until<now);
    if(expired.length)await session.remove(expired);
    if(!enabled||tags.length===expired.length){clearTimeout(monitorTimer);await chrome.alarms.clear('watch');await session.remove('lastSample');return}
    for(const k of tags)if(!expired.includes(k)&&data[k].finished)await removeFinished(k.slice(5));
    const q=await readQueue(),p=await player();
    const id=q.nowPlaying?.videoId;
    const sample={id,state:p.state,time:Date.now(),duration:p.duration,position:p.position,index:q.index,next:upcoming(q)[0]?.videoId};
    const prev=data.lastSample;
    if(prev&&prev.id!==id){
      if(finished(prev,sample,sample.time)&&!p.error){
        await session.remove(['lastSample','tracking']);
        await removeFinished(prev.id);
      }else if(sample.time-prev.time<12000&&prev.duration-prev.position<=3){
        scheduleWatch(700);return;
      }else await session.remove('lastSample');
    }
    if(id&&data['auto_'+id]&&!data['auto_'+id].finished&&playable(p)){
      await session.set({lastSample:sample,tracking:fmtTime(p.position)+' / '+fmtTime(p.duration)+' · '+p.state});
      if(p.state==='play'){
        const left=p.duration-p.position;
        scheduleWatch(left<=6?600:Math.min(15000,(left-4)*1000));return;
      }
    }
    if(ready(p)&&p.state==='play'&&sample.next&&data['auto_'+sample.next]){
      scheduleWatch(Math.min(15000,Math.max(1500,(p.duration-p.position)*1000)));return;
    }
    if((id&&data['auto_'+id]&&p.state!=='pause')||prev?.id&&prev.duration-prev.position<4)scheduleWatch(1100);
    else if(id&&p.state!=='pause')scheduleWatch(11000);
  }finally{watching=false}
}
chrome.alarms.onAlarm.addListener(a=>{
  if(a.name==='refreshMix')runConfigured(()=>syncReplay()).catch(()=>{});
  if(a.name==='speed')runConfigured(pollRate).catch(()=>{});
  if(a.name==='releaseRateHold')session.remove('rateHold');
  if(a.name==='watch')runConfigured(monitor).catch(()=>{});
  if(a.name==='expire')expire().catch(()=>{});
});
async function expire(){
  const {undo,repair,batchState}=await session.get(['undo','repair','batchState']);
  const now=Date.now(),keys=[];
  if(undo?.until<=now)keys.push('undo');
  if(repair?.until<=now)keys.push('repair');
  if(batchState?.at+300000<=now&&!busyBatch)keys.push('batchState');
  if(keys.length)await session.remove(keys);
  if(!undo&&!repair&&!batchState)await chrome.alarms.clear('expire');
}
chrome.runtime.onStartup?.addListener(async()=>{await settingsReady;scheduleRates().catch(()=>{});scheduleMix().catch(()=>{})});
chrome.runtime.onInstalled?.addListener(async details=>{
  await settingsReady;
  if(details?.reason==='install'&&!roku)await chrome.runtime.openOptionsPage().catch(()=>{});
  scheduleRates().catch(()=>{});
  scheduleMix().catch(()=>{});
  // Reconnect existing YouTube pages without changing their URL or playback.
  const tabs=await chrome.tabs.query({url:yt+'*'});
  for(const t of tabs)if(!t.discarded&&!t.incognito&&t.status==='complete')await prepare(t).catch(()=>{});
});
chrome.storage.onChanged.addListener((d,area)=>{
  if(area==='session'&&(d.repair?.newValue||d.batchState?.newValue||d.undo?.newValue))chrome.alarms.create('expire',{periodInMinutes:1});
  if(area==='local'&&d.autoMix)scheduleMix().catch(()=>{});
  if(area==='local'&&d.cleanup&&!d.cleanup.newValue){session.remove(['cleanupNote','lastSample','tracking']);monitor().catch(()=>{})}
});
async function panel(m){
  switch(m.action){
    case 'restoreLater':return serial(()=>restoreLater(m));
    case 'syncMix':{
      const {items,...outcome}=await syncReplay(true);return outcome;
    }
    case 'music':return shuffleMusic(m);
    case 'endMusic':return serial(()=>endMusic(m));
    case 'mixExport':return {ok:true,tracks:shuffleTracks(await replayTracks(),[],150).map(v=>v.videoId)};
    case 'autoPair':return autoPair();
    case 'linkSpeed':return pairSpeed(m.code);
    case 'forgetSpeed':return forgetTV();
    case 'rate':return adjustRate(m);
    case 'defaultRate':return saveDefault(m.rate);
    case 'speedInfo':return {ok:true,paired:await hasPairing(),automatic:!!await savedRoku(),result:await sessionValue('speedResult')};
    case 'view':{
      const v=await queueView();
      if(v.current&&(await local?.get('cleanup'))?.cleanup)monitor().catch(()=>{});
      const [index]=JSON.parse(v.stamp);
      v.key=index+':'+v.current?.videoId;
      v.isMix=isCurrentMix(await sessionValue('mixBatch'),v.stamp);
      v.linked=await hasPairing();
      v.autoLink=!!await savedRoku();
      v.protectsSpeedQueue=true;
      v.rateResult=await sessionValue('speedResult');
      return v;
    }
    case 'launch':return serial(async()=>{await launch(true);return {ok:true,message:'Playlet connected.'}});
    case 'control':return serial(async()=>{const r=await control(m);scheduleWatch(900);return r});
    case 'revise':return serial(async()=>{const r=await revise(m);await session.remove('lastSample');scheduleWatch(1000);return r});
    case 'repair':return serial(repair);
    case 'tabs':return {ok:true,tabs:await tabList(m.windowId)};
    case 'selected':return runTab(m.tabId,m.videoId,m.mode,false,m.inspectOnly);
    case 'batch':return batch(m);
    case 'undo':return undoClose();
    case 'list':return readLater(m);
    case 'listCast':return listCast(m);
    default:throw Error('Unknown request.');
  }
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(!m||sender.id!==chrome.runtime.id)return;
  let job;
  const source=sender.url?.split(/[?#]/)[0];
  if(source===chrome.runtime.getURL('setup.html')&&m.action==='configure')job=configure(m);
  else if(source===chrome.runtime.getURL('queue.html'))job=runConfigured(()=>panel(m));
  else if(sender.frameId===0&&sender.url?.startsWith(yt)&&!sender.tab?.incognito){
    if(['play','queue'].includes(m.action))job=runConfigured(()=>serial(async()=>{const r=await change(m);if(m.action==='play'){await session.remove('lastSample');scheduleWatch(1300)}return r}));
    else if(m.action==='remember')job=runConfigured(()=>remember(m));
    else if(m.action==='ended'&&videoFrom(sender.url)===m.videoId&&validId(m.videoId))job=runConfigured(()=>removeFinished(m.videoId));
    else if(m.action==='listReady'&&(isList(sender.url)||videoFrom(sender.url)))job=runConfigured(monitor);
  }
  if(!job)return;
  job.then(v=>reply(v||{ok:true}),e=>reply({ok:false,error:e.message||'Request failed.'}));
  return true;
});
chrome.commands.onCommand.addListener(async (name,tab)=>{
  try{
    if(!['play','queue','later'].includes(name))return;
    if(!tab?.id)[tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
    if(videoFrom(tab?.url))await runConfigured(()=>runTab(tab.id,videoFrom(tab.url),name));
  }catch{}
});

// Recovery reads the user's current Watch Later selection on demand.
// No persistent queue or silent changes to the YouTube account.
function recoveryItems(items,q){
  const seen=new Set(q.items.map(v=>v?.videoId));
  seen.add(q.nowPlaying?.videoId);
  const candidates=[];
  for(const x of items){
    if(!validId(x?.videoId)||seen.has(x.videoId)||!clean(x.title,200)||x.unavailable||x.complete)continue;
    seen.add(x.videoId);candidates.push(compact(x));
  }
  return candidates;
}
async function restoreLater(m){
  if(!Array.isArray(m.ids)||!m.ids.length||m.ids.length>30||m.ids.some(id=>!validId(id))||new Set(m.ids).size!==m.ids.length)
    throw Error('Select up to 30 different videos to restore.');
  const tab=await chrome.tabs.get(m.tabId);
  if(!isList(tab.url)||tab.pendingUrl||tab.incognito||tab.discarded)throw Error('Reopen Watch Later before restoring.');
  await prepare(tab);
  const list=await send(tab.id,{action:'readLater'});
  const final=await chrome.tabs.get(tab.id);
  if(!isList(final.url)||final.pendingUrl||!Array.isArray(list?.items))throw Error('Watch Later changed. Refresh the list.');
  const selected=new Set(m.ids);
  const items=list.items.filter(v=>selected.has(v.videoId));
  if(new Set(items.map(x=>x.videoId)).size!==selected.size)throw Error('Watch Later changed. Review your choices again.');
  const initial=await connected(true);
  await requirePlaylet();
  const plan=recoveryItems(items,initial);
  if(!plan.length)return {ok:true,restored:[],message:'No new videos to add. Finished and queued videos were skipped.'};
  const start=!initial.nowPlaying&&!upcoming(initial).length;
  const restored=[];
  let expected=stamp(initial);
  for(const v of plan){
    try{
      await requirePlaylet();
      const before=await readQueue();
      if(stamp(before)!==expected)throw Error('The queue changed. Refresh to continue.');
      const play=start&&!restored.length;
      const result=await change({...v,action:play?'play':'queue'},false);
      if(result.duplicate)throw Error('Queue changed. Check the Roku before continuing.');
      const q=await readQueue();
      const position=play?q.nowPlaying:q.items.at(-1);
      if(position?.videoId!==v.videoId)throw Error('Could not verify the last video.');
      restored.push(v.videoId);
      if(q.items.length!==before.items.length+1||before.items.some((item,i)=>item?.videoId!==q.items[i]?.videoId)||
         (!play&&(q.index!==before.index||q.nowPlaying?.videoId!==before.nowPlaying?.videoId)))
        throw Error('Queue changed. Check the Roku before continuing.');
      expected=stamp(q);
    }catch(e){return {ok:false,restored,message:restored.length+' confirmed. '+e.message}}
  }
  const skipped=m.ids.length-restored.length;
  return {ok:true,restored,message:'Restored '+restored.length+' from Watch Later.'+(skipped?' Skipped '+skipped+' finished or queued.':'')};
}

// Only setup.html can choose a destination. Hold off new work while changing
// devices, and clear state from the previous TV before selecting another.
let configuring=false,operations=0;
async function runConfigured(fn){
  await settingsReady;
  if(configuring)throw Error('Connecting to Playlet. Try again shortly.');
  operations++;
  try{return await fn()}finally{operations--}
}
async function configure(m){
  await settingsReady;
  if(configuring||operations||busyBatch||mixing||syncJob||linking||pollingRate||rateBusy||watching)
    throw Error('Wait for the current transfer or playback check, then retry.');
  if(m.address!==''&&!localAddress(m.address))throw Error('Invalid Roku address.');
  if(m.playlist!==''&&(typeof m.playlist!=='string'||!/^[-\w]{10,100}$/.test(m.playlist)))throw Error('Invalid Replay Mix.');
  configuring=true;
  try{
    const previous=roku;
    const channel=m.address?await verifyAddress(m.address,m.advanced===true):'';
    const connection=m.address?{address:m.address,channel,playlist:m.playlist}:null;
    const reset=previous!==m.address||appId!==channel;
    if(reset){
      clearTimeout(monitorTimer);clearTimeout(rateTimer);
      await session.clear();
      await local.remove(['rememberRoku','defaultSpeed','cleanup','autoLaunch']);
      for(const name of ['watch','speed','releaseRateHold','expire'])await chrome.alarms.clear(name);
    }
    if(reset||mixList!==m.playlist)await local.remove(['autoMix','mixSyncAt','mixSyncResult']);
    await local.set({connection});
    applySettings(connection);
    let warning='';
    if(previous&&previous!==roku){
      try{
        const grant=hostGrant(previous);
        await chrome.permissions.remove(grant);
        if(await chrome.permissions.contains(grant))throw Error();
      }catch{warning='Settings saved. Remove the old Roku’s site access in your browser.'}
    }
    return {ok:true,connection,warning};
  }finally{configuring=false}
}
