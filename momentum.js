// Earned progression celebrations. No random loot, no streak loss, no fake scarcity.
function ensureMomentum(){state.momentum ||= {overlay:null,milestones:[],discoveries:0};}
function momentumOverlay(){ensureMomentum();const o=state.momentum.overlay;if(!o)return"";
  if(o.kind==="model")return `<div class="milestone-back"><div class="milestone-card model-reveal"><div class="reveal-glow"></div><div class="eyebrow">MODEL SHIPPED · LINEAGE EXPANDED</div><div class="model-sigil">${esc(o.index)}</div><h2>${esc(o.name)}</h2><p>${esc(o.tier)} joined your permanent model family.</p><div class="milestone-stats"><div><span>Capability</span><b>${o.score}</b></div><div><span>Parameters</span><b>${fmt(o.paramsB,2)}B</b></div><div><span>Training</span><b>${fmt(o.tokensB,1)}B tok</b></div><div><span>Incidents</span><b>${o.incidents}</b></div></div>${modelRaceLine(o)}<div class="delta-line"><span>Company reputation</span><i>+${o.rep}</i></div><div class="delta-line"><span>Research insight</span><i>+${o.insight}</i></div>${typeof nextUnlockText==="function"?`<div class="next-target"><span>NEXT TARGET</span><b>${esc(nextUnlockText())}</b></div>`:""}<button class="primary huge" onclick="closeMomentum()">See it in the lineage →</button></div></div>`;
  if(o.kind==="tech")return `<div class="milestone-back"><div class="milestone-card tech-reveal"><div class="tech-glyph">◈</div><div class="eyebrow">RESEARCH BREAKTHROUGH</div><h2>${esc(o.name)}</h2><p>${esc(o.effect)}</p><div class="unlock-path"><span>UNDERSTOOD</span><i>→</i><span>IMPLEMENTED</span><i>→</i><b>UNLOCKED</b></div><button class="primary huge" onclick="closeMomentum()">Apply the breakthrough →</button></div></div>`;
  if(o.kind==="infra")return `<div class="milestone-back"><div class="milestone-card infra-reveal"><div class="campus-glyph">▥ ▥ ▥</div><div class="eyebrow">LAB EXPANSION COMPLETE</div><h2>${esc(o.name)}</h2><p>Your company can now attempt larger model tiers and support a broader engineering team.</p><div class="milestone-stats"><div><span>Infrastructure</span><b>Tier ${o.level}</b></div><div><span>Team</span><b>${o.employees}</b></div></div><button class="primary huge" onclick="closeMomentum()">Walk the new campus →</button></div></div>`;
  return"";
}
function closeMomentum(){ensureMomentum();state.momentum.overlay=null;save();render()}
function addMilestone(type,title){ensureMomentum();state.momentum.milestones.unshift({type,title,day:state.day});state.momentum.milestones=state.momentum.milestones.slice(0,20)}

// The ship reveal says where the new model stands in the race with Helix and how much it gained on the last one,
// and names the two levers of the capability index (model size by its logarithm, and research), so the next run has a goal.
function modelRaceLine(o){if(!Number.isFinite(Number(o?.rival)))return "";const gap=Math.round(Number(o.score)-Number(o.rival)),lead=gap>0?`${gap} ahead of Helix (${o.rival})`:gap===0?`level with Helix (${o.rival})`:`${-gap} behind Helix (${o.rival})`,gain=Number.isFinite(Number(o.prevScore))&&o.prevName?` · ${Number(o.score)-Number(o.prevScore)>=0?"+":""}${Number(o.score)-Number(o.prevScore)} on ${esc(o.prevName)}`:"",tip=gap>0?"Stay ahead: Helix gains a little every day.":"Close the gap: a 10× larger model adds about 18 capability, each research node adds 1.5.";return `<div class="race-line ${gap>0?"ahead":gap===0?"level":"behind"}" data-race-gap="${gap}"><b>${gap>0?"▲":gap===0?"=":"▼"} ${lead}${gain}</b><small>${tip}</small></div>`}
const momentumCompleteRun=completeRun;
completeRun=function(){
  const beforeModels=state.models.length,beforeRep=state.reputation,beforeResearch=state.research;
  momentumCompleteRun();ensureMomentum();
  const m=state.models[state.models.length-1];if(!m||state.models.length===beforeModels)return;
  const prev=state.models.length>1?state.models[state.models.length-2]:null;state.momentum.overlay={kind:"model",name:m.name,index:state.models.length,tier:m.tier,score:m.score,paramsB:m.paramsB,tokensB:m.tokensB,incidents:m.incidents,rep:state.reputation-beforeRep,insight:state.research-beforeResearch,rival:typeof rivalScore==="function"?rivalScore():null,prevName:prev?prev.name:null,prevScore:prev?prev.score:null};if(Number.isFinite(state.momentum.overlay.rival))m.rival=state.momentum.overlay.rival;
  addMilestone("model",`${m.name} shipped`);state.momentum.discoveries++;
  save();render();
};

const momentumResearchTech=researchTech;
researchTech=function(id){
  const before=state.tech.length;momentumResearchTech(id);ensureMomentum();
  if(state.tech.length>before){const t=TECH_TREE.find(x=>x.id===id);state.momentum.overlay={kind:"tech",name:t.name,effect:t.effect};addMilestone("research",`${t.name} unlocked`);state.momentum.discoveries++;save();render()}
};

const momentumUpgradeInfra=upgradeInfra;
upgradeInfra=function(){
  const before=state.infra;momentumUpgradeInfra();ensureMomentum();
  if(state.infra>before){state.momentum.overlay={kind:"infra",name:infraName(),level:state.infra,employees:state.employees};addMilestone("infra",`${infraName()} opened`);save();render()}
};

function milestoneStrip(){ensureMomentum();const nextModel=MODEL_TIERS.find(t=>tierAvailable(t)&&!state.models.some(m=>m.tier===t.name));const mastery=Object.values(state.knowledge).filter(v=>v>=4).length;return `<div class="momentum-strip"><div><span>DISCOVERIES</span><b>${state.momentum.discoveries}</b></div><div><span>MODELS</span><b>${state.models.length}</b></div><div><span>DEEP SKILLS</span><b>${mastery}</b></div><div class="momentum-next"><span>NEXT FRONTIER</span><b>${nextModel?nextModel.name:"Frontier-scale research"}</b></div></div>`}

const momentumRender=render;
render=function(){momentumRender();if(!state.started)return;ensureMomentum();const shell=document.querySelector('.game-shell');if(shell&&!shell.querySelector('.momentum-strip')){const mission=shell.querySelector('.next-mission');if(mission)mission.insertAdjacentHTML('afterend',milestoneStrip());}if(state.momentum.overlay){const root=document.getElementById('modalRoot');if(root)root.innerHTML=momentumOverlay();}}

// Lab honors: one-time goals the player claims for a reward. Earned honors wait to be claimed; nothing expires.
const LAB_HONORS=[
  {id:'first-model',name:'First light',goal:'Ship your first model',need:1,stat:'models',insight:2,rep:2},
  {id:'debugger',name:'Debugger',goal:'Fix 10 Code Lab bugs',need:10,stat:'bugs',insight:2,rep:1},
  {id:'notebook',name:'Lab notebook',goal:'Research 3 nodes',need:3,stat:'tech',insight:2,rep:2},
  {id:'family',name:'Model family',goal:'Ship 3 models',need:3,stat:'models',insight:3,rep:4},
  {id:'gpu-hall',name:'GPU hall',goal:'Reach infrastructure tier 3',need:3,stat:'infra',insight:2,rep:4},
  {id:'steady',name:'Steady weeks',goal:'Finish all week goals 2 weeks running',need:2,stat:'weeks',insight:3,rep:3},
  {id:'overtake',name:'Overtake Helix',goal:'Ship a model that beats Helix',need:1,stat:'beatHelix',insight:4,rep:6},
  {id:'bug-hunter',name:'Bug hunter',goal:'Fix 50 Code Lab bugs',need:50,stat:'bugs',insight:4,rep:3},
  {id:'program',name:'Research program',goal:'Complete the research tree',need:9,stat:'tech',insight:4,rep:4},
  {id:'fifty',name:'Fifty engineers',goal:'Grow the team to 50',need:50,stat:'team',insight:3,rep:5},
  {id:'dynasty',name:'Dynasty',goal:'Ship 6 models',need:6,stat:'models',insight:5,rep:8},
  {id:'multi-site',name:'Multi-site',goal:'Reach infrastructure tier 5',need:5,stat:'infra',insight:5,rep:8},
  {id:'open-book',name:'Open book',goal:'Launch 2 models with open weights',need:2,stat:'open',insight:2,rep:4},
  {id:'customers',name:'Paying customers',goal:'Launch 2 models as a paid API',need:2,stat:'api',insight:2,rep:2},
  {id:'decisive',name:'Decisive',goal:'Answer 5 mid-run decisions',need:5,stat:'decisions',insight:3,rep:3},
  {id:'published',name:'Published',goal:'Get 3 papers accepted',need:3,stat:'papers',insight:3,rep:4},
  {id:'events',name:'Steady hand',goal:'Answer 4 lab events',need:4,stat:'events',insight:2,rep:3},
  {id:'seasons',name:'Season champion',goal:'Meet 2 season goals',need:2,stat:'seasons',insight:3,rep:4},
  {id:'bargain',name:'Bargain hunter',goal:'Buy compute in 3 cheap weeks',need:3,stat:'cheapWeeks',insight:2,rep:2},
  {id:'builder',name:'Master builder',goal:'Build all 3 lab upgrades',need:3,stat:'upgrades',insight:3,rep:3},
  {id:'contracts',name:'Trusted vendor',goal:'Deliver 3 client contracts',need:3,stat:'contracts',insight:3,rep:3},
  {id:'league',name:'League leader',goal:'Lead the lab league',need:1,stat:'league',insight:2,rep:3},
  {id:'challenger',name:'Challenger',goal:'Win 2 Helix challenges',need:2,stat:'challenges',insight:3,rep:3},
  {id:'reign',name:'Long reign',goal:'Lead the lab league for 4 weeks',need:4,stat:'weeksTop',insight:3,rep:4},
  {id:'dawn',name:'Dawn breaker',goal:'Lead a week with Aurora Research in the league',need:1,stat:'auroraBeat',insight:3,rep:4},{id:'champion',name:'Champion',goal:'Win 2 league titles',need:2,stat:'titles',insight:3,rep:4},{id:'rivalry',name:'Rivalry',goal:'Finish 3 seasons ahead of your season rival',need:3,stat:'rivals',insight:3,rep:4},{id:'scholar',name:'Scholar',goal:'Fix 50 Code Lab bugs',need:50,stat:'bugs',insight:3,rep:4},{id:'edge',name:'Sharp edge',goal:'Max out the Code Lab edge in 3 weeks',need:3,stat:'edgeWeeks',insight:3,rep:4},{id:'finisher',name:'Finisher',goal:'Top the league in 2 season finale weeks',need:2,stat:'finales',insight:3,rep:4},{id:'premier',name:'Top flight',goal:'Reach the Premier division',need:1,stat:'premier',insight:2,rep:3},{id:'polymath',name:'Polymath',goal:'Reach a Code Lab milestone in all 7 fields',need:7,stat:'fields',insight:4,rep:4},{id:'overachiever',name:'Overachiever',goal:'Meet 3 season stretch goals',need:3,stat:'stretches',insight:3,rep:3},{id:'rested',name:'Recharged',goal:'Ship 3 models right after the team gets back to full morale',need:3,stat:'restedShips',insight:2,rep:3},{id:'comeback',name:'Comeback',goal:'Beat Helix 3 times right after a model that lost to it',need:3,stat:'comebacks',insight:2,rep:3}
];
function ensureHonors(){state.honors ||= {claimed:{}};state.honors.claimed ||= {};return state.honors}
function honorStat(k){if(k==='comebacks')return Number(state.comebacks)||0;if(k==='restedShips')return Number(state.restedShips)||0;if(k==='stretches')return Number(state.stretchesWon)||0;if(k==='fields')return Object.values(state.domainMilestones||{}).filter(v=>Number(v)>=1).length;if(k==='premier')return state.division==='premier'?1:0;if(k==='finales')return Number(state.finaleWins)||0;if(k==='edgeWeeks')return Number(state.edgeWeeks)||0;if(k==='rivals')return Number(state.rivalsBeaten)||0;if(k==='titles')return Number(state.leagueTitles)||0;if(k==='auroraBeat')return Number(state.auroraBeat)||0;if(k==='weeksTop')return Number(state.weeksTop)||0;if(k==='league')return state.leagueTop?1:0;if(k==='challenges')return Number(state.challengesWon)||0;if(k==='models')return (state.models||[]).length;if(k==='bugs')return Object.keys(state.codeLab?.rewarded||{}).length;if(k==='tech')return (state.tech||[]).length;if(k==='infra')return Number(state.infra)||0;if(k==='team')return Math.max(Number(state.employees)||0,(state.npcEmployees||[]).length);if(k==='weeks')return Math.max(Number(state.weekGoals?.best)||0,Number(state.weekGoals?.streak)||0);if(k==='open'||k==='api')return Number(state.launchPlans?.[k])||0;if(k==='decisions')return Number(state.dilemmasAnswered)||0;if(k==='papers')return Number(state.papers?.accepted)||0;if(k==='events')return Number(state.eventsAnswered)||0;if(k==='seasons')return Number(state.seasonsWon)||0;if(k==='cheapWeeks')return (state.cheapWeeks||[]).length;if(k==='upgrades')return Object.keys(state.upgrades||{}).length;if(k==='contracts')return Number(state.contractsDone)||0;if(k==='beatHelix')return (state.models||[]).some(m=>Number.isFinite(Number(m.rival))&&Number(m.score)>Number(m.rival))?1:0;return 0}
function honorStatus(h){const c=ensureHonors().claimed,v=Math.min(h.need,honorStat(h.stat));return {have:v,claimed:!!c[h.id],ready:!c[h.id]&&v>=h.need,share:v/h.need}}
function claimHonor(id){const h=LAB_HONORS.find(x=>x.id===id);if(!h)return;const st=honorStatus(h);if(!st.ready)return;ensureHonors().claimed[id]={day:state.day||1};const bonus=typeof hasTech==='function'&&hasTech('curation')?1:0;state.research=(Number(state.research)||0)+h.insight+bonus;state.reputation=(Number(state.reputation)||0)+h.rep;const done=Object.keys(state.honors.claimed).length;log(`🏅 Honor claimed: ${h.name}. +${h.insight+bonus} research insight${bonus?' (Data Curation +1)':''}, +${h.rep} reputation. ${done} of ${LAB_HONORS.length} honors.`);ensureMomentum();addMilestone('honor',`${h.name} honor`);state.momentum.overlay={kind:'honor',name:h.name,goal:h.goal,insight:h.insight+bonus,rep:h.rep,done,total:LAB_HONORS.length};save();render()}
function honorRow(h){const st=honorStatus(h),pct=Math.round(st.share*100);return `<li class="honor${st.ready?' ready':''}${st.claimed?' claimed':''}" data-honor="${h.id}"><div class="honor-txt"><b>${esc(h.name)}</b><span>${esc(h.goal)} · ${st.claimed?'claimed':`${st.have}/${h.need}`}</span>${st.claimed?'':`<i class="honor-bar"><em style="width:${pct}%"></em></i>`}</div>${st.ready?`<button class="primary honor-claim" data-testid="claim-honor" onclick="claimHonor('${h.id}')">Claim +${h.insight}</button>`:st.claimed?'<span class="honor-tick" aria-label="claimed">✓</span>':`<span class="honor-reward">+${h.insight}</span>`}</li>`}
function honorsPanel(){ensureHonors();const all=LAB_HONORS.map(h=>[h,honorStatus(h)]),done=all.filter(x=>x[1].claimed).length,ready=all.filter(x=>x[1].ready).map(x=>x[0]),open=all.filter(x=>!x[1].claimed&&!x[1].ready).sort((a,b)=>(b[0].id==='first-model')-(a[0].id==='first-model')||b[1].share-a[1].share).map(x=>x[0]),top=[...ready,...open].slice(0,Math.max(3,ready.length));return `<div class="honors" data-honors="${done}" data-honors-ready="${ready.length}"><div class="honors-head"><div><div class="eyebrow">LAB HONORS</div><h3>${ready.length?`${ready.length} honor${ready.length===1?'':'s'} to claim`:'Next honors'}</h3></div><span class="counter">${done}/${LAB_HONORS.length}</span></div>${top.length?`<ul class="honor-list">${top.map(honorRow).join('')}</ul>`:'<p class="honor-all">Every honor claimed. Your lab has done it all.</p>'}<details class="honor-more"><summary>All ${LAB_HONORS.length} honors</summary><ul class="honor-list">${LAB_HONORS.map(honorRow).join('')}</ul></details></div>`}
function honorOverlay(o){return `<div class="milestone-back"><div class="milestone-card honor-reveal"><div class="honor-medal">🏅</div><div class="eyebrow">LAB HONOR · ${o.done} OF ${o.total}</div><h2>${esc(o.name)}</h2><p>${esc(o.goal)}.</p><div class="delta-line"><span>Research insight</span><i>+${o.insight}</i></div><div class="delta-line"><span>Company reputation</span><i>+${o.rep}</i></div><button class="primary huge" onclick="closeMomentum()">Back to the lab →</button></div></div>`}
const honorsBaseOverlay=momentumOverlay;
momentumOverlay=function(){const o=state.momentum?.overlay;return o&&o.kind==='honor'?honorOverlay(o):honorsBaseOverlay()};
const LAUNCH_BADGE={open:'Open weights',api:'Paid API',preview:'Research preview'};
function decorateLineage(){const nodes=document.querySelectorAll('.game-shell .models.panel .model-node');nodes.forEach((n,i)=>{const m=(state.models||[])[i],l=m&&LAUNCH_BADGE[m.launch];if(!l||n.querySelector('.model-launch'))return;const span=n.querySelector('div>span');if(span)span.insertAdjacentHTML('afterend',`<em class="model-launch launch-${m.launch}">${l}</em>`)})}
const honorsRender=render;
render=function(){honorsRender();if(!state.started)return;decorateLineage();const models=document.querySelector('.game-shell .models.panel');if(models&&!models.querySelector('.honors'))models.insertAdjacentHTML('beforeend',honorsPanel())};

// Mid-run decisions: at the halfway mark a run offers one business choice. It never blocks the run and lapses when the run ends.
const RUN_DILEMMAS=[
  {id:'gpus',title:'Spare GPUs on the spot market',text:'A neighbouring lab is releasing reserved capacity for the next few days.',opts:[['rent','Rent them for $0.30M',' · run +6%'],['pass','Pass','']]},
  {id:'publish',title:'Publish the data recipe?',text:'Your data team wants to publish how the training mix was built.',opts:[['publish','Publish it',' · +4 reputation, Helix learns too'],['keep','Keep it internal',' · +1 research insight']]},
  {id:'recheck',title:'Possible eval contamination',text:'The eval team found benchmark-like text in one data shard.',opts:[['recheck','Recheck the shard',' · 1 day, +1 insight, +1 reputation'],['train','Keep training',' · run +3%']]},
  {id:'hire',title:'A senior engineer is free to hire',text:'A strong systems engineer just left a rival and wants to join.',opts:[['hire','Hire for $0.25M',' · +3 engineers, +1 insight'],['later','Not now','']]},
  {id:'node',title:'A node keeps throwing ECC errors',text:'One GPU node logs correctable memory errors every hour. It has not crashed yet.',opts:[['drain','Drain it and swap the GPU',' · 1 day, +1 reputation'],['ride','Keep it in the job',' · run +2%, a crash may come later']]},
  {id:'press',title:'A reporter asks about the run',text:'A tech reporter heard you are training something big and wants a quote.',opts:[['quote','Give a careful quote',' · +2 reputation'],['decline','Decline politely',' · +1 research insight from the time saved']]},
  {id:'ablation',title:'A cheap ablation could settle a debate',text:'Two researchers disagree about the learning-rate schedule. A small side run would settle it.',opts:[['run','Fund the side run for $0.10M',' · +2 research insight'],['skip','Skip it','']]},
  {id:'cluster',title:'The cloud provider offers a long-term contract',text:'Commit to a year of capacity now for a discount, or stay flexible.',opts:[['commit','Sign for a $0.20M credit',' · +$0.20M cash, +1 reputation'],['flex','Stay flexible','']]}
];
function runDilemmaHtml(r){const d=r&&r.dilemma&&RUN_DILEMMAS.find(x=>x.id===r.dilemma);if(!d)return '';const cost={rent:.3,hire:.25,run:.1};return `<div class="run-dilemma" data-run-dilemma="${d.id}"><div class="rd-head"><span>MID-RUN DECISION</span><b>${esc(d.title)}</b></div><p>${esc(d.text)}</p><div class="rd-opts">${d.opts.map(o=>{const c=cost[o[0]],short=c&&(Number(state.cashM)||0)<c;return `<button class="${o[0]===d.opts[0][0]?'primary':''}" data-testid="run-dilemma-${o[0]}" onclick="answerRunDilemma('${o[0]}')"${short?' disabled':''}><b>${esc(o[1])}</b>${o[2]?`<small>${esc(o[2].replace(/^ · /,''))}</small>`:''}${short?'<small>Not enough cash</small>':''}</button>`}).join('')}</div></div>`}
function answerRunDilemma(opt){const r=state.activeRun;if(!r||!r.dilemma)return;const d=RUN_DILEMMAS.find(x=>x.id===r.dilemma);if(!d||!d.opts.some(o=>o[0]===opt))return;const cap=v=>Math.min(r.progress<70?69:99,v);let msg='';
  if(opt==='rent'){if((Number(state.cashM)||0)<.3)return;state.cashM-=.3;r.progress=cap(r.progress+6);msg='rented spare GPUs for $0.30M, and the run jumps ahead'}
  else if(opt==='publish'){state.reputation=(Number(state.reputation)||0)+4;state.rivalBoost=(Number(state.rivalBoost)||0)+1;msg='published the data recipe. +4 reputation, and Helix gains a point from reading it'}
  else if(opt==='keep'){state.research=(Number(state.research)||0)+1;msg='kept the data recipe internal. +1 research insight'}
  else if(opt==='recheck'){const fast=typeof hasTech==='function'&&hasTech('evals');if(!fast)state.day=(Number(state.day)||1)+1;state.research=(Number(state.research)||0)+1;state.reputation=(Number(state.reputation)||0)+1;msg=`rechecked the shard and removed the leaked items. ${fast?'The eval harness did it with no day lost':'One day spent'}, +1 insight, +1 reputation`}
  else if(opt==='train'){r.progress=cap(r.progress+3);msg='kept training past the contamination flag. The run moves ahead, and the eval doubt stays'}
  else if(opt==='hire'){if((Number(state.cashM)||0)<.25)return;state.cashM-=.25;state.employees=(Number(state.employees)||0)+3;state.research=(Number(state.research)||0)+1;msg='hired the senior engineer for $0.25M. +3 engineers, +1 insight'}
  else if(opt==='drain'){state.day=(Number(state.day)||1)+1;state.reputation=(Number(state.reputation)||0)+1;msg='drained the failing node and swapped its GPU. One day spent, +1 reputation for a clean run'}
  else if(opt==='ride'){r.progress=cap(r.progress+2);r.riskyNode=true;msg='kept the failing node in the job. The run moves ahead, and a crash may come later'}
  else if(opt==='quote'){state.reputation=(Number(state.reputation)||0)+2;msg='gave the reporter a careful quote. +2 reputation'}
  else if(opt==='decline'){state.research=(Number(state.research)||0)+1;msg='declined the interview and kept the team focused. +1 research insight'}
  else if(opt==='run'){if((Number(state.cashM)||0)<.1)return;state.cashM-=.1;state.research=(Number(state.research)||0)+2;msg='funded the side run for $0.10M and settled the schedule debate. +2 research insight'}
  else if(opt==='commit'){state.cashM=(Number(state.cashM)||0)+.2;state.reputation=(Number(state.reputation)||0)+1;msg='signed the long-term capacity contract for a $0.20M credit and +1 reputation'}
  else if(opt==='flex'){msg='kept the capacity flexible'}
  else msg='passed on the offer';
  r.dilemma=null;r.dilemmaDone=d.id;state.dilemmasAnswered=(Number(state.dilemmasAnswered)||0)+1;log(`🧩 ${r.name} mid-run decision: ${msg}.`);save();render()}
const dilemmaAdvance=advanceRun;
advanceRun=function(){const r0=state.activeRun,before=r0?Number(r0.progress)||0:0;dilemmaAdvance.apply(this,arguments);const r=state.activeRun;if(r&&r===r0&&r.riskyNode&&before<80&&r.progress>=80&&r.progress<100){r.riskyNode=false;r.progress=Math.max(0,r.progress-4);log(`💥 ${r.name}: the node with memory errors crashed. The run restarts from its last checkpoint and loses 4%.`);save();render()}if(!r||r!==r0||r.dilemma||r.dilemmaDone)return;if(before<50&&r.progress>=50&&r.progress<100){const n=Number(state.dilemmaCount)||0;r.dilemma=RUN_DILEMMAS[n%RUN_DILEMMAS.length].id;state.dilemmaCount=n+1;log(`🧩 ${r.name} is halfway: a decision is waiting in training operations.`);save();render()}};
const dilemmaRender=render;
render=function(){dilemmaRender();if(!state.started)return;const r=state.activeRun,host=document.querySelector('.game-shell .run-progress');if(r&&r.dilemma&&host&&!document.querySelector('.game-shell .run-dilemma'))host.insertAdjacentHTML('afterend',runDilemmaHtml(r))};

// Launch strategy: each shipped model asks how it goes out. Open weights build reputation but help Helix; an API earns cash; a research preview earns insight.
const LAUNCH_PLANS=[['open','Open the weights'],['api','Sell API access'],['preview','Research preview']];
function launchPlanReward(c,plan){const rep=Number(c.rep)||2,cost=Number(c.costM)||.2;if(plan==='open')return {reputation:Math.max(2,Math.round(rep*.5)),rival:1};if(plan==='api'){const base=Math.max(.15,Math.round(cost*50)/100);return {cashM:typeof hasTech==='function'&&hasTech('specdec')?Math.round(base*150)/100:base}}if(plan==='preview')return {research:Math.max(1,Math.round(rep/6))};return null}
function launchPlanHtml(){const c=state.launchChoice;if(!c)return '';const line=p=>{const r=launchPlanReward(c,p);return p==='open'?`+${r.reputation} reputation · Helix learns from it`:p==='api'?`+${money(r.cashM)} cash, then ${money(.05)} a week`:`+${r.research} research insight`};return `<div class="launch-plan" data-launch-plan="${esc(c.model)}"><div class="lp-head"><span>LAUNCH STRATEGY</span><b>How does ${esc(c.model)} go out?</b></div><div class="lp-opts">${LAUNCH_PLANS.map(([id,label])=>`<button data-testid="launch-plan-${id}" onclick="chooseLaunchPlan('${id}')"><b>${label}</b><small>${line(id)}</small></button>`).join('')}</div></div>`}
function chooseLaunchPlan(plan){const c=state.launchChoice;if(!c)return;const r=launchPlanReward(c,plan);if(!r)return;if(r.reputation)state.reputation=(Number(state.reputation)||0)+r.reputation;if(r.rival)state.rivalBoost=(Number(state.rivalBoost)||0)+r.rival;if(r.cashM)state.cashM=(Number(state.cashM)||0)+r.cashM;if(r.research)state.research=(Number(state.research)||0)+r.research;const shipped=(state.models||[]).find(x=>x.name===c.model);if(shipped)shipped.launch=plan;state.launchChoice=null;state.launchPlans ||= {};state.launchPlans[plan]=(Number(state.launchPlans[plan])||0)+1;log(plan==='open'?`🌐 ${c.model} launched with open weights: +${r.reputation} reputation, and Helix gains a point from studying it.`:plan==='api'?`💳 ${c.model} launched as a paid API: +${money(r.cashM)} cash.`:`🔬 ${c.model} launched as a research preview: +${r.research} research insight.`);save();render()}
const launchCompleteRun=completeRun;
completeRun=function(){const before=(state.models||[]).length,t=state.activeRun&&MODEL_TIERS.find(x=>x.id===state.activeRun.tier);launchCompleteRun.apply(this,arguments);const m=(state.models||[])[state.models.length-1];if(!m||state.models.length===before)return;state.launchChoice={model:m.name,rep:t?t.rep:2,costM:t?t.costM:.2};save();render()};
const launchRender=render;
render=function(){launchRender();if(!state.started||!state.launchChoice||state.activeRun)return;const host=document.querySelector('.game-shell .week-goals');if(host&&!document.querySelector('.game-shell .launch-plan'))host.insertAdjacentHTML('afterend',launchPlanHtml())};

// Helix moves: each time Helix ships, the lab can answer once. Poaching slows Helix, a press push builds reputation, heads-down work earns insight.
const RIVAL_ANSWERS=[['poach','Poach a Helix researcher',.4],['press','Answer with a press push',.15],['focus','Stay heads-down',0]];
function rivalMoveHtml(){const m=state.rivalMove;if(!m)return '';const cash=Number(state.cashM)||0,line={poach:'$0.40M · +2 insight, Helix loses a point',press:'$0.15M · +3 reputation',focus:'+1 research insight'};return `<div class="rival-move" data-rival-move="${Number(m.helix)||0}"><div class="rm-head"><span>HELIX MOVE</span><b>Helix-${Number(m.helix)||0} shipped at ${Number(m.score)||0}. How do you answer?</b></div><div class="rm-opts">${RIVAL_ANSWERS.map(([id,label,cost])=>{const short=cost>0&&cash<cost;return `<button data-testid="rival-answer-${id}" onclick="answerRivalMove('${id}')"${short?' disabled':''}><b>${label}</b><small>${short?'Not enough cash':line[id]}</small></button>`}).join('')}</div></div>`}
function answerRivalMove(id){const m=state.rivalMove,a=RIVAL_ANSWERS.find(x=>x[0]===id);if(!m||!a)return;if(a[2]>0&&(Number(state.cashM)||0)<a[2])return;state.cashM=(Number(state.cashM)||0)-a[2];let msg='';
  if(id==='poach'){state.research=(Number(state.research)||0)+2;state.rivalBoost=(Number(state.rivalBoost)||0)-1;msg='poached a Helix researcher for $0.40M. +2 research insight, and Helix loses a point'}
  else if(id==='press'){state.reputation=(Number(state.reputation)||0)+3;msg='answered with a press push for $0.15M. +3 reputation'}
  else {state.research=(Number(state.research)||0)+1;msg='stayed heads-down. +1 research insight'}
  state.rivalMove=null;state.rivalAnswers=(Number(state.rivalAnswers)||0)+1;log(`🥊 Helix-${Number(m.helix)||0} answered: ${msg}.`);save();render()}
const rivalMoveNews=rivalNews;
rivalNews=function(){const before=state.rivalNews?Number(state.rivalNews.count)||0:null;rivalMoveNews.apply(this,arguments);const n=state.rivalNews;if(n&&before!==null&&Number(n.count)>before)state.rivalMove={helix:Number(n.count)+1,score:typeof rivalScore==='function'?rivalScore():0}};
const rivalMoveRender=render;
render=function(){rivalMoveRender();if(!state.started||!state.rivalMove)return;const host=document.querySelector('.game-shell .week-goals');if(host&&!document.querySelector('.game-shell .rival-move'))host.insertAdjacentHTML('afterend',rivalMoveHtml())};

// Insight exchange: spare research insight buys reputation, cash or compute. Each trade costs one more insight every time it is made.
const INSIGHT_TRADES=[['fellowship','Fund a research fellowship',3,'+2 reputation'],['data','License a data partnership',4,'+$0.40M cash'],['compute','Trade results for compute credits',3,'+2,000 H100h']];
function tradeCost(id){const t=INSIGHT_TRADES.find(x=>x[0]===id);return t?t[2]+(Number(state.trades?.[id])||0):Infinity}
function insightTradesHtml(){const have=Number(state.research)||0;return `<div class="insight-trades" data-insight-trades><div class="it-head"><b>Insight exchange</b><span>Spare insight buys other resources. Each trade costs one more next time.</span></div><div class="it-opts">${INSIGHT_TRADES.map(([id,label,,gain])=>{const c=tradeCost(id),short=have<c;return `<button data-testid="trade-${id}" onclick="tradeInsight('${id}')"${short?' disabled':''}><b>${label}</b><small>${c} insight · ${gain}</small></button>`}).join('')}</div></div>`}
function tradeInsight(id){const t=INSIGHT_TRADES.find(x=>x[0]===id);if(!t)return;const c=tradeCost(id);if((Number(state.research)||0)<c)return;state.research-=c;state.trades ||= {};state.trades[id]=(Number(state.trades[id])||0)+1;let gain=''; if(id==='fellowship'){state.reputation=(Number(state.reputation)||0)+2;gain='+2 reputation'} else if(id==='data'){state.cashM=(Number(state.cashM)||0)+.4;gain='+$0.40M'} else {state.compute=(Number(state.compute)||0)+2000;gain='+2,000 H100h'} log(`🔁 Traded ${c} research insight: ${t[1].toLowerCase()}, ${gain}. Next time it costs ${c+1}.`);save();render()}
const tradesRender=render;
render=function(){tradesRender();if(!state.started)return;const tree=document.querySelector('.game-shell .tech.panel .tech-tree');if(tree&&!document.querySelector('.game-shell .insight-trades'))tree.insertAdjacentHTML('afterend',insightTradesHtml())};

// Papers: after a launch, write it up for a workshop (sure) or the main conference (accepted only if the model beat Helix).
const PAPER_VENUES=[['workshop','Workshop paper'],['main','Main conference'],['skip','No paper']];
function paperOdds(model){const m=(state.models||[]).find(x=>x.name===model);return !!(m&&Number.isFinite(Number(m.rival))&&Number(m.score)>Number(m.rival))}
function paperHtml(){const c=state.paperChoice;if(!c||state.launchChoice)return '';const beat=paperOdds(c.model);const line=v=>v==='workshop'?'+2 reputation · always accepted':v==='main'?(beat?'+5 reputation, +1 insight · it beat Helix':'Likely rejected: it did not beat Helix · +1 insight from reviews'):'Keep the team on the next run';return `<div class="paper-choice" data-paper="${esc(c.model)}"><div class="pc-head"><span>RESEARCH PAPER</span><b>Write up ${esc(c.model)}?</b></div><div class="pc-opts">${PAPER_VENUES.map(([id,label])=>`<button data-testid="paper-${id}" onclick="submitPaper('${id}')"><b>${label}</b><small>${line(id)}</small></button>`).join('')}</div></div>`}
function submitPaper(v){const c=state.paperChoice;if(!c||!PAPER_VENUES.some(x=>x[0]===v))return;state.paperChoice=null;state.papers ||= {accepted:0,rejected:0};if(v==='workshop'){state.reputation=(Number(state.reputation)||0)+2;state.papers.accepted++;log(`📄 ${c.model} workshop paper accepted: +2 reputation.`)}else if(v==='main'){if(paperOdds(c.model)){state.reputation=(Number(state.reputation)||0)+5;state.research=(Number(state.research)||0)+1;state.papers.accepted++;log(`🏛️ ${c.model} accepted at the main conference: +5 reputation, +1 research insight.`)}else{state.research=(Number(state.research)||0)+1;state.papers.rejected++;log(`📮 ${c.model} rejected at the main conference: reviewers wanted a model that beats Helix. +1 research insight from their reviews.`)}}else log(`🗂️ No paper for ${c.model}: the team stays on the next run.`);save();render()}
const paperLaunch=chooseLaunchPlan;
chooseLaunchPlan=function(plan){const c=state.launchChoice;paperLaunch(plan);if(c&&!state.launchChoice&&(state.models||[]).some(m=>m.name===c.model)){state.paperChoice={model:c.model};save();render()}};
const paperRender=render;
render=function(){paperRender();if(!state.started||!state.paperChoice||state.activeRun)return;const goals=document.querySelector('.game-shell .week-goals');if(goals&&!document.querySelector('.game-shell .paper-choice'))goals.insertAdjacentHTML('afterend',paperHtml())};

// Lab events: from week 2, one outside event a week asks for a choice with a cost and a payoff.
const LAB_EVENTS=[
  {id:'vendor',title:'A GPU vendor offers a discount',take:'Buy 3,000 H100h for $0.30M',cost:{cashM:.3},gain:{compute:3000}},
  {id:'star',title:'A star researcher is on the market',take:'Hire them for $0.50M',cost:{cashM:.5},gain:{research:3,employees:1}},
  {id:'outage',title:'A cloud outage hits a neighbouring lab',take:'Lend 2,000 H100h',cost:{compute:2000},gain:{reputation:3}},
  {id:'grant',title:'A public compute grant opens',take:'Apply with 1 insight',cost:{research:1},gain:{compute:5000}},
  {id:'leak',title:'A benchmark you report on leaked online',take:'Audit your scores for 1 insight',cost:{research:1},gain:{reputation:2},skip:{reputation:-1}},
  {id:'license',title:'A publisher offers a data license',take:'License it for $0.25M',cost:{cashM:.25},gain:{research:2}},
  {id:'audit',title:'A regulator asks for a safety audit',take:'Fund the audit for $0.20M',cost:{cashM:.2},gain:{reputation:2},skip:{reputation:-2}},
  {id:'keynote',title:'A conference invites you to give a keynote',take:'Present your results for 1 insight',cost:{research:1},gain:{reputation:3}},
  {id:'poach',title:'A rival lab tries to poach an engineer',take:'Match their offer for $0.30M',cost:{cashM:.3},gain:{reputation:1},skip:{employees:-1}},
  {id:'opensource',title:'The community asks you to open an older model',take:'Release its weights for 2,000 H100h',cost:{compute:2000},gain:{reputation:2,research:1}}];
const EVENT_WORDS={cashM:v=>money(v),compute:v=>`${fmt(v,0)} H100h`,research:v=>`${v} insight`,reputation:v=>`${v} reputation`,employees:v=>`${v} ${v===1?'person':'people'}`};
function eventFor(week){return LAB_EVENTS[(Math.max(2,week)-2)%LAB_EVENTS.length]}
function eventPhrase(o,sign){return Object.entries(o||{}).map(([k,v])=>`${sign}${EVENT_WORDS[k](Math.abs(v))}`).join(', ')}
function canAfford(o){return Object.entries(o||{}).every(([k,v])=>(Number(state[k])||0)>=v)}
function offerLabEvent(){const w=weekNumber(state.day);if(w<2||state.labEvent||(Number(state.lastEventWeek)||0)>=w)return false;state.labEvent={id:eventFor(w).id,week:w};state.lastEventWeek=w;return true}
function labEventHtml(){const e=state.labEvent&&LAB_EVENTS.find(x=>x.id===state.labEvent.id);if(!e)return '';const ok=canAfford(e.cost);return `<div class="lab-event" data-lab-event="${e.id}"><div class="le-head"><span>WEEK ${state.labEvent.week} EVENT</span><b>${e.title}</b></div><div class="le-opts"><button data-testid="event-take" onclick="answerLabEvent('take')"${ok?'':' disabled'}><b>${e.take}</b><small>${ok?eventPhrase(e.gain,'+'):'You can’t cover it right now'}</small></button><button data-testid="event-pass" onclick="answerLabEvent('pass')"><b>Pass</b><small>${e.skip?eventPhrase(e.skip,'−'):'Nothing changes'}</small></button></div></div>`}
function answerLabEvent(c){const e=state.labEvent&&LAB_EVENTS.find(x=>x.id===state.labEvent.id);if(!e||(c!=='take'&&c!=='pass'))return;if(c==='take'){if(!canAfford(e.cost))return;for(const [k,v] of Object.entries(e.cost))state[k]=(Number(state[k])||0)-v;for(const [k,v] of Object.entries(e.gain))state[k]=(Number(state[k])||0)+v;state.cashM=Math.round(state.cashM*100)/100;log(`📣 ${e.title}: ${e.take.charAt(0).toLowerCase()+e.take.slice(1)}. ${eventPhrase(e.gain,'+')}.`)}else{for(const [k,v] of Object.entries(e.skip||{}))state[k]=(Number(state[k])||0)+v;log(`📣 ${e.title}: you passed.${e.skip?' '+eventPhrase(e.skip,'−')+'.':''}`)}state.labEvent=null;state.eventsAnswered=(Number(state.eventsAnswered)||0)+1;save();render()}
const eventRender=render;
render=function(){if(state.started&&offerLabEvent())save();eventRender();if(!state.started||!state.labEvent)return;const goals=document.querySelector('.game-shell .week-goals');if(goals&&!document.querySelector('.game-shell .lab-event'))goals.insertAdjacentHTML('afterend',labEventHtml())};

// Lab standing: reputation lifts the lab through named tiers; each new tier pays insight once and shows on the header.
const LAB_TIERS=[[0,'Garage startup'],[5,'Seed-stage lab'],[15,'Rising lab'],[30,'Established lab'],[50,'Frontier contender'],[80,'Frontier lab'],[120,'Field leader']];
function labTier(rep){const r=Number(rep)||0;let i=0;for(let k=0;k<LAB_TIERS.length;k++)if(r>=LAB_TIERS[k][0])i=k;return i}
function checkLabTier(){const t=labTier(state.reputation);const seen=Number.isFinite(Number(state.tierSeen))?Number(state.tierSeen):0;if(t<=seen){if(!Number.isFinite(Number(state.tierSeen)))state.tierSeen=t;return false}state.tierSeen=t;state.research=(Number(state.research)||0)+t;log(`⭐ ${state.company||'Your lab'} is now ${/^[AEIOU]/.test(LAB_TIERS[t][1])?'an':'a'} ${LAB_TIERS[t][1]}: +${t} research insight.${t<LAB_TIERS.length-1?` Next: ${LAB_TIERS[t+1][1]} at ${LAB_TIERS[t+1][0]} reputation.`:' That is the top standing.'}`);return true}
function labTierHtml(){const r=Number(state.reputation)||0,t=labTier(r),next=LAB_TIERS[t+1];const from=LAB_TIERS[t][0],share=next?Math.max(0,Math.min(1,(r-from)/(next[0]-from))):1;return `<div class="lab-tier" data-lab-tier="${t}"><div class="lt-row"><b>${LAB_TIERS[t][1]}</b><span>${next?`${next[0]-r} reputation to ${next[1]}`:'Top standing'}</span></div><div class="lt-bar" role="progressbar" aria-label="Lab standing" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(share*100)}"><i style="width:${Math.round(share*100)}%"></i></div></div>`}
const tierRender=render;
render=function(){if(state.started&&checkLabTier())save();tierRender();if(!state.started)return;const hud=document.querySelector('.game-shell .hud');if(hud&&!hud.querySelector('.lab-tier'))hud.insertAdjacentHTML('beforeend',labTierHtml())};

// API revenue: every model launched as a paid API earns a little cash at the start of each new week.
const API_WEEKLY_M=.05;
function apiModels(){return (state.models||[]).filter(m=>m.launch==='api').length}
function payApiRevenue(){const w=weekNumber(state.day),last=Number(state.revenueWeek);if(!Number.isFinite(last)){state.revenueWeek=w;return false}if(w<=last)return false;const n=apiModels(),weeks=w-last;state.revenueWeek=w;if(!n)return false;const pay=Math.round(n*weeks*API_WEEKLY_M*100)/100;state.cashM=Math.round(((Number(state.cashM)||0)+pay)*100)/100;state.apiRevenueM=Math.round(((Number(state.apiRevenueM)||0)+pay)*100)/100;log(`💳 API revenue for week ${w}: +${money(pay)} from ${n} paid ${n===1?'model':'models'}. ${money(state.apiRevenueM)} so far.`);return true}
const revenueRender=render;
render=function(){if(state.started&&payApiRevenue())save();revenueRender()};

// Weekly recap: when a new week starts, a card sums up the last one: models shipped, insight, reputation and cash.
function weekSnapshot(){return {week:weekNumber(state.day),models:(state.models||[]).length,research:Number(state.research)||0,reputation:Number(state.reputation)||0,cashM:Number(state.cashM)||0,bugs:Object.keys(state.codeLab?.rewarded||{}).length}}
function checkWeekRecap(){const now=weekSnapshot(),snap=state.weekSnap;if(!snap||!Number.isFinite(Number(snap.week))){state.weekSnap=now;return false}if(now.week<=snap.week)return false;const d=k=>now[k]-(Number(snap[k])||0);state.weekRecap={week:snap.week,models:d('models'),research:d('research'),reputation:d('reputation'),cashM:Math.round(d('cashM')*100)/100,bugs:d('bugs')};state.weekSnap=now;return true}
function signed(v,f){return `${v>0?'+':v<0?'−':''}${f?f(Math.abs(v)):Math.abs(v)}`}
function weekRecapHtml(){const r=state.weekRecap;if(!r)return '';const cells=[['Models shipped',String(r.models)],['Research insight',signed(r.research)],['Reputation',signed(r.reputation)],['Cash',signed(r.cashM,money)],['Code Lab fixes',String(r.bugs)],['Code Lab edge',`+${Math.min(3,Number(r.bugs)||0)}`]];return `<div class="week-recap" data-week-recap="${r.week}"><div class="wr-head"><span>WEEK ${r.week} RECAP</span><button data-testid="recap-close" onclick="closeWeekRecap()" aria-label="Close the week ${r.week} recap">Done</button></div><dl class="wr-grid">${cells.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></div>`}
function closeWeekRecap(){if(!state.weekRecap)return;state.weekRecap=null;save();render()}
const recapRender=render;
render=function(){if(state.started&&checkWeekRecap())save();recapRender();if(!state.started||!state.weekRecap)return;const goals=document.querySelector('.game-shell .week-goals');if(goals&&!document.querySelector('.game-shell .week-recap'))goals.insertAdjacentHTML('beforebegin',weekRecapHtml())};

// Crunch: once per run, pay for an all-nighter that pushes the run 8% forward.
const CRUNCH_COST_M=.1,CRUNCH_GAIN=8;
function canCrunch(r){return !!r&&!r.crunched&&!r.dilemma&&!r.incident&&(Number(r.progress)||0)<90}
function crunchHtml(r){if(!canCrunch(r))return '';const short=(Number(state.cashM)||0)<CRUNCH_COST_M;return `<div class="run-crunch" data-run-crunch><button data-testid="run-crunch" onclick="crunchRun()"${short?' disabled':''}><b>Pull an all-nighter</b><small>${short?`Needs ${money(CRUNCH_COST_M)} cash`:`+${CRUNCH_GAIN}% progress for ${money(CRUNCH_COST_M)} · once per run`}</small></button></div>`}
function crunchRun(){const r=state.activeRun;if(!canCrunch(r)||(Number(state.cashM)||0)<CRUNCH_COST_M)return;state.cashM=Math.round(((Number(state.cashM)||0)-CRUNCH_COST_M)*100)/100;r.progress=Math.min(99,(Number(r.progress)||0)+CRUNCH_GAIN);r.crunched=true;state.crunches=(Number(state.crunches)||0)+1;log(`🌙 ${r.name}: the team pulled an all-nighter. +${CRUNCH_GAIN}% progress for ${money(CRUNCH_COST_M)}.`);save();render()}
const crunchRender=render;
render=function(){crunchRender();if(!state.started)return;const r=state.activeRun,host=document.querySelector('.game-shell .run-progress');if(r&&host&&canCrunch(r)&&!document.querySelector('.game-shell .run-crunch'))host.insertAdjacentHTML('afterend',crunchHtml(r))};

// Head-to-head: the lineage keeps your record against Helix at each ship, and your current run of wins.
function helixRecord(){const ms=(state.models||[]).filter(m=>Number.isFinite(Number(m.rival))&&Number.isFinite(Number(m.score)));let wins=0,streak=0;for(const m of ms){if(Number(m.score)>Number(m.rival)){wins++;streak++}else streak=0}return {wins,losses:ms.length-wins,streak,total:ms.length}}
function helixRecordHtml(){const r=helixRecord();if(!r.total)return '';return `<p class="h2h" data-h2h="${r.wins}-${r.losses}"><b>Against Helix: ${r.wins} ${r.wins===1?'win':'wins'}, ${r.losses} ${r.losses===1?'loss':'losses'}</b>${r.streak>1?` · ${r.streak} in a row`:''}</p>`}
const h2hRender=render;
render=function(){h2hRender();if(!state.started)return;const honors=document.querySelector('.game-shell .models.panel .honors');if(honors&&!document.querySelector('.game-shell .h2h')){const html=helixRecordHtml();if(html)honors.insertAdjacentHTML('beforebegin',html)}};

// Investor offers: reaching a new lab standing from Rising lab up brings an offer: take the money or stay independent.
function fundingOffer(tier){return {tier,cashM:Math.round(tier*.6*100)/100,rep:2}}
function fundingHtml(){const o=state.fundingOffer;if(!o)return '';const name=LAB_TIERS[o.tier]?.[1]||'your new standing';return `<div class="funding-offer" data-funding="${o.tier}"><div class="fo-head"><span>INVESTOR OFFER</span><b>Investors noticed you are now ${/^[AEIOU]/.test(name)?'an':'a'} ${name}.</b></div><div class="fo-opts"><button data-testid="funding-take" onclick="answerFunding('take')"><b>Take the round</b><small>+${money(o.cashM)} cash</small></button><button data-testid="funding-pass" onclick="answerFunding('pass')"><b>Stay independent</b><small>+${o.rep} reputation</small></button></div></div>`}
function answerFunding(c){const o=state.fundingOffer;if(!o||(c!=='take'&&c!=='pass'))return;state.fundingOffer=null;if(c==='take'){state.cashM=Math.round(((Number(state.cashM)||0)+o.cashM)*100)/100;state.rounds=(Number(state.rounds)||0)+1;log(`💼 Investors closed a round: +${money(o.cashM)} cash.`)}else{state.reputation=(Number(state.reputation)||0)+o.rep;log(`🧭 You turned down the investors and stayed independent: +${o.rep} reputation.`)}save();render()}
const fundingTierCheck=checkLabTier;
checkLabTier=function(){const before=Number(state.tierSeen)||0,had=Number.isFinite(Number(state.tierSeen)),paid=fundingTierCheck();if(paid&&had&&state.tierSeen>before&&state.tierSeen>=2)state.fundingOffer=fundingOffer(state.tierSeen);return paid};
const fundingRender=render;
render=function(){fundingRender();if(!state.started||!state.fundingOffer)return;const goals=document.querySelector('.game-shell .week-goals');if(goals&&!document.querySelector('.game-shell .funding-offer'))goals.insertAdjacentHTML('afterend',fundingHtml())};
// Compute market: the price of 1,000 H100h moves each week. Buy up to two lots a week, so a cheap week is worth catching.
const COMPUTE_PRICES=[.08,.12,.1,.07,.13,.09,.11,.06];
const COMPUTE_LOTS_PER_WEEK=2;
function computePrice(day){return COMPUTE_PRICES[(weekNumber(day)-1)%COMPUTE_PRICES.length]}
function computeMood(p){return p<=.07?'cheap':p>=.12?'pricey':'usual'}
function lotsLeft(){const w=weekNumber(state.day);return state.marketWeek===w?Math.max(0,COMPUTE_LOTS_PER_WEEK-(Number(state.marketLots)||0)):COMPUTE_LOTS_PER_WEEK}
function computeTrendHtml(day){const w=weekNumber(day),n=COMPUTE_PRICES.length,max=Math.max(...COMPUTE_PRICES);const bars=Array.from({length:n},(_,k)=>{const d=(Number(day)||1)+7*k,p=computePrice(d);return `<i class="${k===0?'now':''}${computeMood(p)==='cheap'?' cheap':''}" style="height:${Math.round(p/max*100)}%" title="Week ${w+k}: ${money(p)}"></i>`}).join('');return `<div class="cm-trend" role="img" aria-label="Price for the next ${n} weeks, starting this week">${bars}</div>`}
function computeMarketHtml(){const p=computePrice(state.day),mood=computeMood(p),left=lotsLeft(),cash=Number(state.cashM)||0,can=left>0&&cash>=p;const next=computePrice((Number(state.day)||1)+7);return `<div class="compute-market" data-market="${mood}"><div class="cm-head"><b>Compute market</b><span>Week ${weekNumber(state.day)}: 1,000 H100h costs ${money(p)}, ${mood==='usual'?'about the usual price':mood==='cheap'?'cheaper than usual':'more than usual'}. Next week ${money(next)}.</span>${computeTrendHtml(state.day)}</div><div class="cm-opts"><button data-testid="buy-compute" onclick="buyCompute()"${can?'':' disabled'}><b>Buy 1,000 H100h</b><small>${money(p)} · ${left} of ${COMPUTE_LOTS_PER_WEEK} lots left this week</small></button>${sellComputeHtml()}</div></div>`}
function buyCompute(){const p=computePrice(state.day),w=weekNumber(state.day);if(lotsLeft()<1||(Number(state.cashM)||0)<p)return;if(state.marketWeek!==w){state.marketWeek=w;state.marketLots=0}state.marketLots=(Number(state.marketLots)||0)+1;if(computeMood(p)==='cheap'){state.cheapWeeks ||= [];if(!state.cheapWeeks.includes(w))state.cheapWeeks.push(w)}state.cashM=Math.round(((Number(state.cashM)||0)-p)*100)/100;state.compute=(Number(state.compute)||0)+1000;log(`🛒 Bought 1,000 H100h for ${money(p)} in week ${w}.`);save();render()}
// Selling: spare compute sells back at $0.02M under this week's price, two lots a week, so a pricey week is the time to sell.
function sellPrice(day){return Math.max(.01,Math.round((computePrice(day)-.02)*100)/100)}
function salesLeft(){const w=weekNumber(state.day);return state.sellWeek===w?Math.max(0,COMPUTE_LOTS_PER_WEEK-(Number(state.sellLots)||0)):COMPUTE_LOTS_PER_WEEK}
function sellComputeHtml(){const p=sellPrice(state.day),left=salesLeft(),can=left>0&&(Number(state.compute)||0)>=1000;return `<button data-testid="sell-compute" onclick="sellCompute()"${can?'':' disabled'}><b>Sell 1,000 H100h</b><small>+${money(p)} · ${left} of ${COMPUTE_LOTS_PER_WEEK} sales left this week</small></button>`}
function sellCompute(){const p=sellPrice(state.day),w=weekNumber(state.day);if(salesLeft()<1||(Number(state.compute)||0)<1000)return;if(state.sellWeek!==w){state.sellWeek=w;state.sellLots=0}state.sellLots=(Number(state.sellLots)||0)+1;state.compute=(Number(state.compute)||0)-1000;state.cashM=Math.round(((Number(state.cashM)||0)+p)*100)/100;log(`💱 Sold 1,000 H100h for ${money(p)} in week ${w}.`);save();render()}
const marketRender=render;
render=function(){marketRender();if(!state.started)return;const ex=document.querySelector('.game-shell .insight-trades');if(ex&&!document.querySelector('.game-shell .compute-market'))ex.insertAdjacentHTML('afterend',computeMarketHtml())};
// Seasons: every four weeks is a season with one goal. Meet it before the season ends to claim 3 insight and $0.30M.
const SEASON_GOALS=[['models',2,'Ship 2 models'],['reputation',6,'Gain 6 reputation'],['models',3,'Ship 3 models'],['reputation',10,'Gain 10 reputation'],['bugs',5,'Fix 5 new Code Lab bugs'],['models',4,'Ship 4 models'],['bugs',8,'Fix 8 new Code Lab bugs']];
const SEASON_REWARD={research:3,cashM:.3};
// Later seasons pay more: +1 insight every two seasons and +$0.10M each season, up to 8 insight and $1.00M.
function seasonReward(n){const k=Math.max(1,Number(n)||1)-1;return {research:Math.min(8,SEASON_REWARD.research+Math.floor(k/2)),cashM:Math.min(1,Math.round((SEASON_REWARD.cashM+.1*k)*100)/100)}}
function seasonOf(day){return Math.floor((weekNumber(day)-1)/4)+1}
function checkSeason(){const n=seasonOf(state.day),s=state.season;if(s&&s.n===n)return false;state.season={n,models:(state.models||[]).length,reputation:Number(state.reputation)||0,bugs:Object.keys(state.codeLab?.rewarded||{}).length,claimed:false};return true}
function seasonGoal(n){return SEASON_GOALS[(n-1)%SEASON_GOALS.length]}
function seasonProgress(){const s=state.season;if(!s)return 0;const [kind]=seasonGoal(s.n);return Math.max(0,kind==='models'?(state.models||[]).length-s.models:kind==='bugs'?Object.keys(state.codeLab?.rewarded||{}).length-(Number(s.bugs)||0):(Number(state.reputation)||0)-s.reputation)}
function seasonHtml(){const s=state.season;if(!s)return '';const [,need,label]=seasonGoal(s.n),have=Math.min(need,seasonProgress()),left=s.n*28-(Number(state.day)||1)+1,done=have>=need;return `<div class="season-goal" data-season="${s.n}"><div class="sg-head"><span>SEASON ${s.n} · ${left} ${left===1?'day':'days'} left</span><b>${label}</b></div><div class="sg-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${need}" aria-valuenow="${have}"><i style="width:${Math.round(have/need*100)}%"></i></div><p>${have} of ${need} · reward ${seasonReward(s.n).research} insight and ${money(seasonReward(s.n).cashM)}</p>${s.claimed?'<p class="sg-done">Claimed. A new goal comes with the next season.</p>':done?`<button data-testid="claim-season" onclick="claimSeason()">Claim the season reward</button>`:''}</div>`}
function claimSeason(){const s=state.season;if(!s||s.claimed||seasonProgress()<seasonGoal(s.n)[1])return;s.claimed=true;const rw=seasonReward(s.n);state.research=(Number(state.research)||0)+rw.research;state.cashM=Math.round(((Number(state.cashM)||0)+rw.cashM)*100)/100;state.seasonsWon=(Number(state.seasonsWon)||0)+1;log(`🏁 Season ${s.n} goal met: +${rw.research} insight and +${money(rw.cashM)}.`);save();render()}
const seasonRender=render;
render=function(){if(state.started&&checkSeason())save();seasonRender();if(!state.started)return;const goals=document.querySelector('.game-shell .week-goals');if(goals&&!document.querySelector('.game-shell .season-goal'))goals.insertAdjacentHTML('beforebegin',seasonHtml())};
// Partnerships: once the lab is Established, it picks one long-term partner. The choice lasts the whole game.
const PARTNERS={cloud:['Cloud provider','Compute market prices 20% lower for good'],academic:['University lab','+1 research insight on every accepted paper']};
function partnerOffered(){return !state.partner&&labTier(state.reputation)>=3}
function partnerHtml(){if(!partnerOffered())return '';return `<div class="partner-offer"><div class="po-head"><span>PARTNERSHIP · CHOOSE ONCE</span><b>Established labs take on one long-term partner.</b></div><div class="po-opts">${Object.entries(PARTNERS).map(([id,[name,gain]])=>`<button data-testid="partner-${id}" onclick="choosePartner('${id}')"><b>${name}</b><small>${gain}</small></button>`).join('')}</div></div>`}
function choosePartner(id){if(!partnerOffered()||!PARTNERS[id])return;state.partner=id;log(`🤝 New partner: ${PARTNERS[id][0]}. ${PARTNERS[id][1]}.`);save();render()}
function partnerBadge(){const p=PARTNERS[state.partner];return p?`<p class="partner-badge">Partner: <b>${p[0]}</b> · ${p[1].charAt(0).toLowerCase()+p[1].slice(1)}</p>`:''}
const partnerPrice=computePrice;
computePrice=function(day){const p=partnerPrice(day);return state.partner==='cloud'?Math.round(p*.8*100)/100:p};
const partnerPaper=submitPaper;
submitPaper=function(v){const before=Number(state.papers?.accepted)||0;partnerPaper(v);if(state.partner==='academic'&&(Number(state.papers?.accepted)||0)>before){state.research=(Number(state.research)||0)+1;log('🎓 Your university partner co-wrote it: +1 research insight.');save();render()}};
const partnerRender=render;
render=function(){partnerRender();if(!state.started)return;const goals=document.querySelector('.game-shell .week-goals');if(goals&&partnerOffered()&&!document.querySelector('.game-shell .partner-offer'))goals.insertAdjacentHTML('afterend',partnerHtml());const tier=document.querySelector('.game-shell .hud .lab-tier');if(tier&&state.partner&&!document.querySelector('.game-shell .partner-badge'))tier.insertAdjacentHTML('beforeend',partnerBadge())};
// Decision tray: when two or more choices wait on the home screen, a button under the header counts them and jumps to the first.
const DECISION_SELECTORS=['.launch-plan','.paper-choice','.lab-event','.funding-offer','.partner-offer','.season-goal [data-testid="claim-season"]'];
function waitingDecisions(root){return DECISION_SELECTORS.map(q=>root.querySelector('.game-shell '+q)).filter(Boolean)}
function decisionTrayHtml(n){return n<2?'':`<button class="decision-tray" data-testid="decision-tray" data-decisions="${n}" onclick="jumpToDecision()"><b>${n} decisions waiting</b><span>Go to the first ↓</span></button>`}
function jumpToDecision(){const first=waitingDecisions(document)[0];if(!first)return;const calm=!!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;(first.closest('.season-goal')||first).scrollIntoView({block:'center',behavior:calm?'auto':'smooth'})}
const trayRender=render;
render=function(){trayRender();if(!state.started)return;const hud=document.querySelector('.game-shell .hud');if(!hud||document.querySelector('.game-shell .decision-tray'))return;const html=decisionTrayHtml(waitingDecisions(document).length);if(html)hud.insertAdjacentHTML('afterend',html)};
// Specialists: from Seed-stage lab, hire up to three specialists once each. Each pays off on every model you ship.
const SPECIALISTS=[['scientist','Research scientist',.6,'+1 research insight per shipped model','+2 research insight per shipped model'],['infra','Infra lead',.5,'+2,000 H100h back per shipped model','+4,000 H100h back per shipped model'],['pr','PR lead',.4,'+1 reputation per shipped model','+2 reputation per shipped model'],['safety','Safety lead',.7,'passing a lab event costs nothing','passing a lab event also pays +1 reputation',3]];
function specialistReady(s){return labTier(state.reputation)>=(Number(s[5])||1)}
function specialistsOpen(){return labTier(state.reputation)>=1}
function hasSpecialist(id){return !!state.specialists?.[id]}
// Promotions open at Established lab: each hired specialist can be promoted once, for twice the hiring cost, to double what they add per ship.
function roleName(n){return /^[A-Z]{2}/.test(n)?n:n.charAt(0).toLowerCase()+n.slice(1)}
function aRole(n){const r=roleName(n);return `${/^[aeiou]/i.test(r)?'an':'a'} ${r}`}
function isPromoted(id){return !!state.promoted?.[id]}
function promotionsOpen(){return labTier(state.reputation)>=3}
function specialistHiredHtml(id,name,cost,gain,more){const cash=Number(state.cashM)||0;if(isPromoted(id))return `<div class="sp-hired promoted" data-specialist="${id}"><b>Senior ${roleName(name)}</b><small>Promoted · ${more}</small></div>`;const promo=promotionsOpen()?`<button class="sp-promote" data-testid="promote-${id}" onclick="promoteSpecialist('${id}')"${cash<cost*2?' disabled':''}>Promote for ${money(cost*2)}</button>`:'';return `<div class="sp-hired" data-specialist="${id}"><b>${name}</b><small>Hired · ${gain}</small>${promo}</div>`}
function promoteSpecialist(id){const s=SPECIALISTS.find(x=>x[0]===id);if(!s||!promotionsOpen()||!hasSpecialist(id)||isPromoted(id)||(Number(state.cashM)||0)<s[2]*2)return;state.cashM=Math.round(((Number(state.cashM)||0)-s[2]*2)*100)/100;state.promoted ||= {};state.promoted[id]=state.day||1;log(`🧑‍💼 Promoted your ${roleName(s[1])} for ${money(s[2]*2)}: ${s[4]}.`);save();render()}
function specialistsHtml(){if(!specialistsOpen())return '';const cash=Number(state.cashM)||0;return `<div class="specialists"><div class="sp-head"><b>Specialists</b><span>Hire each once. Each keeps paying off.</span></div><div class="sp-opts">${SPECIALISTS.filter(s=>hasSpecialist(s[0])||specialistReady(s)).map(([id,name,cost,gain,more])=>hasSpecialist(id)?specialistHiredHtml(id,name,cost,gain,more):`<button data-testid="hire-${id}" onclick="hireSpecialist('${id}')"${cash<cost?' disabled':''}><b>${name}</b><small>${money(cost)} · ${gain}</small></button>`).join('')}</div></div>`}
function hireSpecialist(id){const s=SPECIALISTS.find(x=>x[0]===id);if(!s||!specialistsOpen()||!specialistReady(s)||hasSpecialist(id)||(Number(state.cashM)||0)<s[2])return;state.cashM=Math.round(((Number(state.cashM)||0)-s[2])*100)/100;state.specialists ||= {};state.specialists[id]=state.day||1;state.employees=(Number(state.employees)||0)+1;log(`🧑‍💼 Hired ${aRole(s[1])} for ${money(s[2])}: ${s[3]}.`);save();render()}
function specialistShipBonus(){const parts=[],k=id=>isPromoted(id)?2:1;if(hasSpecialist('scientist')){state.research=(Number(state.research)||0)+k('scientist');parts.push(`+${k('scientist')} research insight`)}if(hasSpecialist('infra')){state.compute=(Number(state.compute)||0)+2000*k('infra');parts.push(`+${fmt(2000*k('infra'),0)} H100h`)}if(hasSpecialist('pr')){state.reputation=(Number(state.reputation)||0)+k('pr');parts.push(`+${k('pr')} reputation`)}if(parts.length)log(`🧑‍💼 Your specialists added ${parts.join(', ')}.`);return parts.length}
const specialistCompleteRun=completeRun;
completeRun=function(){const before=(state.models||[]).length;const out=specialistCompleteRun.apply(this,arguments);if((state.models||[]).length>before){specialistShipBonus();save()}return out};
const specialistRender=render;
render=function(){specialistRender();if(!state.started)return;const anchor=document.querySelector('.game-shell .compute-market');if(anchor&&specialistsOpen()&&!document.querySelector('.game-shell .specialists'))anchor.insertAdjacentHTML('afterend',specialistsHtml())};
// The weekly recap also says where the season goal stands, so the next week has a target.
function recapSeasonLine(){const s=state.season;if(!s)return '';const [,need,label]=seasonGoal(s.n),have=Math.min(need,seasonProgress()),left=s.n*28-(Number(state.day)||1)+1;return `<p class="wr-season">${s.claimed?`Season ${s.n} reward claimed.`:have>=need?`Season ${s.n} goal met: claim the reward.`:`Season ${s.n}: ${label.charAt(0).toLowerCase()+label.slice(1)} · ${have} of ${need} · ${left} ${left===1?'day':'days'} left`}</p>`}
const recapSeasonHtml=weekRecapHtml;
weekRecapHtml=function(){const html=recapSeasonHtml();if(!html)return html;return html.replace(/<\/div>$/,recapSeasonLine()+'</div>')};
// Return visits: the first open on each new calendar day pays a research insight, and every seventh return day pays 3. Days are counted, never lost.
function localDayKey(d){const x=d||new Date();return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`}
function returnBonusFor(n){return n%7===0?3:1}
function checkReturnVisit(today){const last=state.visitDay;if(!last){state.visitDay=today;state.visitDays=1;return false}if(today<=last)return false;state.visitDay=today;state.visitDays=(Number(state.visitDays)||1)+1;const n=state.visitDays,bonus=returnBonusFor(n);state.research=(Number(state.research)||0)+bonus;state.returnVisit={n,bonus};log(`☀️ Welcome back: return day ${n} paid +${bonus} research insight.`);return true}
function returnVisitHtml(){const r=state.returnVisit;if(!r)return '';const next=r.n+1,nb=returnBonusFor(next),toSeven=7-(r.n%7);return `<div class="return-visit" data-visit="${r.n}"><div class="rv-head"><span>WELCOME BACK · DAY ${r.n}</span><button data-testid="visit-close" onclick="closeReturnVisit()" aria-label="Close the welcome back card">Done</button></div><p><b>+${r.bonus} research insight</b> for coming back today. ${nb>1?`Tomorrow’s visit pays +${nb}.`:`Day ${r.n+toSeven} pays +3.`}</p></div>`}
function closeReturnVisit(){state.returnVisit=null;save();render()}
const visitRender=render;
render=function(){if(state.started&&checkReturnVisit(localDayKey()))save();visitRender();if(!state.started||!state.returnVisit)return;const goals=document.querySelector('.game-shell .week-goals');if(goals&&!document.querySelector('.game-shell .return-visit'))goals.insertAdjacentHTML('beforebegin',returnVisitHtml())};
// Score chart: beside the record against Helix, the last eight models as bars, each with a tick for the Helix score it shipped against.
function scoreChartHtml(){const ms=(state.models||[]).filter(m=>Number.isFinite(Number(m.score))&&Number.isFinite(Number(m.rival))).slice(-8);if(ms.length<2)return '';const max=Math.max(...ms.map(m=>Math.max(Number(m.score),Number(m.rival))))||1,pct=v=>Math.round(Number(v)/max*100);const cols=ms.map(m=>{const win=Number(m.score)>Number(m.rival);return `<div class="sc-col${win?' win':''}" title="${esc(m.name||'Model')}: ${Math.round(m.score)} vs Helix ${Math.round(m.rival)}"><i class="sc-bar" style="height:${pct(m.score)}%"></i><i class="sc-tick" style="bottom:${pct(m.rival)}%"></i></div>`}).join('');return `<div class="score-chart" role="img" aria-label="Last ${ms.length} models: ${ms.filter(m=>Number(m.score)>Number(m.rival)).length} beat the Helix score they shipped against">${cols}</div><p class="sc-key">Bars: your models · ticks: Helix when each shipped</p>`}
const chartRecordHtml=helixRecordHtml;
helixRecordHtml=function(){const h=chartRecordHtml();return h?h+scoreChartHtml():h};
// Lab story: the moments that change the lab (a new standing, a season goal, an honor, a partner) are kept with their week, newest first.
function addStory(text){if(!Array.isArray(state.story))state.story=[];state.story.unshift({w:weekNumber(state.day),text});state.story=state.story.slice(0,20)}
function labStoryHtml(){const s=Array.isArray(state.story)?state.story:[];if(!s.length)return '';const rows=s.slice(0,8).map(x=>`<li><span>Week ${Number(x.w)||1}</span>${esc(x.text)}</li>`).join('');return `<details class="lab-story"><summary><b>Lab story</b><span>${s.length} ${s.length===1?'moment':'moments'} · latest: ${esc(s[0].text)}</span></summary><ol>${rows}</ol></details>`}
const storyTier=checkLabTier;
checkLabTier=function(){const out=storyTier.apply(this,arguments);if(out){const n=LAB_TIERS[state.tierSeen][1];addStory(`Became ${/^[AEIOU]/.test(n)?'an':'a'} ${n}`)}return out};
const storySeason=claimSeason;
claimSeason=function(){const s=state.season,was=!!(s&&s.claimed);storySeason.apply(this,arguments);if(s&&!was&&s.claimed){addStory(`Met the season ${s.n} goal`);save();render()}};
const storyHonor=claimHonor;
claimHonor=function(id){const before=Object.keys((state.honors&&state.honors.claimed)||{}).length;storyHonor.apply(this,arguments);const h=LAB_HONORS.find(x=>x.id===id);if(h&&Object.keys((state.honors&&state.honors.claimed)||{}).length>before){addStory(`Earned the ${h.name} honor`);save();render()}};
const storyPartner=choosePartner;
choosePartner=function(id){const had=state.partner;storyPartner.apply(this,arguments);if(!had&&state.partner&&PARTNERS[state.partner]){addStory(`Partnered with ${PARTNERS[state.partner][0]}`);save();render()}};
const storyRender=render;
render=function(){storyRender();if(!state.started)return;const honors=document.querySelector('.game-shell .models.panel .honors');if(honors&&!document.querySelector('.game-shell .lab-story')){const html=labStoryHtml();if(html)honors.insertAdjacentHTML('beforebegin',html)}};
// The weekly recap names next week's lab event, so there is something to plan for.
function recapNextEventLine(){const r=state.weekRecap;if(!r)return '';const w=(Number(r.week)||1)+2;return `<p class="wr-next">Next week’s event: ${eventFor(w).title}</p>`}
const recapNextHtml=weekRecapHtml;
weekRecapHtml=function(){const html=recapNextHtml();if(!html)return html;return html.replace(/<\/div>$/,recapNextEventLine()+'</div>')};
// Ship moments in the lab story: the first model to beat Helix, and the 5th, 10th, 25th and 50th model shipped.
const STORY_SHIPS=[5,10,25,50];
function shipStory(){const ms=state.models||[],m=ms[ms.length-1];if(!m)return 0;let n=0;const beats=x=>Number.isFinite(Number(x.rival))&&Number(x.score)>Number(x.rival);if(beats(m)&&ms.filter(beats).length===1){addStory(`${m.name||'A model'} beat Helix for the first time`);n++}if(STORY_SHIPS.includes(ms.length)){addStory(`Shipped model number ${ms.length}`);n++}return n}
const storyCompleteRun=completeRun;
completeRun=function(){const before=(state.models||[]).length;const out=storyCompleteRun.apply(this,arguments);if((state.models||[]).length>before&&shipStory())save();return out};
// Team moments in the lab story: each specialist hired and each one promoted.
const storyHire=hireSpecialist;
hireSpecialist=function(id){const had=hasSpecialist(id);storyHire.apply(this,arguments);const s=SPECIALISTS.find(x=>x[0]===id);if(s&&!had&&hasSpecialist(id)){addStory(`Hired ${aRole(s[1])}`);save()}};
const storyPromote=promoteSpecialist;
promoteSpecialist=function(id){const had=isPromoted(id);storyPromote.apply(this,arguments);const s=SPECIALISTS.find(x=>x[0]===id);if(s&&!had&&isPromoted(id)){addStory(`Promoted the ${roleName(s[1])}`);save()}};
// Lab upgrades open at Rising lab: buy each once, and each pays every week from then on.
const LAB_UPGRADES=[['cluster','GPU cluster wing',1,{compute:1500},'+1,500 H100h every week','+3,000 H100h every week'],['evals','In-house eval suite',.8,{research:1},'+1 research insight every week','+2 research insight every week'],['comms','Comms team',.6,{reputation:1},'+1 reputation every week','+2 reputation every week']];
function upgradesOpen(){return labTier(state.reputation)>=2}
function hasUpgrade(id){return !!state.upgrades?.[id]}
// From Frontier contender, each built upgrade can be expanded once, for twice its cost, to double its weekly pay.
function expansionsOpen(){return labTier(state.reputation)>=4}
function isExpanded(id){return !!state.expanded?.[id]}
function upgradeBuiltHtml(id,name,cost,gain,more){if(isExpanded(id))return `<div class="sp-hired promoted" data-upgrade="${id}"><b>${name}, expanded</b><small>Expanded · ${more}</small></div>`;const cash=Number(state.cashM)||0,btn=expansionsOpen()?`<button class="sp-promote" data-testid="expand-${id}" onclick="expandUpgrade('${id}')"${cash<cost*2?' disabled':''}>Expand for ${money(cost*2)}</button>`:'';return `<div class="sp-hired" data-upgrade="${id}"><b>${name}</b><small>Built · ${gain}</small>${btn}</div>`}
function expandUpgrade(id){const u=LAB_UPGRADES.find(x=>x[0]===id);if(!u||!expansionsOpen()||!hasUpgrade(id)||isExpanded(id)||(Number(state.cashM)||0)<u[2]*2)return;state.cashM=Math.round(((Number(state.cashM)||0)-u[2]*2)*100)/100;state.expanded ||= {};state.expanded[id]=weekNumber(state.day);const nm=u[1].charAt(0).toLowerCase()+u[1].slice(1);log(`🏗️ Expanded the ${nm} for ${money(u[2]*2)}: ${u[5]}.`);if(typeof addStory==='function')addStory(`Expanded the ${nm}`);save();render()}
function upgradesHtml(){if(!upgradesOpen())return '';const cash=Number(state.cashM)||0;return `<div class="lab-upgrades"><div class="sp-head"><b>Lab upgrades</b><span>Buy each once. Each pays every week.</span></div><div class="sp-opts">${LAB_UPGRADES.map(([id,name,cost,,gain,more])=>hasUpgrade(id)?upgradeBuiltHtml(id,name,cost,gain,more):`<button data-testid="upgrade-${id}" onclick="buyUpgrade('${id}')"${cash<cost?' disabled':''}><b>${name}</b><small>${money(cost)} · ${gain}</small></button>`).join('')}</div></div>`}
function buyUpgrade(id){const u=LAB_UPGRADES.find(x=>x[0]===id);if(!u||!upgradesOpen()||hasUpgrade(id)||(Number(state.cashM)||0)<u[2])return;state.cashM=Math.round(((Number(state.cashM)||0)-u[2])*100)/100;state.upgrades ||= {};state.upgrades[id]=weekNumber(state.day);if(!Number.isFinite(Number(state.upgradeWeek)))state.upgradeWeek=weekNumber(state.day);log(`🏗️ Built the ${u[1].charAt(0).toLowerCase()+u[1].slice(1)} for ${money(u[2])}: ${u[4]}.`);if(typeof addStory==='function')addStory(`Built the ${u[1].charAt(0).toLowerCase()+u[1].slice(1)}`);save();render()}
function payUpgrades(){const w=weekNumber(state.day),last=Number(state.upgradeWeek);if(!Number.isFinite(last))return false;if(w<=last)return false;const weeks=w-last;state.upgradeWeek=w;const owned=LAB_UPGRADES.filter(u=>hasUpgrade(u[0]));if(!owned.length)return false;const total={};for(const u of owned)for(const [k,v] of Object.entries(u[3]))total[k]=(total[k]||0)+v*weeks*(isExpanded(u[0])?2:1);for(const [k,v] of Object.entries(total))state[k]=(Number(state[k])||0)+v;log(`🏗️ Lab upgrades paid for week ${w}: ${eventPhrase(total,'+')}.`);return true}
const upgradeRender=render;
render=function(){if(state.started&&payUpgrades())save();upgradeRender();if(!state.started||!upgradesOpen())return;const anchor=document.querySelector('.game-shell .specialists')||document.querySelector('.game-shell .compute-market');if(anchor&&!document.querySelector('.game-shell .lab-upgrades'))anchor.insertAdjacentHTML('afterend',upgradesHtml())};
// Contracts: every third week a client offers cash within two weeks, alternating between a model that beats your best score by 3 and two new models. Turning one down or missing it costs nothing.
function contractFor(w){const tier=labTier(state.reputation);if((w/3)%2===0)return {kind:'pair',week:w,until:w+2,need:2,base:(state.models||[]).length,rewardM:Math.round((.3+.1*tier)*100)/100,status:'offered'};const best=Math.round(bestModelScore());return {week:w,until:w+2,need:best+3,rewardM:Math.round((.4+.1*tier)*100)/100,status:'offered'}}
function offerContract(){const w=weekNumber(state.day),c=state.contract;if(c&&c.status==='active'&&w>c.until){log(c.kind==='pair'?'📝 The two-model contract lapsed. No penalty.':`📝 The contract for a ${c.need}-score model lapsed. No penalty.`);state.contract=null;return true}if(c&&c.status==='offered'&&w>c.week){state.contract=null;return true}if(state.contract||w<3||w%3!==0||(Number(state.contractWeek)||0)>=w||!(state.models||[]).length)return false;state.contract=contractFor(w);state.contractWeek=w;return true}
function contractHtml(){const c=state.contract;if(!c)return '';const pair=c.kind==='pair',ask=pair?'Ship 2 models':`Ship a model scoring ${c.need} or more`;if(c.status==='active'){const done=pair?Math.max(0,(state.models||[]).length-(Number(c.base)||0)):0;return `<div class="contract contract-active" data-contract="${c.need}"><div class="ct-head"><span>CONTRACT · UNTIL WEEK ${c.until}</span><b>${ask}</b></div><p>Pays ${money(c.rewardM)} when ${pair?'the second one ships':'it ships'}. ${pair?`${done} of 2 shipped so far.`:`Your best so far is ${Math.round(bestModelScore())}.`}</p></div>`}return `<div class="contract contract-offer" data-contract="${c.need}"><div class="ct-head"><span>WEEK ${c.week} CONTRACT</span><b>${pair?`A client wants 2 new models by the end of week ${c.until}`:`A client wants a model scoring ${c.need} or more by the end of week ${c.until}`}</b></div><div class="le-opts"><button data-testid="contract-take" onclick="answerContract('take')"><b>Take the contract</b><small>Pays ${money(c.rewardM)} on delivery · nothing lost if you miss</small></button><button data-testid="contract-pass" onclick="answerContract('pass')"><b>Pass</b><small>Nothing changes</small></button></div></div>`}
function answerContract(a){const c=state.contract;if(!c||c.status!=='offered'||(a!=='take'&&a!=='pass'))return;if(a==='take'){c.status='active';log(c.kind==='pair'?`📝 Took a contract: 2 new models by the end of week ${c.until} for ${money(c.rewardM)}.`:`📝 Took a contract: a ${c.need}-score model by the end of week ${c.until} for ${money(c.rewardM)}.`)}else{state.contract=null;log('📝 Passed on a contract.')}save();render()}
function deliverContract(){const c=state.contract,ms=state.models||[],m=ms[ms.length-1];if(!c||c.status!=='active'||!m||weekNumber(state.day)>c.until)return false;const pair=c.kind==='pair';if(pair?ms.length-(Number(c.base)||0)<2:Number(m.score)<c.need)return false;state.cashM=Math.round(((Number(state.cashM)||0)+c.rewardM)*100)/100;state.contractsDone=(Number(state.contractsDone)||0)+1;log(pair?`📝 Contract delivered: two new models shipped. +${money(c.rewardM)}.`:`📝 Contract delivered: ${m.name||'your model'} scored ${Math.round(m.score)}. +${money(c.rewardM)}.`);if(typeof addStory==='function')addStory(pair?'Delivered a two-model contract':`Delivered a contract with ${m.name||'a model'}`);state.contract=null;return true}
const contractCompleteRun=completeRun;
completeRun=function(){const before=(state.models||[]).length;const out=contractCompleteRun.apply(this,arguments);if((state.models||[]).length>before&&deliverContract())save();return out};
DECISION_SELECTORS.push('.contract-offer');
const contractRender=render;
render=function(){if(state.started&&offerContract())save();contractRender();if(!state.started||!state.contract)return;const goals=document.querySelector('.game-shell .week-goals');if(goals&&!document.querySelector('.game-shell .contract'))goals.insertAdjacentHTML('afterend',contractHtml())};
// Lab HQ: a small drawing of the lab at the top of the models panel. The main building grows with each standing, and upgrades, specialists and a partner each add to it.
function labHqParts(){const tier=labTier(state.reputation),ups=LAB_UPGRADES.filter(u=>hasUpgrade(u[0])).map(u=>u[0]),sps=SPECIALISTS.filter(s=>hasSpecialist(s[0])).map(s=>({id:s[0],senior:isPromoted(s[0])}));return {tier,ups,sps,partner:state.partner&&PARTNERS[state.partner]?state.partner:null,name:String(state.company||'').slice(0,18)}}
function labHqSvg(p){const G=96,w=140+p.tier*16,h=42+p.tier*7,x=160-w/2,y=G-h,rows=p.tier?1+Math.floor(p.tier/2):0,cols=2+Math.floor(p.tier/2);let win='';for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){const ww=(w-16)/cols-5,wh=Math.min(9,(h-22)/rows-3);win+=`<rect class="hq-win" x="${(x+10+c*((w-16)/cols)).toFixed(1)}" y="${(y+6+r*((h-22)/rows)).toFixed(1)}" width="${ww.toFixed(1)}" height="${wh.toFixed(1)}" rx="1"/>`}const door=p.tier===0?`<rect class="hq-door" x="140" y="76" width="40" height="20"/><path class="hq-line" d="M140 82h40M140 88h40"/>`:`<rect class="hq-door" x="153" y="84" width="14" height="12" rx="1"/>`;const has=id=>p.ups.includes(id);const wing=has('cluster')?`<g class="hq-wing" data-hq="cluster"><rect x="${x-40}" y="${G-36}" width="36" height="36" rx="2"/><path class="hq-led" d="M${x-35} ${G-28}h26M${x-35} ${G-19}h26M${x-35} ${G-10}h26"/></g>`:'';const annex=has('evals')?`<g class="hq-annex" data-hq="evals"><rect x="${x+w+4}" y="${G-26}" width="36" height="26" rx="2"/><path d="M${x+w+8} ${G-26}a14 11 0 0 1 28 0z"/></g>`:'';const mast=has('comms')?`<g class="hq-mast" data-hq="comms"><path class="hq-line" d="M${x+w-14} ${y}v-6"/><circle cx="${x+w-14}" cy="${y-8}" r="3"/></g>`:'';const flag=p.partner?`<g class="hq-flag" data-hq="partner"><path class="hq-line" d="M${x+12} ${y}v-10"/><path d="M${x+12} ${y-10}h11l-3 4 3 4h-11z"/></g>`:'';const px=i=>i<3?184+i*13:136-(i-3)*13;const people=p.sps.map((s,i)=>`<g class="hq-person${s.senior?' senior':''}" data-hq="${s.id}"><circle cx="${px(i)}" cy="84" r="3.5"/><rect x="${px(i)-3.5}" y="88" width="7" height="8" rx="2"/></g>`).join('');const sky=[[22,14],[58,30],[262,12],[298,34],[284,22]].map(([a,b])=>`<circle class="hq-star" cx="${a}" cy="${b}" r="1.2"/>`).join('');const sign=p.name?`<text class="hq-sign" x="160" y="106" text-anchor="middle">${esc(p.name)}</text>`:'';return `<svg viewBox="0 0 320 110" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${sky}<rect class="hq-ground" x="0" y="${G}" width="320" height="14"/>${wing}${annex}<rect class="hq-main" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>${win}${door}${mast}${flag}${sign}${people}</svg>`}
function labHqHtml(){const p=labHqParts(),name=LAB_TIERS[p.tier][1],sp=p.sps.length;const cap=`${name} · ${p.ups.length} of 3 upgrades · ${sp} ${sp===1?'specialist':'specialists'}${p.partner?` · ${PARTNERS[p.partner][0]}`:''}`;return `<div class="lab-hq" data-hq-tier="${p.tier}" role="img" aria-label="Your lab: ${cap}">${labHqSvg(p)}<p class="hq-cap">${cap}</p></div>`}
const hqRender=render;
render=function(){hqRender();if(!state.started)return;const title=document.querySelector('.game-shell .models.panel .panel-title');if(title&&!document.querySelector('.game-shell .lab-hq'))title.insertAdjacentHTML('afterend',labHqHtml())};
// A cheap compute week you can still buy in counts as a waiting decision, so the tray points at it.
function cheapComputeNow(){const p=computePrice(state.day);return computeMood(p)==='cheap'&&lotsLeft()>0&&(Number(state.cashM)||0)>=p}
DECISION_SELECTORS.push('.compute-market.cheap-now');
const cheapRender=render;
render=function(){cheapRender();if(!state.started)return;const m=document.querySelector('.game-shell .compute-market');if(m)m.classList.toggle('cheap-now',cheapComputeNow())};
// What's new: a returning lab sees one card listing what this update added, until it taps Got it.
const WHATS_NEW={id:'lab-league',items:['A lab league against Helix, Northwind AI and Quill Labs: leading it the first time pays +2 reputation','Lab focus: pick research, revenue or reputation, and each new week pays it','Team morale: an all-nighter costs morale, which comes back 1 a week','A Helix challenge each season, bigger rewards in later seasons, and upgrade expansions']};
function whatsNewDue(){return !!state.started&&state.seenNew!==WHATS_NEW.id&&((state.models||[]).length>0||(Number(state.day)||1)>1)}
function whatsNewHtml(){if(!whatsNewDue())return '';return `<div class="whats-new" data-new="${WHATS_NEW.id}"><div class="wn-head"><span>NEW IN THIS UPDATE</span><button data-testid="new-close" onclick="closeWhatsNew()" aria-label="Close what's new">Got it</button></div><ul>${WHATS_NEW.items.map(x=>`<li>${x}</li>`).join('')}</ul></div>`}
function closeWhatsNew(){state.seenNew=WHATS_NEW.id;save();render()}
const newRender=render;
render=function(){newRender();if(!whatsNewDue())return;const goals=document.querySelector('.game-shell .week-goals');if(goals&&!document.querySelector('.game-shell .whats-new'))goals.insertAdjacentHTML('beforebegin',whatsNewHtml())};
// Lab records: personal bests worked out from the save, folded under the lab story.
function labRecords(){const ms=(state.models||[]);let best=0,run=0;for(const m of ms){if(Number.isFinite(Number(m.rival))&&Number(m.score)>Number(m.rival)){run++;best=Math.max(best,run)}else run=0}return [['Models shipped',ms.length],['Best model score',Math.round(ms.reduce((a,m)=>Math.max(a,Number(m.score)||0),0))],['Longest win run over Helix',best],['Seasons won',Number(state.seasonsWon)||0],['Contracts delivered',Number(state.contractsDone)||0],['Honors claimed',Object.keys(state.honors?.claimed||{}).length],['Code Lab bugs fixed',Object.keys(state.codeLab?.rewarded||{}).length]]}
function labRecordsHtml(){const ms=state.models||[];if(!ms.length)return '';const rows=labRecords();return `<details class="lab-records"><summary><b>Lab records</b><span>Best score ${rows[1][1]} · ${rows[0][1]} ${rows[0][1]===1?'model':'models'} shipped</span></summary><dl>${rows.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></details>`}
const recordsRender=render;
render=function(){recordsRender();if(!state.started)return;const honors=document.querySelector('.game-shell .models.panel .honors');if(honors&&!document.querySelector('.game-shell .lab-records')){const html=labRecordsHtml();if(html)honors.insertAdjacentHTML('beforebegin',html)}};
// A full specialist team (all three hired) adds one research insight each week.
function fullTeam(){return SPECIALISTS.slice(0,3).every(s=>hasSpecialist(s[0]))}
function payTeamBonus(){const w=weekNumber(state.day);if(!fullTeam()){return false}const last=Number(state.teamBonusWeek);if(!Number.isFinite(last)){state.teamBonusWeek=w;return false}if(w<=last)return false;const weeks=w-last;state.teamBonusWeek=w;state.research=(Number(state.research)||0)+weeks;log(`🧑‍💼 Your full specialist team added +${weeks} research insight for week ${w}.`);return true}
const teamRender=render;
render=function(){if(state.started&&payTeamBonus())save();teamRender();if(!state.started||!fullTeam())return;const head=document.querySelector('.game-shell .specialists .sp-head span');if(head&&!head.dataset.team){head.dataset.team='1';head.textContent='Full team: +1 research insight every week, on top of what each adds per ship.'}};
// The welcome-back card shows the week of return days as seven dots, the seventh marked as the +3 day.
function visitDotsHtml(n){const pos=((Number(n)||1)-1)%7+1;let d='';for(let i=1;i<=7;i++)d+=`<i class="${i<=pos?'on':''}${i===7?' big':''}"></i>`;return `<div class="rv-dots" role="img" aria-label="Return day ${pos} of 7 toward the +3 day">${d}</div>`}
const dotsVisitHtml=returnVisitHtml;
returnVisitHtml=function(){const h=dotsVisitHtml();if(!h||!state.returnVisit)return h;return h.replace(/<\/div>$/,visitDotsHtml(state.returnVisit.n)+'</div>')};
// A safety lead covers the cost of passing a lab event; promoted, a pass also pays +1 reputation.
const safetyAnswer=answerLabEvent;
answerLabEvent=function(c){const e=state.labEvent&&LAB_EVENTS.find(x=>x.id===state.labEvent.id);if(c!=='pass'||!e||!hasSpecialist('safety'))return safetyAnswer.apply(this,arguments);const keep={};for(const k of Object.keys(e.skip||{}))keep[k]=state[k];const out=safetyAnswer.apply(this,arguments);for(const [k,v] of Object.entries(keep))state[k]=v;const bonus=isPromoted('safety')?1:0;if(bonus)state.reputation=(Number(state.reputation)||0)+1;if(e.skip||bonus){log(`🧑‍💼 Your safety lead ${e.skip?'covered the cost of passing':'handled the pass'}${bonus?' and earned +1 reputation':''}.`);save()}return out};
// Next standing: the lab tier shows what the next standing pays and opens.
function nextUnlocks(t){const out=[];if(t===2)out.push('lab upgrades');const sp=SPECIALISTS.filter(s=>(Number(s[5])||1)===t);if(sp.length>1)out.push('specialists to hire');else if(sp.length)out.push(aRole(sp[0][1]));return out}
function nextStandingHtml(){const t=labTier(state.reputation),n=LAB_TIERS[t+1];if(!n)return '';const u=nextUnlocks(t+1);return `<p class="lt-next" data-next-tier="${t+1}">At ${n[1]}: +${t+1} research insight${u.length?` and ${u.join(' and ')}`:''}</p>`}
const nextTierHtml=labTierHtml;
labTierHtml=function(){const h=nextTierHtml();const extra=nextStandingHtml();return extra?h.replace(/<\/div>$/,extra+'</div>'):h};
// Team morale: an all-nighter costs 2 of 5 morale, morale comes back 1 a week, and a tired team cannot pull another.
const MORALE_MAX=5,MORALE_CRUNCH=2;
function morale(){const m=Number(state.morale);return Number.isFinite(m)?Math.max(0,Math.min(MORALE_MAX,m)):MORALE_MAX}
function restMorale(){const w=weekNumber(state.day),last=Number(state.moraleWeek);if(!Number.isFinite(last)){state.moraleWeek=w;return false}if(w<=last)return false;state.moraleWeek=w;const before=morale();state.morale=Math.min(MORALE_MAX,before+(w-last));if(state.morale>before&&before<MORALE_MAX)log(`🙂 Team morale is back to ${state.morale} of ${MORALE_MAX}.`);return true}
const moraleCanCrunch=canCrunch;
canCrunch=function(r){return moraleCanCrunch(r)&&morale()>=MORALE_CRUNCH};
const moraleCrunchHtml=crunchHtml;
crunchHtml=function(r){if(moraleCanCrunch(r)&&morale()<MORALE_CRUNCH)return `<div class="run-crunch tired" data-run-crunch data-morale="${morale()}"><button data-testid="run-crunch" disabled><b>Team is tired</b><small>Morale ${morale()} of ${MORALE_MAX}. An all-nighter needs ${MORALE_CRUNCH}, and morale comes back 1 a week.</small></button></div>`;const h=moraleCrunchHtml(r);return h?h.replace('</small>',` · morale ${morale()} of ${MORALE_MAX}</small>`):h};
const moraleCrunchRun=crunchRun;
crunchRun=function(){const before=Number(state.crunches)||0;const out=moraleCrunchRun.apply(this,arguments);if((Number(state.crunches)||0)>before){if(!Number.isFinite(Number(state.moraleWeek)))state.moraleWeek=weekNumber(state.day);state.morale=Math.max(0,morale()-MORALE_CRUNCH);log(`😮‍💨 Team morale fell to ${state.morale} of ${MORALE_MAX}. It comes back 1 a week.`);save();render()}return out};
const moraleRender=render;
render=function(){if(state.started&&restMorale())save();moraleRender()};
// Lab league: your best model against Helix and two other labs whose scores follow Helix week by week.
const LEAGUE_LABS=[['Northwind AI',.94,5],['Quill Labs',.88,3]];
function leagueRows(){const ms=(state.models||[]).filter(m=>Number.isFinite(Number(m.score)));if(!ms.length)return [];const you=Math.round(ms.reduce((a,m)=>Math.max(a,Number(m.score)),0));const riv=ms.filter(m=>Number.isFinite(Number(m.rival)));const helix=Math.round(riv.length?Number(riv[riv.length-1].rival):you);const w=weekNumber(state.day);const rows=[[state.company||'Your lab',you,true],['Helix',helix,false],...LEAGUE_LABS.map(([n,k,p])=>[n,Math.round(helix*k)+(w%p)+leagueBoost(n,w),false])];return rows.sort((a,b)=>b[1]-a[1]||(b[2]?1:0)-(a[2]?1:0))}
function leagueRank(){const rows=leagueRows();return rows.findIndex(r=>r[2])+1}
function leagueHtml(){const rows=leagueRows();if(!rows.length)return '';const k=leagueRank();return `<div class="lab-league" data-rank="${k}"><div class="lg-head"><b>Lab league</b><span>${k===1?'You lead the league':`You are #${k} of ${rows.length}`}${state.leagueTop?'':' · first time at #1 pays +2 reputation'}</span></div><ol>${rows.map(([n,s,me],i)=>`<li${me?' class="me"':''}><span>${i+1}</span><b>${esc(String(n).slice(0,18))}</b><i>${s}</i></li>`).join('')}</ol></div>`}
function checkLeagueTop(){if(state.leagueTop||leagueRank()!==1)return false;state.leagueTop=true;state.reputation=(Number(state.reputation)||0)+2;log(`🏆 ${state.company||'Your lab'} leads the lab league for the first time: +2 reputation.`);return true}
const leagueCompleteRun=completeRun;
completeRun=function(){const before=(state.models||[]).length;const out=leagueCompleteRun.apply(this,arguments);if((state.models||[]).length>before&&checkLeagueTop())save();return out};
const leagueRender=render;
render=function(){if(state.started&&checkLeagueTop())save();leagueRender();if(!state.started)return;const at=document.querySelector('.game-shell .models.panel .h2h')||document.querySelector('.game-shell .models.panel .lab-hq');if(at&&!document.querySelector('.game-shell .lab-league')){const html=leagueHtml();if(html)at.insertAdjacentHTML('afterend',html)}};
// Weekly focus: pick what the lab leans into, and each new week pays it.
const LAB_FOCI=[['research','Research','+1 research insight a week',{research:1}],['revenue','Revenue','+$0.20M cash a week',{cashM:.2}],['reputation','Reputation','+1 reputation a week',{reputation:1}],['talent','Talent','+1 team morale a week',{morale:1}]];
function focusOf(){return LAB_FOCI.find(f=>f[0]===state.labFocus)||null}
function payFocus(){const f=focusOf(),w=weekNumber(state.day),last=Number(state.focusWeek);if(!f)return false;if(!Number.isFinite(last)){state.focusWeek=w;return false}if(w<=last)return false;const weeks=w-last;state.focusWeek=w;const add={};for(const [k,v] of Object.entries(f[3]))add[k]=Math.round(v*weeks*100)/100;for(const [k,v] of Object.entries(add))state[k]=k==='morale'?Math.min(MORALE_MAX,morale()+v):Math.round(((Number(state[k])||0)+v)*100)/100;state.focusPaid ||= {};for(const [k,v] of Object.entries(add))state.focusPaid[k]=Math.round(((Number(state.focusPaid[k])||0)+v)*100)/100;log(`🎯 ${f[1]} focus paid for week ${w}: ${eventPhrase(add,'+')}.`);return true}
function chooseFocus(id){const f=LAB_FOCI.find(x=>x[0]===id);if(!f||state.labFocus===id)return;const first=!state.labFocus;state.labFocus=id;if(first||!Number.isFinite(Number(state.focusWeek)))state.focusWeek=weekNumber(state.day);log(`🎯 Lab focus set to ${f[1].toLowerCase()}: ${f[2]}.`);save();render()}
function focusHtml(){if(!(state.models||[]).length)return '';const cur=focusOf();return `<div class="lab-focus" data-focus="${cur?cur[0]:''}"><div class="lf-head"><b>Lab focus</b><span>${cur?`${cur[1]}: pays at the start of each week. You can switch any time.`:'Pick one. It pays at the start of each week.'}</span></div><div class="lf-opts">${LAB_FOCI.map(f=>`<button data-testid="focus-${f[0]}" aria-pressed="${cur&&cur[0]===f[0]?'true':'false'}" onclick="chooseFocus('${f[0]}')"><b>${f[1]}</b><small>${f[2]}</small></button>`).join('')}</div></div>`}
const focusRender=render;
render=function(){if(state.started&&payFocus())save();focusRender();if(!state.started)return;const goals=document.querySelector('.game-shell .week-goals');if(goals&&!document.querySelector('.game-shell .lab-focus')){const html=focusHtml();if(html)goals.insertAdjacentHTML('afterend',html)}};
// Trophy shelf: each claimed honor puts a small cup on the lab's roof, up to six.
const shelfHqParts=labHqParts;
labHqParts=function(){const p=shelfHqParts();p.trophies=Math.min(6,Object.keys(state.honors?.claimed||{}).length);return p};
function hqTrophiesSvg(p){const n=Number(p.trophies)||0;if(!n)return '';const y=96-(42+p.tier*7);let g='';for(let i=0;i<n;i++){const cx=160+(i-(n-1)/2)*11;g+=`<g class="hq-trophy"><path d="M${cx-3.5} ${y-9}h7v2.5a3.5 3.5 0 0 1-7 0z"/><rect x="${cx-1}" y="${y-4}" width="2" height="2"/><rect x="${cx-3}" y="${y-2}" width="6" height="2" rx=".5"/></g>`}return `<g class="hq-trophies" data-hq-trophies="${n}">${g}</g>`}
const shelfHqSvg=labHqSvg;
labHqSvg=function(p){return shelfHqSvg(p).replace(/<\/svg>$/,hqTrophiesSvg(p)+'</svg>')};
const shelfHqHtml=labHqHtml;
labHqHtml=function(){const h=shelfHqHtml(),n=Math.min(6,Object.keys(state.honors?.claimed||{}).length);if(!n)return h;const add=` · ${n} ${n===1?'honor':'honors'}`;return h.replace(/(aria-label="Your lab: [^"]*)"/,`$1${add}"`).replace(/<\/p><\/div>$/,`${add}</p></div>`)};
// Helix challenge: each season Helix posts a score; ship a model above it that season for +2 reputation.
function bestScore(){return Math.round((state.models||[]).reduce((a,m)=>Math.max(a,Number(m.score)||0),0))}
function seasonTarget(){const s=state.season;if(!s)return null;if(!Number.isFinite(Number(s.target)))s.target=bestScore()+3;return Number(s.target)}
function helixChallengeHtml(){const s=state.season;if(!s||!(state.models||[]).length)return '';const t=seasonTarget();return `<p class="sg-helix" data-target="${t}"${s.beat?' data-beat="1"':''}>${s.beat?`Helix challenge won: you shipped a model above ${t}.`:`Helix challenge: ship a model above ${t} this season for +2 reputation.`}</p>`}
function checkHelixChallenge(m){const s=state.season;if(!s||s.beat||!m)return false;const t=seasonTarget();if(!(Number(m.score)>t))return false;s.beat=true;state.challengesWon=(Number(state.challengesWon)||0)+1;state.reputation=(Number(state.reputation)||0)+2;log(`⚔️ Helix challenge won: ${m.name||'your model'} scored above ${t}. +2 reputation.`);return true}
const challengeSeasonHtml=seasonHtml;
seasonHtml=function(){const h=challengeSeasonHtml();if(!h)return h;const c=helixChallengeHtml();return c?h.replace(/<\/div>$/,c+'</div>'):h};
const challengeCompleteRun=completeRun;
completeRun=function(){const before=(state.models||[]).length;if(state.season&&(state.models||[]).length)seasonTarget();const out=challengeCompleteRun.apply(this,arguments);const ms=state.models||[];if(ms.length>before&&checkHelixChallenge(ms[ms.length-1]))save();return out};
// Season recap: when a season ends, one card sums it up until Done.
const recapCheckSeason=checkSeason;
checkSeason=function(){const old=state.season?Object.assign({},state.season):null;const out=recapCheckSeason.apply(this,arguments);if(out&&old&&Number(old.n)&&state.season&&state.season.n>old.n){state.seasonRecap={n:old.n,models:Math.max(0,(state.models||[]).length-(Number(old.models)||0)),reputation:(Number(state.reputation)||0)-(Number(old.reputation)||0),goal:!!old.claimed,helix:!!old.beat,rank:leagueRank()||0,best:Math.round((state.models||[]).slice(Number(old.models)||0).reduce((a,m)=>Math.max(a,Number(m.score)||0),0))}}return out};
function seasonRecapHtml(){const r=state.seasonRecap;if(!r)return '';const items=[['Models shipped',String(r.models)],...(r.best?[['Best model',String(r.best)]]:[]),['Reputation',signed(r.reputation)],['Season goal',r.goal?'Claimed':'Not claimed'],['Helix challenge',r.helix?'Won':'Missed']];if(r.rank)items.push(['League rank',`#${r.rank}`]);return `<div class="season-recap" data-season-recap="${r.n}"><div class="sr-head"><span>SEASON ${r.n} RECAP</span><button data-testid="season-recap-close" onclick="closeSeasonRecap()" aria-label="Close the season ${r.n} recap">Done</button></div><dl>${items.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></div>`}
function closeSeasonRecap(){if(!state.seasonRecap)return;state.seasonRecap=null;save();render()}
const seasonRecapRender=render;
render=function(){seasonRecapRender();if(!state.started||!state.seasonRecap)return;const goal=document.querySelector('.game-shell .season-goal');if(goal&&!document.querySelector('.game-shell .season-recap'))goal.insertAdjacentHTML('beforebegin',seasonRecapHtml())};
// The weekly recap shows your lab league place.
function recapLeagueLine(){const n=leagueRows().length;if(!n)return '';const k=leagueRank();return `<p class="wr-league">Lab league: ${k===1?'you lead':`#${k} of ${n}`}</p>`}
const recapLeagueHtml=weekRecapHtml;
weekRecapHtml=function(){const html=recapLeagueHtml();if(!html)return html;const line=recapLeagueLine();return line?html.replace(/<\/div>$/,line+'</div>'):html};
// An unchosen lab focus counts as a waiting decision.
DECISION_SELECTORS.push('.lab-focus[data-focus=""]');
// Lab records keep your best league place.
function trackLeagueBest(){const k=leagueRank();if(!k)return false;const b=Number(state.leagueBest);if(b&&b<=k)return false;state.leagueBest=k;return true}
const leagueRecords=labRecords;
labRecords=function(){const rows=leagueRecords();const b=Number(state.leagueBest);rows.push(['Best lab league place',b?`#${b}`:'None yet']);return rows};
const leagueBestRender=render;
render=function(){if(state.started&&trackLeagueBest())save();leagueBestRender()};
// Team dinner: a tired team can be treated to dinner to bring morale back to full.
const DINNER_COST_M=.2;
function teamDinner(){if(morale()>=MORALE_MAX||(Number(state.cashM)||0)<DINNER_COST_M)return;state.cashM=Math.round(((Number(state.cashM)||0)-DINNER_COST_M)*100)/100;state.morale=MORALE_MAX;state.dinners=(Number(state.dinners)||0)+1;log(`🍜 Team dinner for ${money(DINNER_COST_M)}: morale is back to ${MORALE_MAX} of ${MORALE_MAX}.`);save();render()}
function dinnerHtml(){if(morale()>=MORALE_CRUNCH)return '';const short=(Number(state.cashM)||0)<DINNER_COST_M;return `<button class="team-dinner" data-testid="team-dinner" onclick="teamDinner()"${short?' disabled':''}><b>Team dinner</b><small>${short?`Needs ${money(DINNER_COST_M)} cash`:`Morale back to ${MORALE_MAX} for ${money(DINNER_COST_M)}`}</small></button>`}
const dinnerCrunchHtml=crunchHtml;
crunchHtml=function(r){const h=dinnerCrunchHtml(r);if(!h||!/run-crunch tired/.test(h))return h;return h.replace(/<\/div>$/,dinnerHtml()+'</div>')};
// League moves: the log notes when your place in the lab league changes.
function checkLeagueMove(){const k=leagueRank();if(!k)return false;const last=Number(state.leagueLast);state.leagueLast=k;if(!last||last===k)return !last;log(k<last?`📈 You moved up to #${k} in the lab league.`:`📉 You slipped to #${k} in the lab league.`);return true}
const leagueMoveRender=render;
render=function(){if(state.started&&checkLeagueMove())save();leagueMoveRender()};
// League pennant: a lab that leads the league flies a gold pennant on its roof.
const pennantHqParts=labHqParts;
labHqParts=function(){const p=pennantHqParts();p.leader=leagueRank()===1;return p};
function hqPennantSvg(p){if(!p.leader)return '';const w=140+p.tier*16,x=160-w/2,y=96-(42+p.tier*7),px=x+w-32;return `<g class="hq-pennant" data-hq="leader"><path class="hq-line" d="M${px} ${y}v-12"/><path d="M${px} ${y-12}l12 3.5-12 3.5z"/></g>`}
const pennantHqSvg=labHqSvg;
labHqSvg=function(p){return pennantHqSvg(p).replace(/<\/svg>$/,hqPennantSvg(p)+'</svg>')};
// League week: each new week one rival lab's latest score makes the news, and the top two places pay prize money.
const LEAGUE_PRIZE_M=[.1,.05];
function leagueNewsLine(w){const rows=leagueRows();if(!rows.length)return '';const lab=LEAGUE_LABS[w%LEAGUE_LABS.length][0],row=rows.find(r=>r[0]===lab);return row?`📰 ${lab} shipped a model scoring ${row[1]}.`:''}
function payLeague(){const w=weekNumber(state.day),last=Number(state.leagueWeek);if(!leagueRows().length)return false;if(!Number.isFinite(last)){state.leagueWeek=w;return false}if(w<=last)return false;state.leagueWeek=w;state.leagueWeekRank=leagueRank();const news=leagueNewsLine(w);if(news)log(news);const k=leagueRank(),prize=LEAGUE_PRIZE_M[k-1]||0;if(k===1)state.weeksTop=(Number(state.weeksTop)||0)+1;if(prize){state.cashM=Math.round(((Number(state.cashM)||0)+prize)*100)/100;log(`🏆 League prize for week ${w}: +${money(prize)} for #${k}.`)}return true}
const leagueWeekRender=render;
render=function(){if(state.started&&payLeague())save();leagueWeekRender();if(!state.started)return;const head=document.querySelector('.game-shell .lab-league .lg-head span');if(head&&!head.dataset.prize){head.dataset.prize='1';head.textContent+=` · #1 pays ${money(LEAGUE_PRIZE_M[0])} a week, #2 ${money(LEAGUE_PRIZE_M[1])}`}};
// The focus card says what focus has paid so far, and your league row shows a move since the week began.
const FOCUS_UNITS={research:'insight',cashM:'cash',reputation:'reputation',morale:'morale'};
function focusPaidLine(){const p=state.focusPaid||{};const parts=Object.entries(p).filter(([,v])=>v>0).map(([k,v])=>k==='cashM'?`+${money(v)} cash`:`+${v} ${FOCUS_UNITS[k]||k}`);return parts.length?`<p class="lf-paid">Paid so far: ${parts.join(', ')}</p>`:''}
const paidFocusHtml=focusHtml;
focusHtml=function(){const h=paidFocusHtml();if(!h)return h;const line=focusPaidLine();return line?h.replace(/<\/div>$/,line+'</div>'):h};
function leagueTrend(){const k=leagueRank(),b=Number(state.leagueWeekRank);if(!k||!b||b===k)return '';return b>k?`▲${b-k}`:`▼${k-b}`}
const trendLeagueHtml=leagueHtml;
leagueHtml=function(){const h=trendLeagueHtml();const t=leagueTrend();if(!h||!t)return h;return h.replace('<li class="me">','<li class="me has-trend">').replace(/(<li class="me has-trend"><span>\d+<\/span><b>[^<]*<\/b>)/,`$1<em class="lg-trend ${t[0]==='▲'?'up':'down'}" aria-label="${t[0]==='▲'?'Up':'Down'} ${t.slice(1)} since the week began">${t}</em>`)};
// League boosts: a lab you license a model to gains points for a few weeks.
function leagueBoost(n,w){const b=state.leagueBoost?.[n];return b&&w<=Number(b.until)?Number(b.pts)||0:0}
// License offers: every fourth week, while you lead the league, a rival asks to license your best model.
const LICENSE_CASH_M=.4,LICENSE_PTS=4,LICENSE_WEEKS=4;
function checkLicenseOffer(){const w=weekNumber(state.day),o=state.licenseOffer;if(o&&o.week<w){state.licenseOffer=null;return true}if(o||w%4!==0||(Number(state.licenseWeek)||0)>=w||leagueRank()!==1)return false;state.licenseWeek=w;state.licenseOffer={week:w,lab:LEAGUE_LABS[(w/4-1)%LEAGUE_LABS.length][0]};return true}
function licenseLead(lab){const rows=leagueRows(),me=rows.find(r=>r[2]),them=rows.find(r=>r[0]===lab);if(!me||!them)return '';const d=me[1]-them[1];if(d<=0)return `You are level with ${esc(lab)}, so the boost would put them past you.`;return d>LICENSE_PTS?`You lead ${esc(lab)} by ${d}, so the boost leaves you ahead.`:`You lead ${esc(lab)} by ${d}, so the boost could put them past you.`}
function licenseHtml(){const o=state.licenseOffer;if(!o)return '';const lead=licenseLead(o.lab);return `<div class="license-offer" data-license="${esc(o.lab)}"><div class="lo-head"><span>WEEK ${o.week} OFFER</span><b>${esc(o.lab)} wants to license your best model</b></div>${lead?`<p class="lo-lead">${lead}</p>`:''}<div class="lo-opts"><button data-testid="license-take" onclick="answerLicense('take')"><b>License it</b><small>+${money(LICENSE_CASH_M)} now, and ${esc(o.lab)} gains ${LICENSE_PTS} points for ${LICENSE_WEEKS} weeks</small></button><button data-testid="license-pass" onclick="answerLicense('pass')"><b>Keep it</b><small>Nothing changes</small></button></div></div>`}
function answerLicense(c){const o=state.licenseOffer;if(!o||(c!=='take'&&c!=='pass'))return;if(c==='take'){state.cashM=Math.round(((Number(state.cashM)||0)+LICENSE_CASH_M)*100)/100;state.leagueBoost ||= {};state.leagueBoost[o.lab]={pts:LICENSE_PTS,until:o.week+LICENSE_WEEKS-1};state.licenses=(Number(state.licenses)||0)+1;log(`🤝 Licensed your best model to ${o.lab}: +${money(LICENSE_CASH_M)}. ${o.lab} gains ${LICENSE_PTS} league points until week ${o.week+LICENSE_WEEKS-1}.`)}else log(`🤝 You kept your best model to yourself; ${o.lab} looks elsewhere.`);state.licenseOffer=null;save();render()}
DECISION_SELECTORS.push('.license-offer');
const licenseRender=render;
render=function(){if(state.started&&checkLicenseOffer())save();licenseRender();if(!state.started||!state.licenseOffer)return;const lg=document.querySelector('.game-shell .lab-league');if(lg&&!document.querySelector('.game-shell .license-offer'))lg.insertAdjacentHTML('afterend',licenseHtml())};
// The lab drawing's caption mentions team morale when the team is tired, and records count weeks at the top of the league.
const moraleHqHtml=labHqHtml;
labHqHtml=function(){const h=moraleHqHtml(),m=morale();if(m>=MORALE_MAX)return h;const add=` · morale ${m} of ${MORALE_MAX}`;return h.replace(/(aria-label="Your lab: [^"]*)"/,`$1${add}"`).replace(/<\/p><\/div>$/,`${add}</p></div>`)};
const topRecords=labRecords;
labRecords=function(){const rows=topRecords();rows.push(['Weeks leading the league',Number(state.weeksTop)||0]);return rows};
// League gap: the league card names the lab to pass next, or how far behind the nearest chaser is.
function leagueGapLine(){const rows=leagueRows();const i=rows.findIndex(r=>r[2]);if(i<0||rows.length<2)return '';if(i===0){const d=rows[0][1]-rows[1][1];return d>0?`${esc(String(rows[1][0]).slice(0,18))} is ${d} ${d===1?'point':'points'} behind you`:`${esc(String(rows[1][0]).slice(0,18))} is level with you`}const d=rows[i-1][1]-rows[i][1]+1;return `Pass ${esc(String(rows[i-1][0]).slice(0,18))}: ${d} more ${d===1?'point':'points'}`}
const gapLeagueHtml=leagueHtml;
leagueHtml=function(){const h=gapLeagueHtml(),g=leagueGapLine();return h&&g?h.replace('</div><ol>',`</div><p class="lg-gap">${g}</p><ol>`):h};
// Lab colors: paint the lab drawing; more colors unlock with claimed honors.
const LAB_PAINTS=[['night','Night',0],['sand','Sandstone',0],['forest','Forest',4],['crimson','Crimson',8],['gold','Gold',12]];
function honorsClaimed(){return Object.keys(state.honors?.claimed||{}).length}
function paintOf(){const id=state.labPaint;const p=LAB_PAINTS.find(x=>x[0]===id);return p&&honorsClaimed()>=p[2]?p[0]:'night'}
function paintLab(id){const p=LAB_PAINTS.find(x=>x[0]===id);if(!p||honorsClaimed()<p[2]||paintOf()===id)return false;state.labPaint=id;log(`🎨 You painted the lab ${p[1].toLowerCase()}.`);save();render();return true}
function paintsHtml(){const n=honorsClaimed(),cur=paintOf(),name=LAB_PAINTS.find(x=>x[0]===cur)[1],next=LAB_PAINTS.find(x=>x[2]>n);return `<div class="hq-paints"><div class="hq-swatches" role="group" aria-label="Lab color">${LAB_PAINTS.map(([id,nm,need])=>{return n>=need?`<button class="hq-paint${id===cur?' on':''}" data-paint="${id}" aria-pressed="${id===cur}" aria-label="${nm}" onclick="paintLab('${id}')"><i></i></button>`:`<span class="hq-paint locked" data-paint="${id}" role="img" aria-label="${nm}, unlocks at ${need} honors"><i></i><b>${need}</b></span>`}).join('')}</div><p class="hq-paint-cap">Lab color: ${name}${next?` · ${next[1]} opens at ${next[2]} honors`:''}</p></div>`}
const paintHqHtml=labHqHtml;
labHqHtml=function(){const h=paintHqHtml();return h.replace('<div class="lab-hq"',`<div class="lab-hq" data-hq-paint="${paintOf()}"`).replace(/<\/div>$/,`${paintsHtml()}</div>`)};
// Records count licensed models.
const licRecords=labRecords;
labRecords=function(){const rows=licRecords();rows.push(['Models licensed',Number(state.licenses)||0]);return rows};
// A claimed honor that opens a new lab color says so.
function paintsUnlocked(a,b){return LAB_PAINTS.filter(x=>x[2]>a&&x[2]<=b).map(x=>x[1])}
const paintClaimHonor=claimHonor;
claimHonor=function(id){const a=honorsClaimed();paintClaimHonor(id);const b=honorsClaimed();const n=paintsUnlocked(a,b);if(!n.length)return;log(`🎨 New lab color unlocked: ${n.join(', ')}. Pick it under your lab drawing.`);save();render()};
// Season history: each finished season leaves a row in lab records.
function recordSeason(r){if(!r||!Number(r.n))return false;const h=state.seasonHistory ||= [];if(h.some(x=>x.n===r.n))return false;h.push({n:r.n,models:Number(r.models)||0,best:Number(r.best)||0,rank:Number(r.rank)||0});if(h.length>12)h.splice(0,h.length-12);return true}
const historyCheckSeason=checkSeason;
checkSeason=function(){const out=historyCheckSeason.apply(this,arguments);if(state.seasonRecap)recordSeason(state.seasonRecap);return out};
function seasonHistoryHtml(){const h=state.seasonHistory||[];if(!h.length)return '';return `<table class="season-history"><caption>Season history</caption><thead><tr><th scope="col">Season</th><th scope="col">Models</th><th scope="col">Best</th><th scope="col">League</th></tr></thead><tbody>${h.slice().reverse().map(r=>`<tr${r.best&&r.best===Math.max(...h.map(x=>x.best))?' class="best"':''}><td>${r.n}</td><td>${r.models}</td><td>${r.best||'–'}</td><td>${r.rank?`#${r.rank}`:'–'}</td></tr>`).join('')}</tbody></table>`}
const historyRecordsHtml=labRecordsHtml;
labRecordsHtml=function(){const h=historyRecordsHtml(),t=seasonHistoryHtml();return h&&t?h.replace(/<\/details>$/,`${t}</details>`):h};
// The weekly recap says what it takes to move up the league.
const gapRecapLine=recapLeagueLine;
recapLeagueLine=function(){const h=gapRecapLine(),g=leagueGapLine();return h&&g?h.replace(/<\/p>$/,` · ${g}</p>`):h};
// A license boost that runs out says so in the log.
function endLeagueBoosts(){const b=state.leagueBoost;if(!b)return false;const w=weekNumber(state.day);let n=0;for(const [lab,v] of Object.entries(b)){if(w>Number(v.until)){delete b[lab];log(`📉 ${lab}'s license boost ended; its league score is back to its own work.`);n++}}return n>0}
const boostRender=render;
render=function(){if(state.started&&endLeagueBoosts())save();boostRender()};
// League promotion: four weeks at the top brings a stronger lab into the league.
const AURORA=['Aurora Research',1.05,4];
function checkAurora(){if(state.auroraJoined||(Number(state.weeksTop)||0)<4)return false;state.auroraJoined=true;log(`🌅 ${AURORA[0]} joins the lab league after your four weeks on top. They start strong.`);return true}
const auroraRows=leagueRows;
leagueRows=function(){const rows=auroraRows();if(!state.auroraJoined||!rows.length)return rows;const hx=rows.find(r=>r[0]==='Helix');const base=hx?hx[1]:rows[0][1];const w=weekNumber(state.day);rows.push([AURORA[0],Math.round(base*AURORA[1])+(w%AURORA[2]),false]);return rows.sort((a,b)=>b[1]-a[1]||(b[2]?1:0)-(a[2]?1:0))};
const auroraRender=render;
render=function(){if(state.started&&checkAurora())save();auroraRender()};
// Beating Aurora: a week at #1 with Aurora in the league counts toward the Dawn breaker honor.
const auroraPayLeague=payLeague;
payLeague=function(){const w0=Number(state.leagueWeek);const out=auroraPayLeague.apply(this,arguments);if(out!==false&&state.auroraJoined&&Number(state.leagueWeek)>w0&&state.leagueWeekRank===1)state.auroraBeat=(Number(state.auroraBeat)||0)+1;return out};
// The league card marks Aurora as new for its first two weeks.
function auroraIsNew(){const j=Number(state.auroraWeek);return !!state.auroraJoined&&j>0&&weekNumber(state.day)<j+2}
const newCheckAurora=checkAurora;
checkAurora=function(){const out=newCheckAurora();if(out)state.auroraWeek=weekNumber(state.day);return out};
const newLeagueHtml=leagueHtml;
leagueHtml=function(){const h=newLeagueHtml();return h&&auroraIsNew()?h.replace('<b>Aurora Research</b>','<b>Aurora Research<em class="lg-new">New</em></b>'):h};
// League titles: finishing a season at the top of the league wins a title and +3 reputation.
const TITLE_REP=3;
function awardTitle(r){const last=Number(state.titleSeason)||0;if(!r||r.rank!==1||last>=r.n)return false;const twice=last>0&&last===r.n-1,gain=twice?TITLE_REP*2:TITLE_REP;state.titleSeason=r.n;state.titleRepeat=twice?r.n:0;state.leagueTitles=(Number(state.leagueTitles)||0)+1;state.reputation=(Number(state.reputation)||0)+gain;log(`🏆 Season ${r.n} league champion${twice?', back to back':''}: +${gain} reputation. ${state.leagueTitles} ${state.leagueTitles===1?'title':'titles'} so far.`);return true}
const titleCheckSeason=checkSeason;
checkSeason=function(){const out=titleCheckSeason.apply(this,arguments);if(state.seasonRecap)awardTitle(state.seasonRecap);return out};
const titleRecapHtml=seasonRecapHtml;
seasonRecapHtml=function(){const h=titleRecapHtml(),r=state.seasonRecap;if(!h||!r||r.rank!==1)return h;const twice=Number(state.titleRepeat)===r.n;return h.replace('<dl>',twice?`<p class="sr-title">Back-to-back champion · +${TITLE_REP*2} reputation</p><dl>`:`<p class="sr-title">League champion · +${TITLE_REP} reputation</p><dl>`)};
const titleRecords=labRecords;
labRecords=function(){const rows=titleRecords();rows.push(['League titles',Number(state.leagueTitles)||0]);return rows};
// Title defense: the season after a title, the league card says you are the defending champion, and the lab drawing counts titles.
function defendingTitle(){const t=Number(state.titleSeason)||0;return t>0&&t===seasonOf(state.day)-1}
const champLeagueHtml=leagueHtml;
leagueHtml=function(){const h=champLeagueHtml();return h&&defendingTitle()?h.replace('<ol>',`<p class="lg-champ">Defending champion · Season ${Number(state.titleSeason)} title</p><ol>`):h};
function titleTag(){const n=Number(state.leagueTitles)||0;return n?` · ${n} league ${n===1?'title':'titles'}`:''}
const champHqHtml=labHqHtml;
labHqHtml=function(){const h=champHqHtml(),t=titleTag();return t?h.replace(/(aria-label="Your lab: [^"]*)"/,`$1${t}"`).replace(/<\/p><\/div>$/,`${t}</p></div>`):h};
// Season rivals: each season names the league lab just above you (or just below, when you lead); finishing the season ahead of it pays +2 insight.
const RIVAL_INSIGHT=2;
function pickRival(rows,n){const i=rows.findIndex(r=>r[2]);if(i<0)return null;const o=i===0?rows[1]:rows[i-1];return o?{n,name:o[0]}:null}
function ensureRival(){const n=state.season?Number(state.season.n):0;if(!n||(state.rival&&state.rival.n===n))return state.rival||null;const rv=pickRival(leagueRows(),n);if(rv)state.rival=rv;return rv}
function settleRival(rows,n){const rv=state.rival;if(!rv||rv.n!==n)return null;const me=rows.findIndex(r=>r[2]),them=rows.findIndex(r=>r[0]===rv.name);if(me<0||them<0)return null;const won=me<them;if(state.seasonRecap&&state.seasonRecap.n===n)state.seasonRecap.rival={name:rv.name,won};if(won){state.rivalsBeaten=(Number(state.rivalsBeaten)||0)+1;state.research=(Number(state.research)||0)+RIVAL_INSIGHT;log(`⚔️ Season ${n} rivalry: you finished ahead of ${rv.name}. +${RIVAL_INSIGHT} research insight.`)}else log(`Season ${n} rivalry: ${rv.name} finished ahead of you.`);return won}
const rivalCheckSeason=checkSeason;
checkSeason=function(){const n0=state.season?Number(state.season.n):0;const out=rivalCheckSeason.apply(this,arguments);if(out&&n0&&state.season&&state.season.n>n0)settleRival(leagueRows(),n0);return out};
const rivalLeagueHtml=leagueHtml;
leagueHtml=function(){const h=rivalLeagueHtml(),rv=h?ensureRival():null;if(!rv)return h;return h.replace(`<b>${rv.name}`,`<b>${rv.name}<em class="lg-rival">Rival</em>`).replace('<ol>',`<p class="lg-rival-line"><span>Season rival: ${rv.name}</span> · <span>${rivalGapText(rivalGap())}</span> · <span>finish ahead for +${RIVAL_INSIGHT} insight</span></p><ol>`)};
function rivalGap(){const rv=state.rival;if(!rv)return null;const rows=leagueRows(),me=rows.find(r=>r[2]),them=rows.find(r=>r[0]===rv.name);return me&&them?me[1]-them[1]:null}
function rivalGapText(g){if(g===null||g===undefined)return 'no score yet';if(g===0)return 'level with you';return g>0?`${g} behind you`:`${-g} ahead of you`}
// Lead streak: the league card counts consecutive weeks at the top.
const runPayLeague=payLeague;
payLeague=function(){const w0=Number(state.leagueWeek);const out=runPayLeague.apply(this,arguments);if(out!==false&&Number(state.leagueWeek)>w0){state.topRun=state.leagueWeekRank===1?(Number(state.topRun)||0)+1:0;state.topRunBest=Math.max(Number(state.topRunBest)||0,state.topRun)}return out};
function leadRunText(){const n=Number(state.topRun)||0;return n>=2?`You lead the league · ${n} weeks running`:'You lead the league'}
const runLeagueHtml=leagueHtml;
leagueHtml=function(){const h=runLeagueHtml();return h&&leagueRank()===1?h.replace('>You lead the league',`>${leadRunText()}`):h};
const rivalRecords=labRecords;
labRecords=function(){const rows=rivalRecords();rows.push(['Season rivals beaten',Number(state.rivalsBeaten)||0]);return rows};
// Passing your season rival during a league week pays +1 insight; the season recap and lab records keep the rivalry.
const PASS_INSIGHT=1;
function checkRivalPass(){const rv=state.rival,g=rivalGap();if(!rv||g===null)return false;const last=state.rivalLast&&state.rivalLast.name===rv.name?state.rivalLast.gap:null;state.rivalLast={name:rv.name,gap:g};if(last!==null&&last<0&&g>0){state.research=(Number(state.research)||0)+PASS_INSIGHT;log(`⚔️ You passed your rival ${rv.name} this week: +${PASS_INSIGHT} research insight.`);return true}return false}
const passPayLeague=payLeague;
payLeague=function(){const w0=Number(state.leagueWeek);const out=passPayLeague.apply(this,arguments);if(out!==false&&Number(state.leagueWeek)>w0)checkRivalPass();return out};
const rivalRecapHtml=seasonRecapHtml;
seasonRecapHtml=function(){const h=rivalRecapHtml(),r=state.seasonRecap;return h&&r&&r.rival?h.replace('</dl>',`<div><dt>Season rival</dt><dd>${r.rival.won?`Beat ${r.rival.name}`:`${r.rival.name} ahead`}</dd></div></dl>`):h};
const streakRecords=labRecords;
labRecords=function(){const rows=streakRecords();rows.push(['Longest lead streak',`${Number(state.topRunBest)||0} weeks`]);return rows};
// Code Lab edge: each Code Lab bug fixed in the current week adds a point to your lab league score, up to +3.
const EDGE_MAX=3;
function codeLabEdge(){const w=weekNumber(state.day),r=(state.codeLab&&state.codeLab.rewarded)||{};let n=0;for(const k in r){if(weekNumber(Number(r[k])||1)===w)n++}return Math.min(EDGE_MAX,n)}
const edgeLeagueRows=leagueRows;
leagueRows=function(){const rows=edgeLeagueRows(),e=codeLabEdge();if(!e||!rows.length)return rows;return rows.map(r=>r[2]?[r[0],r[1]+e,r[2]]:r).sort((a,b)=>b[1]-a[1]||(b[2]?1:0)-(a[2]?1:0))};
function edgeLine(e){return e>=EDGE_MAX?`Code Lab edge: +${e} this week, the most a week can add`:e>0?`Code Lab edge: +${e} this week · fix ${EDGE_MAX-e} more for +${EDGE_MAX}`:`Code Lab edge: fix a bug for +1 this week, up to +${EDGE_MAX}`}
const edgeLeagueHtml=leagueHtml;
leagueHtml=function(){const h=edgeLeagueHtml();return h?h.replace('<ol>',`<p class="lg-edge">${edgeLine(codeLabEdge())}</p><ol>`):h};
// Week turns: a league week won from third place or lower pays +1 reputation, and a week with the Code Lab edge maxed is counted.
const COMEBACK_REP=1;
function codeLabEdgeFor(w){const r=(state.codeLab&&state.codeLab.rewarded)||{};let n=0;for(const k in r){if(weekNumber(Number(r[k])||1)===w)n++}return Math.min(EDGE_MAX,n)}
function checkWeekTurn(w0,prevRank){const out=[];if(state.leagueWeekRank===1&&prevRank>=3){state.reputation=(Number(state.reputation)||0)+COMEBACK_REP;state.comebacks=(Number(state.comebacks)||0)+1;log(`📈 Comeback week: from #${prevRank} to the top of the league. +${COMEBACK_REP} reputation.`);out.push('comeback')}if(Number.isFinite(w0)&&w0>0&&codeLabEdgeFor(w0)>=EDGE_MAX){state.edgeWeeks=(Number(state.edgeWeeks)||0)+1;log(`⚡ Week ${w0}: Code Lab edge maxed at +${EDGE_MAX}. ${state.edgeWeeks} ${state.edgeWeeks===1?'week':'weeks'} so far.`);out.push('edge')}return out}
const turnPayLeague=payLeague;
payLeague=function(){const w0=Number(state.leagueWeek),r0=Number(state.leagueWeekRank)||0;const out=turnPayLeague.apply(this,arguments);if(out!==false&&Number(state.leagueWeek)>w0)checkWeekTurn(w0,r0);return out};
// Season finale: the last week of each four-week season pays double league prizes.
function isFinaleWeek(w){return Number(w)>0&&Number(w)%4===0}
function payFinale(w0){if(!isFinaleWeek(w0))return 0;const k=Number(state.leagueWeekRank)||0,prize=LEAGUE_PRIZE_M[k-1]||0;if(k===1)state.finaleWins=(Number(state.finaleWins)||0)+1;if(!prize)return 0;state.cashM=Math.round(((Number(state.cashM)||0)+prize)*100)/100;log(`🎉 Season finale: the week ${w0} league prize pays double, +${money(prize)} more for #${k}.`);return prize}
const finalePayLeague=payLeague;
payLeague=function(){const w0=Number(state.leagueWeek);const out=finalePayLeague.apply(this,arguments);if(out!==false&&Number(state.leagueWeek)>w0)payFinale(w0);return out};
const finaleLeagueHtml=leagueHtml;
leagueHtml=function(){const h=finaleLeagueHtml();return h&&isFinaleWeek(weekNumber(state.day))?h.replace('<ol>','<p class="lg-finale">Season finale week: league prizes pay double</p><ol>'):h};
// Finale rally: in a season finale week the Code Lab edge can add up to +5, and the week before says the finale is coming.
const FINALE_EDGE_MAX=5;
const rallyCodeLabEdge=codeLabEdge;
codeLabEdge=function(){const w=weekNumber(state.day);if(!isFinaleWeek(w))return rallyCodeLabEdge();const r=(state.codeLab&&state.codeLab.rewarded)||{};let n=0;for(const k in r){if(weekNumber(Number(r[k])||1)===w)n++}return Math.min(FINALE_EDGE_MAX,n)};
const rallyEdgeLine=edgeLine;
edgeLine=function(e){if(!isFinaleWeek(weekNumber(state.day)))return rallyEdgeLine(e);const m=FINALE_EDGE_MAX;return e>=m?`Finale rally: Code Lab edge +${e}, the most a finale can add`:e>0?`Finale rally: Code Lab edge +${e} · fix ${m-e} more for +${m}`:`Finale rally: each bug fixed this week adds +1, up to +${m}`};
function finaleSoon(w){return Number(w)>0&&isFinaleWeek(Number(w)+1)}
const soonLeagueHtml=leagueHtml;
leagueHtml=function(){const h=soonLeagueHtml();return h&&finaleSoon(weekNumber(state.day))?h.replace('<ol>','<p class="lg-finale">Season finale next week: prizes pay double</p><ol>'):h};
const finaleRecords=labRecords;
labRecords=function(){const rows=finaleRecords();rows.push(['Season finales won',Number(state.finaleWins)||0]);return rows};
// Premier division: the first season title promotes the lab for good, and Premier weekly league prizes pay 50% more. There is no relegation.
const PREMIER_BONUS=.5;
function isPremier(){return state.division==='premier'}
function promote(){if(isPremier())return false;state.division='premier';log(`⬆️ Promoted to the Premier division: weekly league prizes pay ${Math.round(PREMIER_BONUS*100)}% more from now on.`);return true}
const premierAwardTitle=awardTitle;
awardTitle=function(r){const out=premierAwardTitle.apply(this,arguments);if(out)promote();return out};
function payPremier(){if(!isPremier())return 0;const k=Number(state.leagueWeekRank)||0,base=LEAGUE_PRIZE_M[k-1]||0,b=Math.round(base*PREMIER_BONUS*100)/100;if(!b)return 0;state.cashM=Math.round(((Number(state.cashM)||0)+b)*100)/100;state.premierPrizes=(Number(state.premierPrizes)||0)+1;log(`⭐ Premier bonus: +${money(b)} on top of the #${k} league prize.`);return b}
const premierPayLeague=payLeague;
payLeague=function(){const w0=Number(state.leagueWeek);const out=premierPayLeague.apply(this,arguments);if(out!==false&&Number(state.leagueWeek)>w0)payPremier();return out};
const premierLeagueHtml=leagueHtml;
leagueHtml=function(){const h=premierLeagueHtml();return h&&isPremier()?h.replace('<b>Lab league</b>','<b>Lab league · Premier division</b>'):h};
const premierRecords=labRecords;
labRecords=function(){const rows=premierRecords();rows.push(['Premier bonuses won',Number(state.premierPrizes)||0]);return rows};
// Finale moments: each finale result is kept, a topped finale and a Premier promotion join the lab story, and the season recap shows the finale.
const finaleStoryPay=payFinale;
payFinale=function(w0){const k=Number(state.leagueWeekRank)||0;const out=finaleStoryPay.apply(this,arguments);if(isFinaleWeek(w0)){state.lastFinale={w:Number(w0),rank:k};if(k===1)addStory(`Topped the season ${Math.floor((Number(w0)-1)/4)+1} finale`)}return out};
const premierStoryPromote=promote;
promote=function(){const out=premierStoryPromote.apply(this,arguments);if(out)addStory('Promoted to the Premier division');return out};
function finaleRow(r){const f=state.lastFinale;if(!r||!f||Math.floor((Number(f.w)-1)/4)+1!==Number(r.n)||!Number(f.rank))return null;return ['Season finale',`#${f.rank}${f.rank<=2?' · double prize':''}`]}
const finaleRowRecapHtml=seasonRecapHtml;
seasonRecapHtml=function(){const h=finaleRowRecapHtml(),row=finaleRow(state.seasonRecap);return h&&row?h.replace('</dl>',`<div><dt>${row[0]}</dt><dd>${row[1]}</dd></div></dl>`):h};
// Field milestones: every 25 Code Lab fixes within one field (training, data and so on) pays +1 research insight, once per milestone.
const FIELD_STEP=25;
const FIELD_NAMES={training:'Training',pretraining:'Pretraining','post-training':'Post-training',distributed:'Distributed systems',evals:'Evaluation',inference:'Inference',data:'Data'};
function fieldFixCounts(){const r=(state.codeLab&&state.codeLab.rewarded)||{},out={};if(typeof codeScenarioTopic!=='function')return out;for(const id in r){const t=codeScenarioTopic(id);if(t)out[t]=(out[t]||0)+1}return out}
function checkFieldMilestones(counts){const c=counts||fieldFixCounts(),paid=state.domainMilestones&&typeof state.domainMilestones==='object'?state.domainMilestones:(state.domainMilestones={});let n=0;for(const t of Object.keys(c)){const lvl=Math.floor(c[t]/FIELD_STEP),have=Number(paid[t])||0;if(lvl>have){const gain=lvl-have;paid[t]=lvl;state.research=(Number(state.research)||0)+gain;n+=gain;log(`📚 ${FIELD_NAMES[t]||t} milestone: ${lvl*FIELD_STEP} Code Lab fixes in the field. +${gain} research insight.`);if(typeof addStory==='function')addStory(`${FIELD_NAMES[t]||t} milestone: ${lvl*FIELD_STEP} Code Lab fixes`)}}return n}
const fieldRender=render;
function fieldsReady(){return typeof codeScenarioTopic==='function'&&typeof window.frontierScenarioDomain==='function'}
render=function(){if(state.started&&fieldsReady()){const n=Object.keys((state.codeLab&&state.codeLab.rewarded)||{}).length;if(n!==Number(state.fieldSeen)){state.fieldSeen=n;checkFieldMilestones();save()}}fieldRender()};
const fieldRecords=labRecords;
labRecords=function(){const rows=fieldRecords(),m=state.domainMilestones||{};rows.push(['Field milestones',Object.values(m).reduce((a,v)=>a+(Number(v)||0),0)]);return rows};
// Field of the week: each league week puts one Code Lab field in focus, and the first fix in that field that week pays +1 research insight.
const FIELD_ORDER=['training','pretraining','post-training','distributed','evals','inference','data'];
function fieldOfWeek(w){const n=Math.max(1,Number(w)||1);return FIELD_ORDER[(n-1)%FIELD_ORDER.length]}
function checkFieldOfWeek(){const w=weekNumber(state.day);if(Number(state.fieldWeekPaid)===w||!fieldsReady())return false;const f=fieldOfWeek(w),r=(state.codeLab&&state.codeLab.rewarded)||{};for(const id in r){if(weekNumber(Number(r[id])||1)===w&&codeScenarioTopic(id)===f){state.fieldWeekPaid=w;state.fieldWeeks=(Number(state.fieldWeeks)||0)+1;state.research=(Number(state.research)||0)+1;log(`🎯 Field of the week: a ${FIELD_NAMES[f]} fix in week ${w}. +1 research insight.`);return true}}return false}
const fowRender=render;
render=function(){if(state.started&&checkFieldOfWeek())save();fowRender()};
const fowEdgeLine=edgeLine;
edgeLine=function(e){const w=weekNumber(state.day),f=fieldOfWeek(w),done=Number(state.fieldWeekPaid)===w;return `${fowEdgeLine(e)} · <span class="lg-fow">${done?`${FIELD_NAMES[f]} bonus won`:`${FIELD_NAMES[f]} fixes pay +1 insight`}</span>`};
const fowRecords=labRecords;
labRecords=function(){const rows=fowRecords();rows.push(['Fields of the week won',Number(state.fieldWeeks)||0]);return rows};
// Team study: while the team is tired, the first Code Lab fix of a day lifts morale by 1.
function fixesOnDay(d){const r=(state.codeLab&&state.codeLab.rewarded)||{};let n=0;for(const k in r)if(Number(r[k])===Number(d))n++;return n}
function checkStudy(){const d=Number(state.day)||1;if(Number(state.studyDay)===d||morale()>=MORALE_MAX||!fixesOnDay(d))return false;state.studyDay=d;state.morale=Math.min(MORALE_MAX,morale()+1);state.studySessions=(Number(state.studySessions)||0)+1;log(`📖 Team study session: a Code Lab fix lifts morale to ${state.morale} of ${MORALE_MAX}.`);return true}
const studyRender=render;
render=function(){if(state.started&&checkStudy())save();studyRender()};
const studyCrunchHtml=crunchHtml;
crunchHtml=function(r){const h=studyCrunchHtml(r);return h?h.replace('and morale comes back 1 a week.</small>','and morale comes back 1 a week, or 1 a day from a Code Lab fix.</small>'):h};
const studyRecords=labRecords;
labRecords=function(){const rows=studyRecords();rows.push(['Team study sessions',Number(state.studySessions)||0]);return rows};
// Stretch goals: once a season goal is claimed, doubling it before the season ends pays +2 research insight.
const STRETCH_INSIGHT=2;
function stretchNeed(n){return seasonGoal(n)[1]*2}
function stretchHtml(){const s=state.season;if(!s||!s.claimed)return '';if(s.stretch)return '<p class="sg-done">Stretch goal claimed too. A new goal comes with the next season.</p>';const need=stretchNeed(s.n),have=Math.min(need,seasonProgress());return `<p class="sg-stretch">Stretch goal: ${have} of ${need}, double the target, for +${STRETCH_INSIGHT} insight</p>${have>=need?'<button data-testid="claim-stretch" onclick="claimStretch()">Claim the stretch reward</button>':''}`}
function claimStretch(){const s=state.season;if(!s||!s.claimed||s.stretch||seasonProgress()<stretchNeed(s.n))return false;s.stretch=true;state.research=(Number(state.research)||0)+STRETCH_INSIGHT;state.stretchesWon=(Number(state.stretchesWon)||0)+1;addStory(`Doubled the season ${s.n} goal`);log(`🎯 Season ${s.n} stretch goal met: +${STRETCH_INSIGHT} research insight.`);save();render();return true}
const stretchSeasonHtml=seasonHtml;
seasonHtml=function(){const h=stretchSeasonHtml();return h&&state.season&&state.season.claimed?h.replace('<p class="sg-done">Claimed. A new goal comes with the next season.</p>','<p class="sg-done">Claimed.</p>'+stretchHtml()):h};
const stretchRecords=labRecords;
labRecords=function(){const rows=stretchRecords();rows.push(['Stretch goals met',Number(state.stretchesWon)||0]);return rows};
// Stretch goals join the decision tray and the season recap.
DECISION_SELECTORS.push('.season-goal [data-testid="claim-stretch"]');
function stretchRow(r){return r&&r.goal?['Stretch goal',r.stretch?'Met, +2 insight':'Not met']:null}
const stretchCheckSeason=checkSeason;
checkSeason=function(){const old=state.season?Object.assign({},state.season):null;const out=stretchCheckSeason.apply(this,arguments);const r=state.seasonRecap;if(old&&r&&r.n===old.n&&!('stretch' in r))r.stretch=!!old.stretch;return out};
const stretchRecapHtml=seasonRecapHtml;
seasonRecapHtml=function(){const h=stretchRecapHtml(),row=stretchRow(state.seasonRecap);return h&&row?h.replace('</dl>',`<div><dt>${row[0]}</dt><dd>${row[1]}</dd></div></dl>`):h};
// Recharged team: the first model shipped after a tired team gets back to full morale adds +1 reputation.
const RESTED_REP=1;
function noteDip(){if(morale()<MORALE_MAX&&!state.moraleDipped){state.moraleDipped=true;return true}return false}
function payRested(m0){if(m0<MORALE_MAX){state.moraleDipped=true;return false}if(!state.moraleDipped)return false;state.moraleDipped=false;state.reputation=(Number(state.reputation)||0)+RESTED_REP;state.restedShips=(Number(state.restedShips)||0)+1;log(`🌿 Team recharged: the first ship back at full morale adds +${RESTED_REP} reputation.`);return true}
const restedCompleteRun=completeRun;
completeRun=function(){const before=(state.models||[]).length,m0=morale();const out=restedCompleteRun.apply(this,arguments);if((state.models||[]).length>before&&payRested(m0))save();return out};
const dipRender=render;
render=function(){if(state.started&&noteDip())save();return dipRender.apply(this,arguments)};
const restedRecords=labRecords;
labRecords=function(){const rows=restedRecords();rows.push(['Recharged ships',Number(state.restedShips)||0]);return rows};
// Comeback: the first model that beats Helix right after one that lost to it adds +1 research insight.
const COMEBACK_INSIGHT=1;
function beatsRival(m){return !!m&&Number.isFinite(Number(m.rival))&&Number(m.score)>Number(m.rival)}
function lostRival(m){return !!m&&Number.isFinite(Number(m.rival))&&!(Number(m.score)>Number(m.rival))}
function payComeback(){const ms=state.models||[];if(ms.length<2)return false;const now=ms[ms.length-1],prev=ms[ms.length-2];if(!beatsRival(now)||!lostRival(prev))return false;state.research=(Number(state.research)||0)+COMEBACK_INSIGHT;state.comebacks=(Number(state.comebacks)||0)+1;log(`🔁 Comeback: this model beat Helix right after a loss, +${COMEBACK_INSIGHT} research insight.`);return true}
const comebackCompleteRun=completeRun;
completeRun=function(){const before=(state.models||[]).length;const out=comebackCompleteRun.apply(this,arguments);if((state.models||[]).length>before&&payComeback())save();return out};
const comebackRecords=labRecords;
labRecords=function(){const rows=comebackRecords();rows.push(['Comebacks',Number(state.comebacks)||0]);return rows};
ensureMomentum();save();render();
