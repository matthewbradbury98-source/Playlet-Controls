(() => {
  'use strict';
  const version=chrome.runtime.getManifest().version;
  if(globalThis.pcControlsActive===version)return;
  globalThis.pcControlsActive=version;
  const ours='playlet-pair[data-pc-version="'+version+'"]';
  for(const old of document.querySelectorAll('playlet-pair')){
    old.style.setProperty('display','none','important');
    old.removeAttribute('data-pc-version');
  }
  const WATCH='ytd-watch-metadata, yt-watch-metadata-view-model';
  const CARD='ytd-rich-grid-media, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-playlist-video-renderer, yt-lockup-view-model, ytd-playlist-panel-video-renderer';
  const Q='a[href*="/watch?"][href*="v="],a[href^="/live/"],a[href^="/shorts/"]';
  const active=new Set();
  const txt=node=>node?.textContent?.trim() || '';
  const make=(name,cls,content)=>{
    const el=document.createElement(name);
    if(cls)el.className=cls;
    if(content)el.textContent=content;
    return el;
  };
  function idFor(href) {
    try {
      const u=new URL(href,location.origin);
      if(u.origin!==location.origin)return null;
      const id=u.pathname==='/watch'?u.searchParams.get('v'):u.pathname.match(/^\/(?:live|shorts)\/([^/]+)/)?.[1];
      return id&&/^[\w-]{11}$/.test(id)?id:null;
    } catch {return null;}
  }
  function info(card) {
    if(card){
      const a=card.querySelector('a#video-title[href],a.yt-lockup-metadata-view-model__title[href]')||card.querySelector(Q);
      const videoId=idFor(a?.href);
      const h=card.querySelector('#video-title,h3,.yt-lockup-metadata-view-model__title');
      const title=txt(h) || a?.title || a?.getAttribute('aria-label');
      const author=txt(card.querySelector('#channel-name a,a[href^="/@"]'));
      return {videoId,title,author};
    }
    const videoId=idFor(location.href);
    const root=document.querySelector('ytd-watch-flexy:not([hidden])');
    const movie=document.querySelector('#movie_player');
    const playingId=root?.getAttribute('video-id');
    if(playingId && playingId!==videoId)throw Error('Wait for the new video to load.');
    const media=movie?.querySelector('video.html5-main-video') || movie?.querySelector('video');
    const canResume=media && !movie.classList.contains('ad-showing') && Number.isFinite(media.duration) && !media.ended;
    return {videoId, title:txt(document.querySelector('ytd-watch-metadata h1, #above-the-fold h1')) ||
      document.title.replace(/ - YouTube$/,''),author:txt(document.querySelector('#owner #channel-name a')),
      timestamp:canResume?media.currentTime:0,duration:canResume?media.duration:undefined,media};
  }
  let notice,hide;
  function toast(message,warning=false){
    if(!notice?.isConnected){
      notice=make('div');
      notice.setAttribute('role','status');
      notice.setAttribute('aria-live','polite');
      notice.style.cssText='position:fixed;bottom:26px;left:50%;transform:translateX(-50%);z-index:2147483645;pointer-events:none;max-width:min(460px,86vw);border-radius:14px;box-shadow:0 5px 24px #0005;padding:13px 18px;color:white;font:600 14px/1.4 system-ui,sans-serif;';
      document.body.append(notice);
    }
    notice.textContent=message;
    notice.style.background=warning?'#86242b':'#202124';
    clearTimeout(hide);hide=setTimeout(()=>notice?.remove(),warning?6000:2800);
  }
  const icons={play:'M8 5v14l11-7z',queue:'M3 5h13v2H3zm0 5h13v2H3zm0 5h8v2H3zm14-1h2v3h3v2h-3v3h-2v-3h-3v-2h3z',
    later:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm-1 2v7l5 3 1-1.7-4-2.4V6z',
    tv:'M2 4h20v15H9v-2h11V6H4v3H2zm0 7a11 11 0 0 1 11 11h-2a9 9 0 0 0-9-9zm0 4a7 7 0 0 1 7 7H7a5 5 0 0 0-5-5zm0 4a3 3 0 0 1 3 3H2z'};
  function icon(name){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');path.setAttribute('d',icons[name]);
    svg.append(path);return svg;
  }
  const styleText=`
    :host{display:block;color:var(--yt-spec-text-primary,#151515);font:500 14px/1.25 Roboto,Arial,sans-serif;letter-spacing:normal}
    .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0 12px}
    .name{display:flex;gap:6px;align-items:center;font-size:13px;font-weight:600;margin-right:4px}
    svg{width:19px;height:19px;fill:currentColor;flex:none}.name svg{color:#f33}
    button{appearance:none;cursor:pointer;border:0;display:inline-flex;gap:6px;align-items:center;justify-content:center;
      font:600 13px/1.2 Roboto,Arial,sans-serif;white-space:nowrap;color:inherit;padding:0 15px 0 11px;border-radius:22px;
      background:var(--yt-spec-badge-chip-background, #ececef);height:36px}
    button.play{color:white;background:#c80e26}
    button:hover{filter:brightness(.9)}button:active{transform:scale(.97)}
    button:focus-visible{outline:3px solid #3ea6ff;outline-offset:2px}
    button:disabled{cursor:wait;opacity:.75}
    .mini{gap:4px;margin:0;color:white;width:max-content;max-width:100%}
    .mini button{height:29px;font-size:12px;border:1px solid #ffffff30;box-shadow:0 1px 4px #0003;gap:3px;padding:0 9px 0 6px}
    .mini .queue,.mini .later{background:#16161bf5}.mini svg{width:16px;height:16px}
    .mini button{padding:0;width:31px;height:31px}.mini button span{display:none}
    @media(max-width:450px){.name{font-size:0;gap:0;margin:0}.row{gap:5px}}
  `;
  function account(){
    const img=document.querySelector('ytd-masthead #avatar-btn img,#avatar-btn img,button[aria-label="Account menu"] img');
    if(!img?.src?.startsWith('https://'))return '';
    return img.src.split('=')[0].slice(0,256);
  }
  let both=false;
  chrome.storage.local.get('queueAlsoSaves').then(v=>{both=v.queueAlsoSaves===true;});
  chrome.storage.onChanged.addListener((c,area)=>{if(area==='local'&&c.queueAlsoSaves)both=c.queueAlsoSaves.newValue===true;});
  async function act(action,card,inspectOnly=false,forceSave=false) {
    if(!chrome.runtime?.id)throw Error('Refresh this YouTube tab to reconnect Playlet.');
    const {media,...data}=info(card);
    const id=data.videoId;
    if(!id)throw Error('No YouTube video found. Try refreshing the page.');
    if(active.has(id))throw Error('This video is already being sent.');
    active.add(id);
    const same=()=> (!card||card.isConnected)&&info(card).videoId===id;
    const save=()=>playletLater.save(card,same,{inspectOnly});
    const savedText=v=>v==='existing'?'Already in YouTube Watch Later':v==='available'?'Watch Later available · no change made':'Saved to YouTube Watch Later';
    try{
      if(action==='later'){
        const v=await save();
        return {label:v==='existing'?'Already saved':v==='available'?'Available':'Saved ✓',message:savedText(v)};
      }
      if(action==='queue')delete data.timestamp;
      const pair=action==='queue'&&(forceSave||(chrome.storage?.local?(await chrome.storage.local.get('queueAlsoSaves')).queueAlsoSaves===true:both));
      if(!same())throw Error('The video changed. Try again.');
      const results=await Promise.allSettled([chrome.runtime.sendMessage({action,...data}),pair?save():Promise.resolve(null)]);
      const result=results[0].value;
      const fail=results[0].reason?.message||result?.error||'No reply from Playlet.';
      if(action==='play'&&result?.ok&&media&&idFor(location.href)===id&&media.isConnected)media.pause();
      const message=!result?.ok?fail:result.duplicate?'Already in the Playlet queue':action==='play'?'Sent to Playlet on Roku':'Added to the Playlet queue';
      const label=result?.duplicate?'In Queue':action==='play'?'Sent ✓':'Queued ✓';
      if(pair){
        const yt=results[1],ok=yt.status==='fulfilled';
        const status=ok?savedText(yt.value):(yt.reason?.message||'Check YouTube Watch Later.');
        if(ok&&yt.value==='saved'&&result?.ok&&typeof account==='function'){
          await chrome.runtime.sendMessage({action:'remember',videoId:id,profile:account()}).catch(()=>{});
        }
        return {queued:!!result?.ok,saved:ok,label:result?.ok?(ok?'Queued + saved ✓':label):(ok?'Saved only':'Check both'),message:message+' · '+status,warning:!ok||!result?.ok};
      }
      if(!result?.ok)throw Error(fail);
      return {label,message,queued:action==='queue',saved:false};
    }finally{active.delete(id);}
  }
  chrome.runtime.onMessage.addListener((m,sender,reply)=>{
    if(sender.id!==chrome.runtime.id)return;
    if(m?.action==='probe'){reply({version});return;}
    const list=location.pathname==='/playlist'&&new URL(location.href).searchParams.get('list')==='WL';
    const cards=()=>Array.from(document.querySelectorAll('ytd-playlist-video-list-renderer yt-lockup-view-model, ytd-playlist-video-renderer'));
    const replay=typeof m.mixList==='string'&&/^[-\w]{10,100}$/.test(m.mixList)&&location.pathname==='/playlist'&&new URL(location.href).searchParams.get('list')===m.mixList;
    if(m.action==='readReplay'&&replay){
      const root=document.querySelector('ytd-browse[page-subtype="playlist"]:not([hidden])')||document;
      const active=root.querySelector('ytd-playlist-video-list-renderer:not([hidden])');
      const rows=active?active.querySelectorAll('ytd-playlist-video-renderer,yt-lockup-view-model'):root.querySelectorAll('ytd-playlist-video-renderer');
      const items=[];
      for(const row of rows){
        if(row.closest('[hidden]')||row.querySelector('[aria-label="Live now"]'))continue;
        const item=info(row);
        const link=row.querySelector('a[href*="/watch?"][href*="list="]');
        if(link&&new URL(link.href,location.origin).searchParams.get('list')!==m.mixList)continue;
        if(item.videoId&&item.title&&!/^\[?(?:Private|Deleted|Unavailable) video\]?$/i.test(item.title))items.push(item);
        if(items.length>=150)break;
      }
      // In some accounts all Replay Mix tracks render as Shorts, even
      // full music videos. Restrict fallback links to the playlist page.
      if(/Replay Mix/i.test(document.title)){
        const ids=new Set(items.map(it=>it.videoId));
        const links=document.querySelectorAll('a[href*="/shorts/"],a[href*="/watch?"]');
        let tail;
        for(const a of links){
          if(a.closest('ytd-browse[hidden],ytd-mini-guide-renderer,ytd-guide-renderer,ytd-miniplayer,ytd-masthead,ytd-playlist-header-renderer,ytd-playlist-panel-renderer,ytd-watch-flexy,ytd-playlist-sidebar-renderer,ytd-watch-next-secondary-results-renderer'))continue;
          if(a.closest('ytd-reel-shelf-renderer')&&!a.closest('h3,[role="heading"]'))continue;
          const id=idFor(a.href),url=new URL(a.href,location.origin);
          if(!id||ids.has(id)||url.searchParams.has('list')&&url.searchParams.get('list')!==new URL(location.href).searchParams.get('list'))continue;
          if(!url.pathname.startsWith('/shorts/')&&!url.searchParams.has('list'))continue;
          const owner=a.closest('yt-lockup-view-model,ytm-shorts-lockup-view-model,ytd-playlist-video-renderer,ytd-rich-item-renderer');
          const title=txt(a)||a.getAttribute('title')||a.getAttribute('aria-label')||txt(owner?.querySelector('h3,#video-title'))||txt(owner)||'';
          tail=a;
          if(!title||/^(?:play all|shuffle|watch later|shorts|more actions)$/i.test(title))continue;
          ids.add(id);items.push({videoId:id,title});
          if(items.length>=150)break;
        }
        if(m.loadMore&&document.hidden)tail?.scrollIntoView({block:'end'});
      }
      reply({items,verified:/Replay Mix/i.test(document.title+' '+txt(root.querySelector('h1')))&&
        (!!account()||!document.querySelector('ytd-masthead a[href*="ServiceLogin"],ytd-masthead [aria-label="Sign in" i]')),
        empty:!items.length&&!!root.querySelector('ytd-message-renderer')});return;
    }
    if(m.action==='readLater'&&list){
      const collect=()=>{
        const map=new Map();
        for(const c of cards()){
          const x=info(c);
          if(!x.videoId||!x.title||c.closest('[hidden]'))continue;
          const bar=c.querySelector('ytd-thumbnail-overlay-resume-playback-renderer #progress, .ytThumbnailOverlayProgressBarHostWatchedProgressBar, [class*="WatchedProgressBar"]');
          const width=bar?.style?.width||'';
          const percent=/^\d+(?:\.\d+)?%$/.test(width)?parseFloat(width):null;
          const complete=percent===100||!!c.querySelector('[aria-label="Watched" i],[aria-label="Fully watched" i]');
          const unavailable=!!c.querySelector('[aria-label="Live now" i]')||/^\[?(?:Private|Deleted|Unavailable) video\]?$/i.test(x.title);
          map.set(x.videoId,{...x,percent,complete,unavailable});
        }
        reply({items:[...map.values()],empty:!!document.querySelector('ytd-message-renderer')&&!map.size});
      };
      if(m.more&&cards().length){cards().at(-1).scrollIntoView({block:'end'});setTimeout(collect,1700);return true;}
      collect();return;
    }
    if(m.action==='removeFinished'&&m.id&&m.profile&&m.profile===account()){
      if(document.hidden){reply({attempted:false});return;}
      const card=list?cards().find(c=>info(c).videoId===m.id):null;
      if(!card&&idFor(location.href)!==m.id){reply({attempted:false});return;}
      const same=()=>account()===m.profile&&(card?card.isConnected&&info(card).videoId===m.id:idFor(location.href)===m.id);
      playletLater.save(card,same,{remove:true}).then(v=>reply({attempted:true,removed:v==='removed'||v==='absent'}),()=>reply({attempted:true,removed:false}));
      return true;
    }
    if(m.action==='closeCheck'&&m.id&&m.id===idFor(location.href)){
      const media=info(null).media;
      const dirty=Array.from(document.querySelectorAll('[contenteditable="true"],textarea,input:not([type="hidden"])')).some(e=>
        (e.isContentEditable?e.textContent:e.value)?.trim()&&e.getClientRects().length&&e.type!=='range');
      reply({safe:!dirty&&!document.fullscreenElement&&!!media&&(media.paused||media.ended)});
      return;
    }
    if(!['play','queue','later'].includes(m?.action)||!m.id||m.id!==idFor(location.href))return;
    act(m.action,null,m.action==='later'&&m.inspectOnly===true,m.forceSave===true).then(r=>{toast(r.message,r.warning);reply(r);},
      e=>{toast(e.message,true);reply({warning:true,message:e.message});});
    return true;
  });
  document.addEventListener('ended',event=>{
    const video=event.target;
    if(!event.isTrusted||!video?.ended||!Number.isFinite(video.duration)||video.duration<5||video.duration-video.currentTime>1)return;
    try{
      const x=info(null);
      if(x.videoId&&x.media===video&&!video.closest('.ad-showing')&&chrome.runtime.id)
        chrome.runtime.sendMessage({action:'ended',videoId:x.videoId}).catch(()=>{});
    }catch{}
  },true);
  function listReady(){
    if(location.pathname==='/playlist'&&new URL(location.href).searchParams.get('list')==='WL')
      setTimeout(()=>{try{chrome.runtime.sendMessage({action:'listReady'}).catch(()=>{})}catch{}},2200);
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&(idFor(location.href)||location.pathname==='/playlist'))try{chrome.runtime.sendMessage({action:'listReady'}).catch(()=>{})}catch{}
  });
  listReady();document.addEventListener('yt-navigate-finish',listReady);
  function controls(card){
    const host=make('playlet-pair'),shadow=host.attachShadow({mode:'closed'});
    host.setAttribute('data-pc-version',version);
    const row=make('div',card?'row mini':'row');
    row.setAttribute('role','group');row.setAttribute('aria-label','Playlet on Roku');
    if(!card){const title=make('span','name','Playlet');title.prepend(icon('tv'));row.append(title);}
    for(const name of ['pointerdown','mousedown','keydown','keyup','click']) row.addEventListener(name,e=>e.stopPropagation());
    for(const [action,caption] of [['play','Play Now'],['queue','Add to Queue'],['later','Watch Later']]){
      const button=make('button',action),label=make('span','',caption);
      button.type='button';button.append(icon(action),label);
      button.title=action==='later'?'Save to YouTube Watch Later · Alt/Option-click to check only':action==='queue'?'Add to the end of your Playlet queue':'Play on Roku now';
      if(card)button.setAttribute('aria-label',caption);
      button.addEventListener('click',async e=>{
        e.stopPropagation();e.preventDefault();
        if(!e.isTrusted || host.hasAttribute('busy'))return;
        host.setAttribute('busy','');
        for(const b of row.querySelectorAll('button'))b.disabled=true;
        try{
          label.textContent=action==='play'?'Sending…':action==='later'?'Checking…':'Adding…';
          const result=await act(action,card,action==='later'&&e.altKey);
          label.textContent=result.label;
          toast(result.message,result.warning);
        }catch(error){
          toast(error.message || 'Refresh this page and try again.',true);
        }finally{
          setTimeout(()=>{label.textContent=caption;host.removeAttribute('busy');for(const b of row.querySelectorAll('button'))b.disabled=false;},1150);
        }
      });
      row.append(button);
    }
    shadow.append(make('style','',styleText),row);
    return host;
  }
  let watch;
  function mountWatch(){
    if(!/^\/(watch|live\/)/.test(location.pathname)||!idFor(location.href)){watch?.remove();return;}
    const meta=document.querySelector(WATCH);
    const top=meta?.querySelector('#title, h1') || document.querySelector('#above-the-fold #title, #info-contents h1');
    const fallback=document.querySelector('ytd-watch-flexy #below, #primary-inner #below, ytd-watch-flexy #above-the-fold');
    if(!watch)watch=controls(null);
    let anchor=top;
    while(anchor?.nextElementSibling?.localName==='playlet-pair'&&anchor.nextElementSibling!==watch)anchor=anchor.nextElementSibling;
    if(anchor && anchor.nextElementSibling!==watch)anchor.after(watch);
    else if(!top && fallback && watch.parentElement!==fallback)fallback.prepend(watch);
  }
  function mountCard(card){
    if(!card.isConnected || card.querySelector(ours))return;
    const a=card.querySelector(Q);
    if(!a||!idFor(a.href))return;
    const thumb=card.querySelector('ytd-thumbnail, .yt-lockup-view-model__content-image, yt-thumbnail-view-model, a#thumbnail');
    if(!thumb)return;
    const box=thumb.matches('a')?(thumb.querySelector('yt-thumbnail-view-model, yt-image') || thumb):thumb;
    box.setAttribute('data-pc-yt-target','');
    box.append(controls(card));
  }
  const pending=new Set();
  let timer;
  function schedule(){
    if(timer)return;
    timer=setTimeout(()=>{
      timer=null;mountWatch();
      for(const c of pending)mountCard(c);
      pending.clear();
    },110);
  }
  function scan(root){
    root.querySelectorAll(CARD).forEach(c=>pending.add(c));
    schedule();
  }
  function rescan(){scan(document);}
  new MutationObserver(list=>{
    for(const change of list){
      if(change.type==='attributes'){
        const c=change.target.closest(CARD);if(c)pending.add(c);
        continue;
      }
      for(const node of change.addedNodes){
        if(node.nodeType!==1 || node.localName==='playlet-pair')continue;
        if(node.matches(CARD))pending.add(node);
        if(node.childElementCount)node.querySelectorAll(CARD).forEach(c=>pending.add(c));
        if(node.matches('a, ytd-thumbnail, yt-thumbnail-view-model')){const c=node.closest(CARD);if(c)pending.add(c);}
      }
    }
    if(pending.size || !watch?.isConnected && location.pathname==='/watch')schedule();
  }).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['href']});
  document.addEventListener('yt-navigate-finish',rescan);
  window.addEventListener('pageshow',rescan);
  window.addEventListener('popstate',rescan);
  rescan();
})();
