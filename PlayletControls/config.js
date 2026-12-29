'use strict';
// Deliberately accept a single private IPv4 address, never a URL or hostname.
function localAddress(value){
  if(typeof value!=='string'||!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(value))return false;
  const bytes=value.split('.').map(Number),[a,b]=bytes;
  return bytes.every(n=>n<=255)&&(a===10||a===172&&b>=16&&b<=31||a===192&&b===168);
}
function hostGrant(ip){
  if(!localAddress(ip))throw Error('Enter the private IPv4 address shown on the Roku.');
  return {origins:['http://'+ip+'/*']};
}
function playlistId(input){
  if(!input)return '';
  try{
    const u=new URL(input),id=u.searchParams.get('list');
    if(['https://www.youtube.com','https://music.youtube.com','https://youtube.com'].includes(u.origin)&&
      !u.username&&!u.password&&u.pathname==='/playlist'&&u.searchParams.getAll('list').length===1&&
      /^[A-Za-z0-9_-]{10,100}$/.test(id||''))return id;
  }catch{}
  throw Error('Paste the playlist link for Replay Mix, or leave it blank.');
}
function validatedConfig(data){
  if(!localAddress(data?.address))return null;
  const channel=typeof data.channel==='string'&&/^[1-9]\d{0,9}$/.test(data.channel)?data.channel:'';
  const playlist=typeof data.playlist==='string'&&/^[A-Za-z0-9_-]{10,100}$/.test(data.playlist)?data.playlist:'';
  return {address:data.address,channel,playlist};
}
function validQueue(q){
  return Array.isArray(q?.items)&&Number.isInteger(q.index)&&q.index>=-1&&
    q.items.every(v=>v&&typeof (v.videoId??v.videoid)==='string');
}
function activeChannel(xml){
  const m=xml.match(/<app\b[^>]*\bid=["']([^"']+)["'][^>]*>\s*([^<]+)</i);
  if(!m)throw Error('Cannot identify the active Roku app.');
  return {id:m[1],name:m[2].trim(),home:/\btype=["']home["']/i.test(m[0])};
}
function channelFrom(xml){
  const app=activeChannel(xml);
  if(!/^[1-9]\d{0,9}$/.test(app.id)||app.name.toLowerCase()!=='playlet')
    throw Error('Open the store version of Playlet first, or turn off advanced controls.');
  return app.id;
}
let roku='',appId='',base='',ecp='',mixList='',mixAddress='';
function applySettings(raw){
  const config=validatedConfig(raw);
  roku=config?.address||'';
  appId=config?.channel||'';
  base=roku?'http://'+roku+':8888/api/queue':'';
  ecp=appId?'http://'+roku+':8060/':'';
  mixList=config?.playlist||'';
  mixAddress=mixList?'https://www.youtube.com/playlist?list='+mixList:'';
}
const settingsReady=chrome.storage.local.get('connection').then(p=>applySettings(p.connection));
const setupHint='Open Playlet Controls and choose Set up Roku.';
async function verifyAddress(ip,advanced){
  const grant=hostGrant(ip);
  if(!await chrome.permissions.contains(grant))throw Error('Allow access to this Roku in your browser.');
  const get=async path=>{
    const response=await fetch('http://'+ip+path,{credentials:'omit',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(5000),referrerPolicy:'no-referrer'});
    if(!response.ok)throw Error('No reply');
    return response;
  };
  try{
    const q=await (await get(':8888/api/queue')).json();
    if(!validQueue(q))throw Error('Not Playlet');
  }catch{throw Error('No Playlet queue found. Check the address, open Playlet and use the same network.')}
  if(!advanced)return '';
  let xml;
  try{xml=await (await get(':8060/query/active-app')).text()}
  catch{throw Error('Advanced controls unavailable. Turn them off to use the Playlet queue.')}
  return channelFrom(xml);
}
