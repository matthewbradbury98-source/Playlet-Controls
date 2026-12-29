const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const worker=['config','device','music','preserve','speed','worker'].map(p=>fs.readFileSync('PlayletControls/'+p+'.js','utf8')).join('\n');
const A='example0001',B='example0002',C='example0003',video=videoId=>({videoId,title:'Test',type:'video'}), url=v=>'https://www.youtube.com/watch?v='+v;
const e={addListener(){}};
function load(){
 const s={id:'81234',app:'Playlet',state:'play',position:43,q:{nowPlaying:video(A),items:[A,B,C].map(video),index:0},posts:[],closed:[],opened:[],cache:{},prefs:{connection:{address:'192.168.50.42',channel:'81234',playlist:'RDexampleMixOnly'}}};
 const tab={id:1,url:url(B),status:'complete',windowId:42,index:1};
 s.tab=tab;s.entry={url:tab.url,tabId:1,videoId:B,windowId:42};s.result={ok:true,saved:true,queued:true};
 const chrome={permissions:{contains:async()=>true},runtime:{id:'pc',getURL:x=>'chrome-extension://pc/'+x,onMessage:{addListener:f=>s.handler=f}},
  commands:{onCommand:{addListener:f=>s.shortcut=f}},alarms:{onAlarm:e,create(){},clear(){}},
  storage:{onChanged:e,session:{get:async()=>s.cache,async set(x){Object.assign(s.cache,structuredClone(x))},async clear(){s.cache={}},async remove(k){for(const key of [k].flat())delete s.cache[key]}},local:{get:async()=>s.prefs,set:async v=>Object.assign(s.prefs,structuredClone(v)),remove:async k=>{for(const field of [k].flat())delete s.prefs[field]}}},
  tabs:{get:async()=>s.tab,query:async()=>s.tabs||[s.tab,{id:2,url:'https://example.net/'}],
    sendMessage:async(id,m)=>{s.last=m;return m.action==='probe'?{version:'2'}:m.action==='closeCheck'?{safe:!s.dirty}:{message:'ok',...s.result}},
    async remove(id){s.closed.push(id)},async create(x){s.opened.push(x)}}};
 chrome.runtime.getManifest=()=>({version:'2'});
 async function fetch(u,o){
  const path=new URL(u).pathname;
  if(o.method)s.posts.push([o.method,path]);
  if(path==='/query/active-app')return new Response('<active-app><app id="'+s.id+'" type="'+(s.home?'home':'appl')+'" >'+s.app+'</app></active-app>');
  if(path==='/query/media-player')return new Response('<player state="'+s.state+'" error="false"><plugin id="'+s.id+'"/><position>'+s.position*1000+' ms</position><duration>90000 ms</duration></player>');
  if(path==='/launch/81234'){s.id='81234';s.app='Playlet';return new Response('')}
  if(path==='/keypress/Play'){s.state=s.state==='play'?'pause':'play';return new Response('')}
  if(path==='/keypress/InstantReplay'){s.position-=10;return new Response('')}
  if(!path.startsWith('/api/queue')||s.id!=='81234')throw Error('offline');
  if(!o.method)return Response.json(s.q);
  if(o.method==='DELETE'){s.q={nowPlaying:null,index:-1,items:[]};s.state='close';return new Response('')}
  const item=JSON.parse(o.body);
  if(s.decline===item.videoId){s.decline=null;return new Response(null,{status:400})}
  if(path.endsWith('/play')){s.q.nowPlaying=item;s.q.items.splice(++s.q.index,0,item);s.state='play';s.position=item.timestamp||0}
  else s.q.items.push(item);
  return new Response(null,{status:204});
 }
 const ctx=vm.createContext({fetch,chrome,URL,URLSearchParams,TextDecoder,crypto,performance,AbortSignal,importScripts(){},clearTimeout(){},setTimeout:(f,n)=>{if(!String(f).includes("monitor()"))setImmediate(f)}});
 vm.runInContext(worker,ctx);ctx.applySettings(s.prefs.connection);
 s.run=expr=>vm.runInContext(expr,ctx);
 s.edit=(order,skip=false)=>ctx.revise({stamp:s.run('stamp')(s.q),order,skip});
 s.control=(key,from='play')=>ctx.control({videoId:A,key,from});
 s.close=()=>ctx.closeVerified(s.entry,s.result);
 return Object.assign(s,{ctx});
}
test('Only YouTube video tabs are eligible, including Shorts and live links',async()=>{
 const s=load(),c=s.ctx;assert.equal((await c.tabList(42)).length,1);
 for(const link of ['https://www.youtube.com/shorts/'+B,'https://www.youtube.com/live/'+B,url(B)])assert.equal(c.videoFrom(link),B);
 for(const link of ['https://www.youtube.com/','https://www.youtube.com.evil.example/watch?v='+B,'https://www.youtube.com/playlist?list=WL'])assert.equal(c.videoFrom(link),undefined);
});
test('Queue All never closes tabs unless explicitly selected',async()=>{
 const s=load();const r=await s.ctx.batch({entries:[s.entry],windowId:42});assert.ok(r.ok);assert.equal(s.closed.length,0);
 await assert.rejects(s.ctx.batch({entries:[s.entry],windowId:42,close:true}),/Confirm/);
});
test('Mock Queue, Save & Close requires both destinations and Undo reopens the correct URL and window',async()=>{
 const s=load();await s.ctx.batch({entries:[s.entry],windowId:42,close:true,confirm:'queue-save-close'});assert.deepEqual(s.closed,[1]);
 await s.ctx.undoClose();assert.equal(s.opened[0].url,url(B));assert.equal(s.opened[0].windowId,42);assert.equal(s.opened[0].active,false);assert.equal(s.cache.undo,undefined);
});
for(const [name,mutate] of Object.entries({changed:s=>s.tab.url=url(A),pinned:s=>s.tab.pinned=true,playing:s=>s.tab.audible=true,discarded:s=>s.tab.discarded=true,grouped:s=>s.tab.groupId=3,loading:s=>s.tab.pendingUrl=url(B),moved:s=>s.tab.windowId=43,unsaved:s=>s.result.saved=false,unqueued:s=>s.result.queued=false,warning:s=>s.result.warning=true,missing:s=>s.q.items.splice(1,1),dirty:s=>s.dirty=true,last:s=>s.tabs=[s.tab]})){
 test('Close guard preserves '+name+' tab',async()=>{const s=load();mutate(s);assert.equal(await s.close(),false);assert.deepEqual(s.closed,[])});
}
test('Roku Home launches installed Playlet before casting',async()=>{const s=load();s.id='Roku';s.app='Roku';await s.ctx.change({videoId:C,action:'play'});assert.equal(s.posts[0][1],'/launch/81234')});
test('Never send launch or keys over Other Channel or dev',async()=>{for(const [id,app] of [['dev','Test'],['1','Other Channel']]){
 const s=load();s.id=id;s.app=app;await assert.rejects(s.ctx.launch(true),/protected/);await assert.rejects(s.ctx.remoteKey('Play'));assert.equal(s.posts.length,0)
}});
test('No auto-switch from another app or with auto-launch off',async()=>{const s=load();s.id='4';s.app='Roku Stream Tester';await assert.rejects(s.ctx.launch(false));s.prefs.autoLaunch=false;s.id='Roku';s.app='Roku';await assert.rejects(s.ctx.connected(true));assert.equal(s.posts.length,0)});
test('Reorder preserves the active title, paused state and timestamp',async()=>{const s=load();s.state='pause';await s.edit([1,0]);assert.deepEqual(s.q.items.map(x=>x.videoId),[A,C,B]);assert.equal(s.position,43);assert.equal(s.state,'pause')});
test('Remove upcoming only',async()=>{const s=load();await s.edit([1]);assert.deepEqual(s.q.items.map(x=>x.videoId),[A,C])});
test('Skip goes to the next ID without re-queueing it',async()=>{const s=load();await s.edit([0,1],true);assert.deepEqual(s.q.items.map(x=>x.videoId),[B,C]);assert.equal(s.position,0)});
test('Stale and invalid edits refuse to clear',async()=>{const s=load();await assert.rejects(s.ctx.revise({stamp:'stale',order:[]}));await assert.rejects(s.edit([0,0]));await assert.rejects(s.edit([3]));assert.equal(s.posts.length,0)});
test('Failed partial rebuild rolls back the original order',async()=>{const s=load();s.decline=C;await assert.rejects(s.edit([1,0]),/Restored/);assert.deepEqual(s.q.items.map(x=>x.videoId),[A,B,C]);assert.equal(s.cache.repair,undefined)});
test('Pause, play, rewind and hand back to a new Mac tab with timestamp',async()=>{const s=load();await s.control('toggle');assert.equal(s.state,'pause');await s.control('toggle','pause');await s.control('rewind');assert.equal(s.position,33);await s.control('mac');assert.equal(s.state,'pause');assert.equal(s.opened[0].url,url(A)+'&t=33s')});
test('Read Watch Later from only the signed-in playlist',()=>{const {ctx:c}=load();assert.ok(c.isList('https://www.youtube.com/playlist?list=WL'));assert.ok(!c.isList('https://www.youtube.com/playlist?list=WL1'));assert.ok(!c.isList('https://example.com/playlist?list=WL'))});
test('Manual saves and disabled cleanup are untracked',async()=>{const s=load();await s.ctx.remember({videoId:B,profile:'profile'});assert.deepEqual(s.cache,{});s.prefs.cleanup=true;await s.ctx.remember({videoId:B,profile:'profile'});assert.ok(s.cache['auto_'+B]);await s.ctx.removeFinished(A);assert.equal(s.last,undefined)});
test('Completion requires a recent near-end sample plus advancing or closing',()=>{const {ctx:c}=load();const prev={id:A,index:0,next:B,state:'play',duration:60,position:59,time:5000};
 const after={id:B,index:1,state:'play'};assert.ok(c.finished(prev,after,6600));for(const p of [{state:'pause'},{position:30},{next:C}])assert.equal(c.finished({...prev,...p},after,6600),false);
 assert.equal(c.finished(prev,after,60000),false);assert.equal(c.finished(prev,{...after,index:2},6600),false);
});
test('Shortcuts operate on the active video and never close tabs',async()=>{const s=load();for(const key of ['queue','play','later']){await s.shortcut(key,s.tab);assert.equal(s.last.action,key);assert.equal(s.last.id,B)}assert.deepEqual(s.closed,[])});
test('Streaming Stick+ labels its home node Roku Dynamic Menu',async()=>{const s=load();s.id='12345';s.app='Roku Dynamic Menu';s.home=true;await s.ctx.change({videoId:C,action:'play'});assert.equal(s.posts[0][1],'/launch/81234')});
test('Paired batch activates each selected tab for native YouTube save, then returns to the initiating tab',async()=>{
 const s=load(),{chrome}=s.ctx;s.prefs.queueAlsoSaves=true;
 const v=[s.tab,{...s.tab,id:3,url:url(C),index:3}],current={id:7,windowId:42},switched=[];let focused=current;
 chrome.tabs.query=async q=>q.active?[focused]:[...v,current];
 chrome.tabs.get=async id=>[...v,current].find(t=>t.id===id);
 chrome.tabs.update=async (id,opt)=>{assert.equal(opt.active,true);focused=await chrome.tabs.get(id);switched.push(id)};
 const {tabs}=await s.ctx.panel({action:'tabs',windowId:42});
 const r=await s.ctx.batch({entries:tabs,windowId:42});
 assert.equal(r.done.length,2);assert.ok(r.ok);assert.deepEqual(switched,[1,3,7]);assert.equal(s.closed.length,0);
});
test('A different active tab cancels the next paired transfer',async()=>{
 const s=load(),{chrome}=s.ctx;s.prefs.queueAlsoSaves=true;let n=0;
 chrome.tabs.query=async q=>q.active?[{id:++n}]:[s.tab];
 const r=await s.ctx.batch({entries:[s.entry],windowId:42});
 assert.equal(r.ok,false);assert.equal(s.last,undefined);assert.equal(s.closed.length,0);
});
test('Smart cleanup accepts a recent end transition, checks the same profile and removes only that tag',async()=>{
 const s=load();s.prefs.cleanup=true;
 const a='auto_'+A,b='auto_'+B;s.cache[a]={profile:'test-profile',until:Date.now()+30000};s.cache[b]={...s.cache[a]};
 s.cache.lastSample={id:A,state:'play',duration:90,position:89,first:0,time:Date.now()-1800,next:B,index:0};
 s.q.index=1;s.q.nowPlaying=video(B);s.tab.url=url(A);
 let n=0;
 s.ctx.chrome.tabs.sendMessage=async (id,m)=>{if(m.action==='probe')return {version:'2'};assert.equal(m.action,'removeFinished');assert.equal(m.profile,'test-profile');assert.equal(m.id,A);n++;return {attempted:true,removed:true}};
 await s.ctx.monitor();assert.equal(n,1);assert.equal(s.cache[a],undefined);assert.ok(s.cache[b]);
});
test('No edits when another app is active or when initial restore checks fail',async()=>{
 const s=load();s.id='dev';await assert.rejects(s.edit([1]));assert.equal(s.posts.length,0);
});
test('Untouched saved entries and non-owner messages are protected',async()=>{
 const s=load();
 const bad={id:'pc',frameId:0,url:url(B)};
 for(const action of ['batch','undo','control','revise','launch','listCast','repair','tabs'])assert.equal(s.handler({action},bad,()=>{}),undefined);
});
test('Only a genuine YouTube Replay Mix URL is a source',()=>{
 const s=load(),u=s.run('mixAddress');
 assert.ok(s.run('isReplay')(u));for(const bad of [u.replace('www.youtube.com','bad.test'),u+'bad',u.replace('playlist','watch'),u.split('?')[0]+'?list=WL'])assert.ok(!s.run('isReplay')(bad))
});
test('Shuffle excludes invalid, current, duplicate and upcoming items without changing the source',()=>{
 const s=load(),tracks=[A,B,C,C,'bad'].map(video);
 const res=s.ctx.shuffleTracks(tracks,[A],10,()=>0);
 assert.deepEqual(Array.from(res,x=>x.videoId),[C,B]);assert.equal(tracks.length,5);
 assert.equal(s.ctx.shuffleTracks(tracks,[],1).length,1);
});
test('Shuffle starts a new idle queue and verifies playback without saving or closing',async()=>{
 const s=load();s.q={items:[],index:-1};s.ctx.replayTracks=async()=>[A,B,C].map(video);
 const fetch=s.ctx.fetch;
 s.ctx.fetch=async(...args)=>{const r=await fetch(...args);if(s.state==='play')s.position=3;return r};
 const r=await s.ctx.shuffleMusic({append:false});assert.ok(r.ok,r.message);
 assert.equal(s.q.items.length,3);assert.equal(s.posts.filter(p=>p[1].endsWith('/play')).length,1);
 assert.equal(s.closed.length,0);assert.equal(s.cache.mixItems.length,3);
});
test('Shuffle protects pending queue, avoids duplicates and never replaces the playing item',async()=>{
 const s=load(),music='1234567890a';s.ctx.replayTracks=async()=>[B,music,A,C].map(video);
 assert.equal((await s.ctx.shuffleMusic({append:false})).ok,false);assert.equal(s.posts.length,0);
 const r=await s.ctx.shuffleMusic({append:true,stamp:s.run('stamp')(s.q)});assert.ok(r.ok);assert.equal(s.q.nowPlaying.videoId,A);
 assert.deepEqual(s.q.items.map(v=>v.videoId),[A,B,C,music]);assert.deepEqual(s.posts,[['POST','/api/queue']]);
});
test('Other apps and live videos cannot receive rate changes',async()=>{
 const s=load();s.id='dev';s.app='Other Channel';s.cache.tvLink={token:'test'};
 await assert.rejects(s.ctx.sendRate('0:'+A,2),/protected/);
 await assert.rejects(s.ctx.pairSpeed('123456789012'),/protected/);
 assert.equal(s.posts.length,0);assert.equal(s.run('playable')({app:'81234',state:'play',duration:80,position:10,live:true}),false);
});
test('Missing link, invalid speeds and invalid codes cannot issue commands',async()=>{
 const s=load();
 for(const n of [0,1.1,5,'2',NaN])await assert.rejects(s.ctx.sendRate('0:'+A,n),/Invalid/);
 await assert.rejects(s.ctx.sendRate('0:'+A,1.5),/code/);
 await assert.rejects(s.ctx.pairSpeed('a12'),/12 digits/);assert.equal(s.posts.length,0)
});
const samples=rate=>[0,1,2,3,4].map(i=>({id:A,time:i*2100,position:17+2.1*i*rate,duration:600}));
for(const rate of [1,1.25,1.5,1.75,2])test('Clock comparison verifies '+rate+'× and rejects wrong rate',()=>{
 const s=load();assert.ok(s.ctx.analyseSpeed(rate,samples(rate)).ok);
 assert.equal(s.ctx.analyseSpeed(rate,samples(rate===1?2:1)).ok,false);
});
test('Seek, buffering and next-video transitions invalidate timing',()=>{
 const s=load();
 for(const patch of [{id:B},{duration:2},{position:30},{position:17},{time:999999}]){
  const m=samples(1.5);Object.assign(m[1],patch);assert.throws(()=>s.ctx.analyseSpeed(1.5,m),/jumped/);
 }
});
test('TV-only commands are inaccessible to content scripts',()=>{
 const s=load(),sender={id:'pc',url:url(A),frameId:0};
 for(const action of ['configure','syncMix','restoreLater','autoPair','linkSpeed','forgetSpeed','rate','speedInfo','defaultRate','music','mixExport'])
  assert.equal(s.handler({action},sender,()=>assert.fail()),undefined);
});
test('Channel events can be split or combined across reads',()=>{
 const s=load(),c={aid:0};
 let left=s.ctx.readFrames('16\n[[0,["c","id"]],',c);assert.ok(left);
 left=s.ctx.readFrames(left+'[1,["S","sid"]]]\n21\n[[2,["nowPlaying",{"videoId":"'+A+'"}]]]\n',c);
 assert.equal(c.gsid,'sid');assert.equal(c.sid,'id');assert.equal(c.video,A);assert.equal(c.aid,2);
});
for(const rate of [1.5,2])test('Paired command '+rate+'× targets matching Playlet only, with no Google cookies',async()=>{
 const s=load(),fetch=s.ctx.fetch,commands=[];let screen=B;
 s.ctx.fetch=async (u,o)=>{
   if(u.startsWith('http://192.'))return fetch(u,o);
   assert.equal(new URL(u).origin,'https://www.youtube.com');assert.equal(o.credentials,'omit');
   if(u.includes('pairing/'))return Response.json({screen:{name:'Playlet on Roku',loungeToken:'test'}});
   if(u.includes('RID=1&'))return new Response('40\n[[0,["c","id"]],[1,["S","sid"]]]\n');
   if(u.includes('RID=rpc'))return new Response('60\n[[2,["nowPlaying",{"videoId":"'+screen+'"}]]]\n');
   if(o.body.has('req0__sc'))commands.push([o.body.get('req0__sc'),o.body.get('req0_playbackSpeed')]);
   return new Response('ok');
 };
 await s.ctx.pairSpeed('123 456 789 012');
 await assert.rejects(s.ctx.sendRate('0:'+A,rate),/different video/);
 assert.equal(commands.filter(c=>c[0]==='setPlaybackSpeed').length,0);
 screen=A;await s.ctx.sendRate('0:'+A,rate);assert.deepEqual(commands.at(-1),['setPlaybackSpeed',String(rate)]);
 await s.ctx.forgetTV();assert.equal(s.cache.tvLink,undefined);
});
test('Ending a mix is blocked as soon as another item is added',async()=>{
 const s=load(),sig=s.run('stamp')(s.q);s.cache.mixBatch={first:0,ids:[A,B,C]};
 assert.equal(s.ctx.isCurrentMix(s.cache.mixBatch,sig),true);
 s.q.items.push(video('1234567890a'));await assert.rejects(s.ctx.endMusic({stamp:sig}),/queue changed/);
 await assert.rejects(s.ctx.endMusic({stamp:s.run('stamp')(s.q)}),/queue changed/);assert.equal(s.posts.length,0)
});
test('A confirmed unchanged mix can be stopped with only Playlet affected',async()=>{
 const s=load();s.cache.mixBatch={first:0,ids:[A,B,C]};
 assert.ok((await s.ctx.endMusic({stamp:s.run('stamp')(s.q)})).ok);assert.equal(s.q.items.length,0);assert.equal(s.closed.length,0);
});
test('Shuffle can start immediately over current playback when there are no waiting videos',async()=>{
 const s=load();s.q.items=[video(A)];s.ctx.replayTracks=async()=>[C,B].map(video);
 const fetch=s.ctx.fetch;
 s.ctx.fetch=async(...args)=>{const r=await fetch(...args);if(s.state==='play')s.position=3;return r};
 const r=await s.ctx.shuffleMusic({append:false,stamp:s.run('stamp')(s.q)});assert.ok(r.ok,r.message);
 assert.equal(s.q.index,1);assert.equal(s.q.items.length,3);assert.equal(s.cache.mixBatch.first,1);
});
test('After a rate transition a completely lost list is re-appended and verified without clearing',async()=>{
 const s=load();const r=await s.ctx.guardedRate('0:'+A,async()=>{s.q.items.splice(1);return {ok:true,message:'2×'}});
 assert.equal(r.ok,true);assert.match(r.message,/Restored 2 items/);
 assert.deepEqual(s.q.items.map(x=>x.videoId),[A,B,C]);
 assert.deepEqual(s.posts,[['POST','/api/queue'],['POST','/api/queue']]);
});
test('Intact queue incurs no extra write during a speed change',async()=>{
 const s=load();const r=await s.ctx.guardedRate('0:'+A,async()=>({ok:true}));assert.equal(r.ok,true);assert.equal(s.posts.length,0)
});
for(const reason of ['changed list','other app','next video','seek','paused'])test('No automatic queue restoration after '+reason,async()=>{
 const s=load();
 await s.ctx.guardedRate('0:'+A,async()=>{
  s.q.items.splice(1);
  if(reason==='changed list')s.q.items.push(video(C));
  if(reason==='other app')s.id='dev';
  if(reason==='next video')s.q.nowPlaying=video(C);
  if(reason==='seek')s.position=74;
  if(reason==='paused')s.state='pause';
  return {ok:true,message:'check'};
 });
 assert.equal(s.posts.length,0);
});
test('Mixed popup scripts load together without conflicting globals',()=>{
 const src=['config','device','preserve','queue'].map(p=>fs.readFileSync('PlayletControls/'+p+'.js','utf8')).join('\n');
 new vm.Script(src)
});
test('A delayed TV queue reset can be restored explicitly within five minutes',async()=>{
 const s=load();await s.ctx.guardedRate('0:'+A,async()=>({ok:true}));
 const original=s.cache.rateHold;assert.equal(original.items.length,2);
 s.q.items.splice(1);s.state='pause';original.start-=120000;
 assert.match(await s.ctx.keepUpNext(original,true),/Restored 2 items/);
 assert.deepEqual(s.q.items.map(v=>v.videoId),[A,B,C])
});
test('Delayed restoration refuses expired or replaced lists',async()=>{
 const s=load();const original=await s.ctx.rateSnapshot('0:'+A);
 s.q.items.splice(1);original.start-=301000;await s.ctx.keepUpNext(original,true);
 assert.equal(s.posts.length,0);
 original.start=Date.now();s.q.items.push(video(B));await s.ctx.keepUpNext(original,true);
 assert.equal(s.posts.length,0);
});

const dial1='11111111-1111-4111-8111-111111111111',dial2='22222222-2222-4222-8222-222222222222';
function pairedRoku(){
 const s=load(),old=s.ctx.fetch;
 Object.assign(s,{uid:'R1234567',dial:dial1,joined:false,discoveries:0,joins:0,speeds:[]});
 s.ctx.chrome.runtime.sendNativeMessage=async(name,m)=>{
   assert.equal(name,'org.playletcontrols.companion');assert.equal(m.address,'192.168.50.42');
   assert.equal(m.action,'discover');s.discoveries++;return {id:s.dial};
 };
 s.ctx.fetch=async (u,o)=>{
   const url=new URL(u);
   if(u.endsWith('/query/device-info'))return new Response('<device-info><device-id>'+s.uid+'</device-id></device-info>');
   if(url.pathname.startsWith('/dial/')){
     assert.equal(url.origin,'http://192.168.50.42:8888');
     if(url.pathname!=='/dial/'+s.dial+'/YouTube')return new Response('',{status:404});
     if(o.method==='POST'){
       assert.ok(s.run('dialUUID')(o.body.get('pairingCode')));assert.equal(o.body.get('theme'),'cl');
       s.joins++;s.joined=true;return new Response('OK');
     }
     const extra=s.joined?'<additionalData><deviceId>'+s.dial+'</deviceId><screenId>screen</screenId><loungeToken>secret-'+s.dial+'</loungeToken></additionalData>':'';
     return new Response('<service><name>YouTube</name><state>running</state>'+extra+'</service>');
   }
   if(u.startsWith('http://192.'))return old(u,o);
   assert.equal(url.origin,'https://www.youtube.com');assert.equal(o.credentials,'omit');
   if(u.includes('RID=1&')){
     assert.equal(o.body.get('loungeIdToken'),'secret-'+s.dial);
     if(s.rejectOnce){s.rejectOnce=false;return new Response('',{status:401})}
     return new Response('40\n[[0,["c","id"]],[1,["S","sid"]]]\n');
   }
   if(u.includes('RID=rpc'))return new Response('60\n[[2,["nowPlaying",{"videoId":"'+(s.screen||A)+'"}]]]\n');
   if(o.body.get('req0__sc')==='setPlaybackSpeed')s.speeds.push(o.body.get('req0_playbackSpeed'));
   return new Response('ok');
 };
 return s;
}
for(const what of ['Brave','Roku','both'])test('Automatic discovery survives restart of '+what+' with no manual code',async()=>{
 const s=pairedRoku();await s.ctx.autoPair();
 if(what!=='Roku')s.cache={};
 if(what!=='Brave'){s.dial=dial2;s.joined=false}
 assert.ok((await s.ctx.panel({action:'speedInfo'})).automatic);
 await s.ctx.sendRate('0:'+A,1.5);await s.ctx.sendRate('0:'+A,2);
 assert.deepEqual(s.speeds,['1.5','2']);assert.equal(s.discoveries,2);assert.equal(s.joins,what==='Brave'?1:2);
 assert.ok(!/secret-|R1234567|screen|pairingCode/.test(JSON.stringify(s.prefs)));
 assert.equal(s.posts.length,0);
});
test('Unlink clears saved identity and volatile credentials',async()=>{
 const s=pairedRoku();await s.ctx.autoPair();await s.ctx.forgetTV();assert.ok(!s.cache.tvLink&&!s.prefs.rememberRoku);
 await assert.rejects(s.ctx.sendRate('0:'+A,2),/code/);assert.equal(s.discoveries,1);
});
test('A different Roku cannot inherit the saved link',async()=>{
 const s=pairedRoku();await s.ctx.autoPair();s.cache={};s.uid='R9999999';
 await assert.rejects(s.ctx.sendRate('0:'+A,2),/Different Roku/);assert.equal(s.discoveries,1);assert.deepEqual(s.speeds,[]);
});
test('Reject an unexpected device address from discovery',async()=>{
 const s=pairedRoku();s.dial='https://example.org';await assert.rejects(s.ctx.autoPair(),/discovery/);
 assert.equal(s.joins,0);assert.equal(s.prefs.rememberRoku,undefined);
});
test('Protected foreground prevents pairing and reconnect after reboot',async()=>{
 const s=pairedRoku();await s.ctx.autoPair();s.id='dev';s.app='Other Channel';s.cache={};
 await assert.rejects(s.ctx.autoPair(),/protected/);await assert.rejects(s.ctx.sendRate('0:'+A,2),/protected/);
 assert.equal(s.discoveries,1);assert.equal(s.posts.length,0);assert.deepEqual(s.speeds,[]);
});
test('Stale token refresh retries only the handshake and writes the rate once',async()=>{
 const s=pairedRoku();await s.ctx.autoPair();s.rejectOnce=true;await s.ctx.sendRate('0:'+A,1.5);
 assert.deepEqual(s.speeds,['1.5']);assert.equal(s.discoveries,2);
});
test('Wrong video never triggers a second pairing or a write',async()=>{
 const s=pairedRoku();await s.ctx.autoPair();s.screen=B;await assert.rejects(s.ctx.sendRate('0:'+A,2),/different video/);
 assert.equal(s.discoveries,1);assert.deepEqual(s.speeds,[]);
});
function olderVideos(s,items){
 s.ctx.chrome.tabs.get=async()=>({id:7,url:'https://www.youtube.com/playlist?list=WL',status:'complete'});
 s.ctx.chrome.tabs.sendMessage=async(_,m)=>m.action==='probe'?{version:'2'}:{items};
}
const D='00000000001',E='00000000002';
test('Recovery from an empty Roku plays first then appends in Watch Later order',async()=>{
 const s=load();s.q={items:[],index:-1};olderVideos(s,[A,B,C].map(video));
 const r=await s.ctx.panel({action:'restoreLater',tabId:7,ids:[C,A]});
 assert.equal(r.ok,true);assert.deepEqual(s.q.items.map(x=>x.videoId),[A,C]);assert.deepEqual(s.posts,[['POST','/api/queue/play'],['POST','/api/queue']]);assert.deepEqual(Object.keys(s.prefs),['connection']);
});
test('Recovery leaves playback and prior queue untouched and skips completed, live and matching videos',async()=>{
 const s=load();olderVideos(s,[video(B),video(A),{...video(C),complete:true},{...video(D),unavailable:true},video(E)]);
 const r=await s.ctx.restoreLater({ids:[A,B,C,D,E],tabId:7});assert.equal(r.ok,true);
 assert.deepEqual(s.q.items.map(x=>x.videoId),[A,B,C,E]);assert.deepEqual(s.posts,[['POST','/api/queue']]);
});
test('Completion and availability flags work on an empty Roku',async()=>{
 const s=load();s.q={items:[],index:-1};olderVideos(s,[{...video(B),complete:true},{...video(A),unavailable:true}]);
 const r=await s.ctx.restoreLater({ids:[A,B],tabId:7});assert.equal(r.restored.length,0);assert.deepEqual(s.posts,[]);
});
test('Recovery rejects removed items, invalid selections and switched playlists before sending',async()=>{
 const s=load();olderVideos(s,[video(A)]);
 for(const ids of [[B],[A,A],[],['bad']])await assert.rejects(s.ctx.restoreLater({ids,tabId:7}));
 s.ctx.chrome.tabs.get=async()=>({url:url(A)});await assert.rejects(s.ctx.restoreLater({ids:[A]}));
 assert.deepEqual(s.posts,[]);
});
test('Recovery never switches away from Other Channel',async()=>{
 const s=load();olderVideos(s,[video(D)]);s.id='dev';s.app='Other Channel';
 await assert.rejects(s.ctx.restoreLater({ids:[D]}),/protected/);assert.deepEqual(s.posts,[]);
});
test('Recovery stops after a failed item with no duplicate retries',async()=>{
 const s=load();olderVideos(s,[video(D),video(E)]);s.decline=E;
 const r=await s.ctx.restoreLater({ids:[D,E]});assert.equal(r.ok,false);assert.equal(r.restored.length,1);
 assert.equal(s.posts.length,2);assert.equal(s.q.items.at(-1).videoId,D);
});
test('Music sync sends only unique valid IDs to the same helper, never queue data',async()=>{
 const s=load();s.ctx.chrome.runtime.sendNativeMessage=async(host,msg)=>{
   assert.equal(host,'org.playletcontrols.companion');assert.deepEqual(structuredClone(msg),{action:'syncMix',ids:[A,D,E]});
   return {ok:true,changed:true,count:3};
 };
 const r=await s.ctx.storeMusic([A,'bad',D,E,A].map(video));assert.equal(r.count,3);
 assert.equal(JSON.stringify(s.prefs).includes(A),false);assert.deepEqual(s.posts,[]);
});
test('Unverified, empty or failed reads leave the last refresh date unchanged',async()=>{
 const s=load();s.prefs.mixSyncAt=42;s.ctx.refreshReplayPage=async()=>[video(A)];
 const r=await s.ctx.syncReplay(true);assert.equal(r.ok,false);assert.equal(s.prefs.mixSyncAt,42);
});
test('Schedule skips if disabled, skips recent successes and refreshes when due',async()=>{
 const s=load();let n=0;s.ctx.refreshReplayPage=async()=>{n++;return [A,B,C].map(video)};
 s.ctx.chrome.runtime.sendNativeMessage=async()=>({ok:true,count:3,changed:false});
 assert.ok((await s.ctx.syncReplay()).skipped);s.prefs.autoMix=true;
 const a=await s.ctx.syncReplay();assert.ok(a.ok);assert.ok((await s.ctx.syncReplay()).skipped);
 s.prefs.mixSyncAt=1;await Promise.all([s.ctx.syncReplay(),s.ctx.syncReplay()]);assert.equal(n,2);
});
for(const adopt of [true,false])test('Temporary Replay Mix tab only closes if left in background · adopted '+adopt,async()=>{
 const s=load(),api=s.ctx.chrome,events={addListener(){},removeListener(){}};
 api.windows={getAll:async()=>[{id:7,focused:true}]};
 const page={id:88,windowId:7,status:'complete',url:s.run('mixAddress'),active:adopt};
 Object.assign(api.tabs,{onActivated:events,onUpdated:events,create:async t=>{assert.equal(t.active,false);return page},get:async()=>page,
   sendMessage:async(_,m)=>m.action==='probe'?{version:'2'}:{items:[A,B,C].map(video),verified:true}});
 assert.equal((await s.ctx.refreshReplayPage()).length,3);assert.deepEqual(s.closed,adopt?[]:[88]);
});
test('Repeated Shuffle never sends a second copy',async()=>{
 const s=load();s.ctx.replayTracks=async()=>[A,B,C,D,E,D,E].map(video);
 const send=()=>s.ctx.shuffleMusic({append:true,stamp:s.run('stamp')(s.q)});
 assert.equal((await send()).ok,true);assert.equal((await send()).ok,false);assert.deepEqual(s.q.items.map(t=>t.videoId).slice(0,3),[A,B,C]);assert.deepEqual(s.q.items.slice(3).map(t=>t.videoId).sort(),[D,E]);
});
const fakeMix=(s,entries,extra={})=>JSON.stringify({LOGGED_IN:true,playlistMetadataRenderer:{title:'Replay Mix'},
 playlistVideoListRenderer:{playlistId:s.run('mixList'),contents:entries},related:[video(C)],...extra});
const song=videoId=>({playlistVideoRenderer:{videoId,title:{runs:[{text:'Contains } " \\ { text'}]}}});
test('Only playable entries inside the verified Replay Mix reach the shortcut',()=>{
 const s=load(),rows=[song(A),song(A),song('invalid'),{playlistVideoRenderer:{...song(C).playlistVideoRenderer,isPlayable:false}},
   {lockupViewModel:{contentType:'LOCKUP_CONTENT_TYPE_VIDEO',contentId:B,metadata:{lockupMetadataViewModel:{title:{content:'Other'}}}}},
   {shortsLockupViewModel:{onTap:{innertubeCommand:{reelWatchEndpoint:{videoId:D}}},overlayMetadata:{primaryText:{content:'Short track'}}}}];
 const actual=s.ctx.readReplayMetadata(fakeMix(s,rows));
 assert.deepEqual(Array.from(actual,t=>t.videoId),[A,B,D]);assert.equal(actual[0].title,rows[0].playlistVideoRenderer.title.runs[0].text);
});
test('Ignore signed-out, unrelated, truncated and incomplete playlists',()=>{
 const s=load(),rows=[A,B,C].map(song);
 for(const page of [fakeMix(s,rows,{LOGGED_IN:false}),fakeMix(s,rows,{playlistMetadataRenderer:{title:'Other'}}),
   fakeMix(s,rows).replace(s.run('mixList'),'WL'),fakeMix(s,rows).slice(0,200),fakeMix(s,[...rows,{continuationItemRenderer:{}}])]){
   assert.equal(s.ctx.readReplayMetadata(page).length,0);
 }
});
test('A complete Replay Mix refresh needs no new tab, audio request or queue access',async()=>{
 const s=load(),rows=Array.from({length:42},(_,i)=>song(String(i).padStart(11,'0')));
 s.ctx.chrome.windows={getAll:async()=>[{id:7,focused:true}]};
 s.ctx.fetch=async (address,options)=>{
   assert.equal(address,s.run('mixAddress'));assert.equal(options.credentials,'include');assert.equal(options.redirect,'error');
   return {ok:true,url:address,headers:new Headers({'Content-Type':'text/html; charset=utf-8'}),text:async()=>fakeMix(s,rows)};
 };
 s.prefs.autoMix=true;
 s.ctx.chrome.runtime.sendNativeMessage=async(host,msg)=>({ok:true,count:msg.ids.length,changed:true});
 const result=await s.ctx.syncReplay();assert.equal(result.count,42);
 assert.equal(s.opened.length+s.closed.length+s.posts.length,0);
});
test('Replay Mix Shorts grid reads only the selected tab and skips suggestions',()=>{
 const s=load(),grid=id=>({richItemRenderer:{content:{shortsLockupViewModel:{entityId:'shorts-shelf-item-'+id,overlayMetadata:{primaryText:{content:'Song'}}}}}});
 const tab=(selected,contents)=>({tabRenderer:{selected,content:{richGridRenderer:{contents}}}});
 const data={LOGGED_IN:true,playlistMetadataRenderer:{title:'Replay Mix'},twoColumnBrowseResultsRenderer:{tabs:[tab(false,[grid(B)]),tab(true,[grid(A),{richSectionRenderer:grid(C)},grid(D)])]}};
 assert.deepEqual(Array.from(s.ctx.readReplayMetadata(JSON.stringify(data)),v=>v.videoId),[A,D]);
});
test('Manual sync reads an already open Replay Mix without changing its tab',async()=>{
 const s=load(),api=s.ctx.chrome;
 s.tab.url=s.run('mixAddress');api.windows={getAll:async()=>[{id:42,focused:true}]};
 s.result={verified:true,items:Array.from({length:42},(_,i)=>video(String(i).padStart(11,'0')))};
 const items=await s.ctx.refreshReplayPage(true);assert.equal(items.length,42);assert.equal(s.closed.length+s.opened.length,0);
});

function rig(){
  const s=load(),api=s.ctx.chrome;
  s.grants=new Set();s.requests=[];
  api.permissions={contains:async g=>s.grants.has(g.origins[0]),remove:async g=>s.grants.delete(g.origins[0])};
  s.connect=async (ip,advanced=false,playlist='')=>{
    if(ip)s.grants.add('http://'+ip+'/*');
    return s.ctx.configure({address:ip,advanced,playlist});
  };
  const fetch=s.ctx.fetch;
  s.ctx.fetch=async (u,o)=>{
    const dest=new URL(u);
    s.requests.push([dest.host,dest.pathname,o.method||'GET']);
    assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit');
    if(dest.pathname==='/query/active-app')return new Response('<active-app><app type="appl" id="'+s.channel+'">Playlet</app></active-app>');
    return fetch(u,o);
  };
  return s;
}
for(const ip of ['10.0.12.18','172.16.0.7','172.31.254.3','192.168.80.22']){
 test('First connection, playback and queue on '+ip+' with advanced controls off',async()=>{
  const s=rig();s.q={index:-1,items:[]};
  await s.connect(ip);
  assert.equal(s.requests.length,1);assert.equal(s.requests[0][2],'GET');
  await s.ctx.change({action:'play',videoId:A});
  await s.ctx.change({action:'queue',videoId:B});
  const v=await s.ctx.queueView();assert.equal(v.current.videoId,A);assert.equal(v.upcoming[0].videoId,B);
  assert.ok(s.requests.every(r=>r[0]===ip+':8888'));assert.equal(s.posts.length,2);
  await assert.rejects(s.ctx.launch(true));await assert.rejects(s.ctx.autoPair());
 });
}
test('No network access before setup, and no request for malformed or non-private targets',async()=>{
 const s=rig();await s.connect('');
 await assert.rejects(s.ctx.change({videoId:B,action:'queue'}),/Set up Roku/);
 for(const ip of ['127.0.0.1','0.0.0.0','172.32.0.2','172.15.255.255','8.8.8.8','localhost','10.1.1.3:8888',
 '10.0.2.1/','http://10.0.0.1','10.1.2.3@localhost','10.1.3.256','10.01.2.3','169.254.169.254','10.1.1.1\n',null]){
  assert.throws(()=>s.ctx.hostGrant(ip));await assert.rejects(s.connect(ip));
 }
 assert.equal(s.requests.length,0);
});
test('No destination grant means no request',async()=>{
 const s=rig();await assert.rejects(s.ctx.verifyAddress('10.0.1.12',false),/Allow access/);
 await assert.rejects(s.ctx.readQueue());assert.equal(s.requests.length,0);
});
test('Unrelated services cannot replace a previously working TV',async()=>{
 const s=rig();s.ctx.fetch=async()=>Response.json({index:-1,items:[{other:true}]});
 await assert.rejects(s.connect('10.0.2.33'),/No Playlet/);assert.equal(s.run('roku'),'192.168.50.42');
});
test('Different Playlet channel IDs, device switches and forgetting a TV',async()=>{
 const s=rig();s.channel='99887';await s.connect('10.99.0.27',true);
 assert.equal(s.run('appId'),s.channel);
 s.cache.tvLink={token:'synthetic'};s.cache.rateHold={id:A};s.prefs.rememberRoku={};s.prefs.autoMix=true;
 s.channel='702';await s.connect('172.28.0.12',true);
 assert.equal(s.run('appId'),'702');assert.equal(s.prefs.rememberRoku,undefined);assert.equal(s.prefs.autoMix,undefined);
 assert.deepEqual(s.cache,{});assert.deepEqual([...s.grants],['http://172.28.0.12/*']);
 await s.connect('');assert.equal(s.run('roku'),'');assert.equal(s.grants.size,0);
});
test('Protect developer channels, unrelated apps and non-numeric IDs',()=>{
 const s=load();for(const xml of ['<app id="dev">Playlet</app>','<app id="3">Another app</app>','<app id="../">Playlet</app>'])
 assert.throws(()=>s.ctx.channelFrom(xml));
});
test('A page or popup cannot reconfigure a Roku',async()=>{
 const s=rig();
 for(const source of [url(A),'chrome-extension://pc/queue.html']){
  const reply=await new Promise(resolve=>{if(!s.handler({action:'configure',address:'10.0.5.8'}, {id:'pc',frameId:0,url:source},resolve))resolve(null)});
  assert.ok(!reply?.ok);
 }
 assert.equal(s.requests.length,0);
});
test('Switching devices during a transfer is blocked',async()=>{
 const s=rig();await s.ctx.runConfigured(async()=>{await assert.rejects(s.connect('10.0.2.3'),/transfer/)});assert.equal(s.requests.length,0);
});
test('Only Replay Mix list IDs are stored, with sharing parameters removed',()=>{
 const s=load(),id='RDexampleMixOnly';
 for(const host of ['www.youtube.com','music.youtube.com'])assert.equal(s.ctx.playlistId('https://'+host+'/playlist?list='+id+'&si=discardme'),id);
 for(const u of ['https://another.test/playlist?list='+id,'https://www.youtube.com/playlist?list=WL','https://www.youtube.com/playlist?list='+id+'&list='+id])assert.throws(()=>s.ctx.playlistId(u));
});
test('A user without a Replay Mix can still use the queue',async()=>{
 const s=rig();await s.connect('10.2.3.4');await assert.rejects(s.ctx.replayTracks(),/Replay Mix/);
 assert.equal((await s.ctx.queueView()).upcoming.length,2);
});
