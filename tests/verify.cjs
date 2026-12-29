const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const worker=['config','device','music','preserve','speed','worker'].map(p=>fs.readFileSync('PlayletControls/'+p+'.js','utf8')).join('\n');
const id='test',sender={id,frameId:0,url:'https://www.youtube.com/watch?v=example0001'};
const first='example0001',next='example0002';
const msg=(action,videoId,rest={})=>({action,videoId,title:'Test',...rest});
function device(mode='ok'){
 const q={index:-1,nowPlaying:null,items:[]},posts=[];
 let listener;
 const event={addListener(){}}; const chrome={permissions:{contains:async()=>true},storage:{onChanged:event,local:{get:async()=>({connection:{address:'192.168.50.42',channel:'81234'},autoLaunch:false})},session:{remove(){},async get(){return {}}}},alarms:{onAlarm:event},commands:{onCommand:event},runtime:{id,getURL:s=>'chrome-extension://test/'+s,onMessage:{addListener:f=>{listener=f}}}};
 const url='http://192.168.50.42:8888/api/queue';
 async function fetch(target,opts){
  if(target.endsWith('/query/media-player'))return new Response('<player state="close"/>');assert.ok(target===url||target===url+'/play');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
  if(mode==='offline')throw Error('offline');
  if(!opts.method){
    if(mode==='roku'){
      const item=v=>v&&({videoid:v.videoId,type:'video',title:v.title,author:''});
      return Response.json({index:q.index,items:q.items.map(item),nowplaying:item(q.nowPlaying)});
    }
    return Response.json(q);
  }
  assert.equal(opts.method,'POST');assert.equal(opts.headers['X-Playlet'],'1');
  const payload=JSON.parse(opts.body);
  posts.push({target,payload});
  if(mode==='decline')return new Response(null,{status:403});
  if(mode!=='noop'){
    if(target===url+'/play'){q.nowPlaying=payload;q.items.splice(++q.index,0,payload);}
    else q.items.push(payload);
  }
  if(mode==='lost')throw Error('timed out');
  return new Response(null,{status:204});
 }
 vm.runInNewContext(worker,{importScripts(){},URL,chrome,fetch,AbortSignal,clearTimeout(){},setTimeout:(f,n)=>{if(n!==1300)setImmediate(f)}});
 const send=(m,s=sender)=>new Promise(resolve=>{if(listener(m,s,resolve)!==true)resolve(null)});
 return {q,send,posts};
}
test('Play Now resumes play and Add to Queue appends without altering it',async()=>{
 const {send,q,posts}=device();
 assert.ok((await send(msg('play',first,{timestamp:25.6,duration:155}))).ok);
 assert.equal(posts[0].payload.timestamp,25);assert.ok(posts[0].target.endsWith('/queue/play'));
 assert.ok((await send(msg('queue',next,{timestamp:19}))).ok);
 assert.equal(q.index,0);assert.equal(q.nowPlaying.videoId,first);assert.equal(q.items[1].videoId,next);
 assert.ok(posts[1].target.endsWith('/queue'));assert.ok(!('timestamp'in posts[1].payload));
 const view=await send({action:'view'},{id,url:'chrome-extension://test/queue.html'});
 assert.equal(view.upcoming.length,1);assert.equal(view.current.title,'Test');
});
test('Repeated concurrent queue actions append once',async()=>{
 const {send,posts}=device();
 const a=await Promise.all([send(msg('queue',next)),send(msg('queue',next))]);
 assert.equal(posts.length,1);assert.ok(a[1].duplicate);
});
test('Streaming Stick+ lower-case fields, replay and queue confirmation',async()=>{
 const {q,posts,send}=device('roku');
 assert.ok((await send(msg('play',first))).ok);
 assert.ok((await send(msg('play',first,{timestamp:33}))).ok);
 assert.ok((await send(msg('queue',next))).ok);
 assert.ok((await send(msg('queue',next))).duplicate);
 assert.equal(posts.length,3);assert.equal(q.index,1);assert.equal(q.items[2].videoId,next);
});
test('A lost response is checked without a second POST',async()=>{
 const {send,posts}=device('lost');assert.ok((await send(msg('queue',next))).ok);assert.equal(posts.length,1);
});
test('Reject malformed IDs, iframe, other websites, other senders and untrusted commands',async()=>{
 const {send,posts}=device();
 assert.equal((await send(msg('play','../bad'))).ok,false);
 for(const s of [{id:'unrelated'},{frameId:1},{url:'https://www.youtube.com.example.com/'}])assert.equal(await send(msg('queue',next),{...sender,...s}),null);
 assert.equal(await send({action:'view'}),null);assert.equal(await send(msg('delete',first)),null);assert.equal(posts.length,0);
});
for(const mode of ['offline','decline','noop'])test(mode+' does not show false success',async()=>{
 const {send,posts}=device(mode);assert.equal((await send(msg('queue',next))).ok,false);assert.ok(posts.length<=1);
});
test('Extension file references and permissions',()=>{
 const mf=JSON.parse(fs.readFileSync('PlayletControls/manifest.json','utf8'));
 assert.deepEqual(mf.host_permissions,['https://www.youtube.com/*']);
 assert.deepEqual(mf.optional_host_permissions,['http://*/*']);
 assert.deepEqual(mf.content_scripts[0].matches,['https://www.youtube.com/*']);
 for(const name of [mf.background.service_worker,mf.action.default_popup,mf.options_page,...mf.content_scripts[0].js,...mf.content_scripts[0].css,...Object.values(mf.icons)]) assert.ok(fs.statSync('PlayletControls/'+name).size>0);
});
