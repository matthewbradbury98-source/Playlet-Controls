'use strict';
const $=id=>document.getElementById(id),el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
const rpc=async(action,data={})=>{
  const r=await chrome.runtime.sendMessage({action,...data});
  if(!r||r.error)throw Error(r?.error||'No reply from Playlet.');
  return r;
};
let view='tv',live,tabs=[],selection=new Set(),watch=[],listTab,windowId,active,editing=false,order=[],inFlight=false,version=0;
const fmt=seconds=>[Math.floor(seconds/3600),Math.floor(seconds/60)%60,Math.floor(seconds)%60].slice(seconds>=3600?0:1).map((x,i)=>i?String(x).padStart(2,'0'):String(x)).join(':');
function status(message,warning=false){
  $('status').hidden=!message;$('status').textContent=message||'';$('status').className=warning?'warn':'';
}
function title(v){const b=el('strong',v.title||v.videoId);if(v.author)b.append(el('small',v.author));return b}
function button(text,help,fn,disabled=false){
  const b=el('button',text);b.title=help;b.setAttribute('aria-label',help);b.disabled=disabled;b.onclick=fn;return b;
}
async function extra(){
  const {repair,undo,cleanupNote,tracking}=await chrome.storage.session.get(['repair','undo','cleanupNote','tracking']);
  $('tracking').textContent=tracking?'Last tracked position · '+tracking:'';
  $('undo').hidden=!undo?.entries?.length||undo.until<Date.now();
  $('repair').hidden=!repair||repair.until<Date.now();
  $('cleanNote').textContent=cleanupNote||'';
}
async function action(name,data={},progress='Sending…'){
  if(inFlight)return;
  version++;inFlight=true;status(progress);
  const buttons=Array.from(document.querySelectorAll('button:not(:disabled),input[type=checkbox]:not(:disabled)'));
  buttons.forEach(b=>b.disabled=true);
  try{
    // Keep a previously linked worker protected through an in-place update.
    const r=name==='rate'&&!live?.protectsSpeedQueue
      ?await guardedRate(data.key,()=>rpc(name,data)):await rpc(name,data);
    status(r.message,!r.ok);
    if(name==='batch')report(r);
    if(name==='revise')editing=false;
    if(['music','endMusic','revise'].includes(name)&&r.ok)await chrome.storage.session.remove('rateHold');
    if(name==='launch')status('Playlet connected.');
    return r;
  }catch(e){status(e.message,true);if(name==='revise')editing=false}
  finally{
    inFlight=false;buttons.forEach(b=>b.disabled=false);
    if(view==='tabs')counts();
    if(['autoPair','linkSpeed','forgetSpeed','defaultRate'].includes(name))await showPrefs();
    await Promise.all([refreshTV(),extra()]);
  }
}
function renderQueue(){
  $('upcoming').replaceChildren();
  $('empty').hidden=order.length>0||editing;
  $('fromSaved').hidden=order.length>0||editing;
  $('next').textContent='Up next · '+order.length;
  $('editor').hidden=!editing;$('edit').hidden=!appId||editing||!order.length;
  for(const [i,x] of order.entries()){
    const v=live.upcoming[x],row=el('li',null,'item');
    row.append(el('span',String(i+1).padStart(2,'0'),'number'),title(v));
    if(editing){
      function move(n){order.splice(i,1);if(n!==null)order.splice(n,0,x);renderQueue()}
      const remove=button('×','Remove '+v.title,()=>move(null));remove.className='danger';
      row.append(button('↑','Move up '+v.title,()=>move(i-1),i===0),button('↓','Move down '+v.title,()=>move(i+1),i===order.length-1),remove);
    }
    $('upcoming').append(row);
  }
  $('notice').textContent='Playlet rebuilds the queue.'+(live.current?' Playback may briefly restart at the current position.':'')+(live.history?' Earlier played entries will leave the queue.':'')+(!order.length?' All upcoming videos will be removed.':'');
  $('apply').disabled=order.length===live.upcoming.length&&order.every((x,i)=>x===i);
}
function resetOrder(){order=live.upcoming.map((_,i)=>i);renderQueue()}
async function refreshTV(){
  if(editing||inFlight)return;
  if(!roku){$('connection').textContent='Setup needed';$('offline').hidden=true;return}
  const tick=++version;
  try{
    const r=await rpc('view');
    if(tick!==version||inFlight||editing)return;
    const changed=r.stamp!==live?.stamp;
    live=r;updateExtras(r);
    const held=(await chrome.storage.session.get('rateHold')).rateHold;
    if(tick!==version||editing||inFlight)return;
    $('recoverRate').hidden=!(held&&Date.now()-held.start<300000&&r.current?.videoId===held.id&&
      !r.upcoming.length&&held.items.length&&view==='tv'&&!r.rateResult?.pending);
    if(!$('recoverRate').hidden)$('recoverRate').textContent='Restore '+held.items.length+' items to Up next';
    $('connection').className='on';$('connection').textContent='Connected';
    $('offline').hidden=true;$('online').hidden=false;
    $('currentLabel').textContent=r.player?.state==='pause'?'Paused':r.current?'Now playing':'Ready';
    $('playing').replaceChildren(r.current?title(r.current):el('span','No video playing'));
    const p=r.player;
    $('transport').hidden=!p||!r.current||editing;
    if(p){
      $('toggle').textContent=p.state==='pause'?'Play':'Pause';
      $('progress').value=p.duration?Math.min(1,p.position/p.duration):0;
      $('duration').textContent=p.live?'Live':fmt(p.position)+' / '+fmt(p.duration);
      $('mac').disabled=p.live||!p.duration;$('rewind').disabled=p.live||p.state!=='play'||p.position<2;
      $('skip').disabled=!r.upcoming.length||p.live;
      $('skip').title='Advance by rebuilding Up next. Previously played entries leave the queue.';
    }
    if(changed||!editing&& !$('editor').hidden)resetOrder();
  }catch(e){
    if(tick!==version)return;
    live=null;updateExtras(null);$('recoverRate').hidden=true;$('connection').textContent='Disconnected';$('connection').className='';
    $('online').hidden=true;$('offline').hidden=false;$('reason').textContent=e.message;
  }
}
$('edit').onclick=()=>{editing=true;updateExtras(live);$('transport').hidden=true;resetOrder()};
$('cancel').onclick=()=>{editing=false;updateExtras(live);resetOrder();refreshTV()};
$('apply').onclick=()=>action('revise',{stamp:live.stamp,order},'Applying order on the Roku…');
$('skip').onclick=()=>action('revise',{stamp:live.stamp,order,skip:true},'Starting the next video…');
$('launch').onclick=()=>action('launch',{},'Waiting for Playlet to open…');
$('repair').onclick=()=>action('repair',{},'Restoring the queue…');
$('undo').onclick=async()=>{await action('undo');if(view==='tabs')loadTabs()};
for(const k of ['rewind','toggle','mac'])$(k).onclick=()=>action('control',{videoId:live.current.videoId,key:k,from:live.player.state});
function counts(){
  const n=selection.size,close=$('close').checked;
  $('count').textContent=n+' of '+tabs.length+' video tabs';
  $('all').textContent=n===tabs.length?'Select none':'Select all';$('all').disabled=!tabs.length;
  $('send').disabled=!n||inFlight;
  $('send').textContent=(close?'Queue, Save & Close':n===tabs.length?'Queue All Tabs':'Queue selected')+' ('+n+')';
  $('safety').className=close?'caution':'';
  $('safety').textContent=close?'Only confirmed, paused videos can close. Pinned and grouped tabs stay open. Undo is available for 5 minutes.':'All tabs will stay open. If auto-save is on, the browser briefly shows each video to confirm the save.';
}
async function loadTabs(){
  const r=await rpc('tabs',{windowId});
  tabs=r.tabs;selection=new Set(tabs.map(t=>t.tabId));$('close').checked=false;
  $('videos').replaceChildren();
  if(!tabs.length)$('videos').append(el('p','Open a YouTube video in this window to begin.'));
  for(const t of tabs){
    const row=el('label',null,'item'),box=el('input');box.type='checkbox';box.value=t.tabId;box.checked=true;
    box.onchange=()=>{if(box.checked)selection.add(t.tabId);else selection.delete(t.tabId);counts()};
    const b=title(t),note=el('small',t.discarded?'Open this tab to wake it.':t.pinned?'Pinned':'');
    note.id='tab'+t.tabId;b.append(note);row.append(box,b);$('videos').append(row);
  }
  counts();
  const recent=(await chrome.storage.session.get('batchState')).batchState;
  if(recent&&recent.windowId===windowId&&Date.now()-recent.at<300000&&recent.done.some(d=>tabs.some(t=>t.tabId===d.tabId))){
    report(recent);
    const n=recent.done.filter(r=>r.ok).length;
    status(recent.running?'Transferring videos…':n+' of '+recent.total+' confirmed on the last transfer.',!recent.running&&n!==recent.total);
  }
}
function report(r){
  for(const row of r.done){
    const n=$('tab'+row.tabId);if(n){n.textContent=row.message;n.className=row.ok?'':'warn'}
  }
}
chrome.storage.onChanged.addListener((d,area)=>{
  if(area==='session'&&d.tracking)$('tracking').textContent=d.tracking.newValue?'Last tracked position · '+d.tracking.newValue:'';
  if(area==='session'&&d.cleanupNote)$('cleanNote').textContent=d.cleanupNote.newValue||'';
  const batch=d.batchState?.newValue;
  if(area==='session'&&batch&&batch.windowId===windowId&&view==='tabs'&&batch.running){
    status('Transferring '+(batch.done.length+1)+' of '+batch.total+'…');report(batch);
  }
});
$('all').onclick=()=>{
  const select=selection.size!==tabs.length;
  document.querySelectorAll('#videos input').forEach(b=>b.checked=select);
  selection=new Set(select?tabs.map(t=>t.tabId):[]);counts();
};
$('close').onchange=counts;
$('send').onclick=async()=>{
  const close=$('close').checked;
  const entries=tabs.filter(t=>selection.has(t.tabId));
  await action('batch',{entries,windowId,close,confirm:close?'queue-save-close':null},'Checking selected videos…');
  $('close').checked=false;counts();
};
function showList(){
  const query=$('filter').value.trim().toLowerCase(),list=$('list');list.replaceChildren();
  if(choosing){
    for(const x of eligibleLater()){
      const row=el('label',null,'item'),box=el('input');box.type='checkbox';box.checked=restoreChoice.has(x.videoId);
      box.disabled=!box.checked&&restoreChoice.size>=30;
      box.onchange=()=>{
        if(box.checked)restoreChoice.add(x.videoId);else restoreChoice.delete(x.videoId);
        for(const b of list.querySelectorAll('input'))b.disabled=!b.checked&&restoreChoice.size>=30;
        markRecovery();
      };
      const label=title(x);
      label.append(el('small',x.percent>0?x.percent+'% watched on YouTube':'No progress shown'));
      row.append(box,label);list.append(row);
    }
    if(!list.children.length)list.append(el('p','No more matching videos to restore.'));
    markRecovery();$('more').hidden=watch.length<1;return;
  }
  for(const item of watch.filter(v=>(v.title+' '+v.author).toLowerCase().includes(query))){
    const row=el('div',null,'item');
    const cast=mode=>action('listCast',{mode,videoId:item.videoId,tabId:listTab});
    row.append(title(item),button('Play','Play '+item.title,()=>cast('play')),button('+ Queue','Queue '+item.title,()=>cast('queue')));
    list.append(row);
  }
  if(!list.children.length)list.append(el('p',query?'No matching videos loaded.':'No saved videos found.'));
  $('more').hidden=watch.length<1;
}
$('filter').oninput=showList;
async function loadList(more=false,refresh=false){
  $('list').replaceChildren(el('p','Reading your Watch Later playlist from YouTube…'));
  $('more').hidden=true;
  $('restoreApply').disabled=true;$('nextTen').disabled=true;
  try{
    const r=await rpc('list',{windowId,more,refresh});
    listTab=r.tabId;watch=r.items;
    for(const id of restoreChoice)if(!watch.some(x=>x.videoId===id&&!x.complete&&!x.unavailable))restoreChoice.delete(id);
    showList();
  }catch(e){watch=[];restoreChoice.clear();$('list').replaceChildren(el('p',e.message))}
}
$('more').onclick=()=>loadList(true);
async function switchTo(page){
  if(inFlight)return;
  status('');view=page;$('recoverRate').hidden=true;
  if(editing){editing=false;resetOrder()}
  document.querySelectorAll('section').forEach(s=>s.hidden=s.id!==page);
  document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.page===page)));
  if(page==='tabs')await loadTabs();
  if(page==='options')await showPrefs();
  if(page==='saved'){restoreMode(false);await loadList(false,true)}
  await Promise.all([refreshTV(),extra()]);
}
for(const b of document.querySelectorAll('nav button'))b.onclick=()=>switchTo(b.dataset.page).catch(e=>status(e.message,true));
$('refresh').onclick=()=>view==='saved'?loadList(false,true):switchTo(view);
$('configure').onclick=$('firstSetup').onclick=()=>chrome.runtime.openOptionsPage();
chrome.storage.onChanged.addListener((d,area)=>{
  if(area==='local'&&d.connection)location.reload();
});
async function init(){
  await settingsReady;
  $('intro').hidden=!!roku;
  $('advancedOptions').hidden=!appId;
  $('remoteInfo').hidden=!!appId;
  for(const id of ['launch','launchOption','cleanupOption','cleanupInfo'])$(id).hidden=!appId;
  $('mixSetup').hidden=!!mixList;
  if(roku){
    $('deviceName').textContent='Roku · '+roku;
    $('remote').href='http://'+roku+':8888/index.html#remote';
    $('remote').hidden=false;
  }

  const [t]=await chrome.tabs.query({active:true,currentWindow:true});
  windowId=t.windowId;
  const info=await rpc('tabs',{windowId});active=info.tabs.find(v=>v.tabId===t.id);
  if(active){
    $('selected').hidden=false;
    for(const mode of ['play','queue','later'])$(mode).onclick=e=>action('selected',{mode,tabId:t.id,videoId:active.videoId,inspectOnly:mode==='later'&&e.altKey});
  }
  const prefs=await chrome.storage.local.get({queueAlsoSaves:false,autoLaunch:true,cleanup:false});
  for(const [id,pref] of [['both','queueAlsoSaves'],['start','autoLaunch'],['cleanup','cleanup']]){
    const b=$(id);b.checked=prefs[pref]===true;b.disabled=false;
    b.onchange=async()=>{try{await chrome.storage.local.set({[pref]:b.checked});status('Setting saved.')}catch{b.checked=!b.checked;status('Could not save that setting.',true)}};
  }
  for(const c of await chrome.commands.getAll()){
    if(c.name.startsWith('_'))continue;
    const row=el('div',null,'shortcut');row.append(el('span',c.description),el('kbd',c.shortcut||'Unassigned'));$('shortcuts').append(row);
  }
  await showPrefs();
  await switchTo('tv');
  const last=(await chrome.storage.session.get('mixResult')).mixResult;
  if(last&&Date.now()-last.at<30000)status(last.message,!last.ok);
  setInterval(()=>{if(!document.hidden&&!inFlight&&!editing)refreshTV()},4500);
}

const speedValues=[1,1.25,1.5,1.75,2];
for(const rate of speedValues){
  for(const id of ['rates','defaults']){
    const b=button(rate+'×',(id==='rates'?'Set Roku speed to ':'Default speed ')+rate+'×',()=>{
      if(id==='defaults')return action('defaultRate',{rate},'Saving default…');
      if(!live?.linked)return switchTo('options');
      action('rate',{rate,key:live.key},'Measuring '+rate+'× on the Roku. Keep this panel open…');
    });
    b.dataset.value=String(rate);$(id).append(b);
  }
}
function markRate(id,value,disabled){
  for(const b of $(id).children){b.setAttribute('aria-pressed',String(Number(b.dataset.value)===value));b.disabled=disabled}
}
async function showPrefs(){
  const [prefs,s]=await Promise.all([chrome.storage.local.get({musicSize:10,defaultSpeed:1}),rpc('speedInfo')]);
  await syncUI();
  for(const id of ['autoMix','syncNow','export'])$(id).disabled=!mixList;
  $('size').value=String(prefs.musicSize);
  markRate('defaults',prefs.defaultSpeed,false);
  $('linkMode').textContent=s.automatic?'Roku saved · Auto reconnect on':'Playlet linked for this session';
  $('paired').hidden=!s.paired;$('pairBox').hidden=s.paired;
}
function updateExtras(r){
  const append=!!r?.upcoming?.length;
  $('shuffle').disabled=editing||inFlight||!mixList;
  $('musicLabel').textContent=append?'Queue Shuffled Music':'Shuffle My Music';
  $('musicHint').textContent=!mixList?'Add link in Settings':append?'After your current queue':r?.current?'Starts music now':'Your recent favourites';
  $('endMusic').hidden=!r?.isMix||editing;
  const info=r?.rateResult?.key===r?.key?r?.rateResult:null;
  const play=r?.player?.state==='play'&&!r.player.live&&r.player.duration;
  $('speedBox').hidden=!!r?.player?.live;
  $('setup').hidden=!!r?.linked;
  markRate('rates',info?.ok?info.rate:null,!play||!r?.linked||!!info?.pending);
  $('speedNote').textContent=!r?.linked?'Speed requires a Playlet TV link.':!play?'Resume to adjust speed.':info?.message||(r?.autoLink?'Auto reconnect on · Choose a speed.':'Select a speed to check it on Roku.');
  $('speedNote').className=info?.ok===false?'warn':'';
}
$('recoverRate').onclick=async()=>{
  if(inFlight||editing)return;
  inFlight=true;version++;$('recoverRate').disabled=true;
  try{
    const held=(await chrome.storage.session.get('rateHold')).rateHold;
    if(!held||Date.now()-held.start>=300000||held.id!==live?.current?.videoId||live.upcoming.length)throw Error('Queue changed or recovery expired.');
    status('Verifying and restoring Up next…');
    const note=await keepUpNext(held,true);
    if(!/^Restored \d+ items to Up next/.test(note))throw Error(note||'Queue already restored.');
    await chrome.storage.session.remove('rateHold');status(note);
  }catch(e){status(e.message,true)}
  finally{inFlight=false;$('recoverRate').disabled=false;await refreshTV()}
};
$('setup').onclick=()=>switchTo('options');
$('shuffle').onclick=()=>action('music',{stamp:live?.stamp,append:!!live?.upcoming?.length},'Reading your Replay Mix…');
$('endMusic').onclick=()=>{
  if(!live?.isMix||editing)return;
  if(confirm('Stop this mix and clear the Playlet queue, including earlier played entries?'))action('endMusic',{stamp:live.stamp},'Stopping this mix…');
};
$('autoPair').onclick=()=>action('autoPair',{},'Finding Playlet on your Roku…');
$('pairForm').onsubmit=async e=>{
  e.preventDefault();const code=$('code').value;$('code').value='';
  await action('linkSpeed',{code},'Linking with Playlet…');
};
$('unlink').onclick=()=>action('forgetSpeed');
$('size').onchange=async()=>{await chrome.storage.local.set({musicSize:Number($('size').value)});status('Shuffle size saved.')};
$('export').onclick=async()=>{
  $('export').disabled=true;status('Reading your Replay Mix…');
  try{
    const r=await rpc('mixExport');
    if(!r.tracks?.length)throw Error('Your mix has no available tracks.');
    const blob=new Blob([r.tracks.join('\n')],{type:'text/plain;charset=utf-8'});
    const link=el('a');link.href=URL.createObjectURL(blob);link.download='Playlet-Music.txt';
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    status('Download requested for '+r.tracks.length+' song IDs. Put Playlet-Music.txt in iCloud Drive → Shortcuts.');
  }catch(e){status(e.message,true)}
  finally{$('export').disabled=false}
};
chrome.storage.onChanged.addListener((d,area)=>{
  if(area!=='session')return;
  if(d.mixResult?.newValue&&view==='tv')status(d.mixResult.newValue.message,!d.mixResult.newValue.ok);
  if(d.speedResult&&live&&!inFlight&&!editing)refreshTV();
});
const restoreChoice=new Set();
let choosing=false;
function eligibleLater(){
  let f=$('filter').value.trim().toLowerCase();
  const ids=new Set([live?.current?.videoId,...(live?.upcoming||[]).map(x=>x.videoId)]);
  return watch.filter(x=>!x.complete&&!x.unavailable&&!ids.has(x.videoId)&&(x.title+' '+(x.author||'')).toLowerCase().includes(f));
}
function markRecovery(){
  const n=restoreChoice.size;
  $('restoreApply').disabled=inFlight||!n;
  $('restoreApply').textContent=n?'Restore '+n+' to Playlet':'Select videos to restore';
  const options=eligibleLater();
  $('nextTen').disabled=!options.some(v=>!restoreChoice.has(v.videoId))||n>=30;
  $('restoreNote').textContent=(live?.current||live?.upcoming?.length?'Adds after your queue. ':'Starts the first video if Playlet is idle. ')+
    'Skips finished videos marked by YouTube. Check titles with no progress shown.';
}
function restoreMode(on){
  choosing=on;restoreChoice.clear();$('filter').value='';
  $('restoreTools').hidden=!on;$('restoreApply').hidden=!on;
  $('restoreMode').textContent=on?'Cancel':'Restore queue';
  showList();
}
$('fromSaved').onclick=async()=>{await switchTo('saved');restoreMode(true)};
$('restoreMode').onclick=()=>restoreMode(!choosing);
$('nextTen').onclick=()=>{
  for(const x of eligibleLater().filter(x=>!restoreChoice.has(x.videoId)).slice(0,10)){
    if(restoreChoice.size>=30)break;
    restoreChoice.add(x.videoId);
  }
  showList();
};
$('restoreApply').onclick=async()=>{
  if(inFlight||!restoreChoice.size)return;
  const ids=watch.filter(x=>restoreChoice.has(x.videoId)).map(x=>x.videoId);
  const r=await action('restoreLater',{ids,tabId:listTab},'Restoring videos in Watch Later order…');
  for(const id of r?.restored||[])restoreChoice.delete(id);
  if(r?.ok){restoreMode(false);await switchTo('tv');status(r.message)}
  else showList();
};
async function syncUI(){
  const p=await chrome.storage.local.get(['autoMix','mixSyncResult','mixSyncAt']);
  $('autoMix').checked=!!p.autoMix;
  const r=p.mixSyncResult;
  const when=p.mixSyncAt?new Date(p.mixSyncAt).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
  $('syncNote').textContent=[r?.message||'Only song IDs are shared through iCloud Drive.',when?'Last checked '+when:''].filter(Boolean).join(' · ');
  $('syncNote').className=r?.ok===false?'warn':'';
}
async function syncNow(){
  if(inFlight)return;
  await action('syncMix',{},'Refreshing the Mac and iPhone song list…');await syncUI();
}
$('syncNow').onclick=syncNow;
$('autoMix').onchange=async()=>{
  const enabled=$('autoMix').checked;
  await chrome.storage.local.set({autoMix:enabled});
  if(enabled)await syncNow();else status('Automatic updates are off. Your current song list is unchanged.');
};
chrome.storage.onChanged.addListener((d,area)=>{
  if(area==='local'&&(d.mixSyncResult||d.autoMix))syncUI().catch(()=>{});
});

init().catch(e=>status(e.message,true));
