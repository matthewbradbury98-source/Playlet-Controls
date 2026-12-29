'use strict';
// A linked TV can report an empty Up next list during a speed switch. Hold
// only the active transaction in memory. Never clear or replace the TV queue.
async function rateSnapshot(key){
  const q=await readQueue(),id=q.nowPlaying?.videoId;
  if(key!==q.index+':'+id||!validId(id))throw Error('The current video changed.');
  const items=upcoming(q).map(compact);
  if(!items.length)return;
  if(new Set(items.map(x=>x?.videoId)).size!==items.length||items.some(v=>!validId(v?.videoId)))
    throw Error('Cannot safely protect duplicate or unavailable queue entries during a speed change.');
  const p=await player();
  if(!playable(p)||p.state!=='play')throw Error('Resume playback before adjusting the speed.');
  return {id,items,position:p.position,duration:p.duration,start:Date.now(),index:q.index,signature:stamp(q)};
}
const rateQueueWarn='Up next changed during the speed check. Check Playlet before continuing.';
function rateIdentity(before,q,p,manual=false){
  const elapsed=(Date.now()-before.start)/1000;
  if(manual)return elapsed>=0&&elapsed<300&&playable(p)&&q.nowPlaying?.videoId===before.id&&
    q.items[q.index]?.videoId===before.id&&Math.abs(p.duration-before.duration)<1;
  return elapsed<100&&elapsed>=0&&playable(p)&&p.state==='play'&&q.nowPlaying?.videoId===before.id&&
    q.items[q.index]?.videoId===before.id&&(q.index===before.index||q.index===0)&&
    Math.abs(p.duration-before.duration)<1&&p.position>=before.position-0.5&&p.position<=before.position+2.3*elapsed+3;
}
async function keepUpNext(before,manual=false){
  if(!before)return '';
  let q=await readQueue();
  if(stamp(q)===before.signature)return '';
  if(q.nowPlaying?.videoId!==before.id||upcoming(q).length||!rateIdentity(before,q,await player(),manual))return rateQueueWarn;
  // Do not race a transient response or a new addition from another remote.
  await wait(650);
  const check=await readQueue();
  if(stamp(check)===before.signature)return '';
  if(stamp(check)!==stamp(q)||!rateIdentity(before,check,await player(),manual))return rateQueueWarn;
  const sameBatch=(await chrome.storage.session.get('mixBatch')).mixBatch;
  const batchIds=sameBatch?.ids?.slice(before.index-sameBatch.first);
  const belongs=batchIds&&JSON.stringify(batchIds)===JSON.stringify([before.id,...before.items.map(x=>x.videoId)]);
  let sent=0;
  for(const item of before.items){
    try{
      await requirePlaylet();
      const now=await readQueue();
      if(stamp(now)!==stamp(q)||!rateIdentity(before,now,await player(),manual))return rateQueueWarn;
      const answer=await change({...item,action:'queue'},false);
      const next=await readQueue();
      if(answer.duplicate||next.nowPlaying?.videoId!==before.id||next.index!==q.index||
         next.items.length!==q.items.length+1||next.items.at(-1)?.videoId!==item.videoId||
         q.items.some((x,i)=>next.items[i]?.videoId!==x?.videoId))return rateQueueWarn;
      sent++;q=next;
    }catch{return 'Restored '+sent+' of '+before.items.length+' items. Check the Roku queue.'}
  }
  if(belongs&&q.index!==before.index)await chrome.storage.session.set({mixBatch:{first:q.index,ids:batchIds}});
  return 'Restored '+sent+' items to Up next.';
}
async function guardedRate(key,run){
  const before=await rateSnapshot(key);
  if(before){
    await chrome.storage.session.set({rateHold:before});
    await chrome.alarms.create('releaseRateHold',{delayInMinutes:5});
  }
  let result,problem;
  try{result=await run()}catch(e){problem=e}
  let note='';
  if(before){
    try{
      note=await keepUpNext(before);
      if(!note&&!problem){
        await wait(2200);
        note=await keepUpNext(before);
      }
    }catch{note='Could not verify Up next. Check the Roku queue.'}
  }
  if(problem)throw Error([problem.message,note].filter(Boolean).join(' · '));
  if(!note)return result;
  return {...result,message:result.message+' · '+note,ok:result.ok&&/^Restored \d+ items to Up next/.test(note)};
}
