'use strict';
const field=id=>document.getElementById(id);
let pending=false;
function report(message,bad=false){
  const n=field('result');n.textContent=message;n.hidden=false;n.className=bad?'warn':'';
}
function fill(){
  field('address').value=roku;
  field('playlist').value=mixAddress;
  field('advanced').checked=!!appId;
  field('forget').hidden=!roku;
  field('save').textContent=roku?'Save and reconnect':'Connect to Playlet';
}
function lock(on){
  pending=on;
  for(const node of document.querySelectorAll('input,button'))node.disabled=on;
}
async function submit(forget){
  if(pending)return;
  lock(true);
  let requested='';
  try{
    const address=forget?'':field('address').value.trim();
    const playlist=forget?'':playlistId(field('playlist').value.trim());
    if(address){
      // Request exactly one host from the user's click, before any other await.
      const grant=hostGrant(address);
      if(!await chrome.permissions.request(grant))throw Error('The browser needs permission to contact this Roku.');
      requested=address;
      report('Checking Playlet…');
    }
    const reply=await chrome.runtime.sendMessage({action:'configure',address,advanced:field('advanced').checked,playlist});
    if(!reply?.ok)throw Error(reply?.error||'Could not save your connection.');
    applySettings(reply.connection);fill();
    report(reply.warning||(roku?'Connected. Open Playlet Controls in the browser toolbar.':'Roku forgotten.'),!!reply.warning);
  }catch(e){
    const current=validatedConfig((await chrome.storage.local.get('connection')).connection);
    if(requested&&requested!==current?.address)await chrome.permissions.remove(hostGrant(requested)).catch(()=>{});
    report(e.message,true);
  }finally{lock(false)}
}
field('connect').onsubmit=e=>{e.preventDefault();submit(false)};
field('forget').onclick=()=>submit(true);
lock(true);
settingsReady.then(()=>{fill();lock(false)}).catch(()=>report('Reopen setup to read your settings.',true));
