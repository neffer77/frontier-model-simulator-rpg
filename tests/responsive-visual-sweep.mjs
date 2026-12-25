import fs from 'node:fs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const url=process.env.TEST_URL||'http://127.0.0.1:4173/';
const inventory=JSON.parse(fs.readFileSync('visual-qa/inventory.json','utf8'));
const matrix=JSON.parse(fs.readFileSync('visual-qa/responsive-matrix.json','utf8'));
const devices=matrix.viewports.map(v=>({name:v.name,mode:v.id,viewport:{width:v.width,height:v.height},isMobile:v.isMobile,hasTouch:v.hasTouch,expect:v.expect}));
// The campus floats three cards over its art: the focus thread, the Model Race card and the ticker. On phones the
// focus card once sat on top of the Model Race label, so none of the three may cover another at any size.
async function assertCampusCardsApart(page,d,label){
  const cards=await page.evaluate(()=>['.focus-thread-chip','.market-pulse','.campus .ticker'].map(sel=>{const e=document.querySelector(sel);if(!e)return null;const r=e.getBoundingClientRect();return r.width&&r.height?{sel,left:r.left,right:r.right,top:r.top,bottom:r.bottom}:null}).filter(Boolean));
  for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++){const a=cards[i],b=cards[j];const ox=Math.min(a.right,b.right)-Math.max(a.left,b.left),oy=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);assert(!(ox>1&&oy>1),`${d.name}/${label}: ${a.sel} covers ${b.sel} on the campus (${Math.round(ox)}x${Math.round(oy)}px)`)}
  return cards.length;
}
// On phones the focus and Model Race cards once covered the DATA and GPU HALL signs of the campus art (PR #178), and on
// tablet and landscape phones they sat on the GPU racks, so no campus card may cover a building sign or a rack at any size.
async function assertCampusSignsClear(page,d,label){
  const found=await page.evaluate(()=>{const box=sel=>[...document.querySelectorAll(sel)].map(e=>{const r=e.getBoundingClientRect();return r.width&&r.height?{sel,text:e.textContent.trim(),left:r.left,right:r.right,top:r.top,bottom:r.bottom}:null}).filter(Boolean);
    return {signs:box('.campus .building>span').concat(box('.campus .gpu-hall>span')).map(x=>({...x,what:`the ${x.text} sign`})),racks:box('.campus .rack').map((x,i)=>({...x,what:`GPU rack ${i+1}`})),cards:['.focus-thread-chip','.market-pulse','.campus .ticker'].flatMap(box)}});
  assert(found.signs.length>=3,`${d.name}/${label}: campus building signs missing`);
  assert(found.racks.length>=1,`${d.name}/${label}: campus GPU racks missing`);
  for(const s of found.signs.concat(found.racks))for(const c of found.cards){const ox=Math.min(s.right,c.right)-Math.max(s.left,c.left),oy=Math.min(s.bottom,c.bottom)-Math.max(s.top,c.top);assert(!(ox>1&&oy>1),`${d.name}/${label}: ${c.sel} covers ${s.what} on the campus (${Math.round(ox)}x${Math.round(oy)}px)`)}
}
async function assertRoleTabsFit(page,d){
  const tabs=await page.evaluate(()=>[...document.querySelectorAll('.game-shell .rolebar>button')].map(b=>{const r=b.getBoundingClientRect();return {text:b.textContent.trim(),left:r.left,right:r.right,fits:b.scrollWidth<=b.clientWidth+1}}));
  assert(tabs.length>=2,`${d.name}: role tabs missing`);
  for(const t of tabs)assert(t.fits,`${d.name}: role tab "${t.text}" is narrower than its label`);
  for(let i=1;i<tabs.length;i++)assert(tabs[i].left>=tabs[i-1].right-1,`${d.name}: role tab "${tabs[i].text}" overlaps "${tabs[i-1].text}"`);
}
async function settle(page,ms=45){await page.waitForTimeout(ms);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))}
async function sync(page){await page.evaluate(()=>{window.frontierPageSweepSync?.();window.frontierResponsiveSync?.();window.frontierAccessibilitySync?.();window.frontierOverlaySync?.()});await settle(page,25)}
async function dismissStory(page){for(let i=0;i<10;i++){const overlay=page.locator('.story-overlay');if(!(await overlay.count()))break;const button=overlay.locator('button').last();if(!(await button.count()))break;await button.click();await settle(page,25)}}
async function graduate(page){await page.evaluate(()=>{state.campaign||={version:1};state.campaign.graduated=true;state.campaign.companyPriority=state.campaign.companyPriority||'research';state.campaign.modelReviewed=true;save();render()});await settle(page,70);await sync(page)}
async function goHome(page){await page.evaluate(()=>window.gameplayGoHome?.());await settle(page,50);await dismissStory(page);await sync(page)}
async function availableEntrypoint(page,names){return page.evaluate(xs=>xs.find(name=>typeof window[name]==='function'&&window[name].length===0)||null,names)}
async function invoke(page,name){return page.evaluate(fn=>{try{window[fn]();return {ok:true}}catch(error){return {ok:false,error:String(error?.stack||error)}}},name)}
async function columns(page,selector){return page.locator(selector).first().evaluate(el=>{const value=getComputedStyle(el).gridTemplateColumns.trim();if(!value||value==='none')return 0;return value.split(/\s+/).filter(Boolean).length})}
async function assertBounds(page,locator,d,label){
  assert(await locator.count(),`${d.name}/${label}: surface missing`);
  const r=await locator.first().evaluate(el=>{const x=el.getBoundingClientRect();return {left:x.left,right:x.right,top:x.top,bottom:x.bottom,width:x.width,height:x.height}});
  assert(r.left>=-3&&r.right<=d.viewport.width+3,`${d.name}/${label}: horizontal viewport escape ${JSON.stringify(r)}`);
  assert(r.top>=-3&&r.bottom<=d.viewport.height+3,`${d.name}/${label}: vertical viewport escape ${JSON.stringify(r)}`);
  return r;
}
async function assertContainment(page,d,label){
  const audit=await page.evaluate(()=>window.frontierResponsiveAudit?.());assert(audit,`${d.name}/${label}: responsive audit unavailable`);
  assert.equal(audit.mode,d.mode,`${d.name}/${label}: runtime mode ${audit.mode}`);
  assert(audit.overflow<=6,`${d.name}/${label}: document overflow ${audit.overflow}px; offenders=${JSON.stringify(audit.offenders.slice(0,5))}`);
  if(audit.nav){assert(audit.nav.left>=-3&&audit.nav.right<=d.viewport.width+3,`${d.name}/${label}: bottom nav horizontal overflow ${JSON.stringify(audit.nav)}`);assert(audit.nav.bottom<=d.viewport.height+3,`${d.name}/${label}: bottom nav below viewport ${JSON.stringify(audit.nav)}`)}
  const shell=page.locator('#app .fl-page-shell').first();if(await shell.count()){const r=await shell.evaluate(el=>el.getBoundingClientRect());assert(r.width<=d.viewport.width+3,`${d.name}/${label}: page shell ${r.width}px wider than viewport`)}
  const wrappers=page.locator('.fl-responsive-table-wrap');for(let i=0;i<await wrappers.count();i++){const r=await wrappers.nth(i).evaluate(el=>el.getBoundingClientRect());assert(r.left>=-4&&r.right<=d.viewport.width+4,`${d.name}/${label}: table wrapper escapes viewport ${JSON.stringify(r)}`)}
  return audit;
}

const browser=await chromium.launch({headless:true});
for(const d of devices){
  const ctx=await browser.newContext({viewport:d.viewport,isMobile:d.isMobile,hasTouch:d.hasTouch});const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e?.stack||e)));
  await page.goto(url,{waitUntil:'networkidle'});await page.evaluate(()=>localStorage.clear());await page.reload({waitUntil:'networkidle'});await settle(page,70);await sync(page);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.flResponsiveSweep),'1',`${d.name}: responsive runtime missing`);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.flResponsiveMode),d.mode,`${d.name}: wrong initial responsive mode`);
  const registry=await page.evaluate(()=>window.frontierResponsiveRegistry?.()||[]);assert.deepEqual(registry.map(x=>x.id),devices.map(x=>x.mode),`${d.name}: responsive registry drifted`);

  const founder=page.getByRole('button',{name:/found the lab/i});assert.equal(await founder.count(),1,`${d.name}: founder CTA missing`);await founder.click();await settle(page,100);await sync(page);
  await assertBounds(page,page.locator('[data-fl-overlay-panel="story"]'),d,'intro story');
  await dismissStory(page);await sync(page);await assertRoleTabsFit(page,d);assert.equal(await assertCampusCardsApart(page,d,'early campus'),3,`${d.name}: early campus should show the focus card, the Model Race card and the ticker`);await assertCampusSignsClear(page,d,'early campus');
  await graduate(page);await goHome(page);await assertCampusCardsApart(page,d,'graduated campus');await assertCampusSignsClear(page,d,'graduated campus');
  // Phones put the lab (campus, training run, models) before the system hub; larger screens keep the hub above it.
  {const order=await page.evaluate(()=>{const h=document.querySelector('.game-shell > .company-system-hub'),w=document.querySelector('.game-shell > .world-grid');return h&&w?(h.compareDocumentPosition(w)&Node.DOCUMENT_POSITION_FOLLOWING?'hub-first':'world-first'):null});
   assert.equal(order,/^phone/.test(d.mode)?'world-first':'hub-first',`${d.name}: system hub placement relative to the lab`)}

  // Phones and tablets: once the page scrolls, no sticky header stays pinned over the top of the screen; only the bottom bar stays docked.
  if(/^phone|^tablet$/.test(d.mode)){const pinned=await page.evaluate(()=>{scrollTo(0,Math.min(1200,document.documentElement.scrollHeight-innerHeight));const vw=document.documentElement.clientWidth,out=[];
     for(const x of [vw*0.2,vw*0.5,vw*0.8])for(const y of [4,innerHeight*0.12]){const el=document.elementFromPoint(x,y);let n=el;while(n&&n!==document.body){const p=getComputedStyle(n).position;if(p==='sticky'){out.push(`${(typeof n.className==='string'?n.className:'').split(' ')[0]||n.tagName.toLowerCase()}@${Math.round(n.getBoundingClientRect().height)}px`);break}n=n.parentElement}}
     const sy=scrollY;scrollTo(0,0);return{scrolled:sy,pinned:[...new Set(out)]}});
   assert(pinned.scrolled>0,`${d.name}: home page did not scroll`);assert.deepEqual(pinned.pinned,[],`${d.name}: chrome stays pinned over the top of the scrolled page`)}
  // Phone portrait: the help line, milestone, tempo strip and install offer stay compact, so the lab's name sits in the top half of the first screen.
  if(d.mode==='phone-portrait'){const top=await page.evaluate(()=>{scrollTo(0,0);const h=document.querySelector('.game-shell .hud h1');return h?{y:Math.round(h.getBoundingClientRect().top+scrollY),vh:innerHeight}:null});
   assert(top&&top.y<=top.vh/2,`${d.name}: the lab's name should start in the top half of the first screen: ${JSON.stringify(top)}`)}
  assert.equal(await columns(page,'.company-system-groups'),d.expect.companyGroups,`${d.name}: Company system group columns drifted`);
  // Every screen size: no system group card leaves an empty hole below it in Run the lab (it ends within the normal gap of the next card or the list's end).
  {const holes=await page.evaluate(()=>{const box=document.querySelector('.game-shell .company-system-groups');if(!box)return null;const end=box.getBoundingClientRect().bottom,rs=[...box.querySelectorAll(':scope>.company-system-group')].map(g=>({id:g.dataset.dashboardGroup,r:g.getBoundingClientRect()}));
     return rs.map(a=>{const below=rs.filter(b=>b!==a&&b.r.top>=a.r.bottom-1&&b.r.left<a.r.right-1&&b.r.right>a.r.left+1).map(b=>b.r.top);return{id:a.id,gap:Math.round((below.length?Math.min(...below):end)-a.r.bottom)}}).filter(x=>x.gap>24)});
   assert(holes,`${d.name}: Run the lab groups missing`);assert.deepEqual(holes,[],`${d.name}: Run the lab leaves empty space below a system group`)}
  // Tablet and larger: the Lab tempo strip (and the Install banner when shown) line up with the Lab Command cards above them instead of running to the screen edges.
  if(!/^phone/.test(d.mode)){const edges=await page.evaluate(()=>{const g=document.querySelector('#app>.gameplay-guidance');if(!g)return null;const kids=[...g.children].map(c=>c.getBoundingClientRect()).filter(r=>r.width>0);if(!kids.length)return null;const left=Math.min(...kids.map(r=>r.left)),right=Math.max(...kids.map(r=>r.right));
     const bands=[...document.querySelectorAll('#app>.balance-tempo,#app>lab-install-prompt')].map(e=>({tag:e.className||e.tagName.toLowerCase(),r:e.getBoundingClientRect()})).filter(b=>b.r.width>0);return{left:Math.round(left),right:Math.round(right),bands:bands.map(b=>({tag:b.tag,left:Math.round(b.r.left),right:Math.round(b.r.right)}))}});
   assert(edges&&edges.bands.some(b=>/balance-tempo/.test(b.tag)),`${d.name}: Lab tempo strip or Lab Command cards missing`);const off=edges.bands.filter(b=>Math.abs(b.left-edges.left)>2||Math.abs(b.right-edges.right)>2);assert.deepEqual(off,[],`${d.name}: a Home band does not line up with the Lab Command cards (${edges.left}-${edges.right})`)}
  assert.equal(await columns(page,'.resource-strip'),d.expect.resourceColumns,`${d.name}: resource strip columns drifted`);
  assert.equal(await columns(page,'.world-grid'),d.expect.worldColumns,`${d.name}: world-grid columns drifted`);
  assert.equal(await columns(page,'.gameplay-bottom-nav'),d.expect.bottomNavColumns,`${d.name}: bottom navigation destinations drifted`);
  await assertBounds(page,page.locator('.gameplay-bottom-nav'),d,'bottom navigation');if(d.mode==='phone-portrait'||d.mode==='phone-landscape'){const dock=await page.evaluate(()=>{const r=document.querySelector('.gameplay-bottom-nav').getBoundingClientRect(),cs=getComputedStyle(document.querySelector('.gameplay-bottom-nav'));return{left:Math.round(r.left),right:Math.round(r.right),bottom:Math.round(r.bottom),vw:document.documentElement.clientWidth,vh:innerHeight,radius:cs.borderBottomLeftRadius,bg:cs.backgroundColor}});assert(dock.left===0&&dock.right===dock.vw&&dock.bottom===dock.vh&&dock.radius==='0px'&&!/rgba\([^)]*,\s*0?\.\d+\)$/.test(dock.bg),`${d.name}: the phone menu bar must be docked to the bottom edge, full width and solid: ${JSON.stringify(dock)}`)}await assertContainment(page,d,'company home');

  await page.evaluate(()=>gameplayToggleMenu());await settle(page,60);await sync(page);await assertBounds(page,page.locator('[data-fl-overlay-panel="more"]'),d,'More sheet');const moreNames=await page.evaluate(()=>{const out={missing:[],split:[],small:[],overflow:[]};for(const b of document.querySelectorAll('.gameplay-system-grid button')){const name=b.querySelector('.gameplay-system-name');const node=name?.firstChild;if(!node||node.nodeType!==3){out.missing.push(b.dataset.campaignTarget);continue}const text=node.textContent;let i=0;for(const w of text.split(' ')){const r=document.createRange();r.setStart(node,i);r.setEnd(node,i+w.length);const tops=new Set([...r.getClientRects()].filter(x=>x.width>0).map(x=>Math.round(x.top)));if(tops.size>1)out.split.push(text);i+=w.length+1}if(name.scrollWidth>name.clientWidth+1)out.overflow.push(text);const go=b.querySelector('.gameplay-system-go');if(go&&getComputedStyle(go).display!=='none'&&name.getBoundingClientRect().right>go.getBoundingClientRect().left+1)out.overflow.push(text);const meta=b.querySelector('.fl-lock-meta');if(meta&&parseFloat(getComputedStyle(meta).fontSize)<11)out.small.push(text)}return out});assert.deepEqual(moreNames.missing,[],`${d.name}: More sheet buttons without a name element`);assert.deepEqual(moreNames.split,[],`${d.name}: More sheet names broken inside a word`);assert.deepEqual(moreNames.small,[],`${d.name}: More sheet chapter line under 11px`);assert.deepEqual(moreNames.overflow,[],`${d.name}: More sheet names run past their button or into the arrow`);await page.keyboard.press('Escape');await settle(page,40);await sync(page);
  await page.evaluate(()=>showExplain('FSDP'));await settle(page,55);await sync(page);await assertBounds(page,page.locator('[data-fl-overlay-panel="modal"]'),d,'technical explainer');await page.keyboard.press('Escape');await settle(page,40);await sync(page);
  await page.evaluate(()=>{state.story.seen=[...(state.story?.seen||[]).filter(x=>x!=='firstIncident'),'firstIncident'];state.story.active=null;state.selectedIncident='nan';save();render()});await settle(page,80);await sync(page);await assertBounds(page,page.locator('[data-fl-overlay-panel="incident"]'),d,'incident');await page.evaluate(()=>{state.selectedIncident=null;save();render()});await settle(page,55);await sync(page);

  // A deliberately wider-than-any-viewport table must scroll locally without expanding the document.
  await page.evaluate(()=>{const fixture=document.createElement('section');fixture.id='responsive-table-fixture';fixture.innerHTML='<table style="min-width:2200px"><caption>Capacity comparison</caption><thead><tr><th>System</th><th>Capacity</th></tr></thead><tbody><tr><td>Training</td><td>2200</td></tr></tbody></table>';document.getElementById('app').appendChild(fixture)});await settle(page,55);await sync(page);
  const tableWrap=page.locator('#responsive-table-fixture .fl-responsive-table-wrap');assert.equal(await tableWrap.count(),1,`${d.name}: wide table was not contained`);assert.equal(await tableWrap.getAttribute('data-fl-responsive-scrollable'),'true',`${d.name}: wide table not detected as scrollable`);assert.equal(await tableWrap.getAttribute('role'),'region',`${d.name}: scrollable table region semantics missing`);assert(/horizontally scrollable/i.test(await tableWrap.getAttribute('aria-label')||''),`${d.name}: scrollable table label missing`);await assertContainment(page,d,'wide table fixture');await page.evaluate(()=>document.getElementById('responsive-table-fixture')?.remove());await settle(page,35);

  let tested=0,returns=0;const buildLabels=[],tallHeadButtons=[],droppedReturns=[],gutters=[],landscapeLate=[],brokenWords=[],spilled=[];
  for(const screen of inventory.screens){
    await goHome(page);const entry=await availableEntrypoint(page,screen.entrypoints||[]);assert(entry,`${d.name}/${screen.id}: no zero-argument entrypoint`);
    const before=errors.length,result=await invoke(page,entry);assert(result.ok,`${d.name}/${screen.id}: ${entry} threw ${result.error||''}`);await settle(page,50);await dismissStory(page);await sync(page);
    const pageId=await page.evaluate(()=>document.getElementById('app')?.dataset.flPageId||null);assert.equal(pageId,screen.id,`${d.name}/${screen.id}: page sweep tagged ${pageId}`);
    await assertContainment(page,d,screen.id);
    // Phone landscape: a route's own title starts in the top 40% of the screen, not under the lab chrome.
    if(d.mode==='phone-landscape'&&screen.id!=='company-home'){const top=await page.evaluate(()=>{const s=document.querySelector('#app .fl-page-shell');if(!s)return null;const h=s.querySelector('.fl-page-head :is(h1,h2)')||s;return Math.round(h.getBoundingClientRect().top+scrollY)});if(top===null||top>d.viewport.height*0.4)landscapeLate.push(`${screen.id}@${top}`)}
    // Phone portrait: the finished early-game band stays on Home and is dropped from every other page, so system pages start higher.
    if(d.mode==='phone-portrait'){const band=await page.evaluate(()=>{const el=document.querySelector('#app>.campaign-progress');return el?{graduated:el.classList.contains('graduated'),shown:el.getClientRects().length>0}:null});
      assert(band,`${d.name}/${screen.id}: campaign band missing`);assert(band.graduated,`${d.name}/${screen.id}: graduated campaign band not marked`);assert.equal(band.shown,screen.id==='company-home',`${d.name}/${screen.id}: finished early-game band ${band.shown?'still shown':'hidden on Home'}`)
      // ...and the Lab tempo strip is one slim row of values there, while Home keeps the three-card strip.
      const tempo=await page.evaluate(()=>{const el=document.querySelector('#app>.balance-tempo');if(!el)return null;const r=el.getBoundingClientRect(),vals=[...el.querySelectorAll('b')].map(b=>b.getBoundingClientRect());return {h:Math.round(r.height),rows:new Set(vals.map(v=>Math.round(v.top))).size,inside:vals.every(v=>v.left>=r.left-1&&v.right<=r.right+1),labels:[...el.querySelectorAll('div>span')].map(x=>x.textContent.trim())}});
      assert(tempo||screen.id!=='company-home',`${d.name}/${screen.id}: Lab tempo strip missing`);if(tempo&&tempo.h>0){assert.deepEqual(tempo.labels,['LAB TEMPO','COMPUTE','TECHNICAL PRESSURE'],`${d.name}/${screen.id}: tempo labels missing for screen readers`);assert(tempo.inside,`${d.name}/${screen.id}: a tempo value spills out of the strip`);
      if(screen.id==='company-home')assert(tempo.h>60,`${d.name}/${screen.id}: Home lost the full tempo strip (${tempo.h}px)`);else assert(tempo.rows===1&&tempo.h<=40,`${d.name}/${screen.id}: tempo strip is not one slim row (${tempo.rows} rows, ${tempo.h}px)`)}
      // ...and the milestone card drops its repeated help sentence there (kept for screen readers), ending right under its title and button; Home shows it.
      const obj=await page.evaluate(()=>{const c=document.querySelector('#app>.gameplay-guidance lab-objective-card');if(!c)return null;const p=c.querySelector('p'),r=c.getBoundingClientRect(),pr=p?p.getBoundingClientRect():null;const last=Math.max(...[...c.querySelectorAll('small,strong,button')].map(e=>e.getBoundingClientRect().bottom));return {h:Math.round(r.height),below:Math.round(r.bottom-last),text:p?p.textContent.trim():'',seen:!!pr&&pr.width>2&&pr.height>2}});
      if(obj&&obj.h>0){assert(obj.text,`${d.name}/${screen.id}: milestone help sentence missing from the page`);assert.equal(obj.seen,screen.id==='company-home',`${d.name}/${screen.id}: milestone help sentence ${obj.seen?'still shown':'hidden on Home'}`);if(screen.id!=='company-home')assert(obj.below<=14,`${d.name}/${screen.id}: milestone card runs ${obj.below}px past its title and button`)}}
    // Phones: on portrait system pages "Return to company" is a compact control on the kicker row, above the title, and the title is a phone headline; landscape keeps the full button.
    if(d.mode.startsWith('phone')&&screen.id!=='company-home'){const head=await page.evaluate(()=>{const h=document.querySelector('#app .fl-page-head');if(!h)return null;const ret=h.querySelector(':scope>.fl-page-return'),t=h.querySelector('h1');const r=ret?.getBoundingClientRect(),tr=t?.getBoundingClientRect();return {ret:!!ret,seen:!!ret&&ret.getClientRects().length>0,w:r?Math.round(r.width):0,hgt:r?Math.round(r.height):0,above:!!(r&&tr)&&r.bottom<=tr.top+2,inside:!!r&&r.right<=innerWidth+1,h1:t?parseFloat(getComputedStyle(t).fontSize):null}});
      if(head?.ret){returns++;assert(head.seen,`${d.name}/${screen.id}: Return to company missing`);if(d.mode==='phone-portrait'){assert(head.above,`${d.name}/${screen.id}: Return to company is not on the kicker row above the title`);assert(head.w<=130&&head.hgt>=44,`${d.name}/${screen.id}: compact return control is ${head.w}x${head.hgt}px`);assert(head.inside,`${d.name}/${screen.id}: return control runs off the screen`)}}
      if(d.mode==='phone-portrait'&&head?.ret&&head.h1!=null)assert(head.h1<=30,`${d.name}/${screen.id}: page title is ${head.h1}px on a phone`)}
    // A page-head button keeps its own height; it never stretches to the height of the title block beside it.
    {const tall=await page.evaluate(()=>[...document.querySelectorAll('#app .fl-page-head>button')].filter(b=>b.getClientRects().length).map(b=>({t:b.textContent.trim().slice(0,30),h:Math.round(b.getBoundingClientRect().height)})).filter(b=>b.h>64));if(tall.length)tallHeadButtons.push(`${screen.id}: ${tall.map(b=>`${b.t} ${b.h}px`).join(' | ')}`)}
    // On tablets and bigger screens the way back sits beside the title, never dropped below the intro.
    if(!d.mode.startsWith('phone')){const dropped=await page.evaluate(()=>{const h=document.querySelector('#app .fl-page-head'),b=h?.querySelector(':scope>.fl-page-return'),t=h?.querySelector('h1');if(!b||!t||!b.getClientRects().length)return false;return b.getBoundingClientRect().top>=t.getBoundingClientRect().bottom});if(dropped)droppedReturns.push(screen.id)}
    // Phone system pages share one side gutter, so content does not shift sideways from page to page.
    if(d.mode==='phone-portrait'&&screen.id!=='company-home'){const g=await page.evaluate(()=>{const sh=document.querySelector('#app>.fl-page-shell');if(!sh)return null;const cs=getComputedStyle(sh),t=document.querySelector('#app .balance-tempo');return {l:parseFloat(cs.paddingLeft),r:parseFloat(cs.paddingRight),tempo:t?Math.round(t.getBoundingClientRect().left):null}});if(g){console.log(`GUTTER ${screen.id} ${g.l}/${g.r} tempo@${g.tempo}`);if(g.l!==12||g.r!==12)gutters.push(`${screen.id} ${g.l}/${g.r}px`)}}
    // Page kickers name the system, never an internal build label ("PHASE 4D.19 · CRITICAL PATH" reads as a dev note).
    {const labels=await page.evaluate(()=>[...document.querySelectorAll('#app .eyebrow')].filter(e=>e.getClientRects().length).map(e=>e.textContent.trim()).filter(t=>/\bphase\s+\d/i.test(t)));if(labels.length)buildLabels.push(`${screen.id}: ${labels.join(' | ')}`)}
    // A word split across two lines ("Permi / ssive") reads as broken. Find words on this page whose letters land on more than one line.
    {const split=await page.evaluate(()=>{const out=[];const app=document.getElementById('app');if(!app)return out;const w=document.createTreeWalker(app,NodeFilter.SHOW_TEXT);let n;
      while((n=w.nextNode())&&out.length<12){const el=n.parentElement;if(!el||!el.getClientRects().length)continue;const cs=getComputedStyle(el);if(cs.visibility==='hidden'||cs.display==='none')continue;
        for(const m of n.data.matchAll(/[A-Za-z][A-Za-z']{3,}/g)){const r=document.createRange();r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);const rs=[...r.getClientRects()].filter(x=>x.width>0);
          if(rs.length>1&&Math.abs(rs[rs.length-1].top-rs[0].top)>2){out.push(`${m[0]}<${el.tagName.toLowerCase()}.${(typeof el.className==='string'?el.className:'').split(' ')[0]}@${Math.round(el.getBoundingClientRect().width)}<${(el.parentElement?.className||'').toString().split(' ')[0]}>`);if(out.length>=12)break}}}return out});
      if(split.length)brokenWords.push(`${screen.id}: ${split.join(' ')}`)}
    // Buttons whose label is wider than the button, so it spills over its neighbours.
    {const over=await page.evaluate(()=>[...document.querySelectorAll('#app button')].filter(b=>{if(!b.getClientRects().length)return false;const cs=getComputedStyle(b);return cs.overflowX==='visible'&&b.scrollWidth>b.clientWidth+2}).slice(0,8).map(b=>{const r=b.getBoundingClientRect(),p=b.parentElement,pr=p?.getBoundingClientRect(),kids=[...b.children].map(k=>`${k.tagName.toLowerCase()}${Math.round(k.getBoundingClientRect().width)}/${k.scrollWidth}`).join(',');return `${(b.textContent||'').trim().slice(0,24)}@${b.clientWidth}/${b.scrollWidth}<${(p?.className||'').toString().split(' ')[0]}>[x${Math.round(r.left)} w${Math.round(r.width)} parent w${Math.round(pr?.width||0)} cols ${p?getComputedStyle(p).gridTemplateColumns:''} kids ${kids} cls ${typeof b.className==='string'?b.className:''} style ${b.getAttribute('style')||''} cs ${(c=>[c.display,c.justifySelf,c.gridColumnStart,c.gridColumnEnd,c.maxWidth,c.width,c.position,c.transform].join(' '))(getComputedStyle(b))}]`}));
      if(over.length)spilled.push(`${screen.id}: ${over.join(' ')}`)}
    const newErrors=errors.slice(before);assert.equal(newErrors.length,0,`${d.name}/${screen.id}: runtime errors ${newErrors.join(' | ')}`);tested++;
  }
  assert.equal(tested,inventory.screens.length,`${d.name}: incomplete responsive page sweep`);
  assert.deepEqual(spilled,[],`${d.name}: button labels wider than their button (label@width/needed<parent>): ${spilled.join(' | ')}`);
  assert.deepEqual(brokenWords,[],`${d.name}: words split mid-word across two lines (word<tag.class@width<parent>): ${brokenWords.join(' | ')}`);
  assert.deepEqual(tallHeadButtons,[],`${d.name}: page-head buttons stretch tall: ${tallHeadButtons.join(" | ")}`);
  assert.deepEqual(gutters,[],`${d.name}: system pages with a side gutter other than 12px: ${gutters.join(", ")}`);
  assert.deepEqual(droppedReturns,[],`${d.name}: Return to company sits below the title on: ${droppedReturns.join(", ")}`);
  assert.deepEqual(buildLabels,[],`${d.name}: page kickers show build labels: ${buildLabels.join(" | ")}`);
  if(d.mode.startsWith('phone'))assert(returns>=20,`${d.name}: only ${returns} system pages had their Return to company button tagged`);
  assert.deepEqual(landscapeLate,[],`${d.name}: route titles start below the top 40% of the first screen (id@px from the top)`);
  assert.equal(errors.length,0,`${d.name}: runtime errors: ${errors.join(' | ')}`);await ctx.close();
}

// Live viewport transition: resizing in-place must update mode and add/remove table containment without reload.
{
  const ctx=await browser.newContext({viewport:{width:1440,height:1000}});const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e?.stack||e)));
  await page.goto(url,{waitUntil:'networkidle'});await page.evaluate(()=>localStorage.clear());await page.reload({waitUntil:'networkidle'});await settle(page,70);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.flResponsiveMode),'desktop','resize lifecycle should begin on desktop');
  await page.evaluate(()=>{const fixture=document.createElement('section');fixture.id='responsive-resize-fixture';fixture.innerHTML='<table style="min-width:720px"><caption>Resize lifecycle</caption><tr><th>Metric</th><td>Value</td></tr></table>';document.getElementById('app').appendChild(fixture)});await settle(page,80);
  const wrap=page.locator('#responsive-resize-fixture .fl-responsive-table-wrap');assert.equal(await wrap.count(),0,'desktop-sized table should keep its original DOM when it fits');assert.equal(await page.locator('#responsive-resize-fixture > table').count(),1,'fitting desktop table should remain a direct child');

  await page.setViewportSize({width:390,height:844});await settle(page,120);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.flResponsiveMode),'phone-portrait','resize listener did not switch to phone portrait');assert.equal(await wrap.count(),1,'table was not wrapped after the viewport shrank');assert.equal(await wrap.getAttribute('data-fl-responsive-scrollable'),'true','table did not become locally scrollable after shrink');assert.equal(await wrap.getAttribute('role'),'region','shrunken table did not gain scroll-region semantics');

  await page.setViewportSize({width:1440,height:1000});await settle(page,120);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.flResponsiveMode),'desktop','resize listener did not return to desktop');assert.equal(await wrap.count(),0,'table wrapper was not removed when desktop space returned');assert.equal(await page.locator('#responsive-resize-fixture > table').count(),1,'table was not restored to original DOM after expansion');
  assert.equal(errors.length,0,`resize lifecycle runtime errors: ${errors.join(' | ')}`);await ctx.close();
}

await browser.close();
console.log(`Responsive visual sweep passed for ${inventory.screens.length} screens across ${devices.length} canonical viewports plus live resize lifecycle`);
