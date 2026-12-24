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
`,tests:[['corrects for the number of tests',/p < alpha \/ len\(pvalues\)/],['keeps the p-value note',/# one p-value per benchmark/],['uses 0.05',/alpha=0\.05/]],fault:'no_correction'}
},
fix:{seed_each_step:[/torch\.manual_seed\(1234 \+ step\)/],zero_inside:[/opt\.zero_grad\(\)\n    for mb in micro_batches:/],rope_q_only:[/q = apply_rope\(q, cos, sin\)\n    k = apply_rope\(k, cos, sin\)/],k_axes:[/k\.transpose\(-2, -1\)/],keep_all:[/if s\.reward == 1\]/],shots_all_a:[/return balanced_by_letter\(pool, k\)/],reduce_dst:[/dist\.all_reduce\(t(?:, op=(?:dist\.)?ReduceOp\.SUM)?\)/],sched_first:[/opt\.step\(\)\n    sched\.step\(\)/],head_after_opt:[/model\.head = nn\.Linear\(model\.hidden, num_labels\)\n    opt = torch\.optim\.AdamW\(model\.parameters\(\)/],mtp_offset:[/logits2\[:, :-2\]\.flatten\(0, 1\), tokens\[:, 2:\]/],greedy_rollouts:[/temperature=1\.0/],no_wait:[/\.wait\(\)|dist\.all_reduce\(t(?:, op=(?:dist\.)?ReduceOp\.SUM)?\)$/m],iid_se:[/return clustered_se\(scores, passage_ids\)/],no_set_device:[/torch\.cuda\.set_device\(int\(os\.environ\['LOCAL_RANK'\]\)\)/],scaler_each_step:[/def train_step\(model, opt, batch, scaler\):\n    with/],accum_leftover:[/or i \+ 1 == len\(loader\):/],dmodel_scale:[/\/ math\.sqrt\((?:q\.size\(-1\)|self\.head_dim)\)/],kl_self_ref:[/with torch\.no_grad\(\):\n        ref_logp = ref_model\.logprobs\(batch\)/],alias_list:[/out = \[torch\.(?:empty|zeros)_like\(t\) for \w+ in range\(world\)\]/],fsdp_local_clip:[/return model\.clip_grad_norm_\(max_norm\)/],no_correction:[/p < alpha \/ len\(pvalues\)/]},
log:{seed_each_step:'seed_calls=every_step dropout_masks_unique=1 crop_offsets_unique=1 heldout_turns_up_at=3000 status=failed: the seed was reset on every step',zero_inside:'micro_batches=4 grads_kept=1_of_4 effective_batch=8 expected=32 status=failed: gradients were cleared inside the micro-batch loop',rope_q_only:'rope_q=yes rope_k=no score_depends_on=absolute_position long_doc_loss=+0.15 status=failed: keys were not rotated',k_axes:'q=(8,16,1024,64) k_t=(8,1024,16,64) error=RuntimeError status=failed: the keys were transposed on the head and token axes',keep_all:'samples=8x7500 kept=100% wrong_kept=46% acc=0.49 before=0.54 status=failed: the filter kept every sample',shots_all_a:'shots=5 golds=A,A,A,A,A pred_A=46% gold_A=25% acc_drop=6pt status=failed: every few-shot example had the answer A',reduce_dst:'op=reduce dst=0 ranks_with_sum=1_of_8 stop_decisions=mixed status=failed: only rank 0 received the reduced value',sched_first:'warning=lr_scheduler.step_before_optimizer.step lr_step0=3e-6 expected=0 schedule_offset=1 status=failed: the scheduler stepped before the optimizer',head_after_opt:'opt_params=body_only head_updates=0 head_weight_change=0.0 acc=0.25 chance=0.25 status=failed: the head was added after the optimizer was built',mtp_offset:'head2_target=t+1 expected=t+2 head2_acc_at_t+2=0.04 copies_head1=yes status=failed: the second head was trained on the next token',greedy_rollouts:'group=8 unique_answers=1 reward_std=0.0 nonzero_adv=0% flat_steps=500 status=failed: rollouts were greedy, so each group had one answer',no_wait:'ranks=8 async_op=True waited=no steps_with_local_count=6% loss_spike_max=8x status=failed: the async all-reduce was read before it finished',iid_se:'questions=2000 passages=200 se_iid=0.010 se_clustered=0.029 gap=0.012 status=failed: questions from the same passage were treated as independent',no_set_device:'gpus=8 procs_on_gpu0=8 error=CUDA_OOM nccl=duplicate_gpu status=failed: no rank set its device before model.cuda()',scaler_each_step:'scaler_inits=every_step scale=65536 overflow_skips=31% after_step=5000 status=failed: a new GradScaler was built every step',accum_leftover:'micro_batches=1002 accum=4 leftover=2 first_update_next_epoch=6_micro_batches status=failed: the last partial window never stepped',dmodel_scale:'heads=32 head_dim=128 divisor=64 expected=11.3 attn_entropy=0.97_of_max status=failed: scores were scaled by d_model instead of head_dim',kl_self_ref:'kl=0.000 every_step reference=policy.detach() repeated_replies=0.41 status=failed: the KL compared the policy with itself',alias_list:'world=8 unique_buffers=1 shards_equal=8_of_8 status=failed: every gather slot was the same tensor',fsdp_local_clip:'fsdp_shards=8 clipped_per_shard=yes global_norm_after=3.2 max=1.0 status=failed: each rank clipped its own shard',no_correction:'benchmarks=20 alpha=0.05 expected_chance_wins=1.0 reported_wins=2 status=failed: no correction for twenty comparisons'}
};
