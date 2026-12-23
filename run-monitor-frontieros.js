// P5.3.1 — Native FrontierOS Run Monitor with NPC → Mail incident journeys
(function(){
  'use strict';
  const VIEWS=['overview','metrics','profiler','data','checkpoints','evidence','decision'];
  const ui={view:'overview',incidentId:null,returnThreadId:null,returnFolder:null,busyEmployeeId:null,error:null,review:null,scale:{guess:null,mult:1}};
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function live(){try{return typeof state!=='undefined'?state:{} }catch(e){return{}}}
  function defs(){try{return typeof INCIDENTS!=='undefined'?INCIDENTS:[]}catch(e){return[]}}
  function cases(){try{return typeof WORKSTATION_CASES!=='undefined'?WORKSTATION_CASES:{} }catch(e){return{}}}
  function currentId(){const s=live();return ui.incidentId||s.selectedIncident||s.activeRun?.incident||null}
  function inc(){return defs().find(x=>x.id===currentId())||null}
  function wc(){return cases()[currentId()]||null}
  function work(){const s=live();return s.workstation&&s.workstation.incidentId===currentId()?s.workstation:null}
  function team(){try{if(typeof ensureNpcTeam==='function')ensureNpcTeam();return Array.isArray(live().npcEmployees)?live().npcEmployees:[]}catch(error){return[]}}
  function ensureIncident(id){
    if(!id)return false;
    const s=live();
    if(s.selectedIncident!==id||!s.workstation||s.workstation.incidentId!==id){
      s.selectedIncident=id;
      if(typeof newWorkstation==='function')s.workstation=newWorkstation(id);
      else if(typeof openIncident==='function'){
        try{openIncident(id)}catch(error){window.frontierEmitEvent?.('run-monitor.legacy-render.error',{operation:'incident-open',error:String(error?.message||error),committed:s.selectedIncident===id},{source:'run-monitor-frontieros',severity:'warn'});}
      }
      if(s.npcTeam?.advice?.incidentId&&s.npcTeam.advice.incidentId!==id)s.npcTeam.advice=null;
      if(typeof save==='function')save();
    }
    ui.incidentId=id;
    return true;
  }
  function toolStatus(key){const w=work();return w?.investigated?.includes(key)?'complete':'ready'}
  function header(){const s=live(),i=inc(),w=work();const run=s.activeRun;return `<header class="rm-head"><div><div class="rm-kicker">RUN MONITOR · ${esc(i?.role||'ENGINEERING')}</div><h1>${esc(i?.title||run?.name||'Training operations')}</h1><p>${esc(i?.brief||wc()?.summary||'Monitor training health, investigate failures, and make production decisions.')}</p></div><div class="rm-status"><strong>${i?'INCIDENT':'RUN'}</strong><span>${esc(run?.name||'No active run')}</span><small>${w?`${w.minutes}m · ${w.computeSpent} H100h`:`${Math.round(run?.progress||0)}% complete`}</small></div></header>`}
  function nav(){return `<nav class="rm-nav" aria-label="Run Monitor views">${VIEWS.map(v=>`<button type="button" data-rm-view="${v}" class="${ui.view===v?'is-active':''}">${v[0].toUpperCase()+v.slice(1)}</button>`).join('')}</nav>`}
  function returnBar(){if(!ui.returnThreadId)return'';return `<aside class="rm-return-mail"><div><span>LINKED ADVICE</span><strong>This run was opened from Frontier Mail.</strong></div><button type="button" data-rm-return-mail="${esc(ui.returnThreadId)}">← Back to advice</button></aside>`}
  // Run control: launch the next run and advance it from the phone and desktop app,
  // through the same owners as the classic screen (launchTier / advanceRun).
  function tierRows(){
    const s=live(),tiers=typeof MODEL_TIERS!=='undefined'?MODEL_TIERS:[];
    return tiers.map(t=>{let p=null;try{p=typeof trainingPhysics==='function'?trainingPhysics(t):null}catch(e){}
      const unlocked=typeof tierAvailable==='function'?!!tierAvailable(t):false,hours=Math.round(p?.gpuHours||0),cash=Number(s.cashM??0),compute=Number(s.compute??0);
      const reason=!unlocked?`Needs infrastructure ${t.minInfra}${t.requires?` and ${t.requires}`:''}`:cash<t.costM?`Needs $${t.costM}M cash`:compute<hours?`Needs ${hours.toLocaleString('en-US')} H100h`:'';
      return {t,hours,tokensB:Math.round((p?.tokens||0)/1e9),reason}});
  }
  // The last finished run, explained. The capability index is the simulation's own formula
  // (frontier-lab.js completeRun), shown term by term so the player can see why size pays
  // by its logarithm. A pure read over state.models.
  const CAP={base:42,perDecade:18,perTech:1.5};
  function capabilityParts(paramsB,techCount){const scale=Math.log10((Number(paramsB)||0)+1)*CAP.perDecade,research=(Number(techCount)||0)*CAP.perTech;return {base:CAP.base,scale,research,total:Math.round(CAP.base+scale+research)}}
  function fmtParams(b){b=Number(b)||0;return b>=1?`${+b.toFixed(1)}B`:`${Math.round(b*1000)}M`}
  function runReport(){
    const s=live(),models=Array.isArray(s.models)?s.models:[],m=models.at(-1);if(!m)return null;const prev=models.length>1?models.at(-2):null;
    let parts=Number.isFinite(m.techCount)?capabilityParts(m.paramsB,m.techCount):null;if(parts&&parts.total!==m.score)parts=null;
    const tokensPerParam=Number(m.paramsB)>0&&Number(m.tokensB)>0?m.tokensB/m.paramsB:null;
    return {name:m.name||'Your model',tier:m.tier||null,day:Number(m.day)||null,score:Number(m.score)||0,paramsB:Number(m.paramsB)||0,tokensB:Number(m.tokensB)||0,tokensPerParam,incidents:Number(m.incidents)||0,
      earned:m.earned?{reputation:Number(m.earned.reputation)||0,research:Number(m.earned.research)||0,cashM:Number(m.earned.cashM)||0}:null,
      parts:parts?{base:parts.base,scale:+parts.scale.toFixed(1),research:+parts.research.toFixed(1),techCount:m.techCount}:null,
      previous:prev?{name:prev.name||'the last model',score:Number(prev.score)||0}:null,delta:prev?(Number(m.score)||0)-(Number(prev.score)||0):null};
  }
  function runReportHtml(){
    const x=runReport();if(!x)return '';
    const cash=x.earned?(x.earned.cashM>=1?`$${x.earned.cashM.toFixed(1)}M`:`$${Math.round(x.earned.cashM*1000)}K`):'';
    return `<section class="rm-result" data-rm-result="${esc(x.name)}" aria-label="Last run result"><header><span>LAST RUN${x.day?` · DAY ${x.day}`:''}</span><strong>${esc(x.name)} finished at capability index ${x.score}</strong></header>`+
      `<p class="rm-result-delta">${x.previous?`${x.delta>=0?'+':'−'}${Math.abs(x.delta)} on ${esc(x.previous.name)} (${x.previous.score}).`:'Your first finished model.'}</p>`+
      (x.parts?`<dl class="rm-result-parts"><div><dt>Base</dt><dd>${x.parts.base}</dd></div><div><dt>Size, ${esc(fmtParams(x.paramsB))}</dt><dd>+${x.parts.scale}</dd></div><div><dt>Research, ${x.parts.techCount} upgrade${x.parts.techCount===1?'':'s'}</dt><dd>+${x.parts.research}</dd></div></dl>`+
        `<p class="rm-result-why">Size counts by its logarithm here: each 10× in parameters adds about ${CAP.perDecade} points. Scaling studies find loss falls as a power law in model size and data, so each 10× buys a similar step, not 10× the capability.</p>`:'')+
      (x.tokensPerParam?`<p class="rm-result-tokens">Trained on ${+x.tokensB.toFixed(1)}B tokens, about ${Math.round(x.tokensPerParam)} per parameter. Compute-optimal training (Hoffmann et al., 2022) lands near 20.</p>`:'')+
      (x.earned?`<p class="rm-result-earned">Earned ${x.earned.reputation} reputation, ${x.earned.research} research and ${cash} back.${x.incidents?` ${x.incidents} incident${x.incidents===1?'':'s'} along the way.`:''}</p>`:'')+
      (window.frontierTrackMomentHtml?.('model')||'')+storyHtml(x.name)+lineageHtml()+`<small>Simulated: the index is this game's formula, not a benchmark.</small></section>`;
  }
  // Scaling-law planner. Predict first, then explore: for a compute budget C ≈ 6·N·D, the
  // compute-optimal split keeps about 20 tokens per parameter (Hoffmann et al., 2022), so
  // N and D each grow with √C. Pure UI state; nothing here changes the lab.
  const SCALE_MULTS=[1,4,16,64],SCALE_OPTIONS=[['params','4× bigger model, same data'],['both','2× bigger model, 2× the data'],['data','Same model, 4× the data']];
  const SUP='⁰¹²³⁴⁵⁶⁷⁸⁹';
  function sup(n){return String(n).split('').map(c=>c==='-'?'⁻':SUP[Number(c)]).join('')}
  function fmtFlops(c){const e=Math.floor(Math.log10(c)),m=c/10**e;return `${m.toFixed(1)}×10${sup(e)}`}
  function scalePlan(mult){
    const tiers=typeof MODEL_TIERS!=='undefined'?MODEL_TIERS:[],t0=tiers[0];if(!t0)return null;const m=SCALE_MULTS.includes(Number(mult))?Number(mult):1;
    const c=6*t0.paramsB*1e9*t0.tokensB*1e9*m,n=Math.sqrt(c/120),d=20*n,nB=n/1e9,dB=d/1e9;
    const near=tiers.map(t=>({t,gap:Math.abs(Math.log10(t.paramsB/nB))})).sort((a,b)=>a.gap-b.gap)[0].t;
    return {mult:m,flops:c,paramsB:nB,tokensB:dB,index:capabilityParts(nB,0).total,nearest:{id:near.id,name:near.name,paramsB:near.paramsB,tokensB:near.tokensB,tokensPerParam:near.tokensB/near.paramsB},base:{name:t0.name,tokensPerParam:t0.tokensB/t0.paramsB}};
  }
  function scaleHtml(){
    const g=ui.scale.guess,p=scalePlan(ui.scale.mult);if(!p)return '';
    const q=`<p class="rm-scale-q">Your compute budget grows 4×. To stay compute-optimal, how should the run change?</p><div class="rm-scale-opts" role="group" aria-label="Your prediction"${g?' data-fl-answered':''}>${SCALE_OPTIONS.map(([id,label])=>`<button type="button" class="rm-scale-opt${g===id?' is-picked':''}${g&&id==='both'?' is-right':''}" data-rm-scale-guess="${id}" aria-pressed="${g===id}" ${g?'disabled':''}>${esc(label)}</button>`).join('')}</div>`;
    if(!g)return `<section class="rm-scale" data-rm-scale="ask" aria-label="Scaling laws"><header><span>SCALING LAWS · PREDICT FIRST</span><strong>Spend the next 4× of compute well</strong></header>${q}<small>Answer to open the planner. There is no penalty for a wrong guess.</small></section>`;
    const right=g==='both';
    const fb=`<p class="rm-scale-fb" data-rm-scale-result="${right?'right':'wrong'}"><b>${right?'Right.':'Not quite.'}</b> Training compute is about 6 × parameters × tokens. At the compute-optimal split the tokens stay near 20 per parameter, so both grow with the square root of compute: 4× compute means about 2× parameters and 2× tokens.${right?'':g==='params'?' A 4× model on the same data is undertrained, which is what the Chinchilla study found in earlier large models.':' The same model on 4× the data keeps improving, but more slowly than a bigger model would for the same compute.'}</p>`;
    const plan=`<div class="rm-scale-mults" role="group" aria-label="Compute budget">${SCALE_MULTS.map(m=>`<button type="button" class="rm-scale-mult${p.mult===m?' is-picked':''}" data-rm-scale-mult="${m}" aria-pressed="${p.mult===m}">${m}×</button>`).join('')}</div>`+
      `<dl class="rm-scale-plan" data-rm-scale-plan="${p.mult}"><div><dt>Compute</dt><dd>${fmtFlops(p.flops)} FLOPs</dd></div><div><dt>Optimal size</dt><dd>${esc(fmtParams(p.paramsB))} parameters</dd></div><div><dt>Optimal data</dt><dd>${+p.tokensB.toFixed(1)}B tokens</dd></div><div><dt>Index here</dt><dd>≈ ${p.index}</dd></div></dl>`+
      `<p class="rm-scale-near">Closest run you can name: ${esc(p.nearest.name)} on ${p.nearest.tokensB}B tokens, about ${Math.round(p.nearest.tokensPerParam)} per parameter.</p>`;
    return `<section class="rm-scale" data-rm-scale="plan" aria-label="Scaling laws"><header><span>SCALING LAWS · PLANNER</span><strong>Spend the next 4× of compute well</strong></header>${q}${fb}<p class="rm-scale-lead">Budgets are multiples of the ${esc(p.base.name)} run's compute. Pick one to see the compute-optimal model.</p>${plan}<small>Rule of thumb from Hoffmann et al. (2022). Real labs often train smaller models on more data because serving is cheaper. The index assumes no research upgrades.</small></section>`;
  }
  // How the run went: every incident of the last finished run, in order, with what you did
  // and a word from the teammate who owns that area. Built only from runHistory and the
  // evidence ledger, so the story is what actually happened. A pure read.
  function teammateFor(inc){
    const s=live(),pool=Array.isArray(s.npcEmployees)&&s.npcEmployees.length?s.npcEmployees:(typeof NPC_TEMPLATES!=='undefined'?NPC_TEMPLATES:[]);if(!pool.length)return null;
    const d=typeof incidentDomain==='function'?incidentDomain(inc):'training';
    return [...pool].filter(e=>e&&e.name&&e.skills).sort((a,b)=>(b.skills[d]||0)-(a.skills[d]||0))[0]||null;
  }
  function storyLine(ev){
    if(!ev)return 'We fixed it. Next time, say your hypothesis before you act so we can learn from it.';
    if(ev.falseMoves)return `${ev.falseMoves===1?'The first fix missed the cause and cost us a day.':`${ev.falseMoves} fixes missed the cause and cost us ${ev.falseMoves} days.`} Test the hypothesis before you change production.`;
    if(!ev.correctHypothesis)return 'The fix held, but the hypothesis named a different cause. Read the debrief once more before the next one.';
    if(ev.hints)return `You took ${ev.hints===1?'a hint':`${ev.hints} hints`} early instead of guessing. That is cheaper than a wrong fix.`;
    return 'You named the cause before you changed anything. I would run it the same way.';
  }
  function runStory(name){
    const s=live(),hist=(Array.isArray(s.runHistory)?s.runHistory:[]).filter(h=>h&&h.run===name),ledger=Array.isArray(s.learningEvidence)?s.learningEvidence:[];
    return hist.map(h=>{
      const inc=defs().find(i=>i.id===h.incident)||null,ev=[...ledger].reverse().find(e=>e&&e.kind==='application'&&e.incident===h.incident&&Number(e.day)===Number(h.day))||null,mate=inc?teammateFor(inc):null;
      return {incident:h.incident,title:inc?inc.title:String(h.incident||'Incident'),term:inc?inc.term:null,day:Number(h.day)||null,grade:h.grade||null,tools:Array.isArray(h.tools)?h.tools.length:0,minutes:Number(h.minutes)||0,
        how:ev?(ev.independent?'on-your-own':'with-help'):'unrecorded',hints:ev?Number(ev.hints)||0:0,falseMoves:ev?Number(ev.falseMoves)||0:0,correctHypothesis:ev?!!ev.correctHypothesis:null,
        teammate:mate?{id:mate.id,name:mate.name,role:mate.role||''}:null,says:mate?storyLine(ev):null};
    });
  }
  function storyHtml(name){
    const rows=runStory(name);if(!rows.length)return '';
    return `<div class="rm-story" data-rm-story aria-label="How the run went"><span class="rm-story-kicker">HOW THE RUN WENT</span><p class="rm-story-sum" data-rm-story-sum>${rows.length} incident${rows.length===1?'':'s'}, ${rows.filter(x=>x.how==='on-your-own').length} solved on your own.</p>${rows.map(x=>{
      const facts=[x.grade?`Grade ${x.grade}`:'',x.tools?`${x.tools} tool${x.tools===1?'':'s'} checked`:'',x.minutes?`${x.minutes} min`:''].filter(Boolean).join(' · ');
      const how=x.how==='on-your-own'?'Solved on your own.':x.how==='with-help'?`Solved with help: ${[x.correctHypothesis===false?'the hypothesis missed the cause':'',x.hints?`${x.hints} hint${x.hints===1?'':'s'}`:'',x.falseMoves?`${x.falseMoves} rejected fix${x.falseMoves===1?'':'es'}`:''].filter(Boolean).join(', ')}.`:'';
      return `<article class="rm-story-row is-${x.how}" data-rm-story-row="${esc(x.incident)}"><b>${x.day?`Day ${x.day} · `:''}${esc(x.title)}</b>${facts?`<span>${esc(facts)}</span>`:''}${how?`<p>${esc(how)}</p>`:''}${x.teammate?`<q data-rm-story-voice="${esc(x.teammate.id)}"><cite>${esc(x.teammate.name.split(' ')[0])}, ${esc(x.teammate.role)}</cite>${esc(x.says)}</q>`:''}</article>`}).join('')}</div>`;
  }
  // Your models so far: every finished model's index side by side (the last eight), so the
  // payoff of size and research shows as a line you are building. A pure read over state.models.
  function lineage(){
    const ms=(Array.isArray(live().models)?live().models:[]).map((m,i)=>({i,name:m.name||`Model ${i+1}`,tier:m.tier||'',day:Number(m.day)||null,score:Number(m.score)||0}));if(ms.length<2)return null;
    const best=ms.reduce((a,b)=>b.score>=a.score?b:a),shown=ms.slice(-8),lo=Math.min(...shown.map(m=>m.score))-2,hi=Math.max(...shown.map(m=>m.score));
    return {count:ms.length,best:{name:best.name,score:best.score},rows:shown.map(m=>({...m,isBest:m.i===best.i,isLast:m.i===ms.length-1,pct:Math.round(100*(m.score-lo)/Math.max(1,hi-lo))}))};
  }
  function lineageHtml(){
    const x=lineage();if(!x)return '';
    return `<div class="rm-lineage" data-rm-lineage="${x.count}" aria-label="Your models so far"><span class="rm-story-kicker">YOUR MODELS SO FAR</span><p class="rm-lineage-sum">${x.count} finished. Best: ${esc(x.best.name)} at ${x.best.score}.${x.count>8?' Showing the last eight.':''}</p><ol>${x.rows.map(m=>`<li class="${m.isBest?'is-best':''}${m.isLast?' is-last':''}" data-rm-lineage-row="${esc(m.name)}"><span class="rm-lineage-name">${esc(m.name)}<small>${esc(m.tier)}${m.day?` · day ${m.day}`:''}</small></span><span class="rm-lineage-bar" aria-hidden="true"><i style="width:${Math.max(4,m.pct)}%"></i></span><b>${m.score}</b></li>`).join('')}</ol></div>`;
  }
  function runControl(){
    const s=live(),r=s.activeRun;
    if(r){const pct=Math.max(0,Math.min(100,Math.round(r.progress||0)));
      return `<section class="rm-runctl" data-rm-runctl="active" aria-label="Run control"><header><span>RUN CONTROL</span><strong>${esc(r.name)} · ${esc(r.phase||'')}</strong></header><div class="rm-runctl-bar" role="progressbar" aria-label="Run progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div><p>${pct}% complete · loss ${Number(r.loss||0).toFixed(3)}. Each advance moves the run forward and spends simulated days. An incident can page you mid-run, and then the run waits for your diagnosis.</p>${typeof window.runCallHtml==='function'?window.runCallHtml(r):''}${r.call?'':'<button type="button" class="rm-runctl-go" data-rm-advance>Advance training</button>'}</section>`}
    const rows=tierRows(),last=Array.isArray(s.models)&&s.models.length?s.models[s.models.length-1]:null,tech=Array.isArray(s.tech)?s.tech.length:0;
    const proj=t=>{const p=capabilityParts(t.paramsB,tech).total,d=last?p-(Number(last.score)||0):null;return `<em class="rm-tier-proj" data-rm-proj="${p}">Index ≈ ${p}${d==null?'':` (${d>=0?'+':'−'}${Math.abs(d)})`}</em>`};
    return `${runReportHtml()}<section class="rm-runctl" data-rm-runctl="idle" aria-label="Run control"><header><span>RUN CONTROL</span><strong>Choose the next run</strong></header><p>Start small enough to learn. Bigger runs need infrastructure and research, not just money. Each run shows the capability index it would reach with your research today.</p><div class="rm-tiers">${rows.map(x=>`<button type="button" class="rm-tier" data-rm-launch="${esc(x.t.id)}" ${x.reason?'disabled':''}><b>${esc(x.t.name)}</b><span>${esc(x.tokensB)}B tokens · ${esc(x.hours.toLocaleString('en-US'))} H100h</span>${proj(x.t)}<small>${x.reason?esc(x.reason):`$${esc(x.t.costM)}M launch budget`}</small></button>`).join('')}</div></section>`+scaleHtml();
  }
  function overview(){const s=live(),i=inc(),c=wc(),w=work(),r=s.activeRun;return `<section class="rm-view rm-overview"><div class="rm-grid"><article><span>Run</span><strong>${esc(r?.name||'—')}</strong><small>${esc(r?.phase||'idle')}</small></article><article><span>Progress</span><strong>${Math.round(r?.progress||0)}%</strong><small>loss ${Number(r?.loss||0).toFixed(3)}</small></article><article><span>Incident</span><strong>${esc(i?.term||'CLEAR')}</strong><small>${esc(i?.role||'No active page')}</small></article><article><span>Investigation</span><strong>${w?.investigated?.length||0}</strong><small>${w?.evidence?.length||0} evidence records</small></article></div>${r?.incident?'':runControl()}${i?'':(window.frontierFocusHtml?.()||'')}${i?`<div class="rm-callout"><b>What happened</b><p>${esc(c?.summary||i.brief)}</p><div class="rm-next"><button data-rm-view="metrics">Inspect metrics</button><button data-rm-view="data">Inspect data</button><button data-rm-view="decision">Decision workspace</button></div></div>${window.frontierConceptHtml?.(window.frontierConceptForIncident?.(i.id),{context:'Read before you act: the decision workspace rewards evidence, not guesses.'})||''}${window.frontierMasteryEvidenceHtml?.(i.term)||''}`:`<div class="rm-empty"><strong>No incident active</strong><p>Advance the current run or open Pager when an engineering incident arrives.</p></div>${window.frontierReviewHtml?.(ui.review)||''}`}</section>`}
  function toolCard(key,label,desc){const c=wc(),w=work(),spec=c?.tools?.[key],done=w?.investigated?.includes(key);if(!spec)return'';const evidence=(w?.evidence||[]).filter(e=>e.tool===key);return `<article class="rm-tool ${done?'is-complete':''}"><header><div><span>${esc(label)}</span><strong>${esc(spec.title)}</strong></div><em>${done?'DONE':`${spec.minutes}m · ${spec.cost} H100h`}</em></header><p>${esc(desc)}</p>${done?`<ul>${evidence.map(e=>`<li class="${e.signal?'is-signal':''}">${esc(e.text)}</li>`).join('')}</ul>`:`<button type="button" data-rm-inspect="${key}">Run inspection</button>`}</article>`}
  function metrics(){return `<section class="rm-view"><div class="rm-section-head"><h2>Metrics</h2><p>Start with symptoms and time correlation before changing production state.</p></div>${toolCard('metrics','PRIMARY','Loss, utilization, latency, and benchmark signals.')}${toolCard('config','CONFIG','Verify schedules and configuration discontinuities.')}</section>`}
  function profiler(){return `<section class="rm-view"><div class="rm-section-head"><h2>Profiler</h2><p>Separate compute, distributed, and hardware bottlenecks.</p></div><div class="rm-tool-grid">${toolCard('profiler','TRACE','Kernel, queue, activation, and pipeline timing.')}${toolCard('gpu','FLEET','Worker health, clocks, utilization, and hardware signals.')}${toolCard('nccl','FABRIC','Collective and interconnect behavior.')}</div></section>`}
  // P5.4.1: route-scoped reference investigation, owned by the existing
  // workstation. No second incident/evidence store or mutation on navigation.
  const INVESTIGATION_VIEWS=['overview','provenance','mixture','dedup','tokenizer','experiments'];
  const MAIL_FOLDERS=['inbox','needs-decision','unread','starred','archive'];
  function investigationContext(){
    const s=live(),run=s.activeRun,w=work();
    if(currentId()!=='contam'||run?.incident!=='contam'||!w||w.resolved||!w.investigated?.includes('data')||!Number.isFinite(run.startedDay))return null;
    const record=(s.organization?.incidents||[]).find(x=>x.incidentType==='contam'&&x.status==='open');
    if(!record?.id||!run.name)return null;
    return {v:1,incidentId:'contam',recordId:String(record.id),runName:String(run.name),startedDay:run.startedDay,returnThreadId:ui.returnThreadId||null,returnFolder:ui.returnFolder||null,dataSource:'code',dataView:'provenance'};
  }
  function investigationShape(c){
    return !!(c&&c.v===1&&c.incidentId==='contam'&&typeof c.recordId==='string'&&c.recordId.length>0&&c.recordId.length<=256&&typeof c.runName==='string'&&c.runName.length>0&&c.runName.length<=256&&Number.isFinite(c.startedDay)&&(c.returnThreadId===null||(typeof c.returnThreadId==='string'&&c.returnThreadId.length>0&&c.returnThreadId.length<=256))&&(c.returnFolder===null||(c.returnThreadId&&MAIL_FOLDERS.includes(c.returnFolder)))&&['web','code','books','academic','multilingual','synthetic'].includes(c.dataSource)&&INVESTIGATION_VIEWS.includes(c.dataView));
  }
  function investigationStatus(c){
    const s=live(),run=s.activeRun,w=s.workstation;
    if(!investigationShape(c))return {available:false,reason:'invalid-context',evidence:[]};
    if(!run||run.name!==c.runName||run.startedDay!==c.startedDay||run.incident!==c.incidentId)return {available:false,reason:'run-changed',evidence:[]};
    const record=(s.organization?.incidents||[]).find(x=>String(x.id)===c.recordId&&x.incidentType===c.incidentId&&x.status==='open');
    if(!record||s.selectedIncident!==c.incidentId||w?.incidentId!==c.incidentId||w.resolved||!w.investigated?.includes('data'))return {available:false,reason:'incident-unavailable',evidence:[]};
    return {available:true,reason:null,evidence:(w.evidence||[]).filter(e=>['data','metrics'].includes(e.tool)).map(e=>({tool:e.tool,title:e.title,text:e.text}))};
  }
  function investigationSplit(detail){
    const value=String(detail||''),mark='/investigation/',at=value.indexOf(mark);
    if(at<0)return {base:value,context:null};
    const raw=value.slice(at+mark.length);let context={invalid:true};
    try{if(raw.length<=8192){const c=JSON.parse(decodeURIComponent(raw));if(investigationShape(c))context={v:1,incidentId:c.incidentId,recordId:c.recordId,runName:c.runName,startedDay:c.startedDay,returnThreadId:c.returnThreadId,returnFolder:c.returnFolder,dataSource:c.dataSource,dataView:c.dataView}}}catch{}
    return {base:value.slice(0,at),context};
  }
  function investigationDetail(base,c){return base+'/investigation/'+encodeURIComponent(JSON.stringify(c))}
  function dataDetail(c){return investigationDetail('source/'+c.dataSource+'/'+c.dataView,c)}
  function runDetail(c){const bits=[c.incidentId,'data'];if(c.returnThreadId){bits.push('return',c.returnThreadId);if(c.returnFolder)bits.push('from',c.returnFolder)}return bits.map(encodeURIComponent).join('/')}
  async function investigationNavigate(target,detail,c){
    const status=investigationStatus(c);
    if(!status.available){window.frontierEmitEvent?.('investigation.link.blocked',{target,reason:status.reason},{source:'run-monitor-frontieros',severity:'warn'});return {ok:false,status:'unavailable'}}
    const result=await window.frontierOsNavigate?.(target,{detail,source:'incident-data-eval-investigation'});
    window.frontierEmitEvent?.('investigation.link.opened',{target,incidentId:c.incidentId,recordId:c.recordId,ok:!!result?.ok},{source:'run-monitor-frontieros'});
    return result;
  }
  window.frontierInvestigation=Object.freeze({split:investigationSplit,status:investigationStatus,detail:investigationDetail,dataDetail,runDetail,navigate:investigationNavigate});
  function investigationLink(){const c=investigationContext();return c?'<div class="rm-callout"><b>Cross-check the evidence</b><p>Compare observed provenance findings with the Data Explorer reference catalog and EvalBench trust thresholds.</p><div class="rm-next"><button type="button" data-rm-open-data>Open Data Explorer</button></div></div>':''}
  function data(){return `<section class="rm-view"><div class="rm-section-head"><h2>Data</h2><p>Inspect the input, provenance, traffic shape, or replay path that coincides with the event.</p></div>${toolCard('data','DATA PIPELINE','Shard, example, provenance, and replay evidence.')}${investigationLink()}</section>`}
  function checkpoints(){return `<section class="rm-view"><div class="rm-section-head"><h2>Checkpoints</h2><p>Verify recovery points and distinguish persistent model behavior from transient runtime failure.</p></div>${toolCard('checkpoint','RECOVERY','Checkpoint integrity, replay, and comparison.')}</section>`}
  function evidence(){const w=work();const rows=w?.evidence||[];return `<section class="rm-view"><div class="rm-section-head"><h2>Evidence</h2><p>Everything you have actually observed. Signals are highlighted; assumptions are not evidence.</p></div><div class="rm-evidence">${rows.length?rows.map((e,n)=>`<article class="${e.signal?'is-signal':''}"><span>#${n+1} · ${esc(e.title)}</span><p>${esc(e.text)}</p></article>`).join(''):'<div class="rm-empty"><strong>No evidence collected</strong><p>Run an inspection from Metrics, Profiler, Data, or Checkpoints.</p></div>'}</div></section>`}
  function decision(){const i=inc(),c=wc(),w=work();if(!i||!c||!w)return `<section class="rm-view"><div class="rm-empty"><strong>No active decision</strong><p>Open an incident from Pager.</p></div></section>`;
    // Phase 6 L03: commit a hypothesis before acting, keep each action's reasoning hidden until
    // the decision is made, then debrief the consequence and offer an optional transfer check.
    const committed=!!w.hypothesis,sure=!!w.confidence,locked=w.resolved||!committed||!sure;
    const conf=window.frontierConfidenceLabels||{guess:'Guessing',likely:'Fairly sure',sure:'Certain'};
    const rejected=!w.resolved&&w.falseMoves?String([...(w.terminalOutput||[])].reverse().find(x=>String(x).startsWith('ACTION REJECTED: '))||'').replace('ACTION REJECTED: ',''):'';
    const hypLabel=id=>(c.hypotheses.find(h=>h[0]===id)||[])[1]||id;
    const concept=window.frontierConceptForIncident?.(i.id);
    const d=w.debrief;
    const debrief=d?`<div class="rm-debrief"><strong>Diagnosis ${esc(d.grade)}</strong><p>${esc(d.why)}</p>
<ul class="rm-debrief-facts"><li><b>Your hypothesis</b> ${esc(hypLabel(w.hypothesis))} · ${d.correctHypothesis?'matched the cause':`the cause was ${esc(hypLabel(c.correctHypothesis))}`}</li><li><b>What it cost</b> ${esc(d.tools)} inspections · ${esc(d.minutes)} diagnostic min · ${esc(d.compute||0)} H100h · ${esc(d.falseMoves)} rejected ${d.falseMoves===1?'action':'actions'} · ${esc(d.hints)} ${d.hints===1?'hint':'hints'}</li></ul>
<details class="rm-why-not"><summary>Why the other actions fail</summary><ul>${i.choices.filter(ch=>!ch[3]).map(ch=>`<li><b>${esc(ch[1])}</b> ${esc(ch[2])}</li>`).join('')}</ul></details>
${window.frontierCalibrationHtml?.([...(live().learningEvidence||[])].reverse().find(e=>e&&e.incident===i.id))||''}
${window.frontierMasteryEvidenceHtml?.(i.term,{latest:true})||''}
${window.frontierTrackMomentHtml?.('concept',i.term)||''}
${window.frontierCheckHtml?.(concept,{context:'Same concept, new situation. Your answer is not graded or saved.'})||''}
<button data-rm-close>Return to Run Monitor</button></div>`:'';
    return `<section class="rm-view"><div class="rm-section-head"><h2>Decision</h2><p>Commit a causal hypothesis, say how sure you are, then choose the production action supported by your evidence. Each action's reasoning is revealed after you decide.</p></div><div class="rm-decision-grid"${w.resolved?' data-fl-answered':''}><div><h3>1 · Hypothesis</h3>${c.hypotheses.map(h=>`<button class="rm-choice ${w.hypothesis===h[0]?'is-selected':''}" data-rm-hypothesis="${esc(h[0])}" aria-pressed="${w.hypothesis===h[0]}" ${w.resolved?'disabled':''}>${esc(h[1])}</button>`).join('')}</div><div><h3>2 · How sure are you?</h3>${committed||w.resolved?`<div class="rm-confidence" role="group" aria-label="How sure are you that this is the cause?">${Object.entries(conf).map(([k,v])=>`<button class="rm-choice ${w.confidence===k?'is-selected':''}" data-rm-confidence="${esc(k)}" aria-pressed="${w.confidence===k}" ${w.resolved?'disabled':''}>${esc(v)}</button>`).join('')}</div><p class="rm-note">Say it before you act. The debrief compares it with what happened.</p>`:'<p class="rm-note">After your hypothesis.</p>'}</div><div><h3>3 · Production action</h3>${w.resolved?'':!committed?'<p class="rm-gate">Commit a hypothesis first. Acting without one is guessing.</p>':!sure?'<p class="rm-gate">Say how sure you are first, so the debrief can check your confidence.</p>':''}${rejected?`<p class="rm-rejected" role="status"><b>Last action rejected</b> ${esc(rejected)} It cost a day and 1% run progress.</p>`:''}${i.choices.map(ch=>`<button class="rm-choice" data-rm-action="${esc(ch[0])}" ${locked?'disabled':''}><b>${esc(ch[1])}</b></button>`).join('')}</div></div>${debrief}</section>`}
  function body(){return ({overview,metrics,profiler,data,checkpoints,evidence,decision}[ui.view]||overview)()}
  function teamPanel(){
    const incident=inc(),w=work(),run=live().activeRun,people=team();if(!incident||!w||w.resolved||run?.incident!==incident.id||!people.length)return'';
    const cards=people.map(person=>{let confidence=null;try{if(typeof npcConfidence==='function')confidence=npcConfidence(person,incident)}catch(error){}return `<button type="button" class="rm-team-person" data-rm-ask-npc="${esc(person.id)}" ${ui.busyEmployeeId?'disabled':''}><span class="rm-team-avatar ${esc(person.color||'cyan')}">${esc(person.avatar||person.name?.slice(0,2)||'?')}</span><span><strong>Ask ${esc(person.name?.split(' ')[0]||person.name)}</strong><small>${esc(person.specialty||person.role)}</small></span>${confidence==null?'':`<em>${confidence}%</em>`}</button>`}).join('');
    return `<section class="rm-team" aria-labelledby="rm-team-title"><header><div><span>ASK TEAM</span><h2 id="rm-team-title">Request a second opinion</h2><p>Advice uses the canonical employee model, lands in persistent Mail, and stays linked to this run.</p></div><b>${people.length} available</b></header>${ui.error?`<div class="rm-team-error" role="alert">${esc(ui.error)}</div>`:''}<div class="rm-team-grid">${cards}</div></section>`;
  }
  function render(){const app=document.getElementById('app');if(!app)return false;app.innerHTML=`<main class="run-monitor-app" data-frontieros-native-app="training">${returnBar()}${header()}${nav()}${body()}${teamPanel()}</main>`;app.querySelector('.run-monitor-app')?.addEventListener('click',onClick);window.frontierEmitEvent?.('run-monitor.rendered',{incidentId:currentId(),view:ui.view,returnThreadId:ui.returnThreadId,returnFolder:ui.returnFolder,investigated:work()?.investigated?.length||0,evidence:work()?.evidence?.length||0,resolved:!!work()?.resolved,debriefGrade:work()?.debrief?.grade||null},{source:'run-monitor-frontieros'});return true}
  function commitMutation(operation,fn,committed){
    let failure=null;
    try{fn()}
    catch(error){failure=error}
    const didCommit=!!committed();
    if(failure)window.frontierEmitEvent?.('run-monitor.legacy-render.error',{operation,error:String(failure?.message||failure),committed:didCommit,incidentId:currentId(),view:ui.view},{source:'run-monitor-frontieros',severity:didCommit?'warn':'error'});
    render();
    if(failure&&!didCommit)throw failure;
    return didCommit;
  }
  async function onClick(event){
    const returnMail=event.target.closest('[data-rm-return-mail]');if(returnMail){await window.frontierOsNavigate?.(`frontieros://mail/thread/${encodeURIComponent(returnMail.dataset.rmReturnMail)}${ui.returnFolder?'/from/'+encodeURIComponent(ui.returnFolder):''}`,{source:'run-monitor-return-to-advice'});return}
    if(event.target.closest('[data-rm-open-data]')){const c=investigationContext();if(c)await investigationNavigate('data',dataDetail(c),c);else render();return}
    const ask=event.target.closest('[data-rm-ask-npc]');if(ask){await askTeam(ask.dataset.rmAskNpc);return}
    const lt=event.target.closest('[data-rm-launch]');if(lt&&!lt.disabled){const id=lt.dataset.rmLaunch;const ok=commitMutation(`launch:${id}`,()=>{if(typeof launchTier==='function')launchTier(id)},()=>!!live().activeRun);window.frontierEmitEvent?.('run-monitor.run.launched',{tier:id,ok,run:live().activeRun?.name||null},{source:'run-monitor-frontieros'});return}
    if(event.target.closest('[data-rm-advance]')){const r0=live().activeRun;if(!r0)return;const b={name:r0.name,progress:r0.progress,incident:r0.incident};const ok=commitMutation('advance',()=>{if(typeof advanceRun==='function')advanceRun()},()=>{const r1=live().activeRun;return !r1||r1.name!==b.name||r1.progress!==b.progress||r1.incident!==b.incident});const r1=live().activeRun;window.frontierEmitEvent?.('run-monitor.run.advanced',{ok,run:b.name,progress:r1?.progress??100,incident:r1?.incident||null,completed:!r1||r1.name!==b.name},{source:'run-monitor-frontieros'});return}
    const ro=event.target.closest('[data-fl-review-option]');if(ro&&!ro.disabled){const term=ro.dataset.flReviewTerm,caseId=ro.dataset.flReviewCase,picked=ro.dataset.flReviewOption;let result=null;const ok=commitMutation(`review:${term}`,()=>{if(typeof recordLearningRecall==='function')result=recordLearningRecall(term,caseId,picked);ui.review=result||null},()=>{const e=(live().learningEvidence||[]).at(-1);return !!result&&e?.kind==='recall'&&e.concept===term&&e.caseId===caseId});window.frontierEmitEvent?.('run-monitor.review.answered',{term,caseId,ok,correct:!!result?.correct},{source:'run-monitor-frontieros'});return}
    if(event.target.closest('[data-fl-review-next]')){ui.review=null;render();return}
    const sg=event.target.closest('[data-rm-scale-guess]');if(sg&&!sg.disabled&&!ui.scale.guess){ui.scale.guess=sg.dataset.rmScaleGuess;render();window.frontierEmitEvent?.('run-monitor.scaling.answered',{guess:ui.scale.guess,correct:ui.scale.guess==='both'},{source:'run-monitor-frontieros'});return}
    const sm=event.target.closest('[data-rm-scale-mult]');if(sm){ui.scale.mult=Number(sm.dataset.rmScaleMult)||1;render();return}
    const fo=event.target.closest('[data-fl-focus-term]');if(fo){const term=fo.dataset.flFocusTerm||'';const ok=commitMutation(`focus:${term||'none'}`,()=>{if(typeof setLearningFocus==='function')setLearningFocus(term)},()=>(live().learningFocus?.term||'')===term);window.frontierEmitEvent?.('run-monitor.focus.set',{term:term||null,ok},{source:'run-monitor-frontieros'});return}
    const view=event.target.closest('[data-rm-view]');if(view){setView(view.dataset.rmView);return}
    const inspect=event.target.closest('[data-rm-inspect]');if(inspect){const key=inspect.dataset.rmInspect;commitMutation(`inspect:${key}`,()=>{if(typeof inspectWorkstationTool==='function')inspectWorkstationTool(key)},()=>!!work()?.investigated?.includes(key));return}
    const hyp=event.target.closest('[data-rm-hypothesis]');if(hyp){const id=hyp.dataset.rmHypothesis;commitMutation(`hypothesis:${id}`,()=>{if(typeof commitWorkstationHypothesis==='function')commitWorkstationHypothesis(id)},()=>work()?.hypothesis===id);return}
    const cf=event.target.closest('[data-rm-confidence]');if(cf&&!cf.disabled){const level=cf.dataset.rmConfidence;commitMutation(`confidence:${level}`,()=>{if(typeof commitWorkstationConfidence==='function')commitWorkstationConfidence(level)},()=>work()?.confidence===level);window.frontierEmitEvent?.('run-monitor.confidence.committed',{incident:currentId(),level},{source:'run-monitor-frontieros'});return}
    const action=event.target.closest('[data-rm-action]');if(action){const id=action.dataset.rmAction;const beforeFalse=work()?.falseMoves||0;commitMutation(`action:${id}`,()=>{if(typeof executeWorkstationAction==='function')executeWorkstationAction(id)},()=>!!work()?.resolved||(work()?.falseMoves||0)>beforeFalse);return}
    if(event.target.closest('[data-rm-close]')){commitMutation('debrief-close',()=>{if(typeof closeWorkstationDebrief==='function')closeWorkstationDebrief()},()=>!live().workstation&&!live().selectedIncident);ui.incidentId=null;ui.view='overview';render();}
  }
  async function askTeam(employeeId){
    if(ui.busyEmployeeId)return{ok:false,status:'busy'};
    const incidentId=currentId();ui.busyEmployeeId=employeeId;ui.error=null;render();window.frontierEmitEvent?.('run-monitor.team.requested',{employeeId,incidentId,view:ui.view},{source:'run-monitor-frontieros'});
    try{
      const result=await window.frontierDispatchCommand?.('npc.advice.mail.request',{employeeId,incidentId,view:ui.view},{source:'run-monitor-frontieros'});
      if(!result?.ok||!result.threadId)throw new Error(result?.status||'Advice could not be delivered.');
      window.frontierEmitEvent?.('run-monitor.team.delivered',{employeeId,incidentId,view:ui.view,threadId:result.threadId,status:result.status},{source:'run-monitor-frontieros'});
      const navigation=await window.frontierOsNavigate?.(`frontieros://mail/thread/${result.threadId}`,{source:'run-monitor-team-advice'});if(!navigation?.ok)throw new Error(navigation?.status||'Mail could not be opened.');return navigation;
    }catch(error){ui.error=`Advice unavailable: ${String(error?.message||error)}`;window.frontierEmitEvent?.('run-monitor.team.failed',{employeeId,incidentId,view:ui.view,error:String(error?.message||error)},{source:'run-monitor-frontieros',severity:'error'});render();return{ok:false,status:'failed',error:ui.error}}
    finally{ui.busyEmployeeId=null;if(document.querySelector('[data-frontieros-native-app="training"]'))render()}
  }
  function sessionDetail(view=ui.view){const bits=[];const id=currentId();if(id)bits.push(id);if(view)bits.push(view);if(ui.returnThreadId){bits.push('return',ui.returnThreadId);if(ui.returnFolder)bits.push('from',ui.returnFolder)}return bits.map(encodeURIComponent).join('/')}
  function setView(view){if(!VIEWS.includes(view))return false;ui.view=view;const detail=sessionDetail(view);const session=window.frontierOsSessionUpdateCurrentDetail?.('training',detail,{source:'run-monitor-view'});render();window.frontierEmitEvent?.('run-monitor.view.changed',{incidentId:currentId(),view,detail,sessionUpdated:!!session?.ok},{source:'run-monitor-frontieros'});return true}
  function parseDetail(detail){let bits;try{bits=String(detail||'').split('/').filter(Boolean).map(decodeURIComponent)}catch{bits=[]}let id=null,view='overview',returnThreadId=null,returnFolder=null;if(bits[0]&&cases()[bits[0]])id=bits.shift();if(bits[0]&&VIEWS.includes(bits[0]))view=bits.shift();const marker=bits.indexOf('return');if(marker>=0){returnThreadId=bits[marker+1]||null;if(bits[marker+2]==='from')returnFolder=bits[marker+3]||null}return{id,view,returnThreadId,returnFolder}}
  function open(options={}){const detail=typeof options==='string'?options:options.detail;const parsed=parseDetail(detail);const requested=options.incidentId||parsed.id||currentId();if(requested)ensureIncident(requested);ui.view=VIEWS.includes(options.view)?options.view:parsed.view;ui.returnThreadId=options.returnThreadId||parsed.returnThreadId||null;ui.returnFolder=ui.returnThreadId?(options.returnFolder||parsed.returnFolder||null):null;ui.error=null;render();window.frontierEmitEvent?.('run-monitor.opened',{incidentId:currentId(),view:ui.view,returnThreadId:ui.returnThreadId,returnFolder:ui.returnFolder},{source:'run-monitor-frontieros'});return {ok:true,status:'opened',appId:'training',incidentId:currentId(),view:ui.view,returnThreadId:ui.returnThreadId,returnFolder:ui.returnFolder}}
  function snapshot(){const w=work();return {schemaVersion:2,incidentId:currentId(),view:ui.view,returnThreadId:ui.returnThreadId,returnFolder:ui.returnFolder,busyEmployeeId:ui.busyEmployeeId,error:ui.error,team:team().map(person=>({id:person.id,name:person.name,incidentsHelped:person.incidentsHelped,workload:person.workload,trust:person.trust})),views:[...VIEWS],run:live().activeRun?{name:live().activeRun.name,progress:live().activeRun.progress,phase:live().activeRun.phase,incident:live().activeRun.incident}:null,workstation:w?{investigated:[...w.investigated],evidence:w.evidence.length,hypothesis:w.hypothesis,resolved:w.resolved,debrief:w.debrief?{grade:w.debrief.grade,why:w.debrief.why}:null,minutes:w.minutes,computeSpent:w.computeSpent}:null}}
  window.frontierRunMonitorOpen=open;window.frontierRunMonitorSetView=setView;window.frontierRunMonitorAskTeam=askTeam;window.frontierRunMonitorSnapshot=snapshot;window.frontierRunReport=runReport;window.frontierScalePlan=scalePlan;window.frontierRunStory=runStory;window.frontierLineage=lineage;window.frontierCapabilityParts=capabilityParts;
  try{window.frontierRegisterCommand?.('run-monitor.open',payload=>open(payload||{}),{replace:true,source:'run-monitor-frontieros',description:'Open the native FrontierOS Run Monitor',idempotent:true});}catch(e){}
  window.frontierEmitEvent?.('run-monitor.ready',{schemaVersion:2,views:VIEWS,journeys:['npc-advice-mail']},{source:'run-monitor-frontieros'});
})();
// Run checkpoint calls (play-test idea 1): at 35% and 70% a live run stops for one judgment call
// with a visible trade-off. A right call trims the loss and marks the concept seen; the first right
// answer to each call pays one insight. Advance waits until the call is answered.
(function(){
  'use strict';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const CALLS=[
    {id:'spike',term:'SPIKE',title:'Loss spike at the checkpoint',signal:'Train loss jumped about 3× in one step and gradient norm hit 40, then only partly recovered.',
      opts:[['rollback','Roll back to the last checkpoint and skip the batches around the spike',1,'Large runs restart from a checkpoint before the spike and skip the data that triggered it; the PaLM report describes doing exactly this.'],
            ['push','Keep training and let the loss recover on its own',0,'A partial recovery often hides damaged weights, and spikes tend to return. Rolling back is cheaper than finishing a damaged run.'],
            ['raiselr','Raise the learning rate to climb out faster',0,'A higher learning rate makes the next spike more likely, not less.']]},
    {id:'gradnorm',term:'GRAD',title:'Gradient norm creeping up',signal:'Over the last 2,000 steps the global gradient norm has doubled, with more frequent spikes.',
      opts:[['clip','Clip the global gradient norm at 1.0',1,'Global-norm clipping caps the size of any single update, the standard guard in transformer training.'],
            ['nodecay','Turn off weight decay',0,'Weight decay shrinks weights slowly; removing it does nothing to cap one large update.'],
            ['bigbatch','Make the batch ten times larger right now',0,'A sudden 10× batch change shifts the effective learning rate and the run’s dynamics; it is not a quick fix for unstable updates.']]},
    {id:'dupes',term:'DEDUP',title:'Train loss falls, held-out loss does not',signal:'Train loss keeps dropping, held-out loss has been flat for three checkpoints, and one data shard repeats the same pages hundreds of times.',
      opts:[['dedup','Deduplicate the shard and resume from the checkpoint',1,'Repeated pages teach the model to memorize them; deduplicated data gives the same compute more to learn from.'],
            ['longer','Train longer so held-out loss catches up',0,'More epochs over duplicates widen the gap between train and held-out loss.'],
            ['lr','Lower the learning rate',0,'The gap comes from the data, not the step size.']]},
    {id:'contam',term:'CONTAM',title:'A benchmark jumps 15 points',signal:'This checkpoint scores 15 points higher on one benchmark, but held-out loss barely moved.',
      opts:[['overlap','Check the training data for n-gram overlap with the benchmark before reporting',1,'A jump with no matching loss change is the classic sign of test questions leaking into training data. Check overlap first.'],
            ['announce','Announce the result to the board',0,'If the questions leaked, the score measures memorization, and the claim falls apart later.'],
            ['more','Add more data like the benchmark',0,'That makes any leak worse and still does not tell you whether the gain is real.']]},
    {id:'loader',term:'MFU',title:'Throughput fell by 30%',signal:'GPU utilization dropped from 52% to 36% MFU. Profiles show GPUs idle while the next batch loads.',
      opts:[['workers','Add dataloader workers and prefetch the next batches',1,'Idle gaps between steps mean the input pipeline is the bottleneck. More workers and prefetching keep the GPUs fed.'],
            ['smaller','Switch to a smaller model',0,'A smaller model makes each step shorter, so the GPUs wait on data even more of the time.'],
            ['lr','Raise the learning rate to make up the lost time',0,'The learning rate changes what each step does, not how many steps fit in a day.']]},
    {id:'noise',term:'NOISE',title:'Eval moved 0.4 points',signal:'Your 200-question eval went from 61.2% to 61.6% between checkpoints.',
      opts:[['ci','Report it with a confidence interval and treat it as no change yet',1,'With 200 questions the standard error is about 3.4 points, so a 0.4-point move is well inside noise.'],
            ['win','Call it a real improvement',0,'The change is about a tenth of the standard error. It could easily reverse at the next checkpoint.'],
            ['mix','Change the data mix to chase the gain',0,'Steering a run on noise wastes compute and makes later results harder to read.']]}
  ];
  const MARKS=[35,70];
  function S(){try{return typeof state!=='undefined'?state:null}catch(e){return null}}
  function pick(s){const n=Number(s.runCallSeq)||0;s.runCallSeq=n+1;return CALLS[n%CALLS.length]}
  function lossCurve(r){const h=(Array.isArray(r.lossHist)?r.lossHist:[]).slice(-16);if(h.length<2)return'';const lo=Math.min(...h),hi=Math.max(...h),span=hi-lo||1;const pts=h.map((v,i)=>`${Math.round(i*200/(h.length-1))},${Math.round(4+(hi-v)/span*40)}`).join(' ');return `<figure class="rc-curve" data-run-curve="${h.length}"><svg viewBox="0 0 200 48" preserveAspectRatio="none" role="img" aria-label="Train loss over the last ${h.length} advances, from ${h[0].toFixed(3)} to ${h[h.length-1].toFixed(3)}"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><figcaption>Train loss, last ${h.length} advances: ${h[0].toFixed(3)} → ${h[h.length-1].toFixed(3)}</figcaption></figure>`}
  function callHtml(r){
    if(!r)return'';const curve=lossCurve(r);
    if(r.call){const c=CALLS.find(x=>x.id===r.call);if(!c)return curve;
      return `${curve}<section class="rc-call" data-run-call="${c.id}" aria-label="Checkpoint call"><header><span>CHECKPOINT CALL · ${r.callAt||''}%</span><strong>${esc(c.title)}</strong></header><p>${esc(c.signal)}</p><div class="rc-opts" role="group" aria-label="Your call">${c.opts.map(o=>`<button type="button" data-run-call-opt="${o[0]}" onclick="answerRunCall('${o[0]}')">${esc(o[1])}</button>`).join('')}</div><small>Training waits for your call. A right call trims the loss; the first right answer to each call pays 1 insight.</small></section>`}
    const l=r.lastCall;if(l){const c=CALLS.find(x=>x.id===l.id),o=c&&c.opts.find(x=>x[0]===l.picked);if(c&&o)return `${curve}<p class="rc-result is-${l.right?'right':'wrong'}" data-run-call-result="${l.right?'right':'wrong'}"><b>${l.right?'Right call.':'Costly call.'}</b> ${esc(o[3])}${l.right&&l.paid?' +1 insight.':''}${callStreakText(l)?`<span class="rc-streak" data-run-call-streak="${l.right?l.streak:0}">${callStreakText(l)}</span>`:''}</p>`}
    return curve}
  function callStreakText(l){if(!l)return '';if(l.right&&l.streak>1)return `${l.streak} right calls in a row`;if(!l.right&&l.ended>1)return `Your streak of ${l.ended} right calls ended`;return ''}
  function answerRunCall(optId){const s=S(),r=s&&s.activeRun;if(!r||!r.call)return false;const c=CALLS.find(x=>x.id===r.call),o=c&&c.opts.find(x=>x[0]===optId);if(!o)return false;
    const right=!!o[2];const prevStreak=Number(s.callStreak)||0;s.callStreak=right?prevStreak+1:0;s.callStreakBest=Math.max(Number(s.callStreakBest)||0,s.callStreak);s.knowledge=s.knowledge||{};s.knowledge[c.term]=(s.knowledge[c.term]||0)+(right?1:0);s.runCallsRight=s.runCallsRight||{};let paid=false;
    if(right){r.loss=Math.max(1.3,(Number(r.loss)||3)*.985);if(!s.runCallsRight[c.id]){s.runCallsRight[c.id]=true;s.research=(Number(s.research)||0)+1;paid=true}}
    else{r.loss=(Number(r.loss)||3)*1.02;s.day=(Number(s.day)||1)+1}
    r.lossHist=(Array.isArray(r.lossHist)?r.lossHist:[]).concat(+Number(r.loss).toFixed(4)).slice(-24);
    r.lastCall={id:c.id,picked:optId,right,paid,streak:s.callStreak,ended:right?0:prevStreak};r.call=null;
    try{if(typeof log==='function')log(`${right?'✅':'⚠️'} ${r.name} checkpoint call, ${c.title.toLowerCase()}: ${o[3]}${paid?' +1 insight.':''}${callStreakText(r.lastCall)?' '+callStreakText(r.lastCall)+'.':''}`)}catch(e){}
    try{if(typeof save==='function')save();if(typeof render==='function')render()}catch(e){}
    window.frontierEmitEvent?.('run.call.answered',{id:c.id,picked:optId,right,paid},{source:'run-calls'});return true}
  const base=typeof advanceRun==='function'?advanceRun:null;
  if(base){window.advanceRun=function(){const s=S(),r0=s&&s.activeRun;if(r0&&r0.call){try{if(typeof render==='function')render()}catch(e){}return}
    const before=r0?Number(r0.progress)||0:0,name=r0&&r0.name;if(r0){r0.lastCall=null;if(!Array.isArray(r0.lossHist))r0.lossHist=[+Number(r0.loss||0).toFixed(4)]}
    base.apply(this,arguments);const r=s&&s.activeRun;if(!r||r.name!==name)return;
    r.lossHist=(Array.isArray(r.lossHist)?r.lossHist:[]).concat(+Number(r.loss||0).toFixed(4)).slice(-24);
    const after=Number(r.progress)||0,mark=MARKS.find(m=>before<m&&after>=m);
    if(mark&&!r.incident&&!r.call&&after<100){r.call=pick(s).id;r.callAt=mark;try{if(typeof log==='function')log(`🧭 ${r.name} reached its ${mark}% checkpoint: a judgment call is waiting in run control.`)}catch(e){}}
    try{if(typeof save==='function')save();if(typeof render==='function')render()}catch(e){}}}
  window.answerRunCall=answerRunCall;window.runCallHtml=callHtml;window.RUN_CALLS=CALLS;
})();
