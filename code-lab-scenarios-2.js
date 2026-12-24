// Code Lab scenarios, part 2: briefs, starter code, tests, fix checks and job logs for bugs 273 onward.
// Loaded just before code-lab.js, which appends these to CODE_SCENARIOS, CODE_FAULT_FIX and CODE_FAULT_LOG in this order.
// Data only; nothing here reads or writes state.
window.FRONTIER_CODE_SCENARIOS_MORE={
scenarios:{
  seedstep:{id:'seedstep',label:'Seed every step',title:'Give each step its own seed',brief:'The training step calls torch.manual_seed(0) at its start, a constant, so dropout draws the same mask on every step and the random crop picks the same window of each document. The model overfits as if dropout were off, and held-out loss turns up after 3,000 steps. Fix the step, then launch a validation job.',file:'step.py',starter:`def train_step(model, opt, batch, step):
    torch.manual_seed(0)
    loss = model(random_crop(batch)).loss
    loss.backward()
    opt.step()
    opt.zero_grad()
`,tests:[['seeds each step differently',/torch\.manual_seed\(1234 \+ step\)/],['crops the batch',/random_crop\(batch\)/],['steps and clears',/opt\.step\(\)\n    opt\.zero_grad\(\)/]],fault:'seed_each_step'},
  accumzero:{id:'accumzero',label:'Zero mid-accum',title:'Clear gradients once per update',brief:'Four micro-batches are meant to add up to one update. zero_grad runs inside the micro-batch loop, so each backward pass wipes the one before, and every update uses only the last micro-batch: the effective batch is 8, not 32, and the loss is four times noisier. Fix the loop, then launch a validation job.',file:'accum.py',starter:`def update(model, opt, micro_batches):
    for mb in micro_batches:
        opt.zero_grad()
        (model(mb).loss / len(micro_batches)).backward()
    opt.step()
`,tests:[['clears once before the micro-batches',/opt\.zero_grad\(\)\n    for mb in micro_batches:\n        \(model\(mb\)\.loss/],['scales each micro-batch loss',/\/ len\(micro_batches\)\)\.backward\(\)/],['steps once per update',/^    opt\.step\(\)$/m]],fault:'zero_inside'},
  ropeqk:{id:'ropeqk',label:'RoPE on q only',title:'Rotate both queries and keys',brief:'Rotary embeddings are applied to the queries but not the keys, so each score mixes one rotated vector with one unrotated one. The dot product then depends on the query’s absolute position rather than the distance between tokens, and the model does worse on long documents. Fix the attention, then launch a validation job.',file:'rope_attn.py',starter:`def scores(q, k, cos, sin):
    q = apply_rope(q, cos, sin)
    return q @ k.transpose(-2, -1)
`,tests:[['rotates the keys too',/k = apply_rope\(k, cos, sin\)/],['rotates the queries',/q = apply_rope\(q, cos, sin\)/],['takes the dot products',/return q @ k\.transpose\(-2, -1\)/]],fault:'rope_q_only'},
  ktranspose:{id:'ktranspose',label:'Key transpose',title:'Transpose the last two axes of the keys',brief:'Attention stops on the first batch: “RuntimeError: mat1 and mat2 shapes cannot be multiplied”. q and k are (batch, heads, tokens, head_dim), and the keys are transposed on axes 1 and 2, swapping heads with tokens, instead of the last two axes. Fix the scores, then launch a validation job.',file:'scores.py',starter:`def attn_scores(q, k):
    # q, k: (batch, heads, tokens, head_dim)
    return q @ k.transpose(1, 2) / math.sqrt(q.size(-1))
`,tests:[['transposes tokens with head_dim',/k\.transpose\(-2, -1\)/],['keeps the shape note',/# q, k: \(batch, heads, tokens, head_dim\)/],['scales by the head size',/\/ math\.sqrt\(q\.size\(-1\)\)/]],fault:'k_axes'},
  rftfilter:{id:'rftfilter',label:'RFT filter',title:'Keep only the correct samples',brief:'Rejection-sampling fine-tuning samples 8 solutions per problem and should train on the ones the checker marks correct, reward 1. The filter keeps rewards of at least 0, which is every sample, so the model is fine-tuned on its own wrong answers and accuracy falls from 54% to 49%. Fix the filter, then launch a validation job.',file:'rft.py',starter:`def build_rft_set(samples):
    # each sample has reward 1 if the checker accepts the answer, else 0
    return [s for s in samples if s.reward >= 0]
`,tests:[['keeps only accepted answers',/if s\.reward == 1\]/],['keeps the reward note',/# each sample has reward 1 if the checker accepts the answer, else 0/],['takes the samples',/def build_rft_set\(samples\):/]],fault:'keep_all'},
  fewshotpos:{id:'fewshotpos',label:'Few-shot position',title:'Vary the answer letter in the examples',brief:'All five few-shot examples have the answer A, so the prompt teaches that the answer is A. The model picks A on 46% of test questions, where about 25% have that answer, and accuracy drops 6 points against a balanced prompt. Fix the example picker, then launch a validation job.',file:'shots.py',starter:`def pick_shots(pool, k=5):
    # pool: worked examples, each with a gold letter A to D
    return [ex for ex in pool if ex.gold == 'A'][:k]
`,tests:[['balances the answer letters',/return balanced_by_letter\(pool, k\)/],['keeps the pool note',/# pool: worked examples, each with a gold letter A to D/],['takes five shots',/k=5/]],fault:'shots_all_a'},
  reducedst:{id:'reducedst',label:'Reduce to rank 0',title:'All-reduce what every rank reads',brief:'Each rank checks the summed validation loss to decide whether to stop. dist.reduce sends the sum only to rank 0, so the other ranks read a partial value, decide differently, and the job hangs when rank 0 stops and the rest keep training. Fix the check, then launch a validation job.',file:'stop.py',starter:`def should_stop(val_loss_sum, best):
    t = torch.tensor(val_loss_sum, device='cuda')
    dist.reduce(t, dst=0)
    return t.item() > best
`,tests:[['gives every rank the sum',/dist\.all_reduce\(t(?:, op=(?:dist\.)?ReduceOp\.SUM)?\)/],['keeps the tensor on the GPU',/device='cuda'/],['compares with the best',/return t\.item\(\) > best/]],fault:'reduce_dst'},
  schedorder:{id:'schedorder',label:'Scheduler order',title:'Step the optimizer before the scheduler',brief:'PyTorch warns: “Detected call of lr_scheduler.step() before optimizer.step()”. The scheduler moves first, so the first warmup value is skipped and every update uses the learning rate meant for the step after it. Fix the step order, then launch a validation job.',file:'step.py',starter:`def train_step(model, opt, sched, batch):
    loss = model(batch).loss
    loss.backward()
    sched.step()
    opt.step()
    opt.zero_grad()
`,tests:[['steps the optimizer first',/opt\.step\(\)\n    sched\.step\(\)/],['computes the loss',/loss = model\(batch\)\.loss/],['clears the gradients',/opt\.zero_grad\(\)/]],fault:'sched_first'},
  lateparams:{id:'lateparams',label:'Late head params',title:'Build the optimizer after the new head',brief:'A classifier fine-tune adds a new head after building the optimizer. AdamW updates only the parameters it was given, so the head keeps its random weights, and accuracy sits at chance, 25% on four labels, after 2,000 steps. Fix the setup, then launch a validation job.',file:'setup.py',starter:`def setup(model, num_labels):
    opt = torch.optim.AdamW(model.parameters(), lr=2e-5)
    model.head = nn.Linear(model.hidden, num_labels)
    return opt
`,tests:[['adds the head before the optimizer',/model\.head = nn\.Linear\(model\.hidden, num_labels\)\n    opt = torch\.optim\.AdamW\(model\.parameters\(\), lr=2e-5\)/],['keeps the learning rate',/lr=2e-5/],['returns the optimizer',/return opt/]],fault:'head_after_opt'},
  mtpshift:{id:'mtpshift',label:'MTP shift',title:'Shift the second head by two',brief:'A second prediction head should guess the token two places ahead, but its labels are shifted by one, the same as the main head. It learns a copy of the main head, and its guesses for the token two ahead are right 4% of the time. Fix the loss, then launch a validation job.',file:'mtp.py',starter:`def mtp_loss(logits1, logits2, tokens):
    loss1 = F.cross_entropy(logits1[:, :-1].flatten(0, 1), tokens[:, 1:].flatten())
    loss2 = F.cross_entropy(logits2[:, :-1].flatten(0, 1), tokens[:, 1:].flatten())
    return loss1 + 0.3 * loss2
`,tests:[['predicts two tokens ahead',/logits2\[:, :-2\]\.flatten\(0, 1\), tokens\[:, 2:\]\.flatten\(\)/],['keeps the next-token loss',/loss1 = F\.cross_entropy\(logits1\[:, :-1\]\.flatten\(0, 1\), tokens\[:, 1:\]\.flatten\(\)\)/],['weights the second head',/return loss1 \+ 0\.3 \* loss2/]],fault:'mtp_offset'},
  greedyroll:{id:'greedyroll',label:'Greedy rollouts',title:'Sample the group, do not decode greedily',brief:'GRPO samples a group of 8 answers per prompt and scores each against the group. The rollouts use temperature 0, so all 8 answers are the same, every group has one reward, the advantages are all zero, and the reward curve stays flat for 500 steps. Fix the rollouts, then launch a validation job.',file:'rollout.py',starter:`def rollouts(policy, prompt, G=8):
    return [policy.generate(prompt, temperature=0.0) for _ in range(G)]
`,tests:[['samples at temperature 1',/temperature=1\.0/],['keeps a group of eight',/G=8/],['generates once per member',/for _ in range\(G\)\]/]],fault:'greedy_rollouts'},
  asyncwait:{id:'asyncwait',label:'Async wait',title:'Wait for an async all-reduce',brief:'Each rank counts its tokens, and the loss is divided by the total across ranks. The all-reduce runs with async_op=True and the value is read without waiting, so on some steps a rank reads its own count instead of the total and the loss spikes up to 8 times. Fix the count, then launch a validation job.',file:'tokens.py',starter:`def global_tokens(n_local):
    t = torch.tensor([n_local], device='cuda')
    dist.all_reduce(t, async_op=True)
    return t.item()
`,tests:[['waits for the sum',/\.wait\(\)|dist\.all_reduce\(t(?:, op=(?:dist\.)?ReduceOp\.SUM)?\)$/m],['keeps the count on the GPU',/device='cuda'/],['returns the total',/return t\.item\(\)/]],fault:'no_wait'},
  clusterse:{id:'clusterse',label:'Clustered errors',title:'Cluster the error bar by passage',brief:'The eval has 2,000 questions drawn from 200 reading passages, 10 per passage. The error bar treats every question as independent, so it comes out about three times too narrow, and a 1.2-point gap between two models is reported as real. Fix the standard error, then launch a validation job.',file:'stderr.py',starter:`def accuracy_se(scores, passage_ids):
    p = sum(scores) / len(scores)
    return math.sqrt(p * (1 - p) / len(scores))
`,tests:[['clusters by passage',/return clustered_se\(scores, passage_ids\)/],['keeps the mean',/p = sum\(scores\) \/ len\(scores\)/],['takes the passage ids',/def accuracy_se\(scores, passage_ids\):/]],fault:'iid_se'},
  setdevice:{id:'setdevice',label:'Device per rank',title:'Pin each rank to its own GPU',brief:'On an 8-GPU node every rank moves its model to GPU 0, because model.cuda() uses the current device and nothing set it. GPU 0 runs out of memory and NCCL reports a duplicate GPU. Fix the setup, then launch a validation job.',file:'ddp_setup.py',starter:`def setup(model):
    dist.init_process_group('nccl')
    return DDP(model.cuda(), device_ids=[int(os.environ['LOCAL_RANK'])])
`,tests:[['pins each rank to its GPU',/torch\.cuda\.set_device\(int\(os\.environ\['LOCAL_RANK'\]\)\)\n    return DDP/],['starts NCCL',/dist\.init_process_group\('nccl'\)/],['wraps the model in DDP',/DDP\(model\.cuda\(\), device_ids=\[int\(os\.environ\['LOCAL_RANK'\]\)\]\)/]],fault:'no_set_device'},
  ampscaler:{id:'ampscaler',label:'Scaler per step',title:'Keep one GradScaler for the run',brief:'A new GradScaler is built inside every training step, so the loss scale restarts at 65,536 each time and never backs off after an overflow. After step 5,000, 31% of steps are skipped as overflows. Fix the step, then launch a validation job.',file:'amp_step.py',starter:`def train_step(model, opt, batch):
    scaler = torch.amp.GradScaler('cuda')
    with torch.autocast('cuda', dtype=torch.float16):
        loss = model(batch).loss
    scaler.scale(loss).backward()
    scaler.step(opt)
    scaler.update()
    opt.zero_grad()
`,tests:[['takes one scaler for the run',/^def train_step\(model, opt, batch, scaler\):\n    with torch\.autocast/m],['scales the loss',/scaler\.scale\(loss\)\.backward\(\)/],['updates the scale',/scaler\.update\(\)/]],fault:'scaler_each_step'},
  accumrem:{id:'accumrem',label:'Accum remainder',title:'Step on the last partial window',brief:'The loader yields 1,002 micro-batches an epoch and accum is 4, so the last 2 never reach opt.step(). Their gradients stay in .grad and join the first update of the next epoch, which then sums 6 micro-batches. Fix the loop, then launch a validation job.',file:'accum_epoch.py',starter:`def train_epoch(model, opt, loader, accum=4):
    for i, mb in enumerate(loader):
        (model(mb).loss / accum).backward()
        if (i + 1) % accum == 0:
            opt.step()
            opt.zero_grad()
`,tests:[['steps on the last micro-batch too',/if \(i \+ 1\) % accum == 0 or i \+ 1 == len\(loader\):/],['scales by accum',/\/ accum\)\.backward\(\)/],['clears after stepping',/opt\.step\(\)\n            opt\.zero_grad\(\)/]],fault:'accum_leftover'},
  headscale:{id:'headscale',label:'Scale by model dim',title:'Scale scores by the head size',brief:'With 32 heads of 128, scores are divided by √4096 = 64 instead of √128 ≈ 11.3, so the logits are 5.7 times too small and attention is close to uniform. The model barely learns to look at particular tokens. Fix the scores, then launch a validation job.',file:'head_scale.py',starter:`def scores(self, q, k):
    # q, k: (batch, heads, tokens, head_dim); d_model = heads * head_dim
    return q @ k.transpose(-2, -1) / math.sqrt(self.d_model)
`,tests:[['scales by the head size',/\/ math\.sqrt\((?:q\.size\(-1\)|self\.head_dim)\)/],['keeps the shape note',/# q, k: \(batch, heads, tokens, head_dim\); d_model = heads \* head_dim/],['takes the dot products',/q @ k\.transpose\(-2, -1\)/]],fault:'dmodel_scale'},
  klself:{id:'klself',label:'KL to itself',title:'Measure KL against the reference model',brief:'The KL penalty should keep the policy near the frozen reference model, but it compares the policy with a detached copy of itself. The penalty is always 0, and the policy drifts until 41% of its replies repeat themselves. Fix the penalty, then launch a validation job.',file:'kl.py',starter:`def kl_penalty(policy_logp, ref_model, batch):
    ref_logp = policy_logp.detach()
    return (policy_logp - ref_logp).sum(-1).mean()
`,tests:[['reads the reference model',/ref_logp = ref_model\.logprobs\(batch\)/],['keeps the reference frozen',/with torch\.no_grad\(\):\n        ref_logp/],['sums per token, averages per sequence',/\.sum\(-1\)\.mean\(\)/]],fault:'kl_self_ref'},
  aliasgather:{id:'aliasgather',label:'Aliased gather list',title:'Give all_gather one buffer per rank',brief:'[x] * world repeats one tensor object, so all_gather writes every rank’s shard into the same buffer and the result is eight copies of one shard. Eval metrics gathered this way show one rank’s numbers eight times. Fix the list, then launch a validation job.',file:'gather.py',starter:`def gather_all(t, world):
    out = [torch.empty_like(t)] * world
    dist.all_gather(out, t)
    return torch.cat(out)
`,tests:[['makes one buffer per rank',/out = \[torch\.(?:empty|zeros)_like\(t\) for \w+ in range\(world\)\]/],['gathers from every rank',/dist\.all_gather\(out, t\)/],['joins the shards',/return torch\.cat\(out\)/]],fault:'alias_list'},
  fsdpclip:{id:'fsdpclip',label:'FSDP clipping',title:'Clip FSDP gradients by the global norm',brief:'With FSDP each rank holds only its shard of the gradients, so torch.nn.utils.clip_grad_norm_ measures and clips each shard by its own norm. Ranks clip by different factors, and the total norm can still be 3.2 with a max of 1.0. Fix the clip, then launch a validation job.',file:'fsdp_clip.py',starter:`def clip(model, max_norm=1.0):
    # model is wrapped in FullyShardedDataParallel
    return torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm)
`,tests:[['clips by the global norm',/return model\.clip_grad_norm_\(max_norm\)/],['keeps the FSDP note',/# model is wrapped in FullyShardedDataParallel/],['takes the max norm',/max_norm=1\.0/]],fault:'fsdp_local_clip'},
  manycomp:{id:'manycomp',label:'Many comparisons',title:'Correct for twenty tests at once',brief:'The new model is compared with the old on 20 benchmarks, and any p below 0.05 counts as a real gain. With 20 tests and no real difference, about one passes by chance, so the release notes claim a win on a benchmark that did not move. Fix the test, then launch a validation job.',file:'significance.py',starter:`def significant(pvalues, alpha=0.05):
    # one p-value per benchmark, from paired tests of the new model against the old
    return [p < alpha for p in pvalues]
`,tests:[['corrects for the number of tests',/p < alpha \/ len\(pvalues\)/],['keeps the p-value note',/# one p-value per benchmark/],['uses 0.05',/alpha=0\.05/]],fault:'no_correction'},
  syncbn:{id:'syncbn',label:'Sync batch norm',title:'Share batch-norm statistics across ranks',brief:'The image encoder runs on 32 GPUs with 2 images each, and its BatchNorm layers normalise with statistics from just those 2. The running averages swing, and eval accuracy is 9 points below a single-GPU run with the same global batch of 64. Fix the wrapper, then launch a validation job.',file:'wrap_ddp.py',starter:`def wrap(model, local_rank):
    model = model.cuda(local_rank)
    return DDP(model, device_ids=[local_rank])
`,tests:[['converts batch norm to SyncBatchNorm',/nn\.SyncBatchNorm\.convert_sync_batchnorm\(model\)/],['moves the model to its GPU',/\.cuda\(local_rank\)/],['wraps in DDP',/return DDP\(model, device_ids=\[local_rank\]\)/]],fault:'bn_local_stats'},
  cosclamp:{id:'cosclamp',label:'Cosine past the end',title:'Hold the floor after the last step',brief:'The run was extended from 100,000 to 120,000 steps without changing total. Past step 100,000 the cosine turns back up: by step 120,000 the learning rate has climbed from 3.0e-5 to 5.6e-5 and is still rising, and the loss creeps up with it. Fix the schedule, then launch a validation job.',file:'cosine.py',starter:`def lr_at(step, total, base=3e-4, floor=3e-5):
    t = step / total
    return floor + 0.5 * (base - floor) * (1 + math.cos(math.pi * t))
`,tests:[['stops at the last step',/t = min\(step, total\) \/ total/],['keeps the floor',/floor \+ 0\.5 \* \(base - floor\)/],['uses a half cosine',/math\.cos\(math\.pi \* t\)/]],fault:'cos_past_end'},
  seqlogp:{id:'seqlogp',label:'Raw-logit log-prob',title:'Take log-probs before gathering',brief:'DPO needs the log-probability of each response, but this sums the raw logits of its tokens. Logits are only defined up to a constant per position, so a response scores +412.6 and the DPO margins mean nothing. Fix the function, then launch a validation job.',file:'seq_logp.py',starter:`def seq_logp(logits, ids, mask):
    tok = logits.gather(-1, ids.unsqueeze(-1)).squeeze(-1)
    return (tok * mask).sum(-1)
`,tests:[['normalises over the vocabulary first',/(?:logits\.log_softmax\((?:dim=)?-1\)|F\.log_softmax\(logits, dim=-1\))\.gather\(-1, ids\.unsqueeze\(-1\)\)/],['picks each target token',/\.gather\(-1, ids\.unsqueeze\(-1\)\)\.squeeze\(-1\)/],['counts only response tokens',/\(tok \* mask\)\.sum\(-1\)/]],fault:'raw_logit_logp'},
  rougechar:{id:'rougechar',label:'ROUGE on characters',title:'Match words, not letters',brief:'ROUGE-L should find the longest common subsequence of words, but lcs runs on the raw strings, so it matches letters. "the cat sat" and "a hat set" share no word yet score 0.60, and every summary looks better than it is. Fix the metric, then launch a validation job.',file:'rouge.py',starter:`def rouge_l(pred, ref):
    l = lcs(pred, ref)
    return 2 * l / (len(pred) + len(ref))
`,tests:[['splits into words',/p, r = pred\.split\(\), ref\.split\(\)/],['matches words',/lcs\(p, r\)/],['divides by word counts',/\/ \(len\(p\) \+ len\(r\)\)/]],fault:'char_rouge'},
  stepworld:{id:'stepworld',label:'Steps per rank',title:'Count steps after the data is split',brief:'On 8 GPUs each rank reads an eighth of the data, so an epoch has 8 times fewer optimizer steps than this count. The cosine schedule is sized for 400,000 steps, the run ends at 50,000, and the learning rate never falls below 96% of its peak. Fix the count, then launch a validation job.',file:'steps.py',starter:`def total_steps(dataset, batch, epochs, world):
    # each rank reads len(dataset) // world samples per epoch
    return epochs * len(dataset) // batch
`,tests:[['divides by the global batch',/\/\/ \((?:batch \* world|world \* batch)\)/],['keeps the epochs',/return epochs \* len\(dataset\)/],['keeps the sharding note',/# each rank reads len\(dataset\) \/\/ world samples per epoch/]],fault:'steps_no_world'},
  shufbuf:{id:'shufbuf',label:'Shuffle buffer',title:'Shuffle across more than a few documents',brief:'The corpus streams from 2,048 shards sorted by source, and the shuffle buffer holds 8 examples. Each batch comes almost entirely from one source, so the loss swings by 0.4 whenever the stream reaches a new source. Fix the buffer, then launch a validation job.',file:'stream.py',starter:`def train_stream(files):
    ds = load_dataset('json', data_files=files, split='train', streaming=True)
    return ds.shuffle(seed=0, buffer_size=8)
`,tests:[['buffers thousands of examples',/buffer_size=(?:[1-9]\d{4,}|[1-9]\d{1,2}(?:_\d{3})+)\)/],['keeps a seed',/seed=0/],['streams the data',/streaming=True/]],fault:'tiny_buffer'},
  rolltemp:{id:'rolltemp',label:'Rollout temperature',title:'Score rollouts at the temperature that sampled them',brief:'Rollouts are sampled at temperature 0.7, but their log-probs for the PPO ratio are computed at temperature 1. Old and new log-probs then come from different distributions, so the ratio averages 1.3 on the first update and a third of the tokens are clipped before the policy has changed at all. Fix the log-probs, then launch a validation job.',file:'rollout_logp.py',starter:`def policy_logp(model, seq, temperature=0.7):
    logits = model(seq).logits[:, :-1]
    return logits.log_softmax(-1).gather(-1, seq[:, 1:, None]).squeeze(-1)
`,tests:[['divides by the sampling temperature',/logits\[:, :-1\] \/ temperature/],['scores each next token',/\.gather\(-1, seq\[:, 1:, None\]\)/],['uses log-softmax',/log_softmax\(-1\)/]],fault:'temp_mismatch'},
  evalgrad:{id:'evalgrad',label:'Eval graph',title:'Evaluate without building a graph',brief:'Validation uses batches of 64, four times the training batch, and runs out of GPU memory on the first one. Without no_grad every layer keeps its activations for a backward pass that never comes. Fix the loop, then launch a validation job.',file:'evaluate.py',starter:`def evaluate(model, loader):
    model.eval()
    total = 0.0
    for b in loader:
        total += model(b).loss.item()
    return total / len(loader)
`,tests:[['records no graph',/with torch\.(?:no_grad|inference_mode)\(\):\n        for b in loader:/],['switches to eval mode',/model\.eval\(\)/],['adds plain numbers',/\.loss\.item\(\)/]],fault:'eval_graph'},
  genspent:{id:'genspent',label:'Spent generator',title:'Keep the parameters in a list',brief:'Clipping is set to 1.0, yet gradient norms of 40 go straight into updates and clip() always returns 0. model.parameters() is a generator: AdamW reads it to the end, so the clip function iterates over nothing. Fix the setup, then launch a validation job.',file:'build_opt.py',starter:`def build(model, lr=3e-4):
    params = model.parameters()
    opt = torch.optim.AdamW(params, lr=lr)
    clip = lambda: torch.nn.utils.clip_grad_norm_(params, 1.0)
    return opt, clip
`,tests:[['keeps the parameters in a list',/params = list\(model\.parameters\(\)\)/],['builds AdamW on them',/AdamW\(params, lr=lr\)/],['clips the same parameters',/clip_grad_norm_\(params, 1\.0\)/]],fault:'spent_generator'},
  ckptlora:{id:'ckptlora',label:'Checkpoint LoRA',title:'Let gradients reach adapters through checkpoints',brief:'LoRA adapters on a frozen model with gradient checkpointing get no gradients: their .grad stays None and the loss never moves from 2.31. With reentrant checkpointing, a block whose input does not require grad is left out of backward. Fix the setup, then launch a validation job.',file:'prepare.py',starter:`def prepare(model):
    model.gradient_checkpointing_enable()
    for p in model.parameters():
        p.requires_grad_(False)
    return add_lora(model)
`,tests:[['makes the inputs require grad',/model\.enable_input_require_grads\(\)/],['keeps checkpointing on',/model\.gradient_checkpointing_enable\(\)/],['adds the adapters',/return add_lora\(model\)/]],fault:'ckpt_frozen_input'},
  nodeshard:{id:'nodeshard',label:'Node shards',title:'Split the data across every rank',brief:'On two nodes of 8 GPUs, each node splits the data 8 ways by local rank, so rank 3 and rank 11 read the same shard. Every global batch holds each example twice, and the run sees half the unique data it should per step. Fix the sampler, then launch a validation job.',file:'loader.py',starter:`def make_loader(ds, batch):
    sampler = DistributedSampler(ds, num_replicas=torch.cuda.device_count(), rank=int(os.environ['LOCAL_RANK']))
    return DataLoader(ds, batch_size=batch, sampler=sampler)
`,tests:[['splits across all ranks',/num_replicas=dist\.get_world_size\(\), rank=dist\.get_rank\(\)/],['loads through the sampler',/sampler=sampler\)/],['keeps the batch size',/batch_size=batch/]],fault:'node_local_shards'},
  localrank:{id:'localrank',label:'Local rank',title:'Pick the GPU by local rank',brief:'On one node this works. On two nodes of 8 GPUs, ranks 8 to 15 ask for GPUs 8 to 15, which do not exist on their node, and the job fails with invalid device ordinal. Fix the setup, then launch a validation job.',file:'setup.py',starter:`def setup():
    dist.init_process_group('nccl')
    torch.cuda.set_device(int(os.environ['RANK']))
    return dist.get_rank()
`,tests:[['picks the GPU by local rank',/set_device\(int\(os\.environ\['LOCAL_RANK'\]\)\)/],['joins the process group',/init_process_group\('nccl'\)/],['returns the global rank',/return dist\.get_rank\(\)/]],fault:'global_rank_device'},
  scaleavg:{id:'scaleavg',label:'Mixed scales',title:'Put every task on one scale before averaging',brief:'The headline score averages accuracy on 0 to 1 with BLEU on 0 to 100, so BLEU makes up 97% of the number. A 2-point BLEU gain outweighs a 20-point drop in MMLU accuracy. Fix the average, then launch a validation job.',file:'overall.py',starter:`def overall(scores):
    # scores maps task -> (value, max possible)
    return sum(v for v, top in scores.values()) / len(scores)
`,tests:[['scales each task by its maximum',/sum\(v \/ top for v, top in scores\.values\(\)\)/],['averages over tasks',/\/ len\(scores\)/],['keeps the shape note',/# scores maps task -> \(value, max possible\)/]],fault:'mixed_scales'},
  missingeos:{id:'missingeos',label:'No EOS reward',title:'Penalize rollouts that never finish',brief:'Rollouts are capped at 512 new tokens, and the reward model scores a cut-off answer like a finished one. Long unfinished answers score well, so after 300 steps 38% of rollouts hit the cap without an end-of-sequence token. Fix the rewards, then launch a validation job.',file:'rewards.py',starter:`def rewards(rm, prompts, responses, eos_id):
    scores = rm(prompts, responses)
    return scores
`,tests:[['checks each reply for its end token',/finished = \(responses == eos_id\)\.any\(-1\)/],['penalizes unfinished replies',/torch\.where\(finished, scores, scores - [\d.]+\)/],['scores with the reward model',/scores = rm\(prompts, responses\)/]],fault:'missing_eos'},
  recompile:{id:'recompile',label:'Recompiles',title:'Let torch.compile handle changing lengths',brief:'Batches are padded to their longest example, so the sequence length changes almost every step. With dynamic=False, torch.compile specializes on each new length and recompiles, so steps take 40 s instead of 0.6 s until it reaches its recompile limit and falls back to eager. Fix the compile call, then launch a validation job.',file:'compile.py',starter:`def build(model):
    return torch.compile(model, dynamic=False)
`,tests:[['allows dynamic shapes',/return torch\.compile\(model(?:, dynamic=(?:True|None))?\)/],['names the function',/def build\(model\):/],['compiles the model',/return torch\.compile\(model/]],fault:'static_recompile'},
  doubleshift:{id:'doubleshift',label:'Double shift',title:'Shift the labels once',brief:'The model learns to predict the token two places ahead: training loss stalls at 5.9 and samples skip every other word. Hugging Face causal LMs already shift labels inside the loss, and this code shifts them again. Fix the call, then launch a validation job.',file:'lm_loss.py',starter:`def lm_loss(model, ids):
    # Hugging Face causal LMs shift labels inside the loss
    out = model(input_ids=ids[:, :-1], labels=ids[:, 1:])
    return out.loss
`,tests:[['passes unshifted labels',/out = model\(input_ids=ids, labels=ids\)/],['keeps the shift note',/# Hugging Face causal LMs shift labels inside the loss/],['returns the loss',/return out\.loss/]],fault:'double_shift'},
  klargs:{id:'klargs',label:'kl_div order',title:'Pass kl_div the student first',brief:'The distillation loss is -3.7 and keeps falling while the student gets worse. F.kl_div takes the student’s log-probabilities first and the teacher’s probabilities second, and this call swaps them. Fix the loss, then launch a validation job.',file:'distill.py',starter:`def distill_loss(student_logits, teacher_logits):
    s = student_logits.log_softmax(-1)
    t = teacher_logits.softmax(-1)
    return F.kl_div(t, s, reduction='batchmean')
`,tests:[['passes the student log-probs first',/F\.kl_div\(s, t, reduction='batchmean'\)/],['takes student log-probs',/s = student_logits\.log_softmax\(-1\)/],['takes teacher probs',/t = teacher_logits\.softmax\(-1\)/]],fault:'kl_args_swapped'},
  zerosave:{id:'zerosave',label:'ZeRO save',title:'Gather the sharded optimizer before saving',brief:'ZeroRedundancyOptimizer shards Adam’s state across 8 ranks, so each rank holds an eighth. Calling state_dict() on rank 0 raises, because the shards were never gathered there, and the run has no optimizer checkpoint. Fix the save, then launch a validation job.',file:'save_opt.py',starter:`def save(opt, path):
    if dist.get_rank() == 0:
        torch.save(opt.state_dict(), path)
`,tests:[['gathers on every rank first',/opt\.consolidate_state_dict\(to=0\)\n    if dist\.get_rank\(\) == 0:/],['saves the state',/torch\.save\(opt\.state_dict\(\), path\)/],['names the function',/def save\(opt, path\):/]],fault:'zero_unconsolidated'},
  ddpdiv:{id:'ddpdiv',label:'Double average',title:'Let DDP do the averaging',brief:'On 8 GPUs the model learns about 8 times more slowly than on one. DDP already averages gradients across ranks, and this step also divides the loss by world, so every update is 8 times too small. Fix the step, then launch a validation job.',file:'step.py',starter:`def step(model, opt, batch, world):
    loss = model(batch).loss / world
    loss.backward()
    opt.step()
`,tests:[['leaves the averaging to DDP',/loss = model\(batch\)\.loss\n    loss\.backward\(\)/],['steps the optimizer',/opt\.step\(\)/],['names the function',/def step\(model, opt, batch, world\):/]],fault:'ddp_double_average'},
  selfmatch:{id:'selfmatch',label:'Self match',title:'Leave each item out of its own search',brief:'Each sentence should find its paraphrase, but recall@1 is 0.00. Every embedding is closest to itself, so argmax always returns the query’s own index. Fix the search, then launch a validation job.',file:'recall.py',starter:`def recall_at_1(emb, pair):
    sims = emb @ emb.T
    return (sims.argmax(-1) == pair).float().mean()
`,tests:[['excludes each item from its own search',/sims\.fill_diagonal_\(float\('-inf'\)\)/],['scores every pair',/sims = emb @ emb\.T/],['checks the paraphrase',/sims\.argmax\(-1\) == pair/]],fault:'self_match'},
  lastbatch:{id:'lastbatch',label:'Batch of one',title:'Drop the last batch of one',brief:'The dataset has 10,049 examples, so with batches of 64 the last batch holds 1. The BatchNorm1d layers in the projection head raise "Expected more than 1 value per channel when training" at the end of every epoch. Fix the loader, then launch a validation job.',file:'loader.py',starter:`def make_loader(ds, batch=64):
    return DataLoader(ds, batch_size=batch, shuffle=True)
`,tests:[['drops the short last batch',/drop_last=True/],['keeps the batch size',/batch_size=batch/],['keeps shuffling',/shuffle=True/]],fault:'batch_of_one'}
},
fix:{seed_each_step:[/torch\.manual_seed\(1234 \+ step\)/],zero_inside:[/opt\.zero_grad\(\)\n    for mb in micro_batches:/],rope_q_only:[/q = apply_rope\(q, cos, sin\)\n    k = apply_rope\(k, cos, sin\)/],k_axes:[/k\.transpose\(-2, -1\)/],keep_all:[/if s\.reward == 1\]/],shots_all_a:[/return balanced_by_letter\(pool, k\)/],reduce_dst:[/dist\.all_reduce\(t(?:, op=(?:dist\.)?ReduceOp\.SUM)?\)/],sched_first:[/opt\.step\(\)\n    sched\.step\(\)/],head_after_opt:[/model\.head = nn\.Linear\(model\.hidden, num_labels\)\n    opt = torch\.optim\.AdamW\(model\.parameters\(\)/],mtp_offset:[/logits2\[:, :-2\]\.flatten\(0, 1\), tokens\[:, 2:\]/],greedy_rollouts:[/temperature=1\.0/],no_wait:[/\.wait\(\)|dist\.all_reduce\(t(?:, op=(?:dist\.)?ReduceOp\.SUM)?\)$/m],iid_se:[/return clustered_se\(scores, passage_ids\)/],no_set_device:[/torch\.cuda\.set_device\(int\(os\.environ\['LOCAL_RANK'\]\)\)/],scaler_each_step:[/def train_step\(model, opt, batch, scaler\):\n    with/],accum_leftover:[/or i \+ 1 == len\(loader\):/],dmodel_scale:[/\/ math\.sqrt\((?:q\.size\(-1\)|self\.head_dim)\)/],kl_self_ref:[/with torch\.no_grad\(\):\n        ref_logp = ref_model\.logprobs\(batch\)/],alias_list:[/out = \[torch\.(?:empty|zeros)_like\(t\) for \w+ in range\(world\)\]/],fsdp_local_clip:[/return model\.clip_grad_norm_\(max_norm\)/],no_correction:[/p < alpha \/ len\(pvalues\)/],bn_local_stats:[/model = nn\.SyncBatchNorm\.convert_sync_batchnorm\(model\)/],cos_past_end:[/t = min\(step, total\) \/ total/],raw_logit_logp:[/(?:logits\.log_softmax\((?:dim=)?-1\)|F\.log_softmax\(logits, dim=-1\))\.gather\(-1, ids\.unsqueeze\(-1\)\)/],char_rouge:[/2 \* lcs\(p, r\) \/ \(len\(p\) \+ len\(r\)\)/],steps_no_world:[/return epochs \* len\(dataset\) \/\/ \((?:batch \* world|world \* batch)\)/],tiny_buffer:[/buffer_size=(?:[1-9]\d{4,}|[1-9]\d{1,2}(?:_\d{3})+)\)/],temp_mismatch:[/logits\[:, :-1\] \/ temperature/],eval_graph:[/with torch\.(?:no_grad|inference_mode)\(\):\n        for b in loader:/],spent_generator:[/params = list\(model\.parameters\(\)\)/],ckpt_frozen_input:[/model\.enable_input_require_grads\(\)/],node_local_shards:[/num_replicas=dist\.get_world_size\(\), rank=dist\.get_rank\(\)/],global_rank_device:[/set_device\(int\(os\.environ\['LOCAL_RANK'\]\)\)/],mixed_scales:[/sum\(v \/ top for v, top in scores\.values\(\)\)/],missing_eos:[/finished = \(responses == eos_id\)\.any\(-1\)\n    return torch\.where\(finished, scores, scores - [\d.]+\)/],static_recompile:[/return torch\.compile\(model(?:, dynamic=(?:True|None))?\)\n/],double_shift:[/out = model\(input_ids=ids, labels=ids\)/],kl_args_swapped:[/F\.kl_div\(s, t, reduction='batchmean'\)/],zero_unconsolidated:[/opt\.consolidate_state_dict\(to=0\)\n    if dist\.get_rank\(\) == 0:/],ddp_double_average:[/loss = model\(batch\)\.loss\n    loss\.backward\(\)/],self_match:[/sims\.fill_diagonal_\(float\('-inf'\)\)/],batch_of_one:[/drop_last=True/]},
log:{seed_each_step:'seed_calls=every_step dropout_masks_unique=1 crop_offsets_unique=1 heldout_turns_up_at=3000 status=failed: the seed was reset on every step',zero_inside:'micro_batches=4 grads_kept=1_of_4 effective_batch=8 expected=32 status=failed: gradients were cleared inside the micro-batch loop',rope_q_only:'rope_q=yes rope_k=no score_depends_on=absolute_position long_doc_loss=+0.15 status=failed: keys were not rotated',k_axes:'q=(8,16,1024,64) k_t=(8,1024,16,64) error=RuntimeError status=failed: the keys were transposed on the head and token axes',keep_all:'samples=8x7500 kept=100% wrong_kept=46% acc=0.49 before=0.54 status=failed: the filter kept every sample',shots_all_a:'shots=5 golds=A,A,A,A,A pred_A=46% gold_A=25% acc_drop=6pt status=failed: every few-shot example had the answer A',reduce_dst:'op=reduce dst=0 ranks_with_sum=1_of_8 stop_decisions=mixed status=failed: only rank 0 received the reduced value',sched_first:'warning=lr_scheduler.step_before_optimizer.step lr_step0=3e-6 expected=0 schedule_offset=1 status=failed: the scheduler stepped before the optimizer',head_after_opt:'opt_params=body_only head_updates=0 head_weight_change=0.0 acc=0.25 chance=0.25 status=failed: the head was added after the optimizer was built',mtp_offset:'head2_target=t+1 expected=t+2 head2_acc_at_t+2=0.04 copies_head1=yes status=failed: the second head was trained on the next token',greedy_rollouts:'group=8 unique_answers=1 reward_std=0.0 nonzero_adv=0% flat_steps=500 status=failed: rollouts were greedy, so each group had one answer',no_wait:'ranks=8 async_op=True waited=no steps_with_local_count=6% loss_spike_max=8x status=failed: the async all-reduce was read before it finished',iid_se:'questions=2000 passages=200 se_iid=0.010 se_clustered=0.029 gap=0.012 status=failed: questions from the same passage were treated as independent',no_set_device:'gpus=8 procs_on_gpu0=8 error=CUDA_OOM nccl=duplicate_gpu status=failed: no rank set its device before model.cuda()',scaler_each_step:'scaler_inits=every_step scale=65536 overflow_skips=31% after_step=5000 status=failed: a new GradScaler was built every step',accum_leftover:'micro_batches=1002 accum=4 leftover=2 first_update_next_epoch=6_micro_batches status=failed: the last partial window never stepped',dmodel_scale:'heads=32 head_dim=128 divisor=64 expected=11.3 attn_entropy=0.97_of_max status=failed: scores were scaled by d_model instead of head_dim',kl_self_ref:'kl=0.000 every_step reference=policy.detach() repeated_replies=0.41 status=failed: the KL compared the policy with itself',alias_list:'world=8 unique_buffers=1 shards_equal=8_of_8 status=failed: every gather slot was the same tensor',fsdp_local_clip:'fsdp_shards=8 clipped_per_shard=yes global_norm_after=3.2 max=1.0 status=failed: each rank clipped its own shard',no_correction:'benchmarks=20 alpha=0.05 expected_chance_wins=1.0 reported_wins=2 status=failed: no correction for twenty comparisons',bn_local_stats:'gpus=32 per_gpu_batch=2 bn_stats_from=2_samples eval_acc_gap=-9.1pts status=failed: batch norm statistics were per rank',cos_past_end:'total=100000 steps_run=120000 lr_at_100k=3.0e-5 lr_at_120k=5.6e-5 status=failed: the schedule rose after its last step',raw_logit_logp:'seq_logp_chosen=+412.6 seq_logp_rejected=+398.1 expected=below_0 status=failed: raw logits were summed as log-probs',char_rouge:'pred=the_cat_sat ref=a_hat_set shared_words=0 rouge_l=0.60 status=failed: the subsequence was taken over characters',steps_no_world:'world=8 planned_steps=400000 actual_steps=50000 lr_at_end=0.96_of_peak status=failed: the schedule was sized without the world size',tiny_buffer:'shards=2048 sorted_by=source buffer=8 sources_per_batch=1.1 loss_swing=0.4 status=failed: the shuffle buffer was too small to mix sources',temp_mismatch:'sample_temp=0.7 logp_temp=1.0 first_ratio_mean=1.3 clipped=0.33 status=failed: rollouts were scored at a different temperature',eval_graph:'eval_batch=64 train_batch=16 oom_at=batch_1 grad_mode=on status=failed: evaluation kept activations for backward',spent_generator:'clip_max=1.0 grad_norm=40.2 clip_returned=0.0 clipped_params=0 status=failed: the parameter generator was already used up',ckpt_frozen_input:'lora_grads=None loss=2.31_flat checkpointing=reentrant status=failed: no checkpointed block required grad',node_local_shards:'nodes=2 gpus=16 replicas=8 duplicate_examples_per_batch=0.5 status=failed: each node split the data on its own',global_rank_device:'nodes=2 rank=8 device=8 visible_gpus=8 status=failed: invalid device ordinal',mixed_scales:'tasks=3 bleu_share=0.97 status=failed: tasks on different scales were averaged raw',missing_eos:'cap=512 unfinished=0.38 step=300 status=failed: cut-off replies were rewarded as finished',static_recompile:'dynamic=False recompiles=8 step_time=40s expected=0.6s status=failed: every new sequence length recompiled the model',double_shift:'target_offset=2 loss=5.9_flat status=failed: labels were shifted twice',kl_args_swapped:'kl=-3.7 falling student_acc=down status=failed: kl_div got teacher probs as input',zero_unconsolidated:'world=8 shards=8 consolidated=no error=state_dict_on_rank0 status=failed: optimizer shards were never gathered',ddp_double_average:'world=8 grad_scale=1/8 progress_vs_1gpu=0.13 status=failed: the loss was divided by world on top of DDP averaging',self_match:'queries=5000 recall_at_1=0.00 top1_is_self=1.00 status=failed: each item matched itself',batch_of_one:'dataset=10049 batch=64 last_batch=1 error=bn_needs_2 status=failed: the last batch held one example'}
};
