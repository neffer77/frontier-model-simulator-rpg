// Phase 6 L02/L04 domain contract: concept coverage, Next-up priority and read purity.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const labSource=fs.readFileSync('frontier-lab.js','utf8');
const incidentTerms=[...labSource.matchAll(/\{id:"(\w+)",role:"([^"]+)",title:"[^"]+",term:"(\w+)"/g)].map(m=>({id:m[1],role:m[2],term:m[3]}));
assert(incidentTerms.length>=5,'expected canonical incident definitions');

function fixture(overrides={}){
  const storage=new Map(),events=[],navigations=[];
  const context={console,Math,JSON,Map,Set,Object,String,Number,Array,structuredClone,
    INCIDENTS:incidentTerms.map(x=>({id:x.id,role:x.role,term:x.term,title:x.id+' title',brief:x.id+' brief'})),
    WORKSTATION_CASES:{nan:{tools:{metrics:{},data:{},config:{}}},contam:{tools:{metrics:{},data:{}}}},
    state:{started:true,day:12,activeRun:{name:'NOVA-12',progress:40,phase:'pretraining',incident:'nan'},selectedIncident:'nan',workstation:null,campaign:{graduated:false},...overrides},
    localStorage:{getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
    document:{documentElement:{classList:{contains:()=>false}},addEventListener(){}},
    frontierEmitEvent:(type,data)=>events.push({type,data}),
    frontierOsNavigate:async(app,options)=>{navigations.push({app,options});return {ok:true}},
    frontierMailSnapshot:()=>{throw Error('Mail must not be read when no mailbox exists')}
  };
  context.window=context;vm.createContext(context);
  vm.runInContext(fs.readFileSync('frontier-learning-library-2.js','utf8'),context,{filename:'frontier-learning-library-2.js'});
  vm.runInContext(fs.readFileSync('frontier-learning-library-3.js','utf8'),context,{filename:'frontier-learning-library-3.js'});
  vm.runInContext(fs.readFileSync('frontier-learning-library-4.js','utf8'),context,{filename:'frontier-learning-library-4.js'});
  vm.runInContext(fs.readFileSync('frontier-learning-library-5.js','utf8'),context,{filename:'frontier-learning-library-5.js'});
  vm.runInContext(fs.readFileSync('frontier-learning-library-6.js','utf8'),context,{filename:'frontier-learning-library-6.js'});
  vm.runInContext(fs.readFileSync('frontier-learning-library-7.js','utf8'),context,{filename:'frontier-learning-library-7.js'});
  vm.runInContext(fs.readFileSync('frontier-learning-library.js','utf8'),context,{filename:'frontier-learning-library.js'});
  vm.runInContext(fs.readFileSync('frontier-learning.js','utf8'),context,{filename:'frontier-learning.js'});
  return {context,storage,events,navigations};
}

// Every canonical incident has a concept with all three depths, a misconception,
// a transfer check whose answer is one of its options, and checkable sources.
{
  const {context}=fixture();
  const ids=new Set();
  for(const {id,term} of incidentTerms){
    const c=context.frontierConceptForIncident(id);
    assert(c,`incident ${id} (${term}) has no concept`);
    assert(!ids.has(c.id),`concept ${c.id} reused`);ids.add(c.id);
    assert(String(c.title||'').length>=8,`${c.id}.title missing`);
    for(const key of ['objective','plain','technical','math','misconception'])assert(String(c[key]||'').length>=20,`${c.id}.${key} too thin`);
    assert(Array.isArray(c.prerequisites));
    assert(c.sources.length>=1&&c.sources.every(s=>/\(\d{4}\)/.test(s)),`${c.id} needs dated primary sources`);
    assert(c.check.options.some(o=>o[0]===c.check.answer),`${c.id} check answer missing from options`);
    assert(c.check.options.length>=3,`${c.id} check needs distractors`);
    assert(Object.isFrozen(c),'concept nodes are immutable');
  }
  assert.equal(context.frontierConcept('grad').id,'training.gradient-explosion','term lookup is case-insensitive');
  assert.equal(context.frontierConcept('nope'),null);
  const html=context.frontierConceptHtml(context.frontierConcept('CONTAM'),{context:'<script>x</script>'});
  assert(!html.includes('<script>'),'concept context must be escaped');
  for(const depth of ['plain','technical','math'])assert(html.includes(`data-fl-depth="${depth}"`));
  assert(html.includes('Incident numbers are simulated'),'simulated numbers must be labelled');
}

// Transfer checks render every option, escape content and grade only in the UI.
{
  const {context,events}=fixture();
  const c=context.frontierConcept('GRAD');const html=context.frontierCheckHtml(c);
  assert.match(html,/NO PENALTY/);for(const o of c.check.options)assert(html.includes(`data-fl-check-option="${o[0]}"`));
  assert(!html.includes(c.check.why),'the explanation must stay hidden until an answer');
  const buttons=c.check.options.map(o=>({dataset:{flCheckOption:o[0]},attrs:{},classes:new Set(),setAttribute(k,v){this.attrs[k]=v},classList:{toggle(){}}}));
  const feedback={hidden:true,className:'',textContent:''};
  const box={dataset:{flCheck:c.id},querySelectorAll:()=>buttons,querySelector:()=>feedback};
  for(const b of buttons)b.closest=()=>box;
  const before=JSON.stringify(context.state);
  const r=context.frontierCheckAnswer(buttons[1]);
  assert.equal(r.correct,false);assert.equal(feedback.hidden,false);assert.match(feedback.textContent,/Not quite/);assert(feedback.textContent.includes(c.check.why));
  assert.equal(buttons[1].attrs['aria-pressed'],'true');assert.equal(JSON.stringify(context.state),before,'checks must not touch canonical state');
  assert.equal(context.frontierCheckAnswer(buttons[0]).correct,true);
  assert.equal(events.filter(e=>e.type==='learning.transfer.answered').length,2);
}

// Next up walks an incident through evidence -> second signal -> hypothesis -> action,
// and never changes canonical state on read.
{
  const {context,storage}=fixture();
  const snap=()=>JSON.stringify(context.state);
  const before=snap();
  let n=context.frontierNextUp();
  assert.equal(n.kind,'incident');assert.equal(n.appId,'training');assert.equal(n.detail,'nan/metrics');assert.equal(n.conceptId,'training.gradient-explosion');
  assert.match(n.kicker,/STEP 1 OF 4/);
  context.frontierNextUpHtml();context.frontierNextUp();
  assert.equal(snap(),before,'Next up mutated canonical state');
  assert.equal(storage.size,0,'Next up wrote storage');
  context.state.workstation={incidentId:'nan',investigated:['metrics'],evidence:[{},{}],hypothesis:null,resolved:false};
  n=context.frontierNextUp();assert.equal(n.detail,'nan/data');assert.match(n.kicker,/STEP 2/);
  context.state.workstation.investigated.push('data');
  n=context.frontierNextUp();assert.equal(n.detail,'nan/decision');assert.match(n.title,/hypothesis/i);
  context.state.workstation.hypothesis='data_pathology';
  n=context.frontierNextUp();assert.match(n.title,/production action/i);assert.match(n.kicker,/STEP 4/);
  // A workstation for another incident is not progress on this one.
  context.state.workstation={incidentId:'contam',investigated:['metrics','data'],evidence:[],hypothesis:'x',resolved:false};
  assert.equal(context.frontierNextUp().detail,'nan/metrics');
  // Resolved incident falls through to the run / campaign.
  context.state.workstation={incidentId:'nan',investigated:['metrics','data'],evidence:[],hypothesis:'x',resolved:true};
  assert.notEqual(context.frontierNextUp().kind,'incident');
}

// Decisions waiting in an existing mailbox beat the campaign; a missing mailbox is never seeded.
{
  const {context,storage}=fixture({activeRun:{name:'NOVA-12',progress:40,phase:'pretraining',incident:null},selectedIncident:null});
  let n=context.frontierNextUp();assert.notEqual(n.kind,'mail');assert.equal(storage.size,0);
  storage.set('frontier.os.mail.v1','{}');context.frontierMailSnapshot=()=>({counts:{'needs-decision':2}});
  n=context.frontierNextUp();assert.equal(n.kind,'mail');assert.equal(n.appId,'mail');assert.equal(n.detail,'needs-decision');assert.match(n.title,/2 requests/);
}

// Campaign objective routes to the owning app; graduated saves fall back to the run or a new experiment.
{
  const {context}=fixture({activeRun:null,selectedIncident:null});
  context.campaignObjective=()=>({kicker:'CHAPTER 5 · FIRST MODEL',title:'Turn a model into organizational memory',body:'b',cta:'Open Model Lab',action:'gameplayGoModels'});
  let n=context.frontierNextUp();assert.equal(n.kind,'campaign');assert.equal(n.appId,'model-lab');
  context.state.campaign.graduated=true;
  n=context.frontierNextUp();assert.equal(n.kind,'experiment');assert.equal(n.appId,'training');
  context.state.activeRun={name:'NOVA-13',progress:12.4,phase:'pretraining'};
  n=context.frontierNextUp();assert.equal(n.kind,'run');assert.match(n.body,/12%/);
  context.state.started=false;assert.equal(context.frontierNextUp(),null,'No Next up before the founder story finishes');
}

// Opening uses the existing navigation owner with the projected deep link and records telemetry.
{
  const {context,navigations,events}=fixture();
  const result=await context.frontierNextUpOpen('test');
  assert.equal(result.ok,true);assert.equal(JSON.stringify(navigations[0]),JSON.stringify({app:'training',options:{detail:'nan/metrics',source:'test'}}));
  assert(events.some(e=>e.type==='learning.next-up.opened'&&e.data.kind==='incident'&&e.data.ok));
}
// L05: mastery comes from evidence of application, never from points. Old XP is exposure only.
{
  const {context,storage}=fixture({knowledge:{GRAD:9}});
  const snap=()=>JSON.stringify(context.state);
  let ev=context.frontierMasteryEvidence('GRAD');
  assert.equal(ev.level,'exposure','legacy points alone are exposure, not mastery');assert.equal(ev.independent,0);
  assert.equal(context.frontierMasteryEvidence('PP').level,'none');
  assert.equal(context.frontierMasteryEvidence('nope'),null);
  context.state.learningEvidence=[{concept:'GRAD',kind:'application',day:5,correctHypothesis:true,hints:1,falseMoves:0,independent:false}];
  ev=context.frontierMasteryEvidence('training.gradient-explosion');assert.equal(ev.level,'assisted');assert.equal(ev.lastDay,5);assert.match(ev.next,/without hints/i);
  context.state.learningEvidence.push({concept:'GRAD',kind:'application',day:9,correctHypothesis:true,hints:0,falseMoves:0,independent:true});
  assert.equal(context.frontierMasteryEvidence('GRAD').level,'independent');
  context.state.learningEvidence.push({concept:'PP',kind:'application',day:10,independent:true});
  assert.equal(context.frontierMasteryEvidence('GRAD').level,'independent','other concepts do not count');
  context.state.learningEvidence.push({concept:'GRAD',kind:'application',day:12,correctHypothesis:true,hints:0,falseMoves:0,independent:true});
  ev=context.frontierMasteryEvidence('GRAD');assert.equal(ev.level,'solid');assert.equal(ev.independent,2);assert.equal(ev.assisted,1);assert.equal(ev.lastDay,12);
  let html=context.frontierMasteryEvidenceHtml('GRAD',{latest:true});
  assert.match(html,/Applied on your own twice/);assert.match(html,/2 on your own, 1 with help, last on day 12/);assert.match(html,/no hints, no rejected actions/);
  context.state.learningEvidence.push({concept:'GRAD',kind:'application',day:13,correctHypothesis:false,hints:2,falseMoves:1,independent:false});
  html=context.frontierMasteryEvidenceHtml('GRAD',{latest:true});
  assert.match(html,/hypothesis missed the cause, 2 hints, 1 rejected action\./);
  assert.equal(context.frontierMasteryEvidenceHtml('nope'),'');
  assert.equal(JSON.stringify(JSON.parse(snap()).knowledge),JSON.stringify({GRAD:9}),'evidence reads never touch points');
  assert.equal(storage.size,0,'evidence reads never write storage');
  context.frontierMasteryEvidenceHtml('GRAD');context.frontierMasteryEvidence('GRAD');
  assert.equal(JSON.parse(snap()).learningEvidence.length,5,'evidence reads never append');
}
// L03 prediction: confidence said before acting is compared with whether the hypothesis was right.
{
  const {context,storage}=fixture({});
  const snap=()=>JSON.stringify(context.state);
  assert.deepEqual(JSON.parse(JSON.stringify(context.frontierCalibration())).map(x=>x.said),[0,0,0],'no confidence said yet');
  assert.equal(context.frontierCalibrationHtml({concept:'GRAD',kind:'application',correctHypothesis:true}),'','no confidence, no check');
  const row=(confidence,correctHypothesis)=>({concept:'GRAD',kind:'application',day:3,correctHypothesis,hints:0,falseMoves:0,independent:correctHypothesis,confidence});
  context.state.learningEvidence=[row('sure',false),row('sure',true),row('sure',false),row('likely',true)];
  const cal=Object.fromEntries(context.frontierCalibration().map(x=>[x.level,x]));
  assert.equal(cal.sure.said,3);assert.equal(cal.sure.right,1);assert.equal(cal.likely.said,1);assert.equal(cal.likely.right,1);assert.equal(cal.guess.said,0);
  const before=snap();
  const html=context.frontierCalibrationHtml(context.state.learningEvidence[2]);
  assert.match(html,/data-fl-calibration="sure"/);assert.match(html,/You said Certain, and your hypothesis missed the cause\./);
  assert.match(html,/right 1 of 3 times/);assert.match(html,/less often than they feel/,'over-confidence gets a gentle note');
  assert.match(context.frontierCalibrationHtml(context.state.learningEvidence[3]),/right 1 of 1 time\./);
  context.state.learningEvidence=[row('guess',true),row('guess',true),row('guess',true)];
  assert.match(context.frontierCalibrationHtml(context.state.learningEvidence[0]),/more often than you think/,'under-confidence gets its own note');
  context.state.learningEvidence=JSON.parse(before).learningEvidence;
  context.frontierCalibration();context.frontierCalibrationHtml(context.state.learningEvidence[0]);
  assert.equal(snap(),before,'calibration reads never change state');assert.equal(storage.size,0,'calibration reads never write storage');
}
// L07 retrieval and spacing: an optional review queue over applied concepts, spaced by
// right answers, with no penalty for waiting and cases that rotate.
{
  const {context,storage}=fixture({activeRun:{name:'NOVA-12',progress:40,phase:'pretraining',incident:null},selectedIncident:null,day:10});
  const snap=()=>JSON.stringify(context.state);
  assert.equal(context.frontierReviewSchedule().length,0,'nothing to review before a concept is applied');
  assert.equal(context.frontierReviewHtml(null),'','no review card before any application');
  context.state.knowledge={GRAD:9};
  assert.equal(context.frontierReviewSchedule().length,0,'old XP alone never schedules a review');
  const app=(concept,day)=>({concept,kind:'application',day,correctHypothesis:true,hints:0,falseMoves:0,independent:true});
  context.state.learningEvidence=[app('GRAD',10)];
  let s=context.frontierReviewSchedule()[0];
  assert.equal(s.term,'GRAD');assert.equal(s.dueDay,11);assert.equal(s.due,false);assert.equal(s.case.id,'grad-clip-hides');
  assert.match(context.frontierReviewHtml(null),/data-fl-review-idle/);assert.match(context.frontierReviewHtml(null),/on day 11/);
  context.state.day=11;
  assert.equal(context.frontierReviewQueue().length,1);
  let html=context.frontierReviewHtml(null);
  assert.match(html,/REVIEW · OPTIONAL · 1 READY/);assert.match(html,/data-fl-review-option="cause"/);assert.match(html,/data-fl-review-case="grad-clip-hides"/);assert.match(html,/no penalty/);
  assert.equal(context.frontierReviewGrade('GRAD','grad-clip-hides','cause').correct,true);
  assert.equal(context.frontierReviewGrade('GRAD','grad-clip-hides','fixed').correct,false);
  assert.equal(context.frontierReviewGrade('GRAD','grad-clip-hides','nope'),null,'unknown answers are rejected');
  assert.equal(context.frontierReviewGrade('GRAD','missing','cause'),null,'unknown cases are rejected');
  // a right answer spaces it out to 3 days and rotates the case
  context.state.learningEvidence.push({concept:'GRAD',kind:'recall',day:11,caseId:'grad-clip-hides',picked:'cause',correct:true});
  s=context.frontierReviewSchedule()[0];assert.equal(s.interval,3);assert.equal(s.dueDay,14);assert.equal(s.due,false);assert.equal(s.case.id,'grad-fp16','the next review is a different case');
  const answered=context.frontierReviewHtml({term:'GRAD',caseId:'grad-clip-hides',picked:'cause',correct:true,answer:'cause',why:'w'});
  assert.match(answered,/data-fl-review-result="right"/);assert.match(answered,/comes back on day 14, in 3 days/);assert.match(answered,/That is everything due/);assert.match(answered,/disabled/);
  // waiting is never punished: weeks later it is simply due, with the same spacing
  context.state.day=40;s=context.frontierReviewSchedule()[0];assert.equal(s.due,true);assert.equal(s.interval,3,'an overdue review keeps its spacing');
  // a miss brings it back the next day
  context.state.learningEvidence.push({concept:'GRAD',kind:'recall',day:40,caseId:'grad-fp16',picked:'batch',correct:false});
  s=context.frontierReviewSchedule()[0];assert.equal(s.interval,1);assert.equal(s.dueDay,41);assert.equal(s.case.id,'check','cases rotate through the transfer check too');
  // spacing grows 1, 3, 7, 14 and stays at 14
  context.state.learningEvidence=[app('PP',1),...[1,2,3,4,5].map(d=>({concept:'PP',kind:'recall',day:d,caseId:'x',correct:true}))];
  assert.equal(context.frontierReviewSchedule()[0].interval,14);
  // the mastery line ignores recall rows; reviews never change the mastery level
  context.state.learningEvidence=[app('GRAD',3),{concept:'GRAD',kind:'recall',day:5,caseId:'grad-fp16',correct:false}];
  assert.match(context.frontierMasteryEvidenceHtml('GRAD',{latest:true}),/Applied on your own: right hypothesis/);
  assert.equal(context.frontierMasteryEvidence('GRAD').independent,1);
  // interleaving: several due concepts, most overdue first, no two domains in a row
  context.state.day=50;context.state.learningEvidence=[app('CONTAM',2),app('GRAD',2),app('PP',9),app('TTFT',30)];
  const q=context.frontierReviewQueue();
  assert.equal(q.map(x=>x.term).join(','),'CONTAM,GRAD,PP,TTFT');
  for(let i=1;i<q.length;i++)assert.notEqual(q[i].domain,q[i-1].domain);
  // Next up mentions due reviews only when nothing more pressing waits
  assert.match(context.frontierNextUpHtml(),/data-fl-next-review/);assert.match(context.frontierNextUpHtml(),/4 concepts are ready/);
  context.state.activeRun.incident='nan';context.state.selectedIncident='nan';
  assert.doesNotMatch(context.frontierNextUpHtml(),/data-fl-next-review/,'an incident comes before any review');
  // every concept has two review cases whose answers are among their options
  for(const c of context.frontierConcepts()){
    context.state.day=100;context.state.learningEvidence=[app(c.term,1)];
    const first=context.frontierReviewQueue()[0];assert.equal(first.term,c.term);
    assert(first.case.options.some(o=>o[0]===first.case.answer),`${c.term}: answer must be an option`);
    assert(first.case.why&&first.case.prompt,`${c.term}: case needs a prompt and an explanation`);
    context.state.learningEvidence.push({concept:c.term,kind:'recall',day:1,caseId:first.case.id,correct:true});
    const second=context.frontierReviewQueue()[0];assert.notEqual(second.case.id,first.case.id,`${c.term}: needs a second, different case`);
    assert(second.case.options.some(o=>o[0]===second.case.answer));
  }
  const before=snap();
  context.frontierReviewSchedule();context.frontierReviewQueue();context.frontierReviewHtml(null);context.frontierReviewGrade('GRAD','grad-fp16','overflow');
  assert.equal(snap(),before,'review reads never change state');assert.equal(storage.size,0,'review reads never write storage');
}
// L06 adaptive recommendation: what the next ordinary incident should test, explained,
// with every concept and "Surprise me" always available.
{
  const {context,storage}=fixture({activeRun:{name:'NOVA-12',progress:40,phase:'pretraining',incident:null},selectedIncident:null,day:30,role:'Full-Stack Frontier Engineer'});
  const snap=()=>JSON.stringify(context.state);
  const app=(concept,day,extra={})=>({concept,kind:'application',day,correctHypothesis:true,hints:0,falseMoves:0,independent:true,...extra});
  // Nothing met yet: every concept is new, so the first in curriculum order is recommended.
  let recs=context.frontierRecommendations();
  assert.equal(recs.length,incidentTerms.length,'every incident concept can be chosen');
  assert.equal(recs[0].term,'GRAD');assert.match(recs[0].reasons[0],/not met it yet/);
  let html=context.frontierFocusHtml();
  assert.match(html,/NEXT INCIDENT · YOUR CHOICE/);assert.match(html,/Recommended: Gradient explosion/);assert.match(html,/data-fl-focus-recommended="GRAD"/);
  for(const {term} of incidentTerms)assert.match(html,new RegExp(`data-fl-focus-term="${term}"`),`${term} must be choosable`);
  assert.match(html,/data-fl-focus-term="" aria-pressed="true"/,'with no focus, Surprise me is the current choice');
  assert.match(html,/Builds on gradients and learning rate/);assert.match(html,/clears after that incident/);
  // Help-only evidence outranks unmet concepts; solid evidence drops to the bottom.
  context.state.learningEvidence=[app('GRAD',2),app('GRAD',4),app('PP',3,{independent:false,hints:2})];
  recs=context.frontierRecommendations();
  assert.equal(recs[0].term,'PP');assert.match(recs[0].reasons[0],/only with help/);
  assert.equal(recs.at(-1).term,'GRAD');assert.equal(recs.at(-1).score,0);
  // Overconfidence counts as uncertainty: a Certain call that missed lifts a concept.
  context.state.learningEvidence=[app('CONTAM',3,{confidence:'sure',correctHypothesis:false,independent:false})];
  recs=context.frontierRecommendations();assert.equal(recs[0].term,'CONTAM');assert(recs[0].reasons.some(r=>/certain and the hypothesis missed/.test(r)));
  // A missed review adds a reason; applying it in the last two days lowers it so there is a gap first.
  context.state.learningEvidence=[app('TTFT',10),{concept:'TTFT',kind:'recall',day:12,caseId:'x',correct:false}];
  let ttft=context.frontierRecommendations().find(r=>r.term==='TTFT');assert(ttft.reasons.some(r=>/missed its last review/.test(r)));assert.equal(ttft.score,3);
  context.state.learningEvidence=[app('TTFT',29)];
  ttft=context.frontierRecommendations().find(r=>r.term==='TTFT');assert.equal(ttft.score,0);assert(ttft.reasons.some(r=>/last two days/.test(r)));
  // Role interest breaks ties between equally new concepts.
  context.state.learningEvidence=[];context.state.role='Inference Engineer';
  recs=context.frontierRecommendations();assert.equal(recs[0].term,'TTFT');assert(recs[0].reasons.some(r=>/Inference Engineer job you chose/.test(r)));
  // A chosen focus is shown as the choice, with its own reasons; an unknown focus is ignored.
  context.state.learningFocus={term:'DPO',day:30};
  assert.equal(context.frontierLearningFocus().term,'DPO');
  html=context.frontierFocusHtml();assert.match(html,/The next incident will test DPO/);assert.match(html,/data-fl-focus="DPO"/);assert.match(html,/data-fl-focus-term="DPO" aria-pressed="true"/);assert.match(html,/data-fl-focus-term="" aria-pressed="false"/);
  context.state.learningFocus={term:'NOPE'};assert.equal(context.frontierLearningFocus(),null);
  const before=snap();
  context.frontierRecommendations();context.frontierFocusHtml();context.frontierLearningFocus();
  assert.equal(snap(),before,'recommendation reads never change state');assert.equal(storage.size,0,'recommendation reads never write storage');
}
// Your concepts: one page with every concept's evidence, review timing, calibration and a way to choose it.
{
  const {context,storage}=fixture({activeRun:{name:'NOVA-12',progress:40,phase:'pretraining',incident:null},selectedIncident:null,day:20,role:'Full-Stack Frontier Engineer'});
  const snap=()=>JSON.stringify(context.state);
  const app=(concept,day,extra={})=>({concept,kind:'application',day,correctHypothesis:true,hints:0,falseMoves:0,independent:true,...extra});
  let m=context.frontierMasteryMap();
  const codeTerms=['AMP','MEM','DDP','MASK','ACCUM','EVAL','SHIFT','SCHED','PAD','SCALE','KVPOS','SAMPLE','CLIP','DECAY','SHUF','ZERO','LEAK','RESUME','PADSIDE','RANK0','VOCAB','LOGITS','FDROP','SDPAMASK','AMPCLIP','CUDATIME','MAPLOC','NOGRAD','HEADS','BFSUM','CONTIG','INPLACE','GRADAVG','SOFTDIM','TIE','ARGMAX','SHARD','SFTMASK','GREEDY','EOS','KLPEN','PPL','LNORM','RESID','POSEMB','TOPP','MEANPOOL','DPOLOSS','GQA','RMSNORM','SWIGLU','TEMP','PPOCLIP','KDTEMP','ROPE','TOPK','BTLOSS','REPPEN','INITSTD','ADAMV','LORA','SMAX','KVCAT','INT8','NCE','GRPOADV','DROPSCALE','SMOOTH','COSINE','BEAMLEN','PACK','MIX','PASSK','ADAMBIAS','SPECDEC','QFILTER','GBATCH','BESTOFN','EVALSE','EMA','LRSCALE','GAE','ZLOSS','SOFTCAP','ECE','BLEUBP','AUXLB','TPSPLIT','RLOO','ADAMW','FLOPS','CHINOPT','MFU','PIPEBUB','ZERO3','MAJVOTE','GNORM','KVMEM','ROOFLINE','ONLINESM','SWA','BPB','MOECAP','KLEST','WARMUP','TOKMEAN','ELO','RECALLK','MRR','GUMBEL','LOGSM','JACCARD','POSINTERP','WORKERSEED','EXACTMATCH','TOKF1','COSSIM','DOUBLEBOS','MINP','NDCG','ATTNSINK','MUP','NGRAMLAP','ADVDETACH','WINRATE','LSCALE','FILLMIN','ALIBI','RINGAR','BOOTSTRAP','KLCTRL','NOSYNC','PARAMS','ENTROPY','BRIER','KAPPA','REWNORM','CTXFIT','GELU','GNS','LION','AMDAHL','LANGSAMP','POWER','WSD','ORPO','MINHASH','RECOMP','BUSBW','SPEARMAN','SIMPO','BPE','NODECAY','IPO','FFNRATIO','GLOBALRANK','MACROAVG','EARLYSTOP','MCNORM','ROPEFREQ','ADAMMEM','ROUTERNORM','NGRAMBLOCK','PRECISION','QKNORM','LOGRATIO','KVRING','SAMPLERLEN','GROUPQUANT','CLIPSYM','DOCMASK','CLIPACCUM','EMBSCALE','CLASSWEIGHT','CKPTAVG','PREFIXHASH','PADPOS','EXACTDEDUP','GENPROMPT','VOCABPAD','AUROC','PACKPOS','VCLIP','SQRTLR','MULTILABEL','WER','LOGSUM','SCHEDACCUM','FOCAL','FP32MASTER','PAGEDBLOCKS','TPROW','SPLITLEAK','RMLAST','FBETA','LLRD','PAIREDSE','BATCHSTOP','PPLSTRIDE','TEMPTOPP','ROPEV','EVALDUP','WARMUPACCUM','ANSWEREXTRACT','TRUNCSIDE','STOPSTRING','MIXTOKENS','DPOREF','LOSSLOG','DROPKEEP','RESIDINIT','FINALNORM','EOTMASK','TPBIAS','FEWSHOTLEAK','JUDGEORDER','ADAMBETAS','GRADNORMLOG','LORAINIT','ALLGATHERDIM','INITBCAST','PPLBASE','MASKAFTERSM','BATCHMEAN','THRESHTEST','DOUBLEDECAY','DDPPREFIX','MASKDIAG','RANK0COLLECTIVE','ADVMASKPAD','CLIPVALUE','MCLETTER','BESTSEED','OLDLOGP','REFDROPOUT','POSOFF','SAVEBARRIER','PPLMEAN','RANKMEAN','FFNACT','ATTNDROP','SCHEDRESUME','GRPOLEN','NANSKIP','LOSSEMA','SEEDORDER','ROUTERNOISE','ZEROINIT','PAIRSHUFFLE','TIMEOUTPASS','NCCLDEVICE','DOUBLEMEAN','FP32LOGITS','GROUPRESHAPE','EVALSPLIT','MAXNEWTOK','FSDPOPTIM','UNEVENSHARD','OPTIMEPOCH','BESTCKPT','RESIDDROP','ROUTERDETACH','VTARGET','SKIPDENOM','BCASTSRC','VALLOADER','FREEZESCOPE','ATTNVALUES','PADMASKAXIS','PREFTIES','PASSKGREEDY','UNUSEDPARAMS','SEEDSTEP','ACCUMZERO','ROPEQK','KTRANSPOSE','RFTFILTER','FEWSHOTPOS','REDUCEDST','SCHEDORDER','LATEPARAMS','MTPSHIFT','GREEDYROLL','ASYNCWAIT','CLUSTERSE','SETDEVICE','SCALERSTEP','ACCUMREM','HEADSCALE','KLSELF','ALIASGATHER','FSDPCLIP','MANYCOMP','SYNCBN','COSEND','SEQLOGP','ROUGETOK','STEPWORLD','SHUFBUF','ROLLTEMP','EVALGRAD','GENSPENT','CKPTLORA','NODESHARD','LOCALRANK','SCALEAVG','MISSINGEOS','RECOMPILE','DOUBLESHIFT','KLARGS','ZEROSAVE','DDPDIV','SELFMATCH','LASTBATCH','SAVEMODEL','LNEPS','ROLLDROP','SYNCBNORDER','EVALSMOOTH','LAMBDALR','SETEPOCHRANK','TWOBACK','COMPILEDKEYS','RECOMPUTERNG','PADEOS','WORLDSIZE','PERTEST','NONEVOTE','NONEGRADS','BACKTOTRAIN','CTXLEN','DPOBETA','BYPASSDDP','SHUFGOLD','SELFPAIRS','NANCOMPARE','SECONDOPT','LORAMERGE','MAXLENGTH','ALWAYSNOSYNC','SUBSETSEED','FEWSAMPLES','LASTTOKEN','DATARESUME','ZEROLATE','AMPFLAG','BESTPERPROMPT','PREDIVIDE','CUTOFF','NORMINIT','CHUNKOFF','SCALEDLOG','TIECOUNT','PASTEOS','NCCLTO','TYPECMP','DOUBLESTEP','CLAMPEDLOSS','WSCOLLAPSE','PROMPTFREE','SHAREDLOG','INDEXBASE','NAMEDJUDGE','MASKEDMEAN','PADIDX','RETAINGRAPH','SPLITHALVES','KLTARGET','SAMPLERSEED','PRECISIONK','LRATTR','REENTRANT','LOWERCASE','KLSIGN','DLBARRIER','DUPHITS','SCOREPARSE','STEPZERO','ACCUMBOUND','DOUBLESCALE','FORMATREWARD','SEEDGROUP','COLLORDER','SHAREDIDS','DETACHEDAUX','TOKENCOUNT','PREPACKTRUNC','BETASCOPE','INTAVG','ANYGOLD','EVALHEAD','LABELLAYOUT','ADDITIVEMASK','VALUEZERO','REFCACHE','RANK0STEP','MISALIGNED','EVALDEN','TOTALSTEPS','SPECIALTEXT','DETRATIO','LATEADAPTER','RANK0RESUME','CORPUSBLEU','MINUSSIGN','COMPOUNDLR','PLATEAULR','MLMSPECIAL','MULTITURN','REDUCEOP','VOTENORM','STALECACHE','EMABUFFERS','REINITLOAD','TOKENSHUFFLE','GROUPONE','VOCABSHARD','AUCTHRESH','ZEROPOINT','SCALERRESUME','LENSORT','SPLITDEDUP','VALUEMASK','MASTERADDR','JUDGETEMP','LASTLOGITS','WARMUPLEN','CHARCOUNT','KLPROMPT','FLOATREDUCE','FLOATEQ','SPECRESID','DEDUPTHRESH','BCELOGITS','POSMOD','RMOPTIM','A2ASPLIT','GOLDFIRST','NIBBLE','ZIPTRUNC','ARGMAXLOSS','EPOCHCOUNT','CUTOFFEOS','RSOUTSIZE','ONESIDENORM','TOKDECODE','TOKSAMPLE','WHERENAN','PARTROT','PRMAGG','FP16REDUCE','EMPTYCAT','BLOCKLEAK','SEEDSPLIT','DECAYSTEP','MOEFLOPS','RMMARGIN','SENDDEADLOCK','NUMCOMMAS','RANKSAMPLE','SALTEDHASH','DOUBLESMOOTH','TIEDCOUNT','TOPPLOGP','LOCALEXPERT','SUBMATCH','BIASORDER','DROPCOPIES','ADAMEPS','CUSEQLENS','KTOSIGN','DPGROUP','WILSONCI','BEAMINIT','HTMLENTITY','HEINIT','MINLRRATIO','CDPO','TPCOMMS','PASSHATK','DECODETPS','RESERVOIR','WDLR','ATTNFLOPS','NEFTUNE','CPZIGZAG','MAPDENOM','SPECBONUS','SHARDREM','EMAINIT','SPIKECHECK','SYNCWEIGHTS','TPDROPSEED','FUNCCORRECT','TYPICAL','MINHASHSEED','TRAINABLE','MASKSHIFT','ADVBROADCAST','ONEFONEB','PARSEFAIL','CACHEADAPTER','DEDUPORDER','BNMOMENTUM','ROPEFP32','REFTOKENS','ERRFEEDBACK','ZCRIT','MULTIEOS','MOJIBAKE','MUONNORM','FIMORDER','TOOLMASK','RINGMERGE','BESSEL','GRAMMARMASK','NFKC','SAMRESTORE','PREFIXLM','TASKVEC','DILOCO','MCNEMAR','FP8SCALE','GOPHERLEN','LOOKAHEAD','PARALLELBLOCK','CAIREVISE','GROUPARG','PERMPVAL','PERCHANNEL','PPLFILTER','SCHEDFREE','AUXFREE','PERPROMPT','ASYNCSNAP','HOLM','LRUEVICT','CJKCOUNT','SWABN','WORKERSHARD','QLORAMERGE','HSDPMESH','MACROF1','NTKSCALE','MINHASHBANDS','LAMBTRUST','REWARM','CLIPHIGHER','ELASTICACCUM','MCC','PRESENCEPEN','DUPLINES','ADAFACTOR','DOREMI','DRGRPO','INTERBUBBLE','BALACC','CFGTEXT','TERMPUNCT','AGC','SEQWARM','BONKL','STRAGGLER','BHFDR','EPSSAMPLE','STOPWORDS','NESTEROV','REPEATDATA','RMENSEMBLE','ACTMEM','KENDALL','CONTRASTSEARCH','BLOOMFP','STOCHDEPTH','FERTILITY','RPONLL','ALLGATHER','MICROF1','ETASAMPLE','DOMAINBLOCK','SHRINKPERT','DIGITSPLIT','SLICHINGE','ZERO2MEM','COHENSD','MLACACHE','ELLIPSISRULE','EMAHALF','SQRTCOOL','RFTDEDUP','PPCOMM','UNPAIREDSE','SMOOTHQ','ALPHAWORDS','MUONRMS','MIXEPOCHS','OVERLONG','OVERLAP','TEMPSCALE','SPECEXPECT','URLNORM','WARMUPRULE','SPANCORRUPT','RDPO','SPACTMEM','CHANCENORM','DECODEBW','LONGLINES','GRADNOISE','EMBSHRINK','KTOBAL','FSDPCOMM','DESIGNEFF','SWAKV','TOP2GRAM','GRADCENT','AWTAU','RMOVER','TREELAT','FISHERZ','LITTLE','BULLETLINES','DPSGD','CHINLOSS','AWR','HFU','SPEARBROWN','MIROSTAT','C4WORDS','GLOROT','NONEMB','REMAX','YOUNG','ELOUPDATE','TPOT','SIMHASH','RSLORA','YARNTEMP','DYNSAMPLE','EPTRAFFIC','BOOTPCT','KIVI','LANGID','MUONSCOPE','HPSCALE','MCLABEL','ULYSSES','PRBASE','CONTRASTDEC','EDUSCORE','LAYERSCALE','QKCLIP','GSPORATIO','VPPBUB','BONFERRONI','AWQSCALE','SYMBOLRATIO','CAUTIOUS','KAPLANN','TTRLVOTE','POWERSGD','ROUGEL','H2OEVICT','C4SENT','STOCHROUND','DEPTHMUP','PAIRSELECT','TPNODE','COHENH','TOPNSIGMA','GOPHERWORDS','ADEMAMIX','CRITBATCH','GKDSAMPLE','FSDPNOSYNC','DISTINCTN','EARLYEXIT','DUPNGRAM','SHAMPOO','BPEMERGES','SELFINSTRUCT','HIERAR','SAMPLESIZE','LORAMEM','ALNUMFRAC','KAHAN','MUPOUT','SPIN','PPSLOW','FLEISS','GROUPBITS','C4SPAN','CLIPCLAMP','PADWASTE','BONWIN','OFFLOAD','BTELO','PREFILL','C4LOREM','SQRTCKPT','POWERFIT','OPTPOLICY','CKPTBW','CI95','KVBATCH','UTF8LEN','RESTARTS','COSINELEN','ENTBONUS','GBITBYTES','NGRAM13','SPECALPHA','PIICOUNT','ADAGRADSUM','TRAINDAYS','TRDPO','DPDEGREE','ACCNORM','INT4SCALE','LINEFREQ','UNCERTW','BATCHRAMP','TRUNCIS','SCALEEFF','BRIERSKILL','WEIGHTMEM','KEEPFRAC','INVSQRT','UPCYCLE','KLSTOP','KVREPLICATE','BINEDGE','TOKCOST','QCLABELS','MIXUP','MUPATTN','SEQKL','EPEXPERTS','EDITSIM','PREFILLCHUNKS','FTLABEL','SWAAVG','DEEPNORM','RMACC','TOKPERGPU','BLEUGEO','BLOCKIDX','WORDSPLIT','SOPHIA','SLIDEWIN','DUALCLIP','MTBF','PEARSON','FREQPEN','SHORTLINES','ONECYCLE','SHAREDEXP','CPO','DDPBUCKET','CHRF','MINTOKENS','C4JS','HUBER','ROUTERZ','REWCLIP','GPIPEMEM','LOGLOSS','TOKBUDGET','SUBSTRDEDUP','SAMNORM','CHINCHILLA','DORA','REDUCESCATTER','MINK','MBR','DCLMTOP','ADAM8BIT','PRELN','WARMRM','EXPCAP','IFEVALLOOSE','MEDUSA','C4POLICY','GALORE','DIFFATTN','RESTFILTER','ZBH1','SWEBENCH','EAGLE','DSIR','ADAMMINI','NGPT','SELFREWARD','HPZ','HELMWIN','FLASHDECODE','SEMDEDUP','ADABELIEF','RHO1','RLAIFPOS','FSDPPREFETCH','LIVEBENCH','SNAPKV','D4PROTO','LAWA','MOD','WPO','FP8AG','MMLUPRO','TOVA','QURATING','LORAPLUS','BLTPATCH','STEPDPO','STALEASGD','GPQADIAMOND','SCISSORHANDS','ASKLLM','GROKFAST','PERILN','VINEPPO','DUALPIPE','BOXEDLAST','SPECTREE','NEMOCC','PRODIGY','SIGMOIDATTN','SPPO','DEMORES','BFCL','JAMBAKV','MAGPIE','SPAMCLIP','NSAGATE','COCONUT','SDILOCO','SIMPLEQA','QUESTPAGE','REGMIX','PISSA','RETNET','PRIME','PIPEDREAM','LONGBENCH','DUOATTN','SOFTDEDUP','MARSGRAD','VALUERES','UNLIKELY','DDPORDER','EVALPLUS','EAGLE2','IFD','ADAN','COPE','HUMPBACK','SWARM','BBH','PYRAMIDKV','WRAP','NOVOGRAD','HYENAFFT','QUIETSTAR','LOCALSGD','HELLASWAG','JACOBI','UNIMAX','BITNET','XLSTM','REINFORCEPP','HOGWILD','WINOGRANDE','TOTBEAM','ALPAGASUS','MIXOUT','DELTANET','ODIN','GSPMD','BERTSCORE','HYDRA','DEITA','LOFTQ','GRIFFIN','STEERLM','SIGNUM','ALPACALC','SPLITWISE','INSTAG','ADOPT','RWKV','RAFT','PETALS','FACTSCORE','BILD','SUPERFILTER','LAYERDROP','TTT','REFLEXION','EXPERTCHOICE','SELFCHECK','LLMLINGUA','SKILLIT','IA3','MATRYOSHKA','RRHF','QSGD','GEVAL','SKELETON','TINYSTORIES','PROMPTTUNE','LONGLORA','ULTRAFEEDBACK','MEGABLOCKS','LAMBADA','COLBERT','MINIPILE','VERA','MAMBA','DPOP','GOSSIP','ARC','DIVBEAM','WEBTEXT'];
  assert.equal(m.total,incidentTerms.length+codeTerms.length,'the map counts incident and Code Lab concepts');assert.equal(m.onOwn,0);assert.equal(m.reviewsDue,0);assert.equal(m.recommended,'GRAD');
  assert(m.concepts.every(c=>c.level==='none'&&c.step===0&&c.review===null));
  assert(m.concepts.filter(c=>!codeTerms.includes(c.term)).every(c=>c.focusable),'incident concepts can be chosen as a focus');
  assert(m.concepts.filter(c=>codeTerms.includes(c.term)).every(c=>!c.focusable),'Code Lab concepts have no incident to focus on');
  let html=context.frontierMasteryMapHtml();
  assert.match(html,/0 of 937<\/b><span>applied on your own/);
  assert.match(html,/Joins your reviews once you fix it in Code Lab/);for(const t of codeTerms)assert.match(html,new RegExp(`data-fl-map-practice="${t}"`),`${t} links to Code Lab`);
  assert.doesNotMatch(html,/data-fl-map-practice="GRAD"/,'incident concepts do not link to Code Lab');assert.doesNotMatch(html,/data-fl-map-cal/,'no calibration until a confidence has been said');assert.doesNotMatch(html,/data-fl-map-review/,'no review button with nothing due');
  assert.match(html,/Joins your reviews once you apply it/);assert.match(html,/Recommended next/);
  for(const {term} of incidentTerms){assert.match(html,new RegExp(`data-fl-map-focus="${term}" aria-pressed="false"`));assert.match(html,new RegExp(`data-fl-map-study="${term}"`))}
  assert.match(html,/In plain words/,'each concept can be studied from the map');
  // Evidence, reviews and calibration show up on the right cards.
  context.state.learningEvidence=[app('GRAD',2,{confidence:'sure'}),app('GRAD',4,{confidence:'sure'}),app('PP',10,{independent:false,hints:2,confidence:'sure',correctHypothesis:false}),app('TTFT',20,{confidence:'guess'}),{concept:'GRAD',kind:'recall',day:5,caseId:'x',correct:true}];
  context.state.learningFocus={term:'PP',day:20};
  m=context.frontierMasteryMap();
  const by=Object.fromEntries(m.concepts.map(c=>[c.term,c]));
  assert.equal(by.GRAD.level,'solid');assert.equal(by.GRAD.step,4);assert.equal(by.GRAD.independent,2);
  assert.equal(by.PP.level,'assisted');assert.equal(by.PP.assisted,1);assert.equal(by.PP.focused,true);
  assert.equal(by.TTFT.level,'independent');assert.equal(by.TTFT.review.due,false);assert.equal(by.TTFT.review.inDays,1);
  assert.equal(by.GRAD.review.due,true,'GRAD was last seen on day 5 with one right recall, so its 3-day review is due');assert.equal(by.PP.review.due,true);
  assert.equal(m.onOwn,2);assert.equal(m.solid,1);assert.equal(m.reviewsDue,2);assert.equal(m.focus,'PP');
  html=context.frontierMasteryMapHtml();
  assert.match(html,/data-fl-map-focus="PP" aria-pressed="true">The next incident will test this/);
  assert.match(html,/2 reviews are ready/);assert.match(html,/data-fl-map-review/);assert.equal((html.match(/class="fl-map-review"/g)||[]).length,1,'only the review button carries the button class');assert.match(html,/<p class="fl-map-when" data-fl-map-due="true">Review ready now/);
  assert.match(html,/<b>Certain<\/b> right 2 of 3/);assert.match(html,/<b>Guessing<\/b> right 1 of 1/);assert.doesNotMatch(html,/<b>Fairly sure<\/b>/,'levels never said are left out');
  assert.match(html,/Next review in 1 day/);assert.match(html,/1 on your own, 0 with help/);assert.match(html,/data-fl-map-concept="GRAD" data-fl-level="solid"/);
  const before=snap();context.frontierMasteryMap();context.frontierMasteryMapHtml();
  assert.equal(snap(),before,'map reads never change state');assert.equal(storage.size,0,'map reads never write storage');
}
// The incident draw honours the focus once, then clears it (frontier-lab.js owns the draw).
{
  const draw=labSource.match(/const focus=state\.learningFocus\?[^;]+;r\.incident=\(focus\|\|pool\[[^;]+;if\(focus\)state\.learningFocus=null;/);
  assert(draw,'advanceRun must pick the focused incident and clear the focus');
  const ws=fs.readFileSync('workstation.js','utf8'),owner=ws.match(/function setLearningFocus\(term\)\{[^\n]+\}/)[0];
  const ctx={state:{day:7,learningFocus:null},INCIDENTS:incidentTerms,saved:0,rendered:0};ctx.save=()=>ctx.saved++;ctx.render=()=>ctx.rendered++;vm.createContext(ctx);vm.runInContext(owner,ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.setLearningFocus('ttft'))),{term:'TTFT'});assert.equal(ctx.state.learningFocus.term,'TTFT');assert.equal(ctx.state.learningFocus.day,7);
  assert.equal(ctx.setLearningFocus('MADEUP'),null,'an unknown concept is refused');assert.equal(ctx.state.learningFocus.term,'TTFT','a refused focus leaves the choice alone');
  ctx.setLearningFocus('');assert.equal(ctx.state.learningFocus,null,'an empty term clears the focus (Surprise me)');
}
console.log('Frontier learning domain: concept coverage, Next-up priority, mastery evidence, confidence calibration, review spacing, recommendations, the concept map, read purity and navigation passed');

// Code Lab fixes are evidence for their concepts: the wording names Code Lab, the first clean fix
// counts as on your own, a fix with help counts as assisted, and the next step points back to Code Lab.
{
  const {context}=fixture({day:9});
  for(const [term,scen] of [['AMP','amp'],['MEM','oom'],['DDP','sync'],['MASK','mask'],['ACCUM','accum'],['EVAL','evalmode'],['SHIFT','shift'],['SCHED','sched'],['PAD','pad'],['SCALE','scale'],['KVPOS','kvpos'],['SAMPLE','sample'],['CLIP','clip'],['DECAY','decay'],['SHUF','shuffle'],['ZERO','zerograd'],['LEAK','leak'],['RESUME','resume'],['PADSIDE','padside'],['RANK0','ranksave'],['VOCAB','resize'],['LOGITS','logits'],['FDROP','fdrop'],['SDPAMASK','sdpa'],['AMPCLIP','ampclip'],['CUDATIME','cudatime'],['MAPLOC','mapload'],['NOGRAD','nograd'],['HEADS','heads'],['BFSUM','bfsum'],['CONTIG','contig'],['INPLACE','inplace'],['GRADAVG','gradavg'],['SOFTDIM','softdim'],['TIE','tie'],['ARGMAX','argmax'],['SHARD','shard'],['SFTMASK','sftmask'],['GREEDY','greedy'],['EOS','eos'],['KLPEN','klpen'],['PPL','ppl'],['LNORM','lnorm'],['RESID','resid'],['POSEMB','posemb'],['TOPP','topp'],['MEANPOOL','meanpool'],['DPOLOSS','dpo'],['GQA','gqa'],['RMSNORM','rmsnorm'],['SWIGLU','swiglu'],['TEMP','temp'],['PPOCLIP','ppoclip'],['KDTEMP','distill'],['ROPE','rope'],['TOPK','topk'],['BTLOSS','rmloss'],['REPPEN','reppen'],['INITSTD','initstd'],['ADAMV','adamv'],['LORA','lora'],['SMAX','softmax'],['KVCAT','kvcat'],['INT8','int8'],['NCE','infonce'],['GRPOADV','grpo'],['DROPSCALE','dropscale'],['SMOOTH','labelsmooth'],['COSINE','cosine'],['BEAMLEN','beamlen'],['PACK','packeos'],['MIX','mixw'],['PASSK','passk'],['ADAMBIAS','adambias'],['SPECDEC','specdec'],['QFILTER','qfilter'],['GBATCH','gbatch'],['BESTOFN','bestofn'],['EVALSE','evalse'],['EMA','ema'],['LRSCALE','lrscale'],['GAE','gae'],['ZLOSS','zloss'],['SOFTCAP','softcap'],['ECE','ece'],['BLEUBP','bleubp'],['AUXLB','auxlb'],['TPSPLIT','tpsplit'],['RLOO','rloo'],['ADAMW','adamw'],['FLOPS','flops'],['CHINOPT','chinopt'],['MFU','mfu'],['PIPEBUB','pipebub'],['ZERO3','zero3'],['MAJVOTE','majvote'],['GNORM','gnorm'],['KVMEM','kvmem'],['ROOFLINE','roofline'],['ONLINESM','onlinesm'],['SWA','swa'],['BPB','bpb'],['MOECAP','moecap'],['KLEST','klest'],['WARMUP','warmup'],['TOKMEAN','tokmean'],['ELO','elo'],['RECALLK','recallk'],['MRR','mrr'],['GUMBEL','gumbel'],['LOGSM','logsm'],['JACCARD','jaccard'],['POSINTERP','posinterp'],['WORKERSEED','workerseed'],['EXACTMATCH','exactmatch'],['TOKF1','tokf1'],['COSSIM','cossim'],['DOUBLEBOS','doublebos'],['MINP','minp'],['NDCG','ndcg'],['ATTNSINK','attnsink'],['MUP','mup'],['NGRAMLAP','overlap'],['ADVDETACH','advdetach'],['WINRATE','winrate'],['LSCALE','lossscale'],['FILLMIN','fillmin'],['ALIBI','alibi'],['RINGAR','ringar'],['BOOTSTRAP','bootstrap'],['KLCTRL','klctrl'],['NOSYNC','nosync'],['PARAMS','params'],['ENTROPY','entropy'],['BRIER','brier'],['KAPPA','kappa'],['REWNORM','rewnorm'],['CTXFIT','ctxfit'],['GELU','gelu'],['GNS','gns'],['LION','lion'],['AMDAHL','amdahl'],['LANGSAMP','langsamp'],['POWER','power'],['WSD','wsd'],['ORPO','orpo'],['MINHASH','minhash'],['RECOMP','recomp'],['BUSBW','busbw'],['SPEARMAN','spearman'],['SIMPO','simpo'],['BPE','bpe'],['NODECAY','nodecay'],['IPO','ipo'],['FFNRATIO','ffnratio'],['GLOBALRANK','globalrank'],['MACROAVG','macroavg'],['EARLYSTOP','earlystop'],['MCNORM','mcnorm'],['ROPEFREQ','ropefreq'],['ADAMMEM','adammem'],['ROUTERNORM','routernorm'],['NGRAMBLOCK','ngramblock'],['PRECISION','precision'],['QKNORM','qknorm'],['LOGRATIO','logratio'],['KVRING','kvring'],['SAMPLERLEN','samplerlen'],['GROUPQUANT','groupquant'],['CLIPSYM','clipsym'],['DOCMASK','docmask'],['CLIPACCUM','clipaccum'],['EMBSCALE','embscale'],['CLASSWEIGHT','classweight'],['CKPTAVG','ckptavg'],['PREFIXHASH','prefixhash'],['PADPOS','padpos'],['EXACTDEDUP','exactdedup'],['GENPROMPT','genprompt'],['VOCABPAD','vocabpad'],['AUROC','auroc'],['PACKPOS','packpos'],['VCLIP','vclip'],['SQRTLR','sqrtlr'],['MULTILABEL','multilabel'],['WER','wer'],['LOGSUM','logsum'],['SCHEDACCUM','schedaccum'],['FOCAL','focal'],['FP32MASTER','fp32master'],['PAGEDBLOCKS','pagedblocks'],['TPROW','tprow'],['SPLITLEAK','splitleak'],['RMLAST','rmlast'],['FBETA','fbeta'],['LLRD','llrd'],['PAIREDSE','pairedse'],['BATCHSTOP','batchstop'],['PPLSTRIDE','pplstride'],['TEMPTOPP','temptopp'],['ROPEV','ropev'],['EVALDUP','evaldup'],['WARMUPACCUM','warmupaccum'],['ANSWEREXTRACT','answerextract'],['TRUNCSIDE','truncside'],['STOPSTRING','stopstring'],['MIXTOKENS','mixtokens'],['DPOREF','dporef'],['LOSSLOG','losslog'],['DROPKEEP','dropkeep'],['RESIDINIT','residinit'],['FINALNORM','finalnorm'],['EOTMASK','eotmask'],['TPBIAS','tpbias'],['FEWSHOTLEAK','fewshotleak'],['JUDGEORDER','judgeorder'],['ADAMBETAS','adambetas'],['GRADNORMLOG','gradnormlog'],['LORAINIT','lorainit'],['ALLGATHERDIM','allgatherdim'],['INITBCAST','initbcast'],['PPLBASE','pplbase'],['MASKAFTERSM','maskaftersm'],['BATCHMEAN','batchmean'],['THRESHTEST','threshtest'],['DOUBLEDECAY','doubledecay'],['DDPPREFIX','ddpprefix'],['MASKDIAG','maskdiag'],['RANK0COLLECTIVE','rank0collective'],['ADVMASKPAD','advmaskpad'],['CLIPVALUE','clipvalue'],['MCLETTER','mcletter'],['BESTSEED','bestseed'],['OLDLOGP','oldlogp'],['REFDROPOUT','refdropout'],['POSOFF','posoff'],['SAVEBARRIER','savebarrier'],['PPLMEAN','pplmean'],['RANKMEAN','rankmean'],['FFNACT','ffnact'],['ATTNDROP','attndrop'],['SCHEDRESUME','schedresume'],['GRPOLEN','grpolen'],['NANSKIP','nanskip'],['LOSSEMA','lossema'],['SEEDORDER','seedorder'],['ROUTERNOISE','routernoise'],['ZEROINIT','zeroinit'],['PAIRSHUFFLE','pairshuffle'],['TIMEOUTPASS','timeoutpass'],['NCCLDEVICE','nccldevice'],['DOUBLEMEAN','doublemean'],['FP32LOGITS','fp32logits'],['GROUPRESHAPE','groupreshape'],['EVALSPLIT','evalsplit'],['MAXNEWTOK','maxnewtok'],['FSDPOPTIM','fsdpoptim'],['UNEVENSHARD','unevenshard'],['OPTIMEPOCH','optimepoch'],['BESTCKPT','bestckpt'],['RESIDDROP','residdrop'],['ROUTERDETACH','routerdetach'],['VTARGET','vtarget'],['SKIPDENOM','skipdenom'],['BCASTSRC','bcastsrc'],['VALLOADER','valloader'],['FREEZESCOPE','freezescope'],['ATTNVALUES','attnvalues'],['PADMASKAXIS','padmaskaxis'],['PREFTIES','prefties'],['PASSKGREEDY','passkgreedy'],['UNUSEDPARAMS','unusedparams'],['SEEDSTEP','seedstep'],['ACCUMZERO','accumzero'],['ROPEQK','ropeqk'],['KTRANSPOSE','ktranspose'],['RFTFILTER','rftfilter'],['FEWSHOTPOS','fewshotpos'],['REDUCEDST','reducedst'],['SCHEDORDER','schedorder'],['LATEPARAMS','lateparams'],['MTPSHIFT','mtpshift'],['GREEDYROLL','greedyroll'],['ASYNCWAIT','asyncwait'],['CLUSTERSE','clusterse'],['SETDEVICE','setdevice'],['SCALERSTEP','ampscaler'],['ACCUMREM','accumrem'],['HEADSCALE','headscale'],['KLSELF','klself'],['ALIASGATHER','aliasgather'],['FSDPCLIP','fsdpclip'],['MANYCOMP','manycomp'],['SYNCBN','syncbn'],['COSEND','cosclamp'],['SEQLOGP','seqlogp'],['ROUGETOK','rougechar'],['STEPWORLD','stepworld'],['SHUFBUF','shufbuf'],['ROLLTEMP','rolltemp'],['EVALGRAD','evalgrad'],['GENSPENT','genspent'],['CKPTLORA','ckptlora'],['NODESHARD','nodeshard'],['LOCALRANK','localrank'],['SCALEAVG','scaleavg'],['MISSINGEOS','missingeos'],['RECOMPILE','recompile'],['DOUBLESHIFT','doubleshift'],['KLARGS','klargs'],['ZEROSAVE','zerosave'],['DDPDIV','ddpdiv'],['SELFMATCH','selfmatch'],['LASTBATCH','lastbatch'],['SAVEMODEL','savemodel'],['LNEPS','lneps'],['ROLLDROP','rolldrop'],['SYNCBNORDER','syncbnorder'],['EVALSMOOTH','evalsmooth'],['LAMBDALR','lambdalr'],['SETEPOCHRANK','setepochrank'],['TWOBACK','twoback'],['COMPILEDKEYS','compiledkeys'],['RECOMPUTERNG','recomputerng'],['PADEOS','padeos'],['WORLDSIZE','worldsize'],['PERTEST','pertest'],['NONEVOTE','nonevote'],['NONEGRADS','nonegrads'],['BACKTOTRAIN','backtotrain'],['CTXLEN','ctxlen'],['DPOBETA','dpobeta'],['BYPASSDDP','bypassddp'],['SHUFGOLD','shufgold'],['SELFPAIRS','selfpairs'],['NANCOMPARE','nancompare'],['SECONDOPT','secondopt'],['LORAMERGE','loramerge'],['MAXLENGTH','maxlength'],['ALWAYSNOSYNC','alwaysnosync'],['SUBSETSEED','subsetseed'],['FEWSAMPLES','fewsamples'],['LASTTOKEN','lasttoken'],['DATARESUME','dataresume'],['ZEROLATE','zerolate'],['AMPFLAG','ampflag'],['BESTPERPROMPT','bestperprompt'],['PREDIVIDE','predivide'],['CUTOFF','cutoff'],['NORMINIT','norminit'],['CHUNKOFF','chunkoff'],['SCALEDLOG','scaledlog'],['TIECOUNT','tiecount'],['PASTEOS','pasteos'],['NCCLTO','ncclto'],['TYPECMP','typecmp'],['DOUBLESTEP','doublestep'],['CLAMPEDLOSS','clampedloss'],['WSCOLLAPSE','wscollapse'],['PROMPTFREE','promptfree'],['SHAREDLOG','sharedlog'],['INDEXBASE','indexbase'],['NAMEDJUDGE','namedjudge'],['MASKEDMEAN','maskedmean'],['PADIDX','padidx'],['RETAINGRAPH','retaingraph'],['SPLITHALVES','splithalves'],['KLTARGET','kltarget'],['SAMPLERSEED','samplerseed'],['PRECISIONK','precisionk'],['LRATTR','lrattr'],['REENTRANT','reentrant'],['LOWERCASE','lowercase'],['KLSIGN','klsign'],['DLBARRIER','dlbarrier'],['DUPHITS','duphits'],['SCOREPARSE','scoreparse'],['STEPZERO','stepzero'],['ACCUMBOUND','accumbound'],['DOUBLESCALE','doublescale'],['FORMATREWARD','formatreward'],['SEEDGROUP','seedgroup'],['COLLORDER','collorder'],['SHAREDIDS','sharedids'],['DETACHEDAUX','detachedaux'],['TOKENCOUNT','tokencount'],['PREPACKTRUNC','prepacktrunc'],['BETASCOPE','betascope'],['INTAVG','intavg'],['ANYGOLD','anygold'],['EVALHEAD','evalhead'],['LABELLAYOUT','labellayout'],['ADDITIVEMASK','additivemask'],['VALUEZERO','valuezero'],['REFCACHE','refcache'],['RANK0STEP','rank0step'],['MISALIGNED','misaligned'],['EVALDEN','evalden'],['TOTALSTEPS','totalsteps'],['SPECIALTEXT','specialtext'],['DETRATIO','detratio'],['LATEADAPTER','lateadapter'],['RANK0RESUME','rank0resume'],['CORPUSBLEU','corpusbleu'],['MINUSSIGN','minussign'],['COMPOUNDLR','compoundlr'],['PLATEAULR','plateaulr'],['MLMSPECIAL','mlmspecial'],['MULTITURN','multiturn'],['REDUCEOP','reduceop'],['VOTENORM','votenorm'],['STALECACHE','stalecache'],['EMABUFFERS','emabuffers'],['REINITLOAD','reinitload'],['TOKENSHUFFLE','tokenshuffle'],['GROUPONE','groupone'],['VOCABSHARD','vocabshard'],['AUCTHRESH','aucthresh'],['ZEROPOINT','zeropoint'],['SCALERRESUME','scalerresume'],['LENSORT','lensort'],['SPLITDEDUP','splitdedup'],['VALUEMASK','valuemask'],['MASTERADDR','masteraddr'],['JUDGETEMP','judgetemp'],['LASTLOGITS','lastlogits'],['WARMUPLEN','warmuplen'],['CHARCOUNT','charcount'],['KLPROMPT','klprompt'],['FLOATREDUCE','floatreduce'],['FLOATEQ','floateq'],['SPECRESID','specresid'],['DEDUPTHRESH','dedupthresh'],['BCELOGITS','bcelogits'],['POSMOD','posmod'],['RMOPTIM','rmoptim'],['A2ASPLIT','a2asplit'],['GOLDFIRST','goldfirst'],['NIBBLE','nibble'],['ZIPTRUNC','ziptrunc'],['ARGMAXLOSS','argmaxloss'],['EPOCHCOUNT','epochcount'],['CUTOFFEOS','cutoffeos'],['RSOUTSIZE','rsoutsize'],['ONESIDENORM','onesidenorm'],['TOKDECODE','tokdecode'],['TOKSAMPLE','toksample'],['WHERENAN','wherenan'],['PARTROT','partrot'],['PRMAGG','prmagg'],['FP16REDUCE','fp16reduce'],['EMPTYCAT','emptycat'],['BLOCKLEAK','blockleak'],['SEEDSPLIT','seedsplit'],['DECAYSTEP','decaystep'],['MOEFLOPS','moeflops'],['RMMARGIN','rmmargin'],['SENDDEADLOCK','senddeadlock'],['NUMCOMMAS','numcommas'],['RANKSAMPLE','ranksample'],['SALTEDHASH','saltedhash'],['DOUBLESMOOTH','doublesmooth'],['TIEDCOUNT','tiedcount'],['TOPPLOGP','topplogp'],['LOCALEXPERT','localexpert'],['SUBMATCH','submatch'],['BIASORDER','biasorder'],['DROPCOPIES','dropcopies'],['ADAMEPS','adameps'],['CUSEQLENS','cuseqlens'],['KTOSIGN','ktosign'],['DPGROUP','dpgroup'],['WILSONCI','wilsonci'],['BEAMINIT','beaminit'],['HTMLENTITY','htmlentity'],['HEINIT','heinit'],['MINLRRATIO','minlrratio'],['CDPO','cdpo'],['TPCOMMS','tpcomms'],['PASSHATK','passhatk'],['DECODETPS','decodetps'],['RESERVOIR','reservoir'],['WDLR','wdlr'],['ATTNFLOPS','attnflops'],['NEFTUNE','neftune'],['CPZIGZAG','cpzigzag'],['MAPDENOM','mapdenom'],['SPECBONUS','specbonus'],['SHARDREM','shardrem'],['EMAINIT','emainit'],['SPIKECHECK','spikecheck'],['SYNCWEIGHTS','syncweights'],['TPDROPSEED','tpdropseed'],['FUNCCORRECT','funccorrect'],['TYPICAL','typical'],['MINHASHSEED','minhashseed'],['TRAINABLE','trainable'],['MASKSHIFT','maskshift'],['ADVBROADCAST','advbroadcast'],['ONEFONEB','onefoneb'],['PARSEFAIL','parsefail'],['CACHEADAPTER','cacheadapter'],['DEDUPORDER','deduporder'],['BNMOMENTUM','bnmomentum'],['ROPEFP32','ropefp32'],['REFTOKENS','reftokens'],['ERRFEEDBACK','errfeedback'],['ZCRIT','zcrit'],['MULTIEOS','multieos'],['MOJIBAKE','mojibake'],['MUONNORM','muonnorm'],['FIMORDER','fimorder'],['TOOLMASK','toolmask'],['RINGMERGE','ringmerge'],['BESSEL','bessel'],['GRAMMARMASK','grammarmask'],['NFKC','nfkc'],['SAMRESTORE','samrestore'],['PREFIXLM','prefixlm'],['TASKVEC','taskvec'],['DILOCO','diloco'],['MCNEMAR','mcnemar'],['FP8SCALE','fp8scale'],['GOPHERLEN','gopherlen'],['LOOKAHEAD','lookahead'],['PARALLELBLOCK','parallelblock'],['CAIREVISE','cairevise'],['GROUPARG','grouparg'],['PERMPVAL','permpval'],['PERCHANNEL','perchannel'],['PPLFILTER','pplfilter'],['SCHEDFREE','schedfree'],['AUXFREE','auxfree'],['PERPROMPT','perprompt'],['ASYNCSNAP','asyncsnap'],['HOLM','holm'],['LRUEVICT','lruevict'],['CJKCOUNT','cjkcount'],['SWABN','swabn'],['WORKERSHARD','workershard'],['QLORAMERGE','qloramerge'],['HSDPMESH','hsdpmesh'],['MACROF1','macrof1'],['NTKSCALE','ntkscale'],['MINHASHBANDS','minhashbands'],['LAMBTRUST','lambtrust'],['REWARM','rewarm'],['CLIPHIGHER','cliphigher'],['ELASTICACCUM','elasticaccum'],['MCC','mcc'],['PRESENCEPEN','presencepen'],['DUPLINES','duplines'],['ADAFACTOR','adafactor'],['DOREMI','doremi'],['DRGRPO','drgrpo'],['INTERBUBBLE','interbubble'],['BALACC','balacc'],['CFGTEXT','cfgtext'],['TERMPUNCT','termpunct'],['AGC','agc'],['SEQWARM','seqwarm'],['BONKL','bonkl'],['STRAGGLER','straggler'],['BHFDR','bhfdr'],['EPSSAMPLE','epssample'],['STOPWORDS','stopwords'],['NESTEROV','nesterov'],['REPEATDATA','repeatdata'],['RMENSEMBLE','rmensemble'],['ACTMEM','actmem'],['KENDALL','kendall'],['CONTRASTSEARCH','contrastsearch'],['BLOOMFP','bloomfp'],['STOCHDEPTH','stochdepth'],['FERTILITY','fertility'],['RPONLL','rponll'],['ALLGATHER','allgather'],['MICROF1','microf1'],['ETASAMPLE','etasample'],['DOMAINBLOCK','domainblock'],['SHRINKPERT','shrinkperturb'],['DIGITSPLIT','digitsplit'],['SLICHINGE','slichinge'],['ZERO2MEM','zero2mem'],['COHENSD','cohensd'],['MLACACHE','mlacache'],['ELLIPSISRULE','ellipsisrule'],['EMAHALF','emahalflife'],['SQRTCOOL','sqrtcooldown'],['RFTDEDUP','rftdedup'],['PPCOMM','ppcomm'],['UNPAIREDSE','unpairedse'],['SMOOTHQ','smoothquant'],['ALPHAWORDS','alphawords'],['MUONRMS','muonrms'],['MIXEPOCHS','mixepochs'],['OVERLONG','overlong'],['OVERLAP','overlapstep'],['TEMPSCALE','tempscale'],['SPECEXPECT','specexpect'],['URLNORM','urlnorm'],['WARMUPRULE','warmuprule'],['SPANCORRUPT','spancorrupt'],['RDPO','rdpo'],['SPACTMEM','spactmem'],['CHANCENORM','chancenorm'],['DECODEBW','decodebw'],['LONGLINES','longlines'],['GRADNOISE','gradnoise'],['EMBSHRINK','embshrink'],['KTOBAL','ktobalance'],['FSDPCOMM','fsdpcomm'],['DESIGNEFF','designeffect'],['SWAKV','swakv'],['TOP2GRAM','top2gram'],['GRADCENT','gradcent'],['AWTAU','awtau'],['RMOVER','rmover'],['TREELAT','treelat'],['FISHERZ','fisherz'],['LITTLE','littlelaw'],['BULLETLINES','bulletlines'],['DPSGD','dpsgd'],['CHINLOSS','chinloss'],['AWR','awr'],['HFU','hfu'],['SPEARBROWN','spearbrown'],['MIROSTAT','mirostat'],['C4WORDS','c4words'],['GLOROT','glorotinit'],['NONEMB','nonemb'],['REMAX','remax'],['YOUNG','younginterval'],['ELOUPDATE','eloupdate'],['TPOT','reqlatency'],['SIMHASH','simhash'],['RSLORA','rslora'],['YARNTEMP','yarntemp'],['DYNSAMPLE','dynsample'],['EPTRAFFIC','eptraffic'],['BOOTPCT','bootpct'],['KIVI','kivi'],['LANGID','langid'],['MUONSCOPE','muonscope'],['HPSCALE','hpscale'],['MCLABEL','mclabel'],['ULYSSES','ulysses'],['PRBASE','prbase'],['CONTRASTDEC','contrastdec'],['EDUSCORE','eduscore'],['LAYERSCALE','layerscale'],['QKCLIP','qkclip'],['GSPORATIO','gsporatio'],['VPPBUB','vppbubble'],['BONFERRONI','bonferroni'],['AWQSCALE','awqscale'],['SYMBOLRATIO','symbolratio'],['CAUTIOUS','cautious'],['KAPLANN','kaplann'],['TTRLVOTE','ttrlvote'],['POWERSGD','powersgd'],['ROUGEL','rougel'],['H2OEVICT','h2oevict'],['C4SENT','c4sent'],['STOCHROUND','stochround'],['DEPTHMUP','depthmup'],['PAIRSELECT','pairselect'],['TPNODE','tpnode'],['COHENH','cohenh'],['TOPNSIGMA','topnsigma'],['GOPHERWORDS','gopherwords'],['ADEMAMIX','ademamix'],['CRITBATCH','critbatch'],['GKDSAMPLE','gkdsample'],['FSDPNOSYNC','fsdpnosync'],['DISTINCTN','distinctn'],['EARLYEXIT','earlyexit'],['DUPNGRAM','dupngram'],['SHAMPOO','shampoo'],['BPEMERGES','bpemerges'],['SELFINSTRUCT','selfinstruct'],['HIERAR','hierar'],['SAMPLESIZE','samplesize'],['LORAMEM','loramem'],['ALNUMFRAC','alnumfrac'],['KAHAN','kahan'],['MUPOUT','mupout'],['SPIN','spin'],['PPSLOW','ppslow'],['FLEISS','fleiss'],['GROUPBITS','groupbits'],['C4SPAN','c4span'],['CLIPCLAMP','clipclamp'],['PADWASTE','padwaste'],['BONWIN','bonwin'],['OFFLOAD','offload'],['BTELO','btelo'],['PREFILL','prefill'],['C4LOREM','c4lorem'],['SQRTCKPT','sqrtckpt'],['POWERFIT','powerfit'],['OPTPOLICY','optpolicy'],['CKPTBW','ckptbw'],['CI95','ci95'],['KVBATCH','kvbatch'],['UTF8LEN','utf8len'],['RESTARTS','restarts'],['COSINELEN','cosinelen'],['ENTBONUS','entbonus'],['GBITBYTES','gbitbytes'],['NGRAM13','ngram13'],['SPECALPHA','specalpha'],['PIICOUNT','piicount'],['ADAGRADSUM','adagradsum'],['TRAINDAYS','traindays'],['TRDPO','trdpo'],['DPDEGREE','dpdegree'],['ACCNORM','accnorm'],['INT4SCALE','int4scale'],['LINEFREQ','linefreq'],['UNCERTW','uncertw'],['BATCHRAMP','batchramp'],['TRUNCIS','truncis'],['SCALEEFF','scaleeff'],['BRIERSKILL','brierskill'],['WEIGHTMEM','weightmem'],['KEEPFRAC','keepfrac'],['INVSQRT','invsqrt'],['UPCYCLE','upcycle'],['KLSTOP','klstop'],['KVREPLICATE','kvreplicate'],['BINEDGE','binedge'],['TOKCOST','tokcost'],['QCLABELS','qclabels'],['MIXUP','mixup'],['MUPATTN','mupattn'],['SEQKL','seqkl'],['EPEXPERTS','epexperts'],['EDITSIM','editsim'],['PREFILLCHUNKS','prefillchunks'],['FTLABEL','ftlabel'],['SWAAVG','swaavg'],['DEEPNORM','deepnorm'],['RMACC','rmacc'],['TOKPERGPU','tokpergpu'],['BLEUGEO','bleugeo'],['BLOCKIDX','blockidx'],['WORDSPLIT','wordsplit'],['SOPHIA','sophia'],['SLIDEWIN','slidewin'],['DUALCLIP','dualclip'],['MTBF','mtbf'],['PEARSON','pearson'],['FREQPEN','freqpen'],['SHORTLINES','shortlines'],['ONECYCLE','onecycle'],['SHAREDEXP','sharedexp'],['CPO','cpo'],['DDPBUCKET','ddpbucket'],['CHRF','chrf'],['MINTOKENS','mintokens'],['C4JS','c4js'],['HUBER','huber'],['ROUTERZ','routerz'],['REWCLIP','rewclip'],['GPIPEMEM','gpipemem'],['LOGLOSS','logloss'],['TOKBUDGET','tokbudget'],['SUBSTRDEDUP','substrdedup'],['SAMNORM','samnorm'],['CHINCHILLA','chinchilla'],['DORA','dora'],['REDUCESCATTER','reducescatter'],['MINK','mink'],['MBR','mbr'],['DCLMTOP','dclmtop'],['ADAM8BIT','adam8bit'],['PRELN','preln'],['WARMRM','warmrm'],['EXPCAP','expcap'],['IFEVALLOOSE','ifevalloose'],['MEDUSA','medusa'],['C4POLICY','c4policy'],['GALORE','galore'],['DIFFATTN','difftrans'],['RESTFILTER','restfilter'],['ZBH1','zbh1'],['SWEBENCH','swebench'],['EAGLE','eagle'],['DSIR','dsir'],['ADAMMINI','adammini'],['NGPT','ngpt'],['SELFREWARD','selfreward'],['HPZ','hpz'],['HELMWIN','helmwin'],['FLASHDECODE','flashdecode'],['SEMDEDUP','semdedup'],['ADABELIEF','adabelief'],['RHO1','rho1'],['RLAIFPOS','rlaifpos'],['FSDPPREFETCH','fsdpprefetch'],['LIVEBENCH','livebench'],['SNAPKV','snapkv'],['D4PROTO','d4proto'],['LAWA','lawa'],['MOD','mod'],['WPO','wpo'],['FP8AG','fp8ag'],['MMLUPRO','mmlupro'],['TOVA','tova'],['QURATING','qurating'],['LORAPLUS','loraplus'],['BLTPATCH','bltpatch'],['STEPDPO','stepdpo'],['STALEASGD','staleasgd'],['GPQADIAMOND','gpqadiamond'],['SCISSORHANDS','scissorhands'],['ASKLLM','askllm'],['GROKFAST','grokfast'],['PERILN','periln'],['VINEPPO','vineppo'],['DUALPIPE','dualpipe'],['BOXEDLAST','boxedlast'],['SPECTREE','spectree'],['NEMOCC','nemocc'],['PRODIGY','prodigy'],['SIGMOIDATTN','sigmoidattn'],['SPPO','sppo'],['DEMORES','demores'],['BFCL','bfcl'],['JAMBAKV','jambakv'],['MAGPIE','magpie'],['SPAMCLIP','spamclip'],['NSAGATE','nsagate'],['COCONUT','coconut'],['SDILOCO','sdiloco'],['SIMPLEQA','simpleqa'],['QUESTPAGE','questpage'],['REGMIX','regmix'],['PISSA','pissa'],['RETNET','retnet'],['PRIME','prime'],['PIPEDREAM','pipedream'],['LONGBENCH','longbench'],['DUOATTN','duoattn'],['SOFTDEDUP','softdedup'],['MARSGRAD','marsgrad'],['VALUERES','valueres'],['UNLIKELY','unlikely'],['DDPORDER','ddporder'],['EVALPLUS','evalplus'],['EAGLE2','eagle2'],['IFD','ifd'],['ADAN','adan'],['COPE','cope'],['HUMPBACK','humpback'],['SWARM','swarm'],['BBH','bbh'],['PYRAMIDKV','pyramidkv'],['WRAP','wrap'],['NOVOGRAD','novograd'],['HYENAFFT','hyenafft'],['QUIETSTAR','quietstar'],['LOCALSGD','localsgd'],['HELLASWAG','hellaswag'],['JACOBI','jacobi'],['UNIMAX','unimax'],['BITNET','bitnet'],['XLSTM','xlstm'],['REINFORCEPP','reinforcepp'],['HOGWILD','hogwild'],['WINOGRANDE','winogrande'],['TOTBEAM','totbeam'],['ALPAGASUS','alpagasus'],['MIXOUT','mixout'],['DELTANET','deltanet'],['ODIN','odin'],['GSPMD','gspmd'],['BERTSCORE','bertscore'],['HYDRA','hydra'],['DEITA','deita'],['LOFTQ','loftq'],['GRIFFIN','griffin'],['STEERLM','steerlm'],['SIGNUM','signum'],['ALPACALC','alpacalc'],['SPLITWISE','splitwise'],['INSTAG','instag'],['ADOPT','adopt'],['RWKV','rwkv'],['RAFT','rafttune'],['PETALS','petals'],['FACTSCORE','factscore'],['BILD','bild'],['SUPERFILTER','superfilter'],['LAYERDROP','layerdrop'],['TTT','ttt'],['REFLEXION','reflexion'],['EXPERTCHOICE','expertchoice'],['SELFCHECK','selfcheck'],['LLMLINGUA','llmlingua'],['SKILLIT','skillit'],['IA3','ia3'],['MATRYOSHKA','matryoshka'],['RRHF','rrhf'],['QSGD','qsgd'],['GEVAL','geval'],['SKELETON','skeleton'],['TINYSTORIES','tinystories'],['PROMPTTUNE','prompttune'],['LONGLORA','longlora'],['ULTRAFEEDBACK','ultrafeedback'],['MEGABLOCKS','megablocks'],['LAMBADA','lambada'],['COLBERT','colbert'],['MINIPILE','minipile'],['VERA','vera'],['MAMBA','mamba'],['DPOP','dpop'],['GOSSIP','gossip'],['ARC','arc'],['DIVBEAM','divbeam'],['WEBTEXT','webtext']]){
    const c=context.frontierConcept(term);assert(c,`${term} concept exists`);
    for(const key of ['objective','plain','technical','math','misconception'])assert(String(c[key]||'').length>=20,`${c.id}.${key} too thin`);
    assert(c.sources.length>=2&&c.sources.every(s=>/\(\d{4}\)/.test(s)),`${c.id} needs dated primary sources`);
    assert(c.check.options.some(o=>o[0]===c.check.answer)&&c.check.options.length>=3,`${c.id} check is well formed`);
    assert(c.prerequisites.length>=1);assert(Object.isFrozen(c));
  }
  let html=context.frontierMasteryEvidenceHtml('AMP',{latest:true});
  assert.match(html,/Find and fix it in Code Lab/,'with no evidence the next step is the Code Lab exercise');
  context.state.learningEvidence=[{concept:'AMP',kind:'application',source:'code-lab',scenario:'amp',day:9,correctHypothesis:true,lineMisses:0,hints:0,falseMoves:0,independent:true},
    {concept:'MEM',kind:'application',source:'code-lab',scenario:'oom',day:9,correctHypothesis:false,lineMisses:2,hints:0,falseMoves:1,independent:false}];
  html=context.frontierMasteryEvidenceHtml('AMP',{latest:true});
  assert.match(html,/Fixed in Code Lab on your own/);assert.match(html,/counts once/);
  html=context.frontierMasteryEvidenceHtml('MEM',{latest:true});
  assert.match(html,/Fixed in Code Lab with help: 2 wrong lines, 1 wrong fix\./);
  const m=context.frontierMasteryMap(),by=Object.fromEntries(m.concepts.map(c=>[c.term,c]));
  assert.equal(by.AMP.level,'independent');assert.equal(by.MEM.level,'assisted');assert.equal(by.DDP.level,'none');assert.equal(m.onOwn,1);
}

// L08 engineering track: replayed from evidence and models in day order; only shown work counts.
{
  const app=(concept,day,independent,source='incident')=>({concept,kind:'application',source,day,independent,correctHypothesis:independent,hints:independent?0:1,falseMoves:0});
  const {context}=fixture({day:30,models:[{name:'NOVA-1',day:6},{name:'NOVA-2',day:14}],learningEvidence:[
    app('GRAD',3,false),app('GRAD',4,true),app('TTFT',5,true),
    {concept:'GRAD',kind:'recall',day:6,correct:true},{concept:'GRAD',kind:'recall',day:7,correct:false},
    app('AMP',9,true,'code-lab'),app('DPO',12,true),app('GRAD',13,true)]});
  const before=JSON.stringify(context.state);
  const t=context.frontierCareerTrack();
  assert.equal(JSON.stringify(context.state),before,'reading the track changes nothing');
  assert.equal(t.level,'senior');assert.equal(t.title,'Senior Engineer');
  assert.equal(t.reachedDay,12,'Senior needs four on your own across three areas and a model: met by DPO on day 12');
  assert.deepEqual(JSON.parse(JSON.stringify(t.history.map(h=>[h.id,h.day]))),[['eng1',null],['eng2',5],['senior',12]]);
  assert.deepEqual(JSON.parse(JSON.stringify(t.have)),{onOwn:4,domains:3,solid:1,models:2,recalls:1});
  assert.equal(t.next.level,'staff');
  assert.deepEqual(JSON.parse(JSON.stringify(t.next.needs.map(n=>[n.key,n.have,n.need,n.met]))),[['onOwn',4,6,false],['domains',3,4,false],['solid',1,2,false],['models',2,3,false],['recalls',1,3,false]]);
  const html=context.frontierMasteryMapHtml();
  assert.match(html,/data-fl-track-level="senior"/);assert.match(html,/Reached on day 12/);assert.match(html,/Next: Staff Engineer/);
  assert.match(html,/data-fl-track-need="recalls"[^>]*><span>Reviews answered right<\/span><b>1 of 3<\/b>/);
  assert.equal(context.frontierMasteryMap().track.level,'senior');
  // Help never counts toward the track, and a fresh lab starts at Engineer I.
  const helped=fixture({models:[],learningEvidence:[app('GRAD',2,false),app('TTFT',3,false),app('PP',4,false)]}).context.frontierCareerTrack();
  assert.equal(helped.level,'eng1');assert.equal(helped.reachedDay,null);assert.equal(helped.next.needs[0].have,0);
  // Every concept solid, plenty of models and reviews: the top of the track.
  const all=['GRAD','PP','CONTAM','TTFT','DPO','AMP','MEM','DDP'],ev=[];all.forEach((c,i)=>{ev.push(app(c,i+1,true),app(c,i+20,true))});for(let i=0;i<8;i++)ev.push({concept:'GRAD',kind:'recall',day:40+i,correct:true});
  const top=fixture({models:[1,2,3,4,5].map(d=>({day:d})),learningEvidence:ev}).context;
  assert.equal(top.frontierCareerTrack().level,'principal');assert.equal(top.frontierCareerTrack().next,null);assert.match(top.frontierCareerTrackHtml(),/Top of the track/);
}
console.log('career track ok');

// The moment a step is reached shows only where it happened.
{
  const app=(concept,day,independent)=>({concept,kind:'application',source:'incident',day,independent,correctHypothesis:independent,hints:independent?0:1,falseMoves:0});
  const {context}=fixture({day:9,models:[{name:'NOVA-1',day:2}],learningEvidence:[app('GRAD',3,true),app('TTFT',5,true),app('DPO',7,false)]});
  const before=JSON.stringify(context.state);
  const html=context.frontierTrackMomentHtml('concept','TTFT');
  assert.match(html,/data-fl-track-moment="eng2"/);assert.match(html,/You are now an Engineer II/);assert.match(html,/Next is Senior Engineer/);
  assert.equal(context.frontierTrackMomentHtml('concept','GRAD'),'','GRAD did not reach a step');
  assert.equal(context.frontierTrackMomentHtml('concept','DPO'),'','help never reaches a step');
  assert.equal(context.frontierTrackMomentHtml('model'),'','the model came before Engineer II and met nothing');
  assert.equal(context.frontierTrackMomentHtml('recall','GRAD'),'');
  assert.equal(JSON.stringify(context.state),before,'the moment is a pure read');
  // A shipped model can be what reaches Senior.
  const sen=fixture({models:[{name:'NOVA-2',day:11}],learningEvidence:[app('GRAD',3,true),app('TTFT',5,true),app('PP',6,true),app('DPO',8,true)]}).context;
  assert.match(sen.frontierTrackMomentHtml('model'),/You are now a Senior Engineer/);
}
console.log('track moment ok');

// Next up names your title and what the next step needs, only when nothing urgent is on.
{
  const app=(concept,day)=>({concept,kind:'application',source:'incident',day,independent:true,correctHypothesis:true,hints:0,falseMoves:0});
  const {context}=fixture({activeRun:{name:'NOVA-3',progress:30,phase:'pretraining',incident:null},selectedIncident:null,models:[],learningEvidence:[app('GRAD',2),app('TTFT',3),app('PP',4)]});
  const line=context.frontierTrackLine();
  assert.equal(line.text,'Next: Senior Engineer needs 1 more concept applied on your own and 1 more model shipped.');
  assert.match(context.frontierNextUpHtml(),/data-fl-next-track="eng2"[^>]*><b>Engineer II<\/b> · Next: Senior Engineer needs 1 more concept applied on your own and 1 more model shipped\./);
  const busy=fixture({learningEvidence:[app('GRAD',2)]}).context;
  assert.doesNotMatch(busy.frontierNextUpHtml(),/data-fl-next-track/,'an incident in progress keeps Next up on the incident');
  const fresh=fixture({activeRun:null,selectedIncident:null,models:[],learningEvidence:[]}).context.frontierTrackLine();
  assert.equal(fresh.text,'Next: Engineer II needs 2 more concepts applied on your own.');
}
console.log('track line ok');

// Causal masking joins as a Code Lab concept with its own review case.
{
  const {context}=fixture({day:4});
  const c=context.frontierConcept('MASK');assert.equal(c.domain,'Pretraining');assert.equal(c.practice,'code-lab');assert.equal(c.scenario,'mask');
  assert.match(c.math,/e⁰ = 1/);assert.match(c.misconception,/leak/);
  const by=Object.fromEntries(context.frontierMasteryMap().concepts.map(x=>[x.term,x]));assert.equal(by.MASK.level,'none');assert.equal(Object.keys(by).length,937);
}
console.log('causal mask ok');
