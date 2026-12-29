// Runs in the extension's isolated world. Use YouTube's English controls only.
// Do not toggle an ambiguous or already-checked playlist item.
var playletLater = (() => {
  'use strict';
  const wait = ms => new Promise(r=>setTimeout(r,ms));
  const text = s => (s||'').replace(/\s+/g,' ').trim();
  const label = node => text(node.getAttribute('aria-label')||node.getAttribute('title')||node.innerText);
  const known = s => /^watch later(?:$|,|\s+private\b)/i.test(text(s));
  const menuRoots = 'ytd-menu-popup-renderer,yt-list-view-model[role="menu"],yt-sheet-view-model,yt-contextual-sheet-layout,yt-panel-container,[role="menu"],[role="dialog"],ytd-add-to-playlist-renderer,yt-playlist-add-to-option-renderer,yt-playlist-add-to-option-view-model,yt-playlist-add-to-dialog-view-model,yt-dialog-view-model';
  const rows = '[role="menuitemcheckbox"],[role="menuitem"],[role="checkbox"],[role="option"],yt-list-item-view-model,ytd-menu-service-item-renderer,ytd-playlist-add-to-option-renderer,yt-playlist-add-to-option-view-model,button,[aria-label^="Watch later" i]';
  function visible(el) {
    if (!el?.isConnected || el.closest('[hidden],[aria-hidden="true"]') || !el.getClientRects().length) return false;
    const s=getComputedStyle(el);
    return s.visibility!=='hidden' && s.display!=='none';
  }
  const find=(root,selector,predicate)=>Array.from(root.querySelectorAll(selector)).find(x=>visible(x)&&predicate(x));
  function state(row){
    let yes=false,no=false;
    const els=[row,...row.querySelectorAll('[aria-checked],[aria-selected],[aria-pressed],[aria-label],input[type="checkbox"]')];
    for (const el of els) {
      const a=text(el.getAttribute('aria-label'));
      if (a && !known(a) && !/^(not selected|selected|unchecked|checked)$/i.test(a)) continue;
      // This is the built-in private list, never a custom playlist with a similar name.
      if (/\b(public|unlisted)\b/i.test(a))return null;
      if (/(?:^|,\s*)(?:not selected|unchecked)$/i.test(a))no=true;
      else if (/(?:^|,\s*)(?:selected|checked)$/i.test(a))yes=true;
      for (const name of ['aria-checked','aria-selected','aria-pressed']){
        if(el.getAttribute(name)==='true')yes=true;
        if(el.getAttribute(name)==='false')no=true;
      }
      if(el.matches('input[type="checkbox"]')){if(el.checked)yes=true;else no=true;}
    }
    if(yes===no)return null;
    return yes;
  }
  function choice(){
    const options=Array.from(document.querySelectorAll('[aria-label^="Watch later," i]'))
      .filter(x=>visible(x) && /^watch later,\s*private(?:,|$)/i.test(label(x)) &&
        !x.closest('ytd-guide-renderer,ytd-mini-guide-renderer'));
    for(const root of document.querySelectorAll(menuRoots)){
      if(!visible(root))continue;
      for(const el of root.querySelectorAll(rows)){
        if(!visible(el)||!known(label(el)))continue;
        if(!/^(watch later|watch later private|watch later,\s*private(?:,.*)?)$/i.test(label(el)))continue;
        if(el.closest('ytd-guide-renderer,ytd-mini-guide-renderer'))continue;
        options.push(el);
      }
    }
    return options.find(el=>state(el)!==null) || options[0];
  }
  const menuEntry = re => {
    for(const r of document.querySelectorAll(menuRoots)){
      if(!visible(r))continue;
      const hit=find(r,rows,x=>re.test(label(x)) || re.test(text(x.innerText)));
      if(hit)return hit;
    }
  };
  function clickTarget(el){
    return el.closest('button,[role="menuitemcheckbox"],[role="menuitem"],[role="option"],[role="checkbox"],yt-list-item-view-model,ytd-playlist-add-to-option-renderer,ytd-menu-service-item-renderer')||el;
  }
  function dismissPicker(row) {
    if(!row?.isConnected||!visible(row))return;
    const panel=row.closest('[role="dialog"],yt-sheet-view-model,yt-panel-container,yt-contextual-sheet-layout,yt-dialog-view-model,ytd-add-to-playlist-renderer');
    const close=panel&&find(panel,'button',b=>/^(close|done)$/i.test(label(b)));
    if(close)close.click();
    else row.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,bubbles:true,composed:true,cancelable:true}));
  }
  function notice(){
    return find(document,'yt-notification-action-renderer,yt-notification-action-view-model,yt-notification-text-renderer,yt-toast-view-model,yt-notification-action-renderer #text,tp-yt-paper-toast,[role="status"],[role="alert"],[aria-live="polite"]',
      n=>/^(?:video )?(saved|added) to (?:your )?["“”']?watch later\b/i.test(text(n.innerText)));
  }
  const removalNotice=()=>find(document,'yt-notification-action-renderer,yt-notification-action-view-model,tp-yt-paper-toast,[role="alert"]',n=>/removed from (?:your )?watch later/i.test(text(n.innerText)));
  let busy=false;
  const closed='Open the video and choose Save → Watch later on YouTube.';
  async function save(card,stillSame,{inspectOnly=false,remove=false}={}){
    if(busy)throw Error('Finish the current YouTube save first.');
    if(choice())throw Error('Close the YouTube playlist menu and try again.');
    busy=true;
    const before=notice();
    const initialURL=location.href;
    let cancelled=false;
    const cancel=e=>{if(e.isTrusted)cancelled=true;};
    const guard=()=>{
      if(cancelled||location.href!==initialURL||!stillSame())
        throw Error('Video or menu changed. Check Watch Later before retrying.');
    };
    async function until(get,limit=3500){
      const start=Date.now();
      do {
        guard();const result=get();if(result)return result;
        await wait(90);
      }while(Date.now()-start<limit);
    }
    const events=['pointerdown','keydown'];
    for(const evt of events)window.addEventListener(evt,cancel,true);
    try{
      guard();
      const scope=card||document.querySelector('ytd-watch-metadata,yt-watch-metadata-view-model,#above-the-fold #actions,#info-contents #menu');
      if(!scope)throw Error(closed);
      const btns='button,[role="button"],yt-icon-button';
      const button=card?null:find(scope,btns,b=>/^save (?:video )?to (?:a )?playlist$/i.test(label(b)));
      let direct=false,row;
      if(button){
        button.click();
      }else{
        const more=find(scope,btns,b=>/^(more actions|more options|action menu|more)$/i.test(label(b))&&
          !b.closest('#description,ytd-text-inline-expander,ytd-comments'));
        if(!more)throw Error(closed);
        more.click();
        const entry=await until(()=>menuEntry(/^(?:save to watch later|remove from watch later|save to playlist|save)$/i));
        if(!entry)throw Error(closed);
        const option=text(entry.innerText)||label(entry);
        if(/^remove from watch later$/i.test(option)){
          if(!remove){dismissPicker(entry);return 'existing';}
          guard();clickTarget(entry).click();
          const done=await until(()=>!card?.isConnected||removalNotice(),3000);
          return done?'removed':'unverified';
        }
        if(/^save to watch later$/i.test(option)){
          direct=true;row=entry;
        } else if(/^save(?: to playlist)?$/i.test(option)){
          guard();clickTarget(entry).click();
        }else throw Error(closed);
      }
      if(!direct)row=await until(choice);
      if(!row)throw Error('No Watch Later option found. Check you are signed in to YouTube.');
      guard();
      const check=direct?false:state(row);
      if(remove&&check===false){dismissPicker(row);return 'absent';}
      if(check===true&&!remove){dismissPicker(row);return 'existing';}
      if(check===null)throw Error('Check Watch Later in the open YouTube menu. No change made.');
      if(inspectOnly){dismissPicker(row);return 'available';}
      const target=clickTarget(row);
      if(!visible(target)||target.matches(':disabled,[aria-disabled="true"]'))throw Error(closed);
      guard();
      target.click();
      if(remove){
        let cleared=await until(()=>{
          const live=choice();
          return (live&&state(live)===false)||removalNotice();
        },1400);
        if(!cleared&&button&&visible(button)&&!choice()){
          guard();button.click();const live=await until(choice,2000);cleared=live&&state(live)===false;
        }
        dismissPicker(choice());return cleared?'removed':'unverified';
      }
      let saved=await until(()=>{
        const toast=notice();
        if(toast&&toast!==before)return true;
        const live=choice();
        return live&&state(live)===true;
      },2300);
      // Some YouTube builds dismiss the picker without showing a toast.
      // Read the checkbox once more. Never issue a second save.
      if(!saved && !card && button && visible(button) && !choice()){
        guard();button.click();
        const checkRow=await until(choice,2000);
        saved=checkRow && state(checkRow)===true;
        if(checkRow)dismissPicker(checkRow);
      }
      if(!saved)throw Error('Check YouTube Watch Later. YouTube did not confirm the save.');
      dismissPicker(choice());
      return 'saved';
    } finally {
      for(const evt of events)window.removeEventListener(evt,cancel,true);
      busy=false;
    }
  }
  return {save,state};
})();
