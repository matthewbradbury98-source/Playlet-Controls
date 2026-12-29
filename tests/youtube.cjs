const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const source=fs.readFileSync('PlayletControls/later.js','utf8');
function mock(selected,flags={}){
  const row={isConnected:true,innerText:'Watch later',matches:()=>false,
    closest:s=>s.startsWith('button,')?row:null,getClientRects:()=>[1],
    querySelectorAll:()=>[],dispatchEvent(){opened=false;},
    getAttribute(k){if(k==='aria-label')return 'Watch later, Private'+(selected==null?'':selected?', Selected':', Not selected');
      if(k==='aria-checked'&&flags.conflicting)return 'true';return null;},
    click(){stats.writes++;selected=!selected;if(flags.hideOnClick)opened=false;}
  };
  let opened=false;
  const stats={writes:0,opened:0},location={href:'https://www.youtube.com/watch?v=example0001'};
  const button={...row,getAttribute:k=>k==='aria-label'?'Save to playlist':null,click(){opened=true;stats.opened++;if(flags.navigation)location.href+='&different';}};
  const document={querySelector:()=>({querySelectorAll:()=>[button]}),querySelectorAll:s=>opened&&s.startsWith('[aria-label^=')?[row]:[]};
  let now=0;
  const api=vm.runInNewContext(source+'\nplayletLater;',{
    window:{addEventListener(){},removeEventListener(){}},document,location,
    Date:{now:()=>now},getComputedStyle:()=>({display:'block'}),KeyboardEvent:class{},setTimeout(fn,delay){now+=delay;setImmediate(fn)}
  });
  return {stats,run:opt=>api.save(null,()=>true,opt)};
}
test('Watch Later saves once and a second click cannot remove it',async()=>{
 const m=mock(false);assert.equal(await m.run(),'saved');assert.equal(await m.run(),'existing');assert.equal(m.stats.writes,1);
});
test('Existing Watch Later entry stays selected',async()=>{
 const m=mock(true);assert.equal(await m.run(),'existing');assert.equal(m.stats.writes,0);
});
test('Watch Later read-only check never writes',async()=>{
 const m=mock(false);assert.equal(await m.run({inspectOnly:true}),'available');assert.equal(m.stats.writes,0);
});
test('Reopens picker to confirm without toggling again',async()=>{
 const m=mock(false,{hideOnClick:true});assert.equal(await m.run(),'saved');assert.equal(m.stats.writes,1);assert.equal(m.stats.opened,2);
});
test('Refuses to toggle when YouTube gives conflicting or missing selection state',async()=>{
 for(const m of [mock(false,{conflicting:true}),mock(null)]){await assert.rejects(m.run(),/No change made/);assert.equal(m.stats.writes,0);}
});
test('Navigation during a save cancels the action',async()=>{
 const m=mock(false,{navigation:true});await assert.rejects(m.run(),/changed/);assert.equal(m.stats.writes,0);
});
test('Version-specific row and narrow permissions match the manifest',()=>{
 const mf=JSON.parse(fs.readFileSync('PlayletControls/manifest.json','utf8'));
 assert.ok(fs.readFileSync('PlayletControls/cards.css','utf8').includes('data-pc-version="'+mf.version+'"'));
 assert.deepEqual(mf.permissions.sort(),['activeTab','alarms','nativeMessaging','scripting','storage']);assert.deepEqual(mf.content_scripts[0].js,['later.js','youtube.js']);
});
// Isolate the content script's actual action handler and simulate its two independent destinations.
const actions=fs.readFileSync('PlayletControls/youtube.js','utf8').split('  async function act(')[1].split('  chrome.runtime.onMessage')[0];
function scenario({paired=true,offline=false,blocked=false}={}){
 const calls=[],id='example0002';
 const env={
   active:new Set(),both:paired,location:{href:'watch'},idFor:()=>id,
   info:()=>({videoId:id,timestamp:55,media:{isConnected:true,pause(){calls.push('paused')}}}),
   playletLater:{async save(){calls.push('youtube');if(blocked)throw Error('Sign in');return 'saved'}},
   chrome:{runtime:{id:'extension',async sendMessage(m){calls.push(m.action);if(m.action==='queue')assert.equal(m.timestamp,undefined);
      return offline?{ok:false,error:'TV unavailable'}:{ok:true}}}}
 };
 return {calls,act:vm.runInNewContext('async function act('+actions+'\nact;',env)};
}
test('Watch Later works independently when Playlet is closed',async()=>{
 const {act,calls}=scenario({offline:true});const r=await act('later',null);
 assert.deepEqual(calls,['youtube']);assert.ok(r.message.includes('Saved to YouTube'));
});
test('Default Queue action does not touch YouTube playlists',async()=>{
 const {act,calls}=scenario({paired:false});await act('queue',null);assert.deepEqual(calls,['queue']);
});
test('Combined queue and save on success reports both',async()=>{
 const {act,calls}=scenario();const r=await act('queue',null);
 assert.deepEqual(calls,['queue','youtube']);assert.equal(r.warning,false);assert.match(r.message,/Added to the Playlet queue.*Saved to YouTube/);
});
test('Combined action distinguishes a failed queue from a failed save',async()=>{
 const a=await scenario({offline:true}).act('queue',null);
 assert.equal(a.warning,true);assert.match(a.message,/TV unavailable.*Saved to YouTube/);
 const b=await scenario({blocked:true}).act('queue',null);
 assert.equal(b.warning,true);assert.match(b.message,/Added to the Playlet queue.*Sign in/);
});
test('Paired setting leaves immediate playback independent of Watch Later',async()=>{
 const {act,calls}=scenario();await act('play',null);assert.deepEqual(calls,['play','paused']);
});
test('Cleanup removes a confirmed save only once and never re-adds it',async()=>{
 const m=mock(true);assert.equal(await m.run({remove:true}),'removed');assert.equal(await m.run({remove:true}),'absent');assert.equal(m.stats.writes,1);
});
