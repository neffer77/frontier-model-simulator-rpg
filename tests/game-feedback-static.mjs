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
  t.markWeekGoal('ship');assert.equal(t.state.research,1,'a goal pays one insight');t.markWeekGoal('ship');assert.equal(t.state.research,1,'a goal pays once a week');
  t.markWeekGoal('nope');assert.equal(t.state.research,1);t.state.day=7;assert.match(t.weekGoalsHtml(),/Last day/);
  t.markWeekGoal('incident');t.markWeekGoal('research');assert.equal(t.state.research,4,'all three goals pay a bonus insight');assert.equal(t.state.weekGoals.streak,1);
  assert.match(t.weekGoalsHtml(),/data-week-goals="3"/);assert.match(t.weekGoalsHtml(),/All done · 1-week streak/);assert.match(t.state.feed[0],/All three week 1 goals done\. \+1 bonus insight/);
  t.state.day=9;assert.match(t.weekGoalsHtml(),/Week 2 goals · 0\/3/);assert.equal(t.state.weekGoals.streak,1,'a full week keeps the streak into the next week');
  ['ship','incident','research'].forEach(t.markWeekGoal);assert.equal(t.state.weekGoals.streak,2);assert.match(t.state.feed[0],/a 2-week streak/);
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
