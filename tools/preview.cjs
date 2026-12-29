// Local, offline visual fixtures. Run with Node, then open out/preview.html.
// Render the actual popup and setup page with simulated WebExtension responses.
const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join('PlayletControls',name),'utf8');
const icon=name=>'data:image/png;base64,'+fs.readFileSync(path.join('PlayletControls',name)).toString('base64');
const src={};
for(const name of ['setup','queue']){
  const html=read(name+'.html');
  const body=html.split('<body>')[1].split('<script')[0].replace(/src="(\d+\.png)"/g,(_,n)=>'src="'+icon(n)+'"');
  const css=[...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m=>read(m[1])).join('\n');
  const code=[...html.matchAll(/<script src="([^"]+)"/g)].map(m=>read(m[1])).join('\n').replace('init().catch(e=>status','const hydrated=init().catch(e=>status');
  src[name]={body,css,code};
}
const yt=read('youtube.js');
src.buttons={body:'<main></main>',css:'*{box-sizing:border-box}body{margin:0;background:#141519;--yt-spec-text-primary:white;--yt-spec-badge-chip-background:#30323a}main{width:566px;padding:15px 23px}playlet-pair{display:block;color:#fff;font:500 14px/1.25 Roboto,Arial,sans-serif}',code:[
  "const version='demo';",yt.slice(yt.indexOf('  const make='),yt.indexOf('  function idFor(')),
  yt.slice(yt.indexOf('  const icons='),yt.indexOf('  function account()')),
  yt.slice(yt.indexOf('  function controls('),yt.indexOf('  let watch;')).replace("host.attachShadow({mode:'closed'})",'host'),
  "document.querySelector('main').append(controls(null))"
].join('\n')};
function mocks(page){
  const names=['How to protect your attention','A field guide to the night sky','Building a quieter workspace','Inside a recording studio','The science of sleep','An hour by the sea','How a city wakes up','A short history of headphones'];
  const channels=['The Workbench Podcast','After Dark','Studio Notes','Signal Room','Everyday Science','Field Recordings','City Walks','Sound Design'];
  const data=names.map((title,i)=>({title,author:channels[i],tabId:i+1,videoId:'example000'+i}));
  const prefs={connection:page==='setup'?null:{address:'10.0.0.42',channel:'12345',playlist:'RDexampleMixOnly'},musicSize:10,defaultSpeed:1.5,queueAlsoSaves:true};
  const api={storage:{local:{get:async()=>prefs},session:{get:async()=>({})},onChanged:{addListener(){}}},commands:{getAll:async()=>[]},
    tabs:{query:async()=>[{windowId:1,id:1}]},
    runtime:{sendMessage:async m=>{
      if(m.action==='view')return {ok:true,current:data[0],upcoming:page==='shuffle'?[]:data.slice(1,3),history:0,stamp:'demo',linked:true,
        key:'demo',rateResult:{key:'demo',rate:1.5,message:'Playing at 1.5×',ok:true},player:{state:'play',duration:2820,position:934}};
      if(m.action==='speedInfo')return {ok:true,automatic:true,paired:true};
      if(m.action==='tabs')return {ok:true,tabs:data.slice(1,5)};
      if(m.action==='list')return {ok:true,tabId:1,items:[{...data[5],percent:27},data[6],data[7]]};
      throw Error('Offline preview');
    }}
  };
  return api;
}
async function capture(page){
  await document.fonts.ready;
  const main=document.querySelector('main');
  const w=main.offsetWidth,h=Math.ceil(main.getBoundingClientRect().bottom)+(page==='setup'?0:2);
  const copy=document.body.cloneNode(true);
  copy.querySelectorAll('script').forEach(n=>n.remove());
  const style=document.createElement('style');style.textContent=document.querySelector('style').textContent+
    ' body,html{width:'+w+'px!important;min-height:0!important;margin:0!important}main{padding-top:'+getComputedStyle(main).paddingTop+'!important}*{transition:none!important}';
  copy.prepend(style);
  const controls=document.querySelectorAll('input,progress,select');
  copy.querySelectorAll('input,progress,select').forEach((n,i)=>{
    if(controls[i].checked)n.setAttribute('checked','checked');else n.removeAttribute('checked');
    if(n.tagName==='SELECT')for(const option of n.options)option.toggleAttribute('selected',option.value===controls[i].value);
    else if(controls[i].type!=='checkbox')n.setAttribute('value',controls[i].value);
  });
  const markup=new XMLSerializer().serializeToString(copy);
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w*2+'" height="'+h*2+'" viewBox="0 0 '+w+' '+h+'"><foreignObject width="100%" height="100%">'+markup+'</foreignObject></svg>';
  const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);await img.decode();
  const canvas=document.createElement('canvas');canvas.width=2*w;canvas.height=2*h;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#141519';ctx.fillRect(0,0,w*2,h*2);ctx.drawImage(img,0,0);
  parent.finish(page,canvas.toDataURL('image/png'));
}
function go(src){
  const output={},expected=['buttons','setup','tabs','queue','restore','shuffle'];
  const result=document.getElementById('result');
  window.finish=(page,url)=>{
    if(!expected.includes(page)||!url.startsWith('data:image/png;base64,'))return;
    output[page]=url;
    const pic=document.createElement('img');pic.src=url;pic.alt=page;document.querySelector('main').append(pic);
    result.innerText=Object.keys(output).length+' of '+expected.length+' screens ready';
    document.querySelector('button').disabled=Object.keys(output).length!==expected.length;
  };
  document.querySelector('button').onclick=()=>{
    const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(output)],{type:'application/json'}));
    link.download='playlet-controls-screens.json';link.click();
  };
  for(const page of expected){
    const name=['setup','buttons'].includes(page)?page:'queue';
    const {body,css,code}=src[name];
    const f=document.createElement('iframe');f.width=630;f.height=740;f.title='Sample '+page;
    const after=name==='queue'?"await hydrated;if(sample==='tabs'){await switchTo('tabs');$('videos').querySelectorAll('input')[2].click();}if(sample==='restore'){await switchTo('saved');restoreMode(true);$('list').querySelectorAll('input')[0].click();$('list').querySelectorAll('input')[1].click();}":name==='setup'?'await settingsReady;':'';
    f.srcdoc='<!doctype html><html><head><meta charset="utf-8"><style>'+css+'</style></head><body>'+body+
      '<script>(async()=>{const sample='+JSON.stringify(page)+';const chrome=('+mocks.toString()+')(sample);const setInterval=()=>0;\n'+code+'\n'+after+
      'await ('+capture.toString()+')(sample)})().catch(e=>{parent.document.getElementById("error").textContent+=e.message+" "})<\/script></body></html>';
    document.body.append(f);
  }
}
const page='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data:; frame-src \'self\'"><title>Playlet • Offline screenshots</title>'+
  '<style>body{margin:30px;font:17px system-ui;background:#090a0d;color:white}iframe{position:absolute;left:-2000px;top:0}main{display:flex;gap:20px;flex-wrap:wrap;align-items:flex-start}img{max-width:420px;border:1px solid #373942}button{margin-bottom:20px;padding:12px 20px;border-radius:12px}</style>'+
  '<body><h1>Playlet Controls</h1><p id="result">Rendering offline examples…</p><p id="error"></p><button disabled>Save six screenshots</button><main></main>'+
  '<script>'+mocks.toString()+'\n'+capture.toString()+'\n('+go.toString()+')('+JSON.stringify(src).replace(/</g,'\\u003c')+')</script>';
fs.mkdirSync('out',{recursive:true});fs.writeFileSync('out/preview.html',page);
console.log('Open out/preview.html in a browser. The fixture is offline and uses fictional data.');
