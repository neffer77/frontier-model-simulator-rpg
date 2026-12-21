// Item 13.10 — campaign-locked systems and local unavailable controls.
(function(){
  const TARGET_HINTS=[
    {target:'dataEvalsOpen',hints:['data + evals','data + eval','data evals']},
    {target:'techDebtOpen',hints:['technical debt','tech debt']},
    {target:'opsOpen',hints:['operations']},
    {target:'sloOpen',hints:['reliability','slos','slo']},
    {target:'releaseGovOpen',hints:['release governance','releases']},
    {target:'roadmapPressureOpen',hints:['executive roadmap','roadmap']},
    {target:'financeStrategyOpen',hints:['financing / capital','financing','capital strategy','capital']},
    {target:'governanceOpen',hints:['board governance','governance']},
    {target:'execPoliticsOpen',hints:['executive politics','executives']},
    {target:'talentMemoryOpen',hints:['people + memory','people & memory','talent memory','people memory']},
    {target:'workforceOpen',hints:['workforce planning','workforce']},
    {target:'portfolioOpen',hints:['project portfolio','projects']},
    {target:'programOpen',hints:['program management','programs']},
    {target:'strategyOpen',hints:['portfolio strategy','strategy']},
    {target:'committeeOpen',hints:['investment committee','investment']},
    {target:'competitiveOpen',hints:['competitive intelligence','competition']},
    {target:'ecosystemOpen',hints:['ecosystem strategy','ecosystem']},
    {target:'policyOpen',hints:['policy + regulation','policy & regulation','policy','regulation']},
    {target:'communicationsOpen',hints:['public communications','communications']},
    {target:'team',hints:['hiring + org','hiring + organization']}
  ];
  let queued=false;
  const safeState=()=>{try{return typeof state!=='undefined'?state:null}catch{return null}};
  const normalize=s=>String(s||'').toLowerCase().replace(/\s+/g,' ').trim();
  const planFor=target=>typeof window.campaignUnlockPlan==='function'?window.campaignUnlockPlan(target):null;

  function targetFor(el){
    const explicit=el.dataset?.campaignTarget||el.dataset?.flLockTarget||el.onclick?.flCampaignTarget;if(explicit)return explicit;
    const handlerName=normalize([el.getAttribute?.('onclick'),typeof el.onclick==='function'?el.onclick.name:''].filter(Boolean).join(' '));
    const named=TARGET_HINTS.find(row=>row.target.endsWith('Open')&&new RegExp(`(^|[^a-z])${row.target.toLowerCase()}([^a-z]|$)`).test(handlerName));if(named)return named.target;
    const label=el.getAttribute?.('aria-label')||el.querySelector?.(':scope > span:not(.fl-lock-meta)')?.textContent||el.textContent;
    const signal=normalize([el.className,label].filter(Boolean).join(' '));
    // Several hints overlap ("ecosystem strategy" contains "strategy"); the longest matching hint names the system.
    let best=null,bestLength=0;
    for(const row of TARGET_HINTS)for(const hint of row.hints)if(hint.length>bestLength&&signal.includes(hint)){best=row.target;bestLength=hint.length}
    return best;
  }
  function metaLabel(plan){return plan.unlockStageId==='graduated'?'After Ch 7':`Ch ${plan.unlockChapter}`}
  function ensureLockMeta(el,plan){
    if(!(el instanceof HTMLButtonElement))return;
    let meta=[...el.children].find(x=>x.classList?.contains('fl-lock-meta'));
    if(!meta){meta=document.createElement('span');meta.className='fl-lock-meta'}
    const label=`🔒 ${metaLabel(plan)}`;
    if(meta.textContent!==label)meta.textContent=label;
    // Re-anchor only when needed. Once the badge is already the final child,
    // leave it in place so our own MutationObserver can converge and go idle.
    if(el.lastElementChild!==meta)el.appendChild(meta);
  }
  function removeLockMeta(el){for(const meta of el.querySelectorAll?.(':scope > .fl-lock-meta')||[])meta.remove()}
  function cleanupCampaign(el){
    if(el.classList.contains('fl-campaign-locked'))el.classList.remove('fl-campaign-locked');removeLockMeta(el);
    if('flLockCopy' in el.dataset)delete el.dataset.flLockCopy;if('flLockTarget' in el.dataset)delete el.dataset.flLockTarget;
    if(el.dataset.flLockAriaOwned==='1'){el.removeAttribute('aria-disabled');delete el.dataset.flLockAriaOwned}
    if(el.dataset.flLockTitleOwned==='1'){el.removeAttribute('title');delete el.dataset.flLockTitleOwned}
  }
  function bindLockHandler(el){
    if(el.dataset.flLockHandler==='1')return;el.dataset.flLockHandler='1';
    el.addEventListener('click',event=>{
      const target=el.dataset.flLockTarget;if(!target)return;
      const plan=planFor(target);if(!plan||plan.unlocked)return;
      event.preventDefault();event.stopImmediatePropagation();
      if(typeof window.campaignLockedSystem==='function')window.campaignLockedSystem(target);else open(plan);
    },true);
  }
  function decorateCampaignControl(el){
    const target=targetFor(el);if(!target)return false;
    const plan=planFor(target);if(!plan){cleanupCampaign(el);return false}
    if(!el.dataset.campaignTarget)el.dataset.campaignTarget=target;
    if(plan.unlocked){cleanupCampaign(el);return false}
    if(el.dataset.flLockTarget!==target)el.dataset.flLockTarget=target;
    if(!el.classList.contains('fl-campaign-locked'))el.classList.add('fl-campaign-locked');
    const copy=metaLabel(plan);if(el.dataset.flLockCopy!==copy)el.dataset.flLockCopy=copy;
    if(!el.hasAttribute('aria-disabled')){el.setAttribute('aria-disabled','true');el.dataset.flLockAriaOwned='1'}
    if(!el.hasAttribute('title')){el.title=`${plan.label} unlocks at ${plan.unlockKicker}: ${plan.unlockTitle}.`;el.dataset.flLockTitleOwned='1'}
    ensureLockMeta(el,plan);bindLockHandler(el);return true;
  }
  function ensureCompanyPlaceholders(){
    const s=safeState(),app=document.getElementById('app');if(!s?.started||(s.view||'company')!=='company'||!app)return;
    const registry=typeof window.campaignUnlockRegistry==='function'?window.campaignUnlockRegistry().filter(x=>x.kind==='system'):[];
    if(!registry.length)return;
    let hub=app.querySelector('.company-system-hub');
    if(!hub){
      const shell=app.querySelector('.game-shell');if(!shell)return;
      hub=document.createElement('section');hub.className='company-system-hub';hub.setAttribute('aria-label','Company systems');
      shell.appendChild(hub);
    }
    // A real launcher may still sit directly under .game-shell before the dashboard
    // moves it into the hub; count it so no placeholder twin is made for it, and
    // drop any placeholder whose real launcher has since arrived.
    const shellLaunchers=[...(app.querySelector('.game-shell')?.children||[])].filter(el=>el instanceof HTMLButtonElement&&[...el.classList].some(c=>c.endsWith('-launch')));
    const realTargets=new Set([...hub.querySelectorAll('button:not(.fl-launch-placeholder)'),...shellLaunchers].map(targetFor).filter(Boolean));
    for(const placeholder of hub.querySelectorAll('button.fl-launch-placeholder'))if(realTargets.has(placeholder.dataset.campaignTarget))placeholder.remove();
    const existingTargets=new Set([...hub.querySelectorAll('button')].map(targetFor).filter(Boolean));
    const missing=registry.filter(plan=>!existingTargets.has(plan.target));
    let group=hub.querySelector('[data-fl-placeholder-group]');
    if(!missing.length){
      if(group){const grid=group.querySelector('.fl-launch-grid')||group;if(!grid.children.length)group.remove()}
      return;
    }
    if(!group){group=document.createElement('div');group.className='fl-launch-group';group.dataset.flPlaceholderGroup='1';group.innerHTML='<div class="fl-launch-group-head"><span>COMPANY SYSTEMS</span><small>Future simulation surfaces remain visible while guided progression unlocks them.</small></div><div class="fl-launch-grid"></div>';hub.appendChild(group)}
    const grid=group.querySelector('.fl-launch-grid')||group;
    for(const plan of missing){
      if(grid.querySelector(`[data-campaign-target="${plan.target}"]`))continue;
      const button=document.createElement('button');button.type='button';button.className='fl-launch fl-launch-placeholder';button.dataset.campaignTarget=plan.target;button.dataset.lockLabel=plan.label;
      button.innerHTML=`<span>${plan.label.toUpperCase()}</span><b>${plan.label}</b><small>${plan.unlocked?'Open system →':`Unlocks ${plan.unlockKicker}`}</small>`;
      button.addEventListener('click',()=>{const current=planFor(plan.target);if(current?.unlocked&&typeof window.gameplayOpen==='function')window.gameplayOpen(plan.target);else if(typeof window.campaignLockedSystem==='function')window.campaignLockedSystem(plan.target)});
      grid.appendChild(button);
    }
    if(!grid.children.length)group.remove();
  }
  // Home shows one next unlock, so the locked tiles read as a path rather than clutter.
  function ensureNextUnlock(){
    const s=safeState(),app=document.getElementById('app');if(!app)return;
    const hub=app.querySelector('.company-system-hub'),old=app.querySelector('.fl-next-unlock');
    const registry=s?.started&&s.view==='company'&&typeof window.campaignUnlockRegistry==='function'?window.campaignUnlockRegistry().filter(x=>x.kind==='system'):[];
    const locked=registry.filter(x=>!x.unlocked);
    if(!hub||!locked.length){old?.remove();return}
    const next=locked.reduce((a,b)=>(b.unlockChapter??99)<(a.unlockChapter??99)?b:a);
    const later=locked.length-1,key=`${next.target}|${next.unlockKicker}|${later}|${next.currentCta||''}`;
    let el=hub.querySelector(':scope > .fl-next-unlock');
    if(old&&old!==el)old.remove();
    if(!el){
      el=document.createElement('div');el.className='fl-next-unlock';el.setAttribute('role','note');
      el.innerHTML='<span class="fl-next-unlock-icon" aria-hidden="true">🔓</span><div class="fl-next-unlock-copy"><span class="fl-next-unlock-kicker">NEXT UNLOCK</span><b></b><small></small></div><button type="button" class="fl-next-unlock-go"></button>';
      el.querySelector('button').addEventListener('click',()=>{const p=planFor(el.dataset.flNextTarget);if(p)objectiveAction(p)});
      const head=hub.querySelector(':scope > .company-system-hub-head');
      if(head)head.insertAdjacentElement('afterend',el);else hub.prepend(el);
    }
    if(el.dataset.flNextKey===key)return;
    el.dataset.flNextKey=key;el.dataset.flNextTarget=next.target;
    const chapter=next.unlockChapter?`Chapter ${next.unlockChapter}`:String(next.unlockKicker||'later in the story');
    el.querySelector('b').textContent=`${next.label} opens at ${chapter}`;
    el.querySelector('small').textContent=later?`${later} more system${later===1?'':'s'} open after it as the story goes on.`:'The last locked system.';
    const go=el.querySelector('button');go.textContent=`${next.currentCta||'Continue the story'} →`;go.hidden=!next.currentAction;
  }
  function decorateCampaign(root=document){
    let count=0;
    const seenCompanyTargets=new Set();
    const companySystemTargets=new Set(typeof window.campaignUnlockRegistry==='function'?window.campaignUnlockRegistry().filter(x=>x.kind==='system').map(x=>x.target):[]);
    const selectors='button[data-campaign-target],.company-system-hub button.fl-launch,.game-shell > button[class$="-launch"],.hiring-launch';
    for(const el of root.querySelectorAll(selectors)){
      const inCompany=!!el.closest?.('.company-system-hub');
      const target=inCompany?targetFor(el):null;
      if(inCompany&&target){
        if(!companySystemTargets.has(target)){cleanupCampaign(el);continue}
        if(seenCompanyTargets.has(target)){cleanupCampaign(el);continue}
        seenCompanyTargets.add(target);
      }
      if(decorateCampaignControl(el))count++;
    }
    return count;
  }

  function cleanupUnavailable(el){
    el.classList.remove('fl-unavailable-now');
    if(el.dataset.flUnavailableTitleOwned==='1'){el.removeAttribute('title');delete el.dataset.flUnavailableTitleOwned}
    for(const meta of el.querySelectorAll?.(':scope > .fl-unavailable-meta')||[])meta.remove();
  }
  function decorateUnavailable(root=document){
    let count=0;
    const controls=root.querySelectorAll('button,input,select,textarea');
    for(const el of controls){
      if(el.classList.contains('fl-campaign-locked')){cleanupUnavailable(el);continue}
      // A question you already answered keeps its options disabled to show your pick and the answer; they are done, not unavailable.
      if(el.closest('[data-fl-answered]')){cleanupUnavailable(el);continue}
      const unavailable=!!el.disabled||el.getAttribute('aria-disabled')==='true';
      if(!unavailable){cleanupUnavailable(el);continue}
      el.classList.add('fl-unavailable-now');count++;
      if(!el.hasAttribute('title')){el.title='Unavailable in the current simulation state.';el.dataset.flUnavailableTitleOwned='1'}
      if(el instanceof HTMLButtonElement){
        let meta=el.querySelector(':scope > .fl-unavailable-meta');
        if(!meta){meta=document.createElement('span');meta.className='fl-unavailable-meta';meta.textContent='Unavailable now'}
        // Re-anchor only if another decorator appended content after the badge.
        // If the badge is already last, do nothing so observer scheduling settles.
        if(el.lastElementChild!==meta)el.appendChild(meta);
      }
    }
    return count;
  }

  function removePanel(){document.querySelector('.fl-lock-explainer')?.remove()}
  function objectiveAction(plan){
    removePanel();
    const fn=plan?.currentAction&&window[plan.currentAction];if(typeof fn==='function')fn();
  }
  function open(input){
    const plan=input&&typeof input==='object'&&input.target?planFor(input.target)||input:planFor(input);
    if(!plan||plan.unlocked){removePanel();return false}
    if(typeof window.gameplayCloseMenu==='function')window.gameplayCloseMenu();
    removePanel();
    const app=document.getElementById('app');if(!app)return false;
    const panel=document.createElement('section');panel.className='fl-lock-explainer';panel.dataset.flLockPanel=plan.target;panel.setAttribute('role','region');panel.setAttribute('aria-labelledby','fl-lock-title');
    panel.innerHTML=`<div class="fl-lock-icon" aria-hidden="true">🔒</div><div class="fl-lock-copy"><span class="fl-lock-kicker">SYSTEM LOCKED · ${plan.unlockKicker}</span><h3 id="fl-lock-title">${plan.label} is not available yet</h3><p>The guided campaign introduces this system after the prerequisite chapters that make its decisions meaningful.</p><div class="fl-lock-prereq"><b>Current prerequisite</b><span>${plan.currentKicker}: ${plan.currentTitle}</span><b>Unlock point</b><span>${plan.unlockKicker}: ${plan.unlockTitle}</span></div><div class="fl-lock-progress"><div class="fl-lock-progress-head"><span>Campaign progress toward unlock</span><b>${plan.progress}%</b></div><div class="fl-lock-progress-track" aria-label="${plan.progress}% progress toward unlocking ${plan.label}"><i style="--fl-lock-progress:${plan.progress}%"></i></div></div><div class="fl-lock-actions"></div></div><button type="button" class="fl-lock-close" aria-label="Close lock explanation">×</button>`;
    const actions=panel.querySelector('.fl-lock-actions');
    if(plan.currentAction){const next=document.createElement('button');next.type='button';next.className='fl-lock-primary';next.textContent=`${plan.currentCta||'Continue current objective'} →`;next.addEventListener('click',()=>objectiveAction(plan));actions.appendChild(next)}
    const close=panel.querySelector('.fl-lock-close');close.addEventListener('click',removePanel);
    const anchor=app.querySelector('.campaign-progress')||app.querySelector('lab-install-prompt')||app.querySelector('.gameplay-guidance');
    if(anchor)anchor.insertAdjacentElement('afterend',panel);else app.prepend(panel);
    panel.scrollIntoView({block:'nearest',behavior:'smooth'});close.focus({preventScroll:true});
    document.documentElement.dataset.flLockedStateSystem='1';return true;
  }

  function sync(){
    queued=false;const s=safeState();if(!s?.started)return;
    ensureCompanyPlaceholders();
    ensureNextUnlock();
    const campaignLocks=decorateCampaign(document),unavailable=decorateUnavailable(document);
    const app=document.getElementById('app');if(app){app.dataset.flCampaignLocks=String(campaignLocks);app.dataset.flUnavailableControls=String(unavailable)}
    const panel=document.querySelector('.fl-lock-explainer');if(panel){const p=planFor(panel.dataset.flLockPanel);if(!p||p.unlocked)removePanel()}
    document.documentElement.dataset.flLockedStateSystem='1';
  }
  function schedule(){if(queued)return;queued=true;requestAnimationFrame(()=>requestAnimationFrame(sync))}

  window.frontierLockedStateSync=sync;
  window.frontierLockedStateOpen=open;
  window.frontierLockedStateClose=removePanel;
  window.frontierLockedStateRegistry=()=>typeof window.campaignUnlockRegistry==='function'?window.campaignUnlockRegistry():[];
  document.documentElement.dataset.flLockedStateSystem='1';
  new MutationObserver(records=>{if(records.some(r=>[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1)))schedule()}).observe(document.body,{childList:true,subtree:true});
  addEventListener('resize',schedule);schedule();
})();