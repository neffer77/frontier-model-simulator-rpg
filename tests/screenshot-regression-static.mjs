import fs from 'node:fs';
import assert from 'node:assert/strict';

const pkg=JSON.parse(fs.readFileSync('package.json','utf8'));
const inventory=JSON.parse(fs.readFileSync('visual-qa/inventory.json','utf8'));
const matrix=JSON.parse(fs.readFileSync('visual-qa/responsive-matrix.json','utf8'));
const baseline=JSON.parse(fs.readFileSync('visual-qa/screenshot-baseline.json','utf8'));
const acceptedDeltas=JSON.parse(fs.readFileSync('visual-qa/screenshot-accepted-deltas.json','utf8'));
const workloadReview=JSON.parse(fs.readFileSync('visual-qa/workload-baseline-review.json','utf8'));
const policy=JSON.parse(fs.readFileSync('release-gate-policy.json','utf8'));
const harness=fs.readFileSync('tests/screenshot-regression.mjs','utf8');
const workflow=fs.readFileSync('.github/workflows/browser-qa.yml','utf8');
const autoSpecials=inventory.specialCaptures.filter(x=>!x.manual);
const expected=(inventory.screens.length+autoSpecials.length)*matrix.viewports.length;

assert.equal(baseline.item,'13.14','baseline must belong to Item 13.14');
assert.equal(baseline.inventoryVersion,inventory.version,'baseline inventory version drifted');
assert.equal(baseline.responsiveMatrixVersion,matrix.version,'baseline responsive matrix version drifted');
assert.equal(baseline.expectedCaptureCount,expected,`baseline expectedCaptureCount must be ${expected}`);
assert(['bootstrap-pending','active'].includes(baseline.status),'baseline status must be bootstrap-pending or active');
assert.equal(matrix.viewports.length,5,'Item 13.14 expects the five canonical responsive modes');
assert.equal(inventory.screens.length,38,'Item 13.14 route baseline should cover the Item 13.1 38-screen inventory');
assert.equal(autoSpecials.length,13,'Item 13.14 should cover every non-manual Item 13.1 special capture');

for(const needle of ['page.screenshot','sha256','responsive-matrix.json','inventory.json','deviceScaleFactor:1','timezoneId:\'UTC\'','--update','candidate-baseline.json'])assert(harness.includes(needle),`screenshot harness missing deterministic contract: ${needle}`);
assert(harness.includes('matrix.viewports'),'harness must consume the shared viewport matrix');
assert((harness.match(/frontierCompanyDashboardSync/g)||[]).length>=3,'screenshot harness must synchronously converge Company dashboard + locked-state ownership before capture');
assert(harness.includes('window.frontierCompanyDashboardSync?.();\n    window.frontierLockedStateSync?.();\n    window.frontierCompanyDashboardSync?.();\n    window.frontierLockedStateSync?.();'),'Company screenshot synchronization order must remain dashboard → locked → dashboard → locked');
assert(harness.includes('acceptedHashes(expected)'),'screenshot harness must resolve finite reviewed exact-hash sets');
assert(harness.includes('sha256AnyOf'),'screenshot harness must support explicitly reviewed host-raster variants without pixel tolerances');
assert(harness.includes("const retainRasterEvidence=key==='phone-landscape/more-unlocked'")&&harness.includes("if(updateMode||status!=='match'||retainRasterEvidence)"),'Retain the recurring raster sample even when its exact hash matches');

assert.equal(pkg.scripts['test:screenshots'],'node tests/screenshot-regression.mjs','test:screenshots script missing');
assert.equal(pkg.scripts['visual:screenshot-baseline'],'node tests/screenshot-regression.mjs --update','baseline update script missing');
assert.equal(pkg.scripts['test:screenshots-static'],'node tests/screenshot-regression-static.mjs','screenshot static script missing');
assert(pkg.scripts['test:static'].includes('screenshot-regression-static.mjs'),'test:static must include screenshot regression static validation');
const screenshotGate=(policy.gates||[]).find(g=>g.id==='screenshot-regression');
assert(screenshotGate,'Item 13.16 screenshot release gate missing');
assert.equal(screenshotGate.script,'test:screenshots','Item 13.16 must execute test:screenshots');
assert.equal(screenshotGate.severity,'blocker','screenshot regression must remain a release blocker');
assert.equal(pkg.scripts['test:rc'],'node tests/release-gate.mjs','test:rc must route through Item 13.16');
assert(workflow.includes('npm run test:rc'),'browser QA workflow must execute the canonical release gate');
assert(workflow.includes('artifacts/screenshot-regression'),'browser QA workflow must upload screenshot regression artifacts');

const captures=baseline.captures||{};
if(baseline.status==='bootstrap-pending')assert.equal(Object.keys(captures).length,0,'bootstrap-pending baseline should not contain partial hashes');
if(baseline.status==='active'){
  assert.equal(Object.keys(captures).length,expected,`active baseline must contain ${expected} captures`);
  for(const viewport of matrix.viewports){
    for(const screen of inventory.screens){const key=`${viewport.id}/route-${screen.id}`;assert(captures[key],`active baseline missing ${key}`)}
    for(const item of autoSpecials){const key=`${viewport.id}/${item.id}`;assert(captures[key],`active baseline missing ${key}`)}
  }
  for(const [key,row] of Object.entries(captures)){
    assert(/^[a-f0-9]{64}$/.test(row.sha256||''),`${key}: invalid SHA-256`);
    assert(Number(row.width)>0&&Number(row.height)>0,`${key}: invalid PNG dimensions`);
  }
}

const reviewedMultiHashKeys=[];
for(const [key,row] of Object.entries(acceptedDeltas.captures||{})){
  assert(/^[a-f0-9]{64}$/.test(row.sha256||''),`${key}: reviewed delta primary SHA-256 invalid`);
  assert(Number(row.width)>0&&Number(row.height)>0,`${key}: reviewed delta PNG dimensions invalid`);
  if(Array.isArray(row.sha256AnyOf)){
    reviewedMultiHashKeys.push(key);
    assert.equal(row.sha256AnyOf.length,2,`${key}: reviewed host-raster set must contain exactly two hashes`);
    assert.equal(new Set(row.sha256AnyOf).size,row.sha256AnyOf.length,`${key}: duplicate reviewed raster hash`);
    assert(row.sha256AnyOf.includes(row.sha256),`${key}: primary SHA must remain in reviewed raster set`);
    for(const hash of row.sha256AnyOf)assert(/^[a-f0-9]{64}$/.test(hash),`${key}: invalid reviewed alternate SHA-256`);
  }
}
const workloadKeys=new Set((workloadReview.captures||[]).map(row=>row.key));
const shadowedWorkloadPromotions=Object.keys(acceptedDeltas.captures||{}).filter(key=>workloadKeys.has(key));
assert.deepEqual(shadowedWorkloadPromotions,[],'older accepted deltas must never shadow later reviewed workload baseline promotions');
assert.equal(acceptedDeltas.supersededBy?.removedCaptureCount,45,'reviewed workload promotion must retire the 45 obsolete Company overlay entries');
assert.equal(acceptedDeltas.supersededBy?.retainedCaptureCount,Object.keys(acceptedDeltas.captures||{}).length,'accepted-delta retained count metadata drifted');
assert.equal(Object.keys(acceptedDeltas.captures||{}).length,15,'only the 15 still-valid Company reconciliation deltas should remain');
assert.deepEqual(reviewedMultiHashKeys,[],'former raster variants were superseded by the later canonical workload promotion');
assert.match(acceptedDeltas.rationale||'',/no pixel tolerance/i,'reviewed raster rationale must explicitly preserve zero-tolerance semantics');

// The Company campus ticker sits over the animated campus. A backdrop blur there rendered differently between
// runs (wide/company-early, bands 21 and 22), so the ticker dropped the blur. A 94% background still let the
// gpu-hall's blurred shadow show through and flip the same tiles, so the ticker is now fully opaque.
const tickerRule=(fs.readFileSync('styles.css','utf8').match(/\.ticker\{[^}]*\}/)||[''])[0];
assert(tickerRule&&!/backdrop-filter/.test(tickerRule),'the campus ticker must not use backdrop-filter, whose output over the animated campus varies between runs');
assert(/background:#050a13[;}]/.test(tickerRule),'the campus ticker background must be fully opaque so the shadow behind it cannot change its pixels');
// The More sheet's backdrop blur gave phone-landscape/more-unlocked several exact images across runs (bands 0 to 2,
// under the sheet). A darker scrim with no blur reads the same and renders the same every time.
const sheetBackdrop=(fs.readFileSync('responsive-gameplay-shell.css','utf8').match(/\.gameplay-sheet-backdrop\{[^}]*\}/)||[''])[0];
assert(sheetBackdrop&&!/backdrop-filter/.test(sheetBackdrop),'the More sheet backdrop must not use backdrop-filter, whose output varies between runs');
// The GPU hall's blurred, skewed box-shadow flipped the rows just under the hall (desktop/company-early band 22,
// tablet/training-incident) while the hall itself matched. Its shadow is now a gradient on its own element.
for(const rule of fs.readFileSync('styles.css','utf8').match(/[^{}]*\.gpu-hall\{[^}]*\}/g)||[])assert(!/box-shadow:[^;}]*\d+px\s+\d+px\s+\d+px/.test(rule.replace(/inset[^,;}]*/g,'')),'the GPU hall must not use a blurred box-shadow, whose output varies between runs');
// Shooting company-early twice in one run (PR #167) showed the guidance bar and campaign strip edges, the bottom nav
// and the focus chip changing between back-to-back captures: their backdrop blurs resample the page each paint.
// They now use the opaque chrome colour instead.
for(const [file,sel] of [['responsive-gameplay-shell.css','.gameplay-guidance{position:sticky'],['responsive-gameplay-shell.css','.gameplay-bottom-nav{position:fixed'],['workstation.css','.focus-thread-chip{']]){
  const css=fs.readFileSync(file,'utf8');const at=css.indexOf(sel);assert(at>=0,`${sel} rule missing from ${file}`);
  assert(!/backdrop-filter/.test(css.slice(at,css.indexOf('}',at))),`${sel} must not use backdrop-filter, whose output varies between runs`);
}
assert(!/\.campaign-progress\{[^}]*backdrop-filter/.test(fs.readFileSync('game-feel.css','utf8')+fs.readFileSync('early-game-progression.css','utf8')),'the campaign strip must not use backdrop-filter, whose output varies between runs');
// The Model Race card sits on the campus just above the ticker. Its backdrop blur and blurred drop shadow flipped
// wide/company-early between two exact images, changing only the tiles under the card and the right end of the ticker
// (PR #170). It is now near-opaque with a crisp shadow.
{const pulse=(fs.readFileSync('v3-extra.css','utf8').match(/\.market-pulse\{position:absolute[^}]*\}/)||[''])[0];
  assert(pulse,'the Model Race card rule is missing from v3-extra.css');
  assert(!/backdrop-filter/.test(pulse),'the Model Race card must not use backdrop-filter, whose output varies between runs');
  assert(!/box-shadow:\s*-?\d+(?:px)?\s+-?\d+(?:px)?\s+[1-9]\d*px/.test(pulse),'the Model Race card must not use a blurred box-shadow, whose output varies between runs')}
// Phone-portrait/company-early flipped between two exact images after PR #178, changing only rounded corners near the
// HUD's resource strip; the campus sky glow was the other blur in that capture. Both are now drawn without a blur:
// the strip is near-opaque with a crisp edge and the glow is a radial gradient (PR #179).
{const css=fs.readFileSync('styles.css','utf8');const strip=(css.match(/\.resource-strip\{display:grid[^}]*\}/)||[''])[0];const glow=(css.match(/\.sky-glow\{[^}]*\}/)||[''])[0];
  assert(strip&&glow,'the resource strip or sky glow rule is missing from styles.css');
  assert(!/backdrop-filter/.test(strip),'the resource strip must not use backdrop-filter, whose output varies between runs');
  assert(!/box-shadow:\s*-?\d+(?:px)?\s+-?\d+(?:px)?\s+[1-9]\d*px/.test(strip),'the resource strip must not use a blurred box-shadow, whose output varies between runs');
  assert(!/filter:\s*blur/.test(glow),'the campus sky glow must not use a blur filter, whose output varies between runs')}
// The Focus Thread card shares the campus with the Model Race card, so it gets the same crisp edge (PR #171).
{const chip=(fs.readFileSync('workstation.css','utf8').match(/\.focus-thread-chip\{position:absolute[^}]*\}/)||[''])[0];
  assert(chip,'the Focus Thread card rule is missing from workstation.css');
  assert(!/backdrop-filter/.test(chip),'the Focus Thread card must not use backdrop-filter, whose output varies between runs');
  assert(!/box-shadow:\s*-?\d+(?:px)?\s+-?\d+(?:px)?\s+[1-9]\d*px/.test(chip),'the Focus Thread card must not use a blurred box-shadow, whose output varies between runs')}
// tablet/story-intro gave three exact images in three runs of PR #170, differing only in the band where the story
// overlay's backdrop blur sits over the HUD's own backdrop blur. The story scrim now turns the blur off.
{const story=(fs.readFileSync('overlay-system.css','utf8').match(/\.story-overlay\.fl-overlay-host\{[^}]*\}/g)||[]).pop()||'';
  assert(/backdrop-filter:none!important/.test(story)&&/-webkit-backdrop-filter:none!important/.test(story),'the story overlay must turn backdrop-filter off, whose output over the HUD varies between runs')}
assert(/class="gpu-hall-shadow"/.test(fs.readFileSync('frontier-lab.js','utf8')),'the GPU hall shadow element must render before the hall');
// Exact hashes need a steady raster: a full-page shot resizes the viewport, and with partial raster old and new
// tiles mix; Skia's runtime CPU paths also round differently per runner CPU. Both stay off for every capture.
assert(/chromium\.launch\(\{[^}]*'--disable-partial-raster'/.test(harness),'screenshot Chromium must launch with --disable-partial-raster');
assert(/chromium\.launch\(\{[^}]*'--disable-skia-runtime-opts'/.test(harness),'screenshot Chromium must launch with --disable-skia-runtime-opts');

console.log(`Screenshot regression static contract passed: ${inventory.screens.length} routes + ${autoSpecials.length} special captures × ${matrix.viewports.length} viewports = ${expected} screenshots; 45 obsolete overlay entries retired, 15 reviewed deltas remain`);