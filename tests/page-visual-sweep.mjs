import fs from 'node:fs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const url=process.env.TEST_URL||'http://127.0.0.1:4173/';
const inventory=JSON.parse(fs.readFileSync('visual-qa/inventory.json','utf8'));
const devices=[
  {name:'desktop',viewport:{width:1440,height:1000},isMobile:false,hasTouch:false},
  {name:'mobile',viewport:{width:390,height:844},isMobile:true,hasTouch:true}
];

async function settle(page,ms=55){await page.waitForTimeout(ms);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))}
async function dismissStory(page){for(let i=0;i<12;i++){const o=page.locator('.story-overlay');if(!(await o.count()))break;const b=o.locator('button').last();if(!(await b.count()))break;await b.click();await settle(page,25)}}
async function graduate(page){await page.evaluate(()=>{state.campaign ||= {version:1};state.campaign.graduated=true;state.campaign.companyPriority=state.campaign.companyPriority||'research';state.campaign.modelReviewed=true;save();render()});await settle(page,80)}
async function goHome(page){await page.evaluate(()=>window.gameplayGoHome?.());await settle(page,55);await dismissStory(page)}
async function availableEntrypoint(page,names){return page.evaluate(xs=>xs.find(name=>typeof window[name]==='function'&&window[name].length===0)||null,names)}
async function invoke(page,name){return page.evaluate(fn=>{try{window[fn]();return {ok:true}}catch(error){return {ok:false,error:String(error?.stack||error)}}},name)}
async function unresolvedBright(page){return page.evaluate(()=>{
  const parse=color=>{const m=String(color).match(/rgba?\(([^)]+)\)/);if(!m)return null;const v=m[1].split(',').map(Number);return {r:v[0]||0,g:v[1]||0,b:v[2]||0,a:v.length>3?v[3]:1}};
  const tags=new Set(['BUTTON','DIV','SECTION','ARTICLE','ASIDE','HEADER','FOOTER','FIELDSET','LI','TD','TH','DETAILS','SUMMARY','INPUT','SELECT','TEXTAREA']);
  const bad=[];
  for(const el of document.querySelectorAll('#app *')){
    if(!tags.has(el.tagName)||el.closest('[data-fl-allow-light-surface="true"]')||el.matches('input[type="color"]'))continue;
    const r=el.getBoundingClientRect();if(r.width<28||r.height<12||r.bottom<0||r.right<0)continue;
    const cs=getComputedStyle(el);if(cs.display==='none'||cs.visibility==='hidden'||Number(cs.opacity)<.08)continue;
    const c=parse(cs.backgroundColor);if(!c||c.a<.72)continue;
    const lum=(.2126*c.r+.7152*c.g+.0722*c.b)/255;
    if(lum>=.86&&r.width*r.height>=500)bad.push({tag:el.tagName,className:el.className,bg:cs.backgroundColor,w:Math.round(r.width),h:Math.round(r.height),text:(el.textContent||'').trim().slice(0,80)});
  }
  return bad.slice(0,12);
})}

const browser=await chromium.launch({headless:true});
for(const d of devices){
  const ctx=await browser.newContext({viewport:d.viewport,isMobile:d.isMobile,hasTouch:d.hasTouch});
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e?.stack||e)));
  await page.goto(url,{waitUntil:'networkidle'});await page.evaluate(()=>localStorage.clear());await page.reload({waitUntil:'networkidle'});
  // The sweep runtime marks the page once its deferred script has run; wait for that mark instead of racing it.
  await page.waitForFunction(()=>document.documentElement.dataset.flPageSweep==='1',null,{timeout:10000}).catch(()=>{});
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.flPageSweep),'1',`${d.name}: page sweep runtime missing`);
  const founder=page.getByRole('button',{name:/found the lab/i});assert(await founder.count(),`${d.name}: founder CTA missing`);await founder.click();await settle(page,80);await dismissStory(page);await graduate(page);

  const registry=await page.evaluate(()=>window.frontierPageSweepRegistry?.()||[]);
  assert.equal(registry.length,inventory.screens.length,`${d.name}: runtime registry should cover all inventory screens`);
  const tested=[],kpiIssues=[];let kpiChecked=0;

  for(const screen of inventory.screens){
    await goHome(page);
    const entry=await availableEntrypoint(page,screen.entrypoints||[]);
    assert(entry,`${d.name}/${screen.id}: no zero-argument entrypoint from ${(screen.entrypoints||[]).join(', ')}`);
    const before=errors.length;
    const result=await invoke(page,entry);assert(result.ok,`${d.name}/${screen.id}: ${entry} threw ${result.error||''}`);await settle(page,70);await dismissStory(page);
    await page.evaluate(()=>window.frontierPageSweepSync?.());await settle(page,20);

    const meta=await page.evaluate(()=>({id:document.getElementById('app')?.dataset.flPageId||null,category:document.getElementById('app')?.dataset.flPageCategory||null,repairs:Number(document.getElementById('app')?.dataset.flBrightRepairs||0),bodyWidth:document.body.scrollWidth,viewport:document.documentElement.clientWidth,rootCount:document.querySelectorAll('.fl-page-shell').length,rootId:document.querySelector('.fl-page-shell')?.dataset.flPageId||null}));
    assert.equal(meta.id,screen.id,`${d.name}/${screen.id}: runtime tagged ${meta.id}`);
    assert.equal(meta.category,screen.category,`${d.name}/${screen.id}: expected category ${screen.category}, got ${meta.category}`);
    assert(meta.rootCount>=1,`${d.name}/${screen.id}: normalized page shell missing`);
    assert.equal(meta.rootId,screen.id,`${d.name}/${screen.id}: primary root not tagged with page id`);
    assert(meta.bodyWidth<=meta.viewport+8,`${d.name}/${screen.id}: horizontal document overflow ${meta.bodyWidth}px > ${meta.viewport}px`);
    const bright=await unresolvedBright(page);assert.equal(bright.length,0,`${d.name}/${screen.id}: unresolved near-white surfaces ${JSON.stringify(bright)}`);
    if(d.isMobile){const kpi=await page.evaluate(()=>{const out=[];for(const e of document.querySelectorAll('[data-kpi-check]'))delete e.dataset.kpiCheck;for(const g of document.querySelectorAll('#app .fl-kpi-grid')){if([...g.classList].some(c=>c.endsWith('-grid')&&c!=='fl-kpi-grid')||g.classList.contains('resource-strip'))continue;const gr=g.getBoundingClientRect();if(gr.width<1||gr.height<1)continue;const tiles=[...g.children].filter(t=>{if(t.matches('.pd-toggle'))return false;const r=t.getBoundingClientRect();return r.width>0&&r.height>0});if(tiles.length<2)continue;const top=Math.min(...tiles.map(t=>t.getBoundingClientRect().top));const firstRow=tiles.filter(t=>Math.abs(t.getBoundingClientRect().top-top)<4).length;const spill=tiles.filter(t=>t.scrollWidth>t.clientWidth+1).map(t=>t.textContent.trim().slice(0,40));g.dataset.kpiCheck=String(out.length);const tg=g.querySelector(':scope>.pd-toggle'),tgr=tg?.getBoundingClientRect(),tilesRight=Math.max(...tiles.map(t=>t.getBoundingClientRect().right)),tilesLeft=Math.min(...tiles.map(t=>t.getBoundingClientRect().left));out.push({cls:g.className,tiles:tiles.length,firstRow,spill,tagged:g.classList.contains('fl-page-grid'),toggleNarrow:!!(tgr&&tgr.width>0&&tgr.width<(tilesRight-tilesLeft)*0.9)})}return out});
      // Print each strip as a small picture so a reviewer can see the phone layout of every summary strip from the job log.
      // Close a milestone card first, as a player would, so the picture shows the strip and not the card over it.
      for(let m=0;m<3;m++){const b=page.locator('.feel-milestone button');if(!(await b.count()))break;await b.first().click();await settle(page,20)}
      for(let i=0;i<kpi.length;i++){const shot=await page.locator(`[data-kpi-check="${i}"]`).screenshot({type:'jpeg',quality:60,animations:'disabled'}).catch(()=>null);if(shot)console.log(`KPI-STRIP ${screen.id} ${i} ${shot.toString('base64')}`)}
      for(const k of kpi){if(k.tagged)kpiIssues.push(`${screen.id}: the summary strip ${k.cls} was forced into a page grid`);if(k.firstRow<2)kpiIssues.push(`${screen.id}: the summary strip ${k.cls} stacks its ${k.tiles} tiles one per row`);if(k.toggleNarrow)kpiIssues.push(`${screen.id}: the Show details toggle of ${k.cls} sits in a tile slot instead of heading the strip`);if(k.spill.length)kpiIssues.push(`${screen.id}: summary tiles cut off ${JSON.stringify(k.spill)}`)}kpiChecked+=kpi.length}
    const newErrors=errors.slice(before);assert.equal(newErrors.length,0,`${d.name}/${screen.id}: runtime errors ${newErrors.join(' | ')}`);
    tested.push({id:screen.id,entry,repairs:meta.repairs});
  }

  // Summary strips of counts keep two or more tiles to a row on a phone, with no tile text cut off.
  assert.deepEqual(kpiIssues,[],`${d.name}: summary strips on a phone:\n${kpiIssues.join('\n')}`);if(d.isMobile)assert(kpiChecked>=5,`${d.name}: expected to check the summary strips, found ${kpiChecked}`);
  assert.equal(tested.length,inventory.screens.length,`${d.name}: incomplete page sweep`);
  const categories=new Set(tested.map(x=>inventory.screens.find(s=>s.id===x.id)?.category));
  for(const category of ['core','learning','engineering','company','external'])assert(categories.has(category),`${d.name}: category ${category} not exercised`);
  await ctx.close();
}
await browser.close();
console.log(`Page-by-page visual sweep passed for ${inventory.screens.length} screens on desktop + mobile`);
