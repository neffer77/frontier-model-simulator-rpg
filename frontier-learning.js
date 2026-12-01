// Phase 6 learning layer (L02 guided next action, L04 just-in-time concepts,
// L05 mastery evidence).
// Read-only projections over canonical state. Nothing in this file mutates the
// simulation, the mailbox or navigation history on read; opening a suggestion
// goes through the existing FrontierOS launch/navigation owners.
(function(){
  'use strict';
  const g=window;
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const live=()=>{try{return typeof state!=='undefined'&&state?state:{}}catch{return{}}};
  const incidents=()=>{try{return typeof INCIDENTS!=='undefined'?INCIDENTS:[]}catch{return[]}};
  const cases=()=>{try{return typeof WORKSTATION_CASES!=='undefined'?WORKSTATION_CASES:{}}catch{return{}}};

  // Concept library. Stable ids; every incident term maps to exactly one node.
  // Incident numbers are simulated and labelled as such in the UI. Sources are
  // the primary papers a reader can check; they are references, not evidence
  // about the player's run.
  const CONCEPTS=Object.freeze([
    {id:'training.gradient-explosion',term:'GRAD',domain:'Pretraining',title:'Gradient explosion and loss spikes',
      objective:'Tell a symptom fix (clipping, lower LR) apart from finding the trigger (a bad batch, precision overflow).',
      prerequisites:['foundations.gradients','training.learning-rate'],
      plain:'The gradient says how hard to push every weight. When it suddenly becomes huge, one update throws the model far off course and the loss jumps, sometimes all the way to NaN. Ask first what changed at that step.',
      technical:'Track the global gradient norm ‖g‖ next to the loss. A norm that rises orders of magnitude within a few steps, together with a data-loader change, points at a pathological batch; a slow rise that tracks the LR schedule points at the optimizer. Gradient clipping caps ‖g‖ and limits the damage, but it treats the symptom: replaying the suspect batch at a checkpoint is what isolates the cause. Low-precision overflow (fp16 without loss scaling) is a third, separate explanation.',
      math:'Clipping by global norm: if ‖g‖ > c, use g · c / ‖g‖. The update size becomes bounded by η·c, where η is the learning rate. A spike from 0.8 to 81 (about 100×) with c = 1 is cut back to unit norm, so training survives, but the offending batch is still in the stream.',
      misconception:'"Clipping fixed it, so we know the cause." Clipping hides the spike; it does not tell you which input or setting produced it.',
      check:{prompt:'Loss and grad-norm spike at the exact step a new data shard becomes active. What is the cheapest evidence that separates a bad batch from a bad learning rate?',
        options:[['replay','Replay the suspect batch from the last good checkpoint'],['lr','Lower the learning rate 10× and resume'],['clip','Turn on gradient clipping and watch the loss']],answer:'replay',
        why:'Replaying the batch from a known-good state reproduces (or fails to reproduce) the spike. Changing LR or clipping changes the system and can make the symptom disappear without identifying the trigger.'},
      sources:['Pascanu, Mikolov, Bengio (2013), On the difficulty of training recurrent neural networks','Micikevicius et al. (2018), Mixed Precision Training']},
    {id:'distributed.pipeline-bubble',term:'PP',domain:'Distributed systems',title:'Pipeline bubbles',
      objective:'Explain why adding pipeline stages without more microbatches leaves GPUs idle.',
      prerequisites:['distributed.parallelism-types'],
      plain:'Pipeline parallelism splits the model into stages on different GPUs, like an assembly line. While the line fills and drains, some stations have nothing to do. More stations with the same amount of work means more idle time.',
      technical:'With p pipeline stages and m microbatches per step, a synchronous schedule such as GPipe or 1F1B spends roughly (p − 1)/(m + p − 1) of the step in fill and drain. Raising p from 2 to 8 at fixed m raises that fraction sharply. The usual levers are more microbatches, an interleaved schedule, or less pipeline depth with other parallelism; adding tensor parallelism adds communication instead.',
      math:'Bubble fraction ≈ (p − 1)/(m + p − 1). With m = 8: p = 2 gives 1/9 ≈ 11%; p = 8 gives 7/15 ≈ 47%. Doubling m to 16 at p = 8 gives 7/23 ≈ 30%.',
      misconception:'"8× the GPUs should give about 8× the throughput." Scaling efficiency depends on where the new GPUs wait, not only on how many there are.',
      check:{prompt:'Moving from 2 to 8 pipeline stages at the same microbatch count cuts MFU in half while kernels look healthy. What is the first lever to try?',
        options:[['mb','Raise microbatches or use an interleaved schedule'],['tp','Add more tensor parallelism'],['hw','Request faster GPUs']],answer:'mb',
        why:'The profiler shows idle fill/drain time, which more microbatches or interleaving shrink directly. More TP adds communication; faster GPUs idle just the same.'},
      sources:['Huang et al. (2019), GPipe','Narayanan et al. (2021), Efficient Large-Scale Language Model Training on GPU Clusters Using Megatron-LM']},
    {id:'data.contamination',term:'CONTAM',domain:'Data',title:'Benchmark contamination',
      objective:'Distinguish contaminated benchmark evidence from independent holdout evidence.',
      prerequisites:['evals.train-test-separation'],
      plain:'If the model has effectively seen the test during training, a higher score shows memory, not skill. A jump that independent tests do not share is a warning, not a win.',
      technical:'Overlap between training data and a benchmark biases the measured score upward. Near-duplicate detection (for example MinHash over n-gram shingles) finds candidate overlap, and provenance records say where those documents came from. A reference catalog of sources is not observed provenance for this run. The defensible comparison is the same model on a clean, independent or newer holdout: if the gain disappears there, the public score was not valid evidence. Overlap plus a gap is strong evidence, but a causal claim needs an ablation (retrain or re-score without the overlapping documents).',
      math:'Estimate Jaccard similarity of shingle sets with k MinHash signatures; the estimate has standard error ≈ √(J(1 − J)/k). Compare slice accuracy with counts: 312 overlapping prompts out of, say, 1,000 can move a score far more than the ±2 seen on controls.',
      misconception:'"A higher public score always means better generalization." And: "the source catalog proves where this run\'s data came from."',
      check:{prompt:'A private coding benchmark rises 14 points after a data refresh, controls rise 1–3, and 312 prompts closely match training documents. What should you predict for a newer, independent holdout?',
        options:[['small','A small gain, similar to the controls'],['same','About the same +14 gain'],['drop','A large drop below the old score']],answer:'small',
        why:'If the uplift comes from overlap, an independent holdout that the refresh did not touch should move like the controls. A matching +14 there would weaken the contamination explanation.'},
      sources:['Brown et al. (2020), Language Models are Few-Shot Learners (data contamination analysis)','Broder (1997), On the resemblance and containment of documents','Magar & Schwartz (2022), Data Contamination: From Memorization to Exploitation']},
    {id:'inference.ttft-prefill',term:'TTFT',domain:'Inference',title:'Time to first token and prefill queues',
      objective:'Separate prefill (prompt processing) latency from decode (per-token) latency when diagnosing an SLO miss.',
      prerequisites:['inference.kv-cache','inference.batching'],
      plain:'A reply has two phases: reading the whole prompt (prefill), then writing one token at a time (decode). If only the wait before the first word grows, the line for prefill is the problem, not the writing speed.',
      technical:'TTFT ≈ queueing delay + prefill compute; inter-token latency (ITL) reflects decode. Long prompts make large, compute-bound prefill bursts that block short interactive requests in a shared queue. When TTFT p99 explodes while ITL barely moves, look at scheduling: prompt-cost-aware routing, chunked prefill, admission control or separate prefill capacity. Speculative decoding speeds decode and does little for a prefill queue.',
      math:'Prefill cost grows with prompt length L: about 2·N·L FLOPs for an N-parameter dense model, plus attention terms that grow with L². A queue at utilization ρ near 1 grows waiting time roughly like ρ/(1 − ρ), so a 3× burst near saturation can multiply TTFT while ITL stays flat.',
      misconception:'"Latency went up, so buy more GPUs." When one phase is queued, scheduling often recovers the SLO for far less.',
      check:{prompt:'At 3× traffic TTFT p99 goes from 1.8 s to 11.4 s while inter-token latency goes from 31 ms to 35 ms. Which change attacks the dominant cause?',
        options:[['route','Prompt-cost-aware routing and prefill caps'],['spec','Enable speculative decoding'],['quant','Quantize the model to 4-bit']],answer:'route',
        why:'Decode is almost unchanged, so the time is spent waiting for prefill. Routing and admission control shorten that queue; speculative decoding and quantization mostly change decode or memory.'},
      sources:['Yu et al. (2022), Orca: A Distributed Serving System for Transformer-Based Generative Models','Kwon et al. (2023), Efficient Memory Management for LLM Serving with PagedAttention','Zhong et al. (2024), DistServe']},
    {id:'post-training.dpo-tradeoffs',term:'DPO',domain:'Post-training',title:'DPO and proxy gains',
      objective:'Judge a preference-tuning result by the slices that matter, not by aggregate win-rate alone.',
      prerequisites:['post-training.sft','evals.slices'],
      plain:'Preference tuning teaches the model to answer the way raters liked. If the rating data over-represents chatty answers, the model can get friendlier and worse at exact tasks at the same time.',
      technical:'Direct Preference Optimization fits a policy to preference pairs while a KL-style term, scaled by β, keeps it close to the reference model. Low β lets the policy move further toward whatever the pairs reward, including style. Aggregate win-rate can rise while tool-call exactness or benign refusal regress. Rebalancing pairs toward under-represented tasks, adding constraint data and tuning β are the usual responses; a release decision should read the per-slice results.',
      math:'L_DPO = −log σ(β[log πθ(y_w|x)/π_ref(y_w|x) − log πθ(y_l|x)/π_ref(y_l|x)]). Larger β penalizes moving away from π_ref more strongly; smaller β allows bigger shifts toward the preferred style.',
      misconception:'"Win-rate went up, so the model is better." A preference proxy can improve while capabilities that the pairs barely cover get worse.',
      check:{prompt:'After DPO, helpfulness win-rate is +6 points but exact tool JSON is −9. A higher-β pilot recovers about 5 tool points. What is the defensible next step?',
        options:[['target','Rebalance pairs toward tool tasks and tune β, then re-run slice evals'],['release','Release now, since win-rate improved'],['revert','Abandon preference tuning entirely']],answer:'target',
        why:'The pilot shows the regression is partly controllable. Targeted data and β tuning keep part of the gain while repairing the slice that would break products.'},
      sources:['Rafailov et al. (2023), Direct Preference Optimization','Ouyang et al. (2022), Training language models to follow instructions with human feedback']}
  ].map(Object.freeze));
  const BY_ID=new Map(CONCEPTS.map(c=>[c.id,c])),BY_TERM=new Map(CONCEPTS.map(c=>[c.term,c]));
  function concept(key){if(!key)return null;return BY_ID.get(String(key))||BY_TERM.get(String(key).toUpperCase())||null}
  function conceptForIncident(incidentId){const i=incidents().find(x=>x.id===incidentId);return i?concept(i.term):null}

  // L05 mastery evidence. A read-only projection: what the player has shown for a
  // concept, with or without help. Old XP (state.knowledge) only ever counts as
  // exposure, so rewards never imply mastery.
  const LEVELS=Object.freeze({none:'Not met yet',exposure:'Seen before',assisted:'Applied with help',independent:'Applied on your own',solid:'Applied on your own twice'});
  function evidenceFor(key){
    const c=concept(key);if(!c)return null;const s=live();
    const rows=(Array.isArray(s.learningEvidence)?s.learningEvidence:[]).filter(e=>e&&e.concept===c.term&&e.kind==='application');
    const independent=rows.filter(e=>e.independent),assisted=rows.filter(e=>!e.independent);
    const exposure=Number(s.knowledge?.[c.term]||0)>0||rows.length>0;
    const level=independent.length>=2?'solid':independent.length?'independent':assisted.length?'assisted':exposure?'exposure':'none';
    const last=rows.length?rows[rows.length-1]:null;
    return {conceptId:c.id,term:c.term,level,label:LEVELS[level],independent:independent.length,assisted:assisted.length,lastDay:last?Number(last.day)||null:null,
      next:level==='solid'?'Try a variant you have not seen to test transfer.':level==='independent'?'Show it once more without hints or rejected actions.':level==='assisted'?'Solve one without hints or a rejected action.':'Resolve an incident that uses it.'};
  }
  function describeEntry(e){
    if(!e)return '';
    if(e.independent)return 'Applied on your own: right hypothesis, no hints, no rejected actions.';
    const parts=[];if(!e.correctHypothesis)parts.push('the hypothesis missed the cause');if(e.hints)parts.push(`${e.hints} hint${e.hints===1?'':'s'}`);if(e.falseMoves)parts.push(`${e.falseMoves} rejected action${e.falseMoves===1?'':'s'}`);
    return `Applied with help: ${parts.join(', ')}.`;
  }
  function evidenceHtml(key,{latest=false}={}){
    const ev=evidenceFor(key);if(!ev)return '';const s=live();
    const entry=latest?[...(Array.isArray(s.learningEvidence)?s.learningEvidence:[])].reverse().find(e=>e&&e.concept===ev.term):null;
    return `<section class="fl-evidence is-${ev.level}" data-fl-evidence="${esc(ev.conceptId)}" data-fl-level="${ev.level}" aria-label="Your evidence for ${esc(ev.term)}"><span class="fl-evidence-kicker">YOUR EVIDENCE · ${esc(ev.term)}</span><strong>${esc(ev.label)}</strong>${entry?`<p data-fl-evidence-latest>${esc(describeEntry(entry))}</p>`:''}<p>${ev.independent||ev.assisted?`${ev.independent} on your own, ${ev.assisted} with help${ev.lastDay?`, last on day ${ev.lastDay}`:''}. `:''}Next: ${esc(ev.next)}</p></section>`;
  }

  // L03 prediction: confidence said before acting, compared with whether the hypothesis was right.
  // A read model over the evidence ledger; it never writes state.
  const CONFIDENCE=Object.freeze({guess:'Guessing',likely:'Fairly sure',sure:'Certain'});
  function calibration(){
    const rows=(Array.isArray(live().learningEvidence)?live().learningEvidence:[]).filter(e=>e&&e.kind==='application'&&CONFIDENCE[e.confidence]);
    return Object.keys(CONFIDENCE).map(level=>{const r=rows.filter(e=>e.confidence===level);return {level,label:CONFIDENCE[level],said:r.length,right:r.filter(e=>e.correctHypothesis).length}});
  }
  function calibrationNote(cal){
    const by=Object.fromEntries(cal.map(x=>[x.level,x]));
    if(by.sure.said>=3&&by.sure.right/by.sure.said<.67)return 'Your Certain calls are right less often than they feel. Look for one more signal before you commit.';
    if(by.guess.said>=3&&by.guess.right/by.guess.said>.67)return 'You are right more often than you think when you guess. Your evidence reading is better than your confidence.';
    if(cal.reduce((n,x)=>n+x.said,0)>=5)return 'Your confidence tracks your results. Keep saying it before you act.';
    return '';
  }
  function calibrationHtml(entry){
    if(!entry||!CONFIDENCE[entry.confidence])return '';
    const cal=calibration(),mine=cal.find(x=>x.level===entry.confidence),note=calibrationNote(cal);
    return `<section class="fl-calibration" data-fl-calibration="${esc(entry.confidence)}" aria-label="Confidence check"><span class="fl-evidence-kicker">CONFIDENCE CHECK</span><strong>You said ${esc(CONFIDENCE[entry.confidence])}, and your hypothesis ${entry.correctHypothesis?'was right':'missed the cause'}.</strong><p>When you say ${esc(CONFIDENCE[entry.confidence])}, you have been right ${mine.right} of ${mine.said} ${mine.said===1?'time':'times'}.</p>${note?`<p data-fl-calibration-note>${esc(note)}</p>`:''}</section>`;
  }

  // Three depths, revealed on demand with native <details>. No canonical state.
  function conceptHtml(c,{open=false,context=''}={}){
    if(!c)return '';
    return `<section class="fl-concept" data-fl-concept="${esc(c.id)}" aria-label="Concept: ${esc(c.title)}">
<header><span>LEARN THE CONCEPT · ${esc(c.domain)}</span><strong>${esc(c.title)}</strong><p>${esc(c.objective)}</p></header>
<details class="fl-depth" data-fl-depth="plain"${open?' open':''}><summary>In plain words</summary><p>${esc(c.plain)}</p></details>
<details class="fl-depth" data-fl-depth="technical"><summary>Technical</summary><p>${esc(c.technical)}</p></details>
<details class="fl-depth" data-fl-depth="math"><summary>Math and numbers</summary><p>${esc(c.math)}</p></details>
<div class="fl-trap"><b>Common trap</b><p>${esc(c.misconception)}</p></div>
<footer><small>${context?esc(context)+' ':''}Incident numbers are simulated. References: ${c.sources.map(esc).join('; ')}.</small></footer></section>`;
  }

  // Transfer check: one low-stakes question that applies the concept to a new case.
  // It never touches canonical state, costs nothing and can be answered again.
  function checkHtml(c,{context=''}={}){
    if(!c?.check)return '';const k=c.check;
    return `<section class="fl-check" data-fl-check="${esc(c.id)}" aria-label="Transfer check: ${esc(c.title)}">
<span class="fl-check-kicker">TRANSFER CHECK · OPTIONAL · NO PENALTY</span><strong>${esc(k.prompt)}</strong>${context?`<p>${esc(context)}</p>`:''}
<div class="fl-check-options" role="group" aria-label="Answers">${k.options.map(o=>`<button type="button" class="fl-check-option" data-fl-check-option="${esc(o[0])}" aria-pressed="false">${esc(o[1])}</button>`).join('')}</div>
<p class="fl-check-feedback" data-fl-check-feedback role="status" aria-live="polite" hidden></p></section>`;
  }
  function answerCheck(button){
    const box=button.closest('[data-fl-check]');const c=concept(box?.dataset.flCheck);if(!c?.check)return null;
    const picked=button.dataset.flCheckOption,correct=picked===c.check.answer;
    for(const b of box.querySelectorAll('[data-fl-check-option]')){const id=b.dataset.flCheckOption;b.setAttribute('aria-pressed',String(id===picked));b.classList.toggle('is-picked',id===picked);b.classList.toggle('is-answer',id===c.check.answer)}
    const fb=box.querySelector('[data-fl-check-feedback]');if(fb){fb.hidden=false;fb.className='fl-check-feedback '+(correct?'is-right':'is-wrong');fb.textContent=(correct?'Right. ':'Not quite. The stronger answer is marked. ')+c.check.why}
    g.frontierEmitEvent?.('learning.transfer.answered',{conceptId:c.id,correct},{source:'frontier-learning'});
    return {conceptId:c.id,correct};
  }

  // ---------- Next up: one clear next action ----------
  function mailNeedsDecision(){
    // Only read an existing mailbox; never seed or migrate it from Home.
    try{if(!localStorage.getItem('frontier.os.mail.v1'))return 0;return Number(g.frontierMailSnapshot?.().counts?.['needs-decision']||0)}catch{return 0}
  }
  function campaignStep(s){
    if(!s.campaign||s.campaign.graduated||s.campaign.companyPriority||typeof g.campaignObjective!=='function')return null;
    try{return g.campaignObjective()}catch{return null}
  }
  const CAMPAIGN_APPS={gameplayGoTrain:'training',gameplayGoModels:'model-lab',gameplayGoTeam:'team',campaignOpenPriority:'company'};
  function incidentStep(s,inc){
    const w=s.workstation&&s.workstation.incidentId===inc.id?s.workstation:null,seen=w?.investigated||[],c=cases()[inc.id],tools=Object.keys(c?.tools||{});
    if(w?.resolved)return null;
    if(!seen.length)return {title:'Look at the evidence first',body:inc.brief,cta:'Inspect metrics',detail:`${inc.id}/metrics`,step:1};
    const dataTool=tools.includes('data')&&!seen.includes('data');
    if(seen.length<2)return {title:'Collect a second, independent signal',body:'One signal fits several explanations. A second tool rules some of them out before you spend money on a fix.',cta:dataTool?'Inspect data':'Open evidence',detail:`${inc.id}/${dataTool?'data':'evidence'}`,step:2};
    if(!w.hypothesis)return {title:'Commit to a hypothesis',body:`You have ${seen.length} inspections and ${(w.evidence||[]).length} evidence records. Pick the explanation they support before you act.`,cta:'Open decision',detail:`${inc.id}/decision`,step:3};
    return {title:'Choose the production action',body:'Act on the hypothesis you committed. A wrong action costs a day and run progress.',cta:'Open decision',detail:`${inc.id}/decision`,step:4};
  }
  function nextUp(){
    const s=live();if(!s.started)return null;
    const r=s.activeRun,incidentId=r?.incident||s.selectedIncident||null,inc=incidentId?incidents().find(x=>x.id===incidentId):null;
    if(inc){const step=incidentStep(s,inc);if(step){const c=concept(inc.term);return {kind:'incident',tone:'danger',kicker:`INCIDENT · STEP ${step.step} OF 4`,title:step.title,body:step.body,why:'A broken run keeps burning compute. Cheap evidence first keeps the fix cheap and teaches you the failure.',cta:step.cta,appId:'training',detail:step.detail,incidentId:inc.id,incidentTitle:inc.title,conceptId:c?.id||null,conceptTitle:c?.title||null}}}
    const decisions=mailNeedsDecision();
    if(decisions>0)return {kind:'mail',tone:'active',kicker:'WAITING ON YOU',title:decisions===1?'One request needs your decision':`${decisions} requests need your decision`,body:'Your team is blocked until you approve, reject or delegate.',why:'Decisions you leave open stall the people who asked.',cta:'Open Needs decision',appId:'mail',detail:'needs-decision'};
    const camp=campaignStep(s);
    if(camp&&CAMPAIGN_APPS[camp.action])return {kind:'campaign',tone:camp.tone==='danger'?'danger':'active',kicker:camp.kicker,title:camp.title,body:camp.body,why:null,cta:camp.cta,appId:CAMPAIGN_APPS[camp.action],detail:null};
    if(r)return {kind:'run',tone:'active',kicker:'TRAINING',title:`Keep ${r.name||'the run'} moving`,body:`${Math.round(r.progress||0)}% complete in ${r.phase||'training'}. Advance it and watch what the metrics do.`,why:null,cta:'Open Run Monitor',appId:'training',detail:null};
    return {kind:'experiment',tone:'active',kicker:'NEXT EXPERIMENT',title:'Start the next experiment',body:'No run is active. Pick a model tier you can afford and make the lab produce evidence.',why:null,cta:'Choose a training run',appId:'training',detail:null};
  }
  function nextUpHtml(){
    const n=nextUp();if(!n)return '';
    return `<section class="fl-next is-${esc(n.tone)}" data-fl-next="${esc(n.kind)}" aria-label="Next up"><span class="fl-next-kicker">NEXT UP · ${esc(n.kicker)}</span><strong>${esc(n.title)}</strong><p>${esc(n.body)}</p>${n.why?`<p class="fl-next-why"><b>Why now</b> ${esc(n.why)}</p>`:''}${n.conceptTitle?`<p class="fl-next-concept">Concept: ${esc(n.conceptTitle)}</p>`:''}<button type="button" class="fl-next-cta" data-fl-next-open>${esc(n.cta)} →</button></section>`;
  }
  async function openNextUp(source='next-up'){
    const n=nextUp();if(!n)return {ok:false,status:'none'};
    const options={detail:n.detail??undefined,source};
    let result;
    if(document.documentElement.classList.contains('frontieros-mobile-home')&&typeof g.frontierMobileAppOpen==='function')result=await g.frontierMobileAppOpen(n.appId,{detail:n.detail??undefined,source});
    else result=await g.frontierOsNavigate?.(n.appId,options);
    g.frontierEmitEvent?.('learning.next-up.opened',{kind:n.kind,appId:n.appId,detail:n.detail||null,ok:!!result?.ok},{source:'frontier-learning'});
    return result||{ok:false,status:'unavailable'};
  }
  document.addEventListener('click',event=>{const b=event.target.closest?.('[data-fl-next-open]');if(b){event.preventDefault();openNextUp('next-up-card');return}const o=event.target.closest?.('[data-fl-check-option]');if(o){event.preventDefault();answerCheck(o)}});

  g.frontierConcepts=()=>CONCEPTS.map(c=>({id:c.id,term:c.term,title:c.title,domain:c.domain,prerequisites:[...c.prerequisites]}));
  g.frontierConcept=concept;
  g.frontierConceptForIncident=conceptForIncident;
  g.frontierConceptHtml=conceptHtml;
  g.frontierCheckHtml=checkHtml;
  g.frontierCheckAnswer=answerCheck;
  g.frontierMasteryEvidence=evidenceFor;
  g.frontierMasteryEvidenceHtml=evidenceHtml;
  g.frontierConfidenceLabels=CONFIDENCE;
  g.frontierCalibration=calibration;
  g.frontierCalibrationHtml=calibrationHtml;
  g.frontierNextUp=nextUp;
  g.frontierNextUpHtml=nextUpHtml;
  g.frontierNextUpOpen=openNextUp;
})();
