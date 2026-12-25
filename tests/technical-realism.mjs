import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import {foundLabAndDismissIntro} from './helpers/founder-story.mjs';

const url=process.env.TEST_URL||'http://127.0.0.1:4173/';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1280,height:900}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto(url,{waitUntil:'networkidle'});
await foundLabAndDismissIntro(page);

const audit=await page.evaluate(()=>({entries:REALISM_AUDIT.length,sources:Object.keys(REALISM_SOURCES).length,statuses:[...new Set(REALISM_AUDIT.map(x=>x.status))],domains:REALISM_AUDIT.map(x=>x.domain)}));
assert(audit.entries>=19,'realism audit should cover technical and management simulator domains');
assert(audit.sources>=12,'realism audit should expose the expanded primary-source registry');
for(const status of ['grounded','corrected','approx','synthetic','game','gap'])assert(audit.statuses.includes(status),`missing ${status} realism classification`);
assert(audit.domains.includes('Distributed launcher'),'distributed launcher realism must be audited');
assert(audit.domains.includes('Architecture economics'),'architecture economics must be labeled');
assert(audit.domains.includes('Dedicated AI safety / security'),'absent safety/security systems must be recorded as a coverage gap');

const physics=await page.evaluate(()=>{
  const dense=trainingPhysics(MODEL_TIERS.find(x=>x.id==='70b'));
  const moe=trainingPhysics(MODEL_TIERS.find(x=>x.id==='moe'));
  return {dense,moe};
});
assert.equal(physics.moe.totalParamsB,176,'MoE should preserve total parameter count');
assert.equal(physics.moe.activeParamsB,44,'MoE should expose active parameter proxy');
assert.equal(physics.moe.computeParamsB,44,'MoE FLOP accounting should use active parameters');
assert(physics.moe.flops < 6*176e9*3000e9,'MoE must not charge dense-total-parameter FLOPs');
assert.equal(physics.moe.effectiveH100TFLOPS,330,'H100-hour conversion baseline should be explicit');
assert.equal(physics.dense.flopsMethod,'6 × parameters × tokens','dense model should retain labeled 6ND approximation');
assert.equal(physics.moe.flopsMethod,'6 × active-parameter proxy × tokens','MoE should label its sparse compute proxy');

await page.waitForTimeout(80);
const prereq=await page.locator('.tech-node small').allTextContents();
assert(prereq.some(x=>x.startsWith('Lab prerequisite:')),'research-tree dependencies should be labeled as lab prerequisites');
assert(await page.locator('.realism-launch').isVisible(),'realism audit launcher should be visible');
await page.locator('.realism-launch').click();await page.waitForTimeout(80);
assert(await page.getByRole('heading',{name:'Technical Realism Audit'}).isVisible(),'realism audit page should open');
await page.evaluate(()=>window.frontierRealismPending?.()||null);
assert((await page.locator('.realism-card').count())>=390,'realism page should show the Code Lab bug cards once they load on open');
assert.equal(await page.locator('.realism-loading').count(),0,'the loading note should clear once the Code Lab cards arrive');
assert((await page.locator('.realism-card a').count())>=12,'grounded/approximate claims should link primary sources');
assert.equal(await page.locator('.realism-card.gap').count(),1,'realism page should show one explicit live-runtime coverage gap');

assert.equal(errors.length,0,`runtime errors: ${errors.join(' | ')}`);
await browser.close();
console.log('Technical realism tests passed');
