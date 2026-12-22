// Responsive gameplay shell — one simulation, adaptive guidance/navigation for phone and desktop.
(function(){
  const g=window;
  const q=s=>document.querySelector(s);
  function settleScroll(anchor){
    const place=()=>{
      if(!anchor){g.scrollTo({top:0,left:0,behavior:'instant'});return}
      const target=q(anchor);if(!target)return;
      const top=Math.max(0,g.scrollY+target.getBoundingClientRect().top-12);
      g.scrollTo({top,left:0,behavior:'instant'});
    };
    requestAnimationFrame(()=>requestAnimationFrame(place));
    // Guidance, install affordances, dashboard grouping and other post-render adapters can
    // still change geometry after the first animation frame. Re-anchor after that chrome
    // settles so Train/Home navigation is deterministic on both desktop and mobile.
    setTimeout(place,80);setTimeout(place,220);
  }
  function goCompany(anchor){state.view='company';save();render();settleScroll(anchor)}
  function coreUnlocked(name){return typeof g.campaignCoreUnlocked!=='function'||g.campaignCoreUnlocked(name)}
  function systemUnlocked(fn){return typeof g.campaignSystemUnlocked!=='function'||g.campaignSystemUnlocked(fn)}
  function locked(target){if(typeof g.campaignLockedSystem==='function')g.campaignLockedSystem(target)}
  function goTeam(){if(!coreUnlocked('team'))return locked('team');if(typeof g.hiringOpen==='function')g.hiringOpen();else goCompany()}
  function goModels(){if(!coreUnlocked('models'))return locked('models');const m=state.models?.at(-1);if(m&&typeof g.modelLabSelect==='function')g.modelLabSelect(m.id);else goCompany('.run')}
  function closeMore(){document.body.classList.remove('gameplay-menu-open')}
  g.gameplayGoHome=()=>{closeMore();goCompany()};g.gameplayGoTrain=()=>{closeMore();goCompany('.run')};g.gameplayGoTeam=()=>{closeMore();goTeam()};g.gameplayGoModels=()=>{closeMore();goModels()};g.gameplayGoData=()=>{closeMore();if(systemUnlocked('dataEvalsOpen')&&typeof g.dataEvalsOpen==='function')g.dataEvalsOpen();else locked('dataEvalsOpen')};g.gameplayToggleMenu=()=>document.body.classList.toggle('gameplay-menu-open');g.gameplayCloseMenu=closeMore;g.gameplayOpen=name=>{closeMore();if(!systemUnlocked(name))return locked(name);if(typeof g[name]==='function')g[name]()};
  function currentObjective(){
    if(!state?.started)return null;
    const story=typeof g.storyCurrentObjective==='function'?g.storyCurrentObjective():state.story?.objective;if(story)return story;
    const campaign=typeof g.campaignObjective==='function'?g.campaignObjective():null;if(campaign)return campaign;
    const run=state.activeRun;
    if(run?.incident)return {kicker:'URGENT',title:'Stabilize the training run',body:'An active incident is blocking useful progress. Diagnose it before spending more compute.',cta:'Open training',action:'gameplayGoTrain',tone:'danger'};
    if(run&&Number(run.progress||0)<100)return {kicker:'CURRENT RUN',title:`Advance ${run.name||'the training run'}`,body:`Training is ${Math.round(run.progress||0)}% complete. Continue the run, watch telemetry, and react to failures.`,cta:'Open training',action:'gameplayGoTrain',tone:'active'};
    if(!(state.models?.length))return {kicker:'FIRST MILESTONE',title:'Train your first model',body:'Your lab exists; now turn compute and engineering choices into a real model lineage.',cta:'Choose a model run',action:'gameplayGoTrain',tone:'active'};
    const cap=typeof g.hiringCapacity==='function'?g.hiringCapacity():null;if(cap?.headcountLeft>0&&(state.npcEmployees?.length||0)<8)return {kicker:'BUILD THE LAB',title:'Add missing expertise',body:'Your first model exists. Strengthen the team so later training, data, eval, and reliability decisions have owners.',cta:'Review hiring',action:'gameplayGoTeam',tone:'normal'};
    const openDebt=state.techDebt?.items?.filter(x=>x.status==='open').length||0;if(openDebt>=3&&typeof g.techDebtOpen==='function')return {kicker:'RISK',title:'Technical debt is compounding',body:`${openDebt} open debt items are increasing engineering drag and future incident risk.`,cta:'Review tech debt',action:'techDebtOpen',tone:'warning'};
    return {kicker:'NEXT MOVE',title:'Choose the lab’s next commitment',body:'Review training, people, models, or the broader company systems. Your choices now shape later cost, trust, and reliability.',cta:'Open home',action:'gameplayGoHome',tone:'normal'};
  }
  const viewHelp={workforce:['WORKFORCE PLANNING','Make sure critical roles have owners and backups before growth creates hidden single points of failure.'],hiring:['HIRING + ORG','Hire for the bottleneck you actually have, then give teams clear ownership.'],policy:['POLICY & REGULATION','Trade market access against regulatory risk, export exposure, and institutional trust.'],modelLab:['MODEL LAB','Inspect lineage, run controlled experiments, and turn results into permanent technical knowledge.'],dataEvals:['DATA + EVALS','Improve provenance and release evidence before model quality problems become launch problems.'],company:['LAB COMMAND','Pick one meaningful commitment. You do not need to manage every system every turn.']};
  function helpForView(){return viewHelp[state.view]||[String(state.view||'SYSTEM').replace(/([A-Z])/g,' $1').toUpperCase(),'Make one decision, observe the consequence, then return to the company view when you need context.']}
  const menuItems=[['Data + Evals','dataEvalsOpen'],['Technical Debt','techDebtOpen'],['Operations','opsOpen'],['Reliability','sloOpen'],['Releases','releaseGovOpen'],['Roadmap','roadmapPressureOpen'],['Capital','financeStrategyOpen'],['Governance','governanceOpen'],['Executives','execPoliticsOpen'],['People + Memory','talentMemoryOpen'],['Workforce','workforceOpen'],['Projects','portfolioOpen'],['Programs','programOpen'],['Strategy','strategyOpen'],['Investment','committeeOpen'],['Competition','competitiveOpen'],['Ecosystem','ecosystemOpen'],['Policy','policyOpen'],['Communications','communicationsOpen']];
  function navButton(name,icon,label,handler){const ok=coreUnlocked(name);return `<button data-campaign-target="${name}" data-lock-label="${label}" class="${ok?'':'locked'}" onclick="${ok?handler:`campaignLockedSystem('${name}')`}"><i>${icon}</i><span>${label}</span></button>`}
  function renderGuidance(){
    document.querySelectorAll('.gameplay-guidance,.gameplay-bottom-nav,.gameplay-more-sheet,lab-install-prompt').forEach(x=>x.remove());if(!state?.started)return;const app=document.getElementById('app');if(!app||app.querySelector('[data-frontieros-native-app]'))return;const obj=currentObjective(),help=helpForView();
    const guide=document.createElement('section');guide.className=`gameplay-guidance ${obj?.tone||'normal'}`;guide.innerHTML=`<div class="gameplay-guide-copy"><span>${help[0]}</span><b>${help[1]}</b></div>`;
    if(obj){if(customElements.get('lab-objective-card')){const card=document.createElement('lab-objective-card');for(const [k,v] of Object.entries(obj))if(v!=null)card.setAttribute(k,String(v));guide.appendChild(card)}else{guide.insertAdjacentHTML('beforeend',`<div class="gameplay-objective"><small>${obj.kicker}</small><strong>${obj.title}</strong><p>${obj.body}</p><button onclick="${obj.action}()">${obj.cta} →</button></div>`)}}
    app.prepend(guide);
    let hideInstall=!(state.models||[]).length;try{hideInstall=hideInstall||localStorage.getItem('frontier.installDismissed')==='1'}catch(e){}if(!hideInstall){const install=document.createElement('lab-install-prompt');app.insertBefore(install,guide.nextSibling);}
    const nav=document.createElement('nav');nav.className='gameplay-bottom-nav';nav.setAttribute('aria-label','Game navigation');nav.innerHTML=`${navButton('home','⌂','Home','gameplayGoHome()')}${navButton('train','△','Train','gameplayGoTrain()')}${navButton('team','◎','Team','gameplayGoTeam()')}${navButton('models','◇','Models','gameplayGoModels()')}<button onclick="gameplayToggleMenu()"><i>•••</i><span>More</span></button>`;document.body.appendChild(nav);
    const systemButtons=menuItems.filter(([,fn])=>typeof g[fn]==='function').map(([label,fn])=>{const ok=systemUnlocked(fn);return `<button data-campaign-target="${fn}" data-lock-label="${label}" class="${ok?'':'locked'}" onclick="${ok?`gameplayOpen('${fn}')`:`campaignLockedSystem('${fn}')`}"><span class="gameplay-system-name">${label}</span><span class="gameplay-system-go" aria-hidden="true">${ok?'→':'🔒'}</span></button>`}).join('');
    // Play-test idea 6: the More sheet names the build, so a report can say which version it came from.
    function gameplayBuildLine(){const b=window.__FRONTIER_BUILD__||{},sha=String(b.gitSha||'').slice(0,7),t=b.builtAt?new Date(b.builtAt):null,M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];const day=t&&!isNaN(t)?` · ${t.getUTCDate()} ${M[t.getUTCMonth()]} ${t.getUTCFullYear()}`:'';return sha?`Build ${sha}${day}`:'Build local'}
    const sheet=document.createElement('aside');sheet.className='gameplay-more-sheet';sheet.innerHTML=`<div class="gameplay-sheet-backdrop" onclick="gameplayCloseMenu()"></div><section><header><div><span>LAB SYSTEMS</span><b>Choose a system</b></div><button onclick="gameplayCloseMenu()">×</button></header><div class="gameplay-system-grid">${systemButtons}</div><p class="gameplay-build" data-gameplay-build>${gameplayBuildLine()}</p></section>`;document.body.appendChild(sheet)
  }
  // Play-test idea 7: one plain-JSON summary of where the game stands, so an automated player or a bug report can read it without scraping the page.
  g.frontierPlaytestState=()=>{const st=(typeof state==='object'&&state)||{},run=st.activeRun,obj=st.started?currentObjective():null,ev=st.codeLab?.bugEvidence||{},scen=typeof CODE_SCENARIOS==='object'&&CODE_SCENARIOS?Object.keys(CODE_SCENARIOS):[],b=g.__FRONTIER_BUILD__||{},num=v=>Number.isFinite(Number(v))?Number(v):null;return {started:!!st.started,day:num(st.day),company:st.company??null,view:st.view??null,cash:num(st.cash),research:num(st.research),reputation:num(st.reputation),models:Array.isArray(st.models)?st.models.length:0,run:run?{name:run.name??null,progress:Math.round(Number(run.progress)||0),phase:run.phase??null,incident:!!run.incident}:null,objective:obj?{title:String(obj.title),cta:obj.cta??null,action:obj.action??null}:null,codeLab:{fixed:scen.filter(id=>ev[id]).length,total:scen.length},build:String(b.gitSha||'').slice(0,7)||null,url:{fresh:!!g.FRONTIER_PLAYTEST_URL?.fresh,seed:Number.isInteger(g.FRONTIER_PLAYTEST_URL?.seed)?g.FRONTIER_PLAYTEST_URL.seed:null}}};
  const baseRender=g.render;if(typeof baseRender==='function'){g.render=function(){const out=baseRender();requestAnimationFrame(renderGuidance);return out};requestAnimationFrame(renderGuidance)}
})();
