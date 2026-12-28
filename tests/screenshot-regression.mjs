import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {chromium} from 'playwright';

const url=process.env.TEST_URL||'http://127.0.0.1:4173/';
const inventory=JSON.parse(fs.readFileSync('visual-qa/inventory.json','utf8'));
const matrix=JSON.parse(fs.readFileSync('visual-qa/responsive-matrix.json','utf8'));
const packageJson=JSON.parse(fs.readFileSync('package.json','utf8'));
const baselinePath=path.resolve('visual-qa/screenshot-baseline.json');
const acceptedDeltasPath=path.resolve('visual-qa/screenshot-accepted-deltas.json');
const outRoot=path.resolve(process.env.SCREENSHOT_REGRESSION_DIR||'artifacts/screenshot-regression');
const updateMode=process.argv.includes('--update')||process.env.SCREENSHOT_UPDATE==='1';
const baseline=fs.existsSync(baselinePath)?JSON.parse(fs.readFileSync(baselinePath,'utf8')):{status:'bootstrap-pending',captures:{}};
const acceptedDeltas=fs.existsSync(acceptedDeltasPath)?JSON.parse(fs.readFileSync(acceptedDeltasPath,'utf8')):{captures:{}};
const autoSpecials=inventory.specialCaptures.filter(x=>!x.manual);
const expectedPerViewport=inventory.screens.length+autoSpecials.length;
const expectedCaptureCount=expectedPerViewport*matrix.viewports.length;

fs.rmSync(outRoot,{recursive:true,force:true});
fs.mkdirSync(outRoot,{recursive:true});

const report={version:1,item:'13.14',generatedAt:new Date().toISOString(),sourceUrl:url,updateMode,inventoryVersion:inventory.version,responsiveMatrixVersion:matrix.version,baselineStatus:baseline.status||'missing',acceptedDeltaCount:Object.keys(acceptedDeltas.captures||{}).length,expectedCaptureCount,captures:[],mismatches:[],missingBaseline:[],extraBaseline:[],missingCaptures:[],pageErrors:[],manualExclusions:inventory.specialCaptures.filter(x=>x.manual).map(x=>x.id)};
const candidate={
  version:1,item:'13.14',status:'active',description:'Deterministic SHA-256 baselines for Item 13.14 full-page Playwright screenshots.',inventoryVersion:inventory.version,responsiveMatrixVersion:matrix.version,playwrightVersion:packageJson.devDependencies?.playwright||null,expectedCaptureCount,generatedAt:new Date().toISOString(),
  capturePolicy:{
    routes:'Every visual-qa/inventory.json screen in graduated empty state',
    specials:'Every non-manual visual-qa/inventory.json special capture',
    screenshot:'Full-page PNG, deviceScaleFactor 1, animations disabled, caret hidden',
    deterministicRuntime:'UTC timezone, en-US locale, dark color scheme, reduced motion, fixed Date/build identity, seeded Math.random, deterministic randomUUID, and transient-overlay cleanup',
    comparison:'Exact SHA-256 plus PNG dimensions under the pinned Playwright/Chromium toolchain; explicitly reviewed host-raster variants remain finite exact-hash sets.'
  },captures:{}
};

const slug=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100);
const sha256=buffer=>crypto.createHash('sha256').update(buffer).digest('hex');
function pngDimensions(buffer){const signature='89504e470d0a1a0a';if(buffer.length<24||buffer.subarray(0,8).toString('hex')!==signature)throw new Error('Screenshot buffer is not a PNG');return {width:buffer.readUInt32BE(16),height:buffer.readUInt32BE(20)}}
function acceptedHashes(expected){if(!expected)return[];const hashes=Array.isArray(expected.sha256AnyOf)?expected.sha256AnyOf:[expected.sha256];return [...new Set(hashes.filter(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))]}
function matchesExpected(expected,digest,dims){return !!expected&&acceptedHashes(expected).includes(digest)&&Number(expected.width)===dims.width&&Number(expected.height)===dims.height}
async function settle(page,ms=80){await page.waitForTimeout(ms);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))}
async function sync(page){
  // Code Lab fetches its bug notes the first time it renders; wait for any fetch in flight so the capture is the loaded page.
  await page.evaluate(()=>window.frontierCodeBugsPending?.()||null);
  // The realism audit fetches its Code Lab cards the first time it opens; wait for that too.
  await page.evaluate(()=>window.frontierRealismPending?.()||null);
  // Company launchers are jointly organized by the dashboard and locked-state
  // systems. Drive both synchronously in a fixed order so screenshot capture is
  // independent of their MutationObserver scheduling order.
  await page.evaluate(()=>{
    window.frontierPageSweepSync?.();
    window.frontierResponsiveSync?.();
    window.frontierCompanyDashboardSync?.();
    window.frontierLockedStateSync?.();
    window.frontierCompanyDashboardSync?.();
    window.frontierLockedStateSync?.();
    window.frontierAccessibilitySync?.();
    window.frontierOverlaySync?.();
  });
  await settle(page,25);
  await page.evaluate(()=>{
    window.frontierCompanyDashboardSync?.();
    window.frontierLockedStateSync?.();
  });
  await settle(page,25);
}
async function clearTransientOverlays(page){
  for(let i=0;i<20;i++){
    const top=await page.evaluate(()=>window.frontierOverlayTop?.()?.type||null);
    if(!top||top==='incident')break;
    if(!['story','milestone','modal','priority','more'].includes(top))break;
    await page.keyboard.press('Escape');await settle(page,35);await sync(page);
  }
}
async function goHome(page){await page.evaluate(()=>{if(typeof window.gameplayGoHome==='function')window.gameplayGoHome();else{state.view='company';save();render()}});await settle(page,70);await clearTransientOverlays(page);await sync(page)}
async function graduate(page){await page.evaluate(()=>{state.campaign||={version:1};state.campaign.graduated=true;state.campaign.companyPriority=state.campaign.companyPriority||'research';state.campaign.modelReviewed=true;save();render()});await settle(page,90);await clearTransientOverlays(page);await sync(page)}
async function availableEntrypoint(page,names){return page.evaluate(xs=>xs.find(name=>typeof window[name]==='function'&&window[name].length===0)||null,names)}
async function invoke(page,name){return page.evaluate(fn=>{try{if(typeof window[fn]!=='function')return {ok:false,error:'missing'};window[fn]();return {ok:true}}catch(error){return {ok:false,error:String(error?.stack||error)}}},name)}
async function seedRepresentativeModel(page){await page.evaluate(()=>{
  state.cashM=Math.max(Number(state.cashM||0),20);state.compute=Math.max(Number(state.compute||0),120000);state.research=Math.max(Number(state.research||0),8);state.reputation=Math.max(Number(state.reputation||0),12);
  if(!(state.models||[]).length){const p=typeof trainingPhysics==='function'?trainingPhysics(MODEL_TIERS[0]):{gpuHours:213,steps:45777};state.models=[{id:'visual-qa-model-1',name:'VISUAL-1',tier:'350M Dense',paramsB:.35,tokensB:12,steps:p.steps,score:61,day:state.day||1,architecture:{type:'Dense Transformer',parametersB:.35,activeParametersB:.35,contextLength:8192,precision:'BF16 mixed'},training:{status:'completed',startedDay:1,completedDay:state.day||1,config:{precision:'bf16'},history:[]},checkpoints:[],evals:[],experiments:[],postTraining:[],launches:[],incidents:[],costs:{trainingM:.2,simulatedH100h:p.gpuHours},capabilities:{},weaknesses:[],technicalDebt:[]}]}
  save();render();
});await settle(page,110);await clearTransientOverlays(page);await sync(page)}
async function seedIncident(page){await page.evaluate(()=>{const t=MODEL_TIERS.find(x=>x.id==='350m')||MODEL_TIERS[0];state.story||={};state.story.seen=[...(state.story.seen||[]).filter(x=>x!=='firstIncident'),'firstIncident'];state.story.active=null;state.activeRun={name:'VISUAL-INCIDENT',tier:t.id,progress:35,phase:'pretraining',physics:trainingPhysics(t),startedDay:state.day||1,loss:2.73,incident:'nan'};state.selectedIncident='nan';state.incidentTab='metrics';save();render()});await settle(page,100);await clearTransientOverlays(page);await sync(page)}
async function clearIncident(page){await page.evaluate(()=>{state.activeRun=null;state.selectedIncident=null;save();render()});await settle(page,70);await clearTransientOverlays(page);await sync(page)}
async function normalizeForCapture(page){await sync(page);await page.evaluate(()=>{window.scrollTo(0,0);const active=document.activeElement;if(active&&typeof active.blur==='function')active.blur()});await settle(page,40)}

const mismatchThumbs=new Map();
// Reviewers can name the captures they need to see in visual-qa/screenshot-preview.json; each one that changes is printed
// as a JPEG of its first screen, as soon as it is captured, so it survives the job log's size cap. Evidence only.
const previewKeys=(()=>{try{return JSON.parse(fs.readFileSync(path.resolve('visual-qa/screenshot-preview.json'),'utf8')).keys||[]}catch{return[]}})();
// "*" previews every changed capture. The per-band flake diagnostics are skipped then, to keep the run inside its time limit.
const previewAll=previewKeys.includes('*');let thumbPage=null;
// "focus" names CSS selectors; each previewed capture that changes also prints a close crop around the first visible
// match, so a change below the first screen (a strip, a ticker) can be reviewed from the job log. Evidence only.
const previewFocus=(()=>{try{const f=JSON.parse(fs.readFileSync(path.resolve('visual-qa/screenshot-preview.json'),'utf8')).focus;return Array.isArray(f)?f.filter(s=>typeof s==='string'&&s):[]}catch{return[]}})();
async function logCaptureEvidence(page,key,status,buffer){
  try{
    const fp=await page.evaluate(()=>{const els=[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0});
      return {text:document.body.innerText,layout:els.map(e=>{const r=e.getBoundingClientRect();return `${e.tagName}${e.className&&typeof e.className==='string'?'.'+e.className.split(' ')[0]:''}@${Math.round(r.left*2)/2},${Math.round((r.top+scrollY)*2)/2},${Math.round(r.width*2)/2}x${Math.round(r.height*2)/2}`}).join('|'),nodes:els.length,focus:document.activeElement?.tagName||null,scrollY}});
    console.error(`FINGERPRINT ${key} ${status} text=${sha256(fp.text).slice(0,12)} layout=${sha256(fp.layout).slice(0,12)} nodes=${fp.nodes} focus=${fp.focus} scrollY=${fp.scrollY}`);
    // Where the pixels differ: a hash per 32 horizontal bands of the exact capture, so a failing run and a
    // matching run can be compared band by band. Text and layout already match on the flaky captures.
    if(!previewAll){const bp=await page.context().newPage();
      // Captures past the browser's image decode limit skip the band hashes, so the previews below still run.
      const bands=await bp.evaluate(async b64=>{const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(img,0,0);
        const n=32,bh=Math.ceil(img.height/n),out=[];for(let b=0;b<n;b++){const y=b*bh,h=Math.min(bh,img.height-y);if(h<=0)break;const d=new Uint32Array(g.getImageData(0,y,img.width,h).data.buffer);let x=0x811c9dc5;for(let i=0;i<d.length;i++){x^=d[i];x=Math.imul(x,0x01000193)>>>0}out.push(x.toString(16).padStart(8,'0').slice(0,6))}return {bh,w:img.width,h:img.height,out}},buffer.toString('base64')).catch(e=>({skip:String(e?.message||e).slice(0,80)}));
      await bp.close();if(bands.skip)console.error(`BANDS ${key} ${status} skipped: ${bands.skip}`);else console.error(`BANDS ${key} ${status} ${bands.w}x${bands.h} band=${bands.bh} ${bands.out.join(',')}`)}
    // company-early flips between two exact images. Hash the same capture per 128px tile and per campus element,
    // so two runs show which element's pixels change, not only which rows.
    if(!previewAll&&key.endsWith('/company-early')){
      const rects=await page.evaluate(()=>['.campus-scene','.sky-glow','.gpu-hall','.racks','.ticker','.tier-grid','.tier.locked','.satellite','.network-line','.market-pulse','.focus-thread-chip'].flatMap(sel=>[...document.querySelectorAll(sel)].map((e,i)=>{const r=e.getBoundingClientRect();return {sel,i,x:Math.max(0,Math.floor(r.left)),y:Math.max(0,Math.floor(r.top+scrollY)),w:Math.ceil(r.width),h:Math.ceil(r.height)}})).filter(r=>r.w>0&&r.h>0));
      const tp=await page.context().newPage();
      const hashed=await tp.evaluate(async ({b64,rects})=>{const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(img,0,0);
        const h=(x,y,w,hh)=>{w=Math.min(w,img.width-x);hh=Math.min(hh,img.height-y);if(w<=0||hh<=0)return'------';const d=new Uint32Array(g.getImageData(x,y,w,hh).data.buffer);let v=0x811c9dc5;for(let i=0;i<d.length;i++){v^=d[i];v=Math.imul(v,0x01000193)>>>0}return v.toString(16).padStart(8,'0').slice(0,6)};
        const T=128,tiles=[];for(let y=0;y<img.height;y+=T){const row=[];for(let x=0;x<img.width;x+=T)row.push(h(x,y,T,T));tiles.push(row.join(','))}
        return {tiles,els:rects.map(r=>`${r.sel}#${r.i}@${r.x},${r.y},${r.w}x${r.h}=${h(r.x,r.y,r.w,r.h)}`)}},{b64:buffer.toString('base64'),rects});
      await tp.close();console.error(`ELEMHASH ${key} ${status} ${hashed.els.join(' ')}`);hashed.tiles.forEach((row,i)=>console.error(`TILES ${key} ${status} y=${i*128} ${row}`))}
    // Two runs of the same tree have differed only at the right end of the campus ticker on wide. Print the ticker's own
    // state and a lossless crop of it on every company-early capture, matching or not, so the two images can be compared.
    if(!previewAll&&key.endsWith('/company-early')){
      const tk=await page.evaluate(()=>{const e=document.querySelector('.campus .ticker');if(!e)return null;const r=e.getBoundingClientRect(),cs=getComputedStyle(e);
        return {x:Math.max(0,Math.floor(r.left+scrollX)),y:Math.max(0,Math.floor(r.top+scrollY)),w:Math.ceil(r.width),h:Math.ceil(r.height),sw:e.scrollWidth,cw:e.clientWidth,text:e.innerText.replace(/\s+/g,' ').slice(0,200),font:cs.fontFamily.slice(0,80),fonts:document.fonts?document.fonts.status:'n/a',loaded:document.fonts?[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family+':'+f.weight).slice(0,8).join('|'):'',anim:(e.getAnimations?e.getAnimations({subtree:true}):[]).map(a=>(a.animationName||a.transitionProperty||'?')+':'+a.playState+':'+Math.round(Number(a.currentTime)||0)).join('|')}});
      if(tk){console.error(`TICKER ${key} ${status} ${tk.x},${tk.y},${tk.w}x${tk.h} sw=${tk.sw} cw=${tk.cw} fonts=${tk.fonts} loaded=${tk.loaded} anim=${tk.anim||'none'} font=${JSON.stringify(tk.font)} text=${JSON.stringify(tk.text)}`);
        const cp=await page.context().newPage();
        const png=await cp.evaluate(async ([b64,t])=>{const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();const w=Math.min(t.w+16,img.width-t.x),h=Math.min(t.h+16,img.height-t.y);if(w<=0||h<=0)return null;const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,t.x,t.y,w,h,0,0,w,h);return c.toDataURL('image/png').split(',')[1]},[buffer.toString('base64'),tk]);
        await cp.close();if(png)console.error(`TICKER-PNG ${key} ${status} ${png}`)}}
    // On a mismatch, name what sits in each band and any animation still running, so a band that
    // differs from a matching run points at an element, not only a y-range.
    if(status==='mismatch'&&!previewAll){
      const map=await page.evaluate(n=>{const H=document.documentElement.scrollHeight,bh=Math.ceil(H/n),bands=[];
        const els=[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.height<bh*4});
        const name=e=>`${e.tagName.toLowerCase()}${e.id?'#'+e.id:''}${e.className&&typeof e.className==='string'?'.'+e.className.trim().split(/\s+/).slice(0,2).join('.'):''}`;
        for(let b=0;b<n;b++){const y0=b*bh,y1=y0+bh;const hit=els.map(e=>{const r=e.getBoundingClientRect(),t=r.top+scrollY;return {e,t,b:t+r.height,a:r.width*r.height}}).filter(x=>x.b>y0&&x.t<y1).sort((a,c)=>c.a-a.a).slice(0,4).map(x=>`${name(x.e)}@${Math.round(x.t)}`);bands.push(`b${b}[${y0}-${y1}] ${hit.join(' ')}`)}
        const anim=(document.getAnimations?document.getAnimations():[]).map(a=>{const t=a.effect&&a.effect.target;const r=t&&t.getBoundingClientRect?t.getBoundingClientRect():null;return `${a.constructor.name}:${a.animationName||a.transitionProperty||''}:${a.playState}:${Math.round(Number(a.currentTime)||0)}ms ${t?name(t):'?'}@${r?Math.round(r.top+scrollY):'?'}`});
        return {bands,anim}},32);
      console.error(`BANDMAP ${key} ${map.bands.join(' | ')}`);console.error(`ANIMATIONS ${key} ${map.anim.length} ${map.anim.slice(0,20).join(' ; ')}`)}
    const named=previewAll||previewKeys.includes(key);
    if(status==='mismatch'&&(named||(!previewKeys.length&&mismatchThumbs.size<1))){
      if(previewAll)thumbPage??=await browser.newPage();const tp=previewAll?thumbPage:await page.context().newPage(),vh=named?(page.viewportSize()?.height||0):0;
      // A very tall full-page capture can pass the browser's image decode limit, so previews fall back to clipped screenshots of the live page.
      const snap=async clip=>(await page.screenshot({type:'jpeg',quality:70,scale:'css',fullPage:true,clip})).toString('base64');
      let jpeg;try{jpeg=await tp.evaluate(async ([b64,vh])=>{const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();const src=vh?Math.min(vh,img.height):img.height,w=360,h=Math.round(src*w/img.width),c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,0,0,img.width,src,0,0,w,h);return c.toDataURL('image/jpeg',.6).split(',')[1]},[buffer.toString('base64'),vh])}catch{jpeg=await snap({x:0,y:0,width:page.viewportSize()?.width||390,height:vh||900})}
      if(!previewAll)await tp.close();const t={jpeg,text:fp.text.replace(/\s+/g,' ').slice(0,1500),printed:named};mismatchThumbs.set(key,t);
      if(named)console.error(`MISMATCH-JPEG ${key} first-screen ${jpeg}`);
      if(named&&previewFocus.length){
        const boxes=await page.evaluate(sels=>sels.map(s=>{let e=null;try{e=[...document.querySelectorAll(s)].find(x=>{const r=x.getBoundingClientRect();return r.width>0&&r.height>0})}catch{}if(!e)return null;const r=e.getBoundingClientRect();return {s,x:r.left+scrollX,y:r.top+scrollY,w:r.width,h:r.height}}).filter(Boolean),previewFocus);
        if(boxes.length){const fpage=previewAll?thumbPage:await page.context().newPage();
          for(const b of boxes){let crop;try{crop=await fpage.evaluate(async ([b64,b])=>{const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();const m=40,x=Math.max(0,Math.floor(b.x-m)),y=Math.max(0,Math.floor(b.y-m)),w=Math.min(img.width-x,Math.ceil(b.w+2*m)),h=Math.min(img.height-y,Math.ceil(b.h+2*m),900);if(w<=0||h<=0)return null;const s=Math.min(1,720/w),c=document.createElement('canvas');c.width=Math.round(w*s);c.height=Math.round(h*s);c.getContext('2d').drawImage(img,x,y,w,h,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.7).split(',')[1]},[buffer.toString('base64'),b])}catch{const x=Math.max(0,Math.floor(b.x-40)),y=Math.max(0,Math.floor(b.y-40));crop=await snap({x,y,width:Math.min(Math.ceil(b.w+80),(page.viewportSize()?.width||390)-x),height:Math.min(Math.ceil(b.h+80),900)})}
            if(crop)console.error(`MISMATCH-FOCUS ${key} ${b.s.replace(/\s+/g,'_')} ${crop}`)}
          if(!previewAll)await fpage.close()}
      }
    }
  }catch(error){console.error(`FINGERPRINT ${key} failed: ${String(error?.message||error).slice(0,200)}`)}
}
function special(id){const item=autoSpecials.find(x=>x.id===id);if(!item)throw new Error(`Missing special capture definition: ${id}`);return item}
function expectedKey(viewportId,captureId){return `${viewportId}/${captureId}`}
function recordProblem(kind,row){report[kind].push(row)}
async function logRepeatCapture(page,key,first){
  try{
    const second=await page.screenshot({fullPage:true,type:'png',animations:'disabled',caret:'hide'});
    if(sha256(second)===sha256(first)){console.error(`REPEAT-SAME ${key}`);return}
    const dp=await page.context().newPage();
    const out=await dp.evaluate(async ({a,b})=>{const load=async src=>{const i=new Image();i.src='data:image/png;base64,'+src;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(i,0,0);return {c,d:g.getImageData(0,0,i.width,i.height).data,w:i.width,h:i.height}};
      const A=await load(a),B=await load(b);if(A.w!==B.w||A.h!==B.h)return {size:`${A.w}x${A.h} vs ${B.w}x${B.h}`};
      let x0=1e9,y0=1e9,x1=-1,y1=-1,n=0,max=0;for(let y=0;y<A.h;y++)for(let x=0;x<A.w;x++){const o=(y*A.w+x)*4;const dd=Math.max(Math.abs(A.d[o]-B.d[o]),Math.abs(A.d[o+1]-B.d[o+1]),Math.abs(A.d[o+2]-B.d[o+2]));if(dd){n++;if(dd>max)max=dd;if(x<x0)x0=x;if(y<y0)y0=y;if(x>x1)x1=x;if(y>y1)y1=y}}
      if(!n)return {n};const pad=24,cx=Math.max(0,x0-pad),cy=Math.max(0,y0-pad),cw=Math.min(A.w-cx,x1-x0+1+pad*2,480),ch=Math.min(A.h-cy,y1-y0+1+pad*2,240);
      const crop=src=>{const c=document.createElement('canvas');c.width=cw;c.height=ch;c.getContext('2d').drawImage(src.c,cx,cy,cw,ch,0,0,cw,ch);return c.toDataURL('image/png').split(',')[1]};
      return {n,max,box:`${x0},${y0}-${x1},${y1}`,crop:`${cx},${cy} ${cw}x${ch}`,a:crop(A),b:crop(B)}},{a:first.toString('base64'),b:second.toString('base64')});
    await dp.close();
    if(out.size){console.error(`REPEAT-DIFF ${key} size ${out.size}`);return}
    const names=out.n?await page.evaluate(({box})=>{const [p,q]=box.split('-').map(v=>v.split(',').map(Number));const pts=[[p[0],p[1]],[q[0],q[1]],[(p[0]+q[0])>>1,(p[1]+q[1])>>1]];return pts.map(([x,y])=>{window.scrollTo(0,Math.max(0,y-200));const e=document.elementFromPoint(x,y-scrollY);return e?`${e.tagName.toLowerCase()}.${String(e.className||'').split(' ')[0]}`:'none'}).join(' ')},{box:out.box}):'';
    await page.evaluate(()=>window.scrollTo(0,0));
    console.error(`REPEAT-DIFF ${key} pixels=${out.n} maxdelta=${out.max} box=${out.box} at=${names}`);
    if(out.n){console.error(`REPEAT-CROP ${key} first ${out.crop} ${out.a}`);console.error(`REPEAT-CROP ${key} second ${out.crop} ${out.b}`)}
  }catch(error){console.error(`REPEAT-ERROR ${key} ${String(error&&error.message||error).slice(0,160)}`)}
}
async function logSegmentHashes(page,key,first,dims){
  try{
    const second=await page.screenshot({fullPage:true,type:'png',animations:'disabled',caret:'hide'});
    console.error(`SEGMENTS ${key} repeat=${sha256(second)===sha256(first)?'same':'diff'} ${dims.width}x${dims.height}`);
    // Two passes of clipped band shots: if a band's hash matches across passes the clipped raster is stable.
    const band=4000,passes=[];
    for(let pass=0;pass<2;pass++){const out=[];for(let y=0;y<dims.height;y+=band){const h=Math.min(band,dims.height-y);const shot=await page.screenshot({fullPage:true,type:'png',animations:'disabled',caret:'hide',clip:{x:0,y,width:dims.width,height:h}});out.push(sha256(shot).slice(0,12))}passes.push(out)}
    const same=passes[0].filter((h,k)=>h===passes[1][k]).length;
    console.error(`SEGMENTS ${key} bands=${passes[0].length} stable=${same} a=${passes[0].join(',')} b=${passes[1].join(',')}`);
  }catch(error){console.error(`SEGMENTS-ERROR ${key} ${String(error&&error.message||error).slice(0,160)}`)}
  finally{try{await page.evaluate(()=>window.scrollTo(0,0));await page.waitForTimeout(50)}catch{}}
}
async function capture(page,viewport,id,label,stateClasses,extra={}){
  await normalizeForCapture(page);
  const buffer=await page.screenshot({fullPage:true,type:'png',animations:'disabled',caret:'hide'});
  const digest=sha256(buffer);const dims=pngDimensions(buffer);const key=expectedKey(viewport.id,id);
  const entry={sha256:digest,width:dims.width,height:dims.height,bytes:buffer.length,label,stateClasses,kind:extra.kind||'special',screenId:extra.screenId||null};candidate.captures[key]=entry;
  const expected=acceptedDeltas.captures?.[key]||baseline.captures?.[key]||null;let status='match';
  if(!expected){status='missing-baseline';recordProblem('missingBaseline',{key,actual:entry})}
  else if(!matchesExpected(expected,digest,dims)){status='mismatch';console.error(`MISMATCH-HASH ${key} ${digest} ${dims.width}x${dims.height} ${buffer.length}`);recordProblem('mismatches',{key,expected:{sha256:expected.sha256||null,sha256AnyOf:acceptedHashes(expected),width:expected.width,height:expected.height},actual:{sha256:digest,width:dims.width,height:dims.height,bytes:buffer.length}})}
  // Recurring company-early flake: log a text and layout fingerprint for every capture of it, so matching and
  // mismatching runs can be compared, and keep a small JPEG of any mismatch for a human look. Evidence only.
  if(id==='company-early'||key==='tablet/story-intro'||status==='mismatch')await logCaptureEvidence(page,key,status,buffer);
  // company-early still flips after the campus blurs were removed. Shoot it a second time on the same page: if the two
  // shots differ, the drift is inside one run, and the box and crops below show exactly which pixels move. Evidence only.
  if(id==='company-early')await logRepeatCapture(page,key,buffer);
  const row={key,viewport:viewport.id,id,label,status,...dims,bytes:buffer.length,sha256:digest,acceptedHashCount:acceptedHashes(expected).length,...extra};report.captures.push(row);
  // Preserve both matching and mismatching samples for this recurring
  // host-raster investigation. Comparison and failure status are unchanged.
  const retainRasterEvidence=key==='phone-landscape/more-unlocked';
  if(updateMode||status!=='match'||retainRasterEvidence){const dir=path.join(outRoot,status==='match'?'current':'changed',viewport.id);fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,`${slug(id)}.png`),buffer)}
  return row;
}

// Deterministic raster for exact-hash captures. A full-page shot resizes the viewport; with partial raster, tiles
// painted before the resize are reused beside freshly painted ones, so the image depends on what was cached.
// Skia's runtime CPU paths (AVX2, AVX-512) also round blur and gradient pixels differently per runner CPU.
const browser=await chromium.launch({headless:true,args:['--disable-partial-raster','--disable-skia-runtime-opts']});
// company-early flips between exactly two hashes, with identical text and layout. Log the runner's CPU so a
// cross-host raster difference (CPU features change software rasterizer rounding) can be told apart from in-run drift.
{const info=(()=>{try{return fs.readFileSync('/proc/cpuinfo','utf8')}catch{return''}})();const model=(info.match(/model name\s*:\s*(.+)/)||[])[1]||'unknown';const flags=((info.match(/^flags\s*:\s*(.+)$/m)||[])[1]||'').split(' ');
console.log(`HOST cpu=${model.trim()} avx512f=${flags.includes('avx512f')} avx2=${flags.includes('avx2')} cores=${(info.match(/^processor/gm)||[]).length} browser=${browser.version()}`);}
for(const viewport of matrix.viewports){
  const ctx=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},isMobile:viewport.isMobile,hasTouch:viewport.hasTouch,deviceScaleFactor:1,locale:'en-US',timezoneId:'UTC',colorScheme:'dark',reducedMotion:'reduce'});
  await ctx.addInitScript(()=>{
    const fixed=Date.UTC(2026,7,15,19,14,0);const RealDate=Date;
    globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[fixed]))}static now(){return fixed}static parse(value){return RealDate.parse(value)}static UTC(...args){return RealDate.UTC(...args)}};
    let seed=0x1314c0de;Math.random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296};
    let uuidCounter=0;try{Object.defineProperty(globalThis.crypto,'randomUUID',{configurable:true,value:()=>`1314c0de-0000-4000-8000-${(++uuidCounter).toString(16).padStart(12,'0')}`})}catch{}
    let visualBuild=Object.freeze({schemaVersion:1,buildId:'1314c0de0000',gitSha:'1314c0de0000'.repeat(3)+'1314',builtAt:'2026-08-15T19:14:00.000Z',ref:'visual-qa'});
    try{Object.defineProperty(globalThis,'__FRONTIER_BUILD__',{configurable:true,get(){return visualBuild},set(value){visualBuild=Object.freeze({...value,buildId:'1314c0de0000',gitSha:'1314c0de0000'.repeat(3)+'1314',builtAt:'2026-08-15T19:14:00.000Z',ref:'visual-qa'})}})}catch{}
  });
  const page=await ctx.newPage();const pageErrors=[];page.on('pageerror',e=>pageErrors.push(String(e?.stack||e)));
  await page.goto(url,{waitUntil:'networkidle'});await page.evaluate(()=>localStorage.clear());await page.reload({waitUntil:'networkidle'});
  await page.addStyleTag({content:'*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}html{scroll-behavior:auto!important}'});
  await settle(page,100);await sync(page);

  const founder=special('founder');await capture(page,viewport,'founder',founder.label,founder.requiredStates);
  const founderButton=page.getByRole('button',{name:/found the lab/i});if(!(await founderButton.count()))throw new Error(`${viewport.id}: founder CTA missing`);await founderButton.click();
  // Put the pointer back where it started. Otherwise later captures show :hover on whatever sits under the spot
  // where the founder button happened to be, so moving that button would repaint unrelated screens.
  await page.mouse.move(0,0);await settle(page,100);await sync(page);
  const story=special('story-intro');if(await page.locator('.story-overlay').count())await capture(page,viewport,'story-intro',story.label,story.requiredStates);else recordProblem('missingCaptures',{key:expectedKey(viewport.id,'story-intro'),reason:'story overlay not present'});
  await clearTransientOverlays(page);await goHome(page);
  const companyEarly=special('company-early');await capture(page,viewport,'company-early',companyEarly.label,companyEarly.requiredStates);

  const hasMenu=await page.evaluate(()=>typeof window.gameplayToggleMenu==='function');
  if(hasMenu){await page.evaluate(()=>window.gameplayToggleMenu());await settle(page,50);await sync(page);const moreLocked=special('more-locked');await capture(page,viewport,'more-locked',moreLocked.label,moreLocked.requiredStates);await page.evaluate(()=>window.gameplayCloseMenu?.());await settle(page,35);await clearTransientOverlays(page)}
  else recordProblem('missingCaptures',{key:expectedKey(viewport.id,'more-locked'),reason:'gameplayToggleMenu unavailable'});

  await page.evaluate(()=>window.gameplayGoTrain?.());await settle(page,180);await clearTransientOverlays(page);await sync(page);const trainingEmpty=special('training-empty');await capture(page,viewport,'training-empty',trainingEmpty.label,trainingEmpty.requiredStates);
  await goHome(page);await graduate(page);
  if(hasMenu){await page.evaluate(()=>window.gameplayToggleMenu());await settle(page,50);await sync(page);const moreUnlocked=special('more-unlocked');await capture(page,viewport,'more-unlocked',moreUnlocked.label,moreUnlocked.requiredStates);await page.evaluate(()=>window.gameplayCloseMenu?.());await settle(page,35);await clearTransientOverlays(page)}
  else recordProblem('missingCaptures',{key:expectedKey(viewport.id,'more-unlocked'),reason:'gameplayToggleMenu unavailable'});

  for(const screen of inventory.screens){
    await goHome(page);const entry=await availableEntrypoint(page,screen.entrypoints||[]);
    if(!entry){recordProblem('missingCaptures',{key:expectedKey(viewport.id,`route-${screen.id}`),reason:`No zero-argument entrypoint from ${(screen.entrypoints||[]).join(', ')}`});continue}
    const before=pageErrors.length;const result=await invoke(page,entry);if(!result.ok){recordProblem('missingCaptures',{key:expectedKey(viewport.id,`route-${screen.id}`),reason:`${entry} threw ${result.error}`});continue}
    await settle(page,90);await clearTransientOverlays(page);await sync(page);
    await capture(page,viewport,`route-${screen.id}`,screen.label,['unlocked','empty'],{kind:'route',screenId:screen.id,category:screen.category,entrypoint:entry});
    for(const error of pageErrors.slice(before))recordProblem('pageErrors',{viewport:viewport.id,screenId:screen.id,error});
  }

  await goHome(page);await seedRepresentativeModel(page);const companyPopulated=special('company-populated');await capture(page,viewport,'company-populated',companyPopulated.label,companyPopulated.requiredStates);
  await goHome(page);await seedIncident(page);const incident=special('training-incident');await capture(page,viewport,'training-incident',incident.label,incident.requiredStates);await clearIncident(page);await goHome(page);

  await clearTransientOverlays(page);
  if(await page.evaluate(()=>typeof window.showExplain==='function')){await page.evaluate(()=>showExplain('FLOPS'));await settle(page,60);await sync(page);const explainer=special('technical-explainer');await capture(page,viewport,'technical-explainer',explainer.label,explainer.requiredStates);await page.keyboard.press('Escape');await settle(page,35);await sync(page)}
  else recordProblem('missingCaptures',{key:expectedKey(viewport.id,'technical-explainer'),reason:'showExplain unavailable'});

  await clearTransientOverlays(page);
  if(await page.evaluate(()=>typeof window.gameFeelMilestone==='function')){await page.evaluate(()=>window.gameFeelMilestone('VISUAL QA','Representative milestone surface for the Item 13 screenshot baseline.'));await settle(page,60);await sync(page);const milestone=special('milestone');await capture(page,viewport,'milestone',milestone.label,milestone.requiredStates);await page.keyboard.press('Escape');await settle(page,35);await sync(page)}
  else recordProblem('missingCaptures',{key:expectedKey(viewport.id,'milestone'),reason:'gameFeelMilestone unavailable'});

  await clearTransientOverlays(page);
  if(await page.evaluate(()=>typeof window.campaignOpenPriority==='function')){await page.evaluate(()=>window.campaignOpenPriority());await settle(page,60);await sync(page);const priority=special('company-priority');await capture(page,viewport,'company-priority',priority.label,priority.requiredStates);await page.keyboard.press('Escape');await settle(page,35);await sync(page)}
  else recordProblem('missingCaptures',{key:expectedKey(viewport.id,'company-priority'),reason:'campaignOpenPriority unavailable'});

  await clearTransientOverlays(page);
  if(await page.evaluate(()=>typeof window.realismOpen==='function')){await page.evaluate(()=>window.realismOpen());await settle(page,80);await clearTransientOverlays(page);await sync(page);const realism=special('realism-audit');await capture(page,viewport,'realism-audit',realism.label,realism.requiredStates)}
  else recordProblem('missingCaptures',{key:expectedKey(viewport.id,'realism-audit'),reason:'realismOpen unavailable'});

  await goHome(page);
  if(await page.evaluate(()=>typeof window.replayOpen==='function')){await page.evaluate(()=>window.replayOpen());await settle(page,80);await clearTransientOverlays(page);await sync(page);const archive=special('run-archive');await capture(page,viewport,'run-archive',archive.label,archive.requiredStates)}
  else recordProblem('missingCaptures',{key:expectedKey(viewport.id,'run-archive'),reason:'replayOpen unavailable'});
  // wide/realism-audit is taller than the browser can decode as one image, and its hash has changed between runs
  // with no change to the page. After every capture of this viewport is done, reopen it and log two full shots and two
  // passes of 4,000-pixel band hashes, to see whether it drifts within a run and whether clipped bands are stable.
  // Runs last so it cannot disturb any capture. Evidence only; pass or fail is unchanged.
  if(viewport.id==='wide'&&await page.evaluate(()=>typeof window.realismOpen==='function')){await clearTransientOverlays(page);await page.evaluate(()=>window.realismOpen());await settle(page,80);await clearTransientOverlays(page);await sync(page);await normalizeForCapture(page);const first=await page.screenshot({fullPage:true,type:'png',animations:'disabled',caret:'hide'});await logSegmentHashes(page,'wide/realism-audit',first,pngDimensions(first))}

  for(const error of pageErrors)if(!report.pageErrors.some(x=>x.viewport===viewport.id&&x.error===error))recordProblem('pageErrors',{viewport:viewport.id,error});
  await ctx.close();
}
await browser.close();

const expectedKeys=[];for(const viewport of matrix.viewports){for(const screen of inventory.screens)expectedKeys.push(expectedKey(viewport.id,`route-${screen.id}`));for(const item of autoSpecials)expectedKeys.push(expectedKey(viewport.id,item.id))}
for(const key of expectedKeys)if(!candidate.captures[key]&&!report.missingCaptures.some(x=>x.key===key))recordProblem('missingCaptures',{key,reason:'capture was not produced'});
const baselineKeys=new Set([...Object.keys(baseline.captures||{}),...Object.keys(acceptedDeltas.captures||{})]);const expectedKeySet=new Set(expectedKeys);for(const key of baselineKeys)if(!expectedKeySet.has(key))recordProblem('extraBaseline',{key});
fs.writeFileSync(path.join(outRoot,'candidate-baseline.json'),JSON.stringify(candidate,null,2)+'\n');fs.writeFileSync(path.join(outRoot,'report.json'),JSON.stringify(report,null,2)+'\n');
const lines=['# Screenshot regression report','',`- Baseline status: **${report.baselineStatus}**`,`- Reviewed exact deltas: **${report.acceptedDeltaCount}**`,`- Expected captures: **${expectedCaptureCount}**`,`- Produced captures: **${report.captures.length}**`,`- Mismatches: **${report.mismatches.length}**`,`- Missing baseline entries: **${report.missingBaseline.length}**`,`- Missing captures: **${report.missingCaptures.length}**`,`- Runtime page errors: **${report.pageErrors.length}**`,'','| Viewport | Capture | Status | Size | SHA-256 |','| --- | --- | --- | --- | --- |'];for(const row of report.captures)lines.push(`| ${row.viewport} | ${row.id} | ${row.status} | ${row.width}×${row.height} | \`${row.sha256.slice(0,16)}…\` |`);fs.writeFileSync(path.join(outRoot,'REPORT.md'),lines.join('\n')+'\n');
if(updateMode){fs.writeFileSync(baselinePath,JSON.stringify(candidate,null,2)+'\n');console.log(`Updated screenshot baseline with ${Object.keys(candidate.captures).length}/${expectedCaptureCount} captures`)}
const incomplete=report.missingCaptures.length||report.pageErrors.length||report.captures.length!==expectedCaptureCount;
const baselineInactive=baseline.status!=='active'&&!updateMode;const regressions=report.mismatches.length||report.missingBaseline.length||report.extraBaseline.length;
if(incomplete){console.error(`Screenshot capture incomplete: ${report.captures.length}/${expectedCaptureCount}; missing=${report.missingCaptures.length}; pageErrors=${report.pageErrors.length}`);process.exit(1)}
if(baselineInactive){console.error(`Screenshot baseline is ${baseline.status||'missing'}. Review artifacts/screenshot-regression/current or changed, then run npm run visual:screenshot-baseline to activate it.`);process.exit(1)}
if(regressions&&!updateMode){for(const m of report.mismatches)console.error('MISMATCH '+JSON.stringify(m).slice(0,600));
  // CI artifacts are not always reachable and the job log keeps only about 70 KB of this output, so print a
  // 360px JPEG of the first changed capture and its page text. Evidence for a human review only; it never accepts a hash.
  for(const [key,t] of mismatchThumbs){if(t.printed)continue;console.error(`MISMATCH-TEXT ${key} ${t.text}`);console.error(`MISMATCH-JPEG ${key} ${t.jpeg}`)}
  for(const m of report.missingBaseline)console.error('MISSING-BASELINE '+JSON.stringify(m).slice(0,300));console.error(`Screenshot regression failed: mismatches=${report.mismatches.length}, missingBaseline=${report.missingBaseline.length}, extraBaseline=${report.extraBaseline.length}`);process.exit(1)}
console.log(`Screenshot regression passed for ${inventory.screens.length} routes + ${autoSpecials.length} automated special captures across ${matrix.viewports.length} canonical viewports (${expectedCaptureCount} screenshots)`);
