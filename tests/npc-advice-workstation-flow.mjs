import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const url=process.env.TEST_URL||'http://127.0.0.1:4173/';
const devices=[
  {name:'desktop',viewport:{width:1440,height:1000},isMobile:false,hasTouch:false},
  {name:'phone',viewport:{width:390,height:844},isMobile:true,hasTouch:true}
];

function innerHeightHalf(device){return Math.round(device.viewport.height*0.4)}

async function settle(page,ms=80){
  await page.waitForTimeout(ms);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}

const browser=await chromium.launch({headless:true});
for(const device of devices){
  const context=await browser.newContext({viewport:device.viewport,isMobile:device.isMobile,hasTouch:device.hasTouch});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(String(error?.stack||error)));

  await page.goto(url,{waitUntil:'networkidle'});
  await page.evaluate(()=>localStorage.clear());
  await page.reload({waitUntil:'networkidle'});

  const founder=page.getByRole('button',{name:/found the lab/i});
  if(await founder.count()){
    await founder.click();
    await settle(page,120);
  }

  // Remove narrative interruptions and open a real engineering workstation exactly
  // through the canonical incident API used by gameplay.
  await page.evaluate(()=>{
    state.story ||= {seen:[],active:null};
    state.story.seen=[...(state.story.seen||[]).filter(id=>id!=='firstIncident'),'firstIncident'];
    state.story.active=null;
    openIncident('nan');
  });
  await settle(page,150);

  assert.equal(await page.locator('.workstation:visible').count(),1,`${device.name}: workstation missing`);
  assert.equal(await page.locator('.ws-tools:visible').count(),1,`${device.name}: investigation tools missing before advice`);
  assert.equal(await page.locator('.ask-team-panel:visible').count(),1,`${device.name}: Ask Team panel missing`);
  if(device.name==='phone'){
    // Phone: tools sit in one swipeable row. Each name stays on one line at a readable size and is a full touch target.
    const rail=await page.evaluate(()=>{const r=document.querySelector('.ws-tools'),bs=[...r.querySelectorAll(':scope > button')];return {rows:new Set(bs.map(b=>Math.round(b.getBoundingClientRect().top))).size,minH:Math.min(...bs.map(b=>b.getBoundingClientRect().height)),wrapped:bs.filter(b=>{const el=b.querySelector('span')||b,cs=getComputedStyle(el),lh=parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)*1.3,rg=document.createRange();rg.selectNodeContents(el);return rg.getBoundingClientRect().height>lh*1.6}).map(b=>b.textContent.trim()),label:parseFloat(getComputedStyle(r.querySelector('span')).fontSize),pageWide:document.documentElement.scrollWidth>innerWidth+1}});
    assert.equal(rail.rows,1,`${device.name}: workstation tools should sit in one row on a phone`);
    assert.ok(rail.minH>=44,`${device.name}: workstation tool buttons are under 44px tall (${rail.minH})`);
    assert.deepEqual(rail.wrapped,[],`${device.name}: workstation tool names wrap onto more than one line`);
    assert.ok(rail.label>=12,`${device.name}: workstation tool labels are under 12px (${rail.label})`);
    assert.equal(rail.pageWide,false,`${device.name}: the workstation pushes the page sideways`);
    // Phone text is readable without zooming: labels at least 11px, Ask Team names at least 13px, running text at least 12px.
    const tiny=await page.evaluate(()=>{const fs=el=>parseFloat(getComputedStyle(el).fontSize),vis=el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&(el.textContent||'').trim()};const out=[];const check=(sel,min)=>{for(const el of document.querySelectorAll(sel))if(vis(el)&&fs(el)<min)out.push(`${el.className||el.tagName} "${el.textContent.trim().slice(0,30)}" ${fs(el)}px`)};check('.workstation .eyebrow,.workstation .scope-line,.workstation .burn-card span,.workstation .burn-card small,.ask-team-panel button small',11);check('.workstation .tool-cost,.workstation .empty-evidence,.workstation .production>p,.ask-team-panel>p',12);check('.ask-team-panel button b',13);const b=document.querySelector('.ask-team-panel button'),av=b.querySelector('.npc-avatar').getBoundingClientRect(),name=b.querySelector('b').getBoundingClientRect(),role=b.querySelector('small').getBoundingClientRect();return {out,stacked:role.top>=name.bottom-1&&name.left>=av.right,h:b.getBoundingClientRect().height}});
    assert.deepEqual(tiny.out,[],`${device.name}: workstation text is too small on a phone`);
    assert.ok(tiny.stacked,`${device.name}: Ask Team buttons should show the name with the specialty under it, beside the avatar`);
    assert.ok(tiny.h>=44,`${device.name}: Ask Team buttons are under 44px tall (${tiny.h})`);
    // The chosen tool's view gets real height on a phone: the workstation scrolls as one page and the tool row stays pinned.
    const room=await page.evaluate(()=>{const ws=document.querySelector('.workstation'),m=document.querySelector('.ws-main'),t=document.querySelector('.ws-tools');const start=t.getBoundingClientRect().top-ws.getBoundingClientRect().top;ws.scrollTop=400;const moved=ws.scrollTop,pinned=Math.round(t.getBoundingClientRect().top-ws.getBoundingClientRect().top);ws.scrollTop=0;return {main:Math.round(m.getBoundingClientRect().height),start:Math.round(start),moved,pinned,clipped:m.scrollHeight>m.clientHeight+2}});
    assert.ok(room.main>=innerHeightHalf(device),`${device.name}: the tool view is only ${room.main}px tall on a phone`);
    assert.equal(room.clipped,false,`${device.name}: the tool view is cut off inside its own scroll box`);
    assert.ok(room.moved>room.start,`${device.name}: the workstation did not scroll past the tool row (${room.moved}px)`);
    assert.ok(Math.abs(room.pinned)<=1,`${device.name}: the tool row does not stay at the top while scrolling (${room.pinned}px)`);
    // A next-step bar sits at the bottom while the decision is out of sight, and takes you to it.
    const tray=await page.evaluate(()=>{const ws=document.querySelector('.workstation'),t=document.querySelector('.ws-next'),d=document.querySelector('.ws-decision');if(!t)return null;ws.scrollTop=0;const wr=ws.getBoundingClientRect(),tr=t.getBoundingClientRect(),dr=d.getBoundingClientRect();return {gap:Math.round(wr.bottom-tr.bottom),h:Math.round(tr.height),decisionBelow:dr.top>=wr.bottom-1,text:t.textContent.trim(),small:[...t.querySelectorAll('span,b')].some(el=>parseFloat(getComputedStyle(el).fontSize)<12)}});
    assert.ok(tray,`${device.name}: the next-step bar is missing`);
    assert.ok(tray.decisionBelow,`${device.name}: the decision should start out of sight on a phone`);
    assert.ok(Math.abs(tray.gap)<=1,`${device.name}: the next-step bar is not pinned to the bottom (${tray.gap}px off)`);
    assert.ok(tray.h>=44,`${device.name}: the next-step bar is under 44px tall (${tray.h})`);
    assert.equal(tray.small,false,`${device.name}: next-step bar text is under 12px`);
    assert.match(tray.text,/Commit a hypothesis/,`${device.name}: the next-step bar should point to the hypothesis`);
    await page.locator('.ws-next').click();
    await settle(page,900);
    const jump=await page.evaluate(()=>{const ws=document.querySelector('.workstation'),d=document.querySelector('.ws-decision'),t=document.querySelector('.ws-tools'),wr=ws.getBoundingClientRect(),dr=d.getBoundingClientRect(),tr=t.getBoundingClientRect();const out={top:Math.round(dr.top-wr.top),bottom:Math.round(dr.bottom-wr.top),below:Math.round(dr.top-tr.bottom),h:Math.round(wr.height),moved:ws.scrollTop,atEnd:ws.scrollTop+ws.clientHeight>=ws.scrollHeight-2};ws.scrollTop=0;return out});
    assert.ok(jump.below>=0,`${device.name}: the jump left the decision under the pinned tool row (${jump.below}px)`);
    assert.ok(jump.moved>0,`${device.name}: the next-step bar did not scroll the workstation`);
    // The decision ends the workstation, so the jump may stop at the end of the scroll; then the whole decision must be on screen.
    assert.ok(jump.top<jump.h/2||(jump.atEnd&&jump.bottom<=jump.h+1),`${device.name}: the next-step bar did not bring the decision into view (${jump.top}px to ${jump.bottom}px down a ${jump.h}px screen)`);
  } else {
    assert.equal(await page.locator('.ws-next:visible').count(),0,`${device.name}: the next-step bar should stay off wide screens`);
  }

  const maya=page.locator('.ask-team-panel button').filter({hasText:'Maya'}).first();
  assert.equal(await maya.count(),1,`${device.name}: Maya advice button missing`);
  await maya.click();
  await settle(page,150);

  assert.equal(await page.locator('body > .npc-advice-back').count(),0,`${device.name}: legacy body advice overlay returned`);
  assert.equal(await page.locator('.workstation .npc-advice-inline:visible').count(),1,`${device.name}: advice was not rendered inside workstation`);
  assert.equal(await page.locator('.workstation').evaluate(el=>el.classList.contains('npc-advice-active')),true,`${device.name}: workstation did not enter advice subview`);
  assert.equal(await page.evaluate(()=>state.npcTeam?.advice?.employeeId||null),'maya',`${device.name}: advice state missing`);

  const back=page.getByRole('button',{name:/back to investigation/i});
  assert.equal(await back.count(),1,`${device.name}: Back to investigation button missing`);
  await back.click();
  await settle(page,180);

  assert.equal(await page.evaluate(()=>state.npcTeam?.advice||null),null,`${device.name}: advice state survived return`);
  assert.equal(await page.locator('.npc-advice-inline').count(),0,`${device.name}: advice subview survived return`);
  assert.equal(await page.locator('.npc-advice-back').count(),0,`${device.name}: legacy advice overlay survived return`);
  assert.equal(await page.locator('.workstation:visible').count(),1,`${device.name}: workstation disappeared after return`);
  assert.equal(await page.locator('.ws-tools:visible').count(),1,`${device.name}: investigation tools did not return`);
  assert.equal(await page.locator('.ask-team-panel:visible').count(),1,`${device.name}: Ask Team panel did not return`);
  assert.equal(await page.locator('.workstation').evaluate(el=>el.classList.contains('npc-advice-active')),false,`${device.name}: workstation remained in advice mode`);
  assert.equal(errors.length,0,`${device.name}: runtime errors: ${errors.join(' | ')}`);

  await context.close();
}
await browser.close();
console.log('NPC advice workstation subview regression passed on desktop + phone');
