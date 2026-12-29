import fs from 'node:fs';
import assert from 'node:assert/strict';

const read=file=>fs.readFileSync(file,'utf8');
const lab=read('frontier-lab.js'),engage=read('engagement.js'),css=read('balance-pacing.css');
const grab=(src,name)=>{const i=src.indexOf(`function ${name}(`);assert(i>=0,`${name} missing`);const end=src.indexOf('\n',i);return src.slice(i,end)};
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

// The company log shows each line once, newest first, with a count for lines logged more than once.
{const feedRows=new Function('esc',`${grab(lab,'feedRows')};return feedRows`)(esc);
  const html=feedRows(['🚨 Runway crisis on day 11','🔴 Incident ready','🚨 Runway crisis on day 11','Founded <lab>']);
  const rows=html.match(/<div>/g)||[];assert.equal(rows.length,3,'repeated log lines fold into one row');
  assert.match(html,/^<div>🚨 Runway crisis on day 11 <em class="feed-x" aria-label="logged 2 times">×2<\/em><\/div>/,'the folded row keeps its first place and shows the count');
  assert.match(html,/Founded &lt;lab&gt;/,'log text is escaped');assert.equal(feedRows([]),'');
  assert(lab.includes('<div class="feed">${feedRows(state.feed)}</div>'),'the company log renders through feedRows');assert(css.includes('.feed .feed-x{'),'the repeat count has a style')}

// The welcome-back briefing names the mastery target in full.
{const label=new Function('masteryTarget','CONCEPT_CHIP_NAMES',`${grab(engage,'masteryTargetLabel')};return masteryTargetLabel()`);
  assert.equal(label(()=>'PP',{PP:'Pipeline parallelism'}),'Pipeline parallelism (PP)');assert.equal(label(()=>'XYZ',{}),'XYZ');
  assert(engage.includes('<span>MASTERY TARGET</span><b>${esc(masteryTargetLabel())}</b>'),'the briefing shows the full concept name')}

// Research tree nodes say whether you can afford them now.
{const text=(research,cost)=>new Function('state',`${grab(lab,'techCostText')};return techCostText`)({research})({cost});
  assert.equal(text(1,2),'2 insight · 1 more needed');assert.equal(text(2,2),'2 insight · ready to research');assert.equal(text(5,2),'2 insight · ready to research');
  assert(/afford\?" affordable":""/.test(lab),'an affordable node gets the affordable class');assert(css.includes('.tech-node.affordable{'),'the affordable node has a style')}

// Weekly goals pay one insight each, a bonus for all three, and a streak across full weeks.
{const src=['weekNumber','weekGoals','markWeekGoal','weekGoalsHtml'].map(n=>grab(lab,n)).join('\n');const wg=lab.slice(lab.indexOf('const WEEK_GOALS='),lab.indexOf('\n',lab.indexOf('const WEEK_GOALS=')));
  const make=()=>{const state={day:1,research:0,feed:[]};const log=m=>state.feed.unshift(m);const api=new Function('state','log','esc',`${wg}\n${src};return {weekNumber,weekGoals,markWeekGoal,weekGoalsHtml}`)(state,log,esc);return {state,...api}};
  const t=make();assert.equal(t.weekNumber(1),1);assert.equal(t.weekNumber(7),1);assert.equal(t.weekNumber(8),2);
  assert.match(t.weekGoalsHtml(),/data-week-goals="0"/);assert.match(t.weekGoalsHtml(),/Week 1 goals · 0\/3/);assert.match(t.weekGoalsHtml(),/7 days left/);
  t.markWeekGoal('ship');assert.equal(t.state.research,1,'a goal pays one insight');assert.match(t.state.feed[0],/\+1 research insight\. 2 goals left this week\.$/,'a goal says how many are left');t.markWeekGoal('ship');assert.equal(t.state.research,1,'a goal pays once a week');
  t.markWeekGoal('nope');assert.equal(t.state.research,1);t.state.day=7;assert.match(t.weekGoalsHtml(),/<span class="wg-urgent" data-week-urgent>Last day · \d left/);
  t.markWeekGoal('incident');assert.match(t.state.feed[0],/\+1 research insight\. Just in time\. 1 goal left this week\.$/,'a goal done on the last day is called just in time');t.markWeekGoal('research');assert(!t.state.feed.some(m=>/0 goals left/.test(m)),'the last goal names no count');assert.equal(t.state.research,4,'all three goals pay a bonus insight');assert.match(t.weekGoalsHtml(),/All done · next week in 1 day/,'a finished week says when the next one starts');t.state.day=3;assert.match(t.weekGoalsHtml(),/All done · next week in 5 days/);t.state.day=7;assert.equal(t.state.weekGoals.streak,1);
  assert.match(t.weekGoalsHtml(),/data-week-goals="3"/);assert.match(t.weekGoalsHtml(),/All done · next week in 1 day · 1-week streak/);assert.match(t.state.feed[0],/All three week 1 goals done\. \+1 bonus insight\. Week 2 starts in 1 day\.$/,'the bonus line says when the next week starts');
  t.state.day=9;assert.match(t.weekGoalsHtml(),/Week 2 goals · 0\/3/);assert.equal(t.state.weekGoals.streak,1,'a full week keeps the streak into the next week');
  ['ship','incident','research'].forEach(t.markWeekGoal);assert.equal(t.state.weekGoals.streak,2);assert.match(t.state.feed[0],/a 2-week streak, your best yet\./,'a record streak is called out');
  t.state.day=30;t.weekGoals();assert.equal(t.state.weekGoals.streak,0,'a skipped week resets the streak');
  const u=make();u.markWeekGoal('ship');u.state.day=8;u.weekGoals();assert.equal(u.state.weekGoals.streak,0,'an unfinished week resets the streak');assert.deepEqual(u.state.weekGoals.done,{});
  assert(lab.includes('markWeekGoal("research");save();render()}')&&lab.includes('markWeekGoal("ship");save();render()}')&&lab.includes('state.reputation+=2;markWeekGoal("incident");'),'research, ship and right incident calls tick their goals');
  assert(lab.includes('</div>${weekGoalsHtml()}${r?runPanel(r):launchPanel()}</section>'),'the goals card sits at the top of training operations');assert(css.includes('.week-goals li.done{'),'finished goals have a style')}

// Stable hooks for automated play-testing on the main actions.
for(const [src,id] of [[lab,'advance-training'],[lab,'open-incident'],[lab,'tech-${t.id}'],[engage,'jump-back-in']])assert(src.includes(`data-testid="${id}"`),`data-testid ${id} missing`);
console.log('game feedback static checks passed');

// The ship reveal names the race with Helix and the gain on the last model.
{const mom=read('momentum.js'),mcss=read('momentum.css');const race=new Function('esc',`${grab(mom,'modelRaceLine')};return modelRaceLine`)(esc);
  assert.equal(race({score:50}),'','no line without a rival score');
  const behind=race({score:46,rival:52,prevName:null,prevScore:null});assert.match(behind,/class="race-line behind" data-race-gap="-6"/);assert.match(behind,/▼ 6 behind Helix \(52\)/);assert.match(behind,/a 10× larger model adds about 18 capability, each research node adds 1\.5/);
  const ahead=race({score:60,rival:55,prevName:'NOVA-1',prevScore:52});assert.match(ahead,/▲ 5 ahead of Helix \(55\) · \+8 on NOVA-1/);assert.match(ahead,/Helix gains a little every day/);
  assert.match(race({score:55,rival:55}),/= level with Helix \(55\)/);
  assert(mom.includes('${modelRaceLine(o)}'),'the ship reveal shows the race line');assert(/rival:typeof rivalScore==="function"\?rivalScore\(\):null/.test(mom),'the rival score is kept with the ship reveal');assert(mcss.includes('.race-line{'),'the race line has a style')}
console.log('model race checks passed');

// The run panel says roughly how many Advance presses are left to ship (8 points a press on average).
{const left=new Function(`${grab(lab,'runPressesLeft')};return runPressesLeft`)();
  assert.deepEqual([0,31,92,99,100].map(left),[13,9,1,1,0]);
  const eta=new Function('runPressesLeft',`${grab(lab,'runEtaHtml')};return runEtaHtml`)(left);
  assert.equal(eta({progress:31}),'<small class="run-eta" data-run-eta="9">About 9 more presses to ship</small>');assert.match(eta({progress:95,incident:'x'}),/Clear the incident, then about 1 more press to ship/);assert.equal(eta({progress:100}),'');
  assert(lab.includes('${runEtaHtml(r)}'),'the run panel shows the estimate');assert(css.includes('.run-progress .run-eta{'),'the estimate has a style')}
console.log('run estimate checks passed');

// The ship reveal names the next model tier to work toward.
{const mom=read('momentum.js');assert(mom.includes('<div class="next-target"><span>NEXT TARGET</span><b>${esc(nextUnlockText())}</b></div>'),'the ship reveal names the next target');assert(read('momentum.css').includes('.next-target{'),'the next target has a style')}

// Helix ships a new model each time its score climbs 5 points; the log says where you stand, once per step.
{const src=['bestModelScore','raceGapText','rivalNews','helixDaysText','raceLineHtml'].map(n=>grab(lab,n)).join('\n');
  const make=(models)=>{const state={day:1,models,feed:[]};let score=52;const api=new Function('state','log','rivalScore',`${src};return {bestModelScore,raceGapText,rivalNews,raceLineHtml}`)(state,m=>state.feed.unshift(m),()=>score);return {state,api,set:v=>{score=v}}};
  const t=make([{score:58},{score:61}]);assert.equal(t.api.bestModelScore(),61);
  assert.equal(t.api.raceGapText(61,52),'9 ahead');assert.equal(t.api.raceGapText(52,52),'level');assert.equal(t.api.raceGapText(50,52),'2 behind');
  t.api.rivalNews();assert.equal(t.state.feed.length,0,'the first check only records where Helix is');assert.deepEqual(t.state.rivalNews,{last:50,count:0});
  t.set(54);t.api.rivalNews();assert.equal(t.state.feed.length,0,'no news until Helix climbs 5 points');
  t.set(56);t.api.rivalNews();assert.equal(t.state.feed[0],'📰 Helix shipped Helix-2 at capability 56. Your best model scores 61, 5 ahead. Helix-3 is about 25 days out.');
  t.api.rivalNews();assert.equal(t.state.feed.length,1,'one news line per step');
  t.set(67);t.api.rivalNews();assert.equal(t.state.feed[0],'📰 Helix shipped Helix-3 at capability 67. Helix has overtaken you: your best model scores 61, 6 behind. Ship 68 or more to retake the lead. Helix-4 is about 19 days out.');assert.equal(t.state.rivalNews.ahead,false);
  t.set(72);t.api.rivalNews();assert.equal(t.state.feed[0],'📰 Helix shipped Helix-4 at capability 72. Your best model scores 61, 11 behind. Helix-5 is about 19 days out.','the overtake is called out once');assert.equal(t.state.rivalNews.last,70);
  assert.match(t.api.raceLineHtml(),/^<p class="race-line" data-race-line>Helix is at 72\. Your best model scores 61, 11 behind\. Helix ships its next model at 75, in about 19 days\.<\/p>$/);
  const u=make([]);assert.equal(u.api.bestModelScore(),0);assert.match(u.api.raceLineHtml(),/Helix is at 52\. Your first model sets your pace\. Helix ships its next model at 55, in about 19 days\./);
  u.api.rivalNews();u.set(55);u.api.rivalNews();assert.match(u.state.feed[0],/Helix-2 at capability 55\. You have not shipped a model yet; launch a run to enter the race\. Helix-3 is about 32 days out\./);
  const w=make([{score:58}]);w.api.rivalNews();w.set(55);w.api.rivalNews();assert.match(w.state.feed[0],/Your best model scores 58, 3 ahead\. Helix is close behind\. Helix-3 is about/,'a narrow lead is flagged');
  w.set(60);w.api.rivalNews();assert.doesNotMatch(w.state.feed[0],/close behind/,'no warning once Helix has passed');
  {const src2=['bestModelScore','raceGapText','rivalNews','helixDaysText'].map(n=>grab(lab,n)).join('\n');let proj=null,score=52;const st={day:1,models:[{score:70}],feed:[]};const api=new Function('state','log','rivalScore','activeRunProjection',`${src2};return {rivalNews}`)(st,m=>st.feed.unshift(m),()=>score,()=>proj);
    api.rivalNews();score=56;proj={name:'NOVA-3',score:58};api.rivalNews();assert.match(st.feed[0],/out\. Your NOVA-3 run projects about 58, enough to pass Helix\.$/,'a run in progress is measured against the new Helix');
    score=61;proj={name:'NOVA-3',score:61};api.rivalNews();assert.match(st.feed[0],/Your NOVA-3 run projects about 61, level with Helix\.$/);
    score=66;proj={name:'NOVA-3',score:62};api.rivalNews();assert.match(st.feed[0],/Your NOVA-3 run projects about 62, 4 short of Helix\.$/);
    score=71;proj=null;api.rivalNews();assert.match(st.feed[0],/out\.$/,'no run, no projection');}
  assert(lab.includes('function activeRunProjection(){const r=state.activeRun;if(!r||typeof projectedScore!=="function"'),'the projection reads the active run');
  assert(lab.includes('state.day+=Math.max(1,Math.round(inc/3));if(weekNumber(state.day)!==wk0)weekClosedNews(wk0);rivalNews();'),'each training press can close the week and bring Helix news');
  assert(lab.includes('Larger runs require infrastructure and research—not just money.</p>${raceLineHtml()}'),'the launch panel shows the race line');
  assert(css.includes('.race-line{'),'the race line has a style')}

// A ship that beats your best model says so in the log.
{assert(lab.includes('function completeRun(){const prevBest=bestModelScore(),'),'the ship remembers your previous best');
  assert(lab.includes('if(prevBest&&m.score>prevBest)log(`⭐ New best model: ${m.name} at capability ${m.score}, up ${m.score-prevBest} on your previous best.`);'),'a new best is logged')}

// The self-play helper presses Advance training until a run ships, an incident opens, or the count runs out.
{const make=(run)=>{const state={day:3,activeRun:run};const presses=[];const advanceRun=()=>{presses.push(1);const r=state.activeRun;r.progress+=10;if(r.progress===30)r.incident='nan';if(r.progress>=100)state.activeRun=null};
    const fn=new Function('state','advanceRun',`${grab(lab,'frontierSelfPlay')};return frontierSelfPlay`)(state,advanceRun);return {state,fn,presses}};
  let t=make({progress:0});assert.deepEqual(t.fn(2),{pressed:2,stopped:null,day:3,progress:20});
  assert.deepEqual(t.fn(10),{pressed:1,stopped:'incident',day:3,progress:30},'an incident stops self-play');
  t=make({progress:80});assert.deepEqual(t.fn(10),{pressed:2,stopped:'shipped',day:3,progress:null});
  t=make(null);assert.deepEqual(t.fn(5),{pressed:0,stopped:'no-run',day:3,progress:null});
  t=make({progress:0});assert.equal(t.fn(500).pressed,3,'self-play stops at the incident however many presses are asked for');assert(grab(lab,'frontierSelfPlay').includes('Math.min(50,'),'self-play caps at 50 presses');assert.equal(make({progress:0}).fn('x').pressed,0);
  assert(lab.includes('window.frontierSelfPlay=frontierSelfPlay;'),'the helper is on window')}
console.log('rival race and self-play checks passed');

// Crossing into a new week closes the old one in the log with its goal count and streak.
{const wg=lab.slice(lab.indexOf('const WEEK_GOALS='),lab.indexOf('\n',lab.indexOf('const WEEK_GOALS=')));
  const make=g=>{const state={weekGoals:g,feed:[]};const fn=new Function('state','log',`${wg}\n${grab(lab,'weekClosedNews')};return weekClosedNews`)(state,m=>state.feed.unshift(m));return {state,fn}};
  let t=make({week:2,done:{ship:true,research:true},streak:0,bonus:false});t.fn(2);assert.equal(t.state.feed[0],"📅 Week 2 closed with 2 of 3 goals. Missed: Make a right incident call. Week 3's goals are up.");
  t=make({week:3,done:{ship:true,incident:true,research:true},streak:2,bonus:true});t.fn(3);assert.equal(t.state.feed[0],"📅 Week 3 closed with all 3 goals. Your streak is 2 weeks. Week 4's goals are up.");
  t=make({week:1,done:{ship:true,incident:true,research:true},streak:1,bonus:true});t.fn(1);assert.match(t.state.feed[0],/Your streak is 1 week\. /);
  t=make({week:5,done:{ship:true},streak:0,bonus:false});t.fn(4);assert.equal(t.state.feed[0],"📅 Week 4 closed with 0 of 3 goals. Week 5's goals are up.",'a week the card never tracked closes at zero');
  t=make(undefined);t.fn(1);assert.match(t.state.feed[0],/Week 1 closed with 0 of 3 goals/);
  assert(lab.includes('before=r.progress,wk0=weekNumber(state.day);'),'the press remembers the week it started in')}
console.log('week close and overtake checks passed');

// A ship that takes you past Helix says so, and later Helix news can call the overtake again.
{assert(lab.includes('if(rv!==null&&prevBest<rv&&m.score>=rv&&state.rivalNews)state.rivalNews.ahead=true;const race=shipRaceText(m.name,m.score,prevBest,rv);if(race)log(race);'),'the ship logs its place in the Helix race');
  const race=new Function(`${grab(lab,'shipRaceText')};return shipRaceText`)();
  assert.equal(race('Atlas-3',64,58,61),'🚀 Atlas-3 passes Helix by 3 at capability 64.');assert.equal(race('Atlas-3',61,58,61),'🚀 Atlas-3 draws level with Helix at capability 61.');
  const earned=new Function(`${grab(lab,'shipEarnedText')};return shipEarnedText`)();assert.equal(earned({reputation:12,research:2,cashM:3.5}),'+12 reputation, +2 insight, +$3.5M.');assert.equal(earned({reputation:4,research:1,cashM:.15}),'+4 reputation, +1 insight, +$150K.','small payouts read in thousands');
  assert(lab.includes('It is now permanent company history. ${shipEarnedText(earned)}'),'the ship line says what it paid');
  assert(lab.includes('if(!state.models.slice(0,-1).some(x=>x.tier===m.tier))log(`🆕 Your first ${m.tier} model shipped. ${new Set(state.models.map(x=>x.tier)).size} of ${MODEL_TIERS.length} sizes shipped.`);'),'the first ship of each tier is called out');
  assert(lab.includes('if(state.models.length>=5&&state.models.length%5===0){const gain='),'every fifth ship is a lineage milestone');
  assert(lab.includes('if(prevBest&&m.score<prevBest)log(`📉 ${m.name} lands ${prevBest-m.score} below your best of ${prevBest}. A breakthrough or a bigger tier lifts the next one.`);'),'a ship below your best says how far short it fell');
  assert(lab.includes('day:state.day,days:Math.max(0,state.day-(Number(r.startedDay)||state.day)),'),'each shipped model records how many days it trained');
  assert(lab.includes('if(prevBest&&Math.floor(m.score/10)>Math.floor(prevBest/10))log(`🎯 ${m.name} is your first model at ${Math.floor(m.score/10)*10} or above. Next mark: ${Math.floor(m.score/10)*10+10}.`);'),'crossing a multiple of ten is a milestone');
  assert(lab.includes('let upRun=0;for(let i=state.models.length-1;i>0&&state.models[i].score>state.models[i-1].score;i--)upRun++;if(upRun>=2)log(`📈 ${upRun+1} better models in a row. Ship one above ${m.score} to extend it.`);'),'three or more better models in a row is called out');
  assert(lab.includes('const gain=m.score-state.models[0].score;log(`🏛 ${state.models.length} models shipped so far.${gain>0?` Up ${gain} on your first, ${state.models[0].name}.`:""}`)'),'the lineage milestone says how far you have come');
  {const days=(models,m)=>{const out=[];const state={models:[...models,m]};const log=x=>out.push(x);new Function('state','m','log',lab.match(/const sameDays=[^;]*;if\(m\.days>0\)log\([^;]*;/)[0])(state,m,log);return out[0]};
  assert.equal(days([],{name:'Atlas-1',tier:'1.3B Dense',days:9,incidents:1}),'⏱ Atlas-1 took 9 days to train.');
  assert.equal(days([{tier:'1.3B Dense',days:9}],{name:'Atlas-2',tier:'1.3B Dense',days:6,incidents:0}),'⏱ Atlas-2 took 6 days to train. Your fastest 1.3B Dense build yet. No incidents on the way.');
  assert.equal(days([{tier:'1.3B Dense',days:9},{tier:'7B Dense',days:3}],{name:'Atlas-3',tier:'7B Dense',days:12,incidents:2}),'⏱ Atlas-3 took 12 days to train. 2 incidents on the way.','a slower build of a size is not called fastest, and a rough run counts its incidents');
  assert.equal(days([],{name:'Atlas-4',tier:'350M Dense',days:1,incidents:0}),'⏱ Atlas-4 took 1 day to train. No incidents on the way.');
  assert.equal(days([],{name:'Atlas-5',tier:'350M Dense',days:0,incidents:0}),undefined,'a same-day ship skips the line');}
  assert.equal(race('Atlas-2',55,50,61),'🎯 Helix still leads at 61. Your next model needs 62 to pass it.','a ship that still trails names the score that passes Helix');
  assert.equal(race('Atlas-4',70,66,61),'🛡 Your lead over Helix grows to 9.','a new best while ahead says how big the lead is');assert.equal(race('Atlas-5',64,66,61),'','no race line for a ship that is not a new best while ahead');assert.equal(race('Atlas-1',40,0,null),'','no race line before Helix exists')}
console.log('pass Helix check passed');

// The goals card keeps your best streak and shows it once the current streak falls below it.
{const src=['weekNumber','weekGoals','markWeekGoal','weekGoalsHtml'].map(n=>grab(lab,n)).join('\n');const wg=lab.slice(lab.indexOf('const WEEK_GOALS='),lab.indexOf('\n',lab.indexOf('const WEEK_GOALS=')));
  const state={day:1,research:0,feed:[]};const api=new Function('state','log','esc',`${wg}\n${src};return {weekGoals,markWeekGoal,weekGoalsHtml}`)(state,m=>state.feed.unshift(m),esc);
  const all=()=>['ship','incident','research'].forEach(api.markWeekGoal);
  all();state.day=8;all();assert.equal(state.weekGoals.best,2);assert.doesNotMatch(api.weekGoalsHtml(),/ · best/,'no best tag while the streak is the best');
  state.day=22;api.weekGoals();assert.equal(state.weekGoals.streak,0);assert.equal(state.weekGoals.best,2,'a broken streak keeps the best');
  assert.match(api.weekGoalsHtml(),/<span>7 days left · best 2<\/span>/);
  all();assert.match(api.weekGoalsHtml(),/All done · next week in 7 days · 1-week streak · best 2/)}
console.log('best streak checks passed');

// Launchable tier cards say what capability the model would ship at today and how that compares with Helix.
{const src=['projectedScore','shipVsHelix','tierShipHtml'].map(n=>grab(lab,n)).join('\n');
  const make=(tech,rival)=>new Function('state','rivalScore',`${src};return {projectedScore,tierShipHtml}`)({tech},rival==null?undefined:()=>rival);
  const a=make([],48);assert.equal(a.projectedScore({paramsB:0.35}),44);assert.equal(a.projectedScore({paramsB:1.3}),49);
  assert.equal(a.tierShipHtml({paramsB:1.3}),'<strong class="tier-ship" data-tier-ship="49">Ships at about 49, ahead of Helix</strong>');
  assert.match(a.tierShipHtml({paramsB:0.35}),/Ships at about 44, behind Helix/);
  assert.match(make(['flash','fsdp'],47).tierShipHtml({paramsB:0.35}),/Ships at about 47, level with Helix/);
  assert.equal(make([],null).tierShipHtml({paramsB:1.3}),'<strong class="tier-ship" data-tier-ship="49">Ships at about 49</strong>');
  assert(lab.includes('score:projectedScore(t),'),'a shipped model scores with the same formula the cards show');
  assert(lab.includes('${ok?tierShipHtml(t):""}'),'only launchable cards show the projection');
  assert(/\.tier \.tier-ship\{[^}]*font-size:12px/.test(css),'the projection reads at 12px')}
console.log('tier projection checks passed');

// The run panel says what the running model would ship at, the lineage shows each model's gain, and research names its ship bonus.
{const src=['projectedScore','shipVsHelix','runShipHtml','scoreDeltaText'].map(n=>grab(lab,n)).join('\n');
  const api=new Function('state','rivalScore','MODEL_TIERS','esc',`${src};return {runShipHtml,scoreDeltaText}`)({tech:['flash']},()=>48,[{id:'s',paramsB:1.3}],x=>String(x));
  assert.equal(api.runShipHtml({tier:'s',name:'NOVA-2'}),'<small class="run-ship" data-run-ship="50">NOVA-2 ships at about 50, ahead of Helix</small>');
  assert.equal(api.runShipHtml({tier:'missing',name:'X'}),'');
  const behind=new Function('state','rivalScore','MODEL_TIERS','esc',`${src};return runShipHtml`)({tech:[]},()=>60,[{id:'s',paramsB:1.3}],x=>String(x));
  assert(behind({tier:'s',name:'NOVA-2'}).startsWith('<small class="run-ship behind"'),'a run that would ship behind Helix is marked behind');
  assert(/\.run-progress \.run-ship\.behind\{color:#f5c56b\}/.test(css),'a run behind Helix reads in amber');
  assert.deepEqual([3,-2,0].map(api.scoreDeltaText),[' (+3)',' (−2)',' (±0)']);
  assert(lab.includes('${runEtaHtml(r)}${runShipHtml(r)}</div>'),'the run panel shows the ship projection under the estimate');
  assert(lab.includes('steps · score ${m.score}${i?scoreDeltaText(m.score-(Number(state.models[i-1].score)||0)):""}</small>'),'later lineage nodes show their gain');
  assert(lab.includes('Every later model ships about 1.5 capability higher.'),'a breakthrough names its ship bonus');
  assert(lab.includes('const opened=MODEL_TIERS.filter(t=>t.minInfra===state.infra).map(t=>t.name);log(`🏗️ Expanded to ${infraName()}, with ${Math.round(state.infra*4)} more engineers.${opened.length?` This opens the ${opened.join(" and ")} tier.`:""}`);'),'an expansion names the model tier it opens');
  assert(lab.includes('const incNow=INCIDENTS.find(i=>i.id===r.incident);log(`🔴 ${r.name}: engineering incident requires intervention.${incNow?` ${incNow.title}.`:""}`)'),'an incident alert names the incident');
  assert(lab.includes('log(`Infrastructure expansion requires ${money(cost)}. You have ${money(state.cashM)}.`)'),'a short expansion says how much cash you have');
  assert(lab.includes('log(`${ok?"✅":"⚠️"} ${inc.title}: ${c[2]}${ok?" +1 research insight, +2 reputation.":state.activeRun?" One day lost, and the run slips 2%.":" One day lost."}`)'),'a right incident call says it paid an insight');
  assert(lab.includes('const pool=INCIDENTS.filter(i=>r==="Full-Stack Frontier Engineer"||i.role===r||i.id==="nan").length;log(`Role switched to ${r}. ${pool} incident type${pool===1?"":"s"} can come up in this role.`)'),'a role switch says how many incident types it brings');
  assert(lab.includes('below your best of ${prevBest}. A breakthrough or a bigger tier lifts the next one.`)'),'a weaker model says how to lift the next one');
  assert(lab.includes('log(`Prerequisite research is incomplete.${miss.length?` Research ${miss.join(" and ")} first.`:""}`)'),'a locked research names what to research first');
  assert(lab.includes('log(`🆕 Your first ${m.tier} model shipped. ${new Set(state.models.map(x=>x.tier)).size} of ${MODEL_TIERS.length} sizes shipped.`)'),'a first model of a size counts the sizes shipped');
  assert(lab.includes('log(`Finish the active run first: ${state.activeRun.name} is ${Math.round(state.activeRun.progress)}% done.`)'),'a blocked launch says how far the active run is');
  assert(lab.includes('state.activeRun?" One day lost, and the run slips 2%.":" One day lost."'),'a wrong incident call says what it cost');
  assert(lab.includes('Every later model ships about 1.5 capability higher. ${state.tech.length} of ${TECH_TREE.length} researched.'),'a breakthrough counts how much of the tree is done');
  assert(lab.includes('log(`Need ${t.cost} research insight; you have ${state.research}. Shipped models and resolved incidents earn more.`)'),'a research you cannot afford says how much insight you have and how to earn more');
  {const ml=fs.readFileSync('model-lab.js','utf8'),ea=fs.readFileSync('engineering-artifacts.js','utf8');assert(read('family-forks.js').includes("${verdict==='block'?' Raise its compatibility to 55% or more first.':' Run a canary next.'}`)")&&read('family-forks.js').includes("${result==='pass'?' It is ready to promote.':' Roll it back or try another canary.'}`)"));
assert(read('architecture-migrations.js').includes("It takes ${def.days} day${def.days===1?'':'s'} and costs $${def.cashM.toFixed(1)}M.`)")&&read('family-forks.js').includes('from ${familyRootName(sourceFamilyId)}. Run an architecture review next.`)'));
assert(read('architecture-migrations.js').includes('log(`Migration requires $${def.cashM.toFixed(1)}M. You have $${(state.cashM||0).toFixed(1)}M.`)')&&read('family-forks.js').includes('log(`Canary requires $${cost.toFixed(2)}M. You have $${(state.cashM||0).toFixed(2)}M.`)'));
assert(ml.includes('planned for ${m.name}: ${e.title}. It measures ${e.metric}.`)')&&fs.readFileSync(new URL('../npc-team.js',import.meta.url),'utf8').includes("log(`💡 You approved ${e.name}'s ${idea.title} proposal. Their respect rises to ${e.respect}.`)")&&ml.includes("+1 research insight, and the finding joins ${m.name}'s discoveries.")&&ea.includes("{D:[58,'C'],C:[70,'B'],B:[82,'A'],A:[92,'S']}[grade]"),'adopted experiments and graded artifacts say what they earned and what is next');}
  {const cr=fs.readFileSync('career.js','utf8'),pm=fs.readFileSync('postmortems.js','utf8');assert(cr.includes('promoted from ${old} to ${p.next}. Respect and autonomy +5.`)')&&pm.includes("${e?` ${e.name}'s workload drops by 3.`:''}"),'promotions and finished corrective actions say what changed');}
  {const ws=fs.readFileSync('workstation.js','utf8');assert(ws.includes('to run ${spec.title}. You have ${Math.floor(state.compute||0)}. A funding round adds compute.`)'),'a tool you cannot afford says your compute');}
  {const hire=fs.readFileSync('hiring.js','utf8');assert(hire.includes('into ${c.team}, which now has ${n} ${n===1?"person":"people"}.')&&hire.includes(' ${e.orgTeam} is down to ${lt.memberIds.length}.'),'hires and departures say the team size after the change');}
  assert(lab.includes('You are short ${sh.join(" and ")}.') && lab.includes('`${money(t.costM-state.cashM)} of cash`'),'a run you cannot afford names exactly what you are short of');
  assert(/\.run-progress \.run-ship\{[^}]*font-size:12px/.test(css),'the run projection reads at 12px')}
console.log('run projection and lineage checks passed');
{const api=new Function(`${grab(lab,'bestModelIndex')};return bestModelIndex`)();
  assert.equal(api([{score:44}]),-1,'one model needs no best badge');
  assert.equal(api([{score:44},{score:51},{score:49}]),1,'the highest score is the best model');
  assert.equal(api([{score:50},{score:50}]),0,'a tie keeps the earlier model');
  assert(lab.includes('${i===best?\'<em class="model-best">Best</em>\':""}'),'the best model is badged in the lineage');
  assert(/\.model-node \.model-best\{[^}]*font-size:12px/.test(css),'the best badge reads at 12px')}
console.log('best model badge checks passed');
{const api=new Function(`${grab(lab,'lineageSumText')};return lineageSumText`)();
  assert.equal(api([{score:44}],50),'','one model needs no summary');
  assert.equal(api([{score:44},{score:51}],48),'2 models shipped · best 51 · 3 ahead of Helix','a lead over Helix is counted');
  assert.equal(api([{score:44},{score:51},{score:49}],55),'3 models shipped · best 51 · Helix leads by 4','a Helix lead is counted');
  assert.equal(api([{score:44},{score:50}],50),'2 models shipped · best 50 · level with Helix','a tie with Helix says level');
  assert.equal(api([{score:44},{score:50}],NaN),'2 models shipped · best 50','no rival score leaves Helix out');
  assert(lab.includes('<p class="lineage-sum" data-lineage-sum>${esc(sum)}</p>'),'the summary sits above the lineage');
  assert(/\.lineage-sum\{[^}]*font-size:12px/.test(css),'the lineage summary reads at 12px')}
console.log('lineage summary checks passed');
{const api=new Function(`${grab(lab,'helixDaysText')};return helixDaysText`)();
  assert.equal(api(72,75),'19 days','three points at 0.16 a day is about 19 days');
  assert.equal(api(74,75),'7 days','one point is about 7 days');
  assert.equal(api(75,75),'1 day','a due ship says 1 day');
  assert(/\.wg-urgent\{[^}]*color:#f5c56b/.test(css),'the last-day line stands out')}
console.log('helix eta and last-day checks passed');
{const api=new Function('state',`${grab(lab,'callStreakHtml')};return callStreakHtml`);
  assert.equal(api({})(),'','no streak line before a best streak of two');
  assert.equal(api({callStreak:1,callStreakBest:1})(),'','one right call is not a streak');
  assert.equal(api({callStreak:3,callStreakBest:3})(),'<small class="run-streak" data-run-streak="3">Right calls in a row: 3 · best 3</small>');
  assert.equal(api({callStreak:0,callStreakBest:4})(),'<small class="run-streak" data-run-streak="0">Right calls in a row: 0 · best 4</small>','the best streak stays in view after a costly call');
  assert(lab.includes('${runShipHtml(r)}</div>${callStreakHtml()}<div class="telemetry-grid">'),'the run panel shows the call streak under the projection');
  assert(/\.run-streak\{[^}]*font-size:12px/.test(css),'the streak line reads at 12px')}
assert.match(read('family-forks.js'), /Family fork requires \$\$\{cost\.toFixed\(2\)\}M\. You have \$\$\{\(state\.cashM\|\|0\)\.toFixed\(2\)\}M\./, 'fork cost line says how much cash you have');
assert.match(read('workstation.js'), /did not address the dominant cause\. It cost a day\. Check the evidence and try another action\./, 'rejected action says what it cost and what to do next');
assert.match(read('command-adapters.js'), /Code Lab: new rank, \$\{rank1\.label\}\.\$\{\(\(\)=>\{try\{const ids=Object\.keys\(codeScenarios\(\)\),n=codeRankNext\(/, 'rank-up line names the fixes to the next rank');
assert.match(read('architecture-migrations.js'), /Architecture migration requires \$\$\{c\.cashM\.toFixed\(2\)\}M\. You have \$\$\{\(state\.cashM\|\|0\)\.toFixed\(2\)\}M\./, 'architecture migration cost line says how much cash you have');
assert(read('code-lab.js').includes("far=Math.abs(m.getBoundingClientRect().top)>2*(window.innerHeight||800);m.scrollIntoView({block:'start',behavior:calm||far?'auto':'smooth'})"), 'a bug picked from far down the list jumps straight to its brief');
assert.match(read('architecture-migrations.js'), /Migration \$\{p\.title\}: \$\{p\.daysRemaining\} day\$\{p\.daysRemaining===1\?'':'s'\} left\./, 'migration progress spells out the days left');
assert.match(read('family-forks.js'), /Rolled back \$\{fork\.id\}\. The source family stays primary, and you can fork it again\./, 'rollback line says what you can do next');
assert.match(read('game.js'), /A focused lab costs \$100 and you have \$\$\{Math\.max\(0,Math\.floor\(state\.cash\)\)\}\. Complete a project first\./, 'study without budget says the cost and what you have');
assert.match(read('family-forks.js'), /Architecture review blocks this canary\. Raise the fork’s compatibility to 55% or more, then review it again\./, 'blocked canary says how to unblock it');
assert(read('command-adapters.js').includes("+1 research insight. ${Object.keys(c.domainDone).length} topic${Object.keys(c.domainDone).length===1?'':'s'} complete so far."), 'topic completion says how many topics are done');
assert(read('workstation.js').includes('You have ${Math.floor(state.compute||0)}. A funding round adds compute.'), 'a tool you cannot afford says where compute comes from');
assert(read('tech-debt.js').includes("engineering day${engineeringDays===1?'':'s'}${cashM>0&&typeof state.money==='number'?` and $${cashM.toFixed(2)}M`:''}).`"), 'retiring debt names the cash it cost');
assert(read('tech-debt.js').includes('Accepted risk: ${item.title}. Press Reconsider to put it back on the pay-down list.'), 'accepting a risk says how to undo it');
assert(read('command-adapters.js').includes('clean fixes in a row. +1 research insight. Three more clean fixes earn the next one.'), 'a clean-streak bonus says when the next one comes');
assert(read('career.js').includes('took on a stretch assignment: ${assignment.title}. Autonomy +4, workload +8.'), 'a stretch assignment says what it changed');
assert(read('career.js').includes('mentored ${mentee.name}: +${xp} ${domain} experience.'), 'a mentoring session says what the mentee gained');
assert(read('tech-debt.js').includes('${item.title} is back on the pay-down list.'), 'reconsidering a risk confirms it is back on the list');
assert(read('career.js').includes('is now mentoring ${mentee.name}. Run a mentoring session to pass on experience.'), 'starting mentoring says what to do next');
assert(read('career.js').includes('took ownership: autonomy +10, trust +3.'), 'a career choice says what it changed');
assert(read('org-management.js').includes("pay is now $${e.compK}K, ${mode==='top'?'the top of':'market rate for'} their band."), 'a pay change says the new pay');
assert(read('slo-reliability.js').includes("paging fatigue down by up to ${Math.round(days*6)} points per engineer."), 'resting on-call says how much fatigue went down');
assert(read('workforce-planning.js').includes("skill${role.skills.length===1?'':'s'} up, workload +5."), 'cross-training says what it changed');
assert(read('project-portfolio.js').includes('is off the project and free for other work.'), 'taking someone off a project says they are free');
assert(read('slo-reliability.js').includes('starts a fresh error-budget window: 100% left.'), 'resetting an error budget says so');
assert(read('workforce-planning.js').includes('more autonomy and closer to promotion.'), 'an internal move says what it changed');
assert(read('maintenance-economics.js').includes('now owns upkeep for the ${familyRootName(familyId)} family.'), 'naming an upkeep owner says so');
assert(read('hiring.js').includes("now manages ${teamName}: ${team.memberIds?.length||0} report"), 'naming a manager says how many reports');
assert(read('program-learning.js').includes('program maturity now ${Math.round(state.programLearning.programMaturity*100)}%.'), 'coaching a program owner says what changed');
assert(read('workforce-planning.js').includes('easing its span of control.'), 'resolving span debt names the new manager');
assert(read('slo-reliability.js').includes('minutes of downtime allowed per 30 days.'), 'setting an SLO says the downtime it allows');
assert(read('slo-reliability.js').includes('now pages on the ${ESCALATION_PRESETS[policy].name.toLowerCase()} policy.'), 'changing escalation says what it does');
assert(read('policy-regulatory.js').includes('Its compliance load is gone, and so is its market.'), 'leaving a market says what it changes');
assert(read('portfolio-strategy.js').includes('initiatives count most.'), 'a new strategy theme says what it favours');
assert(read('governance-board.js').includes('Fiduciary priority is the mission'), 'a fiduciary priority says what it changes');
assert(read('employee-talent-memory.js').includes('Retention program funded for'), 'funding retention says what it buys');
assert(read('employee-talent-memory.js').includes('Knowledge systems funded for'), 'funding knowledge systems says what it bought');
assert(read('employee-talent-memory.js').includes('Alumni outreach for'), 'alumni outreach says what it bought');
assert(read('ecosystem-strategy.js').includes('Formed the ${a.name}'), 'forming an alliance says what it bought');
assert(read('quarterly-board.js').includes('Quarter plan set:'), 'a quarter plan says where the money goes');
assert(read('ecosystem-strategy.js').includes('standard for $${cost/1e6}M'), 'contesting a standard says what it bought');
assert(read('policy-regulatory.js').includes('Access policy is now'), 'an access policy says what it changes');
assert(read('ecosystem-strategy.js').includes('Platform is now a'), 'choosing platform openness says what it changes');
assert(read('executive-politics.js').includes('as successor: readiness is now'), 'naming a successor says how ready they are');
assert(read('executive-politics.js').includes('are now allies: both gain loyalty'), 'an executive alliance says what it changes');
assert(read('executive-politics.js').includes('are now rivals: both are likelier to leave'), 'an executive rivalry says what it costs');
assert(read('executive-politics.js').includes('loyalty is now ${Math.round(e.loyalty*100)}%, retention'), 'an executive action says where loyalty and retention stand');
assert(read('executive-politics.js').includes('is now CEO: board confidence is'), 'a leadership transition names the new CEO and the board mood');
assert(read('executive-politics.js').includes('has left: board confidence and leadership trust both fall'), 'a retention check says whether the executive stayed or left');
assert(read('maintenance-economics.js').includes('Upkeep budget for'), 'setting an upkeep budget names the family and the new amount');
assert(read('quarterly-board.js').includes('Quarter forecast set:'), 'setting a quarter forecast repeats the numbers back');
assert(read('program-management.js').includes('is planned for day'), 'a new launch train says when it is due and what to do next');
assert(read('operations-ownership.js').includes('primary on-call'), 'an on-call change names who now holds the role');
assert(/save\(\);render\(\);codeShowJob\(\)\}/.test(read('code-lab.js'))&&read('code-lab.js').includes("prefers-reduced-motion: reduce)')?.matches;j.scrollIntoView"), 'a launched job scrolls into view and respects reduced motion');
assert(read('portfolio-strategy.js').includes('from the portfolio budget.'), 'funding an initiative names its cost and people');
assert(read('portfolio-strategy.js').includes('its people and budget are free again'), 'a kill, continue or pivot decision is logged');
assert(read('project-portfolio.js').includes('Started ${t.name} (${id}): due in ${t.days} days.'), 'a new portfolio project is logged with its due date');
assert(read('quarterly-board.js').includes('against the rival launch'), 'a response to a rival launch is logged');
assert(read('public-communications.js').includes('Answered the news cycle openly'), 'a news-cycle response is logged');
assert(read('governance-board.js').includes('Board vote on ${m.name}'), 'a board vote names its outcome and tally');
assert(read('program-management.js').includes('${a.name} on ${t.name||trainId}'), 'a launch-train recovery action is logged');
assert(read('policy-regulatory.js').includes('Applied for export licenses'), 'an export-control response is logged');
assert(read('macro-restructuring.js').includes('valuation now $${state.quarterly.valuationM.toFixed(1)}M'), 'a macro shock is logged');
assert(read('macro-restructuring.js').includes('of founder shares in a secondary'), 'a secondary sale is logged');
assert(read('macro-restructuring.js').includes('Signed the ${t.name}'), 'a signed term sheet is logged');
assert(read('macro-restructuring.js').includes('to acquire the company.'), 'an acquisition offer is logged');
assert(read('macro-restructuring.js').includes('Restructured: debt cut from'), 'a restructuring is logged');
assert(read('macro-restructuring.js').includes('the company is acquired for'), 'an accepted acquisition is logged');
assert(read('program-learning.js').includes("now owns ${t.name||trainId}"), 'a program owner assignment is logged');
assert(read('program-management.js').includes('% readiness.`'), 'a launch-train launch is logged');
assert(read('policy-regulatory.js').includes('regulators: relationship now'), 'a jurisdiction action is logged');
assert(read('debt-consequences.js').includes('Withdrew the accepted technical-debt risk'), 'withdrawing accepted debt risk is logged');
// Lab honors are one-time goals the player claims; claiming pays insight and reputation once.
{const mom=read('momentum.js'),mcss=read('momentum.css');const list=mom.slice(mom.indexOf('const LAB_HONORS=['),mom.indexOf('\n];',mom.indexOf('const LAB_HONORS=['))+3);
  const src=['ensureHonors','honorStat','honorStatus','claimHonor','honorRow','honorsPanel','honorOverlay'].map(n=>grab(mom,n)).join('\n');
  const make=()=>{const state={day:4,research:0,reputation:0,models:[],tech:[],infra:1,employees:5,codeLab:{rewarded:{}},weekGoals:{best:0,streak:0},feed:[],momentum:{milestones:[]}};let renders=0;
    const api=new Function('state','log','esc','save','render','ensureMomentum','addMilestone',`${list}\n${src};return {LAB_HONORS,honorStatus,claimHonor,honorsPanel,honorOverlay}`)(state,m=>state.feed.unshift(m),esc,()=>{},()=>{renders++},()=>{},(t,x)=>state.momentum.milestones.unshift({t,x}));return {state,api,renders:()=>renders}};
  const t=make();assert.equal(t.api.LAB_HONORS.length,35,'thirty-five honors');assert.equal(new Set(t.api.LAB_HONORS.map(h=>h.id)).size,35,'honor ids are unique');assert.equal(t.api.LAB_HONORS.find(h=>h.id==='program').need,(lab.match(/TECH_TREE=\[(.*?)\];/)[1].match(/\{id:/g)||[]).length,'the research honor asks for the whole tree, no more');
  let html=t.api.honorsPanel();assert.match(html,/data-honors="0" data-honors-ready="0"/);assert.match(html,/<h3>Next honors<\/h3>/);assert.match(html,/0\/35/);assert.doesNotMatch(html,/data-testid="claim-honor"/,'nothing to claim on a new run');assert.match(html.split('<ul class="honor-list">')[1].split('</li>')[0],/First light/,'a new lab sees shipping its first model as the first honor');
  t.api.claimHonor('first-model');assert.equal(t.state.research,0,'an unearned honor cannot be claimed');assert.equal(t.state.feed.length,0);
  t.state.models.push({score:50});html=t.api.honorsPanel();assert.match(html,/data-honors-ready="1"/);assert.match(html,/<h3>1 honor to claim<\/h3>/);assert.match(html,/onclick="claimHonor\('first-model'\)">Claim \+2<\/button>/);
  t.api.claimHonor('first-model');assert.equal(t.state.research,2);assert.equal(t.state.reputation,2);assert.match(t.state.feed[0],/^🏅 Honor claimed: First light\. \+2 research insight, \+2 reputation\. 1 of 35 honors\.$/);
  assert.deepEqual(t.state.momentum.overlay,{kind:'honor',name:'First light',goal:'Ship your first model',insight:2,rep:2,done:1,total:35});assert.match(t.api.honorOverlay(t.state.momentum.overlay),/LAB HONOR · 1 OF 35/);
  t.api.claimHonor('first-model');assert.equal(t.state.research,2,'an honor pays once');assert.equal(t.state.feed.length,1);
  html=t.api.honorsPanel();assert.match(html,/data-honors="1" data-honors-ready="0"/);assert.match(html,/1\/35/);assert.match(html,/Ship your first model · claimed/);
  for(let i=0;i<10;i++)t.state.codeLab.rewarded['b'+i]=1;t.state.tech.push('a','b','c');html=t.api.honorsPanel();assert.match(html,/<h3>2 honors to claim<\/h3>/,'bugs and research honors are ready together');
  t.state.models.push({score:40,rival:52},{score:61,rival:55});assert.equal(t.api.honorStatus(t.api.LAB_HONORS.find(h=>h.id==='overtake')).ready,true,'beating Helix with a shipped model earns Overtake Helix');
  const u=make();u.state.models.push({score:40,rival:52});assert.equal(u.api.honorStatus(u.api.LAB_HONORS.find(h=>h.id==='overtake')).ready,false,'a model behind Helix does not');
  u.state.employees=5;u.state.npcEmployees=Array(50).fill({});assert.equal(u.api.honorStatus(u.api.LAB_HONORS.find(h=>h.id==='fifty')).have,50,'the team honor counts people as the header does');
  u.state.weekGoals.best=2;assert.equal(u.api.honorStatus(u.api.LAB_HONORS.find(h=>h.id==='steady')).ready,true,'two full weeks running earn Steady weeks');
  u.state.seasonsWon=2;assert.equal(u.api.honorStatus(u.api.LAB_HONORS.find(h=>h.id==='seasons')).ready,true,'two met season goals earn Season champion');u.state.cheapWeeks=[1,4];assert.equal(u.api.honorStatus(u.api.LAB_HONORS.find(h=>h.id==='bargain')).have,2);u.state.cheapWeeks.push(12);assert.equal(u.api.honorStatus(u.api.LAB_HONORS.find(h=>h.id==='bargain')).ready,true,'buying in three cheap weeks earns Bargain hunter');
  assert(mom.includes("models.insertAdjacentHTML('beforeend',honorsPanel())"),'the honors sit inside the model lineage card, under the models');assert(/if\(Number\.isFinite\(state\.momentum\.overlay\.rival\)\)m\.rival=state\.momentum\.overlay\.rival;/.test(mom),'a shipped model keeps the Helix score it shipped against');
  assert(mcss.includes('.honors .honor.ready{'),'a ready honor is highlighted');assert(/\.honors \.honor-claim\{min-height:40px/.test(mcss),'the claim button is a comfortable tap target')}
// A run offers one optional business decision at its halfway mark; it never blocks the run.
{const mom=read('momentum.js'),mcss=read('momentum.css');const block=mom.slice(mom.indexOf('const RUN_DILEMMAS=['),mom.indexOf('const dilemmaRender=render;'));
  const make=(cash=2)=>{const state={day:5,cashM:cash,reputation:0,research:0,employees:5,rivalBoost:0,feed:[],activeRun:{name:'NOVA-2',progress:44,loss:2}};let steps=[4];const base=()=>{state.activeRun.progress+=steps.shift()??4};
    const api=new Function('state','log','esc','save','render','advanceRun',`${block};return {RUN_DILEMMAS,runDilemmaHtml,answerRunDilemma,advance:advanceRun}`)(state,m=>state.feed.unshift(m),esc,()=>{},()=>{},base);return {state,api,setSteps:x=>{steps=x}}};
  const t=make();t.setSteps([4]);t.api.advance();assert.equal(t.state.activeRun.progress,48);assert.equal(t.state.activeRun.dilemma,undefined,'no decision before halfway');
  t.setSteps([4]);t.api.advance();const r=t.state.activeRun;assert.equal(r.dilemma,'gpus','the first run offers the spot GPUs');assert.equal(t.state.dilemmaCount,1);assert.match(t.state.feed[0],/^🧩 NOVA-2 is halfway: a decision is waiting in training operations\.$/);
  assert.match(t.api.runDilemmaHtml(r),/data-run-dilemma="gpus"[\s\S]*MID-RUN DECISION[\s\S]*Spare GPUs on the spot market[\s\S]*onclick="answerRunDilemma\('rent'\)"><b>Rent them for \$0\.30M<\/b><small>run \+6%<\/small>/);
  t.setSteps([4]);t.api.advance();assert.equal(r.progress,56,'the run keeps advancing while the decision waits');assert.equal(r.dilemma,'gpus');
  t.api.answerRunDilemma('nope');assert.equal(r.dilemma,'gpus','an unknown option does nothing');
  t.api.answerRunDilemma('rent');assert.equal(r.progress,62);assert.equal(+t.state.cashM.toFixed(2),1.7);assert.equal(r.dilemma,null);assert.equal(r.dilemmaDone,'gpus');assert.match(t.state.feed[0],/^🧩 NOVA-2 mid-run decision: rented spare GPUs for \$0\.30M, and the run jumps ahead\.$/);
  t.api.answerRunDilemma('rent');assert.equal(+t.state.cashM.toFixed(2),1.7,'a decision is answered once');assert.equal(t.api.runDilemmaHtml(r),'');
  const p=make(.1);p.state.activeRun.progress=46;p.api.advance();assert.equal(p.state.activeRun.dilemma,'gpus');assert.match(p.api.runDilemmaHtml(p.state.activeRun),/onclick="answerRunDilemma\('rent'\)" disabled>[\s\S]*Not enough cash/,'a choice the lab cannot afford is disabled');p.api.answerRunDilemma('rent');assert.equal(p.state.activeRun.progress,50,'and cannot be taken');
  p.api.answerRunDilemma('pass');assert.match(p.state.feed[0],/passed on the offer\.$/);
  const q=make();q.state.dilemmaCount=1;q.state.activeRun.progress=46;q.api.advance();assert.equal(q.state.activeRun.dilemma,'publish','decisions rotate run to run');q.api.answerRunDilemma('publish');assert.equal(q.state.reputation,4);assert.equal(q.state.rivalBoost,1,'publishing helps Helix too');
  const k=make();k.state.dilemmaCount=2;k.state.activeRun.progress=46;k.api.advance();k.api.answerRunDilemma('recheck');assert.deepEqual([k.state.day,k.state.research,k.state.reputation],[6,1,1]);
  const h=make();h.state.dilemmaCount=3;h.state.activeRun.progress=67;h.state.activeRun.dilemma='recheck';h.api.answerRunDilemma('train');assert.equal(h.state.activeRun.progress,69,'a jump never skips the 70% checkpoint call');
  assert(mom.includes("host.insertAdjacentHTML('afterend',runDilemmaHtml(r))"),'the decision sits under the run progress bar');assert(/\.run-dilemma \.rd-opts button\{min-height:48px/.test(mcss),'decision buttons are large tap targets')}
// Each shipped model asks for a launch strategy, and each strategy pays a different resource once.
{const mom=read('momentum.js'),mcss=read('momentum.css');const list=mom.slice(mom.indexOf('const LAUNCH_PLANS='),mom.indexOf('\n',mom.indexOf('const LAUNCH_PLANS=')));const src=['launchPlanReward','launchPlanHtml','chooseLaunchPlan'].map(n=>grab(mom,n)).join('\n');
  const make=c=>{const state={cashM:1,reputation:0,research:0,rivalBoost:0,feed:[],launchChoice:c};const money=n=>`$${Number(n).toFixed(2)}M`;return {state,api:new Function('state','log','esc','money','save','render',`${list}\n${src};return {launchPlanReward,launchPlanHtml,chooseLaunchPlan}`)(state,m=>state.feed.unshift(m),esc,money,()=>{},()=>{})}};
  const t=make({model:'NOVA-2',rep:9,costM:1.8});const html=t.api.launchPlanHtml();assert.match(html,/data-launch-plan="NOVA-2"[\s\S]*How does NOVA-2 go out\?/);
  assert.match(html,/Open the weights<\/b><small>\+5 reputation · Helix learns from it/);assert.match(html,/Sell API access<\/b><small>\+\$0\.90M cash/);assert.match(html,/Research preview<\/b><small>\+2 research insight/);
  t.api.chooseLaunchPlan('nope');assert.ok(t.state.launchChoice,'an unknown plan does nothing');
  t.api.chooseLaunchPlan('api');assert.equal(t.state.cashM,1.9);assert.equal(t.state.launchChoice,null);assert.deepEqual(t.state.launchPlans,{api:1});assert.match(t.state.feed[0],/^💳 NOVA-2 launched as a paid API: \+\$0\.90M cash\.$/);
  t.api.chooseLaunchPlan('open');assert.equal(t.state.reputation,0,'a launch is chosen once');assert.equal(t.api.launchPlanHtml(),'');
  const o=make({model:'NOVA-1',rep:2,costM:.2});o.api.chooseLaunchPlan('open');assert.equal(o.state.reputation,2);assert.equal(o.state.rivalBoost,1,'open weights help Helix');assert.match(o.state.feed[0],/open weights: \+2 reputation/);
  const p=make({model:'NOVA-1',rep:2,costM:.2});assert.deepEqual(p.api.launchPlanReward(p.state.launchChoice,'api'),{cashM:.15},'an API launch pays at least $0.15M');p.api.chooseLaunchPlan('preview');assert.equal(p.state.research,1);
  assert(mom.includes("state.launchChoice={model:m.name,rep:t?t.rep:2,costM:t?t.costM:.2}"),'shipping a model opens its launch choice');assert(mom.includes("host.insertAdjacentHTML('afterend',launchPlanHtml())"),'the launch choice sits under the week goals');assert(/\.launch-plan \.lp-opts button\{min-height:52px/.test(mcss),'launch buttons are large tap targets')}
assert(read('critical-path.js').includes('milestone: progress now'), 'completing a milestone is logged');
assert(read('public-communications.js').includes('Prepared testimony for'), 'preparing testimony is logged');
// Batch 122: eight mid-run decisions, a failing node that can crash later, launch badges in the lineage and honors for the new systems.
{const mom=read('momentum.js'),mcss=read('momentum.css');const block=mom.slice(mom.indexOf('const RUN_DILEMMAS=['),mom.indexOf('const dilemmaRender=render;'));
  const make=(id,progress=60)=>{const state={day:5,cashM:2,reputation:0,research:0,employees:5,feed:[],dilemmasAnswered:0,activeRun:{name:'NOVA-3',progress,dilemma:id}};let steps=[];const base=()=>{state.activeRun.progress+=steps.shift()??4};
    const api=new Function('state','log','esc','save','render','advanceRun',`${block};return {RUN_DILEMMAS,runDilemmaHtml,answerRunDilemma,advance:advanceRun}`)(state,m=>state.feed.unshift(m),esc,()=>{},()=>{},base);return {state,api,steps:x=>{steps=x}}};
  const t=make('node');assert.equal(t.api.RUN_DILEMMAS.length,8,'eight decisions rotate');assert.equal(new Set(t.api.RUN_DILEMMAS.map(d=>d.id)).size,8);
  t.api.answerRunDilemma('ride');const r=t.state.activeRun;assert.equal(r.progress,62);assert.equal(r.riskyNode,true);assert.equal(t.state.dilemmasAnswered,1,'answers are counted');
  t.steps([10]);t.api.advance();assert.equal(r.progress,72,'no crash before 80%');t.steps([10]);t.api.advance();assert.equal(r.progress,78,'the failing node crashes at 80% and costs 4%');assert.equal(r.riskyNode,false);assert.match(t.state.feed[0],/^💥 NOVA-3: the node with memory errors crashed\. The run restarts from its last checkpoint and loses 4%\.$/);
  t.steps([10]);t.api.advance();assert.equal(r.progress,88,'it crashes once');
  const d=make('node');d.api.answerRunDilemma('drain');assert.deepEqual([d.state.day,d.state.reputation,d.state.activeRun.riskyNode],[6,1,undefined]);
  const q=make('press');q.api.answerRunDilemma('quote');assert.equal(q.state.reputation,2);const q2=make('press');q2.api.answerRunDilemma('decline');assert.equal(q2.state.research,1);
  const a=make('ablation');assert.match(a.api.runDilemmaHtml(a.state.activeRun),/Fund the side run for \$0\.10M<\/b><small>\+2 research insight/);a.api.answerRunDilemma('run');assert.deepEqual([+a.state.cashM.toFixed(2),a.state.research],[1.9,2]);
  const p=make('ablation');p.state.cashM=.05;assert.match(p.api.runDilemmaHtml(p.state.activeRun),/answerRunDilemma\('run'\)" disabled>/);p.api.answerRunDilemma('run');assert.equal(p.state.research,0,'an unaffordable side run cannot be funded');
  const c=make('cluster');c.api.answerRunDilemma('commit');assert.deepEqual([+c.state.cashM.toFixed(2),c.state.reputation],[2.2,1]);const f=make('cluster');f.api.answerRunDilemma('flex');assert.match(f.state.feed[0],/kept the capacity flexible\.$/);
  const list=mom.slice(mom.indexOf('const LAUNCH_PLANS='),mom.indexOf('\n',mom.indexOf('const LAUNCH_PLANS=')));const lsrc=['launchPlanReward','chooseLaunchPlan'].map(n=>grab(mom,n)).join('\n');
  const ls={cashM:1,reputation:0,research:0,rivalBoost:0,feed:[],models:[{name:'NOVA-1'},{name:'NOVA-2'}],launchChoice:{model:'NOVA-2',rep:9,costM:1.8}};new Function('state','log','money','save','render',`${list}\n${lsrc};return chooseLaunchPlan`)(ls,m=>ls.feed.unshift(m),n=>`$${n}M`,()=>{},()=>{})('open');
  assert.equal(ls.models[1].launch,'open','the shipped model remembers how it launched');assert.equal(ls.models[0].launch,undefined);
  assert(mom.includes("const LAUNCH_BADGE={open:'Open weights',api:'Paid API',preview:'Research preview'};"),'lineage badges name each launch');assert(mcss.includes('.model-node .model-launch.launch-api{'),'launch badges have their own colours');
  const hl=mom.slice(mom.indexOf('const LAB_HONORS=['),mom.indexOf('\n];',mom.indexOf('const LAB_HONORS=['))+3);const hs=['ensureHonors','honorStat','honorStatus'].map(n=>grab(mom,n)).join('\n');const hst={launchPlans:{open:2,api:1},dilemmasAnswered:5,models:[]};
  const h=new Function('state',`${hl}\n${hs};return {LAB_HONORS,honorStatus}`)(hst);const st=id=>h.honorStatus(h.LAB_HONORS.find(x=>x.id===id));
  assert.equal(st('open-book').ready,true,'two open-weight launches earn Open book');assert.equal(st('customers').ready,false,'one paid API launch is not enough');assert.equal(st('decisive').ready,true,'five answered decisions earn Decisive')}
// Three new research nodes pay off in the new systems: honors, mid-run rechecks and paid API launches.
{const mom=read('momentum.js');const tree=lab.match(/TECH_TREE=\[(.*?)\];/)[1];
  assert(/\{id:"curation",name:"Data Curation",cost:2,requires:\[\],effect:"Each honor you claim pays \+1 insight",term:"DEDUP"\}/.test(tree),'Data Curation is a root research node');
  assert(/\{id:"evals",name:"Eval Harness",cost:3,requires:\["curation"\],effect:"Mid-run eval rechecks cost no day",term:"CONTAM"\}/.test(tree),'Eval Harness builds on Data Curation');
  assert(/\{id:"specdec",name:"Speculative Decoding",cost:3,requires:\["flash"\],effect:"Paid API launches earn 50% more",term:"SPEC"\}/.test(tree),'Speculative Decoding builds on FlashAttention');
  assert(lab.includes('SPEC:{q:"A small draft model proposes tokens')&&lab.includes('SPEC:{title:"Fast Inference from Transformers via Speculative Decoding",url:"https://arxiv.org/abs/2211.17192"}'),'the SPEC term explains itself with a primary source');
  const hl=mom.slice(mom.indexOf('const LAB_HONORS=['),mom.indexOf('\n];',mom.indexOf('const LAB_HONORS=['))+3);const hs=['ensureHonors','honorStat','honorStatus','claimHonor'].map(n=>grab(mom,n)).join('\n');
  const st={day:3,research:0,reputation:0,models:[{score:50}],tech:['curation'],feed:[],momentum:{milestones:[]}};
  new Function('state','log','esc','save','render','ensureMomentum','addMilestone','hasTech',`${hl}\n${hs};return claimHonor`)(st,m=>st.feed.unshift(m),esc,()=>{},()=>{},()=>{},()=>{},id=>st.tech.includes(id))('first-model');
  assert.equal(st.research,3,'Data Curation adds an insight to each honor');assert.match(st.feed[0],/\+3 research insight \(Data Curation \+1\), \+2 reputation\./);assert.equal(st.momentum.overlay.insight,3);
  const list=mom.slice(mom.indexOf('const LAUNCH_PLANS='),mom.indexOf('\n',mom.indexOf('const LAUNCH_PLANS=')));const rw=(tech)=>new Function('hasTech',`${list}\n${grab(mom,'launchPlanReward')};return launchPlanReward`)(id=>tech.includes(id))({rep:9,costM:1.8},'api');
  assert.deepEqual(rw([]),{cashM:.9});assert.deepEqual(rw(['specdec']),{cashM:1.35},'Speculative Decoding raises API launch cash by half');
  const block=mom.slice(mom.indexOf('const RUN_DILEMMAS=['),mom.indexOf('const dilemmaRender=render;'));const ds={day:5,cashM:2,reputation:0,research:0,feed:[],tech:['curation','evals'],activeRun:{name:'NOVA-4',progress:60,dilemma:'recheck'}};
  new Function('state','log','esc','save','render','advanceRun','hasTech',`${block};return answerRunDilemma`)(ds,m=>ds.feed.unshift(m),esc,()=>{},()=>{},()=>{},id=>ds.tech.includes(id))('recheck');
  assert.deepEqual([ds.day,ds.research,ds.reputation],[5,1,1],'the eval harness rechecks with no day lost');assert.match(ds.feed[0],/The eval harness did it with no day lost/)}
// The focus thread points at a waiting launch choice or a ready honor before the usual next step.
{const eng=read('engagement.js');const i=eng.indexOf('function nextFocusThread(){'),j=eng.indexOf('\n}\n',i)+2;const src=eng.slice(i,j);
  const run=(st,honors=[])=>new Function('state','INCIDENTS','LAB_HONORS','honorStatus','TECH_TREE','MODEL_TIERS','hasTech','tierAvailable','masteryTarget',`${src};return nextFocusThread()`)(st,[],honors,h=>({ready:!!h.ready}),[],[],()=>false,()=>false,()=>'GRAD');
  assert.equal(run({models:[{}],launchChoice:{model:'NOVA-2'},activeRun:null,prefix:'NOVA',research:0,tech:[]}),'Choose how NOVA-2 launches');assert.equal(run({models:[{}],paperChoice:{model:'NOVA-2'},activeRun:null,prefix:'NOVA',research:0,tech:[]}),'Decide where the NOVA-2 paper goes');assert.equal(run({models:[{}],labEvent:{id:'vendor',week:3},activeRun:null,prefix:'NOVA',research:0,tech:[]}),'Answer the week 3 lab event');
  {const sf=st=>new Function('state','INCIDENTS','LAB_HONORS','honorStatus','TECH_TREE','MODEL_TIERS','hasTech','tierAvailable','masteryTarget','seasonProgress','seasonGoal',`${src};return nextFocusThread()`)(st,[],[],()=>({}),[],[],()=>false,()=>false,()=>'GRAD',()=>st.have,()=>['models',2,'Ship 2 models']);
    assert.equal(sf({models:[{}],season:{n:2,claimed:false},have:2,activeRun:null,prefix:'NOVA',research:0,tech:[]}),'Claim the season 2 reward');assert.notEqual(sf({models:[{}],season:{n:2,claimed:false},have:1,activeRun:null,prefix:'NOVA',research:0,tech:[]}),'Claim the season 2 reward');assert.notEqual(sf({models:[{}],season:{n:2,claimed:true},have:2,activeRun:null,prefix:'NOVA',research:0,tech:[]}),'Claim the season 2 reward')}
  assert.equal(run({models:[{}],activeRun:null,prefix:'NOVA',research:0,tech:[]},[{name:'First light',insight:2,ready:true}]),'Claim the First light honor for +2 research insight');
  assert.match(run({models:[{}],launchChoice:{model:'NOVA-2'},activeRun:{name:'NOVA-3',progress:40},prefix:'NOVA',research:0,tech:[]},[{name:'First light',insight:2,ready:true}]),/^Advance NOVA-3 · 40% complete$/,'a running model comes before an honor')}
// Each Helix ship opens one answer: poach, a press push or heads-down work.
{const mom=read('momentum.js'),mcss=read('momentum.css');const block=mom.slice(mom.indexOf('const RIVAL_ANSWERS='),mom.indexOf('const rivalMoveRender=render;'));
  const make=(cash=1)=>{const state={cashM:cash,research:0,reputation:0,rivalBoost:0,feed:[]};let score=50;const base=()=>{const step=5;state.rivalNews||={last:Math.floor(score/step)*step,count:0};const n=state.rivalNews;if(score<n.last+step)return;n.last=Math.floor(score/step)*step;n.count++};
    const api=new Function('state','log','save','render','rivalNews','rivalScore',`${block};return {RIVAL_ANSWERS,rivalMoveHtml,answerRivalMove,news:rivalNews}`)(state,m=>state.feed.unshift(m),()=>{},()=>{},base,()=>score);return {state,api,set:v=>{score=v}}};
  const t=make();t.api.news();assert.equal(t.state.rivalMove,undefined,'the first news check only sets the baseline');t.set(53);t.api.news();assert.equal(t.state.rivalMove,undefined,'no move before Helix ships');
  t.set(55);t.api.news();assert.deepEqual(t.state.rivalMove,{helix:2,score:55},'a Helix ship opens an answer');
  assert.match(t.api.rivalMoveHtml(),/data-rival-move="2"[\s\S]*HELIX MOVE[\s\S]*Helix-2 shipped at 55\. How do you answer\?[\s\S]*Poach a Helix researcher<\/b><small>\$0\.40M · \+2 insight, Helix loses a point/);
  t.api.answerRivalMove('nope');assert.ok(t.state.rivalMove);t.api.answerRivalMove('poach');assert.deepEqual([+t.state.cashM.toFixed(2),t.state.research,t.state.rivalBoost,t.state.rivalAnswers],[.6,2,-1,1]);assert.equal(t.state.rivalMove,null);
  assert.match(t.state.feed[0],/^🥊 Helix-2 answered: poached a Helix researcher for \$0\.40M\. \+2 research insight, and Helix loses a point\.$/);t.api.answerRivalMove('focus');assert.equal(t.state.research,2,'a move is answered once');
  const p=make(.1);p.api.news();p.set(55);p.api.news();assert.match(p.api.rivalMoveHtml(),/answerRivalMove\('poach'\)" disabled><b>Poach a Helix researcher<\/b><small>Not enough cash/);p.api.answerRivalMove('poach');assert.equal(p.state.research,0,'an unaffordable answer cannot be taken');
  p.api.answerRivalMove('focus');assert.equal(p.state.research,1);const q=make();q.api.news();q.set(55);q.api.news();q.api.answerRivalMove('press');assert.deepEqual([+q.state.cashM.toFixed(2),q.state.reputation],[.85,3]);
  assert(mom.includes("host.insertAdjacentHTML('afterend',rivalMoveHtml())"),'the Helix answer sits under the week goals');assert(/\.rival-move \.rm-opts button\{min-height:52px/.test(mcss),'answer buttons are large tap targets')}
// The insight exchange turns spare insight into reputation, cash or compute, at a rising price.
{const mom=read('momentum.js'),mcss=read('momentum.css');const list=mom.slice(mom.indexOf('const INSIGHT_TRADES='),mom.indexOf('\n',mom.indexOf('const INSIGHT_TRADES=')));const src=['tradeCost','insightTradesHtml','tradeInsight'].map(n=>grab(mom,n)).join('\n');
  const state={research:7,reputation:0,cashM:1,compute:1000,feed:[]};const api=new Function('state','log','save','render',`${list}\n${src};return {tradeCost,insightTradesHtml,tradeInsight}`)(state,m=>state.feed.unshift(m),()=>{},()=>{});
  let html=api.insightTradesHtml();assert.match(html,/Insight exchange[\s\S]*Fund a research fellowship<\/b><small>3 insight · \+2 reputation/);assert.doesNotMatch(html,/disabled/,'seven insight affords every trade');
  api.tradeInsight('fellowship');assert.deepEqual([state.research,state.reputation,api.tradeCost('fellowship')],[4,2,4]);assert.match(state.feed[0],/^🔁 Traded 3 research insight: fund a research fellowship, \+2 reputation\. Next time it costs 4\.$/);
  api.tradeInsight('data');assert.deepEqual([state.research,+state.cashM.toFixed(2)],[0,1.4]);html=api.insightTradesHtml();assert.equal((html.match(/ disabled/g)||[]).length,3,'with no insight left every trade is disabled');
  api.tradeInsight('compute');assert.equal(state.compute,1000,'a trade the lab cannot afford does nothing');api.tradeInsight('nope');assert.equal(state.feed.length,2);
  state.research=3;api.tradeInsight('compute');assert.equal(state.compute,3000);
  assert(mom.includes("tree.insertAdjacentHTML('afterend',insightTradesHtml())"),'the exchange sits under the research tree');assert(/\.insight-trades \.it-opts button\{min-height:52px/.test(mcss),'trade buttons are large tap targets')}
// After a launch, a paper choice: a sure workshop paper, or the main conference, accepted only if the model beat Helix.
{const mom=read('momentum.js'),mcss=read('momentum.css');const list=mom.slice(mom.indexOf('const PAPER_VENUES='),mom.indexOf('\n',mom.indexOf('const PAPER_VENUES=')));const src=['paperOdds','paperHtml','submitPaper'].map(n=>grab(mom,n)).join('\n');
  const state={research:0,reputation:0,feed:[],models:[{name:'NOVA-1',score:60,rival:55},{name:'NOVA-2',score:62,rival:70}]};const api=new Function('state','log','save','render','esc',`${list}\n${src};return {paperOdds,paperHtml,submitPaper}`)(state,m=>state.feed.unshift(m),()=>{},()=>{},x=>String(x));
  assert.equal(api.paperHtml(),'','no paper card without a launch');state.paperChoice={model:'NOVA-1'};state.launchChoice={model:'NOVA-1'};assert.equal(api.paperHtml(),'','the launch choice comes first');state.launchChoice=null;
  let html=api.paperHtml();assert.match(html,/Write up NOVA-1\?[\s\S]*\+5 reputation, \+1 insight · it beat Helix/);
  api.submitPaper('main');assert.deepEqual([state.reputation,state.research,state.papers.accepted,state.paperChoice],[5,1,1,null]);assert.match(state.feed[0],/^🏛️ NOVA-1 accepted at the main conference: \+5 reputation, \+1 research insight\.$/);
  state.paperChoice={model:'NOVA-2'};assert.match(api.paperHtml(),/Likely rejected: it did not beat Helix/);api.submitPaper('main');assert.deepEqual([state.reputation,state.research,state.papers.rejected],[5,2,1]);assert.match(state.feed[0],/rejected at the main conference/);
  state.paperChoice={model:'NOVA-2'};api.submitPaper('bogus');assert(state.paperChoice,'an unknown venue changes nothing');api.submitPaper('workshop');assert.deepEqual([state.reputation,state.papers.accepted],[7,2]);
  state.paperChoice={model:'NOVA-2'};api.submitPaper('skip');assert.equal(state.reputation,7);assert.match(state.feed[0],/^🗂️ No paper for NOVA-2/);
  assert(mom.includes("state.paperChoice={model:c.model}"),'choosing a launch opens the paper choice');assert(/\.paper-choice \.pc-opts button\{min-height:52px/.test(mcss),'paper buttons are large tap targets')}
// From week 2, one lab event a week asks for a choice with a cost and a payoff.
{const mom=read('momentum.js'),mcss=read('momentum.css');const a=mom.indexOf('const LAB_EVENTS=['),b=mom.indexOf('\n',mom.indexOf('const EVENT_WORDS='));const list=mom.slice(a,b);const src=['eventFor','eventPhrase','canAfford','offerLabEvent','labEventHtml','answerLabEvent'].map(n=>grab(mom,n)).join('\n');
  const state={day:3,cashM:1,compute:1000,research:0,reputation:0,employees:10,feed:[]};const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const api=new Function('state','log','save','render','money','fmt','weekNumber',`${list}\n${src};return {LAB_EVENTS,eventFor,offerLabEvent,labEventHtml,answerLabEvent}`)(state,m=>state.feed.unshift(m),()=>{},()=>{},v=>'$'+Number(v).toFixed(2)+'M',v=>Number(v).toLocaleString('en-US'),weekNumber);
  assert.equal(api.LAB_EVENTS.length,10);assert.equal(new Set(api.LAB_EVENTS.map(e=>e.id)).size,10,'event ids are unique');
  assert.equal(api.offerLabEvent(),false,'no event in week 1');state.day=8;assert.equal(api.offerLabEvent(),true);assert.deepEqual(state.labEvent,{id:'vendor',week:2});assert.equal(api.offerLabEvent(),false,'one event at a time');
  let html=api.labEventHtml();assert.match(html,/WEEK 2 EVENT<\/span><b>A GPU vendor offers a discount/);assert.match(html,/Buy 3,000 H100h for \$0\.30M<\/b><small>\+3,000 H100h/);
  api.answerLabEvent('bogus');assert(state.labEvent,'an unknown answer changes nothing');api.answerLabEvent('take');assert.deepEqual([state.cashM,state.compute,state.labEvent,state.eventsAnswered],[.7,4000,null,1]);assert.match(state.feed[0],/^📣 A GPU vendor offers a discount: buy 3,000 H100h for \$0\.30M\. \+3,000 H100h\.$/);
  assert.equal(api.offerLabEvent(),false,'the same week offers no second event');state.day=15;api.offerLabEvent();assert.equal(state.labEvent.id,'star');state.cashM=.2;assert.match(api.labEventHtml(),/disabled[^>]*><b>Hire them[\s\S]*You can’t cover it right now/);api.answerLabEvent('take');assert(state.labEvent,'an event you cannot afford cannot be taken');
  api.answerLabEvent('pass');assert.equal(state.labEvent,null);assert.match(state.feed[0],/^📣 A star researcher is on the market: you passed\.$/);
  state.day=36;api.offerLabEvent();assert.equal(state.labEvent.id,'leak');assert.match(api.labEventHtml(),/<b>Pass<\/b><small>−1 reputation/);state.reputation=3;api.answerLabEvent('pass');assert.equal(state.reputation,2,'passing on a leak costs reputation');
  state.day=43;api.offerLabEvent();assert.equal(state.labEvent.id,'license','events cycle through the list');api.answerLabEvent('pass');state.day=50;api.offerLabEvent();assert.equal(state.labEvent.id,'audit');assert.match(api.labEventHtml(),/<b>Pass<\/b><small>−2 reputation/);api.answerLabEvent('pass');state.day=57;api.offerLabEvent();assert.equal(state.labEvent.id,'keynote');api.answerLabEvent('pass');state.day=64;api.offerLabEvent();assert.equal(state.labEvent.id,'poach');state.cashM=1;assert.match(api.labEventHtml(),/Match their offer for \$0\.30M<\/b><small>\+1 reputation[\s\S]*<b>Pass<\/b><small>−1 person/);state.employees=10;api.answerLabEvent('pass');assert.equal(state.employees,9,'passing on a poach loses one engineer');state.day=71;api.offerLabEvent();assert.equal(state.labEvent.id,'opensource');state.compute=2500;api.answerLabEvent('take');assert.deepEqual([state.compute,state.labEvent],[500,null]);assert.match(state.feed[0],/^📣 The community asks you to open an older model: release its weights for 2,000 H100h\. \+2 reputation, \+1 insight\.$/);state.day=78;api.offerLabEvent();assert.equal(state.labEvent.id,'vendor','after ten weeks the list starts again');
  assert(/\.lab-event \.le-opts button\{min-height:52px/.test(mcss),'event buttons are large tap targets')}
// Reputation lifts the lab through named tiers; each new tier pays insight once and shows on the header.
{const mom=read('momentum.js'),mcss=read('momentum.css');const list=mom.slice(mom.indexOf('const LAB_TIERS='),mom.indexOf('\n',mom.indexOf('const LAB_TIERS=')));const src=['labTier','checkLabTier','labTierHtml'].map(n=>grab(mom,n)).join('\n');
  const state={company:'Nova Frontier',reputation:3,research:0,feed:[]};const api=new Function('state','log','esc',`${list}\n${src};return {LAB_TIERS,labTier,checkLabTier,labTierHtml}`)(state,m=>state.feed.unshift(m),x=>String(x));
  assert.equal(api.LAB_TIERS.length,7);assert.deepEqual([api.labTier(0),api.labTier(4),api.labTier(5),api.labTier(119),api.labTier(500)],[0,0,1,5,6]);
  assert.equal(api.checkLabTier(),false,'a lab still at its first tier gets nothing');assert.equal(state.tierSeen,0);
  let html=api.labTierHtml();assert.match(html,/<b>Garage startup<\/b><span>2 reputation to Seed-stage lab<\/span>/);assert.match(html,/aria-valuenow="60"/);
  state.reputation=16;assert.equal(api.checkLabTier(),true);assert.equal(state.research,2,'jumping two tiers pays the new tier once');assert.match(state.feed[0],/^⭐ Nova Frontier is now a Rising lab: \+2 research insight\. Next: Established lab at 30 reputation\.$/);
  assert.equal(api.checkLabTier(),false,'a tier pays once');state.reputation=50;api.checkLabTier();assert.match(state.feed[0],/is now a Frontier contender: \+4/);
  state.reputation=130;api.checkLabTier();assert.match(state.feed[0],/Field leader: \+6 research insight\. That is the top standing\.$/);assert.match(api.labTierHtml(),/Top standing/);
  {const s2={company:'Old Lab',reputation:40,research:0,feed:[]};const a2=new Function('state','log','esc',`${list}\n${src};return {checkLabTier}`)(s2,m=>s2.feed.unshift(m),x=>String(x));s2.tierSeen=undefined;assert.equal(a2.checkLabTier(),true,'a saved game without a seen tier is paid for the tier it has reached');}
  assert(/\.hud \.lab-tier \.lt-bar\{height:6px/.test(mcss),'the standing bar is styled');assert(mcss.includes('.hud .lab-tier{grid-column:1/-1;align-self:stretch;min-width:min(100%,260px);'),'the standing bar spans the header column on tablets and keeps a usable width beside the stats on desktop')}
// Paid API launches earn cash at the start of each new week.
{const mom=read('momentum.js');const src=['apiModels','payApiRevenue'].map(n=>grab(mom,n)).join('\n');assert(mom.includes('const API_WEEKLY_M=.05;'));
  const state={day:3,cashM:1,models:[{name:'NOVA-1',launch:'api'},{name:'NOVA-2',launch:'open'}],feed:[]};const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const api=new Function('state','log','money','weekNumber',`const API_WEEKLY_M=.05;\n${src};return {payApiRevenue}`)(state,m=>state.feed.unshift(m),v=>'$'+Number(v).toFixed(2)+'M',weekNumber);
  assert.equal(api.payApiRevenue(),false,'the first look only notes the week');assert.equal(state.revenueWeek,1);assert.equal(api.payApiRevenue(),false,'nothing within the same week');
  state.day=8;assert.equal(api.payApiRevenue(),true);assert.equal(state.cashM,1.05);assert.match(state.feed[0],/^💳 API revenue for week 2: \+\$0\.05M from 1 paid model\. \$0\.05M so far\.$/);
  state.models.push({name:'NOVA-3',launch:'api'});state.day=22;api.payApiRevenue();assert.equal(state.cashM,1.25,'two weeks of two models');assert.match(state.feed[0],/\+\$0\.20M from 2 paid models\. \$0\.25M so far\./);
  state.models=[];state.day=29;assert.equal(api.payApiRevenue(),false,'no paid models pay nothing');assert.equal(state.revenueWeek,5);
  assert(mom.includes("cash, then ${money(.05)} a week"),'the launch choice says a paid API keeps paying')}
{const mcss=read('momentum.css');assert(mcss.includes('.insight-trades .it-opts button b{font-size:14px')||mcss.includes(',.insight-trades .it-opts button b{font-size:14px;line-height:1.3}'),'choice-card labels share one size')}
// When a new week starts, a recap card sums up the last one.
{const mom=read('momentum.js'),mcss=read('momentum.css');const src=['weekSnapshot','checkWeekRecap','signed','weekRecapHtml','closeWeekRecap'].map(n=>grab(mom,n)).join('\n');
  const state={day:2,models:[],research:1,reputation:0,cashM:2.4,codeLab:{rewarded:{}}};let saves=0;const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const api=new Function('state','save','render','money','weekNumber',`${src};return {checkWeekRecap,weekRecapHtml,closeWeekRecap}`)(state,()=>{saves++},()=>{},v=>'$'+Number(v).toFixed(2)+'M',weekNumber);
  assert.equal(api.checkWeekRecap(),false,'the first look only takes a snapshot');assert.equal(state.weekSnap.week,1);assert.equal(api.weekRecapHtml(),'');
  state.models.push({name:'NOVA-1'});state.research=4;state.reputation=6;state.cashM=1.9;state.codeLab.rewarded={oom:1,amp:1};state.day=6;assert.equal(api.checkWeekRecap(),false,'no recap within the week');
  state.day=9;assert.equal(api.checkWeekRecap(),true);assert.deepEqual(state.weekRecap,{week:1,models:1,research:3,reputation:6,cashM:-.5,bugs:2});
  const html=api.weekRecapHtml();assert.match(html,/WEEK 1 RECAP/);assert.match(html,/<dt>Research insight<\/dt><dd>\+3<\/dd>/);assert.match(html,/<dt>Cash<\/dt><dd>−\$0\.50M<\/dd>/);assert.match(html,/<dt>Code Lab fixes<\/dt><dd>2<\/dd>/);
  assert.equal(api.checkWeekRecap(),false,'one recap per week');api.closeWeekRecap();assert.equal(state.weekRecap,null);assert.equal(saves,1);
  assert(mom.includes("goals.insertAdjacentHTML('beforebegin',weekRecapHtml())"),'the recap sits above the week goals');assert(/\.week-recap \.wr-head button\{min-height:40px/.test(mcss),'the Done button is a fair tap target')}
// Once per run, an all-nighter pushes the run 8% forward for cash.
{const mom=read('momentum.js'),mcss=read('momentum.css');const src=['canCrunch','crunchHtml','crunchRun'].map(n=>grab(mom,n)).join('\n');assert(mom.includes('const CRUNCH_COST_M=.1,CRUNCH_GAIN=8;'));
  const state={cashM:.3,activeRun:{name:'NOVA-2',progress:20},feed:[]};let renders=0;
  const api=new Function('state','log','save','render','money',`const CRUNCH_COST_M=.1,CRUNCH_GAIN=8;\n${src};return {canCrunch,crunchHtml,crunchRun}`)(state,m=>state.feed.unshift(m),()=>{},()=>{renders++},v=>'$'+Number(v).toFixed(2)+'M');
  assert.match(api.crunchHtml(state.activeRun),/Pull an all-nighter<\/b><small>\+8% progress for \$0\.10M · once per run/);
  api.crunchRun();assert.deepEqual([state.activeRun.progress,state.cashM,state.activeRun.crunched,state.crunches],[28,.2,true,1]);assert.match(state.feed[0],/^🌙 NOVA-2: the team pulled an all-nighter\. \+8% progress for \$0\.10M\.$/);
  api.crunchRun();assert.equal(state.activeRun.progress,28,'once per run');assert.equal(api.crunchHtml(state.activeRun),'');
  state.activeRun={name:'NOVA-3',progress:95};assert.equal(api.canCrunch(state.activeRun),false,'not in the last stretch');state.activeRun={name:'NOVA-3',progress:40,dilemma:'gpus'};assert.equal(api.canCrunch(state.activeRun),false,'not while a decision waits');
  state.activeRun={name:'NOVA-3',progress:89};api.crunchRun();assert.equal(state.activeRun.progress,97);
  state.activeRun={name:'NOVA-4',progress:10};state.cashM=.05;assert.match(api.crunchHtml(state.activeRun),/disabled[\s\S]*Needs \$0\.10M cash/);api.crunchRun();assert.equal(state.activeRun.progress,10,'no all-nighter without the cash');
  assert(/\.run-crunch button\{width:100%;min-height:48px/.test(mcss),'the crunch button is a large tap target')}
// The lineage keeps a head-to-head record against Helix.
{const mom=read('momentum.js');const src=['helixRecord','helixRecordHtml'].map(n=>grab(mom,n)).join('\n');const state={models:[{score:44}]};
  const api=new Function('state',`${src};return {helixRecord,helixRecordHtml}`)(state);
  assert.equal(api.helixRecordHtml(),'','no record before a ship with a Helix score');
  state.models=[{score:44,rival:48},{score:52,rival:50},{score:57,rival:53},{score:61,rival:58}];assert.deepEqual(api.helixRecord(),{wins:3,losses:1,streak:3,total:4});
  assert.match(api.helixRecordHtml(),/data-h2h="3-1"><b>Against Helix: 3 wins, 1 loss<\/b> · 3 in a row/);
  state.models.push({score:59,rival:60});assert.match(api.helixRecordHtml(),/3 wins, 2 losses<\/b><\/p>$/,'a loss ends the run of wins');
  assert(mom.includes("honors.insertAdjacentHTML('beforebegin',html)"),'the record sits above the honors')}
// A new lab standing from Rising lab up brings an investor offer.
{const mom=read('momentum.js'),mcss=read('momentum.css');const list=mom.slice(mom.indexOf('const LAB_TIERS='),mom.indexOf('\n',mom.indexOf('const LAB_TIERS=')));const src=['labTier','checkLabTier','fundingOffer','fundingHtml','answerFunding'].map(n=>grab(mom,n)).join('\n');
  const i=mom.indexOf('const fundingTierCheck=checkLabTier;'),wrap=mom.slice(i,mom.indexOf('\n',mom.indexOf('checkLabTier=function',i)));
  const state={company:'Nova',reputation:6,research:0,cashM:1,feed:[]};
  const api=new Function('state','log','save','render','money',`${list}\n${src}\n${wrap};return {checkLabTier:()=>checkLabTier(),fundingHtml,answerFunding}`)(state,m=>state.feed.unshift(m),()=>{},()=>{},v=>'$'+Number(v).toFixed(2)+'M');
  api.checkLabTier();assert.equal(state.fundingOffer,undefined,'a first look at a saved game brings no offer');
  state.reputation=16;api.checkLabTier();assert.deepEqual(state.fundingOffer,{tier:2,cashM:1.2,rep:2});assert.match(api.fundingHtml(),/now a Rising lab\.[\s\S]*Take the round<\/b><small>\+\$1\.20M cash[\s\S]*Stay independent<\/b><small>\+2 reputation/);
  api.answerFunding('maybe');assert(state.fundingOffer,'an unknown answer changes nothing');api.answerFunding('take');assert.deepEqual([state.cashM,state.rounds,state.fundingOffer],[2.2,1,null]);assert.match(state.feed[0],/^💼 Investors closed a round: \+\$1\.20M cash\.$/);
  state.reputation=30;api.checkLabTier();assert.equal(state.fundingOffer.cashM,1.8);assert.match(api.fundingHtml(),/now an Established lab/);api.answerFunding('pass');assert.equal(state.reputation,32);assert.match(state.feed[0],/stayed independent: \+2 reputation\.$/);
  assert(/\.funding-offer \.fo-opts button\{min-height:52px/.test(mcss),'offer buttons are large tap targets')}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=n=>{const i=mom.indexOf(n);assert(i>=0,n);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[line('const COMPUTE_PRICES='),line('const COMPUTE_LOTS_PER_WEEK='),...['computePrice','computeMood','lotsLeft','computeTrendHtml','computeMarketHtml','buyCompute','sellPrice','salesLeft','sellComputeHtml','sellCompute'].map(n=>grab(mom,n))].join('\n');
  const state={day:1,cashM:.2,compute:0,feed:[]};const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const api=new Function('state','log','save','render','money','weekNumber',`${src};return {computePrice,computeMood,lotsLeft,computeTrendHtml,computeMarketHtml,buyCompute,sellPrice,salesLeft,sellCompute}`)(state,m=>state.feed.unshift(m),()=>{},()=>{},v=>'$'+Number(v).toFixed(2)+'M',weekNumber);
  assert.equal(api.computePrice(1),.08);assert.equal(api.computePrice(8),.12);{const tr=api.computeTrendHtml(1),bars=[...tr.matchAll(/<i class="([^"]*)" style="height:(\d+)%" title="Week (\d+): \$([\d.]+)M"/g)];assert.equal(bars.length,8,'the trend shows the next eight weeks');assert.deepEqual(bars.map(b=>b[3]),['1','2','3','4','5','6','7','8']);assert.deepEqual(bars.map(b=>b[2]),['62','92','77','54','100','69','85','46']);assert.equal(bars[0][1],'now');assert.deepEqual(bars.filter(b=>b[1].includes('cheap')).map(b=>b[3]),['4','8'],'cheap weeks are marked');assert.match(tr,/aria-label="Price for the next 8 weeks, starting this week"/);assert(api.computeMarketHtml().includes('class="cm-trend"'),'the trend sits in the market card')}
assert.equal(api.computePrice(57),.08,'prices cycle every eight weeks');
  assert.deepEqual([.06,.07,.1,.12,.13].map(api.computeMood),['cheap','cheap','usual','pricey','pricey']);
  assert.match(api.computeMarketHtml(),/Week 1: 1,000 H100h costs \$0\.08M, about the usual price\. Next week \$0\.12M\.[\s\S]*2 of 2 lots left this week/);assert.match(api.computeMarketHtml(),/<div class="cm-opts">[\s\S]*data-testid="sell-compute" onclick="sellCompute\(\)" disabled><b>Sell 1,000 H100h<\/b><small>\+\$0\.06M · 2 of 2 sales left this week/,'with no compute the sell button is disabled');
  api.buyCompute();assert.deepEqual([state.cashM,state.compute,state.marketLots,state.marketWeek],[.12,1000,1,1]);assert.match(state.feed[0],/^🛒 Bought 1,000 H100h for \$0\.08M in week 1\.$/);
  api.buyCompute();assert.deepEqual([state.cashM,state.compute,api.lotsLeft()],[.04,2000,0]);api.buyCompute();assert.equal(state.compute,2000,'only two lots a week');assert.match(api.computeMarketHtml(),/disabled[\s\S]*0 of 2 lots left/);
  state.day=22;assert.equal(api.lotsLeft(),2,'a new week brings two new lots');assert.match(api.computeMarketHtml(),/costs \$0\.07M, cheaper than usual[\s\S]*data-testid="buy-compute" onclick="buyCompute\(\)" disabled/,'too little cash disables the button');
  state.cashM=1;assert.equal(state.cheapWeeks,undefined,'week 1 was not cheap');api.buyCompute();assert.deepEqual([state.marketWeek,state.marketLots,state.compute,state.cheapWeeks],[4,1,3000,[4]]);api.buyCompute();assert.deepEqual(state.cheapWeeks,[4],'a cheap week counts once');
  assert.deepEqual([api.sellPrice(1),api.sellPrice(22),api.sellPrice(29)],[.06,.05,.11],'selling earns $0.02M under the week\'s price');
  state.day=29;const c0=state.compute,m0=state.cashM;api.sellCompute();assert.deepEqual([state.compute,Math.round((state.cashM-m0)*100)/100,state.sellLots,state.sellWeek],[c0-1000,.11,1,5]);assert.match(state.feed[0],/^💱 Sold 1,000 H100h for \$0\.11M in week 5\.$/);
  api.sellCompute();api.sellCompute();assert.equal(state.compute,c0-2000,'two sales a week');assert.equal(api.salesLeft(),0);
  state.day=43;state.compute=500;assert.equal(api.salesLeft(),2);api.sellCompute();assert.equal(state.compute,500,'no sale without 1,000 H100h');
  assert(mom.includes("const ex=document.querySelector('.game-shell .insight-trades');if(ex&&!document.querySelector('.game-shell .compute-market'))ex.insertAdjacentHTML('afterend',computeMarketHtml())"),'the market sits under the insight exchange');
  assert(/\.compute-market \.cm-opts button\{min-height:52px;display:grid;align-content:center;justify-items:start/.test(mcss),'market buttons are large tap targets with the label above its detail, specific enough to beat the shared panel button style')}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=n=>{const i=mom.indexOf(n);assert(i>=0,n);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[line('const SEASON_GOALS='),line('const SEASON_REWARD='),...['seasonReward','seasonOf','checkSeason','seasonGoal','seasonProgress','seasonHtml','claimSeason'].map(n=>grab(mom,n))].join('\n');
  const state={day:1,models:[],reputation:4,research:0,cashM:1,feed:[]};const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const api=new Function('state','log','save','render','money','weekNumber',`${src};return {seasonOf,checkSeason,seasonProgress,seasonHtml,claimSeason}`)(state,m=>state.feed.unshift(m),()=>{},()=>{},v=>'$'+Number(v).toFixed(2)+'M',weekNumber);
  assert.deepEqual([1,28,29,57].map(api.seasonOf),[1,1,2,3]);
  assert.equal(api.checkSeason(),true);assert.equal(api.checkSeason(),false,'the same season is not restarted');
  assert.match(api.seasonHtml(),/SEASON 1 · 28 days left<\/span><b>Ship 2 models<\/b>[\s\S]*aria-valuenow="0"[\s\S]*0 of 2 · reward 3 insight and \$0\.30M/);assert(!api.seasonHtml().includes('claim-season'));
  state.models.push({},{},{});state.day=27;assert.match(api.seasonHtml(),/2 days left[\s\S]*width:100%[\s\S]*2 of 2[\s\S]*Claim the season reward/,'progress is capped at the goal');
  api.claimSeason();assert.deepEqual([state.research,state.cashM,state.seasonsWon,state.season.claimed],[3,1.3,1,true]);assert.match(state.feed[0],/^🏁 Season 1 goal met: \+3 insight and \+\$0\.30M\.$/);
  api.claimSeason();assert.equal(state.research,3,'a season pays once');{const r=new Function(`${line('const SEASON_REWARD=')};${grab(mom,'seasonReward')};return seasonReward`)();assert.deepEqual([1,2,3,5,7,20].map(n=>r(n)),[{research:3,cashM:.3},{research:3,cashM:.4},{research:4,cashM:.5},{research:5,cashM:.7},{research:6,cashM:.9},{research:8,cashM:1}],'later seasons pay more, up to a cap')}assert.match(api.seasonHtml(),/Claimed\. A new goal comes with the next season\./);
  state.day=28;assert.match(api.seasonHtml(),/1 day left/);
  state.day=29;assert.equal(api.checkSeason(),true);assert.deepEqual([state.season.n,state.season.models,state.season.reputation,state.season.claimed],[2,3,4,false]);
  assert.match(api.seasonHtml(),/<b>Gain 6 reputation<\/b>/);state.reputation=8;assert.equal(api.seasonProgress(),4);api.claimSeason();assert.equal(state.season.claimed,false,'an unmet goal cannot be claimed');
  state.reputation=11;api.claimSeason();assert.deepEqual([state.seasonsWon,state.research],[2,6]);
  assert(mom.includes("if(goals&&!document.querySelector('.game-shell .season-goal'))goals.insertAdjacentHTML('beforebegin',seasonHtml())"),'the season card sits above the week goals');
  assert(/\.season-goal button\{min-height:48px/.test(mcss),'the claim button is a large tap target')}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=n=>{const i=mom.indexOf(n);assert(i>=0,n);return mom.slice(i,mom.indexOf('\n',i))};
  const tiers=line('const LAB_TIERS=');const src=[tiers,line('const COMPUTE_PRICES='),grab(mom,'labTier'),grab(mom,'computePrice'),line('const PARTNERS='),...['partnerOffered','partnerHtml','choosePartner','partnerBadge'].map(n=>grab(mom,n)),line('const partnerPrice='),line('computePrice=function'),line('const partnerPaper='),line('submitPaper=function')].join('\n');
  const state={day:1,reputation:29,research:0,papers:{accepted:0},feed:[]};const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const paper=v=>{if(v==='workshop')state.papers.accepted++};
  const api=new Function('state','log','save','render','weekNumber','submitPaper',`${src};return {partnerOffered,partnerHtml,choosePartner,partnerBadge,price:d=>computePrice(d),paper:v=>submitPaper(v)}`)(state,m=>state.feed.unshift(m),()=>{},()=>{},weekNumber,paper);
  assert.equal(api.partnerOffered(),false,'a Rising lab gets no partner offer');assert.equal(api.partnerHtml(),'');
  state.reputation=30;assert.match(api.partnerHtml(),/PARTNERSHIP · CHOOSE ONCE[\s\S]*Cloud provider<\/b><small>Compute market prices 20% lower for good[\s\S]*University lab<\/b><small>\+1 research insight on every accepted paper/);
  assert.equal(api.price(1),.08);api.choosePartner('bank');assert.equal(state.partner,undefined,'an unknown partner changes nothing');
  api.choosePartner('cloud');assert.equal(state.partner,'cloud');assert.match(state.feed[0],/^🤝 New partner: Cloud provider\. Compute market prices 20% lower for good\.$/);assert.equal(api.price(1),.06);assert.equal(api.price(8),.1);
  api.choosePartner('academic');assert.equal(state.partner,'cloud','the choice lasts');assert.equal(api.partnerHtml(),'');assert.match(api.partnerBadge(),/Partner: <b>Cloud provider<\/b> · compute market prices 20% lower for good/);
  api.paper('workshop');assert.equal(state.research,0,'the cloud partner adds nothing to papers');
  state.partner='academic';api.paper('workshop');assert.equal(state.research,1);assert.match(state.feed[0],/^🎓 Your university partner co-wrote it: \+1 research insight\.$/);api.paper('skip');assert.equal(state.research,1,'no paper, no bonus');assert.equal(api.price(1),.08);
  assert(/\.partner-offer \.po-opts button\{min-height:52px/.test(mcss),'partner choices are large tap targets')}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=n=>{const i=mom.indexOf(n);assert(i>=0,n);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[line('const DECISION_SELECTORS='),grab(mom,'waitingDecisions'),grab(mom,'decisionTrayHtml')].join('\n');
  const api=new Function(`${src};return {DECISION_SELECTORS,waitingDecisions,decisionTrayHtml}`)();
  assert.equal(api.decisionTrayHtml(0),'');assert.equal(api.decisionTrayHtml(1),'','one choice needs no tray');
  assert.match(api.decisionTrayHtml(3),/data-decisions="3" onclick="jumpToDecision\(\)"><b>3 decisions waiting<\/b><span>Go to the first ↓<\/span>/);
  const present=new Set(['.game-shell .lab-event','.game-shell .partner-offer']);const root={querySelector:q=>present.has(q)?{q}:null};
  assert.deepEqual(api.waitingDecisions(root).map(x=>x.q),['.game-shell .lab-event','.game-shell .partner-offer'],'the tray counts the cards on screen, in page order');
  present.add('.game-shell .season-goal [data-testid="claim-season"]');assert.equal(api.waitingDecisions(root).length,3,'a claimable season counts, an unfinished one does not');
  assert(mom.includes("(first.closest('.season-goal')||first).scrollIntoView({block:'center',behavior:calm?'auto':'smooth'})"),'the jump respects reduced motion');
  assert(mom.includes("if(html)hud.insertAdjacentHTML('afterend',html)"),'the tray sits right under the header');
  assert(/\.decision-tray\{display:flex[^}]*min-height:48px/.test(mcss),'the tray is a full-width tap target')}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=n=>{const i=mom.indexOf(n);assert(i>=0,n);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[line('const LAB_TIERS='),grab(mom,'labTier'),line('const SPECIALISTS='),...['specialistReady','specialistsOpen','hasSpecialist','roleName','aRole','isPromoted','promotionsOpen','specialistHiredHtml','promoteSpecialist','specialistsHtml','hireSpecialist','specialistShipBonus'].map(n=>grab(mom,n)),line('const specialistCompleteRun='),line('completeRun=function(){const before=(state.models||[]).length;const out=specialistCompleteRun')].join('\n');
  const state={day:3,reputation:4,cashM:1,research:0,compute:0,employees:10,models:[],feed:[]};let ships=0;const base=()=>{ships++;state.models.push({})};
  const api=new Function('state','log','save','render','money','fmt','completeRun',`${src};return {specialistsOpen,specialistsHtml,hireSpecialist,promoteSpecialist,ship:()=>completeRun()}`)(state,m=>state.feed.unshift(m),()=>{},()=>{},v=>'$'+Number(v).toFixed(2)+'M',v=>Number(v).toLocaleString('en-US'),base);
  assert.equal(api.specialistsOpen(),false,'a Garage startup cannot hire specialists yet');assert.equal(api.specialistsHtml(),'');api.hireSpecialist('pr');assert.equal(state.specialists,undefined);
  state.reputation=5;assert.match(api.specialistsHtml(),/Research scientist<\/b><small>\$0\.60M · \+1 research insight per shipped model[\s\S]*Infra lead<\/b><small>\$0\.50M · \+2,000 H100h back per shipped model[\s\S]*PR lead<\/b><small>\$0\.40M · \+1 reputation per shipped model/);
  api.ship();assert.deepEqual([ships,state.research,state.feed.length],[1,0,0],'with no specialists a ship adds nothing extra');
  api.hireSpecialist('scientist');assert.deepEqual([state.cashM,state.employees,state.specialists.scientist],[.4,11,3]);assert.match(state.feed[0],/^🧑‍💼 Hired a research scientist for \$0\.60M: \+1 research insight per shipped model\.$/);
  api.hireSpecialist('scientist');assert.equal(state.cashM,.4,'each specialist is hired once');api.hireSpecialist('infra');assert.equal(state.specialists.infra,undefined,'too little cash');assert.match(api.specialistsHtml(),/data-specialist="scientist"><b>Research scientist<\/b><small>Hired[\s\S]*data-testid="hire-infra" onclick="hireSpecialist\('infra'\)" disabled/);
  api.hireSpecialist('pr');api.ship();assert.deepEqual([state.research,state.reputation,state.compute],[1,6,0]);assert.match(state.feed[0],/^🧑‍💼 Your specialists added \+1 research insight, \+1 reputation\.$/);
  state.cashM=1;api.hireSpecialist('infra');api.ship();assert.deepEqual([state.research,state.reputation,state.compute],[2,7,2000]);
  assert.doesNotMatch(api.specialistsHtml(),/sp-promote/,'promotions wait for Established lab');api.promoteSpecialist('infra');assert.equal(state.promoted,undefined);
  state.reputation=30;state.cashM=1;assert.match(api.specialistsHtml(),/data-specialist="infra"><b>Infra lead<\/b><small>Hired · \+2,000 H100h back per shipped model<\/small><button class="sp-promote" data-testid="promote-infra" onclick="promoteSpecialist\('infra'\)">Promote for \$1\.00M<\/button>/);assert.match(api.specialistsHtml(),/data-testid="promote-scientist" onclick="promoteSpecialist\('scientist'\)" disabled>Promote for \$1\.20M/);
  api.promoteSpecialist('scientist');assert.equal(state.promoted,undefined,'too little cash to promote');state.cashM=1.5;api.promoteSpecialist('infra');assert.deepEqual([state.cashM,state.promoted.infra],[.5,3]);assert.match(state.feed[0],/^🧑‍💼 Promoted your infra lead for \$1\.00M: \+4,000 H100h back per shipped model\.$/);
  api.promoteSpecialist('infra');assert.equal(state.cashM,.5,'each specialist is promoted once');assert.match(api.specialistsHtml(),/<div class="sp-hired promoted" data-specialist="infra"><b>Senior infra lead<\/b><small>Promoted · \+4,000 H100h back per shipped model<\/small><\/div>/);
  api.ship();assert.deepEqual([state.research,state.reputation,state.compute],[3,31,6000]);assert.match(state.feed[0],/^🧑‍💼 Your specialists added \+1 research insight, \+4,000 H100h, \+1 reputation\.$/);
  assert(/\.specialists \.sp-hired \.sp-promote\{margin-top:6px;min-height:44px/.test(mcss),'the promote button is a large tap target');
  assert(mom.includes("anchor.insertAdjacentHTML('afterend',specialistsHtml())"),'specialists sit under the compute market');assert(/\.specialists \.sp-opts button,\.specialists \.sp-hired\{min-height:52px/.test(mcss))}
{const mom=read('momentum.js');const line=n=>{const i=mom.indexOf(n);assert(i>=0,n);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[line('const SEASON_GOALS='),grab(mom,'seasonGoal'),grab(mom,'seasonProgress'),grab(mom,'recapSeasonLine'),line('const recapSeasonHtml='),line('weekRecapHtml=function')].join('\n');
  const state={day:10,models:[{},{}],reputation:0,season:{n:1,models:1,reputation:0,claimed:false}};let base='<div class="week-recap"><dl></dl></div>';
  const api=new Function('state','weekRecapHtml',`${src};return {recap:()=>weekRecapHtml()}`)(state,()=>base);
  assert.equal(api.recap(),'<div class="week-recap"><dl></dl><p class="wr-season">Season 1: ship 2 models · 1 of 2 · 19 days left</p></div>');
  state.models.push({});assert.match(api.recap(),/Season 1 goal met: claim the reward\.<\/p><\/div>$/);state.season.claimed=true;assert.match(api.recap(),/Season 1 reward claimed\./);
  base='';assert.equal(api.recap(),'','no recap, no line')}
{const mom=read('momentum.js'),mcss=read('momentum.css');
  const src=['localDayKey','returnBonusFor','checkReturnVisit','returnVisitHtml','closeReturnVisit'].map(n=>grab(mom,n)).join('\n');
  const state={research:0,feed:[]};const api=new Function('state','log','save','render',`${src};return {localDayKey,checkReturnVisit,returnVisitHtml,closeReturnVisit}`)(state,m=>state.feed.unshift(m),()=>{},()=>{});
  assert.equal(api.localDayKey(new Date(2026,0,5,23,59)),'2026-01-05','the day is the player’s local calendar day');
  assert.equal(api.checkReturnVisit('2026-12-28'),false,'the first open only records the day');assert.deepEqual([state.visitDays,state.research,api.returnVisitHtml()],[1,0,'']);
  assert.equal(api.checkReturnVisit('2026-12-28'),false,'a second open the same day pays nothing');
  assert.equal(api.checkReturnVisit('2026-12-29'),true);assert.deepEqual([state.visitDays,state.research],[2,1]);assert.match(state.feed[0],/^☀️ Welcome back: return day 2 paid \+1 research insight\.$/);
  assert.match(api.returnVisitHtml(),/WELCOME BACK · DAY 2[\s\S]*<b>\+1 research insight<\/b> for coming back today\. Day 7 pays \+3\./);
  api.checkReturnVisit('2027-01-10');assert.equal(state.visitDays,3,'a gap of days loses nothing: the count just goes on');
  state.visitDays=5;api.checkReturnVisit('2027-01-11');assert.match(api.returnVisitHtml(),/Tomorrow’s visit pays \+3\./);api.checkReturnVisit('2027-01-12');assert.deepEqual([state.visitDays,state.returnVisit.bonus],[7,3],'every seventh return day pays 3');
  api.checkReturnVisit('2027-01-01');assert.equal(state.visitDays,7,'a clock set back pays nothing');
  api.closeReturnVisit();assert.equal(api.returnVisitHtml(),'');
  assert(mom.includes("goals.insertAdjacentHTML('beforebegin',returnVisitHtml())"),'the card sits above the week goals');assert(/\.return-visit \.rv-head button\{min-height:40px/.test(mcss))}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=n=>{const i=mom.indexOf(n);assert(i>=0,n);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[grab(mom,'helixRecord'),grab(mom,'helixRecordHtml'),grab(mom,'scoreChartHtml'),line('const chartRecordHtml='),line('helixRecordHtml=function')].join('\n');
  const state={models:[{name:'NOVA-1',score:40,rival:50}]};const api=new Function('state','esc',`${src};return {html:()=>helixRecordHtml(),chart:scoreChartHtml}`)(state,esc);
  assert.equal(api.chart(),'','one model needs no chart');assert(!api.html().includes('score-chart'));
  state.models.push({name:'NOVA-2',score:60,rival:55},{name:'NOVA-3',score:80,rival:58});const ch=api.chart();
  assert.match(ch,/aria-label="Last 3 models: 2 beat the Helix score they shipped against"/);
  const cols=[...ch.matchAll(/<div class="sc-col( win)?" title="([^"]+)"><i class="sc-bar" style="height:(\d+)%"><\/i><i class="sc-tick" style="bottom:(\d+)%"><\/i><\/div>/g)];
  assert.deepEqual(cols.map(c=>[!!c[1],c[2],c[3],c[4]]),[[false,'NOVA-1: 40 vs Helix 50','50','63'],[true,'NOVA-2: 60 vs Helix 55','75','69'],[true,'NOVA-3: 80 vs Helix 58','100','73']]);
  assert.match(api.html(),/Against Helix: 2 wins, 1 loss<\/b> · 2 in a row<\/p><div class="score-chart"/);
  for(let k=4;k<=11;k++)state.models.push({name:'NOVA-'+k,score:80+k,rival:70});assert.equal([...api.chart().matchAll(/class="sc-col/g)].length,8,'the chart shows the last eight models');
  assert(/\.score-chart\{display:flex[^}]*height:72px/.test(mcss))}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[grab(mom,'addStory'),grab(mom,'labStoryHtml'),line('const storyTier='),line('checkLabTier=function(){const out=storyTier'),line('const storySeason='),line('claimSeason=function(){const s=state.season,was'),line('const storyHonor='),line('claimHonor=function(id){const before=Object.keys((state.honors'),line('const storyPartner='),line('choosePartner=function(id){const had')].join('\n');
  const state={day:9,tierSeen:0,season:{n:1,claimed:false},honors:{claimed:{}}};let saves=0,renders=0;
  const LAB_TIERS=[[0,'Garage startup'],[5,'Seed-stage lab'],[15,'Rising lab'],[30,'Established lab']],LAB_HONORS=[{id:'first',name:'First ship'}],PARTNERS={cloud:['a cloud provider','x']};
  let checkLabTier=()=>{state.tierSeen=3;return true},claimSeason=()=>{state.season.claimed=true},claimHonor=id=>{state.honors.claimed[id]={day:9}},choosePartner=id=>{state.partner=id};
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const api=new Function('state','save','render','esc','weekNumber','LAB_TIERS','LAB_HONORS','PARTNERS','ref',`let checkLabTier=ref.checkLabTier,claimSeason=ref.claimSeason,claimHonor=ref.claimHonor,choosePartner=ref.choosePartner;${src};return {labStoryHtml,checkLabTier,claimSeason,claimHonor,choosePartner}`)(state,()=>{saves++},()=>{renders++},esc,weekNumber,LAB_TIERS,LAB_HONORS,PARTNERS,{checkLabTier,claimSeason,claimHonor,choosePartner});
  assert.equal(api.labStoryHtml(),'','no story before the first moment');
  assert.equal(api.checkLabTier(),true);assert.deepEqual(state.story,[{w:2,text:'Became an Established lab'}]);
  state.day=20;api.claimSeason();api.claimSeason();assert.equal(state.story[0].text,'Met the season 1 goal');assert.equal(state.story.length,2,'a season is told once');
  api.claimHonor('first');api.claimHonor('first');assert.equal(state.story[0].text,'Earned the First ship honor');assert.equal(state.story.length,3,'an honor is told once');
  api.choosePartner('cloud');assert.equal(state.story[0].text,'Partnered with a cloud provider');assert.equal(state.story[0].w,3);
  const html=api.labStoryHtml();assert.match(html,/<details class="lab-story"><summary><b>Lab story<\/b><span>4 moments · latest: Partnered with a cloud provider<\/span><\/summary>/);assert.match(html,/<li><span>Week 2<\/span>Became an Established lab<\/li><\/ol>/);
  state.story=Array.from({length:25},(_,i)=>({w:1,text:'m'+i}));api.choosePartner('cloud');assert.equal(state.story.length,25,'a second partner choice adds nothing');
  state.partner=null;state.story=Array.from({length:20},(_,i)=>({w:1,text:'m'+i}));api.choosePartner('cloud');assert.equal(state.story.length,20,'the story keeps the newest 20');assert.equal((api.labStoryHtml().match(/<li>/g)||[]).length,8,'the card lists the newest 8');
  assert(mom.includes("honors.insertAdjacentHTML('beforebegin',html)}};\n// The weekly recap names"),'the story sits above the honors list');
  assert(/\.lab-story summary\{display:grid;gap:2px;min-height:44px/.test(mcss),'the story summary is a large tap target');
  const rsrc=[line('const LAB_EVENTS=['),grab(mom,'eventFor'),grab(mom,'recapNextEventLine'),line('const recapNextHtml='),line('weekRecapHtml=function(){const html=recapNextHtml()')].join('\n');
  const evs=mom.slice(mom.indexOf('const LAB_EVENTS=['),mom.indexOf('];',mom.indexOf('const LAB_EVENTS=['))+2);
  const st2={weekRecap:{week:3}};const r2=new Function('state','weekRecapHtml',`${evs}\n${grab(mom,'eventFor')}\n${grab(mom,'recapNextEventLine')}\n${line('const recapNextHtml=')}\n${line('weekRecapHtml=function(){const html=recapNextHtml()')};return ()=>weekRecapHtml()`)(st2,()=>'<div class="week-recap">x</div>');
  assert.equal(r2(),'<div class="week-recap">x<p class="wr-next">Next week’s event: A public compute grant opens</p></div>','the recap names the event two weeks after the recapped week');
  assert(/\.week-recap \.wr-next\{margin:6px 0 0;font-size:13px/.test(mcss))}
{const mom=read('momentum.js');const src=[grab(mom,'addStory'),mom.slice(mom.indexOf('const STORY_SHIPS='),mom.indexOf('\n',mom.indexOf('const STORY_SHIPS='))),grab(mom,'shipStory')].join('\n');
  const state={day:1,models:[]};const api=new Function('state','weekNumber',`${src};return {shipStory}`)(state,d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1);
  assert.equal(api.shipStory(),0,'no model, no moment');
  state.models.push({name:'Nova-1',score:40,rival:50});assert.equal(api.shipStory(),0,'a loss is no moment');
  state.models.push({name:'Nova-2',score:60,rival:50});state.day=12;assert.equal(api.shipStory(),1);assert.deepEqual(state.story[0],{w:2,text:'Nova-2 beat Helix for the first time'});
  state.models.push({name:'Nova-3',score:70,rival:50});assert.equal(api.shipStory(),0,'only the first win is a moment');
  state.models.push({name:'Nova-4',score:1,rival:5},{name:'Nova-5',score:80,rival:60});assert.equal(api.shipStory(),1);assert.equal(state.story[0].text,'Shipped model number 5');
  state.models=[{name:'Solo',score:9,rival:1}];state.story=[];state.models.length=1;for(let i=0;i<4;i++)state.models.push({name:'x',score:1,rival:2});state.models[4]={name:'Five',score:9,rival:2};state.models[0].score=0;assert.equal(api.shipStory(),2,'a first win on the fifth ship tells both');
  assert(mom.includes("if((state.models||[]).length>before&&shipStory())save();return out};"),'ship moments are kept when a run completes')}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[grab(mom,'addStory'),line('const SPECIALISTS='),grab(mom,'hasSpecialist'),grab(mom,'roleName'),grab(mom,'aRole'),grab(mom,'isPromoted'),line('const storyHire='),line('hireSpecialist=function(id){const had'),line('const storyPromote='),line('promoteSpecialist=function(id){const had')].join('\n');
  const state={day:15};let saves=0;const ref={hireSpecialist:id=>{if(id!=='nope'){state.specialists ||= {};state.specialists[id]=1}},promoteSpecialist:id=>{if(state.specialists?.[id]){state.promoted ||= {};state.promoted[id]=1}}};
  const api=new Function('state','save','weekNumber','ref',`let hireSpecialist=ref.hireSpecialist,promoteSpecialist=ref.promoteSpecialist;${src};return {hireSpecialist,promoteSpecialist}`)(state,()=>{saves++},d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1,ref);
  api.promoteSpecialist('pr');assert.equal(state.story,undefined,'no promotion before a hire');
  api.hireSpecialist('pr');api.hireSpecialist('pr');assert.deepEqual(state.story,[{w:3,text:'Hired a PR lead'}],'a hire is told once');
  api.promoteSpecialist('pr');api.promoteSpecialist('pr');assert.equal(state.story[0].text,'Promoted the PR lead');assert.equal(state.story.length,2,'a promotion is told once');assert.equal(saves,2);api.hireSpecialist('infra');assert.equal(state.story[0].text,'Hired an infra lead','an before a vowel')}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[line('const LAB_TIERS='),grab(mom,'labTier'),line('const EVENT_WORDS='),grab(mom,'eventPhrase'),line('const LAB_UPGRADES='),...['upgradesOpen','hasUpgrade','expansionsOpen','isExpanded','upgradeBuiltHtml','expandUpgrade','upgradesHtml','buyUpgrade','payUpgrades'].map(n=>grab(mom,n))].join('\n');
  const state={day:3,reputation:10,cashM:2,research:0,compute:0,feed:[]};const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const api=new Function('state','log','save','render','money','fmt','weekNumber',`${src};return {upgradesOpen,upgradesHtml,buyUpgrade,payUpgrades,expandUpgrade}`)(state,m=>state.feed.unshift(m),()=>{},()=>{},v=>'$'+Number(v).toFixed(2)+'M',v=>Number(v).toLocaleString('en-US'),weekNumber);
  assert.equal(api.upgradesHtml(),'','a Seed-stage lab cannot build upgrades');api.buyUpgrade('evals');assert.equal(state.upgrades,undefined);
  state.reputation=15;assert.match(api.upgradesHtml(),/GPU cluster wing<\/b><small>\$1\.00M · \+1,500 H100h every week[\s\S]*In-house eval suite<\/b><small>\$0\.80M · \+1 research insight every week[\s\S]*Comms team<\/b><small>\$0\.60M · \+1 reputation every week/);
  assert.equal(api.payUpgrades(),false,'nothing to pay before the first build');
  api.buyUpgrade('evals');assert.deepEqual([state.cashM,state.upgrades.evals,state.upgradeWeek],[1.2,1,1]);assert.match(state.feed[0],/^🏗️ Built the in-house eval suite for \$0\.80M: \+1 research insight every week\.$/);
  api.buyUpgrade('evals');assert.equal(state.cashM,1.2,'each upgrade is built once');assert.match(api.upgradesHtml(),/data-upgrade="evals"><b>In-house eval suite<\/b><small>Built/);
  assert.equal(api.payUpgrades(),false,'the build week pays nothing');state.day=8;assert.equal(api.payUpgrades(),true);assert.equal(state.research,1);assert.match(state.feed[0],/^🏗️ Lab upgrades paid for week 2: \+1 insight\.$/);assert.equal(api.payUpgrades(),false,'a week pays once');
  api.buyUpgrade('cluster');state.day=22;api.payUpgrades();assert.deepEqual([state.research,state.compute],[3,3000],'two missed weeks both pay');
  assert.doesNotMatch(api.upgradesHtml(),/expand-/,'expansions wait for Frontier contender');api.expandUpgrade('evals');assert.equal(state.expanded,undefined);
  state.reputation=50;state.cashM=1.6;assert.match(api.upgradesHtml(),/data-testid="expand-evals" onclick="expandUpgrade\('evals'\)">Expand for \$1\.60M<\/button>/);assert.match(api.upgradesHtml(),/data-testid="expand-cluster" onclick="expandUpgrade\('cluster'\)" disabled>Expand for \$2\.00M/);
  api.expandUpgrade('evals');assert.deepEqual([state.cashM,state.expanded.evals],[0,4]);assert.match(state.feed[0],/^🏗️ Expanded the in-house eval suite for \$1\.60M: \+2 research insight every week\.$/);api.expandUpgrade('evals');assert.equal(state.cashM,0,'each upgrade is expanded once');
  assert.match(api.upgradesHtml(),/<div class="sp-hired promoted" data-upgrade="evals"><b>In-house eval suite, expanded<\/b><small>Expanded · \+2 research insight every week/);
  state.day=29;api.payUpgrades();assert.deepEqual([state.research,state.compute],[5,4500],'an expanded upgrade pays double');
  assert(mom.includes("anchor.insertAdjacentHTML('afterend',upgradesHtml())"));assert(/\.lab-upgrades \.sp-opts button,\.lab-upgrades \.sp-hired\{min-height:52px/.test(mcss))}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[line('const LAB_TIERS='),grab(mom,'labTier'),...['contractFor','offerContract','contractHtml','answerContract','deliverContract'].map(n=>grab(mom,n))].join('\n');
  const state={day:3,reputation:15,cashM:1,models:[],feed:[]};const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;const story=[];
  const api=new Function('state','log','save','render','money','weekNumber','bestModelScore','addStory',`${src};return {offerContract,contractHtml,answerContract,deliverContract}`)(state,m=>state.feed.unshift(m),()=>{},()=>{},v=>'$'+Number(v).toFixed(2)+'M',weekNumber,()=>state.models.reduce((m,x)=>Math.max(m,x.score),0),t=>story.unshift(t));
  state.day=15;assert.equal(api.offerContract(),false,'no contract before the first model');state.models.push({name:'Nova-1',score:61.6});
  state.day=8;assert.equal(api.offerContract(),false,'week 2 offers no contract');state.day=15;assert.equal(api.offerContract(),true);assert.deepEqual(state.contract,{week:3,until:5,need:65,rewardM:.6,status:'offered'});assert.equal(api.offerContract(),false,'one at a time');
  let html=api.contractHtml();assert.match(html,/class="contract contract-offer"[\s\S]*WEEK 3 CONTRACT<\/span><b>A client wants a model scoring 65 or more by the end of week 5<\/b>[\s\S]*Take the contract<\/b><small>Pays \$0\.60M on delivery · nothing lost if you miss/);
  api.answerContract('bogus');assert.equal(state.contract.status,'offered');api.answerContract('take');assert.equal(state.contract.status,'active');assert.match(api.contractHtml(),/contract-active[\s\S]*UNTIL WEEK 5<\/span><b>Ship a model scoring 65 or more<\/b><\/div><p>Pays \$0\.60M when it ships\. Your best so far is 62\.<\/p>/);
  state.models.push({name:'Nova-2',score:64});assert.equal(api.deliverContract(),false,'a model below the bar does not deliver');
  state.models.push({name:'Nova-3',score:66});assert.equal(api.deliverContract(),true);assert.deepEqual([state.cashM,state.contract,state.contractsDone],[1.6,null,1]);assert.match(state.feed[0],/^📝 Contract delivered: Nova-3 scored 66\. \+\$0\.60M\.$/);assert.equal(story[0],'Delivered a contract with Nova-3');
  state.day=36;api.offerContract();assert.deepEqual(state.contract,{kind:'pair',week:6,until:8,need:2,base:3,rewardM:.5,status:'offered'},'week 6 asks for two new models');assert.match(api.contractHtml(),/<b>A client wants 2 new models by the end of week 8<\/b>/);api.answerContract('take');assert.match(state.feed[0],/^📝 Took a contract: 2 new models by the end of week 8 for \$0\.50M\.$/);
  state.models.push({name:'Nova-4',score:50});assert.equal(api.deliverContract(),false,'one new model is not enough');assert.match(api.contractHtml(),/<b>Ship 2 models<\/b><\/div><p>Pays \$0\.50M when the second one ships\. 1 of 2 shipped so far\.<\/p>/);
  state.day=50;assert.equal(api.offerContract(),false,'the last week still counts');state.day=57;assert.equal(api.offerContract(),true);assert.equal(state.contract,null,'a missed contract lapses');assert.match(state.feed[0],/^📝 The two-model contract lapsed\. No penalty\.$/);assert.equal(state.cashM,1.6,'missing costs nothing');
  {const s2={day:36,reputation:15,cashM:0,models:[{name:'A',score:10}],feed:[]};const a2=new Function('state','log','save','render','money','weekNumber','bestModelScore','addStory',`${src};return {offerContract,answerContract,deliverContract}`)(s2,m=>s2.feed.unshift(m),()=>{},()=>{},v=>'$'+Number(v).toFixed(2)+'M',weekNumber,()=>10,t=>story.unshift(t));a2.offerContract();a2.answerContract('take');s2.models.push({name:'B',score:1});a2.deliverContract();s2.models.push({name:'C',score:2});assert.equal(a2.deliverContract(),true,'two new models deliver a pair contract whatever they score');assert.equal(s2.cashM,.5);assert.match(s2.feed[0],/^📝 Contract delivered: two new models shipped\. \+\$0\.50M\.$/);assert.equal(story[0],'Delivered a two-model contract')}
  api.offerContract();assert.equal(state.contract.week,9);api.answerContract('pass');assert.equal(state.contract,null);state.day=59;assert.equal(api.offerContract(),false,'a passed week does not offer again');
  state.day=78;api.offerContract();state.day=85;api.offerContract();assert.equal(state.contract,null,'an unanswered offer expires after its week');
  assert(mom.includes("DECISION_SELECTORS.push('.contract-offer');"),'an open offer counts as a waiting decision');assert(/\.contract \.le-opts button\{min-height:52px/.test(mcss))}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);return mom.slice(i,mom.indexOf('\n',i))};
  const src=[line('const LAB_TIERS='),grab(mom,'labTier'),line('const LAB_UPGRADES='),grab(mom,'hasUpgrade'),line('const SPECIALISTS='),grab(mom,'hasSpecialist'),grab(mom,'isPromoted'),line('const PARTNERS='),grab(mom,'labHqParts'),grab(mom,'labHqSvg'),grab(mom,'labHqHtml')].join('\n');
  const make=st=>new Function('state','esc',`${src};return {labHqParts,labHqHtml}`)(st,s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])));
  let html=make({reputation:0}).labHqHtml();assert.match(html,/<div class="lab-hq" data-hq-tier="0" role="img" aria-label="Your lab: Garage startup · 0 of 3 upgrades · 0 specialists">/);assert.doesNotMatch(html,/hq-win|data-hq="/,'a garage has no windows, wings or people');assert.match(html,/<p class="hq-cap">Garage startup · 0 of 3 upgrades · 0 specialists<\/p><\/div>$/);
  html=make({reputation:15,upgrades:{evals:1},specialists:{scientist:1}}).labHqHtml();assert.match(html,/data-hq-tier="2"/);assert.match(html,/data-hq="evals"/);assert.doesNotMatch(html,/data-hq="cluster"|data-hq="comms"/);assert.equal((html.match(/class="hq-person"/g)||[]).length,1);assert.match(html,/Rising lab · 1 of 3 upgrades · 1 specialist</);
  const big={reputation:130,upgrades:{cluster:1,evals:1,comms:1},specialists:{scientist:1,infra:1,pr:1},promoted:{infra:1},partner:'cloud'};const hq=make(big);html=hq.labHqHtml();
  for(const k of ['cluster','evals','comms','partner'])assert.match(html,new RegExp(`data-hq="${k}"`));assert.equal((html.match(/hq-person senior/g)||[]).length,1,'a promoted specialist stands out');assert.equal((html.match(/class="hq-win"/g)||[]).length,20,'a Field leader has four rows of five windows');
  const nums=[...html.matchAll(/(?:x|cx|y|cy)="(-?[\d.]+)"/g)].map(m=>Number(m[1]));assert(nums.every(v=>v>=0&&v<=320),'every shape stays inside the drawing');assert(/Field leader · 3 of 3 upgrades · 3 specialists · /.test(html));
  const main=html.match(/class="hq-main" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/).slice(1).map(Number);assert.deepEqual(main,[42,12,236,84],'the main building grows with the standing');assert.doesNotMatch(html,/hq-sign/,'no sign without a company name');assert.match(make({reputation:5,company:'Nova <Frontier> Labs Incorporated'}).labHqHtml(),/<text class="hq-sign" x="160" y="[\d.]+" text-anchor="middle">Nova &lt;Frontier&gt; La<\/text>/,'the sign shows the first 18 characters of the name, escaped');
  assert(mom.includes("title.insertAdjacentHTML('afterend',labHqHtml())"),'the lab sits under the models panel title');assert(/\.lab-hq svg\{display:block;width:100%;height:auto;max-height:150px\}/.test(mcss))}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);return mom.slice(i,mom.indexOf('\n',i))};
  const state={started:true,day:1,models:[]};let saves=0;
  const api=new Function('state','save','render',`${line('const WHATS_NEW=')};${grab(mom,'whatsNewDue')};${grab(mom,'whatsNewHtml')};${grab(mom,'closeWhatsNew')};return {whatsNewHtml,closeWhatsNew}`)(state,()=>{saves++},()=>{});
  assert.equal(api.whatsNewHtml(),'','a brand-new lab sees no update card');state.day=5;
  const html=api.whatsNewHtml();assert.match(html,/^<div class="whats-new" data-new="lab-league"><div class="wn-head"><span>NEW IN THIS UPDATE<\/span><button data-testid="new-close" onclick="closeWhatsNew\(\)"/);assert.equal((html.match(/<li>/g)||[]).length,4);
  api.closeWhatsNew();assert.equal(state.seenNew,'lab-league');assert.equal(api.whatsNewHtml(),'','Got it hides the card for good');assert.equal(saves,1);
  const st2={day:9,cashM:1,marketWeek:2,marketLots:0};const cheap=new Function('state',`const COMPUTE_PRICES=[.08,.12,.1,.07,.13,.09,.11,.06],COMPUTE_LOTS_PER_WEEK=2;const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;${grab(mom,'computeMood')};${grab(mom,'lotsLeft')};const computePrice=d=>COMPUTE_PRICES[(weekNumber(d)-1)%8];${grab(mom,'cheapComputeNow')};return cheapComputeNow`)(st2);
  assert.equal(cheap(),false,'week 2 at $0.12M is not cheap');st2.day=22;assert.equal(cheap(),true,'week 4 at $0.07M is cheap');st2.marketWeek=4;st2.marketLots=2;assert.equal(cheap(),false,'no lots left');st2.marketLots=0;st2.cashM=.05;assert.equal(cheap(),false,'too little cash');
  assert(mom.includes("DECISION_SELECTORS.push('.compute-market.cheap-now');"));assert(/\.whats-new \.wn-head button\{flex:0 0 auto;width:auto;white-space:nowrap;min-height:44px/.test(mcss),'Got it keeps its width beside the label')}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);return mom.slice(i,mom.indexOf('\n',i))};
  const state={day:113,models:[1,2],reputation:40,codeLab:{rewarded:{a:1,b:1}}};const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const api=new Function('state','weekNumber',`${line('const SEASON_GOALS=')};${grab(mom,'seasonOf')};${grab(mom,'checkSeason')};${grab(mom,'seasonGoal')};${grab(mom,'seasonProgress')};${grab(mom,'recapSeasonLine')};return {checkSeason,seasonGoal,seasonProgress,recapSeasonLine}`)(state,weekNumber);
  assert.equal(api.seasonGoal(5)[2],'Fix 5 new Code Lab bugs');assert.equal(api.seasonGoal(7)[0],'bugs');assert.equal(api.seasonGoal(8)[2],'Ship 2 models','the goals cycle after seven seasons');
  api.checkSeason();assert.deepEqual(state.season,{n:5,models:2,reputation:40,bugs:2,claimed:false});assert.equal(api.seasonProgress(),0);
  state.codeLab.rewarded.c=1;state.codeLab.rewarded.d=1;state.reputation=50;assert.equal(api.seasonProgress(),2,'only new Code Lab fixes count toward a bug season');
  assert.equal(api.recapSeasonLine(),'<p class="wr-season">Season 5: fix 5 new Code Lab bugs · 2 of 5 · 28 days left</p>','the recap keeps Code Lab capitalized')}
{const mom=read('momentum.js'),mcss=read('momentum.css');
  const state={models:[],seasonsWon:2,contractsDone:1,honors:{claimed:{a:1,b:1,c:1}},codeLab:{rewarded:{x:1}}};
  const api=new Function('state',`${grab(mom,'labRecords')};${grab(mom,'labRecordsHtml')};return {labRecords,labRecordsHtml}`)(state);
  assert.equal(api.labRecordsHtml(),'','no records before the first model');
  state.models=[{score:40,rival:50},{score:61.6,rival:50},{score:70,rival:60},{score:55,rival:65},{score:72,rival:70}];
  assert.deepEqual(api.labRecords(),[['Models shipped',5],['Best model score',72],['Longest win run over Helix',2],['Seasons won',2],['Contracts delivered',1],['Honors claimed',3],['Code Lab bugs fixed',1]]);
  const html=api.labRecordsHtml();assert.match(html,/^<details class="lab-records"><summary><b>Lab records<\/b><span>Best score 72 · 5 models shipped<\/span><\/summary><dl>/);assert.match(html,/<dt>Longest win run over Helix<\/dt><dd>2<\/dd>/);
  assert(mom.includes("honors.insertAdjacentHTML('beforebegin',html)}};\nensureMomentum()")||mom.includes("const recordsRender=render;"));assert(/\.lab-records summary\{display:grid;gap:2px;min-height:44px/.test(mcss))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);return mom.slice(i,mom.indexOf('\n',i))};
  const state={day:3,research:0,specialists:{scientist:1,infra:1},feed:[]};const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const api=new Function('state','log','weekNumber',`${line('const SPECIALISTS=')};${grab(mom,'hasSpecialist')};${grab(mom,'fullTeam')};${grab(mom,'payTeamBonus')};return {fullTeam,payTeamBonus}`)(state,m=>state.feed.unshift(m),weekNumber);
  assert.equal(api.fullTeam(),false);assert.equal(api.payTeamBonus(),false,'two specialists pay no team bonus');
  state.specialists.pr=1;assert.equal(api.payTeamBonus(),false,'the week the team completes only starts the count');assert.equal(state.teamBonusWeek,1);
  state.day=22;assert.equal(api.payTeamBonus(),true);assert.equal(state.research,3,'three weeks later pays three');assert.match(state.feed[0],/^🧑‍💼 Your full specialist team added \+3 research insight for week 4\.$/);assert.equal(api.payTeamBonus(),false,'once a week')}
{const mom=read('momentum.js');const f=new Function(`${grab(mom,'visitDotsHtml')};return visitDotsHtml`)();
  let h=f(3);assert.equal((h.match(/class="on/g)||[]).length,3);assert.match(h,/aria-label="Return day 3 of 7 toward the \+3 day"/);assert.equal((h.match(/ big"/g)||[]).length,1,'the seventh dot is the big one');
  assert.equal((f(7).match(/class="on/g)||[]).length,7);assert.equal((f(8).match(/class="on/g)||[]).length,1,'day 8 starts a new week of dots');
  assert(mom.includes("return h.replace(/<\\/div>$/,visitDotsHtml(state.returnVisit.n)+'</div>')"))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);return mom.slice(i,mom.indexOf('\n',i))};
  const evs=mom.slice(mom.indexOf('const LAB_EVENTS=['),mom.indexOf('];',mom.indexOf('const LAB_EVENTS=['))+2);
  const state={day:36,reputation:3,employees:10,cashM:1,compute:0,research:0,labEvent:{id:'leak',week:6},specialists:{safety:1},feed:[]};let saves=0;
  const api=new Function('state','log','save','render','money','fmt',`${evs};${line('const EVENT_WORDS=')};${grab(mom,'eventPhrase')};${grab(mom,'canAfford')};${grab(mom,'isPromoted')};const hasSpecialist=id=>!!state.specialists?.[id];${grab(mom,'answerLabEvent')};${line('const safetyAnswer=')};${line('answerLabEvent=function(c){const e=state.labEvent&&LAB_EVENTS.find(x=>x.id===state.labEvent.id);if(c!==')};return {answerLabEvent}`)(state,m=>state.feed.unshift(m),()=>{saves++},()=>{},v=>'$'+Number(v).toFixed(2)+'M',v=>Number(v).toLocaleString('en-US'));
  api.answerLabEvent('pass');assert.equal(state.reputation,3,'the safety lead covers the reputation a pass would cost');assert.equal(state.labEvent,null);assert.match(state.feed[0],/^🧑‍💼 Your safety lead covered the cost of passing\.$/);
  state.labEvent={id:'poach',week:10};state.promoted={safety:1};api.answerLabEvent('pass');assert.deepEqual([state.employees,state.reputation],[10,4],'promoted, it also pays +1 reputation');assert.match(state.feed[0],/covered the cost of passing and earned \+1 reputation\.$/);
  state.labEvent={id:'vendor',week:11};api.answerLabEvent('take');assert.deepEqual([state.cashM,state.compute],[.7,3000],'taking an event is unchanged');
  const sp=new Function('state',`${line('const LAB_TIERS=')};${grab(mom,'labTier')};${line('const SPECIALISTS=')};${grab(mom,'specialistReady')};return SPECIALISTS.filter(specialistReady).map(s=>s[0])`);
  assert.deepEqual(sp({reputation:5}),['scientist','infra','pr'],'the safety lead waits for Established lab');assert.deepEqual(sp({reputation:30}),['scientist','infra','pr','safety'])}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1,esc=x=>String(x);
  // Next standing preview
  const ns=new Function('state',`${line('const LAB_TIERS=')};${line('const SPECIALISTS=')};${grab(mom,'labTier')};${grab(mom,'roleName')};${grab(mom,'aRole')};${grab(mom,'nextUnlocks')};${grab(mom,'nextStandingHtml')};return {nextUnlocks,nextStandingHtml}`);
  const st={reputation:6};const a=ns(st);assert.deepEqual(a.nextUnlocks(2),['lab upgrades']);assert.deepEqual(a.nextUnlocks(3),['a safety lead']);assert.deepEqual(a.nextUnlocks(1),['specialists to hire']);
  assert.equal(a.nextStandingHtml(),'<p class="lt-next" data-next-tier="2">At Rising lab: +2 research insight and lab upgrades</p>');
  st.reputation=200;assert.equal(a.nextStandingHtml(),'','the top standing has nothing next');st.reputation=0;assert.equal(a.nextStandingHtml(),'<p class="lt-next" data-next-tier="1">At Seed-stage lab: +1 research insight and specialists to hire</p>');
  assert.ok(mom.includes("labTierHtml=function(){const h=nextTierHtml();const extra=nextStandingHtml();return extra?h.replace(/<\\/div>$/,extra+'</div>'):h};"),'the next standing line sits inside the lab tier');
  // Team morale
  const ms={day:1,crunches:0,feed:[]};const mo=new Function('state','log','weekNumber',`${line('const MORALE_MAX=')};${grab(mom,'morale')};${grab(mom,'restMorale')};return {morale,restMorale}`)(ms,m=>ms.feed.unshift(m),weekNumber);
  assert.equal(mo.morale(),5,'a new lab starts at full morale');assert.equal(mo.restMorale(),false,'the first look only starts the week count');assert.equal(ms.moraleWeek,1);
  ms.morale=1;ms.day=15;assert.equal(mo.restMorale(),true);assert.equal(ms.morale,3,'two weeks bring back two');assert.equal(ms.feed[0],'🙂 Team morale is back to 3 of 5.');assert.equal(mo.restMorale(),false,'once a week');
  ms.day=50;ms.morale=5;const n=ms.feed.length;mo.restMorale();assert.equal(ms.morale,5,'morale never passes 5');assert.equal(ms.feed.length,n,'full morale logs nothing');
  assert.match(mom,/canCrunch=function\(r\)\{return moraleCanCrunch\(r\)&&morale\(\)>=MORALE_CRUNCH\};/);assert.match(mom,/<b>Team is tired<\/b><small>Morale \$\{morale\(\)\} of \$\{MORALE_MAX\}\. An all-nighter needs \$\{MORALE_CRUNCH\}, and morale comes back 1 a week\.<\/small>/);
  assert.match(mom,/state\.morale=Math\.max\(0,morale\(\)-MORALE_CRUNCH\);log\(`😮‍💨 Team morale fell to \$\{state\.morale\} of \$\{MORALE_MAX\}\. It comes back 1 a week\.`\)/);
  // Lab league
  const ls={company:'Orbit',day:8,models:[{score:70,rival:72},{score:78,rival:76}],reputation:4,feed:[]};const lg=new Function('state','log','weekNumber','esc',`${line('const LEAGUE_LABS=')};${grab(mom,'leagueBoost')};${grab(mom,'leagueRows')};${grab(mom,'leagueRank')};${grab(mom,'leagueHtml')};${grab(mom,'checkLeagueTop')};return {leagueRows,leagueRank,leagueHtml,checkLeagueTop}`)(ls,m=>ls.feed.unshift(m),weekNumber,esc);
  assert.deepEqual(lg.leagueRows(),[['Orbit',78,true],['Helix',76,false],['Northwind AI',73,false],['Quill Labs',69,false]]);assert.equal(lg.leagueRank(),1);
  assert.equal(lg.checkLeagueTop(),true);assert.equal(ls.reputation,6);assert.equal(ls.feed[0],'🏆 Orbit leads the lab league for the first time: +2 reputation.');assert.equal(lg.checkLeagueTop(),false,'the league bonus pays once');
  ls.models.push({score:60,rival:84});assert.equal(lg.leagueRank(),3,'Helix and Northwind pass a lab whose best is 78');assert.match(lg.leagueHtml(),/^<div class="lab-league" data-rank="3"><div class="lg-head"><b>Lab league<\/b><span>You are #3 of 4<\/span><\/div><ol><li><span>1<\/span><b>Helix<\/b><i>84<\/i><\/li>/);
  ls.models=[];assert.equal(lg.leagueHtml(),'','no league before the first model');
  assert.ok(mom.includes('render=function(){if(state.started&&checkLeagueTop())save();leagueRender();'),'reaching the top between ships also pays the league bonus');
  // Weekly focus
  const fs={day:3,models:[{score:50}],research:0,cashM:1,reputation:0,feed:[]};let fsaves=0;const fo=new Function('state','log','weekNumber','save','render','eventPhrase',`${line('const LAB_FOCI=')};${grab(mom,'focusOf')};${grab(mom,'payFocus')};${grab(mom,'chooseFocus')};${grab(mom,'focusHtml')};return {payFocus,chooseFocus,focusHtml}`)(fs,m=>fs.feed.unshift(m),weekNumber,()=>{fsaves++},()=>{},(o,sg)=>Object.entries(o).map(([k,v])=>sg+v+' '+k).join(', '));
  assert.match(fo.focusHtml(),/^<div class="lab-focus" data-focus=""><div class="lf-head"><b>Lab focus<\/b><span>Pick one\. It pays at the start of each week\.<\/span>/);assert.equal(fo.payFocus(),false,'no focus pays nothing');
  fo.chooseFocus('revenue');assert.equal(fs.labFocus,'revenue');assert.equal(fs.focusWeek,1);assert.equal(fsaves,1);assert.equal(fs.feed[0],'🎯 Lab focus set to revenue: +$0.20M cash a week.');
  fs.day=22;assert.equal(fo.payFocus(),true);assert.equal(fs.cashM,1.6,'three weeks of revenue focus');assert.equal(fs.feed[0],'🎯 Revenue focus paid for week 4: +0.6 cashM.');assert.equal(fo.payFocus(),false);
  fo.chooseFocus('research');assert.equal(fs.focusWeek,4,'switching keeps the week count');assert.match(fo.focusHtml(),/data-testid="focus-research" aria-pressed="true"/);fo.chooseFocus('nope');assert.equal(fs.labFocus,'research');
  fs.models=[];assert.equal(fo.focusHtml(),'','the focus card waits for the first model');
  // Trophy shelf
  const tr=new Function('esc',`${grab(mom,'hqTrophiesSvg')};return hqTrophiesSvg`)(esc);assert.equal(tr({tier:0,trophies:0}),'');const svg=tr({tier:2,trophies:3});assert.match(svg,/^<g class="hq-trophies" data-hq-trophies="3">/);assert.equal((svg.match(/class="hq-trophy"/g)||[]).length,3);assert.match(svg,/M145\.5 31h7/,'cups sit on the roof, centred');
  assert.match(mom,/p\.trophies=Math\.min\(6,Object\.keys\(state\.honors\?\.claimed\|\|\{\}\)\.length\)/);
  // Helix challenge
  const hs={season:{n:2},models:[{score:61}],reputation:1,feed:[]};const hc=new Function('state','log',`${grab(mom,'bestScore')};${grab(mom,'seasonTarget')};${grab(mom,'helixChallengeHtml')};${grab(mom,'checkHelixChallenge')};return {seasonTarget,helixChallengeHtml,checkHelixChallenge}`)(hs,m=>hs.feed.unshift(m));
  assert.equal(hc.seasonTarget(),64);assert.equal(hs.season.target,64,'the target is fixed for the season');hs.models.push({score:70});assert.equal(hc.seasonTarget(),64);
  assert.equal(hc.checkHelixChallenge({name:'Orbit-2',score:64}),false,'tying the target is not enough');assert.equal(hc.checkHelixChallenge({name:'Orbit-3',score:65}),true);assert.equal(hs.reputation,3);assert.equal(hs.feed[0],'⚔️ Helix challenge won: Orbit-3 scored above 64. +2 reputation.');assert.equal(hc.checkHelixChallenge({name:'x',score:99}),false,'once a season');
  assert.equal(hc.helixChallengeHtml(),'<p class="sg-helix" data-target="64" data-beat="1">Helix challenge won: you shipped a model above 64.</p>');
  for(const sel of ['.hud .lab-tier .lt-next','.lab-league li.me','.lab-focus .lf-opts button[aria-pressed="true"]','.lab-hq .hq-trophy path','.season-goal .sg-helix'])assert.ok(mcss.includes(sel+'{')||mcss.includes(sel+','),sel)}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const signed=(v)=>(v>0?'+':'')+v;let saves=0;
  const sr={seasonRecap:{n:2,models:3,reputation:5,goal:true,helix:false,rank:2}};const api=new Function('state','signed','save','render',`${grab(mom,'seasonRecapHtml')};${grab(mom,'closeSeasonRecap')};return {seasonRecapHtml,closeSeasonRecap}`)(sr,signed,()=>{saves++},()=>{});
  const h=api.seasonRecapHtml();assert.match(h,/^<div class="season-recap" data-season-recap="2"><div class="sr-head"><span>SEASON 2 RECAP<\/span><button data-testid="season-recap-close"/);
  assert.ok(h.includes('<div><dt>Models shipped</dt><dd>3</dd></div><div><dt>Reputation</dt><dd>+5</dd></div><div><dt>Season goal</dt><dd>Claimed</dd></div><div><dt>Helix challenge</dt><dd>Missed</dd></div><div><dt>League rank</dt><dd>#2</dd></div>'));
  api.closeSeasonRecap();assert.equal(sr.seasonRecap,null);assert.equal(saves,1);assert.equal(api.seasonRecapHtml(),'');
  assert.ok(mom.includes("state.seasonRecap={n:old.n,models:Math.max(0,(state.models||[]).length-(Number(old.models)||0)),reputation:(Number(state.reputation)||0)-(Number(old.reputation)||0),goal:!!old.claimed,helix:!!old.beat,rank:leagueRank()||0,best:Math.round((state.models||[]).slice(Number(old.models)||0).reduce((a,m)=>Math.max(a,Number(m.score)||0),0))}"),'the recap reads the season that just ended');
  const ws={company:'Orbit',day:8,models:[{score:70,rival:80}]};const weekNumber=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;
  const lg=new Function('state','weekNumber',`${line('const LEAGUE_LABS=')};${grab(mom,'leagueBoost')};${grab(mom,'leagueRows')};${grab(mom,'leagueRank')};${grab(mom,'recapLeagueLine')};${grab(mom,'trackLeagueBest')};return {recapLeagueLine,trackLeagueBest}`)(ws,weekNumber);
  assert.equal(lg.recapLeagueLine(),'<p class="wr-league">Lab league: #4 of 4</p>');assert.equal(lg.trackLeagueBest(),true);assert.equal(ws.leagueBest,4);assert.equal(lg.trackLeagueBest(),false,'the same place is not a new best');
  ws.models.push({score:90,rival:80});assert.equal(lg.recapLeagueLine(),'<p class="wr-league">Lab league: you lead</p>');assert.equal(lg.trackLeagueBest(),true);assert.equal(ws.leagueBest,1);
  ws.models=[];assert.equal(lg.recapLeagueLine(),'');assert.equal(lg.trackLeagueBest(),false);
  assert.ok(mom.includes(`DECISION_SELECTORS.push('.lab-focus[data-focus=""]');`));assert.ok(mom.includes("rows.push(['Best lab league place',b?`#${b}`:'None yet'])"));
  for(const sel of ['.season-recap .sr-head button','.week-recap .wr-league'])assert.ok(mcss.includes(sel+'{'),sel)}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const money=n=>`$${Number(n).toFixed(2)}M`;let saves=0;
  // Team dinner
  const ds={morale:1,cashM:.5,feed:[]};const d=new Function('state','log','money','save','render',`${line('const MORALE_MAX=')};${grab(mom,'morale')};${line('const DINNER_COST_M=')};${grab(mom,'teamDinner')};${grab(mom,'dinnerHtml')};return {teamDinner,dinnerHtml}`)(ds,m=>ds.feed.unshift(m),money,()=>{saves++},()=>{});
  assert.equal(d.dinnerHtml(),'<button class="team-dinner" data-testid="team-dinner" onclick="teamDinner()"><b>Team dinner</b><small>Morale back to 5 for $0.20M</small></button>');
  d.teamDinner();assert.equal(ds.morale,5);assert.equal(ds.cashM,.3);assert.equal(ds.feed[0],'🍜 Team dinner for $0.20M: morale is back to 5 of 5.');assert.equal(saves,1);assert.equal(d.dinnerHtml(),'','a rested team needs no dinner');d.teamDinner();assert.equal(ds.cashM,.3,'no dinner at full morale');
  ds.morale=0;ds.cashM=.1;assert.match(d.dinnerHtml(),/ disabled><b>Team dinner<\/b><small>Needs \$0\.20M cash<\/small>/);d.teamDinner();assert.equal(ds.morale,0,'no dinner without the cash');
  // League moves
  const ls={company:'Orbit',day:8,models:[{score:70,rival:80}],feed:[]};const weekNumber=x=>Math.floor(Math.max(0,(Number(x)||1)-1)/7)+1;
  const lm=new Function('state','log','weekNumber',`${line('const LEAGUE_LABS=')};${grab(mom,'leagueBoost')};${grab(mom,'leagueRows')};${grab(mom,'leagueRank')};${grab(mom,'checkLeagueMove')};return checkLeagueMove`)(ls,m=>ls.feed.unshift(m),weekNumber);
  assert.equal(lm(),true,'the first look stores your place');assert.equal(ls.leagueLast,4);assert.equal(ls.feed.length,0);assert.equal(lm(),false);
  ls.models.push({score:90,rival:80});assert.equal(lm(),true);assert.equal(ls.feed[0],'📈 You moved up to #1 in the lab league.');
  ls.models.push({score:60,rival:95});assert.equal(lm(),true);assert.equal(ls.feed[0],'📉 You slipped to #3 in the lab league.');
  // Pennant
  const pn=new Function(`${grab(mom,'hqPennantSvg')};return hqPennantSvg`)();assert.equal(pn({tier:0,leader:false}),'');assert.equal(pn({tier:0,leader:true}),'<g class="hq-pennant" data-hq="leader"><path class="hq-line" d="M198 54v-12"/><path d="M198 42l12 3.5-12 3.5z"/></g>');
  // Talent focus
  const fs={day:1,labFocus:'talent',feed:[]};const fo=new Function('state','log','weekNumber','eventPhrase',`${line('const MORALE_MAX=')};${grab(mom,'morale')};${line('const LAB_FOCI=')};${grab(mom,'focusOf')};${grab(mom,'payFocus')};return {payFocus,LAB_FOCI}`)(fs,m=>fs.feed.unshift(m),weekNumber,(o,sg)=>Object.entries(o).map(([k,v])=>sg+v+' '+k).join(', '));
  assert.equal(fo.LAB_FOCI.length,4);fs.focusWeek=1;fs.day=8;assert.equal(fo.payFocus(),true);assert.equal(fs.morale,5,'an unset morale is full and stays at 5');
  fs.morale=1;fs.day=22;fo.payFocus();assert.equal(fs.morale,3,'two weeks of talent focus bring back two');
  // Honors
  assert.match(mom,/\{id:'league',name:'League leader',goal:'Lead the lab league',need:1,stat:'league',insight:2,rep:3\}/);assert.match(mom,/\{id:'challenger',name:'Challenger',goal:'Win 2 Helix challenges',need:2,stat:'challenges',insight:3,rep:3\}/);
  assert.ok(mom.includes("if(k==='league')return state.leagueTop?1:0;if(k==='challenges')return Number(state.challengesWon)||0;"));assert.ok(mom.includes('s.beat=true;state.challengesWon=(Number(state.challengesWon)||0)+1;'));
  for(const sel of ['.run-crunch.tired .team-dinner','.lab-hq .hq-pennant path:not(.hq-line)'])assert.ok(mcss.includes(sel+'{'),sel);assert.ok(mcss.includes('@media (min-width:480px){.lab-focus .lf-opts{grid-template-columns:repeat(2,minmax(0,1fr))}'));assert.ok(mcss.includes('@media (min-width:720px){.lab-focus .lf-opts{grid-template-columns:repeat(4,minmax(0,1fr))}}'))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const money=n=>`$${Number(n).toFixed(2)}M`,weekNumber=x=>Math.floor(Math.max(0,(Number(x)||1)-1)/7)+1;
  const st={company:'Orbit',day:3,cashM:1,models:[{score:90,rival:80}],feed:[]};
  const api=new Function('state','log','weekNumber','money',`${line('const LEAGUE_LABS=')};${line('const LEAGUE_PRIZE_M=')};${grab(mom,'leagueBoost')};${grab(mom,'leagueRows')};${grab(mom,'leagueRank')};${grab(mom,'leagueNewsLine')};${grab(mom,'payLeague')};return {leagueNewsLine,payLeague}`)(st,m=>st.feed.unshift(m),weekNumber,money);
  assert.equal(api.leagueNewsLine(2),'📰 Northwind AI shipped a model scoring 76.');assert.equal(api.payLeague(),false,'the first look starts the week count');assert.equal(st.leagueWeek,1);
  st.day=8;assert.equal(api.payLeague(),true);assert.equal(st.cashM,1.1);assert.deepEqual(st.feed.slice(0,2),['🏆 League prize for week 2: +$0.10M for #1.','📰 Northwind AI shipped a model scoring 77.']);assert.equal(api.payLeague(),false,'once a week');
  st.models.push({score:60,rival:95});st.day=15;api.payLeague();assert.equal(st.feed[0],'📰 Quill Labs shipped a model scoring 84.','third place pays nothing');assert.equal(st.cashM,1.1);
  st.models=[];st.day=22;assert.equal(api.payLeague(),false,'no league before the first model');
  assert.ok(mom.includes("head.textContent+=` · #1 pays ${money(LEAGUE_PRIZE_M[0])} a week, #2 ${money(LEAGUE_PRIZE_M[1])}`"))}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const money=n=>`$${Number(n).toFixed(2)}M`;
  const st={focusPaid:{research:3,cashM:.4,morale:0}};const fp=new Function('state','money',`${line('const FOCUS_UNITS=')};${grab(mom,'focusPaidLine')};return focusPaidLine`)(st,money);
  assert.equal(fp(),'<p class="lf-paid">Paid so far: +3 insight, +$0.40M cash</p>');st.focusPaid={};assert.equal(fp(),'');
  const ls={company:'Orbit',day:8,models:[{score:90,rival:80}],leagueWeekRank:3};const weekNumber=x=>Math.floor(Math.max(0,(Number(x)||1)-1)/7)+1;
  const tr=new Function('state','weekNumber',`${line('const LEAGUE_LABS=')};${grab(mom,'leagueBoost')};${grab(mom,'leagueRows')};${grab(mom,'leagueRank')};${grab(mom,'leagueTrend')};return leagueTrend`)(ls,weekNumber);
  assert.equal(tr(),'▲2');ls.leagueWeekRank=1;assert.equal(tr(),'');ls.models.push({score:60,rival:95});assert.equal(tr(),'▼2');
  assert.ok(mom.includes('state.leagueWeek=w;state.leagueWeekRank=leagueRank();'));assert.ok(mom.includes("state.focusPaid ||= {};"));
  for(const sel of ['.lab-focus .lf-paid','.lab-league .lg-trend.up'])assert.ok(mcss.includes(sel+'{'),sel)}
{const rp=read('replayability.js');assert.ok(rp.includes('return out};if(state.started)ensure();requestAnimationFrame(decorateFounder);'),'a started save rebuilds its replay layer when the script loads, like the campaign, balance and realism layers, instead of waiting for the next render')}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const money=n=>`$${Number(n).toFixed(2)}M`,weekNumber=x=>Math.floor(Math.max(0,(Number(x)||1)-1)/7)+1,esc=x=>String(x);let saves=0;
  const st={company:'Orbit',day:22,cashM:1,models:[{score:90,rival:80}],feed:[]};
  const api=new Function('state','log','weekNumber','money','esc','save','render',`${line('const LEAGUE_LABS=')};${grab(mom,'leagueBoost')};${grab(mom,'leagueRows')};${grab(mom,'leagueRank')};${line('const LICENSE_CASH_M=')};${grab(mom,'checkLicenseOffer')};${grab(mom,'licenseLead')};${grab(mom,'licenseHtml')};${grab(mom,'answerLicense')};return {leagueRows,checkLicenseOffer,licenseHtml,answerLicense}`)(st,m=>st.feed.unshift(m),weekNumber,money,esc,()=>{saves++},()=>{});
  assert.equal(api.checkLicenseOffer(),true,'week 4 while leading brings an offer');assert.deepEqual(st.licenseOffer,{week:4,lab:'Northwind AI'});assert.equal(api.checkLicenseOffer(),false,'one offer at a time');
  assert.match(api.licenseHtml(),/^<div class="license-offer" data-license="Northwind AI"><div class="lo-head"><span>WEEK 4 OFFER<\/span><b>Northwind AI wants to license your best model<\/b>/);assert.ok(api.licenseHtml().includes('<small>+$0.40M now, and Northwind AI gains 4 points for 4 weeks</small>'));assert.ok(api.licenseHtml().includes('<p class="lo-lead">You lead Northwind AI by 11, so the boost leaves you ahead.</p>'),'90 vs 79 = round(80 × .94) + 4 % 5');
  const before=api.leagueRows().find(r=>r[0]==='Northwind AI')[1];api.answerLicense('take');assert.equal(st.cashM,1.4);assert.deepEqual(st.leagueBoost['Northwind AI'],{pts:4,until:7});assert.equal(st.feed[0],'🤝 Licensed your best model to Northwind AI: +$0.40M. Northwind AI gains 4 league points until week 7.');assert.equal(st.licenseOffer,null);assert.equal(saves,1);
  assert.equal(api.leagueRows().find(r=>r[0]==='Northwind AI')[1],before+4,'the licensed lab gains 4 points');st.day=50;assert.equal(api.leagueRows().find(r=>r[0]==='Northwind AI')[1],Math.round(80*.94)+(8%5),'the boost ends after its weeks');
  assert.equal(api.checkLicenseOffer(),true);assert.equal(st.licenseOffer.lab,'Quill Labs');st.day=57;assert.equal(api.checkLicenseOffer(),true,'an unanswered offer expires with its week');assert.equal(st.licenseOffer,null);
  st.day=78;st.models.push({score:50,rival:99});assert.equal(api.checkLicenseOffer(),false,'no offer while trailing');
  st.licenseOffer={week:13,lab:'Quill Labs'};api.answerLicense('pass');assert.equal(st.feed[0],'🤝 You kept your best model to yourself; Quill Labs looks elsewhere.');
  assert.ok(mom.includes("DECISION_SELECTORS.push('.license-offer');"));assert.ok(mom.includes('if(k===1)state.weeksTop=(Number(state.weeksTop)||0)+1;'));assert.match(mom,/\{id:'reign',name:'Long reign',goal:'Lead the lab league for 4 weeks',need:4,stat:'weeksTop',insight:3,rep:4\}/);
  assert.ok(mom.includes("const add=` · morale ${m} of ${MORALE_MAX}`;"));assert.ok(mom.includes("rows.push(['Weeks leading the league',Number(state.weeksTop)||0])"));
  for(const sel of ['.license-offer .lo-opts button','.license-offer .lo-head b'])assert.ok(mcss.includes(sel+'{'),sel)}
{const mom=read('momentum.js'),mcss=read('momentum.css');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const weekNumber=x=>Math.floor(Math.max(0,(Number(x)||1)-1)/7)+1,esc=x=>String(x);let saves=0,renders=0;
  const st={company:'Orbit',day:22,models:[{score:70,rival:80}],feed:[],honors:{claimed:{}}};
  const api=new Function('state','log','weekNumber','esc','save','render',`${line('const LEAGUE_LABS=')};${grab(mom,'leagueBoost')};${grab(mom,'leagueRows')};${grab(mom,'leagueGapLine')};${line('const LAB_PAINTS=')};${grab(mom,'honorsClaimed')};${grab(mom,'paintOf')};${grab(mom,'paintLab')};${grab(mom,'paintsHtml')};return {leagueRows,leagueGapLine,paintOf,paintLab,paintsHtml}`)(st,m=>st.feed.unshift(m),weekNumber,esc,()=>{saves++},()=>{renders++});
  assert.deepEqual(api.leagueRows().map(r=>r[0]),['Helix','Northwind AI','Quill Labs','Orbit']);assert.equal(api.leagueGapLine(),'Pass Quill Labs: 2 more points','Quill Labs has 70 + 4 % 3 = 71, so you need 72');
  st.models[0].score=99;assert.equal(api.leagueGapLine(),'Helix is 19 points behind you');st.models[0].score=80;assert.equal(api.leagueGapLine(),'Helix is level with you','ties list you first');
  assert.equal(api.paintOf(),'night');assert.equal(api.paintLab('forest'),false,'forest needs 4 honors');assert.equal(api.paintLab('sand'),true);assert.equal(st.labPaint,'sand');assert.equal(st.feed[0],'🎨 You painted the lab sandstone.');assert.equal(saves,1);assert.equal(api.paintLab('sand'),false,'already that color');
  const h=api.paintsHtml();assert.match(h,/^<div class="hq-paints"><div class="hq-swatches" role="group" aria-label="Lab color">/);assert.ok(h.includes(`<button class="hq-paint on" data-paint="sand" aria-pressed="true" aria-label="Sandstone" onclick="paintLab('sand')"><i></i></button>`));assert.ok(h.includes('<span class="hq-paint locked" data-paint="forest" role="img" aria-label="Forest, unlocks at 4 honors"><i></i><b>4</b></span>'));assert.ok(h.endsWith('<p class="hq-paint-cap">Lab color: Sandstone · Forest opens at 4 honors</p></div>'));
  st.honors.claimed={a:1,b:1,c:1,d:1};assert.equal(api.paintLab('forest'),true);st.labPaint='gold';assert.equal(api.paintOf(),'night','a locked color falls back to night');
  assert.ok(mom.includes("h.replace('</div><ol>',`</div><p class=\"lg-gap\">${g}</p><ol>`)"));assert.ok(mom.includes("rows.push(['Models licensed',Number(state.licenses)||0])"));
  st.honors.claimed={a:1,b:1,c:1,d:1,e:1,f:1,g:1,h:1,i:1,j:1,k:1,l:1};assert.ok(api.paintsHtml().endsWith('<p class="hq-paint-cap">Lab color: Gold</p></div>'),'gold opens at 12 honors and nothing is left to unlock');
  for(const sel of ['.lab-league .lg-gap','.hq-swatches','.hq-paint','.hq-paint b','.hq-paint-cap','.hq-paint.on','.hq-paint.locked','.lab-hq[data-hq-paint="gold"] .hq-main'])assert.ok(mcss.includes(sel+'{'),sel)}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const api=new Function(`${line('const LAB_PAINTS=')};${grab(mom,'paintsUnlocked')};return {paintsUnlocked}`)();
  assert.deepEqual(api.paintsUnlocked(3,4),['Forest']);assert.deepEqual(api.paintsUnlocked(4,5),[]);assert.deepEqual(api.paintsUnlocked(7,12),['Crimson','Gold']);
  assert.ok(mom.includes("log(`🎨 New lab color unlocked: ${n.join(', ')}. Pick it under your lab drawing.`)"))}
{const mom=read('momentum.js'),mcss=read('momentum.css');const weekNumber=x=>Math.floor(Math.max(0,(Number(x)||1)-1)/7)+1;
  const st={day:50,feed:[],leagueBoost:{'Northwind AI':{pts:4,until:7},'Quill Labs':{pts:4,until:9}}};
  const api=new Function('state','log','weekNumber',`${grab(mom,'recordSeason')};${grab(mom,'seasonHistoryHtml')};${grab(mom,'endLeagueBoosts')};return {recordSeason,seasonHistoryHtml,endLeagueBoosts}`)(st,m=>st.feed.unshift(m),weekNumber);
  assert.equal(api.seasonHistoryHtml(),'');assert.equal(api.recordSeason({n:1,models:3,best:72,rank:2}),true);assert.equal(api.recordSeason({n:1,models:3,best:72,rank:2}),false,'one row per season');api.recordSeason({n:2,models:1,best:0,rank:0});
  assert.equal(api.seasonHistoryHtml(),'<table class="season-history"><caption>Season history</caption><thead><tr><th scope="col">Season</th><th scope="col">Models</th><th scope="col">Best</th><th scope="col">League</th></tr></thead><tbody><tr><td>2</td><td>1</td><td>–</td><td>–</td></tr><tr class="best"><td>1</td><td>3</td><td>72</td><td>#2</td></tr></tbody></table>');
  for(let n=3;n<=14;n++)api.recordSeason({n,models:1,best:60,rank:1});assert.equal(st.seasonHistory.length,12,'keeps the last twelve seasons');assert.equal(st.seasonHistory[0].n,3);
  assert.equal(api.endLeagueBoosts(),true);assert.deepEqual(Object.keys(st.leagueBoost),['Quill Labs']);assert.equal(st.feed[0],"📉 Northwind AI's license boost ended; its league score is back to its own work.");assert.equal(api.endLeagueBoosts(),false);
  assert.ok(mom.includes("h.replace(/<\\/p>$/,` · ${g}</p>`)"));assert.ok(mom.includes("if(state.seasonRecap)recordSeason(state.seasonRecap);"));
  for(const sel of ['.season-history','.season-history caption','.season-history th,.season-history td'])assert.ok(mcss.includes(sel+'{'),sel)}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const st={day:22,feed:[],weeksTop:3};const api=new Function('state','log',`${line('const AURORA=')};${grab(mom,'checkAurora')};return {checkAurora}`)(st,m=>st.feed.unshift(m));
  assert.equal(api.checkAurora(),false,'three weeks is not enough');st.weeksTop=4;assert.equal(api.checkAurora(),true);assert.equal(st.feed[0],'🌅 Aurora Research joins the lab league after your four weeks on top. They start strong.');assert.equal(api.checkAurora(),false,'joins once');
  assert.ok(mom.includes("rows.push([AURORA[0],Math.round(base*AURORA[1])+(w%AURORA[2]),false])"));assert.ok(mom.includes('.license-offer .lo-lead{')||read('momentum.css').includes('.license-offer .lo-lead{'))}
{const mom=read('momentum.js');const weekNumber=x=>Math.floor(Math.max(0,(Number(x)||1)-1)/7)+1;
  const st={day:29,auroraJoined:true,auroraWeek:5};const api=new Function('state','weekNumber',`${grab(mom,'auroraIsNew')};return {auroraIsNew}`)(st,weekNumber);
  assert.equal(api.auroraIsNew(),true,'week 5 is new');st.day=36;assert.equal(api.auroraIsNew(),true,'week 6 is new');st.day=43;assert.equal(api.auroraIsNew(),false,'week 7 is not');
  assert.match(mom,/\{id:'dawn',name:'Dawn breaker',goal:'Lead a week with Aurora Research in the league',need:1,stat:'auroraBeat',insight:3,rep:4\}/);assert.ok(mom.includes("state.leagueWeekRank===1)state.auroraBeat=(Number(state.auroraBeat)||0)+1"));
  assert.ok(mom.includes(`h.replace('<b>Aurora Research</b>','<b>Aurora Research<em class="lg-new">New</em></b>')`));assert.ok(read('momentum.css').includes('.lab-league .lg-new{'))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const st={reputation:10,feed:[]};const api=new Function('state','log',`${line('const TITLE_REP=')};${grab(mom,'awardTitle')};return {awardTitle}`)(st,m=>st.feed.unshift(m));
  assert.equal(api.awardTitle({n:1,rank:2}),false,'second place wins nothing');assert.equal(api.awardTitle({n:2,rank:1}),true);assert.equal(st.reputation,13);assert.equal(st.leagueTitles,1);assert.equal(st.feed[0],'🏆 Season 2 league champion: +3 reputation. 1 title so far.');
  assert.equal(api.awardTitle({n:2,rank:1}),false,'one title per season');assert.equal(api.awardTitle({n:3,rank:1}),true);assert.equal(st.reputation,19,'back to back pays double');assert.equal(st.titleRepeat,3);assert.equal(st.feed[0],'🏆 Season 3 league champion, back to back: +6 reputation. 2 titles so far.');assert.equal(api.awardTitle({n:5,rank:1}),true);assert.equal(st.reputation,22);assert.equal(st.titleRepeat,0);assert.equal(st.feed[0],'🏆 Season 5 league champion: +3 reputation. 3 titles so far.');
  assert.ok(mom.includes('`<p class="sr-title">Back-to-back champion · +${TITLE_REP*2} reputation</p><dl>`'));assert.ok(mom.includes('`<p class="sr-title">League champion · +${TITLE_REP} reputation</p><dl>`'));assert.ok(mom.includes("rows.push(['League titles',Number(state.leagueTitles)||0])"));assert.ok(read('momentum.css').includes('.season-recap .sr-title{'))}
{const mom=read('momentum.js');const weekNumber=x=>Math.floor(Math.max(0,(Number(x)||1)-1)/7)+1;
  const st={day:1};const api=new Function('state','weekNumber',`${grab(mom,'seasonOf')};${grab(mom,'defendingTitle')};${grab(mom,'titleTag')};return {defendingTitle,titleTag}`)(st,weekNumber);
  assert.equal(api.defendingTitle(),false,'no title yet');assert.equal(api.titleTag(),'');st.titleSeason=1;st.leagueTitles=1;st.day=29;assert.equal(api.defendingTitle(),true,'season 2 defends the season 1 title');assert.equal(api.titleTag(),' · 1 league title');
  st.day=57;assert.equal(api.defendingTitle(),false,'season 3 is past the defense');st.leagueTitles=2;assert.equal(api.titleTag(),' · 2 league titles');
  assert.match(mom,/\{id:'champion',name:'Champion',goal:'Win 2 league titles',need:2,stat:'titles',insight:3,rep:4\}/);assert.ok(mom.includes("if(k==='titles')return Number(state.leagueTitles)||0;"));
  assert.ok(mom.includes('`<p class="lg-champ">Defending champion · Season ${Number(state.titleSeason)} title</p><ol>`'));assert.ok(read('momentum.css').includes('.lab-league .lg-champ{'))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const st={research:1,feed:[],season:{n:2}};const api=new Function('state','log','leagueRows',`${line('const RIVAL_INSIGHT=')};${grab(mom,'pickRival')};${grab(mom,'settleRival')};${grab(mom,'leadRunText')};return {pickRival,settleRival,leadRunText}`)(st,m=>st.feed.unshift(m),()=>[]);
  const rows=[['Helix',90,false],['Nova',80,true],['Quill Labs',70,false]];
  assert.deepEqual(api.pickRival(rows,2),{n:2,name:'Helix'},'the lab just above you');assert.deepEqual(api.pickRival([['Nova',95,true],...rows.filter(r=>!r[2])],2),{n:2,name:'Helix'},'the lab just below when you lead');
  st.rival={n:2,name:'Helix'};assert.equal(api.settleRival(rows,2),false);assert.equal(st.feed[0],'Season 2 rivalry: Helix finished ahead of you.');assert.equal(st.research,1);
  assert.equal(api.settleRival([['Nova',99,true],['Helix',90,false]],2),true);assert.equal(st.research,3);assert.equal(st.rivalsBeaten,1);assert.equal(st.feed[0],'⚔️ Season 2 rivalry: you finished ahead of Helix. +2 research insight.');
  assert.equal(api.settleRival(rows,3),null,'only the rival named for that season');
  assert.equal(api.leadRunText(),'You lead the league');st.topRun=1;assert.equal(api.leadRunText(),'You lead the league');st.topRun=3;assert.equal(api.leadRunText(),'You lead the league · 3 weeks running');
  assert.match(mom,/\{id:'rivalry',name:'Rivalry',goal:'Finish 3 seasons ahead of your season rival',need:3,stat:'rivals',insight:3,rep:4\}/);assert.ok(mom.includes("rows.push(['Season rivals beaten',Number(state.rivalsBeaten)||0])"));
  assert.ok(mom.includes("state.topRun=state.leagueWeekRank===1?(Number(state.topRun)||0)+1:0"));const css=read('momentum.css');assert.ok(css.includes('.lab-league .lg-rival{'));assert.ok(mom.includes('`<b>${rv.name}<em class="lg-rival">Rival</em>`'),'the tag sits inside the name so the score keeps its column');assert.ok(css.includes('.lab-league .lg-rival-line{'))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  let rows=[['Nova',50,true],['Helix',55,false]];const st={research:0,feed:[],rival:{n:1,name:'Helix'}};
  const api=new Function('state','log','leagueRows',`${line('const PASS_INSIGHT=')};${grab(mom,'rivalGap')};${grab(mom,'rivalGapText')};${grab(mom,'checkRivalPass')};return {rivalGap,rivalGapText,checkRivalPass}`)(st,m=>st.feed.unshift(m),()=>rows);
  assert.equal(api.rivalGap(),-5);assert.equal(api.rivalGapText(-5),'5 ahead of you');assert.equal(api.rivalGapText(3),'3 behind you');assert.equal(api.rivalGapText(0),'level with you');assert.equal(api.rivalGapText(null),'no score yet');
  assert.equal(api.checkRivalPass(),false,'first look only records the gap');rows=[['Nova',60,true],['Helix',55,false]];assert.equal(api.checkRivalPass(),true);assert.equal(st.research,1);assert.equal(st.feed[0],'⚔️ You passed your rival Helix this week: +1 research insight.');
  assert.equal(api.checkRivalPass(),false,'staying ahead pays nothing more');st.rival={n:2,name:'Quill Labs'};rows=[['Quill Labs',70,false],['Nova',60,true]];assert.equal(api.checkRivalPass(),false);rows=[['Nova',80,true],['Quill Labs',70,false]];assert.equal(api.checkRivalPass(),true,'a new rival is tracked from its first week');
  assert.ok(mom.includes("state.seasonRecap.rival={name:rv.name,won}"));assert.ok(mom.includes("`<div><dt>Season rival</dt><dd>${r.rival.won?`Beat ${r.rival.name}`:`${r.rival.name} ahead`}</dd></div></dl>`"));
  assert.ok(mom.includes("rows.push(['Longest lead streak',`${Number(state.topRunBest)||0} weeks`])"));assert.ok(mom.includes('${rivalGapText(rivalGap())}'))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};const weekNumber=x=>Math.floor(Math.max(0,(Number(x)||1)-1)/7)+1;
  const st={day:10,codeLab:{rewarded:{a:3,b:8,c:9}}};const api=new Function('state','weekNumber',`${line('const EDGE_MAX=')};${grab(mom,'codeLabEdge')};${grab(mom,'edgeLine')};return {codeLabEdge,edgeLine}`)(st,weekNumber);
  assert.equal(api.codeLabEdge(),2,'two fixes in week 2');st.codeLab.rewarded.d=10;st.codeLab.rewarded.e=12;assert.equal(api.codeLabEdge(),3,'capped at 3');st.day=20;assert.equal(api.codeLabEdge(),0,'a new week starts at 0');delete st.codeLab;assert.equal(api.codeLabEdge(),0);
  assert.equal(api.edgeLine(0),'Code Lab edge: fix a bug for +1 this week, up to +3');assert.equal(api.edgeLine(1),'Code Lab edge: +1 this week · fix 2 more for +3');assert.equal(api.edgeLine(3),'Code Lab edge: +3 this week, the most a week can add');
  assert.match(mom,/\{id:'scholar',name:'Scholar',goal:'Fix 50 Code Lab bugs',need:50,stat:'bugs',insight:3,rep:4\}/);assert.ok(mom.includes("return rows.map(r=>r[2]?[r[0],r[1]+e,r[2]]:r)"));assert.ok(read('momentum.css').includes('.lab-league .lg-edge{'))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};const weekNumber=x=>Math.floor(Math.max(0,(Number(x)||1)-1)/7)+1;
  const st={reputation:5,feed:[],leagueWeekRank:1,codeLab:{rewarded:{a:8,b:9,c:12}}};const api=new Function('state','log','weekNumber',`${line('const EDGE_MAX=')};${line('const COMEBACK_REP=')};${grab(mom,'codeLabEdgeFor')};${grab(mom,'checkWeekTurn')};return {codeLabEdgeFor,checkWeekTurn}`)(st,m=>st.feed.unshift(m),weekNumber);
  assert.equal(api.codeLabEdgeFor(2),3);assert.equal(api.codeLabEdgeFor(1),0);
  assert.deepEqual(api.checkWeekTurn(2,3),['comeback','edge']);assert.equal(st.reputation,6);assert.equal(st.comebacks,1);assert.equal(st.edgeWeeks,1);
  assert.deepEqual(st.feed.slice(0,2),['⚡ Week 2: Code Lab edge maxed at +3. 1 week so far.','📈 Comeback week: from #3 to the top of the league. +1 reputation.']);
  assert.deepEqual(api.checkWeekTurn(1,2),[],'second place to first is no comeback, and week 1 had no fixes');st.leagueWeekRank=2;assert.deepEqual(api.checkWeekTurn(1,4),[],'a comeback needs first place');
  assert.match(mom,/\{id:'edge',name:'Sharp edge',goal:'Max out the Code Lab edge in 3 weeks',need:3,stat:'edgeWeeks',insight:3,rep:4\}/);assert.ok(mom.includes("['Code Lab edge',`+${Math.min(3,Number(r.bugs)||0)}`]"))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};const money=m=>`$${m.toFixed(2)}M`;
  const st={cashM:1,feed:[],leagueWeekRank:1};const api=new Function('state','log','money',`${line('const LEAGUE_PRIZE_M=')};${grab(mom,'isFinaleWeek')};${grab(mom,'payFinale')};return {isFinaleWeek,payFinale}`)(st,m=>st.feed.unshift(m),money);
  assert.equal(api.isFinaleWeek(4),true);assert.equal(api.isFinaleWeek(8),true);assert.equal(api.isFinaleWeek(5),false);assert.equal(api.isFinaleWeek(0),false);
  assert.equal(api.payFinale(3),0,'not a finale');assert.equal(api.payFinale(4),.1);assert.equal(st.cashM,1.1);assert.equal(st.finaleWins,1);assert.equal(st.feed[0],'🎉 Season finale: the week 4 league prize pays double, +$0.10M more for #1.');
  st.leagueWeekRank=2;assert.equal(api.payFinale(8),.05);assert.equal(st.finaleWins,1,'second place is no finale win');st.leagueWeekRank=4;assert.equal(api.payFinale(12),0,'no prize below second');
  assert.match(mom,/\{id:'finisher',name:'Finisher',goal:'Top the league in 2 season finale weeks',need:2,stat:'finales',insight:3,rep:4\}/);assert.ok(mom.includes('<p class="lg-finale">Season finale week: league prizes pay double</p><ol>'));assert.ok(read('momentum.css').includes('.lab-league .lg-finale{'))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const wn=d=>Math.floor((Number(d)-1)/7)+1;const st={day:22,codeLab:{rewarded:{a:22,b:23,c:24,d:25,e:26,f:27,g:3}}};
  const api=new Function('state','weekNumber',`${line('const EDGE_MAX=')};${line('const FINALE_EDGE_MAX=')};${grab(mom,'isFinaleWeek')};${grab(mom,'codeLabEdge')};${grab(mom,'edgeLine')};${grab(mom,'finaleSoon')};${line('const rallyCodeLabEdge=')};${line('codeLabEdge=function')};${line('const rallyEdgeLine=')};${line('edgeLine=function')};return {codeLabEdge:()=>codeLabEdge(),edgeLine:e=>edgeLine(e),finaleSoon}`)(st,wn);
  assert.equal(api.codeLabEdge(),5,'finale week edge caps at +5');assert.equal(api.edgeLine(5),'Finale rally: Code Lab edge +5, the most a finale can add');assert.equal(api.edgeLine(2),'Finale rally: Code Lab edge +2 · fix 3 more for +5');assert.equal(api.edgeLine(0),'Finale rally: each bug fixed this week adds +1, up to +5');
  st.day=15;st.codeLab.rewarded={a:15,b:16,c:17,d:18,e:19};assert.equal(api.codeLabEdge(),3,'other weeks still cap at +3');assert.equal(api.edgeLine(3),'Code Lab edge: +3 this week, the most a week can add');
  assert.equal(api.finaleSoon(3),true);assert.equal(api.finaleSoon(4),false);assert.equal(api.finaleSoon(7),true);assert.equal(api.finaleSoon(0),false);
  assert.ok(mom.includes('<p class="lg-finale">Season finale next week: prizes pay double</p><ol>'));assert.ok(mom.includes("rows.push(['Season finales won',Number(state.finaleWins)||0])"))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};const money=m=>`$${m.toFixed(2)}M`;
  const st={cashM:1,feed:[],leagueWeekRank:1};const api=new Function('state','log','money',`${line('const LEAGUE_PRIZE_M=')};${line('const PREMIER_BONUS=')};${grab(mom,'isPremier')};${grab(mom,'promote')};${grab(mom,'payPremier')};return {isPremier,promote,payPremier}`)(st,m=>st.feed.unshift(m),money);
  assert.equal(api.payPremier(),0,'no bonus before promotion');assert.equal(api.promote(),true);assert.equal(st.division,'premier');assert.equal(st.feed[0],'⬆️ Promoted to the Premier division: weekly league prizes pay 50% more from now on.');assert.equal(api.promote(),false,'promotion happens once');
  assert.equal(api.payPremier(),.05);assert.equal(st.cashM,1.05);assert.equal(st.premierPrizes,1);assert.equal(st.feed[0],'⭐ Premier bonus: +$0.05M on top of the #1 league prize.');
  st.leagueWeekRank=2;assert.equal(api.payPremier(),.03);st.leagueWeekRank=3;assert.equal(api.payPremier(),0,'no bonus without a prize');assert.equal(st.premierPrizes,2);
  assert.match(mom,/\{id:'premier',name:'Top flight',goal:'Reach the Premier division',need:1,stat:'premier',insight:2,rep:3\}/);assert.ok(mom.includes("if(k==='premier')return state.division==='premier'?1:0;"));assert.ok(mom.includes("awardTitle=function(r){const out=premierAwardTitle.apply(this,arguments);if(out)promote();return out}"));assert.ok(mom.includes("'<b>Lab league · Premier division</b>'"));assert.ok(mom.includes("rows.push(['Premier bonuses won',Number(state.premierPrizes)||0])"))}
{const mom=read('momentum.js');
  const st={lastFinale:{w:8,rank:1}};const api=new Function('state',`${grab(mom,'finaleRow')};return {finaleRow}`)(st);
  assert.deepEqual(api.finaleRow({n:2}),['Season finale','#1 · double prize']);assert.equal(api.finaleRow({n:3}),null,'another season shows no finale row');
  st.lastFinale={w:12,rank:3};assert.deepEqual(api.finaleRow({n:3}),['Season finale','#3']);assert.equal(api.finaleRow(null),null);
  assert.ok(mom.includes("if(k===1)addStory(`Topped the season ${Math.floor((Number(w0)-1)/4)+1} finale`)"));assert.ok(mom.includes("if(out)addStory('Promoted to the Premier division')"));assert.ok(mom.includes("state.lastFinale={w:Number(w0),rank:k}"))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const st={research:2,feed:[],story:[]};const api=new Function('state','log','addStory',`${line('const FIELD_STEP=')};${line('const FIELD_NAMES=')};${grab(mom,'checkFieldMilestones')};return {checkFieldMilestones}`)(st,m=>st.feed.unshift(m),m=>st.story.unshift(m));
  assert.equal(api.checkFieldMilestones({training:24,data:3}),0,'no milestone before 25');assert.equal(api.checkFieldMilestones({training:25,data:3}),1);assert.equal(st.research,3);assert.equal(st.feed[0],'📚 Training milestone: 25 Code Lab fixes in the field. +1 research insight.');
  assert.equal(api.checkFieldMilestones({training:26}),0,'a milestone pays once');assert.equal(api.checkFieldMilestones({training:51,evals:50}),3,'catches up every milestone reached');assert.equal(st.research,6);assert.deepEqual(st.domainMilestones,{training:2,evals:2});assert.equal(st.feed[0],'📚 Evaluation milestone: 50 Code Lab fixes in the field. +2 research insight.');assert.deepEqual(st.story,['Evaluation milestone: 50 Code Lab fixes','Training milestone: 50 Code Lab fixes','Training milestone: 25 Code Lab fixes']);
  assert.match(mom,/\{id:'polymath',name:'Polymath',goal:'Reach a Code Lab milestone in all 7 fields',need:7,stat:'fields',insight:4,rep:4\}/);assert.ok(mom.includes("if(k==='fields')return Object.values(state.domainMilestones||{}).filter(v=>Number(v)>=1).length;"));assert.ok(mom.includes("rows.push(['Field milestones',"))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const wn=d=>Math.floor(Math.max(0,(Number(d)||1)-1)/7)+1;const topic=id=>({a:'training',b:'data',c:'evals'})[id]||null;
  const st={day:43,research:1,feed:[],codeLab:{rewarded:{a:40,b:44}}};const api=new Function('state','log','weekNumber','codeScenarioTopic','fieldsReady',`${line('const FIELD_ORDER=')};${line('const FIELD_NAMES=')};${grab(mom,'fieldOfWeek')};${grab(mom,'checkFieldOfWeek')};return {fieldOfWeek,checkFieldOfWeek}`)(st,m=>st.feed.unshift(m),wn,topic,()=>true);
  assert.equal(api.fieldOfWeek(1),'training');assert.equal(api.fieldOfWeek(7),'data');assert.equal(api.fieldOfWeek(8),'training');
  assert.equal(api.checkFieldOfWeek(),true,'a week-7 data fix pays');assert.equal(st.research,2);assert.equal(st.fieldWeeks,1);assert.equal(st.feed[0],'🎯 Field of the week: a Data fix in week 7. +1 research insight.');assert.equal(api.checkFieldOfWeek(),false,'once a week');
  st.day=50;st.codeLab.rewarded.c=50;assert.equal(api.checkFieldOfWeek(),false,'week 8 wants training, an evals fix does not pay');st.codeLab.rewarded.a=51;assert.equal(api.checkFieldOfWeek(),true);assert.equal(st.fieldWeeks,2);
  assert.ok(mom.includes("rows.push(['Fields of the week won',Number(state.fieldWeeks)||0])"));assert.ok(mom.includes("<span class=\"lg-fow\">${done?`${FIELD_NAMES[f]} bonus won`:`${FIELD_NAMES[f]} fixes pay +1 insight`}</span>"));assert.ok(read('momentum.css').includes('.lab-league .lg-fow{white-space:nowrap}'))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const st={day:20,morale:2,feed:[],codeLab:{rewarded:{a:19}}};const api=new Function('state','log',`${line('const MORALE_MAX=')};${grab(mom,'morale')};${grab(mom,'fixesOnDay')};${grab(mom,'checkStudy')};return {checkStudy}`)(st,m=>st.feed.unshift(m));
  assert.equal(api.checkStudy(),false,'no fix today');st.codeLab.rewarded.b=20;assert.equal(api.checkStudy(),true);assert.equal(st.morale,3);assert.equal(st.studySessions,1);assert.equal(st.feed[0],'📖 Team study session: a Code Lab fix lifts morale to 3 of 5.');
  assert.equal(api.checkStudy(),false,'once a day');st.day=21;st.morale=5;st.codeLab.rewarded.c=21;assert.equal(api.checkStudy(),false,'a rested team needs no study');st.morale=4;assert.equal(api.checkStudy(),true);assert.equal(st.morale,5);
  assert.ok(mom.includes("'and morale comes back 1 a week, or 1 a day from a Code Lab fix.</small>'"));assert.ok(mom.includes("rows.push(['Team study sessions',Number(state.studySessions)||0])"))}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  let prog=4;const st={research:1,feed:[],season:{n:1,claimed:true}};const api=new Function('state','log','save','render','seasonGoal','seasonProgress','addStory',`${line('const STRETCH_INSIGHT=')};${grab(mom,'stretchNeed')};${grab(mom,'stretchHtml')};${grab(mom,'claimStretch')};return {stretchNeed,stretchHtml,claimStretch}`)(st,m=>st.feed.unshift(m),()=>{},()=>{},n=>['models',2,'Ship 2 models'],()=>prog,x=>(st.story=st.story||[]).push(x));
  assert.equal(api.stretchNeed(1),4);prog=3;assert.equal(api.claimStretch(),false,'not yet');assert.ok(api.stretchHtml().includes('Stretch goal: 3 of 4, double the target, for +2 insight'));assert.ok(!api.stretchHtml().includes('claim-stretch'));
  prog=5;assert.ok(api.stretchHtml().includes('data-testid="claim-stretch"'));assert.ok(api.stretchHtml().includes('4 of 4'),'progress is capped at the target');assert.equal(api.claimStretch(),true);assert.equal(st.research,3);assert.equal(st.stretchesWon,1);assert.equal(st.feed[0],'🎯 Season 1 stretch goal met: +2 research insight.');assert.deepEqual(st.story,['Doubled the season 1 goal']);
  assert.equal(api.claimStretch(),false,'once a season');assert.ok(api.stretchHtml().includes('Stretch goal claimed too'));st.season={n:2,claimed:false};assert.equal(api.stretchHtml(),'','no stretch before the goal is claimed');
  assert.ok(mom.includes("rows.push(['Stretch goals met',Number(state.stretchesWon)||0])"));assert.ok(read('momentum.css').includes('.season-goal .sg-stretch{'))}
{const mom=read('momentum.js');assert.ok(mom.includes("{id:'overachiever',name:'Overachiever',goal:'Meet 3 season stretch goals',need:3,stat:'stretches',insight:3,rep:3}"));assert.ok(mom.includes("if(k==='stretches')return Number(state.stretchesWon)||0;"));
  assert.ok(mom.includes(`DECISION_SELECTORS.push('.season-goal [data-testid="claim-stretch"]')`));assert.ok(mom.includes('addStory(`Doubled the season ${s.n} goal`)'));
  const row=new Function(`${grab(mom,'stretchRow')};return stretchRow`)();assert.deepEqual(row({goal:true,stretch:true}),['Stretch goal','Met, +2 insight']);assert.deepEqual(row({goal:true,stretch:false}),['Stretch goal','Not met']);assert.equal(row({goal:false}),null,'no stretch row when the goal was missed');assert.equal(row(null),null)}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  let m=5;const st={reputation:4,feed:[]};const api=new Function('state','log','MORALE_MAX','morale',`${line('const RESTED_REP=')};${grab(mom,'noteDip')};${grab(mom,'payRested')};return {noteDip,payRested}`)(st,x=>st.feed.unshift(x),5,()=>m);
  assert.equal(api.payRested(5),false,'a team that never dipped pays nothing');assert.equal(st.reputation,4);assert.equal(api.noteDip(),false);
  m=3;assert.equal(api.noteDip(),true);assert.equal(api.noteDip(),false,'noted once');assert.equal(api.payRested(3),false,'a tired ship pays nothing');
  m=5;assert.equal(api.payRested(5),true);assert.equal(st.reputation,5);assert.equal(st.restedShips,1);assert.equal(st.feed[0],'🌿 Team recharged: the first ship back at full morale adds +1 reputation.');assert.equal(api.payRested(5),false,'only the first ship back pays');
  assert.ok(mom.includes("{id:'rested',name:'Recharged',goal:'Ship 3 models right after the team gets back to full morale',need:3,stat:'restedShips',insight:2,rep:3}"));assert.ok(mom.includes("if(k==='restedShips')return Number(state.restedShips)||0;"));assert.ok(mom.includes("rows.push(['Recharged ships',Number(state.restedShips)||0])"));
  assert.ok(mom.includes('const before=(state.models||[]).length,m0=morale();'),'morale is read before the ship')}
{const mom=read('momentum.js');const line=k=>{const i=mom.indexOf(k);assert.ok(i>=0,k);return mom.slice(i,mom.indexOf('\n',i))};
  const st={research:2,models:[],feed:[]};const api=new Function('state','log',`${line('const COMEBACK_INSIGHT=')};${grab(mom,'beatsRival')};${grab(mom,'lostRival')};${grab(mom,'payComeback')};return {payComeback}`)(st,x=>st.feed.unshift(x));
  st.models.push({score:60,rival:50});assert.equal(api.payComeback(),false,'a first win is not a comeback');
  st.models.push({score:62,rival:55});assert.equal(api.payComeback(),false,'two wins in a row are not a comeback');
  st.models.push({score:40,rival:52});assert.equal(api.payComeback(),false,'a loss pays nothing');assert.equal(st.research,2);
  st.models.push({score:58,rival:52});assert.equal(api.payComeback(),true);assert.equal(st.research,3);assert.equal(st.comebacks,1);assert.equal(st.feed[0],'🔁 Comeback: this model beat Helix right after a loss, +1 research insight.');
  st.models.push({score:50,rival:50},{score:51,rival:50});assert.equal(api.payComeback(),true,'a tie counts as a loss before the comeback');assert.equal(st.comebacks,2);
  st.models.push({score:40},{score:60,rival:50});assert.equal(api.payComeback(),false,'a model with no Helix score is not a loss');
  assert.ok(mom.includes("{id:'comeback',name:'Comeback',goal:'Beat Helix 3 times right after a model that lost to it',need:3,stat:'comebacks',insight:2,rep:3}"));assert.ok(mom.includes("if(k==='comebacks')return Number(state.comebacks)||0;"));assert.ok(mom.includes("rows.push(['Comebacks',Number(state.comebacks)||0])"))}
console.log('run call streak checks passed');


