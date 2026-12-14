import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const url=process.env.TEST_URL||'http://127.0.0.1:4173/';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1280,height:1000}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
async function settle(p,ms=40){await p.waitForTimeout(ms);await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))}
async function clearTransientOverlays(p){
  // Story scenes are scheduled in requestAnimationFrame by story-integration.js, so the
  // overlay manager can legitimately still report "none" immediately after render().
  // First let scheduled scenes materialize, then dismiss the actual story state directly.
  await settle(p,100);
  for(let i=0;i<32;i++){
    if(await p.locator('.story-overlay').count()){
      await p.evaluate(()=>{if(typeof window.storySceneClose==='function')window.storySceneClose();else document.querySelector('.story-overlay')?.remove()});
      await settle(p,70);continue;
    }
    const top=await p.evaluate(()=>window.frontierOverlayTop?.()?.type||null);
    if(!top||top==='incident')break;
    if(!['story','milestone','modal','priority','more'].includes(top))break;
    await p.evaluate(()=>window.frontierOverlayDismissTop?.());
    await settle(p,50);
  }
  await settle(p,60);
  assert.equal(await p.locator('.story-overlay').count(),0,'story overlay survived deterministic cleanup');
  await p.evaluate(()=>window.frontierOverlaySync?.());
}
async function dismissStory(p){await clearTransientOverlays(p)}

await page.goto(url,{waitUntil:'networkidle'});
assert(await page.locator('.replay-founder').isVisible(),'fresh founder screen should expose run configuration');
assert.equal(await page.locator('.replay-choice-grid').count()>=3,true,'difficulty, archetype, and challenge choices should render');
const defaults=await page.evaluate(()=>({setup:JSON.parse(localStorage.getItem('frontier-run-setup-v1')),canonical:replayCanonicalDefault(),balanced:REPLAY_ARCHETYPES.balanced,archetypes:Object.keys(REPLAY_ARCHETYPES).length}));
assert.equal(defaults.setup.difficulty,'standard','new players should start on Standard difficulty');
assert.equal(defaults.setup.archetype,'balanced','new players should get the canonical no-modifier archetype');
assert.equal(defaults.setup.challenge,'generalist','guided mastery should remain the default challenge');
assert.deepEqual(defaults.setup,defaults.canonical,'persisted first-run defaults should match the canonical declaration');
assert.equal(defaults.balanced.cash,1);assert.equal(defaults.balanced.compute,1);assert.equal(defaults.balanced.research,0);assert.equal(defaults.balanced.reputation,0);
assert.equal(defaults.archetypes,5,'Item 11 should expose canonical plus four specialized lab archetypes');
assert((await page.getByRole('button',{name:/Balanced Lab/}).getAttribute('class')||'').includes('selected'),'Balanced Lab should be visibly selected for a fresh player');
await page.setViewportSize({width:390,height:844});await settle(page,120);
const cards=await page.evaluate(()=>[...document.querySelectorAll('.replay-founder .replay-choice')].map(c=>{const cs=getComputedStyle(c),ck=getComputedStyle(c,'::after'),b=c.querySelector('b').getBoundingClientRect(),t=c.querySelector('span')?.getBoundingClientRect(),d=c.querySelector('small').getBoundingClientRect(),r=c.getBoundingClientRect();
  return {name:c.querySelector('b').textContent,sel:c.classList.contains('selected'),pressed:c.getAttribute('aria-pressed'),align:cs.textAlign,border:cs.borderTopColor,bg:cs.backgroundColor,check:ck.content,lefts:[b.left,t?t.left:b.left,d.left].map(Math.round),stacked:(!t||t.top>=b.bottom-1)&&d.top>=(t?t.bottom:b.bottom)-1,descW:Math.round(d.width),cardW:Math.round(r.width),h:Math.round(r.height)}}));
assert(cards.length>=13,`expected every founder choice, got ${cards.length}`);
for(const c of cards){
  assert.equal(c.align,'left',`${c.name}: founder choices should read left-aligned on a phone`);
  assert(Math.max(...c.lefts)-Math.min(...c.lefts)<=2,`${c.name}: name, tag and description should share one left edge (${c.lefts})`);
  assert(c.stacked,`${c.name}: name, tag and description should stack, not sit in side-by-side columns`);
  assert(c.descW>=c.cardW*0.6,`${c.name}: the description should use most of the card width (${c.descW}px of ${c.cardW}px)`);
  assert(c.h>=44,`${c.name}: each choice should be at least 44px tall`);
  assert.equal(c.pressed,String(c.sel),`${c.name}: aria-pressed should match the selection`);
}
const picked=cards.filter(c=>c.sel),unpicked=cards.filter(c=>!c.sel);
assert.deepEqual(picked.map(c=>c.name).sort(),['Balanced Lab','Frontier Generalist','Standard'],'the three defaults should be the picked cards');
for(const c of picked){assert.notEqual(c.border,unpicked[0].border,`${c.name}: the picked card needs its own edge colour`);assert.notEqual(c.bg,unpicked[0].bg,`${c.name}: the picked card needs its own fill`);assert(c.check.includes('\u2713'),`${c.name}: the picked card should show a check mark`)}
for(const c of unpicked)assert(!c.check.includes('\u2713'),`${c.name}: only picked cards show a check mark`);
await page.evaluate(()=>window.scrollTo(0,0));await settle(page,80);
const dock=await page.evaluate(()=>{const bar=document.querySelector('.founder-card .founder-launch'),btn=bar?.querySelector('button.primary.huge'),sum=bar?.querySelector('.founder-launch-summary'),cfg=document.querySelector('.replay-founder');if(!bar||!btn||!sum||!cfg)return null;const b=btn.getBoundingClientRect(),r=bar.getBoundingClientRect(),s=sum.getBoundingClientRect(),c=cfg.getBoundingClientRect();
  return {vh:innerHeight,btnTop:b.top,btnBottom:b.bottom,btnH:b.height,barBottom:r.bottom,barLeft:r.left,barRight:r.right,cardLeft:bar.parentElement.getBoundingClientRect().left,summary:sum.textContent,sumVisible:s.height>0,sumFont:parseFloat(getComputedStyle(sum).fontSize),cfgInsideBar:bar.contains(cfg),cfgBeforeBar:!!(cfg.compareDocumentPosition(bar)&Node.DOCUMENT_POSITION_FOLLOWING),overflowX:document.documentElement.scrollWidth>innerWidth}});
assert(dock,'the founder screen should have a launch bar with a summary and the Found the lab button');
assert(!dock.cfgInsideBar&&dock.cfgBeforeBar,'the run choices should sit above the launch bar, not inside it');
assert(dock.btnTop>=0&&dock.btnBottom<=dock.vh+1,`Found the lab should be on screen at the top of the founder page on a phone (button ${Math.round(dock.btnTop)}-${Math.round(dock.btnBottom)} of ${dock.vh})`);
assert(Math.abs(dock.barBottom-dock.vh)<=2,`the launch bar should dock at the bottom of the phone screen (bar bottom ${Math.round(dock.barBottom)} of ${dock.vh})`);
assert(dock.btnH>=44,`Found the lab should be at least 44px tall on a phone (${dock.btnH})`);
assert.equal(dock.summary,'Standard · Balanced Lab · Frontier Generalist','the launch bar should name the picked difficulty, archetype and challenge');
assert(dock.sumVisible&&dock.sumFont>=12,`the run summary should show on a phone at 12px or larger (${dock.sumFont}px)`);
assert(!dock.overflowX,'the docked launch bar must not widen the phone page');
await page.setViewportSize({width:1280,height:1000});await settle(page,120);

await page.getByRole('button',{name:/Redline/}).click();
await page.getByRole('button',{name:/Systems Lab/}).click();
await page.getByRole('button',{name:/Scale Race/}).click();
const deskDock=await page.evaluate(()=>{const bar=document.querySelector('.founder-card .founder-launch'),sum=bar.querySelector('.founder-launch-summary');return {pos:getComputedStyle(bar).position,sumShown:getComputedStyle(sum).display!=='none',summary:sum.textContent}});
assert.equal(deskDock.pos,'static','on wide screens the launch button stays in the page flow');
assert(!deskDock.sumShown,'on wide screens the run summary line stays hidden');
assert.equal(deskDock.summary,'Redline · Systems Lab · Scale Race','the run summary should follow each new pick');
await page.getByRole('button',{name:/Found the lab/i}).click();
await dismissStory(page);

const configured=await page.evaluate(()=>({report:replayReport(),cash:state.cashM,compute:state.compute,physics:trainingPhysics(MODEL_TIERS[0])}));
assert.equal(configured.report.run.difficulty,'redline');
assert.equal(configured.report.run.archetype,'systems');
assert.equal(configured.report.run.challenge,'scale');
assert.equal(configured.report.progress.deadline,96,'Redline Scale Race should use the explicit 80% deadline');
assert(Math.abs(configured.cash-1.71)<.01,'difficulty × archetype should deterministically set starting cash');
assert.equal(configured.compute,16875,'difficulty × systems archetype should deterministically set starting compute');
assert.equal(configured.physics.flopsMethod,'6 × parameters × tokens','difficulty must not change technical training math');
assert(await page.locator('.replay-hud').isVisible(),'active run challenge should remain visible during play');
assert((await page.evaluate(()=>REALISM_AUDIT.some(x=>x.domain==='Replay difficulty / archetypes'&&x.status==='game'))),'replay values should register as game abstractions in the realism audit');

const funding=await page.evaluate(()=>{
  const before={cash:state.cashM,compute:state.compute};state.reputation=2;checkFunding();
  return {cash:Number((state.cashM-before.cash).toFixed(2)),compute:state.compute-before.compute,claims:[...(state.fundingClaimed||[])],feed:(state.feed||[]).slice(0,8)};
});
assert(funding.claims.includes('seed'),'seed funding should unlock at the canonical technical milestone');
assert.equal(funding.cash,2.4,'Redline should receive 80% of the canonical $3M seed round');
assert.equal(funding.compute,16000,'Redline should receive 80% of the canonical 20,000 H100h seed grant');
assert(funding.feed.some(x=>/Seed round closed \(Redline\): \+\$2\.4M/.test(x)),'funding log should report the scaled payout actually received');
assert(!funding.feed.some(x=>/Seed round closed: \+\$3M/.test(x)),'funding log must not claim the unscaled canonical payout');

const wrong=await page.evaluate(()=>{
  state.activeRun={name:'PENALTY-TEST',tier:'350m',progress:35,phase:'pretraining',physics:trainingPhysics(MODEL_TIERS[0]),startedDay:state.day,loss:2.5,incident:'nan'};state.selectedIncident='nan';
  const before={day:state.day,cash:state.cashM};solveIncident('lr');const result={days:state.day-before.day,cashLoss:Number((before.cash-state.cashM).toFixed(3)),wrong:state.balancePacing?.stats?.wrongIncidentChoices||0,feed:(state.feed||[]).slice(0,6),outcome:{kicker:document.querySelector('.feel-outcome b')?.textContent||null,why:document.querySelector('.feel-outcome p')?.textContent||'',chips:[...document.querySelectorAll('.feel-outcome li')].map(x=>x.textContent),button:document.querySelector('.feel-outcome button')?.offsetHeight||0}};
  document.querySelector('.feel-outcome button')?.click();result.outcomeGone=!document.querySelector('.feel-outcome');
  state.activeRun=null;state.selectedIncident=null;if(state.balancePacing)state.balancePacing.lastEconomicDay=state.day;save();render();return result;
});
assert.equal(wrong.days,3,'Redline wrong diagnosis should add two difficulty days on top of the base one-day consequence');
assert(wrong.cashLoss>=.18,'Redline wrong diagnosis should cost at least the explicit $0.18M difficulty penalty');
assert.equal(wrong.wrong,1,'wrong diagnosis should still feed canonical balance telemetry');
assert.equal(wrong.outcome.kicker,'NOT QUITE','a wrong incident call should show an outcome card');
assert(wrong.outcome.why.length>20,'the outcome card should explain why the call was wrong');
assert(wrong.outcome.chips.includes('\u22123 days'),`outcome card should show the full day cost, got ${wrong.outcome.chips}`);
assert(wrong.outcome.chips.some(x=>/^\u2212\$0\.\d\dM$/.test(x)),`outcome card should show the cash cost, got ${wrong.outcome.chips}`);
assert(wrong.outcome.chips.includes('+1 GRAD insight'),`outcome card should show the insight gained, got ${wrong.outcome.chips}`);
assert(wrong.outcome.button>=44,`the outcome card dismiss button needs a 44px touch target, got ${wrong.outcome.button}px`);
assert(wrong.outcomeGone,'Got it should dismiss the outcome card');
assert(wrong.feed.some(x=>/Difficulty consequence: wrong diagnosis cost 2d and \$0\.18M/.test(x)),'difficulty consequence should be visible in company history');

await clearTransientOverlays(page);
await page.locator('.replay-hud').click();await page.waitForTimeout(50);
assert(await page.getByRole('heading',{name:'Run Archive'}).isVisible(),'run archive should open');
assert(/80 core combinations/.test(await page.locator('.replay-card').last().textContent()),'archive should report the five-archetype replay matrix');
await page.getByRole('button',{name:/Return to company/i}).click();await page.waitForTimeout(50);

await page.evaluate(()=>{
  state.day=60;
  state.models.push({id:'test-30b',name:'TEST-30B',tier:'30B Dense',paramsB:30,day:60,architecture:{type:'Dense Transformer',parametersB:30,activeParametersB:30,contextLength:8192,precision:'BF16 mixed'},training:{status:'completed',startedDay:20,completedDay:60,config:{},history:[]},checkpoints:[],evals:[],experiments:[],postTraining:[],launches:[],incidents:[],costs:{trainingM:6.5,simulatedH100h:1},capabilities:{},weaknesses:[],technicalDebt:[],discoveries:[]});
  save();render();
});
await page.waitForTimeout(120);
const cleared=await page.evaluate(()=>replayReport());
assert.equal(cleared.run.completed,true,'challenge completion should be detected from real simulator state');
assert.equal(cleared.run.medal,'gold','Day 60 of a Day 96 challenge should earn gold');
assert.equal(cleared.career.completedRuns,1,'career archive should persist completed run');
assert(cleared.career.points>=2,'Redline gold clear should award career points');

await page.evaluate(()=>{localStorage.removeItem('frontier-lab-v3');state=fresh();render()});
await page.waitForTimeout(120);
assert(await page.locator('.replay-founder').isVisible(),'new run should return to founder setup');
assert(await page.getByText('New Game+ legacy perk').isVisible(),'a completed run should unlock New Game+ perk selection');
const careerText=await page.locator('.replay-founder-head em').textContent();
assert(/1 career clear/.test(careerText),'career archive must survive company-save reset');

const lateCtx=await browser.newContext({viewport:{width:1280,height:1000}});
const late=await lateCtx.newPage();const lateErrors=[];late.on('pageerror',e=>lateErrors.push(e.message));
await late.goto(url,{waitUntil:'networkidle'});
await late.getByRole('button',{name:/Redline/}).click();
await late.getByRole('button',{name:/Scale Race/}).click();
await late.getByRole('button',{name:/Found the lab/i}).click();
await clearTransientOverlays(late);
await late.evaluate(()=>{
  state.day=97;
  state.models.push({id:'late-30b',name:'LATE-30B',tier:'30B Dense',paramsB:30,day:97,architecture:{type:'Dense Transformer',parametersB:30,activeParametersB:30,contextLength:8192,precision:'BF16 mixed'},training:{status:'completed',startedDay:90,completedDay:97,config:{},history:[]},checkpoints:[],evals:[],experiments:[],postTraining:[],launches:[],incidents:[],costs:{trainingM:6.5,simulatedH100h:1},capabilities:{},weaknesses:[],technicalDebt:[],discoveries:[]});
  save();render();
});
await page.waitForTimeout(100);
const expired=await late.evaluate(()=>replayReport());
assert.equal(expired.progress.failed,true,'deadline should be marked missed');
assert.equal(expired.progress.success,false,'late technical completion must not count as challenge success');
assert.equal(expired.run.completed,false,'late completion must not award a career clear');
assert.equal(lateErrors.length,0,`late-run runtime errors: ${lateErrors.join(' | ')}`);
await lateCtx.close();

assert.equal(errors.length,0,`runtime errors: ${errors.join(' | ')}`);
await browser.close();
console.log('Replayability and difficulty tests passed');