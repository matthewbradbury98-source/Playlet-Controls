'use strict';
// YouTube supplies this personalised playlist to the signed-in account.
// Read only Replay Mix playlist entries. Never access cookies or the history feed.
function checkPlaylist(){
  if(!mixList)throw Error('Add your YouTube Replay Mix link in Set up Roku.');
}
const isReplay=url=>{
  try{const u=new URL(url);return !!mixList&&u.origin==='https://www.youtube.com'&&u.pathname==='/playlist'&&u.searchParams.get('list')===mixList}
  catch{return false}
};
async function replayTracks(){
  checkPlaylist();
  const candidates=await chrome.tabs.query({url:'https://www.youtube.com/playlist*'});
  let t=candidates.find(x=>!x.incognito&&!x.pendingUrl&&!x.discarded&&isReplay(x.url));
  if(!t)t=await chrome.tabs.create({url:mixAddress,active:false});
  for(let i=0;i<24;i++){
    const page=await chrome.tabs.get(t.id);
    if(page.incognito||page.discarded||page.pendingUrl&&!isReplay(page.pendingUrl)||page.status==='complete'&&!isReplay(page.url))
      throw Error('Open your signed-in Replay Mix and retry.');
    if(isReplay(page.url)&&!page.pendingUrl&&page.status==='complete'){
      await prepare(page);
      const data=await send(t.id,{action:'readReplay',mixList}).catch(()=>null);
      if(data?.verified&&data?.items?.length&&isReplay((await chrome.tabs.get(t.id)).url))return data.items;
      if(data?.empty)break;
    }
    await wait(450);
  }
  throw Error('No music found. Check your signed-in YouTube Replay Mix tab, then retry.');
}
function shuffleTracks(items,exclude,limit,random=Math.random){
  const seen=new Set(exclude),tracks=[];
  for(const item of items){
    if(!validId(item?.videoId)||!clean(item.title,200)||seen.has(item.videoId))continue;
    seen.add(item.videoId);tracks.push(compact(item));
  }
  for(let i=tracks.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [tracks[i],tracks[j]]=[tracks[j],tracks[i]];
  }
  return tracks.slice(0,limit);
}
async function musicStatus(message,ok=true,running=false){
  const result={message,ok,running,at:Date.now()};
  await session.set({mixResult:result});
  return result;
}
let mixing=false;
async function shuffleMusic(m){
  if(mixing||busyBatch)throw Error('Wait for the current transfer to finish.');
  mixing=true;
  try{
    await musicStatus('Finding your most played songs…',true,true);
    const fresh=(await local.get('autoMix')).autoMix?await syncReplay(true):null;
    const tracks=fresh?.items||await replayTracks();
    const size=(await local.get('musicSize')).musicSize;
    return await serial(async()=>{
      const initial=await connected(true);
      await requirePlaylet();
      if(m.stamp&&stamp(initial)!==m.stamp)throw Error('Playback changed. Refresh and try again.');
      const append=upcoming(initial).length>0;
      if(initial.nowPlaying&&!m.stamp)throw Error('A video is playing. Refresh before starting a mix.');
      if(append&&!m.append)throw Error('The queue is in use. Refresh to add music at the end.');
      if(!append&&m.append)throw Error('Playback changed. Refresh to start your mix.');
      const ids=[initial.nowPlaying,...initial.items].map(x=>x?.videoId);
      const songs=shuffleTracks(tracks,ids,[3,5,10,20,30].includes(size)?size:10);
      if(!songs.length)throw Error('No new songs found in your Replay Mix. Tracks already queued are skipped.');
      let added=0,expected=stamp(initial),first;
      const music=new Set((await sessionValue('mixItems'))||[]);
      for(const track of songs){
        await requirePlaylet();
        if(stamp(await readQueue())!==expected)return musicStatus('Queue changed. '+added+' songs confirmed before stopping.',false);
        const play=!append&&added===0;
        try{
          const r=await change({...track,action:play?'play':'queue'},false);
          if(r.duplicate)break;
          const q=await readQueue();
          const actual=play?q.nowPlaying:q.items.at(-1);
          if(actual?.videoId!==track.videoId)throw Error('Queue changed. Check the TV before retrying.');
          if(play)first=track.videoId;
          expected=stamp(q);
          music.add(track.videoId);added++;
          await session.set({mixItems:[...music].slice(-250)});
          await musicStatus('Sent '+added+' of '+songs.length+' songs to Playlet…',true,true);
        }catch(e){return musicStatus(added+' of '+songs.length+' songs confirmed. '+e.message,false)}
      }
      if(!append){
        if(first)await session.set({mixBatch:{first:initial.index+1,ids:songs.slice(0,added).map(x=>x.videoId)}});
        if(!appId)return musicStatus(added+' songs confirmed in Playlet. Check your TV for playback.');
        for(let n=0;n<22;n++){
          const p=await player();
          if(ready(p)&&p.state==='play'&&p.position>0&&(await readQueue()).nowPlaying?.videoId===first)
            return musicStatus('Playing your Replay Mix on Roku · '+added+' songs shuffled.');
          await wait(450);
        }
        return musicStatus(added+' songs sent. Playback hasn’t been confirmed. Check the TV.',false);
      }
      return musicStatus(added+' shuffled songs added after your existing queue.');
    });
  }catch(e){return musicStatus(e.message,false)}
  finally{mixing=false}
}
function isCurrentMix(batch,signature){
  if(!batch?.ids?.length)return false;
  const [index,id,items]=JSON.parse(signature);
  return !!id&&index>=batch.first&&items[index]===id&&
    JSON.stringify(items.slice(batch.first))===JSON.stringify(batch.ids);
}
async function endMusic(m){
  const q=await readQueue();
  if(stamp(q)!==m.stamp||!isCurrentMix(await sessionValue('mixBatch'),m.stamp))
    throw Error('The queue changed. No tracks removed.');
  await clearChecked(m.stamp);
  await session.remove(['mixResult','mixBatch','mixItems','handledRate']);
  return {ok:true,message:'Music stopped. Playlet queue is empty.'};
}

// The only track list written outside the browser is the existing Apple Shortcuts
// export. Never send any part of the viewing queue or account to the helper.
const mixPeriod=6*60*60*1000;
let syncJob;
// Extract the named playlist object from the public playlist page as data.
// Don't execute page code, scan arbitrary watch links or use recommendations.
function playlistObject(html,key){
  const match=new RegExp('"'+key+'"\\s*:\\s*\\{').exec(html);
  if(!match)return null;
  const start=match.index+match[0].length-1;
  let quoted=false,depth=0;
  for(let i=start;i<html.length;i++){
    const c=html[i];
    if(quoted){
      if(c==='\\')i++;
      else if(c==='"')quoted=false;
    }else if(c==='"')quoted=true;
    else if(c==='{')depth++;
    else if(c==='}'&&--depth===0){
      try{return JSON.parse(html.slice(start,i+1))}catch{return null}
    }
  }
  return null;
}
function readReplayMetadata(html){
  if(typeof html!=='string'||html.length>10000000||
     !/"(?:LOGGED_IN"\s*:\s*true|loggedOut"\s*:\s*false)\b/.test(html)||
     /"(?:LOGGED_IN"\s*:\s*false|loggedOut"\s*:\s*true)\b/.test(html))return [];
  const title=playlistObject(html,'playlistMetadataRenderer')?.title||
    html.match(/<title>\s*([^<]+?)\s*-\s*YouTube\s*<\/title>/i)?.[1];
  if(!/^Replay Mix$/i.test(title||''))return [];
  let list=playlistObject(html,'playlistVideoListRenderer');
  if(!list){
    // YouTube also delivers Replay Mix as a grid of Shorts.
    const tabs=playlistObject(html,'twoColumnBrowseResultsRenderer')?.tabs;
    if(!Array.isArray(tabs))return [];
    const primary=tabs.find(t=>t?.tabRenderer?.selected)?.tabRenderer?.content;
    const section=primary?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents?.[0];
    list=primary?.richGridRenderer||section?.gridRenderer||section?.richGridRenderer;
  }
  if(!Array.isArray(list?.contents)||list.playlistId&&list.playlistId!==mixList)return [];
  const tracks=[];
  for(const raw of list.contents){
    const entry=raw?.richItemRenderer?.content||raw;
    const row=entry?.playlistVideoRenderer,card=entry?.lockupViewModel,short=entry?.shortsLockupViewModel;
    if(entry?.continuationItemRenderer)return []; // Let the rendered page finish the list.
    if(row?.isPlayable===false||row?.upcomingEventData||row?.badges?.some(b=>b.metadataBadgeRenderer?.style==='BADGE_STYLE_TYPE_LIVE_NOW'))continue;
    if(card&&card.contentType!=='LOCKUP_CONTENT_TYPE_VIDEO')continue;
    const endpoint=row?.navigationEndpoint?.watchEndpoint;
    const reel=entry?.reelItemRenderer;
    if(endpoint?.playlistId&&endpoint.playlistId!==mixList)continue;
    const videoId=row?.videoId||card?.contentId||reel?.videoId||
      short?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId||short?.onTap?.innertubeCommand?.watchEndpoint?.videoId||
      short?.entityId?.match(/^shorts-shelf-item-([a-zA-Z0-9_-]{11})$/)?.[1];
    const name=clean(row?.title?.simpleText||row?.title?.runs?.[0]?.text||
      card?.metadata?.lockupMetadataViewModel?.title?.content||short?.overlayMetadata?.primaryText?.content||
      reel?.headline?.simpleText||short?.accessibilityText,200);
    if(name&&!/^\[?(?:Private|Deleted|Unavailable) video\]?$/i.test(name))
      tracks.push({videoId,title:name,author:row?.shortBylineText?.runs?.[0]?.text});
  }
  return uniqueTracks(tracks);
}
async function replayMetadata(){
  const r=await fetch(mixAddress,{credentials:'include',cache:'no-store',redirect:'error',
    referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6500)});
  if(!r.ok||!isReplay(r.url)||!/^text\/html\b/i.test(r.headers.get('Content-Type')||''))return [];
  return readReplayMetadata(await r.text());
}
async function openReplayItems(){
  const pages=await chrome.tabs.query({url:'https://www.youtube.com/playlist*'});
  for(const page of pages){
    if(!isReplay(page.url)||page.incognito||page.discarded||page.pendingUrl||page.status!=='complete')continue;
    await prepare(page);
    const result=await send(page.id,{action:'readReplay',mixList});
    const last=await chrome.tabs.get(page.id);
    if(result?.verified&&isReplay(last.url)&&!last.pendingUrl&&!last.incognito)return uniqueTracks(result.items||[]);
  }
  return [];
}
async function refreshReplayPage(manual=false){
  checkPlaylist();
  const wins=await chrome.windows.getAll({windowTypes:['normal']});
  const w=wins.find(v=>!v.incognito&&v.focused)||wins.find(v=>!v.incognito);
  if(!w)throw Error('Open a regular browser window to refresh your mix.');
  if(manual){
    const visible=await openReplayItems().catch(()=>[]);
    if(visible.length>=30)return visible;
  }
  // In a background tab YouTube may render only the first few thumbnails.
  const metadata=await replayMetadata().catch(()=>[]);
  if(metadata.length>=30)return metadata;
  const t=await chrome.tabs.create({url:mixAddress,windowId:w.id,active:false});
  let adopted=false;
  const onActive=info=>{if(info.tabId===t.id)adopted=true};
  const onChange=(id,c)=>{if(t.id===id&&(c.pinned||c.audible||c.url&&!isReplay(c.url)))adopted=true};
  chrome.tabs.onActivated.addListener(onActive);
  chrome.tabs.onUpdated.addListener(onChange);
  try{
    let last='',stable=0,best=[];
    for(let i=0;i<32;i++){
      await wait(500);
      const page=await chrome.tabs.get(t.id);
      if(page.incognito||page.windowId!==w.id||page.discarded||page.pendingUrl&&!isReplay(page.pendingUrl))break;
      if(page.status!=='complete'||page.pendingUrl)continue;
      if(!isReplay(page.url))break;
      await prepare(page);
      const data=await send(t.id,{action:'readReplay',mixList,loadMore:!adopted&&!page.active&&[5,10,17].includes(i)}).catch(()=>null);
      if(!data?.verified)continue;
      const items=uniqueTracks(data.items||[]);
      const signature=items.map(x=>x.videoId).join(',');
      stable=signature===last?stable+1:0;
      if(items.length>=best.length)best=items;
      if(items.length>=3&&items.length===best.length&&stable>=3&&(items.length>=30||i>=24)){
        const final=await chrome.tabs.get(t.id);
        if(isReplay(final.url)&&!final.pendingUrl&&!final.incognito)return metadata.length>items.length?metadata:items;
        break;
      }
      last=signature;
    }
    throw Error('Check your signed-in Replay Mix. The last shortcut list is unchanged.');
  }finally{
    try{
      const p=await chrome.tabs.get(t.id);
      if(!adopted&&!p.active&&!p.pinned&&!p.audible&&!p.incognito&&!p.pendingUrl&&
        p.windowId===w.id&&isReplay(p.url)&&!p.discarded&&(p.groupId===undefined||p.groupId===-1)&&
        (await chrome.tabs.query({windowId:w.id})).length>1){
        const last=await chrome.tabs.get(t.id);
        if(!adopted&&!last.active&&!last.pinned&&!last.audible&&!last.pendingUrl&&last.url===p.url&&last.windowId===w.id)
          await chrome.tabs.remove(t.id);
      }
    }catch{}
    chrome.tabs.onActivated.removeListener(onActive);
    chrome.tabs.onUpdated.removeListener(onChange);
  }
}
function uniqueTracks(items){
  const seen=new Set(),out=[];
  for(const it of items){
    if(!validId(it?.videoId)||!clean(it.title,200)||seen.has(it.videoId))continue;
    seen.add(it.videoId);out.push(compact(it));if(out.length>=150)break;
  }
  return out;
}
async function storeMusic(items){
  const ids=uniqueTracks(items).map(t=>t.videoId);
  if(ids.length<3)throw Error('Too few songs loaded. The last mix is unchanged.');
  let a;
  try{a=await chrome.runtime.sendNativeMessage(discoveryHost,{action:'syncMix',ids})}
  catch{throw Error('The browser could not start the Mac helper.')}
  if(!a?.ok||a.count!==ids.length){
    const reasons={disabled:'Set up the optional Mac helper with music sync enabled.',partial:'Only '+ids.length+' songs loaded. Kept the last list.',conflict:'The shortcut file has unexpected contents. Kept it unchanged.',
      busy:'iCloud is busy. Try again shortly.',unavailable:'Check Playlet-Music.txt in iCloud Drive → Shortcuts.',
      access:'The Playlet Song List shortcut could not confirm the file. Check Shortcuts on the Mac.',unsupported:'Update the Playlet Mac helper.',
      write:'Could not write the Shortcuts file.',verify:'Could not verify the Shortcuts file.'};
    throw Error(reasons[a?.error]||'Could not refresh the Shortcuts file.');
  }
  const result={ok:true,at:Date.now(),count:a.count,message:a.count+' songs '+(a.changed?'updated in iCloud Drive.':'already up to date.')};
  await local.set({mixSyncResult:result,mixSyncAt:result.at});
  return result;
}
function syncReplay(force=false){
  if(syncJob)return syncJob;
  syncJob=(async()=>{
    const p=await local.get(['autoMix','mixSyncAt']);
    if(!force&&(!p.autoMix||Date.now()-(p.mixSyncAt||0)<mixPeriod))return {ok:true,skipped:true};
    const items=await refreshReplayPage(force);
    if(!force&&!(await local.get('autoMix')).autoMix)return {ok:true,skipped:true};
    const result=await storeMusic(items);
    return {...result,items};
  })().catch(async e=>{
    const result={ok:false,at:Date.now(),message:e.message||'Mix update failed.'};
    await local.set({mixSyncResult:result});return result;
  }).finally(()=>{syncJob=null});
  return syncJob;
}
async function scheduleMix(){
  const {autoMix}=await local.get('autoMix');
  if(!autoMix){await chrome.alarms.clear('refreshMix');return}
  // An overdue mix is retried hourly if the browser was asleep or the network was down.
  await chrome.alarms.create('refreshMix',{delayInMinutes:1,periodInMinutes:60});
}
