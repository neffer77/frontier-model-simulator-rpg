import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';
const base=process.env.TEST_URL||'http://127.0.0.1:4173/';const out=path.resolve('artifacts/run-monitor-frontieros');fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true});const errors=[];
// P5.4.1: read actual incident evidence and cross-check the reference catalog
// without recording new evidence, changing the run, or spending resources.
async function investigationJourney(page,surface){
 try{
 await page.evaluate(()=>{
   state.started=true;state.day=61;state.cash=30000000;state.compute=500;
   state.activeRun={name:'NOVA-OVERLAP-'+state.day,tier:'7b',progress:44,phase:'pretraining',physics:{steps:1000,batch:1048576,tokens:1048576000,flops:1.2e20,gpuHours:240},startedDay:61,loss:1.928,incident:'contam'};
   state.selectedIncident='contam';state.workstation=newWorkstation('contam');
   ensureIncidentRecord('contam');ensureDataEvals();save();
 });
 const stateOf=()=>page.evaluate(()=>({day:state.day,cash:state.cash,compute:state.compute,run:state.activeRun,workstation:state.workstation,dataEvals:state.dataEvals,models:state.models,incidents:state.organization.incidents}));
 const visible=async app=>{await page.locator('[data-frontieros-native-app="'+app+'"]').waitFor({state:'visible'});await page.waitForFunction(id=>window.frontierOsSessionSnapshot?.().current?.appId===id,app,{timeout:8000})};
 const launch=await page.evaluate(()=>frontierOsNavigate('training',{detail:'contam/metrics'}));assert(launch.ok);await visible('training');
 await page.locator('[data-rm-inspect="metrics"]').click();
 // Desktop also shows a Data app icon, so use Run Monitor's own view tab.
 await page.locator('[data-rm-view="data"]').click();
 await page.locator('[data-rm-inspect="data"]').click();await visible('training');
 const before=await stateOf();assert(before.workstation.investigated.includes('data'));assert(before.workstation.investigated.includes('metrics'));
 await page.getByRole('button',{name:'Open Data Explorer',exact:true}).click();await visible('data');
 assert.equal((await page.evaluate(()=>frontierDataExplorerSnapshot())).selectedSource,'code');
 assert.equal((await page.evaluate(()=>frontierDataExplorerSnapshot())).view,'provenance');
 assert(await page.getByText(/312 prompts have/).isVisible(),'Collected incident data missing');
 const initialLink=await page.evaluate(()=>frontierEventJournal({type:'investigation.*',limit:30}));assert(initialLink.some(e=>e.type==='investigation.link.opened'&&e.data.target==='data'&&e.data.ok));
 await page.getByRole('button',{name:'Mixture',exact:true}).click();
 assert(await page.locator('[data-dx-normalize]').isDisabled(),'Linked configuration changes must be disabled');
 await page.getByRole('button',{name:'Provenance',exact:true}).click();
 await page.locator('.dx-source-strip [data-dx-source="web"]').click();
 assert.equal((await page.evaluate(()=>frontierDataExplorerSnapshot())).selectedSource,'web');
 await page.screenshot({path:path.join(out,surface+'-investigation-data.png'),fullPage:true});
 const dataDetail=await page.evaluate(()=>frontierOsSessionSnapshot().current.detail);
 await page.reload({waitUntil:'networkidle'});await visible('data');
 assert.equal(await page.evaluate(()=>frontierOsSessionSnapshot().current.detail),dataDetail);
 assert(await page.getByText(/312 prompts have/).isVisible());
 assert.equal((await page.evaluate(()=>frontierDataExplorerSnapshot())).selectedSource,'web','Data source did not persist');
 await page.getByRole('button',{name:'Compare evaluation trust',exact:true}).click();await visible('evals');
 let evals=await page.evaluate(()=>frontierEvalBenchSnapshot());
 assert.equal(evals.selectedSlice,'public-code');assert.equal(evals.slices.find(x=>x.id==='public-code').status,'quarantine');
 assert(await page.getByText(/private holdout: 61/).isVisible(),'Collected incident metrics missing');
 await page.locator('[data-eb-slice="coding"]').click();
 await page.getByRole('button',{name:'Scorecard',exact:true}).click();
 {const gate=page.locator('[data-eb-run-gate]');assert.equal(await gate.count(),1,'one release gate button');assert(await gate.isDisabled(),'Linked release action must be disabled');assert.match(await gate.innerText(),/Run release gate/)}
 await page.getByRole('button',{name:'Slices',exact:true}).click();
 assert.equal((await page.evaluate(()=>frontierEvalBenchSnapshot())).selectedSlice,'coding');
 await page.reload({waitUntil:'networkidle'});await visible('evals');
 assert.equal((await page.evaluate(()=>frontierEvalBenchSnapshot())).selectedSlice,'coding');
 await page.screenshot({path:path.join(out,surface+'-investigation-eval.png'),fullPage:true});
 await page.getByRole('button',{name:'Back to Data Explorer',exact:true}).click();await visible('data');
 assert.equal(await page.evaluate(()=>frontierOsSessionSnapshot().current.detail),dataDetail);
 await page.getByRole('button',{name:'Back to Run Monitor',exact:true}).click();await visible('training');
 assert.equal(await page.evaluate(()=>frontierOsSessionSnapshot().current.detail),'contam/data');
 assert.deepEqual(await stateOf(),before,'Read-only investigation changed canonical state');
 // A saved destination route must not reopen a different run or manufacture
 // a new workstation if the originating run is no longer active.
 await page.getByRole('button',{name:'Open Data Explorer',exact:true}).click();await visible('data');
 await page.evaluate(()=>{state.activeRun.name='NOVA-REPLACEMENT';save()});
 const changed=await stateOf();
 await page.reload({waitUntil:'networkidle'});await visible('data');
 assert(await page.getByText('Original investigation unavailable',{exact:true}).isVisible());
 // The shared locked-state system appends "Unavailable now" to disabled controls, so
 // address the stale return links by their stable hooks and check the label separately.
 for(const [hook,label] of [['run','Back to Run Monitor'],['evals','Compare evaluation trust']]){const link=page.locator(`[data-dx-investigation="${hook}"]`);assert.equal(await link.count(),1,`${label} link missing on stale investigation`);assert(await link.isDisabled(),`${label} must be disabled on a stale investigation`);assert.match(await link.textContent(),new RegExp(label));}
 assert.deepEqual(await stateOf(),changed,'Stale investigation altered the replacement run');
 const malformed=await page.evaluate(()=>frontierInvestigation.status(frontierInvestigation.split('source/code/provenance/investigation/bad').context));assert.equal(malformed.available,false);
 return {phoneOrDesktop:surface,readOnly:true,source:'code',restoredSource:'web',slice:'public-code',reload:true,staleGuard:true};
 }catch(error){
  await page.screenshot({path:path.join(out,surface+'-investigation-failure.png'),fullPage:true}).catch(()=>{});
  const evidence=await page.evaluate(()=>({session:window.frontierOsSessionSnapshot?.(),run:window.frontierRunMonitorSnapshot?.(),data:window.frontierDataExplorerSnapshot?.(),evals:window.frontierEvalBenchSnapshot?.(),events:window.frontierEventJournal?.({limit:200})})).catch(()=>null);
  fs.writeFileSync(path.join(out,surface+'-investigation-failure.json'),JSON.stringify({error:String(error.stack||error),evidence},null,2));
  // Artifacts are not always reachable by reviewers; print the decisive DOM facts in the job log too.
  const dom=await page.evaluate(()=>{const bars=[...document.querySelectorAll('.dx-investigation,.eb-investigation')];return {mobile:window.frontierMobileShellSnapshot?.(),htmlClass:document.documentElement.className,bars:bars.map(b=>{const chain=[];for(let n=b;n&&n!==document;n=n.parentElement){if(n.hidden||n.inert||n.getAttribute('aria-hidden')!=null||n.getAttribute('role')||n.getAttribute('aria-modal'))chain.push({tag:n.tagName,id:n.id,cls:String(n.className).slice(0,80),hidden:n.hidden,inert:!!n.inert,ariaHidden:n.getAttribute('aria-hidden'),role:n.getAttribute('role'),modal:n.getAttribute('aria-modal')})}const r=b.getBoundingClientRect();return {html:b.outerHTML.slice(0,900),rect:[r.x,r.y,r.width,r.height],display:getComputedStyle(b).display,chain}}),overlays:[...document.querySelectorAll('[aria-modal="true"],[role="dialog"]')].filter(x=>x.getClientRects().length).map(x=>String(x.className).slice(0,80))}}).catch(e=>({domError:String(e)}));
  console.error('INVESTIGATION FAILURE '+surface+' '+JSON.stringify({error:String(error.message||error).slice(0,400),session:evidence?.session?.current||null,data:evidence?.data||null,dom}));
  await page.context().tracing.stop({path:path.join(out,surface+'-investigation-failure-trace.zip')}).catch(()=>{});
  throw error;
 }
}
const phone=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});await phone.tracing.start({screenshots:true,snapshots:true,sources:true});const p=await phone.newPage();p.on('pageerror',e=>errors.push(String(e?.stack||e)));
await p.goto(`${base}?frontieros=1`,{waitUntil:'networkidle'});await p.evaluate(()=>{localStorage.clear();sessionStorage.clear()});await p.reload({waitUntil:'networkidle'});
// P5 run control: a phone player can launch the next run and advance it from Run Monitor,
// through the same owners as the classic screen, and the run waits once an incident pages.
{
  await p.evaluate(()=>{state.started=true;state.activeRun=null;state.selectedIncident=null;state.workstation=null;state.infra=1;state.cashM=2.4;state.compute=18000;save()});
  const opened=await p.evaluate(()=>frontierOsNavigate('training'));assert.equal(opened.ok,true);await p.locator('[data-frontieros-native-app="training"]').waitFor({timeout:8000});
  const idle=p.locator('[data-rm-runctl="idle"]');await idle.waitFor({state:'visible'});
  const small=idle.locator('[data-rm-launch="350m"]');assert.equal(await small.isDisabled(),false,'the smallest run must be launchable on a fresh lab');
  const big=idle.locator('[data-rm-launch="70b"]');assert(await big.isDisabled(),'a locked tier must not launch');assert.match(await big.textContent(),/Needs infrastructure/);
  const box=await small.boundingBox();assert(box&&box.height>=44,'tier buttons must be at least 44px tall');
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'run control must not overflow the phone width');
  assert(await p.evaluate(()=>{const b=[...document.querySelectorAll('.rm-nav button')];return b.length===7&&b.every(x=>x.scrollWidth<=x.clientWidth+1&&x.getBoundingClientRect().width>=44)}),'Run Monitor tabs must show their whole label on the phone, not shrink into each other');
  // Run result: the last finished model is explained term by term, and each tier shows the index it would reach.
  {
    await p.evaluate(()=>{state.tech=['flash','fsdp'];state.models=[{name:'PREV-1',tier:'350M Dense',paramsB:.35,tokensB:7,day:3,score:45,incidents:0},{name:'ATLAS-2',tier:'350M Dense',paramsB:.35,tokensB:7,day:9,score:47,techCount:2,incidents:1,earned:{reputation:4,research:1,cashM:.2}}];save();frontierRunMonitorSetView('overview')});
    const card=p.locator('[data-rm-result="ATLAS-2"]');await card.waitFor({state:'visible'});const txt=await card.textContent();
    assert.match(txt,/ATLAS-2 finished at capability index 47/);assert.match(txt,/\+2 on PREV-1 \(45\)/);
    assert.match(txt,/Base\s*42/);assert.match(txt,/Size, 350M\s*\+2\.3/);assert.match(txt,/Research, 2 upgrades\s*\+3/);
    assert.match(txt,/each 10× in parameters adds about 18 points/);assert.match(txt,/about 20 per parameter/);assert.match(txt,/Earned 4 reputation, 1 research and \$200K back\. 1 incident/);
    assert.match(txt,/not a benchmark/);
    const rep=await p.evaluate(()=>({r:frontierRunReport(),big:frontierCapabilityParts(7,2)}));
    assert.equal(rep.r.score,47);assert.equal(rep.r.delta,2);assert.equal(rep.r.parts.base,42);
    const proj=await p.locator('[data-rm-launch="350m"] [data-rm-proj]').getAttribute('data-rm-proj');assert.equal(Number(proj),47,'the 350M projection uses the same formula as the finished run');
    assert.equal(Number(await p.locator('[data-rm-launch="7b"] [data-rm-proj]').getAttribute('data-rm-proj')),rep.big.total,'each tier projects with the current research');
    const tb=await p.locator('[data-rm-launch="350m"]').boundingBox();assert(tb&&tb.height>=44,'tier buttons stay at least 44px with the projection');
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'the run result must not overflow the phone width');
    assert.equal(await p.evaluate(()=>{state.models[1].score=99;return frontierRunReport().parts}),null,'a score that the formula did not produce shows no breakdown');
    await p.evaluate(()=>{state.models[1].score=47;frontierRunMonitorSetView('overview')});
    // How the run went: each incident of the run, what the player did, and a word from the owning teammate.
    await p.evaluate(()=>{window.__rmPrev={h:state.runHistory,e:state.learningEvidence,n:state.npcEmployees,t:state.npcTeam};state.runHistory=[{run:'PREV-1',incident:'ttft',day:2,grade:'A',minutes:9,compute:1,tools:['metrics']},{run:'ATLAS-2',incident:'nan',day:6,grade:'B',minutes:21,compute:2,tools:['metrics','data','systems']},{run:'ATLAS-2',incident:'contam',day:8,grade:'S',minutes:7,compute:1,tools:['data']}];
      state.learningEvidence=[{concept:'GRAD',incident:'nan',kind:'application',day:6,grade:'B',correctHypothesis:true,hints:0,falseMoves:1,independent:false},{concept:'CONTAM',incident:'contam',kind:'application',day:8,grade:'S',correctHypothesis:true,hints:0,falseMoves:0,independent:true}];
      state.npcEmployees=undefined;state.npcTeam=undefined;frontierRunMonitorSetView('overview')});
    const story=card.locator('[data-rm-story]');await story.waitFor({state:'visible'});
    assert.equal(await story.locator('[data-rm-story-row]').count(),2,'only incidents of the last run are told');assert.equal((await story.locator('[data-rm-story-sum]').textContent()).trim(),'2 incidents, 1 solved on your own.');
    const nan=story.locator('[data-rm-story-row="nan"]');const nanTxt=await nan.textContent();
    assert.match(nanTxt,/Day 6 · Run anomaly: gradient explosion/);assert.match(nanTxt,/Grade B · 3 tools checked · 21 min/);assert.match(nanTxt,/Solved with help: 1 rejected fix\./);
    assert.match(nanTxt,/first fix missed the cause and cost us a day/);assert.equal(await nan.locator('[data-rm-story-voice]').getAttribute('data-rm-story-voice'),'maya','the training teammate speaks for a training incident');
    const con=story.locator('[data-rm-story-row="contam"]');assert.match(await con.textContent(),/Solved on your own\./);assert.match(await con.textContent(),/named the cause before you changed anything/);
    assert.equal(await con.locator('[data-rm-story-voice]').getAttribute('data-rm-story-voice'),'zoe','the evals teammate speaks for contamination');
    const rs=await p.evaluate(()=>{const before=JSON.stringify({h:state.runHistory,e:state.learningEvidence,n:state.npcEmployees??null});const r=frontierRunStory('ATLAS-2');return {r,same:before===JSON.stringify({h:state.runHistory,e:state.learningEvidence,n:state.npcEmployees??null})}});
    assert.equal(rs.same,true,'telling the story changes nothing');assert.equal(rs.r[0].how,'with-help');assert.equal(rs.r[1].how,'on-your-own');
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'the run story must not overflow the phone width');
    // Your models so far: every finished model's index side by side, best marked.
    const lin=card.locator('[data-rm-lineage]');assert.equal(await lin.getAttribute('data-rm-lineage'),'2');
    assert.match(await lin.textContent(),/2 finished\. Best: ATLAS-2 at 47\./);assert.equal(await lin.locator('li').count(),2);
    assert.match(await lin.locator('[data-rm-lineage-row="ATLAS-2"]').getAttribute('class'),/is-best/);assert.match(await lin.locator('[data-rm-lineage-row="ATLAS-2"]').getAttribute('class'),/is-last/);
    const ln=await p.evaluate(()=>{const ms=state.models;state.models=Array.from({length:10},(_,i)=>({name:`M-${i+1}`,tier:'350M Dense',paramsB:.35,day:i+1,score:44+(i%4)}));const r=frontierLineage();state.models=ms;return r});
    assert.equal(ln.count,10);assert.equal(ln.rows.length,8,'only the last eight are shown');assert.equal(ln.rows[0].name,'M-3');assert.equal(ln.best.name,'M-8','the latest of equal bests is named');
    assert.equal(await p.evaluate(()=>{const ms=state.models;state.models=[ms[1]];const r=frontierLineage();state.models=ms;return r}),null,'one model needs no comparison');
    await card.screenshot({path:path.join(out,'phone-run-result.png')});
    await p.evaluate(()=>{const k=window.__rmPrev;state.tech=[];state.models=[];state.runHistory=k.h;state.learningEvidence=k.e;state.npcEmployees=k.n;state.npcTeam=k.t;save();frontierRunMonitorSetView('overview')});await p.locator('[data-rm-result]').waitFor({state:'detached'});
  }
  // Scaling-law planner: predict first, then explore compute-optimal size and data for each budget.
  {
    const ask=p.locator('[data-rm-scale="ask"]');await ask.waitFor({state:'visible'});
    assert.match(await ask.textContent(),/compute budget grows 4×/);assert.equal(await p.locator('[data-rm-scale-plan]').count(),0,'the planner opens only after a prediction');
    const opts=ask.locator('[data-rm-scale-guess]');assert.equal(await opts.count(),3);
    for(let k=0;k<3;k++){const b=await opts.nth(k).boundingBox();assert(b&&b.height>=44,'prediction answers must be at least 44px tall')}
    await ask.locator('[data-rm-scale-guess="params"]').click();
    const plan=p.locator('[data-rm-scale="plan"]');await plan.waitFor({state:'visible'});
    assert.equal(await plan.locator('[data-rm-scale-result]').getAttribute('data-rm-scale-result'),'wrong');
    assert.match(await plan.textContent(),/about 2× parameters and 2× tokens/);assert.match(await plan.textContent(),/undertrained/);
    assert(await plan.locator('[data-rm-scale-guess="params"]').isDisabled(),'a prediction is answered once');{const nm=await p.evaluate(()=>{window.frontierLockedStateSync?.();return document.querySelectorAll('[data-fl-answered] .fl-unavailable-meta').length});assert.equal(nm,0,'scaling prediction: answered options must not say Unavailable now');}assert.match(await plan.locator('[data-rm-scale-guess="both"]').getAttribute('class'),/is-right/);
    const p1=plan.locator('[data-rm-scale-plan="1"]');assert.match(await p1.textContent(),/2\.5×10¹⁹ FLOPs/);assert.match(await p1.textContent(),/458M parameters/);assert.match(await p1.textContent(),/9\.2B tokens/);
    const m64=plan.locator('[data-rm-scale-mult="64"]');const mb=await m64.boundingBox();assert(mb&&mb.height>=44&&mb.width>=44,'budget choices must be at least 44px');
    await m64.click();const p64=p.locator('[data-rm-scale-plan="64"]');await p64.waitFor({state:'visible'});
    assert.match(await p64.textContent(),/3\.7B parameters/);assert.match(await p.locator('.rm-scale-near').textContent(),/7B Dense/);
    const sp=await p.evaluate(()=>({a:frontierScalePlan(1),b:frontierScalePlan(4),c:frontierScalePlan(16)}));
    assert(Math.abs(sp.b.paramsB/sp.a.paramsB-2)<1e-9&&Math.abs(sp.b.tokensB/sp.a.tokensB-2)<1e-9,'4× compute is 2× parameters and 2× tokens');
    assert(Math.abs(sp.c.tokensB/sp.c.paramsB-20)<1e-9,'the plan keeps 20 tokens per parameter');
    const before=await p.evaluate(()=>JSON.stringify({c:state.cashM,k:state.compute,r:state.activeRun,m:state.models,e:state.learningEvidence}));
    await plan.locator('[data-rm-scale-mult="4"]').click();
    assert.equal(await p.evaluate(()=>JSON.stringify({c:state.cashM,k:state.compute,r:state.activeRun,m:state.models,e:state.learningEvidence})),before,'the planner changes nothing in the lab');
    const sev=await p.evaluate(()=>frontierEventJournal({type:'run-monitor.scaling.answered',limit:5}));assert(sev.some(e=>e.data.guess==='params'&&e.data.correct===false));
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'the planner must not overflow the phone width');
    await plan.screenshot({path:path.join(out,'phone-scaling-planner.png')});
  }
  await p.screenshot({path:path.join(out,'phone-run-control-idle.png'),fullPage:true});
  const before=await p.evaluate(()=>({cash:state.cashM,compute:state.compute}));
  await small.click();
  const active=p.locator('[data-rm-runctl="active"]');await active.waitFor({state:'visible'});
  const run=await p.evaluate(()=>({run:state.activeRun,cash:state.cashM,compute:state.compute}));
  assert.equal(run.run?.tier,'350m','launch must start the chosen tier');assert(run.cash<before.cash,'launch must spend the launch budget');assert(run.compute<before.compute,'launch must spend compute');
  // A stage change (first incident, first model) opens a milestone card over the app on the next frame; the player taps Continue.
  const continueMilestone=async()=>{await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));const card=p.locator('.feel-milestone');if(await card.count()){await card.locator('button').first().click();await card.first().waitFor({state:'detached'})}};
  await continueMilestone();
  let after=run.run;
  for(let n=0;n<8&&after&&!after.incident&&after.progress===run.run.progress;n++){await p.locator('[data-rm-advance]').click();after=await p.evaluate(()=>state.activeRun);await continueMilestone()}
  assert(!after||after.incident||after.progress>run.run.progress,'advance must move the run, page an incident, or finish it');
  if(after?.incident){assert.equal(await p.locator('[data-rm-advance]').count(),0,'the run waits while an incident is open');assert(await p.locator('.rm-callout').isVisible(),'the paged incident must show')}
  await continueMilestone();assert.equal(await p.locator('.feel-milestone').count(),0,'the milestone card must close on Continue');
  await p.screenshot({path:path.join(out,'phone-run-control-active.png'),fullPage:true});
  const ev=await p.evaluate(()=>frontierEventJournal({type:'run-monitor.run.*',limit:20}));
  assert(ev.some(e=>e.type==='run-monitor.run.launched'&&e.data.ok&&e.data.tier==='350m'));assert(ev.some(e=>e.type==='run-monitor.run.advanced'&&e.data.ok));
  // L07 review: a concept applied in an earlier incident comes back as an optional, spaced question.
  {
    await p.evaluate(()=>{state.activeRun=null;state.selectedIncident=null;state.workstation=null;state.day=20;state.learningEvidence=[{concept:'GRAD',kind:'application',day:12,correctHypothesis:true,hints:0,falseMoves:0,independent:true,v:1}];save()});
    assert.equal((await p.evaluate(()=>frontierOsNavigate('training'))).ok,true);await continueMilestone();
    const card=p.locator('.rm-overview [data-fl-review="GRAD"]');await card.waitFor({state:'visible'});
    assert.match(await card.textContent(),/REVIEW · OPTIONAL · 1 READY/);assert.match(await card.textContent(),/no penalty/i);
    const opt=card.locator('[data-fl-review-option="cause"]');const ob=await opt.boundingBox();assert(ob&&ob.height>=44,'review answers must be at least 44px tall');
    await opt.click();
    const done=p.locator('.rm-overview [data-fl-review-result="right"]');await done.waitFor({state:'visible'});
    assert.match(await done.textContent(),/comes back on day 23, in 3 days/,'a right answer spaces the next review out');
    assert.equal(await done.locator('[data-fl-review-option]:not([disabled])').count(),0,'an answered review cannot be answered again');{const nm=await p.evaluate(()=>{window.frontierLockedStateSync?.();return document.querySelectorAll('[data-fl-answered] .fl-unavailable-meta').length});assert.equal(nm,0,'review: answered options must not say Unavailable now');}
    const last=await p.evaluate(()=>state.learningEvidence.at(-1));assert.equal(last.kind,'recall');assert.equal(last.concept,'GRAD');assert.equal(last.caseId,'grad-clip-hides');assert.equal(last.correct,true);
    assert.equal(await p.evaluate(()=>recordLearningRecall('GRAD','grad-fp16','overflow')),null,'a concept that is not due cannot be reviewed again, so reviews cannot be farmed');
    assert.equal(await p.evaluate(()=>frontierMasteryEvidence('GRAD').level),'independent','a review never changes the mastery level');
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'the review card must not overflow the phone width');
    await done.scrollIntoViewIfNeeded();await p.screenshot({path:path.join(out,'phone-review-answered.png'),fullPage:true});
    const rv=await p.evaluate(()=>frontierEventJournal({type:'run-monitor.review.*',limit:5}));assert(rv.some(e=>e.data.ok&&e.data.correct&&e.data.term==='GRAD'),'the answer emits run-monitor.review.answered');
    const cmd=await p.evaluate(()=>frontierCommandRegistry().some(c=>c.name==='learning.review.answer'));assert(cmd,'learning.review.answer is registered');
  }
  // L06 focus: choose what the next ordinary incident tests; the draw honours it once, then clears it.
  {
    await p.evaluate(()=>{state.activeRun={name:'NOVA-FOCUS',tier:'350m',progress:30,phase:'pretraining',physics:{steps:1000,batch:1048576,tokens:1048576000,flops:1.2e20,gpuHours:240},startedDay:20,loss:2.1,incident:null,balanceIncidentCount:0};state.selectedIncident=null;state.workstation=null;state.learningFocus=null;state.role='Full-Stack Frontier Engineer';state.learningEvidence=[{concept:'PP',kind:'application',day:12,correctHypothesis:false,hints:2,falseMoves:1,independent:false,v:1}];if(state.balancePacing)state.balancePacing.lastResolvedIncidentDay=null;if(state.campaign)state.campaign.failureInjected=true;save()});
    assert.equal((await p.evaluate(()=>frontierOsNavigate('training'))).ok,true);await continueMilestone();
    const card=p.locator('.rm-overview .fl-focus');await card.waitFor({state:'visible'});
    assert.equal(await card.getAttribute('data-fl-focus-recommended'),'PP','help-only evidence is recommended first');
    assert.match(await card.textContent(),/Recommended: Pipeline bubbles/);assert.match(await card.textContent(),/only with help/);
    assert.equal(await card.locator('[data-fl-focus-term=""]').getAttribute('aria-pressed'),'true','Surprise me is the default');
    const ttft=card.locator('[data-fl-focus-term="TTFT"]');const tb=await ttft.boundingBox();assert(tb&&tb.height>=44,'focus choices must be at least 44px tall');
    const stacked=await ttft.evaluate(b=>{const t=b.querySelector('b').getBoundingClientRect(),s=b.querySelector('small').getBoundingClientRect(),r=b.getBoundingClientRect();return s.top>=t.bottom-1&&Math.abs(t.left-s.left)<2&&t.left-r.left<24});assert(stacked,'a focus choice shows its level under its name, left-aligned, not squeezed beside it');
    await ttft.click();
    await p.locator('.rm-overview .fl-focus[data-fl-focus="TTFT"]').waitFor({state:'visible'});
    assert.match(await p.locator('.rm-overview .fl-focus').textContent(),/The next incident will test Time to first token/,'the player can choose against the recommendation');
    assert.equal(await p.evaluate(()=>state.learningFocus?.term),'TTFT');
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'the focus card must not overflow the phone width');
    await p.locator('.rm-overview .fl-focus').scrollIntoViewIfNeeded();await p.screenshot({path:path.join(out,'phone-focus-chosen.png'),fullPage:true});
    // Force the incident roll so the draw runs: the focus picks the incident, then clears.
    await p.evaluate(()=>{window.__rnd=Math.random;Math.random=()=>0.1;window.__debt=window.maybeTriggerDebtIncident;window.maybeTriggerDebtIncident=()=>false});
    try{await p.locator('[data-rm-advance]').click()}finally{await p.evaluate(()=>{Math.random=window.__rnd;window.maybeTriggerDebtIncident=window.__debt})}
    const drawn=await p.evaluate(()=>({incident:state.activeRun?.incident,focus:state.learningFocus}));
    assert.equal(drawn.incident,'ttft','the focused concept is the incident that arrives');assert.equal(drawn.focus,null,'the focus clears once its incident arrives');
    await continueMilestone();
    const fe=await p.evaluate(()=>frontierEventJournal({type:'run-monitor.focus.*',limit:5}));assert(fe.some(e=>e.data.ok&&e.data.term==='TTFT'),'choosing emits run-monitor.focus.set');
    assert(await p.evaluate(()=>frontierCommandRegistry().some(c=>c.name==='learning.focus.set')),'learning.focus.set is registered');
    await p.evaluate(()=>{state.activeRun=null;state.selectedIncident=null;state.workstation=null;save()});
  }
  // The incident journey below seeds a paged run. Seed it here and render once, so its stage change shows
  // the incident milestone now (and is continued) rather than over the investigation that follows.
  await p.evaluate(()=>{state.activeRun={name:'NOVA-TEST',tier:'7b',progress:44,phase:'pretraining',physics:{steps:1000,batch:1048576,tokens:1048576000,flops:1.2e20,gpuHours:240},startedDay:8,loss:1.928,incident:'nan'};save();if(typeof render==='function')render()});
  await continueMilestone();assert.equal(await p.locator('.feel-milestone').count(),0,'no milestone may stay open over the next journey');
}
await p.evaluate(()=>{state.started=true;state.activeRun={name:'NOVA-TEST',tier:'7b',progress:44,phase:'pretraining',physics:{},startedDay:8,loss:1.928,incident:'nan'};state.selectedIncident='nan';state.workstation=null;save();});
const launch=await p.evaluate(()=>frontierOsNavigate('training'));assert.equal(launch.ok,true,`Run Monitor launch failed: ${JSON.stringify(launch)}`);await p.locator('[data-frontieros-native-app="training"]').waitFor({timeout:8000});let snap=await p.evaluate(()=>frontierRunMonitorSnapshot());assert.equal(snap.incidentId,'nan');assert.equal(snap.view,'overview');assert.equal(snap.views.length,7);
await p.screenshot({path:path.join(out,'phone-overview.png'),fullPage:true});
await p.getByRole('button',{name:'Metrics',exact:true}).click();await p.getByRole('button',{name:'Run inspection'}).first().click();await p.locator('[data-frontieros-native-app="training"]').waitFor({timeout:3000});snap=await p.evaluate(()=>frontierRunMonitorSnapshot());assert(snap.workstation.investigated.includes('metrics'),'metrics inspection missing');
await p.getByRole('button',{name:'Data',exact:true}).click();await p.getByRole('button',{name:'Run inspection'}).click();await p.locator('[data-frontieros-native-app="training"]').waitFor({timeout:3000});snap=await p.evaluate(()=>frontierRunMonitorSnapshot());assert(snap.workstation.investigated.includes('data'),'data inspection missing');assert(snap.workstation.evidence>=6,'evidence count too small');await p.screenshot({path:path.join(out,'phone-data.png'),fullPage:true});
await p.evaluate(()=>frontierRunMonitorSetView('evidence'));assert(await p.locator('.rm-evidence article').count()>=6,'evidence view did not render collected evidence');
const deep=await p.evaluate(()=>frontierOsNavigate('frontieros://training/nan/data'));assert.equal(deep.ok,true,`deep-link navigation failed: ${JSON.stringify(deep)}`);snap=await p.evaluate(()=>frontierRunMonitorSnapshot());assert.equal(snap.incidentId,'nan','deep link lost incident id');assert.equal(snap.view,'data','deep-link detail did not select data view');const session=await p.evaluate(()=>frontierOsSessionSnapshot());assert.equal(session.current.detail,'nan/data','session history lost Run Monitor detail');
await p.evaluate(()=>frontierRunMonitorSetView('decision'));await p.locator('[data-rm-action="data"]').waitFor();assert(await p.locator('[data-rm-action="data"]').isDisabled(),'L03: acting must wait for a committed hypothesis');assert.match(await p.locator('.rm-gate').textContent(),/hypothesis first/);assert.equal(await p.locator('.rm-decision-grid').getByText(/Evidence localizes the trigger/).count(),0,'L03: action reasoning must stay hidden until the decision');await p.locator('[data-rm-hypothesis="data_pathology"]').click();await p.locator('[data-rm-confidence="likely"]').waitFor();assert(await p.locator('[data-rm-action="data"]').isDisabled(),'L03: acting must wait until you say how sure you are');assert.match(await p.locator('.rm-gate').textContent(),/how sure you are/);assert.equal(await p.locator('[data-rm-confidence]').count(),3);{const b=await p.locator('[data-rm-confidence="likely"]').boundingBox();assert(b&&b.height>=44,'confidence buttons must be at least 44px tall')}await p.locator('[data-rm-confidence="likely"]').click();await p.locator('[data-rm-confidence="likely"][aria-pressed="true"]').waitFor();assert.equal(await p.evaluate(()=>state.workstation.confidence),'likely');await p.screenshot({path:path.join(out,'phone-confidence.png'),fullPage:true});await p.locator('[data-rm-action="data"]:not([disabled])').waitFor();const evBefore=await p.evaluate(()=>(state.learningEvidence||[]).length);await p.locator('[data-rm-action="data"]').click();await p.locator('[data-frontieros-native-app="training"]').waitFor({timeout:3000});snap=await p.evaluate(()=>frontierRunMonitorSnapshot());assert.equal(snap.workstation.resolved,true,'correct production action did not resolve workstation');assert(await p.locator('.rm-debrief').isVisible(),'debrief missing after resolution');assert.match(await p.locator('.rm-debrief-facts').textContent(),/matched the cause/);assert.equal(await p.locator('.rm-why-not li').count(),3,'L03: debrief must explain each rejected action');{const ev=await p.evaluate(()=>{const e=(state.learningEvidence||[]).at(-1),d=state.workstation.debrief;return {e,d:{correctHypothesis:d.correctHypothesis,hints:d.hints,falseMoves:d.falseMoves},m:frontierMasteryEvidence('GRAD'),n:(state.learningEvidence||[]).length}});assert.equal(ev.n,evBefore+1,'L05: one resolution records one evidence entry');assert.equal(ev.e.concept,'GRAD');assert.equal(ev.e.kind,'application');assert.equal(ev.e.confidence,'likely','L03: the confidence said before acting is recorded');{const cal=p.locator('.rm-debrief [data-fl-calibration]');assert.equal(await cal.count(),1,'L03: the debrief checks your confidence');assert.equal(await cal.getAttribute('data-fl-calibration'),'likely');assert.match(await cal.textContent(),ev.e.correctHypothesis?/You said Fairly sure, and your hypothesis was right/:/You said Fairly sure, and your hypothesis missed/);}assert.equal(ev.e.independent,ev.d.correctHypothesis&&!ev.d.hints&&!ev.d.falseMoves,'L05: independent means right hypothesis, no hints, no rejected actions');const card=p.locator('.rm-debrief [data-fl-evidence]');assert.equal(await card.count(),1,'L05: debrief shows the evidence recorded');assert.equal(await card.getAttribute('data-fl-level'),ev.m.level);assert.match(await card.textContent(),/YOUR EVIDENCE/);assert.match(await card.locator('[data-fl-evidence-latest]').textContent(),/^Applied (on your own|with help)/);}const debriefState=await p.evaluate(()=>JSON.stringify({day:state.day,cash:state.cash,compute:state.compute,knowledge:state.knowledge,workstation:state.workstation}));const check=p.locator('.fl-check');await check.scrollIntoViewIfNeeded();assert.match(await check.textContent(),/NO PENALTY/);await check.locator('[data-fl-check-option="lr"]').click();await check.locator('.fl-check-feedback.is-wrong').waitFor({state:'visible'});assert.equal(await check.locator('.is-answer').getAttribute('data-fl-check-option'),'replay');assert.equal(await p.evaluate(()=>JSON.stringify({day:state.day,cash:state.cash,compute:state.compute,knowledge:state.knowledge,workstation:state.workstation})),debriefState,'L03: the transfer check must not change the simulation');assert((await p.evaluate(()=>frontierEventJournal({type:'learning.transfer.answered',limit:5}))).some(e=>e.data.conceptId==='training.gradient-explosion'&&e.data.correct===false));await p.screenshot({path:path.join(out,'phone-debrief-transfer.png'),fullPage:true});await p.screenshot({path:path.join(out,'phone-decision.png'),fullPage:true});
const events=await p.evaluate(()=>frontierEventJournal({type:'run-monitor.*',limit:200}));assert(events.some(e=>e.type==='run-monitor.opened'));assert(events.some(e=>e.type==='run-monitor.view.changed'));assert(events.some(e=>e.type==='run-monitor.command.render-verified'&&e.data.visible===true),'native render verification event missing');const phoneInvestigation=await investigationJourney(p,'phone');await phone.tracing.stop({path:path.join(out,'phone-trace.zip')});await phone.close();
const desktop=await browser.newContext({viewport:{width:1440,height:1000}});await desktop.tracing.start({screenshots:true,snapshots:true,sources:true});const d=await desktop.newPage();d.on('pageerror',e=>errors.push(String(e?.stack||e)));await d.goto(`${base}?frontieros=desktop`,{waitUntil:'networkidle'});await d.evaluate(()=>{localStorage.clear();sessionStorage.clear();localStorage.setItem('frontieros.desktop','1')});await d.reload({waitUntil:'networkidle'});await d.evaluate(()=>{state.started=true;state.activeRun={name:'NOVA-DESK',tier:'7b',progress:31,phase:'pretraining',physics:{},startedDay:4,loss:2.01,incident:'bubble'};state.selectedIncident='bubble';state.workstation=null;save();});const deskLaunch=await d.evaluate(()=>frontierOsNavigate('training'));assert.equal(deskLaunch.ok,true,`desktop Run Monitor launch failed: ${JSON.stringify(deskLaunch)}`);await d.locator('[data-frontieros-native-app="training"]').waitFor({timeout:8000});await d.screenshot({path:path.join(out,'desktop-overview.png'),fullPage:true});assert.equal((await d.evaluate(()=>frontierRunMonitorSnapshot())).incidentId,'bubble');const desktopInvestigation=await investigationJourney(d,'desktop');await desktop.tracing.stop({path:path.join(out,'desktop-investigation-trace.zip')});await desktop.close();await browser.close();
assert.equal(errors.length,0,`runtime page errors: ${errors.join(' | ')}`);const report={version:2,item:'P5.2.2',investigation:{item:'P5.4.1',phone:phoneInvestigation,desktop:desktopInvestigation},status:'pass',generatedAt:new Date().toISOString(),views:7,phoneIncident:'nan',desktopIncident:'bubble',deepLink:'nan/data',pageErrors:errors.length,evidence:['phone-overview.png','phone-data.png','phone-decision.png','desktop-overview.png','phone-trace.zip','phone-investigation-data.png','phone-investigation-eval.png','desktop-investigation-data.png','desktop-investigation-eval.png','desktop-investigation-trace.zip']};fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');fs.writeFileSync(path.join(out,'REPORT.md'),'# P5.2.2 Native Run Monitor\n\n- Status: **PASS**\n- Native launch render verification: **PASS**\n- Seven focused views: **PASS**\n- Metrics/Data inspections: **PASS**\n- Evidence aggregation: **PASS**\n- OS deep-link `nan/data`: **PASS**\n- Session detail preservation: **PASS**\n- Decision + resolution: **PASS**\n- Desktop native app: **PASS**\n- P5.4.1 linked contamination investigation (phone + desktop): **PASS**\n- Runtime page errors: **0**\n- Playwright trace: **captured**\n');console.log('P5.2.2 native Run Monitor regression passed');