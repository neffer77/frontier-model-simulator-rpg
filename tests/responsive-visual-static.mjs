import fs from 'node:fs';
import assert from 'node:assert/strict';

const read=file=>fs.readFileSync(file,'utf8');
const html=read('index.html');
const css=read('responsive-visual-sweep.css');
const js=read('responsive-visual-sweep.js');
const scriptable=read('Frontier Model Simulator.js');
const sw=read('sw.js');
const pkg=JSON.parse(read('package.json'));
const inventory=JSON.parse(read('visual-qa/inventory.json'));
const matrix=JSON.parse(read('visual-qa/responsive-matrix.json'));

const modes=['phone-portrait','phone-landscape','tablet','desktop','wide'];
assert.equal(matrix.version,1,'responsive matrix version drifted');
assert.equal(matrix.item,'13.13','responsive matrix item drifted');
assert.deepEqual(matrix.viewports.map(x=>x.id),modes,'responsive matrix mode order drifted');
for(const mode of modes){assert(js.includes(`id:'${mode}'`),`responsive registry missing ${mode}`);assert(css.includes(`data-fl-responsive-mode="${mode}"`),`responsive CSS missing ${mode}`)}
for(const v of matrix.viewports){assert(js.includes(`width:${v.width},height:${v.height}`),`runtime registry does not match matrix for ${v.id}`);assert(v.expect.bottomNavColumns===5,`${v.id}: bottom nav contract must retain five destinations`)}
for(const contract of ['frontierResponsiveSync','frontierResponsiveMode','frontierResponsiveRegistry','frontierResponsiveAudit','flResponsiveSweep','flResponsiveMode','flResponsiveOrientation','visualViewport','orientationchange','ResizeObserver','MutationObserver','fl-responsive-table-wrap','fl-responsive-local-scroll','flResponsiveScrollable','reconcileTables','tableNeedsScroll'])assert(js.includes(contract),`responsive runtime missing ${contract}`);
assert(js.includes("if(width<=600&&!landscape)return 'phone-portrait'"),'phone portrait classifier drifted');
assert(js.includes("if(landscape&&height<=600&&width<=1000)return 'phone-landscape'"),'phone landscape classifier drifted');
assert(js.includes("if(width<1100)return 'tablet'")&&js.includes("if(width<1600)return 'desktop'")&&js.includes("return 'wide'"),'tablet/desktop/wide classifier drifted');
assert(js.includes("parent.insertBefore(table,wrap);wrap.remove()"),'fitting tables must return to their original DOM after responsive overflow clears');
assert(js.includes("wrap.removeAttribute('tabindex')"),'table wrappers must stop being keyboard regions when they no longer overflow');

for(const contract of ['100dvh','env(safe-area-inset-left)','env(safe-area-inset-right)','env(safe-area-inset-bottom)','overflow-x:auto','overscroll-behavior-inline:contain','--fl-responsive-gutter','--fl-responsive-nav-space','max-width:1680px','grid-template-columns:repeat(3,minmax(0,1fr))'])assert(css.includes(contract),`responsive CSS missing ${contract}`);
for(const selector of ['.fl-responsive-table-wrap','.fl-responsive-local-scroll','.gameplay-bottom-nav','.gameplay-more-sheet>section','.story-scene-art','.company-system-groups','.telemetry-grid','.resource-strip','.fl-page-shell>:where(.fl-page-grid)'])assert(css.includes(selector),`responsive CSS missing selector ${selector}`);
assert(!css.includes('[class$="-grid"]'),'13.13 must not blanket-collapse every nested metric/visualization grid');
assert(!css.includes('canvas,video){max-width:100%;height:auto}'),'13.13 must not override visualization/media heights globally');
assert(css.includes('@media(max-height:600px) and (orientation:landscape) and (max-width:1000px)'),'landscape first-paint fallback missing');
assert(css.includes('@media(max-width:600px) and (orientation:portrait)'),'portrait first-paint fallback missing');

const styles=[...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1]);
const scripts=[...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m=>m[1]);
assert(styles.indexOf('responsive-visual-sweep.css')>styles.indexOf('accessibility-system.css'),'13.13 CSS must layer after 13.12');
assert(scripts.indexOf('responsive-visual-sweep.js')>scripts.indexOf('accessibility-system.js'),'13.13 runtime must layer after 13.12');
for(const file of ['responsive-visual-sweep.css','responsive-visual-sweep.js']){assert(scriptable.includes(`"${file}"`),`Scriptable must include ${file}`);assert(sw.includes(`'./${file}'`),`service worker must cache ${file}`)}
const cache=sw.match(/CACHE='frontier-lab-v(\d+)'/);assert(cache&&Number(cache[1])>=22,`Item 13.13 requires offline cache v22+; got ${cache?.[1]||'missing'}`);
assert.equal(pkg.scripts['test:responsive'],'node tests/responsive-visual-sweep.mjs','responsive browser script missing');
assert.equal(pkg.scripts['test:responsive-static'],'node tests/responsive-visual-static.mjs','responsive static script missing');
assert(pkg.scripts['test:static'].includes('responsive-visual-static.mjs'),'responsive static regression missing from RC gate');
assert(pkg.scripts['test:qa'].includes('responsive-visual-sweep.mjs'),'responsive browser regression missing from RC gate');
assert(inventory.screens.length>=30,`expected broad page inventory, found ${inventory.screens.length}`);
assert(matrix.contracts.some(x=>/horizontal document overflow/i.test(x)),'responsive matrix must document page-overflow contract');
assert(matrix.contracts.some(x=>/tables scroll locally/i.test(x)),'responsive matrix must document table-local-scroll contract');
{const sweep=read('responsive-visual-sweep.css');assert(/html\[data-fl-responsive-mode="desktop"\] \.gameplay-guidance,html\[data-fl-responsive-mode="wide"\] \.gameplay-guidance\{position:relative\}/.test(sweep),'desktop and wide guidance header must scroll with the page so it never covers Advance training (play-test B3)');
const lab=read('frontier-lab.js');assert(lab.includes('${techTree()}${insightHint()}')&&/function insightHint\(\)\{[^\n]*Code Lab bug[^\n]*training incident[^\n]*shipping a model/.test(lab),'the research tree must say how to earn Insight');assert(/\.tech-insight-hint\{font-size:12px/.test(sweep),'the Insight hint keeps the 12px phone text floor');}
{const lab=read('frontier-lab.js');const names=lab.match(/const CONCEPT_CHIP_NAMES=\{([^}]*)\}/);assert(names,'concept chips need full names (play-test idea 5)');const keys=lab.match(/function knowledgePanel\(\)\{const keys=\[([^\]]*)\]/)[1].match(/"(\w+)"/g).map(k=>k.slice(1,-1));for(const k of keys)assert(new RegExp(`\\b${k}:"[^"]{4,}"`).test(names[1]),`concept chip ${k} needs a full name`);assert(/class="knowledge-name"/.test(lab)&&/data-explain-meet/.test(lab)&&/function conceptMeetHint\(k\)/.test(lab),'unseen concept chips must say where you meet them');const sweep=read('responsive-visual-sweep.css');assert(/#app \.knowledge-name\{[^}]*font-size:12px/.test(sweep)&&/#app \.knowledge button b\{font-size:12px/.test(sweep),'concept chip names and codes keep the 12px phone text floor');}
{const lab=read('frontier-lab.js');assert(/data-run-flops="\$\{\(p\.flops\*Math\.min\(1,tokens\/p\.tokens\)\)/.test(lab)&&/Compute used/.test(lab)&&/reserved at launch/.test(lab),'run telemetry must show FLOPs and compute so far against the planned totals (play-test B12)');const fin=read('financing-strategy.js');assert(/Runway crisis on day \$\{/.test(fin),'the runway crisis log line must name its day so it never reads as the live runway (play-test B13)');}
{const ui=read('ui-components.js'),shell=read('responsive-gameplay-shell.js'),sweep=read('responsive-visual-sweep.css'),app=read('app-experience.css');assert(/lab-install-later[^\n]*Not now/.test(ui)&&/localStorage\.setItem\('frontier\.installDismissed','1'\)/.test(ui),'the install card needs a Not now button that is remembered (play-test idea 8)');assert(/localStorage\.getItem\('frontier\.installDismissed'\)==='1'/.test(shell)&&/if\(!hideInstall\)\{const install=document\.createElement\('lab-install-prompt'\)/.test(shell),'a dismissed install card must not come back');assert(sweep.includes('html[data-fl-responsive-mode="phone-portrait"] #app[data-fl-page-id]:not([data-fl-page-id="company-home"])>lab-install-prompt{display:none!important}'),'on phones the install card shows only on the company home page');assert(/lab-install-prompt span\{font-size:11px/.test(app)&&/lab-install-prompt p\{[^}]*font-size:12px\}/.test(app),'install card text keeps the phone text floor');assert(sweep.includes('html[data-fl-responsive-mode="phone-portrait"] lab-install-prompt>div:first-child{flex:1 1 auto;min-width:0}')&&sweep.includes('html[data-fl-responsive-mode="phone-portrait"] lab-install-prompt .lab-install-actions{width:auto;flex:0 0 auto}'),'on phones the install text takes the free width and the buttons keep their own, so they never overlap');}
{const shell=read('responsive-gameplay-shell.js'),sweep=read('responsive-visual-sweep.css');assert(shell.includes("let hideInstall=!(state.models||[]).length;"),'the install card waits until the first model ships (play-test idea 9)');assert(sweep.includes('html[data-fl-responsive-mode="phone-portrait"] .replay-hud{margin:6px 0;padding:8px 12px}'),'the phone run card is compact')}
{// Play-test B7: policy pressure on customer trust, revenue and valuation applies once per game day, not on every render.
const src=read('policy-regulatory.js');const pick=re=>src.match(re)[0];const code=[pick(/const POLICY_JURISDICTIONS=[^\n]*/),pick(/const ACCESS_POLICIES=[^\n]*/),pick(/function evaluatePolicy\(\)\{[^\n]*/)].join('\n');
const state={day:3,policy:{accessPolicy:'tiered',governmentRelations:.35,jurisdictions:{atlantic:{enabled:true,preparedness:.45,relationship:.4},pacific:{enabled:true,preparedness:.45,relationship:.4},growth:{enabled:false,preparedness:.45,relationship:.4}}},releaseGov:{customer:{trust:.85,revenueM:8.4}},financing:{valuationM:100}};
const run=new Function('state',code+'\nreturn evaluatePolicy;')(state);const snap=()=>JSON.stringify([state.releaseGov.customer,state.financing.valuationM]);
run();const day3=snap();for(let i=0;i<20;i++)run();assert.equal(snap(),day3,'re-rendering on the same day must not move customer trust, revenue or valuation (play-test B7)');state.day=4;run();assert.notEqual(snap(),day3,'policy pressure still applies when a new day starts');const day4=snap();run();assert.equal(snap(),day4,'and only once that day');}
{const lab=read('frontier-lab.js');assert(/before<25&&r\.progress>=25&&!state\.firstInsightDrop&&!\(state\.models\|\|\[\]\)\.length\)\{state\.firstInsightDrop=true;state\.research=\(Number\(state\.research\)\|\|0\)\+1;/.test(lab)&&/checkpoint review at 25%[^`]*\+1 research insight/.test(lab),'the first training run drops one guaranteed insight at 25% (play-test idea 3)');}
{const story=read('story-integration.js'),app=read('app-experience.css');assert(/function rolePick\(s\)\{[^\n]*s\.id!=='intro'\|\|state\.story\.index!==s\.frames\.length-1[^\n]*<select data-story-role onchange="switchRole\(this\.value\)">/.test(story)&&story.includes('${rolePick(s)}<div class="story-actions">'),'the First Night ends with the role choice inside the dialog (play-test idea 4)');assert(/\.story-role select\{[^}]*font-size:16px[^}]*min-height:44px/.test(app),'the story role picker keeps phone field and tap sizes');}
{const rm=read('run-monitor-frontieros.js'),tail=rm.slice(rm.indexOf('// Run checkpoint calls'));assert(tail.length>2000,'run checkpoint calls live at the end of the run monitor (play-test idea 1)');
const state={day:1,research:0,knowledge:{},activeRun:{name:'NOVA-1',progress:30,loss:3,incident:null}};let steps=0;const logs=[];const win={};
const fn=new Function('window','state','log','save','render','advanceRun',tail.replace('const base=typeof advanceRun===\'function\'?advanceRun:null;','const base=advanceRun;')+'\nreturn window;');
const w=fn(win,state,m=>logs.push(m),()=>{},()=>{},function(){steps++;state.activeRun.progress+=10;state.activeRun.loss*=.97});
assert.equal(w.RUN_CALLS.length,6,'six checkpoint calls');for(const c of w.RUN_CALLS)assert.equal(c.opts.filter(o=>o[2]).length,1,`${c.id} has exactly one right call`);
w.advanceRun();const r=state.activeRun;assert.equal(r.progress,40);assert.equal(r.call,'spike','crossing 35% opens the first call');assert.equal(r.callAt,35);
w.advanceRun();assert.equal(steps,1,'advance waits while a call is open');assert.match(w.runCallHtml(r),/data-run-call="spike"[\s\S]*data-run-call-opt="rollback"/);assert.doesNotMatch(w.runCallHtml(r),/data-run-call-result/);
const loss=r.loss;assert.equal(w.answerRunCall('rollback'),true);assert.equal(r.call,null);assert(r.loss<loss,'a right call trims the loss');assert.equal(state.research,1,'first right answer pays one insight');assert.equal(state.knowledge.SPIKE,1);
assert.match(w.runCallHtml(r),/data-run-call-result="right"[\s\S]*\+1 insight/);assert.match(w.runCallHtml(r),/data-run-curve="\d+"/,'the loss curve draws the real loss history');{const pts=w.runCallHtml(r).match(/points="([^"]+)"/)[1].trim().split(' ').map(p=>p.split(',').map(Number));assert(pts[0][1]<pts[pts.length-1][1],'falling loss draws downward, high loss at the top');assert.equal(pts[pts.length-1][0],200,'the curve reaches the right edge');assert.match(w.runCallHtml(r),/preserveAspectRatio="none"/,'the curve stretches to the card width');}
w.advanceRun();assert.equal(r.lastCall,null,'the result clears on the next advance');w.advanceRun();w.advanceRun();assert.equal(r.progress,70);assert.equal(r.call,'gradnorm','70% opens the next call in order');
const d=state.day;w.answerRunCall('nodecay');assert.equal(state.research,1,'a wrong call pays nothing');assert.equal(state.day,d+1,'a wrong call costs a day');assert.match(w.runCallHtml(r),/data-run-call-result="wrong"/);
const rmc=read('run-monitor-frontieros.css');for(const sel of['.rc-call p{','.rc-opts button{','.rc-result{'])assert(new RegExp(sel.replace(/[.{]/g,m=>'\\'+m)+'[^}]*font-size:14px').test(rmc),`${sel} reads at 14px`);assert(/\.rc-opts button\{[^}]*min-height:44px/.test(rmc),'call options are 44px tap targets');assert(/\.rc-curve figcaption\{font-size:12px/.test(rmc));
assert(/\$\{r\.call\?'':'<button type="button" class="rm-runctl-go" data-rm-advance>/.test(rm),'run control hides Advance while a call waits');assert(/runCallHtml\(r\)/.test(read('frontier-lab.js')),'the classic run panel shows the call too');}
{const rm=read('run-monitor-frontieros.js'),tail=rm.slice(rm.indexOf('// Run checkpoint calls'));
const state={day:1,research:0,knowledge:{},activeRun:{name:'NOVA-1',progress:30,loss:3,incident:null}};const logs=[];
const w=new Function('window','state','log','save','render','advanceRun',tail.replace('const base=typeof advanceRun===\'function\'?advanceRun:null;','const base=advanceRun;')+'\nreturn window;')({},state,m=>logs.push(m),()=>{},()=>{},function(){state.activeRun.progress+=10;state.activeRun.loss*=.97});
const rightOf=id=>w.RUN_CALLS.find(c=>c.id===id).opts.find(o=>o[2])[0],wrongOf=id=>w.RUN_CALLS.find(c=>c.id===id).opts.find(o=>!o[2])[0];const r=state.activeRun;
w.advanceRun();w.answerRunCall(rightOf(r.call));assert.equal(state.callStreak,1);assert.doesNotMatch(w.runCallHtml(r),/data-run-call-streak/,'one right call is not yet a streak');
w.advanceRun();w.advanceRun();w.advanceRun();w.advanceRun();assert(r.call,'a second call opens at 70%');w.answerRunCall(rightOf(r.call));assert.equal(state.callStreak,2);assert.equal(state.callStreakBest,2);
assert.match(w.runCallHtml(r),/<span class="rc-streak" data-run-call-streak="2">2 right calls in a row<\/span>/,'two right calls in a row show on the result');assert.match(logs[logs.length-1],/ 2 right calls in a row\.$/,'the log names the streak');
r.progress=30;r.callsDone=[];r.callAt=null;w.advanceRun();const id=r.call;assert(id,'a new call opens');w.answerRunCall(wrongOf(id));assert.equal(state.callStreak,0,'a costly call resets the streak');assert.equal(state.callStreakBest,2,'the best streak stays');
assert.match(w.runCallHtml(r),/data-run-call-streak="0">Your streak of 2 right calls ended<\/span>/,'a costly call says the streak ended');
const css=read('run-monitor-frontieros.css');assert(/\.rc-result \.rc-streak\{[^}]*font-size:12px/.test(css),'the streak line reads at 12px');assert(/\.rc-result\.is-wrong \.rc-streak\{color:#f5c56b\}/.test(css),'an ended streak reads in amber')}
// Play-test idea 0: the done card names another valid fix where the tests accept one.
{const ca=read('command-adapters.js'),cc=read('code-lab.css'),notes=read('code-lab-bugs-1.js')+read('code-lab-bugs-2.js')+read('code-lab-bugs-3.js');const also=[...notes.matchAll(/\n    ([a-z0-9]+):\{concept:'[A-Z0-9]+',also:'/g)].map(m=>m[1]);
assert.deepEqual(also.sort(),['argmax','contig','cossim','gnorm','klest','lion','logsm','majvote','mup','nodecay','nosync','orpo','tpsplit'],'thirteen bugs name another valid fix');
assert(/\$\{b\.also\?`<p class="cb-also" data-c-bug-also><b>Also valid:<\/b> \$\{esc\(b\.also\)\}<\/p>`:''\}/.test(ca),'the done card shows Also valid after the fix');
assert(/\.cb-also\{[^}]*font-size:14px/.test(cc),'Also valid reads at 14px');}
// Play-test idea 6: the More sheet footer names the build.
{const g=read('responsive-gameplay-shell.js'),gc=read('responsive-gameplay-shell.css');const src=g.slice(g.indexOf('function gameplayBuildLine'));const fn=new Function('window',src.slice(0,src.indexOf('\n'))+';return gameplayBuildLine');
assert.equal(fn({__FRONTIER_BUILD__:{gitSha:'4c6d7a53c163b9b5',builtAt:'2026-12-15T07:44:10Z'}})(),'Build 4c6d7a5 · 15 Dec 2026');assert.equal(fn({})(),'Build local');
assert(/<p class="gameplay-build" data-gameplay-build>\$\{gameplayBuildLine\(\)\}<\/p><\/section>/.test(g),'the More sheet ends with the build line');assert(/\.gameplay-build\{[^}]*font:12px/.test(gc),'the build line reads at 12px');}
// Play-test B17: closing the first-run story (Skip or the last frame) lands on Training Operations, not wherever the model picker was scrolled.
{const story=read('story-integration.js');assert(/if\(id==='firstRun'&&typeof window\.gameplayGoTrain==='function'\)window\.gameplayGoTrain\(\);else render\(\)/.test(story),'closing the first-run story should go to the training panel')}
console.log(JSON.stringify({responsiveStatic:'pass',modes,inventoryScreens:inventory.screens.length,viewports:matrix.viewports.length,cache:`frontier-lab-v${cache[1]}`},null,2));
