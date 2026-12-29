// Frontier Lab V3 — return loop without streak pressure.
// Uses unfinished ambitions, current company state, and weakest mastery to make re-entry easy.

const RETURN_BRIEF_GAP_MS=4*60*60*1000;
const _previousSeen=Number(state.lastSeenAt||0);
let _briefingPending=!!(state.started&&_previousSeen&&Date.now()-_previousSeen>RETURN_BRIEF_GAP_MS);

function masteryTarget(){
  const keys=["GRAD","PP","ROUTE","DEDUP","ORR","CHIN","LOST","SPIKE","RHACK","TMPL","NOISE","CONTAM","TTFT","DPO","FSDP","FP8","FLASH"];
  return keys.sort((a,b)=>(state.knowledge[a]||0)-(state.knowledge[b]||0))[0];
}
// The briefing names the concept in full, so a new player knows what PP or ORR means (play-test idea 5).
function masteryTargetLabel(){const k=masteryTarget(),name=typeof CONCEPT_CHIP_NAMES==='object'&&CONCEPT_CHIP_NAMES?CONCEPT_CHIP_NAMES[k]:null;return name?`${name} (${k})`:k}
function nextFocusThread(){
  if(state.selectedIncident){const i=INCIDENTS.find(x=>x.id===state.selectedIncident);return i?`Resolve ${i.title}`:"Resolve live incident"}
  if(state.launchChoice&&!state.activeRun)return `Choose how ${state.launchChoice.model} launches`;if(state.paperChoice&&!state.activeRun)return `Decide where the ${state.paperChoice.model} paper goes`;if(state.labEvent)return `Answer the week ${state.labEvent.week} lab event`;if(state.season&&!state.season.claimed&&typeof seasonProgress==='function'&&seasonProgress()>=seasonGoal(state.season.n)[1])return `Claim the season ${state.season.n} reward`;
  if(state.activeRun)return `Advance ${state.activeRun.name} · ${state.activeRun.progress}% complete`;
  const honor=typeof LAB_HONORS!=="undefined"&&typeof honorStatus==="function"?LAB_HONORS.find(h=>honorStatus(h).ready):null;
  if(honor)return `Claim the ${honor.name} honor for +${honor.insight} research insight`;
  if(!state.models.length)return `Launch ${state.prefix}-1 and establish your first model lineage`;
  const ready=TECH_TREE.find(t=>!hasTech(t.id)&&t.requires.every(hasTech)&&state.research>=t.cost);
  if(ready)return `Research ${ready.name} to unlock ${ready.effect.toLowerCase()}`;
  const next=MODEL_TIERS.find(t=>!state.models.some(m=>m.tier===t.name)&&tierAvailable(t));
  if(next)return `Prepare the ${next.name} training run`;
  return `Strengthen ${masteryTarget()} mastery through the next incident`;
}
function nextUnlockText(){
  const locked=MODEL_TIERS.find(t=>!tierAvailable(t));
  if(locked)return `${locked.name}: needs infra ${locked.minInfra}${locked.requires?` + ${locked.requires}`:""}`;
  return "Frontier-scale research campaign";
}
function closeLabBriefing(){_briefingPending=false;const el=document.querySelector('.lab-brief-back');if(el)el.remove();document.body.classList.remove('lab-brief-open')}
function labBriefing(){
  if(!_briefingPending||!state.started)return"";
  const hours=Math.max(4,Math.round((Date.now()-_previousSeen)/3600000));
  const run=state.activeRun?`${state.activeRun.name} · ${state.activeRun.progress}% · ${state.activeRun.phase}`:"No active training run";
  const rival=typeof rivalScore==="function"?rivalScore():"—";
  return `<div class="lab-brief-back"><div class="lab-brief"><div class="eyebrow">LAB BRIEFING · ${hours}H SINCE LAST SESSION</div><h2>${esc(state.company)} is exactly where you left it.</h2><p>No streak lost. No progress expired. Here is the shortest path back into flow.</p><div class="brief-grid"><div><span>TRAINING</span><b>${esc(run)}</b></div><div><span>COMPETITION</span><b>Helix score ${rival}</b></div><div><span>MASTERY TARGET</span><b>${esc(masteryTargetLabel())}</b></div><div><span>NEXT UNLOCK</span><b>${esc(nextUnlockText())}</b></div></div><div class="focus-thread"><span>NEXT THREAD</span><b>${esc(nextFocusThread())}</b></div><button class="primary" data-testid="jump-back-in" onclick="closeLabBriefing()">JUMP BACK IN →</button></div></div>`;
}
function injectFocusThread(){
  if(!state.started)return;const campus=document.querySelector('.campus');if(!campus)return;const old=campus.querySelector('.focus-thread-chip');if(old)old.remove();campus.insertAdjacentHTML('beforeend',`<div class="focus-thread-chip"><span>FOCUS THREAD</span><b>${esc(nextFocusThread())}</b></div>`);if(_briefingPending&&!document.querySelector('.lab-brief-back')){const html=labBriefing();if(html){document.body.insertAdjacentHTML('beforeend',html);document.body.classList.add('lab-brief-open')}}
}
const _engagementRender=render;
render=function(){_engagementRender();injectFocusThread()};
window.addEventListener('pagehide',()=>{try{state.lastSeenAt=Date.now();localStorage.setItem('frontier-lab-v3',JSON.stringify(state))}catch(e){}});
window.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){try{state.lastSeenAt=Date.now();localStorage.setItem('frontier-lab-v3',JSON.stringify(state))}catch(e){}}});
injectFocusThread();
