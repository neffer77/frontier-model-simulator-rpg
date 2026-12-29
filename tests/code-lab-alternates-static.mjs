// Code Lab tests must accept the common equivalent ways a player writes the right fix.
// Each entry turns a bug's starter into a correct fix written another way; every test for that bug must pass on it.
// Alternates come from play-test reports (B9 GradScaler, B18 judge order, B20 explicit ReduceOp.SUM) and forms that mean the same call.
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const src=fs.readFileSync('code-lab.js','utf8');const ctx={window:{}};vm.createContext(ctx);
for(const f of ['code-lab-scenarios-2.js','code-lab-scenarios-3.js','code-lab-scenarios-4.js'])vm.runInContext(fs.readFileSync(f,'utf8'),ctx,{filename:f});
const si=src.indexOf('const CODE_SCENARIOS=');const se=src.indexOf('\n};',si)+3;assert(si>=0&&se>si,'code-lab.js defines CODE_SCENARIOS');
vm.runInContext(src.slice(si,se).replace('const CODE_SCENARIOS=','var CODE_SCENARIOS=')+';Object.assign(CODE_SCENARIOS,window.FRONTIER_CODE_SCENARIOS_MORE.scenarios,window.FRONTIER_CODE_SCENARIOS_3.scenarios,window.FRONTIER_CODE_SCENARIOS_4.scenarios);',ctx,{filename:'code-lab.js'});
const S=ctx.CODE_SCENARIOS;
const SUM='op=dist.ReduceOp.SUM';
const ALT=[
  ['amp','    loss.backward()\n    optimizer.step()','    scaler.scale(loss).backward()\n    scaler.step(optimizer)\n    scaler.update()','GradScaler keeps FP16 (B9)'],
  ['amp','dtype=torch.float16','dtype=torch.bfloat16','bf16 autocast'],
  ['judgeorder',"    return judge(q, first=a, second=b) == 'first'","    ab = judge(q, first=a, second=b) == 'first'\n    ba = judge(q, first=b, second=a) == 'second'\n    return (ab + ba) / 2.0",'own names and / 2.0 (B18)'],
  ['losslog','    dist.all_reduce(t)\n    return t.item()',`    dist.all_reduce(t, ${SUM})\n    return t.item() / world_size`,'explicit SUM'],
  ['tpbias','    y = x_shard @ w_shard.T + bias\n    dist.all_reduce(y)\n    return y',`    y = x_shard @ w_shard.T\n    dist.all_reduce(y, ${SUM})\n    return y + bias`,'explicit SUM'],
  ['rank0collective','    if rank == 0:\n        dist.all_reduce(loss)\n        print',`    dist.all_reduce(loss, ${SUM})\n    if rank == 0:\n        print`,'explicit SUM'],
  ['rankmean',"    acc = torch.tensor(correct / total, device='cuda')\n    dist.all_reduce(acc)\n    return acc.item() / dist.get_world_size()",`    t = torch.tensor([correct, total], device='cuda', dtype=torch.float64)\n    dist.all_reduce(t, ${SUM})\n    return (t[0] / t[1]).item()`,'explicit SUM'],
  ['nccldevice','    t = torch.tensor(n_local)\n    dist.all_reduce(t)',`    t = torch.tensor(n_local, device='cuda')\n    dist.all_reduce(t, ${SUM})`,'explicit SUM'],
  ['reducedst','    dist.reduce(t, dst=0)',`    dist.all_reduce(t, ${SUM})`,'explicit SUM (B20)'],
  ['reducedst','    dist.reduce(t, dst=0)','    dist.all_reduce(t, op=ReduceOp.SUM)','imported ReduceOp'],
  ['asyncwait','    dist.all_reduce(t, async_op=True)','    work = dist.all_reduce(t, async_op=True)\n    work.wait()','work handle on its own line'],
  ['asyncwait','    dist.all_reduce(t, async_op=True)',`    dist.all_reduce(t, ${SUM})`,'blocking call with explicit SUM'],
  ['asyncwait','    dist.all_reduce(t, async_op=True)',`    dist.all_reduce(t, ${SUM}, async_op=True).wait()`,'explicit SUM, then wait'],
  ['localrank',"    dist.init_process_group('nccl')\n    torch.cuda.set_device(int(os.environ['RANK']))",'    local_rank = int(os.environ["LOCAL_RANK"])\n    torch.cuda.set_device(local_rank)\n    dist.init_process_group(backend="nccl")','local_rank variable, double quotes, backend keyword (B22)'],
  ['localrank',"    torch.cuda.set_device(int(os.environ['RANK']))",'    torch.cuda.set_device(int(os.environ["LOCAL_RANK"]))','double quotes (B22)'],
  ['zerolate','    loss = model(batch).loss\n    loss.backward()\n    opt.zero_grad()\n    opt.step()','    opt.zero_grad(set_to_none=True)\n    loss = model(batch).loss\n    loss.backward()\n    opt.step()','set_to_none=True, the PyTorch 2 default (B25)'],
  ['accumzero','    for mb in micro_batches:\n        opt.zero_grad()\n','    opt.zero_grad(set_to_none=True)\n    for mb in micro_batches:\n','set_to_none=True before the loop'],
  ['klargs',"    return F.kl_div(t, s, reduction='batchmean')",'    return F.kl_div(s, t, reduction="batchmean")','double quotes (B24)'],
  ['hierar','    return S\n','    return S  /  gpus_per_node   \n','extra spaces inside the line and trailing spaces (idea 13)'],
  ['loramem','    return r * d_in * d_out','    return r  * (d_in +  d_out)','extra spaces inside the line (idea 13)'],
  ['klargs',"    return F.kl_div(t, s, reduction='batchmean')",'    return F.kl_div(s,  t,  reduction="batchmean")','extra spaces and double quotes together'],
];
// Mirrors codeQuoteForms in code-lab.js: double quotes are also tried as single quotes, zero_grad(set_to_none=True) as zero_grad(), and extra spaces inside a line as one.
const forms=code=>{const out=[code],add=v=>{if(!out.includes(v))out.push(v)};if(code.includes('"'))add(code.replace(/"/g,"'"));for(const v of [...out])if(v.includes('zero_grad(set_to_none=True)'))add(v.split('zero_grad(set_to_none=True)').join('zero_grad()'));for(const v of [...out])add(spaceForm(v));return out};
const spaceForm=code=>code.split('\n').map(l=>{const m=l.match(/^[ \t]*/)[0];return m+l.slice(m.length).replace(/[ \t]{2,}/g,' ').replace(/[ \t]+$/,'')}).join('\n');
assert(src.includes("function codeSpaceForm(code){")&&src.includes("for(const v of [...out])add(codeSpaceForm(v));return out}"),'extra spaces inside a line are collapsed before grading (idea 13)');
const pass=(test,code)=>forms(code).some(v=>typeof test==='function'?!!test(v):test.test(v));
assert(src.includes('function codeQuoteForms(code)')&&src.includes('forms.some(v=>rule.test(v))')&&src.includes('codeQuoteForms(c.code).some(v=>fx[0].test(v))'),'tests and fault checks accept double-quoted strings');
for(const [id,from,to,why] of ALT){const s=S[id];assert(s,`unknown Code Lab bug ${id}`);assert(s.starter.includes(from),`${id}: the starter no longer contains the line this alternate replaces`);
  const code=s.starter.replace(from,to);assert(!s.tests.every(([,t])=>pass(t,s.starter)),`${id}: the starter should still fail`);
  const fails=[...s.tests].filter(([,t])=>!pass(t,code)).map(([n])=>n);assert.deepEqual(fails,[],`${id} rejects a correct fix (${why}):\n${code}`)}
{const css=fs.readFileSync('code-lab.css','utf8');assert(src.includes('${open?`<button class="code-levels-fold" type="button" data-code-fold-top')&&src.includes("'data-c-action=\"levels\" data-value=\"close\"'"),'an open phone bug list also has Show fewer bugs at its top (idea 10)');assert(/\.code-shell \.code-levels-fold\{display:none\}/.test(css)&&/@media\(max-width:600px\)\{\.code-shell \.code-levels-fold\{display:flex[^}]*min-height:44px/.test(css),'the top fold button shows on phones only, as a full tap target')}
console.log(`code lab alternate fixes accepted: ${ALT.length} across ${new Set(ALT.map(a=>a[0])).size} bugs`);

// Play-test B21 and B23: a bug fixed straight in the editor still gets its explanation, and a new pick starts with a clear job panel.
{const ca=fs.readFileSync('command-adapters.js','utf8');
  assert(ca.includes('${codeJobExplain(c,job)}')&&ca.includes('data-c-job-explain'),'the jobs view explains a bug fixed in the editor (B21)');
  assert(ca.includes('function codeBugEditorFix(st,id){if(st.fix)return false;')&&ca.includes('data-c-bug-explain')&&ca.includes('<b>Fixed in the editor.</b> ${codeBugRange(b)} the bug. ${esc(b.why)}'),'an editor fix that passes its job shows the bug explanation (B21)');
  assert(src.includes('mine=c.jobs.filter(j=>!id||j.scenarioId===id)'),'the job panel shows only jobs for the open bug (B23)');
  assert(src.includes("${codeRewardHtml(job)}${window.frontierCodeJobExplain?.(job)||''}")&&ca.includes('window.frontierCodeJobExplain=job=>codeJobExplain(codeState(),job,true);'),'the job card drawn after a launch also explains the fixed bug (B21, round 19)');
  assert(src.includes('research insight for fixing ${esc(s?.label||\'this bug\')} · ${n} of ${t} bugs fixed')&&!src.includes('for your first validated fix</p>'),'each validated fix names its bug and the running count, not a repeated first-fix line (B26)');
  console.log('editor-fix explanation and per-bug job panel checks passed');}

// The realism audit's Code Lab cards load on open from technical-realism-codelab.js; every card's sources must resolve across both files.
{const main=fs.readFileSync('technical-realism.js','utf8'),part=fs.readFileSync('technical-realism-codelab.js','utf8')+fs.readFileSync('technical-realism-codelab-2.js','utf8');
  const srcKeys=new Set([...main.matchAll(/^    ([A-Za-z0-9_]+):\{title:/gm),...part.matchAll(/^      ([A-Za-z0-9_]+):\{title:/gm)].map(m=>m[1]));
  const cards=[...main.matchAll(/^    \{domain:'[^\n]*$/gm),...part.matchAll(/^      \{domain:'[^\n]*$/gm)].map(m=>m[0]);
  const bad=cards.flatMap(c=>[...((c.match(/sources:\[([^\]]*)\]/)||[])[1]||'').matchAll(/'([^']+)'/g)].map(m=>m[1]).filter(k=>!srcKeys.has(k)));
  assert.deepEqual(bad,[],'every realism card source key resolves');
  assert(cards.length>=390,`realism cards: ${cards.length}`);
  assert(part.split('\n').filter(l=>l.startsWith("      {domain:'")).every(l=>l.includes('Code Lab')),'only Code Lab bug cards load on open');
  assert(main.includes("g.realismOpen=()=>{state.view='realism';save();render();codeLabEnsure()}")&&main.includes('g.frontierRealismPending=()=>codeLabLoad'),'opening the audit fetches its Code Lab cards, and tests can wait for them');
  console.log(`realism audit: ${cards.length} cards, ${srcKeys.size} sources, Code Lab cards load on open`);}
