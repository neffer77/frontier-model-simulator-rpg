// Phase 4C.3 — Editable PyTorch code + distributed job simulation
const CODE_LAB_VERSION=1;
const CODE_SCENARIOS={
  amp:{id:'amp',label:'Mixed precision',title:'Stabilize mixed-precision training',brief:'A training step becomes unstable under FP16 autocast. Edit the code, run deterministic tests, then launch a distributed validation job.',file:'train_step.py',starter:`def train_step(model, batch, optimizer):
    optimizer.zero_grad(set_to_none=True)
    with torch.autocast(device_type="cuda", dtype=torch.float16):
        loss = model(batch)
    loss.backward()
    optimizer.step()
    return loss
`,tests:[['uses bf16 or a GradScaler',c=>/dtype\s*=\s*torch\.bfloat16/.test(c)||(/scaler\.scale\(loss\)\.backward\(\)/.test(c)&&/scaler\.step\(optimizer\)/.test(c)&&/scaler\.update\(\)/.test(c))],['keeps autocast',/torch\.autocast/],['keeps optimizer step',/optimizer\.step\(\)|scaler\.step\(optimizer\)/]],fault:'rank_nan'},
  oom:{id:'oom',label:'Rank OOM',title:'Recover from rank-local CUDA OOM',brief:'Rank 13 OOMs after a sequence-length increase. Fix the step to reduce activation pressure without hiding the failure.',file:'train_step.py',starter:`def train_step(model, batch, optimizer):
    optimizer.zero_grad(set_to_none=True)
    outputs = model(batch, use_cache=True)
    loss = outputs.loss
    loss.backward()
    optimizer.step()
    return loss
`,tests:[['disables cache',/use_cache\s*=\s*False/],['keeps backward',/loss\.backward\(\)/],['keeps optimizer step',/optimizer\.step\(\)/]],fault:'oom'},
  sync:{id:'sync',label:'Gradient sync',title:'Fix a distributed gradient-sync bug',brief:'One rank conditionally skips backward, causing peers to stall at the collective. Make all ranks participate consistently.',file:'train_step.py',starter:`def train_step(model, batch, optimizer, rank):
    optimizer.zero_grad(set_to_none=True)
    loss = model(batch)
    if rank != 7:
        loss.backward()
    optimizer.step()
    return loss
`,tests:[['all ranks backward',/loss\.backward\(\)/],['no rank skip',!0]],fault:'desync'},
  mask:{id:'mask',label:'Causal mask',title:'Stop the model reading ahead',brief:'Training loss fell to almost zero within a few hundred steps, but held-out loss is worse than at the start and samples are gibberish. Find why the model learns a shortcut, fix it, then launch a validation job.',file:'attention.py',starter:`def attention(q, k, v):
    T = q.size(-2)
    future = torch.ones(T, T, dtype=torch.bool, device=q.device).triu(diagonal=1)
    scores = q @ k.transpose(-2, -1) / math.sqrt(q.size(-1))
    weights = scores.softmax(dim=-1)
    return weights @ v
`,tests:[['hides future positions',/scores\.masked_fill\(\s*future\s*,\s*float\(\s*["']-inf["']\s*\)\s*\)/],['keeps the 1/sqrt(d) scale',/math\.sqrt\(q\.size\(-1\)\)/],['softmax over keys',/softmax\(dim=-1\)/]],fault:'leak'},
  accum:{id:'accum',label:'Grad accumulation',title:'Make accumulation match the big batch',brief:'To save memory the batch of 32 was split into 4 micro-batches of 8. Since then the gradient norm is 4 times what it was and the loss is spiky. Make the accumulated step match the old big batch, then launch a validation job.',file:'train_step.py',starter:`def train_step(model, micro_batches, optimizer):
    optimizer.zero_grad(set_to_none=True)
    for mb in micro_batches:
        loss = model(mb)
        loss.backward()
    optimizer.step()
    return loss
`,tests:[['each micro-batch counts for its share',/\(\s*loss\s*\/\s*len\(\s*micro_batches\s*\)\s*\)\.backward\(\)/],['one optimizer step per batch',code=>(code.match(/optimizer\.step\(\)/g)||[]).length===1&&/^ {4}optimizer\.step\(\)/m.test(code)],['clears gradients once per batch',/^ {4}optimizer\.zero_grad\(/m]],fault:'accum_scale'},
  evalmode:{id:'evalmode',label:'Eval mode',title:'Make held-out loss repeatable',brief:'The nightly held-out loss changes on every run of the same checkpoint, and it is always worse than it should be. Find why, fix it, then launch a validation job.',file:'evaluate.py',starter:`def evaluate(model, loader):
    model.train()
    total, count = 0.0, 0
    with torch.no_grad():
        for batch in loader:
            total, count = total + model(batch).item(), count + 1
    return total / count
`,tests:[['switches to eval mode',/^\s*model\.eval\(\)/m],['never trains during evaluation',code=>!/model\.train\(/.test(code)],['keeps no_grad',/with torch\.no_grad\(\):/]],fault:'train_mode'},
  shift:{id:'shift',label:'Next-token shift',title:'Score each token on the next one',brief:'A new pretraining run hit loss 0.02 by step 300, held-out loss is 9.8 and every sample repeats one word. Find why the loss is too good to be true, fix it, then launch a validation job.',file:'lm_loss.py',starter:`def lm_loss(logits, tokens):
    V = logits.size(-1)
    pred, target = logits, tokens
    return F.cross_entropy(pred.reshape(-1, V), target.reshape(-1))
`,tests:[['position t is scored on token t+1',/pred,\s*target\s*=\s*logits\[\s*:\s*,\s*:-1\s*\]\s*,\s*tokens\[\s*:\s*,\s*1\s*:\s*\]/],['flattens with reshape, which copies when it must',/pred\.reshape\(-1,\s*V\)/],['cross entropy over the vocabulary',/F\.cross_entropy\(/]],fault:'no_shift'},
  sched:{id:'sched',label:'LR schedule',title:'Get the learning rate out of warmup',brief:'After 3 epochs and 5,400 steps the learning rate reads 4.5e-7. The plan warms up to 3e-4 over the first 2,000 steps, and the loss has barely moved. Fix the schedule, then launch a validation job.',file:'train.py',starter:`def train(model, loader, optimizer, scheduler, epochs):
    for epoch in range(epochs):
        for batch in loader:
            optimizer.zero_grad()
            model(batch).backward()
            optimizer.step()
        scheduler.step()
`,tests:[['steps the schedule after every optimizer step',/^ {12}scheduler\.step\(\)[ \t]*$/m],['one schedule step per optimizer step',code=>(code.match(/scheduler\.step\(/g)||[]).length===1],['leaves the learning rate to the schedule',code=>!/\[\s*["']lr["']\s*\]/.test(code)]],fault:'sched_epoch'},
  pad:{id:'pad',label:'Loss masking',title:'Stop training on padding',brief:'After fine-tuning on batches padded to 512 tokens, the loss looks great at 0.41, but answers end in long runs of <pad>. Fix the loss, then launch a validation job.',file:'sft_loss.py',starter:`def sft_loss(logits, labels, pad_id):
    V = logits.size(-1)
    flat = labels.reshape(-1)
    return F.cross_entropy(logits.reshape(-1, V), flat)
`,tests:[['skips padding positions',/ignore_index\s*=\s*pad_id/],['averages over the real tokens',code=>!/reduction\s*=\s*["']sum["']/.test(code)&&!/\*\s*\(\s*flat\s*!=/.test(code)],['cross entropy over the vocabulary',/F\.cross_entropy\(\s*logits\.reshape\(-1,\s*V\)/]],fault:'pad_loss'},
  scale:{id:'scale',label:'Attention scale',title:'Keep attention from saturating',brief:'After widening attention heads to 128 dimensions, loss stalls at 7.2. Every head puts 99% of its weight on one token and the query and key gradients are near zero. Fix the attention, then launch a validation job.',file:'attention.py',starter:`def attention(q, k, v):
    d = q.size(-1)
    scores = q @ k.transpose(-2, -1)
    return scores.softmax(dim=-1) @ v
`,tests:[['divides scores by the square root of the head size',/scores\s*=\s*q\s*@\s*k\.transpose\(-2,\s*-1\)\s*\/\s*math\.sqrt\(\s*d\s*\)/],['softmax over the keys',/softmax\(dim=-1\)/],['mixes the values',/@\s*v\b/]],fault:'no_scale'},
  kvpos:{id:'kvpos',label:'KV cache positions',title:'Give each new token its own position',brief:'The prompt is read correctly and the first generated token is good, but every token after it repeats the same few words. Fix the decode step, then launch a validation job.',file:'decode.py',starter:`def decode_step(model, token, cache, cache_len):
    pos = torch.tensor([0])
    logits, cache = model(token, positions=pos, past=cache)
    return logits[:, -1].argmax(-1), cache, cache_len + 1
`,tests:[['places the new token after the cached ones',/pos\s*=\s*torch\.tensor\(\[\s*cache_len\s*\]\)/],['keeps reusing the cache',/past\s*=\s*cache\b/],['counts the new token',/cache_len\s*\+\s*1\s*$/m]],fault:'kv_pos'},
  sample:{id:'sample',label:'Sampling',title:'Sample from the vocabulary',brief:'Served one request at a time, a chat model answers in random tokens from across the vocabulary, at any temperature. Batched offline runs look better but still odd. Fix sampling, then launch a validation job.',file:'sample.py',starter:`def sample(logits, temperature):
    probs = (logits / temperature).softmax(dim=0)
    return torch.multinomial(probs, 1)
`,tests:[['normalizes over the vocabulary',/softmax\(dim=-1\)/],['applies temperature to the logits',/\(\s*logits\s*\/\s*temperature\s*\)\.softmax/],['draws one token per row',/torch\.multinomial\(\s*probs\s*,\s*1\s*\)/]],fault:'sample_dim'},
  clip:{id:'clip',label:'Gradient clipping',title:'Clip before the optimizer steps',brief:'Clipping is on at a max norm of 1.0, yet a single bad batch at step 18,304 sent the loss to NaN. The gradient norm logged that step was 412. Fix the training step, then launch a validation job.',file:'train_step.py',starter:`def train_step(model, batch, opt):
    loss = model(batch).loss
    loss.backward()
    opt.step()
    torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
    opt.zero_grad(set_to_none=True)
`,tests:[['clips before the optimizer step',/clip_grad_norm_\(model\.parameters\(\),\s*[\d.]+\)\s*\n\s*opt\.step\(\)/],['clips at a max norm of 1.0',/clip_grad_norm_\(model\.parameters\(\),\s*1\.0\)/],['clears gradients after the step',/opt\.step\(\)\s*\n\s*opt\.zero_grad\(set_to_none=True\)/]],fault:'clip_after'},
  decay:{id:'decay',label:'Weight decay',title:'Decay the weights, not the norms',brief:'Three hundred thousand steps in, LayerNorm gains have drifted from 1.0 to about 0.3 and loss sits 0.04 above the reference run. Fix the optimizer setup, then launch a validation job.',file:'optim.py',starter:`def make_optimizer(model, lr):
    decay, no_decay = [], []
    for name, p in model.named_parameters():
        (decay if p.ndim >= 2 else no_decay).append(p)
    groups = [{'params': decay + no_decay, 'weight_decay': 0.1}]
    return torch.optim.AdamW(groups, lr=lr)
`,tests:[['decays the weight matrices',/\{'params':\s*decay,\s*'weight_decay':\s*0\.1\}/],['spares norms and biases',/\{'params':\s*no_decay,\s*'weight_decay':\s*0\.0\}/],['builds AdamW from the groups',/AdamW\(groups,\s*lr=lr\)/]],fault:'decay_norms'},
  shuffle:{id:'shuffle',label:'Epoch shuffle',title:'Reshuffle the data every epoch',brief:'On a four-epoch fine-tune, training loss drops in a staircase at the start of each epoch and the held-out gap widens: every epoch replays the batches in exactly the same order. Fix the loader, then launch a validation job.',file:'loader.py',starter:`def make_loader(dataset, rank, world, epoch):
    sampler = DistributedSampler(dataset, num_replicas=world, rank=rank)
    sampler.set_epoch(0)
    return DataLoader(dataset, batch_size=32, sampler=sampler)
`,tests:[['reshuffles with the epoch',/set_epoch\(\s*epoch\s*\)/],['shards across ranks',/DistributedSampler\(dataset,\s*num_replicas=world,\s*rank=rank\)/],['loads through the sampler',/sampler=sampler\)/]],fault:'same_order'},
  zerograd:{id:'zerograd',label:'Zero grad',title:'Clear the gradients every step',brief:'From step 2 the loss climbs, and the logged gradient norm grows almost in a straight line: 0.9, 1.8, 2.7, 3.6. Each backward pass is adding to the gradients left from the step before. Fix the training step, then launch a validation job.',file:'train_step.py',starter:`def train_step(model, batch, opt):
    loss = model(batch).loss
    loss.backward()
    torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
    opt.step()
`,tests:[['clears gradients after the step',/opt\.step\(\)\s*\n\s*opt\.zero_grad\(set_to_none=True\)/],['clips right before the step',/clip_grad_norm_\(model\.parameters\(\),\s*1\.0\)\s*\n\s*opt\.step\(\)/],['leaves the learning rate alone',/^(?![\s\S]*param_groups)/]],fault:'stale_grads'},
  leak:{id:'leak',label:'Loss total',title:'Add up the loss as a number',brief:'Host memory on every rank creeps up a little each step, and the epoch takes longer the further it gets. Nothing in the model changed; only the loss logging was rewritten. Fix the loop, then launch a validation job.',file:'train_epoch.py',starter:`def train_epoch(model, loader, opt):
    total = 0.0
    for batch in loader:
        loss = model(batch).loss
        loss.backward()
        opt.step()
        opt.zero_grad(set_to_none=True)
        total += loss
    return total / len(loader)
`,tests:[['adds the loss as a Python number',/total \+= loss\.item\(\)/],['steps and clears every batch',/opt\.step\(\)\s*\n\s*opt\.zero_grad\(set_to_none=True\)/],['returns the mean loss',/return total \/ len\(loader\)/]],fault:'graph_leak'},
  resume:{id:'resume',label:'Resume',title:'Resume with the optimizer state',brief:'A node failed and the run resumed from its step 120,000 checkpoint. The weights and the schedule loaded, yet loss jumped from 2.10 to 2.61 and took 4,000 steps to come back. Fix the resume, then launch a validation job.',file:'resume.py',starter:`def resume(model, opt, sched, path):
    ckpt = torch.load(path)
    model.load_state_dict(ckpt['model'])
    sched.load_state_dict(ckpt['sched'])
    return ckpt['step']
`,tests:[['restores the optimizer moments',/opt\.load_state_dict\(ckpt\['opt'\]\)/],['restores the weights strictly',/model\.load_state_dict\(ckpt\['model'\]\)\s*\n/],['restores the schedule',/sched\.load_state_dict\(ckpt\['sched'\]\)/]],fault:'fresh_optimizer'},
  padside:{id:'padside',label:'Padding side',title:'Pad batched prompts on the left',brief:'In a batch of eight prompts, the shorter prompts come back as gibberish after their last word while the longest one reads fine. Sent one at a time, every prompt is fine. Fix the batching, then launch a validation job.',file:'generate.py',starter:`def generate_batch(model, tok, prompts):
    tok.pad_token = tok.eos_token
    tok.padding_side = 'right'
    enc = tok(prompts, return_tensors='pt', padding=True)
    return model.generate(**enc, max_new_tokens=64)
`,tests:[['pads on the left for generation',/padding_side = 'left'/],['passes the attention mask to generate',/model\.generate\(\*\*enc/],['sets a pad token',/tok\.pad_token = tok\.eos_token/]],fault:'right_pad'},
  ranksave:{id:'ranksave',label:'Checkpoint save',title:'Save the checkpoint from one rank',brief:'On a 64-GPU run a checkpoint save takes nine minutes, and now and then the file will not load: the archive is truncated. All 64 ranks log "saved". Fix the save, then launch a validation job.',file:'save.py',starter:`def save_checkpoint(model, opt, step, rank, path):
    state = {'model': model.state_dict(), 'opt': opt.state_dict(), 'step': step}
    torch.save(state, path)
    dist.barrier()
`,tests:[['writes from rank 0 only',/if rank == 0:\s*\n\s*torch\.save\(state, path\)/],['waits for the write before going on',/torch\.save\(state, path\)\s*\n\s*dist\.barrier\(\)/],['saves the optimizer with the model',/'opt': opt\.state_dict\(\)/]],fault:'all_ranks_save'},
  resize:{id:'resize',label:'New tokens',title:'Grow the embeddings with the vocabulary',brief:'After two tool-call tokens were added to the tokenizer, the first batch that uses them crashes in the embedding lookup: index 32000 is out of range for a table of 32000 rows. Fix the setup, then launch a validation job.',file:'tokens.py',starter:`def add_tool_tokens(model, tok):
    tok.add_special_tokens({'additional_special_tokens': ['<tool>', '</tool>']})
    model.config.vocab_size = len(tok)
    return model, tok
`,tests:[['resizes the embedding matrix',/model\.resize_token_embeddings\(len\(tok\)\)/],['adds the tool tokens as special tokens',/add_special_tokens\(\{'additional_special_tokens': \['<tool>', '<\/tool>'\]\}\)/],['returns both',/return model, tok/]],fault:'embed_size'},
  logits:{id:'logits',label:'Logits to loss',title:'Give cross-entropy the raw logits',brief:'Loss starts at 10.37, which is ln(32,000), and after 2,000 steps it has only reached 10.36. The gradient norm sits near 0.00001. Fix the loss, then launch a validation job.',file:'loss.py',starter:`def lm_loss(model, x, y):
    logits = model(x)
    probs = F.softmax(logits, dim=-1)
    return F.cross_entropy(probs.view(-1, probs.size(-1)), y.view(-1))
`,tests:[['scores the raw logits',/F\.cross_entropy\(logits\.view\(-1, logits\.size\(-1\)\)/],['flattens the targets',/y\.view\(-1\)\)/],['runs the model once',/logits = model\(x\)/]],fault:'double_softmax'},
  fdrop:{id:'fdrop',label:'Functional dropout',title:'Let dropout follow eval mode',brief:'The model is in eval mode, yet greedy decoding of the same prompt gives a different answer each time, and three eval runs score 61.2, 63.4 and 59.8. Fix the block, then launch a validation job.',file:'block.py',starter:`class Block(nn.Module):
    def forward(self, x):
        h = self.attn(self.norm1(x))
        h = F.dropout(h, p=self.p)
        return x + h
`,tests:[['dropout follows train and eval mode',/training=self\.training/],['keeps the dropout rate',/F\.dropout\(h, p=self\.p/],['keeps the residual',/return x \+ h/]],fault:'functional_dropout'},
  sdpa:{id:'sdpa',label:'Attention mask',title:'Mask with True meaning attend',brief:'In a padded batch, the longest prompt comes back as NaN and every shorter prompt puts all of its attention on padding tokens. Fix the attention call, then launch a validation job.',file:'attend.py',starter:`def attend(q, k, v, pad):
    # pad is True where the key is a padding token
    return F.scaled_dot_product_attention(q, k, v, attn_mask=pad)
`,tests:[['passes True for keys to attend to',/attn_mask=~pad\)/],['uses the fused attention call',/F\.scaled_dot_product_attention\(q, k, v,/],['keeps the padding mask',/attn_mask=/]],fault:'inverted_mask'},
  ampclip:{id:'ampclip',label:'Scaled clipping',title:'Unscale before you clip',brief:'Mixed-precision training clips at a max norm of 1.0. The log shows a gradient norm near 61,000 on every step, so every step is clipped, and loss falls far more slowly than the fp32 reference run. Fix the training step, then launch a validation job.',file:'train_step.py',starter:`def train_step(model, batch, opt, scaler):
    with torch.autocast('cuda', dtype=torch.float16):
        loss = model(batch).loss
    scaler.scale(loss).backward()
    torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
    scaler.step(opt)
    scaler.update()
    opt.zero_grad(set_to_none=True)
`,tests:[['unscales the gradients before clipping',/scaler\.unscale_\(opt\)\s*\n\s*torch\.nn\.utils\.clip_grad_norm_/],['clips at a max norm of 1.0',/clip_grad_norm_\(model\.parameters\(\), 1\.0\)/],['steps through the scaler',/scaler\.step\(opt\)\s*\n\s*scaler\.update\(\)/]],fault:'clip_scaled'},
  cudatime:{id:'cudatime',label:'GPU timing',title:'Stop the clock when the GPU finishes',brief:'The benchmark says a forward pass of the 7B model takes 3.1 ms. The profiler shows the same forward pass keeping the GPU busy for about 61 ms. Fix the benchmark, then launch a validation job.',file:'bench.py',starter:`def time_forward(model, x):
    torch.cuda.synchronize()
    t0 = time.perf_counter()
    y = model(x)
    t1 = time.perf_counter()
    return (t1 - t0) * 1000
`,tests:[['waits for the GPU before stopping the clock',/torch\.cuda\.synchronize\(\)\s*\n\s*t1 = time\.perf_counter\(\)/],['waits for the GPU before starting the clock',/torch\.cuda\.synchronize\(\)\s*\n\s*t0 = time\.perf_counter\(\)/],['returns milliseconds',/return \(t1 - t0\) \* 1000/]],fault:'async_timing'},
  mapload:{id:'mapload',label:'Checkpoint load',title:'Load the checkpoint onto the CPU first',brief:'Eight ranks resume from one 14 GB checkpoint. Ranks 1 to 7 load fine, but GPU 0 runs out of memory during the load: it is holding eight copies of the state. Fix the loader, then launch a validation job.',file:'load.py',starter:`def load_for_rank(path, model, rank):
    state = torch.load(path)
    model.load_state_dict(state['model'])
    return model.to(f'cuda:{rank}')
`,tests:[['loads the checkpoint onto the CPU first',/torch\.load\(path, map_location='cpu'\)/],['loads the model weights',/model\.load_state_dict\(state\['model'\]\)/],['moves the model to its own GPU',/model\.to\(f'cuda:\{rank\}'\)/]],fault:'load_device'},
  nograd:{id:'nograd',label:'No graph',title:'Let the forward pass build the graph',brief:'The first training step stops at loss.backward() with "element 0 of tensors does not require grad and does not have a grad_fn". The same model evaluates fine. Fix the training step, then launch a validation job.',file:'train_step.py',starter:`def train_step(model, batch, opt):
    model.train()
    with torch.no_grad():
        loss = model(batch).loss
    loss.backward()
    opt.step()
    opt.zero_grad(set_to_none=True)
`,tests:[['runs the forward pass with gradients on',/^(?![\s\S]*(?:no_grad|inference_mode))[\s\S]*loss = model\(batch\)\.loss/],['backpropagates the model\'s own loss',/^(?![\s\S]*requires_grad_)[\s\S]*loss\.backward\(\)/],['steps, then clears gradients',/opt\.step\(\)\s*\n\s*opt\.zero_grad\(set_to_none=True\)/]],fault:'no_grad_forward'},
  heads:{id:'heads',label:'Head split',title:'Split heads per position',brief:'A 12-layer model trains without errors, but its loss levels off near 3.4 while the reference run reaches 2.9, and its attention maps look like stripes. Fix the head split, then launch a validation job.',file:'attention.py',starter:`def split_heads(x, n_heads):
    B, T, C = x.shape
    D = C // n_heads
    x = x.view(B, n_heads, T, D)
    return x
`,tests:[['splits each position\'s channels into heads',/x\.view\(B, T, n_heads, D\)/],['puts heads before positions',/x\.view\(B, T, n_heads, D\)\.transpose\(1, 2\)/],['returns the split tensor',/return x/]],fault:'head_split'},
  bfsum:{id:'bfsum',label:'bf16 sum',title:'Add up the loss in float32',brief:'Every step logs a loss near 2.3, but the mean over a 20,000-step epoch comes out as 0.051. Fix the metric, then launch a validation job.',file:'metrics.py',starter:`def epoch_mean_loss(losses):
    total = torch.zeros((), dtype=torch.bfloat16, device='cuda')
    for loss in losses:
        total += loss.detach()
    return (total / len(losses)).item()
`,tests:[['accumulates in float32',/total = torch\.zeros\(\(\), dtype=torch\.float32, device='cuda'\)/],['adds every step\'s loss',/total \+= loss\.detach\(\)/],['divides by the number of steps',/\(total \/ len\(losses\)\)\.item\(\)/]],fault:'bf16_sum'},
  contig:{id:'contig',label:'Head merge',title:'Make the merged heads contiguous',brief:'Attention now splits heads correctly, but the forward pass stops where the heads are merged back: "view size is not compatible with input tensor\'s size and stride". Fix the merge, then launch a validation job.',file:'attention.py',starter:`def merge_heads(y):
    B, H, T, D = y.shape
    y = y.transpose(1, 2)
    y = y.view(B, T, H * D)
    return y
`,tests:[['moves heads after positions',/y = y\.transpose\(1, 2\)/],['merges heads into one width per position',/y = y\.(?:contiguous\(\)\.view|reshape)\(B, T, H \* D\)/],['returns the merged tensor',/return y/]],fault:'non_contiguous_view'},
  inplace:{id:'inplace',label:'In-place op',title:'Leave saved tensors alone',brief:'The gated MLP runs forward fine, but backward stops with "one of the variables needed for gradient computation has been modified by an inplace operation". Fix the layer, then launch a validation job.',file:'mlp.py',starter:`def gated(x, w1, w2):
    h = x @ w1
    a = torch.sigmoid(h)
    a.mul_(2)
    return a @ w2
`,tests:[['computes the gate from the hidden layer',/a = torch\.sigmoid\(h\)/],['doubles the gate without changing it in place',/^(?![\s\S]*mul_\()[\s\S]*a = a \* 2/],['projects the gated values',/return a @ w2/]],fault:'inplace_saved'},
  gradavg:{id:'gradavg',label:'Grad average',title:'Average gradients across ranks',brief:'A learning rate that is stable on one GPU diverges on eight, and every rank logs a gradient norm about eight times the single-GPU run. The gradient sync is hand-written. Fix it, then launch a validation job.',file:'sync.py',starter:`def sync_grads(model, world_size):
    for p in model.parameters():
        dist.all_reduce(p.grad, op=dist.ReduceOp.SUM)
`,tests:[['sums every gradient across ranks in place',/dist\.all_reduce\(p\.grad, op=dist\.ReduceOp\.SUM\)/],['divides by the number of ranks',/p\.grad \/= world_size/],['syncs every parameter',/for p in model\.parameters\(\):/]],fault:'grad_sum'},
  softdim:{id:'softdim',label:'Softmax axis',title:'Normalize each query over its keys',brief:'Attention trains, but the eval probe reports that each query\'s attention weights add up to anything from 0.2 to 4.1 instead of 1. Fix the softmax, then launch a validation job.',file:'attention.py',starter:`def attend(q, k, v):
    scores = q @ k.transpose(-2, -1) / math.sqrt(q.size(-1))
    weights = scores.softmax(dim=-2)
    return weights @ v
`,tests:[['scales the scores by the head size',/math\.sqrt\(q\.size\(-1\)\)/],['normalizes each query over its keys',/weights = (?:scores\.softmax\(dim=-1\)|torch\.softmax\(scores, dim=-1\))/],['mixes the values with the weights',/return weights @ v/]],fault:'softmax_dim'},
  tie:{id:'tie',label:'Weight tying',title:'Share the embedding with the output head',brief:'The config promises a tied output head, but the model reports 38.6 million more parameters than the spec, and the output head drifts away from the embedding as training runs. Fix the tie, then launch a validation job.',file:'model.py',starter:`def tie_weights(model):
    emb = model.tok_emb.weight
    model.lm_head.weight = nn.Parameter(emb.clone())
`,tests:[['reads the embedding matrix',/emb = model\.tok_emb\.weight/],['makes no copy of the embedding',/^(?![\s\S]*clone\()/],['shares the same parameter with the output head',/model\.lm_head\.weight = emb\s*(?:\n|$)/]],fault:'untied_head'},
  argmax:{id:'argmax',label:'Argmax axis',title:'Take each example\'s top class',brief:'Validation stops in the accuracy metric: "The size of tensor a (10) must match the size of tensor b (256) at non-singleton dimension 0". The logits are shaped (examples, classes). Fix the metric, then launch a validation job.',file:'metrics.py',starter:`def accuracy(logits, labels):
    preds = logits.argmax(dim=0)
    correct = (preds == labels).float()
    return correct.mean().item()
`,tests:[['picks the top class of each example',/preds = logits\.argmax\(dim=(?:-1|1)\)/],['compares predictions with labels',/correct = \(preds == labels\)\.float\(\)/],['averages over the batch',/return correct\.mean\(\)\.item\(\)/]],fault:'argmax_dim'},
  shard:{id:'shard',label:'Data sharding',title:'Give each rank its own slice',brief:'Eight ranks train together, but each one reports 1.2 million examples per epoch instead of 150,000, so an epoch takes eight times as long as planned. Fix the loader, then launch a validation job.',file:'data.py',starter:`def make_loader(dataset, rank, world_size):
    sampler = None
    return DataLoader(dataset, batch_size=32, sampler=sampler, shuffle=sampler is None)
`,tests:[['gives each rank its own slice',/sampler = DistributedSampler\(dataset(?:, num_replicas=world_size, rank=rank)?\)/],['leaves shuffling to the sampler',/shuffle=sampler is None/],['batches 32 examples per rank',/batch_size=32/]],fault:'no_sampler'},
  sftmask:{id:'sftmask',label:'Prompt masking',title:'Train only on the answer',brief:'After fine-tuning, the model carries on writing the user\'s question instead of answering it, and the loss on answer tokens never moves. Fix the labels, then launch a validation job.',file:'sft.py',starter:`def build_labels(input_ids, prompt_len):
    labels = input_ids.clone()
    labels[:, prompt_len:] = -100
    return labels
`,tests:[['copies the token ids',/labels = input_ids\.clone\(\)/],['ignores the prompt tokens',/labels\[:, :prompt_len\] = -100/],['returns the labels',/return labels/]],fault:'prompt_loss'},
  greedy:{id:'greedy',label:'Temperature 0',title:'Decode greedily at temperature 0',brief:'The eval harness sets temperature 0 so answers are repeatable, but the same prompt gives a different answer on every run. Fix the sampler, then launch a validation job.',file:'sample.py',starter:`def sample(logits, temperature):
    if temperature == 0: temperature = 1.0
    probs = (logits / temperature).softmax(dim=-1)
    return torch.multinomial(probs, 1)
`,tests:[['returns the top token at temperature 0',/if temperature == 0: return logits\.argmax\(dim=-1, keepdim=True\)/],['scales the logits by the temperature',/probs = \(logits \/ temperature\)\.softmax\(dim=-1\)/],['samples one token',/return torch\.multinomial\(probs, 1\)/]],fault:'temp_zero'},
  eos:{id:'eos',label:'Stop token',title:'Stop at the end of the answer',brief:'Every answer runs to the full 256 new tokens and keeps going past its end with a made-up next turn. Fix the stop check, then launch a validation job.',file:'generate.py',starter:`def generate(model, ids, tokenizer, max_new=256):
    for _ in range(max_new):
        next_id = model(ids)[:, -1].argmax(dim=-1, keepdim=True)
        ids = torch.cat([ids, next_id], dim=1)
        if next_id.item() == tokenizer.pad_token_id: break
    return ids
`,tests:[['takes the most likely next token',/next_id = model\(ids\)\[:, -1\]\.argmax\(dim=-1, keepdim=True\)/],['appends it to the sequence',/ids = torch\.cat\(\[ids, next_id\], dim=1\)/],['stops at the end-of-sequence token',/if next_id\.item\(\) == tokenizer\.eos_token_id: break/]],fault:'no_eos'},
  klpen:{id:'klpen',label:'KL penalty',title:'Keep the policy near the reference',brief:'During RL the KL to the reference model climbs every step, past 40 nats, and the answers turn into repeated phrases the reward model scores highly. Fix the shaped reward, then launch a validation job.',file:'rlhf.py',starter:`def shaped_reward(score, logp_policy, logp_ref, beta=0.05):
    kl = (logp_policy - logp_ref).sum(dim=-1)
    reward = score + beta * kl
    return reward
`,tests:[['measures the log-ratio to the reference',/kl = \(logp_policy - logp_ref\)\.sum\(dim=-1\)/],['subtracts the scaled KL from the score',/reward = score - beta \* kl/],['returns the shaped reward',/return reward/]],fault:'kl_sign'},
  ppl:{id:'ppl',label:'Perplexity',title:'Average before you exponentiate',brief:'Validation stops in the perplexity metric: "OverflowError: math range error". Fix the metric, then launch a validation job.',file:'eval.py',starter:`def perplexity(model, batches):
    total_nll, n_tokens = 0.0, 0
    for x, y in batches:
        total_nll += F.cross_entropy(model(x).flatten(0, 1), y.flatten(), reduction='sum').item()
        n_tokens += y.numel()
    return math.exp(total_nll)
`,tests:[['sums the token losses',/reduction='sum'\)\.item\(\)/],['counts the tokens',/n_tokens \+= y\.numel\(\)/],['exponentiates the mean loss per token',/return math\.exp\(total_nll \/ n_tokens\)/]],fault:'ppl_sum'},
  lnorm:{id:'lnorm',label:'Layer norm',title:'Normalize over the model width',brief:'Every forward pass stops in the first block: "RuntimeError: Given normalized_shape=[1024], expected input with shape [*, 1024], but got input of size[8, 1024, 768]". Fix the norm, then launch a validation job.',file:'model.py',starter:`class Block(nn.Module):
    def __init__(self, d_model, seq_len):
        super().__init__()
        self.ln = nn.LayerNorm(seq_len)
        self.mlp = MLP(d_model)
`,tests:[['normalizes over the model width',/self\.ln = nn\.LayerNorm\(d_model\)/],['keeps the MLP at the model width',/self\.mlp = MLP\(d_model\)/],['calls the parent constructor',/super\(\)\.__init__\(\)/]],fault:'ln_shape'},
  resid:{id:'resid',label:'Residual',title:'Add attention back onto the stream',brief:'The 48-layer model learns no faster than a tiny one: the loss sits at 7.9 after 2,000 steps, and the gradient reaching the embedding is about 1e-9. Fix the block, then launch a validation job.',file:'block.py',starter:`def block_forward(self, x):
    x = self.attn(self.ln1(x))
    x = x + self.mlp(self.ln2(x))
    return x
`,tests:[['adds attention onto the residual stream',/x = x \+ self\.attn\(self\.ln1\(x\)\)/],['adds the MLP onto the residual stream',/x = x \+ self\.mlp\(self\.ln2\(x\)\)/],['returns the stream',/return x/]],fault:'no_residual'},
  posemb:{id:'posemb',label:'Positions',title:'Look up positions, not token ids',brief:'Training stops on the first batch with "IndexError: index out of range in self" inside the position embedding, which has 1,024 rows. Fix the embedding, then launch a validation job.',file:'embed.py',starter:`def embed(self, ids):
    T = ids.size(1)
    pos = self.pos_emb(ids)
    return self.tok_emb(ids) + pos
`,tests:[['looks up one position per token',/pos = self\.pos_emb\(torch\.arange\(T, device=ids\.device\)\)/],['reads the sequence length',/T = ids\.size\(1\)/],['adds positions to the token embeddings',/return self\.tok_emb\(ids\) \+ pos/]],fault:'pos_ids'},
  topp:{id:'topp',label:'Top-p',title:'Keep the most likely tokens',brief:'With top-p 0.9 the answers are word salad, full of rare tokens and stray punctuation, while greedy answers to the same prompts read fine. Fix the filter, then launch a validation job.',file:'sample.py',starter:`def top_p_filter(probs, p=0.9):
    sorted_p, idx = probs.sort(dim=-1, descending=False)
    keep = sorted_p.cumsum(dim=-1) - sorted_p < p
    sorted_p = sorted_p * keep
    return torch.zeros_like(probs).scatter(-1, idx, sorted_p)
`,tests:[['sorts from most to least likely',/probs\.sort\(dim=-1, descending=True\)/],['keeps tokens until the mass reaches p',/keep = sorted_p\.cumsum\(dim=-1\) - sorted_p < p/],['puts the kept probabilities back in place',/scatter\(-1, idx, sorted_p\)/]],fault:'topp_order'},
  meanpool:{id:'meanpool',label:'Mean pooling',title:'Average over real tokens only',brief:'In the retrieval eval, short documents almost never reach the top 10 under dot-product scoring, and recall@10 is 0.62 against 0.81 for the reference model. Fix the pooling, then launch a validation job.',file:'pool.py',starter:`def mean_pool(hidden, mask):
    mask = mask.unsqueeze(-1).float()
    summed = (hidden * mask).sum(dim=1)
    return summed / hidden.size(1)
`,tests:[['zeroes out the padding',/summed = \(hidden \* mask\)\.sum\(dim=1\)/],['divides by the real token count',/return summed \/ mask\.sum\(dim=1\)\.clamp\(min=1(?:e-9)?\)/],['broadcasts the mask over the hidden size',/mask = mask\.unsqueeze\(-1\)\.float\(\)/]],fault:'pool_pad'},
  dpo:{id:'dpo',label:'DPO loss',title:'Push toward the chosen answer',brief:'After DPO the policy prefers the rejected answer on 71% of held-out preference pairs, up from 38% before training. Fix the loss, then launch a validation job.',file:'dpo.py',starter:`def dpo_loss(chosen_ratio, rejected_ratio, beta=0.1):
    margin = rejected_ratio - chosen_ratio
    return -F.logsigmoid(beta * margin).mean()
`,tests:[['prefers the chosen answer',/margin = chosen_ratio - rejected_ratio/],['scales the margin by beta',/-F\.logsigmoid\(beta \* margin\)\.mean\(\)/],['takes beta as an argument',/beta=0\.1\)/]],fault:'dpo_sign'},
  gqa:{id:'gqa',label:'KV heads',title:'Give each query group its own KV head',brief:'After converting a 32-head checkpoint to 8 key-value heads, validation perplexity jumps from 6.1 to 41, although every tensor shape checks out. Fix the expansion, then launch a validation job.',file:'attn.py',starter:`def expand_kv(k, n_rep):
    B, H_kv, T, D = k.shape
    k = k.repeat(1, n_rep, 1, 1)
    return k
`,tests:[['gives each query group its own KV head',/k = k\.repeat_interleave\(n_rep, dim=1\)/],['reads the KV head count',/B, H_kv, T, D = k\.shape/],['returns the expanded keys',/return k/]],fault:'gqa_repeat'},
  rmsnorm:{id:'rmsnorm',label:'RMS norm',title:'Divide by the root of the mean square',brief:'The loss turns NaN at step 300. A probe shows a token with RMS 4 leaves the norm at RMS 0.25, and one with RMS 0.01 leaves at 100. Fix the norm, then launch a validation job.',file:'norm.py',starter:`def rms_norm(x, weight, eps=1e-6):
    ms = x.pow(2).mean(dim=-1, keepdim=True)
    x = x / (ms + eps)
    return x * weight
`,tests:[['divides by the root mean square',/x = x \* torch\.rsqrt\(ms \+ eps\)/],['averages the squares over the width',/ms = x\.pow\(2\)\.mean\(dim=-1, keepdim=True\)/],['applies the learned scale',/return x \* weight/]],fault:'rms_sqrt'},
  swiglu:{id:'swiglu',label:'SwiGLU',title:'Gate the up projection',brief:'A converted checkpoint loads every weight without a warning, but its validation loss is 2.94 against 2.11 for the reference implementation. Fix the MLP, then launch a validation job.',file:'mlp.py',starter:`def forward(self, x):
    gate = F.silu(self.w1(x))
    h = gate + self.w3(x)
    return self.w2(h)
`,tests:[['multiplies the gate by the up projection',/h = gate \* self\.w3\(x\)/],['applies SiLU to the gate',/gate = F\.silu\(self\.w1\(x\)\)/],['projects back down',/return self\.w2\(h\)/]],fault:'glu_add'},
  temp:{id:'temp',label:'Temperature scale',title:'Divide the logits by the temperature',brief:'At temperature 0.7 answers ramble more than at 1.0, and at 0.1 they read like random tokens: the opposite of what the setting promises. Fix the sampler, then launch a validation job.',file:'sample.py',starter:`def sample(logits, temperature=0.7):
    logits = logits * temperature
    probs = F.softmax(logits, dim=-1)
    return torch.multinomial(probs, 1)
`,tests:[['divides the logits by the temperature',/logits = logits \/ temperature/],['turns logits into probabilities',/probs = F\.softmax\(logits, dim=-1\)/],['samples one token',/return torch\.multinomial\(probs, 1\)/]],fault:'temp_mul'},
  ppoclip:{id:'ppoclip',label:'PPO clip',title:'Take the pessimistic bound',brief:'Within 40 PPO updates the probability ratio on some tokens passes 30, the KL to the old policy explodes and the reward collapses. Fix the loss, then launch a validation job.',file:'ppo.py',starter:`def ppo_loss(ratio, adv, eps=0.2):
    unclipped = ratio * adv
    clipped = ratio.clamp(1 - eps, 1 + eps) * adv
    return -torch.max(unclipped, clipped).mean()
`,tests:[['takes the smaller of the two objectives',/return -torch\.min\(unclipped, clipped\)\.mean\(\)/],['clips the ratio to 1 ± eps',/clipped = ratio\.clamp\(1 - eps, 1 \+ eps\) \* adv/],['keeps the unclipped objective',/unclipped = ratio \* adv/]],fault:'ppo_max'},
  distill:{id:'distill',label:'Distillation',title:'Scale the soft loss by T squared',brief:'With temperature 4 the distillation term barely moves the student: its gradients are about a sixteenth the size of the hard-label loss\'s, and the student ends no closer to the teacher. Fix the loss, then launch a validation job.',file:'distill.py',starter:`def kd_loss(student_logits, teacher_logits, T=4.0):
    s = F.log_softmax(student_logits / T, dim=-1)
    t = F.softmax(teacher_logits / T, dim=-1)
    return F.kl_div(s, t, reduction='batchmean')
`,tests:[['scales the soft loss by T squared',/return F\.kl_div\(s, t, reduction='batchmean'\) \* (?:T \* T|T \*\* 2)/],['softens the student with log-probabilities',/s = F\.log_softmax\(student_logits \/ T, dim=-1\)/],['softens the teacher with probabilities',/t = F\.softmax\(teacher_logits \/ T, dim=-1\)/]],fault:'kd_t2'},
  rope:{id:'rope',label:'RoPE',title:'Rotate each pair, do not swap it',brief:'After switching to a hand-written rotary embedding, a converted checkpoint\'s perplexity goes from 6.2 to 57, and the attention score between two tokens changes when both move along the sequence by the same amount. Fix the rotation, then launch a validation job.',file:'rope.py',starter:`def apply_rope(q, cos, sin):
    q1, q2 = q.chunk(2, dim=-1)
    rotated = torch.cat((q2, q1), dim=-1)
    return q * cos + rotated * sin
`,tests:[['rotates each pair with the minus sign',/rotated = torch\.cat\(\(-q2, q1\), dim=-1\)/],['splits the features into two halves',/q1, q2 = q\.chunk\(2, dim=-1\)/],['combines the cosine and sine terms',/return q \* cos \+ rotated \* sin/]],fault:'rope_sign'},
  topk:{id:'topk',label:'Top-k',title:'Keep the k most likely tokens',brief:'With top-k 50, twenty samples of the same prompt come out word for word the same, exactly like greedy decoding. Fix the filter, then launch a validation job.',file:'sample.py',starter:`def top_k_filter(logits, k=50):
    v, _ = torch.topk(logits, k)
    logits[logits < v[..., [0]]] = float('-inf')
    return logits
`,tests:[['keeps every token at or above the kth logit',/logits\[logits < v\[\.\.\., \[-1\]\]\] = float\('-inf'\)/],['finds the k largest logits',/v, _ = torch\.topk\(logits, k\)/],['returns the filtered logits',/return logits/]],fault:'topk_first'},
  rmloss:{id:'rmloss',label:'Reward model',title:'Squash the margin through a log-sigmoid',brief:'Reward-model scores climb past 10,000 within 2,000 steps and the loss keeps falling, while accuracy on held-out preference pairs stalls at 61%. Fix the loss, then launch a validation job.',file:'rm.py',starter:`def reward_loss(r_chosen, r_rejected):
    margin = r_chosen - r_rejected
    loss = -margin.mean()
    return loss
`,tests:[['takes the log-sigmoid of the margin',/loss = -F\.logsigmoid\(margin\)\.mean\(\)/],['compares chosen with rejected',/margin = r_chosen - r_rejected/],['returns the loss',/return loss/]],fault:'rm_linear'},
  reppen:{id:'reppen',label:'Repetition penalty',title:'Push negative logits further down',brief:'With repetition penalty 1.3 some answers loop on the same rare tokens more often than with no penalty at all. Fix the penalty, then launch a validation job.',file:'sample.py',starter:`def penalize(logits, prev_ids, penalty=1.3):
    scores = logits.gather(-1, prev_ids)
    scores = scores / penalty
    return logits.scatter(-1, prev_ids, scores)
`,tests:[['lowers negative and positive logits alike',/scores = torch\.where\(scores < 0, scores \* penalty, scores \/ penalty\)/],['reads the logits of earlier tokens',/scores = logits\.gather\(-1, prev_ids\)/],['writes the penalized logits back',/return logits\.scatter\(-1, prev_ids, scores\)/]],fault:'rep_div'},
  initstd:{id:'initstd',label:'Init scale',title:'Start the weights small',brief:'A fresh model starts at loss 96 instead of about 10.8, the log of its 50,257-token vocabulary, and turns NaN by step 20. Fix the initialization, then launch a validation job.',file:'init.py',starter:`def init_weights(module):
    if isinstance(module, nn.Linear):
        nn.init.normal_(module.weight, mean=0.0, std=1.0)
        nn.init.zeros_(module.bias)
`,tests:[['draws the weights with standard deviation 0.02',/nn\.init\.normal_\(module\.weight, mean=0\.0, std=0\.02\)/],['initializes linear layers',/if isinstance\(module, nn\.Linear\):/],['starts the biases at zero',/nn\.init\.zeros_\(module\.bias\)/]],fault:'init_std'},
  adamv:{id:'adamv',label:'Adam second moment',title:'Average the squared gradient',brief:'Every run turns NaN on the first optimizer step, in exactly the parameters whose gradient was negative. Fix the update, then launch a validation job.',file:'adam.py',starter:`def adam_update(p, g, m, v, t, lr=3e-4, b1=0.9, b2=0.95, eps=1e-8):
    m = b1 * m + (1 - b1) * g
    v = b2 * v + (1 - b2) * g
    p = p - lr * (m / (1 - b1 ** t)) / ((v / (1 - b2 ** t)).sqrt() + eps)
    return p, m, v
`,tests:[['averages the squared gradient',/v = b2 \* v \+ \(1 - b2\) \* g \* g/],['keeps the running mean of the gradient',/m = b1 \* m \+ \(1 - b1\) \* g/],['corrects both moments for bias',/p = p - lr \* \(m \/ \(1 - b1 \*\* t\)\) \/ \(\(v \/ \(1 - b2 \*\* t\)\)\.sqrt\(\) \+ eps\)/]],fault:'adam_v'},
  lora:{id:'lora',label:'LoRA scale',title:'Scale the adapter by alpha over r',brief:'A rank-8 LoRA with alpha 16 barely moves: after three epochs it still answers like the base model on 97% of prompts, while the reference run reaches its target loss in one. Fix the scale, then launch a validation job.',file:'lora.py',starter:`def lora_forward(x, W, A, B, alpha=16, r=8):
    base = x @ W.T
    scale = r / alpha
    return base + scale * (x @ A.T @ B.T)
`,tests:[['scales the update by alpha over r',/scale = alpha \/ r/],['keeps the frozen base output',/base = x @ W\.T/],['adds the low-rank update',/return base \+ scale \* \(x @ A\.T @ B\.T\)/]],fault:'lora_scale'},
  softmax:{id:'softmax',label:'Stable softmax',title:'Subtract the row maximum',brief:'A hand-written softmax returns NaN for any row whose largest and smallest logits are more than about 88 apart, and long attention rows reach that within a few hundred steps. Fix the shift, then launch a validation job.',file:'softmax.py',starter:`def softmax(z):
    z = z - z.min(dim=-1, keepdim=True).values
    e = torch.exp(z)
    return e / e.sum(dim=-1, keepdim=True)
`,tests:[['subtracts the row maximum',/z = z - z\.max\(dim=-1, keepdim=True\)\.values/],['exponentiates the shifted logits',/e = torch\.exp\(z\)/],['normalizes each row to sum to one',/return e \/ e\.sum\(dim=-1, keepdim=True\)/]],fault:'softmax_min'},
  kvcat:{id:'kvcat',label:'KV cache append',title:'Grow the cache along the sequence',brief:'Generation crashes on the first decode step with "Sizes of tensors must match except in dimension 1", raised from the value cache. Both caches are laid out as (batch, heads, sequence, head_dim). Fix the append, then launch a validation job.',file:'kvcache.py',starter:`def append_kv(cache_k, cache_v, k, v):
    cache_k = torch.cat((cache_k, k), dim=2)
    cache_v = torch.cat((cache_v, v), dim=1)
    return cache_k, cache_v
`,tests:[['grows the value cache along the sequence',/cache_v = torch\.cat\(\(cache_v, v\), dim=2\)/],['grows the key cache along the sequence',/cache_k = torch\.cat\(\(cache_k, k\), dim=2\)/],['returns both caches',/return cache_k, cache_v/]],fault:'kv_dim'},
  int8:{id:'int8',label:'Int8 quantization',title:'Divide by the scale before rounding',brief:'After int8 weight quantization every weight comes back as 0 and perplexity jumps from 6.1 to 50,257, the size of the vocabulary. Fix the quantizer, then launch a validation job.',file:'quant.py',starter:`def quantize(w):
    scale = w.abs().max() / 127
    q = (w * scale).round().clamp(-127, 127)
    return q.to(torch.int8), scale
`,tests:[['divides by the scale before rounding',/q = \(w \/ scale\)\.round\(\)\.clamp\(-127, 127\)/],['maps the largest weight to 127',/scale = w\.abs\(\)\.max\(\) \/ 127/],['returns int8 values and the scale',/return q\.to\(torch\.int8\), scale/]],fault:'int8_mul'},
  infonce:{id:'infonce',label:'Contrastive loss',title:'Match each image with its own caption',brief:'Image-to-caption retrieval on held-out pairs stays at 0.4%, chance for a batch of 256, while the training loss falls. Every image embedding drifts toward whichever caption comes first in its batch. Fix the labels, then launch a validation job.',file:'clip.py',starter:`def contrastive_loss(img, txt, temp=0.07):
    logits = img @ txt.T / temp
    labels = torch.zeros(len(img), dtype=torch.long)
    return F.cross_entropy(logits, labels)
`,tests:[['matches image i with caption i',/labels = torch\.arange\(len\(img\)\)/],['scores every image against every caption',/logits = img @ txt\.T \/ temp/],['takes cross-entropy over the captions',/return F\.cross_entropy\(logits, labels\)/]],fault:'nce_zero'},
  grpo:{id:'grpo',label:'GRPO advantage',title:'Guard the group normalization',brief:'Training turns NaN at step 140, on the first batch where all eight samples for one prompt get the same reward. Fix the advantage, then launch a validation job.',file:'grpo.py',starter:`def group_advantages(rewards):
    mean = rewards.mean(dim=-1, keepdim=True)
    std = rewards.std(dim=-1, keepdim=True)
    return (rewards - mean) / std
`,tests:[['guards the division with a small epsilon',/return \(rewards - mean\) \/ \(std \+ 1e-4\)/],['takes the mean within each group',/mean = rewards\.mean\(dim=-1, keepdim=True\)/],['takes the spread within each group',/std = rewards\.std\(dim=-1, keepdim=True\)/]],fault:'grpo_eps'},
  dropscale:{id:'dropscale',label:'Inverted dropout',title:'Rescale the kept activations',brief:'A model trained with dropout 0.3 scores 2.9 validation loss in train mode but 4.6 in eval mode on the same batch, so turning dropout off makes it worse instead of better. Fix the dropout, then launch a validation job.',file:'dropout.py',starter:`def dropout(x, p=0.3, training=True):
    if not training:
        return x
    mask = (torch.rand_like(x) > p).float()
    return x * mask
`,tests:[['rescales the kept activations by 1 / (1 - p)',/return x \* mask \/ \(1 - p\)/],['keeps each activation with probability 1 - p',/mask = \(torch\.rand_like\(x\) > p\)\.float\(\)/],['passes inputs through unchanged in eval mode',/if not training:\n {8}return x/]],fault:'drop_scale'},
  labelsmooth:{id:'labelsmooth',label:'Label smoothing',title:'Spread eps over the other tokens',brief:'With label smoothing 0.1 over a 32,000-token vocabulary, the first logged loss is 33,190 and the model drifts toward predicting every token equally often. Fix the targets, then launch a validation job.',file:'smoothing.py',starter:`def smooth_targets(labels, V, eps=0.1):
    t = torch.full((len(labels), V), eps)
    t[torch.arange(len(labels)), labels] = 1 - eps
    return t
`,tests:[['spreads eps over the other V - 1 tokens',/t = torch\.full\(\(len\(labels\), V\), eps \/ \(V - 1\)\)/],['gives the true token 1 - eps',/t\[torch\.arange\(len\(labels\)\), labels\] = 1 - eps/],['returns the target rows',/return t/]],fault:'smooth_eps'},
  cosine:{id:'cosine',label:'Cosine decay',title:'Keep the cosine schedule above zero',brief:'Loss falls for the first half of a 100,000-step run, then climbs back above where it started. The logged learning rate turns negative at step 50,001. Fix the schedule, then launch a validation job.',file:'cosine.py',starter:`def lr_at(step, total, peak=3e-4, floor=0.0):
    t = min(step / total, 1.0)
    cos = math.cos(math.pi * t)
    return floor + (peak - floor) * cos
`,tests:[['maps the cosine into 0 to 1 with 0.5 * (1 + cos)',/return floor \+ \(peak - floor\) \* 0\.5 \* \(1 \+ cos\)/],['clamps progress at the end of training',/t = min\(step \/ total, 1\.0\)/],['takes the cosine of pi times progress',/cos = math\.cos\(math\.pi \* t\)/]],fault:'cos_neg'},
  beamlen:{id:'beamlen',label:'Beam length penalty',title:'Normalize the beam score by length',brief:'Beam search returns two- and three-word translations for sentences whose references run to twenty words, and BLEU drops from 27 to 4. Fix the score, then launch a validation job.',file:'beam.py',starter:`def beam_score(token_logprobs, alpha=0.6):
    total = sum(token_logprobs)
    length = len(token_logprobs)
    return total * length ** alpha
`,tests:[['divides by length ** alpha',/return total \/ length \*\* alpha/],['sums the token log-probabilities',/total = sum\(token_logprobs\)/],['counts the tokens in the beam',/length = len\(token_logprobs\)/]],fault:'beam_len'},
  packeos:{id:'packeos',label:'Document packing',title:'End every packed document',brief:'A model pretrained on packed documents never stops on its own: every completion runs to the 512-token limit and drifts from a recipe into a news story halfway through. Fix the packing, then launch a validation job.',file:'packing.py',starter:`def pack(docs, eos_id):
    ids = []
    for doc in docs:
        ids.extend(doc)
    return ids
`,tests:[['ends every document with eos',/ids\.extend\(doc \+ \[eos_id\]\)/],['walks every document',/for doc in docs:/],['returns one packed stream',/return ids/]],fault:'pack_eos'},
  mixw:{id:'mixw',label:'Mixture weights',title:'Normalize the data mixture',brief:'The data loader crashes on every rank at step 0 with "ValueError: probabilities do not sum to 1". The mixture is web 60, code 25, books 15. Fix the sampler, then launch a validation job.',file:'mixture.py',starter:`def sample_source(weights, rng):
    names = list(weights)
    p = [weights[n] for n in names]
    return rng.choice(names, p=p)
`,tests:[['divides each weight by the total',/p = \[weights\[n\] \/ sum\(weights\.values\(\)\) for n in names\]/],['lists every source',/names = list\(weights\)/],['samples a source with probabilities p',/return rng\.choice\(names, p=p\)/]],fault:'mix_norm'},
  passk:{id:'passk',label:'Pass@k',title:'Estimate pass@k without bias',brief:'Each coding problem gets 20 samples. On a problem with 2 passing samples the leaderboard reports pass@10 = 0.65, yet 76% of all ways to draw 10 of those 20 include a passing one. Fix the estimator, then launch a validation job.',file:'passk.py',starter:`def pass_at_k(n, c, k):
    if n - c < k:
        return 1.0
    return 1 - (1 - c / n) ** k
`,tests:[['uses the unbiased estimator 1 - C(n - c, k) / C(n, k)',/return 1 - comb\(n - c, k\) \/ comb\(n, k\)/],['returns 1 when every draw of k holds a pass',/if n - c < k:\n {8}return 1\.0/],['takes n samples, c correct and k',/def pass_at_k\(n, c, k\):/]],fault:'passk_bias'},
  adambias:{id:'adambias',label:'Adam bias correction',title:'Correct the first moment with b1 ** t',brief:'Loss falls on step 1 and then rises on every step after it. The optimizer log shows the update direction flipping at step 2. Fix the bias correction, then launch a validation job.',file:'adam.py',starter:`def adam_step(p, g, m, v, t, lr=1e-3, b1=0.9, b2=0.999, eps=1e-8):
    m = b1 * m + (1 - b1) * g
    v = b2 * v + (1 - b2) * g * g
    m_hat = m / (1 - b1 * t)
    v_hat = v / (1 - b2 ** t)
    return p - lr * m_hat / (v_hat ** 0.5 + eps), m, v
`,tests:[['corrects m with 1 - b1 ** t',/m_hat = m \/ \(1 - b1 \*\* t\)/],['corrects v with 1 - b2 ** t',/v_hat = v \/ \(1 - b2 \*\* t\)/],['updates both moments',/m = b1 \* m \+ \(1 - b1\) \* g\n {4}v = b2 \* v \+ \(1 - b2\) \* g \* g/]],fault:'adam_bias'},
  specdec:{id:'specdec',label:'Speculative decoding',title:'Accept draft tokens with p / q',brief:'With speculative decoding switched on, the 70B model starts answering like its 1B draft model: eval accuracy drops from 71% to 48%, although speculative decoding should leave outputs unchanged. Fix the acceptance test, then launch a validation job.',file:'speculative.py',starter:`def accept(token, p, q, u):
    ratio = q[token] / p[token]
    return u < min(1.0, ratio)
`,tests:[['accepts with probability p / q',/ratio = p\[token\] \/ q\[token\]/],['caps the acceptance chance at 1',/return u < min\(1\.0, ratio\)/],['takes target p, draft q and a uniform u',/def accept\(token, p, q, u\):/]],fault:'spec_ratio'},
  qfilter:{id:'qfilter',label:'Quality filter',title:'Keep the documents that score high',brief:'The quality classifier scores Wikipedia pages near 0.9 and spam near 0.1. After filtering, 80% of a sample of the kept web text is spam and keyword lists. Fix the filter, then launch a validation job.',file:'quality.py',starter:`def filter_docs(docs, score, threshold=0.5):
    keep = [d for d in docs if score(d) < threshold]
    return keep
`,tests:[['keeps documents scored at or above the threshold',/keep = \[d for d in docs if score\(d\) >= threshold\]/],['returns the kept documents',/return keep/],['takes the documents, a scorer and a threshold',/def filter_docs\(docs, score, threshold=0\.5\):/]],fault:'qf_flip'},
  gbatch:{id:'gbatch',label:'Global batch split',title:'Split the global batch across ranks',brief:'A run with a global batch of 512 sequences on 8 GPUs runs out of memory on every rank at the first step. Each GPU was sized to hold 64 sequences. Fix the split, then launch a validation job.',file:'batch.py',starter:`def per_rank_batch(global_batch, world_size):
    assert global_batch % world_size == 0
    return global_batch
`,tests:[['gives each rank global_batch // world_size',/return global_batch \/\/ world_size/],['checks the batch divides evenly',/assert global_batch % world_size == 0/],['takes the global batch and world size',/def per_rank_batch\(global_batch, world_size\):/]],fault:'gb_split'},
  bestofn:{id:'bestofn',label:'Best-of-n',title:'Keep the highest-reward sample',brief:'Best-of-16 answers win only 12% of head-to-head comparisons against single samples from the same policy, when picking the best of 16 should win most of them. Fix the selection, then launch a validation job.',file:'best_of_n.py',starter:`def best_of_n(prompt, policy, reward, n=16):
    samples = [policy(prompt) for _ in range(n)]
    return min(samples, key=lambda s: reward(prompt, s))
`,tests:[['keeps the highest-reward sample',/return max\(samples, key=lambda s: reward\(prompt, s\)\)/],['draws n samples',/samples = \[policy\(prompt\) for _ in range\(n\)\]/],['takes a policy, a reward model and n',/def best_of_n\(prompt, policy, reward, n=16\):/]],fault:'bon_min'},
  evalse:{id:'evalse',label:'Eval error bars',title:'Report the standard error, not the variance',brief:'Two model versions score 80.0% and 80.5% on a 1,000-question benchmark. The eval report gives a standard error of 0.00016 and calls the gap significant, but resampling the questions moves the score by more than a point. Fix the standard error, then launch a validation job.',file:'stderr.py',starter:`def accuracy_with_error(correct):
    n = len(correct)
    p = sum(correct) / n
    se = (p * (1 - p) / n)
    return p, se
`,tests:[['takes the square root of p(1 - p) / n',/se = \(p \* \(1 - p\) \/ n\) \*\* 0\.5/],['averages the correct answers',/p = sum\(correct\) \/ n/],['takes a list of 0 and 1 scores',/def accuracy_with_error\(correct\):/]],fault:'se_var'},
  ema:{id:'ema',label:'Weight EMA',title:'Keep decay of the average, not of the new weights',brief:'The team keeps an exponential moving average of the weights for evaluation, because it usually scores 1 to 2 points higher than the noisy raw weights. Here the EMA checkpoint jumps around exactly like the raw one. Fix the update, then launch a validation job.',file:'ema.py',starter:`def ema_update(ema, params, decay=0.999):
    for e, p in zip(ema, params):
        e.copy_((1 - decay) * e + decay * p)
    return ema
`,tests:[['keeps decay of the average and adds 1 - decay of the weights',/e\.copy_\(decay \* e \+ \(1 - decay\) \* p\)/],['updates every parameter pair',/for e, p in zip\(ema, params\):/],['takes the average, the weights and a decay',/def ema_update\(ema, params, decay=0\.999\):/]],fault:'ema_swap'},
  lrscale:{id:'lrscale',label:'LR scaling',title:'Scale the learning rate with the global batch',brief:'A recipe tuned at a learning rate of 0.1 for 256 images moves to 256 GPUs with 32 images each. Training reaches only 71% accuracy where the 256-image run reached 76%, and the logged learning rate is 0.0125. Fix the scaling, then launch a validation job.',file:'lr_scale.py',starter:`def scaled_lr(base_lr, per_rank_batch, world_size, base_batch=256):
    global_batch = per_rank_batch * world_size
    return base_lr * per_rank_batch / base_batch
`,tests:[['scales by the global batch over the reference batch',/return base_lr \* global_batch \/ base_batch/],['counts the global batch over all ranks',/global_batch = per_rank_batch \* world_size/],['takes the per-rank batch and the world size',/def scaled_lr\(base_lr, per_rank_batch, world_size, base_batch=256\):/]],fault:'lr_rank'},
  gae:{id:'gae',label:'GAE',title:'Compute advantages from the last token back',brief:'In RLHF with PPO the only reward arrives at the last token, from the reward model. The advantages credit that reward to the last token alone, while earlier tokens get credit from no later reward at all. Fix the loop, then launch a validation job.',file:'gae.py',starter:`def gae(rewards, values, gamma=0.99, lam=0.95):
    adv, last = [0.0] * len(rewards), 0.0
    for t in range(len(rewards)):
        delta = rewards[t] + gamma * values[t + 1] - values[t]
        last = delta + gamma * lam * last
        adv[t] = last
    return adv
`,tests:[['walks the steps backward from the end',/for t in reversed\(range\(len\(rewards\)\)\):/],['builds each advantage from the next one',/last = delta \+ gamma \* lam \* last/],['takes rewards, values, gamma and lambda',/def gae\(rewards, values, gamma=0\.99, lam=0\.95\):/]],fault:'gae_fwd'},
  zloss:{id:'zloss',label:'Z-loss',title:'Penalize log Z squared',brief:'A 1B pretraining run adds the PaLM z-loss to keep the softmax normalizer near 1. The log shows log Z sliding from 0 to -38 over 20,000 steps, and the bf16 logits start to lose precision. Fix the auxiliary loss, then launch a validation job.',file:'z_loss.py',starter:`def loss_with_z(logits, targets, z_coef=1e-4):
    ce = F.cross_entropy(logits, targets)
    log_z = torch.logsumexp(logits, dim=-1)
    return ce + z_coef * log_z.mean()
`,tests:[['adds z_coef times the mean of log Z squared',/return ce \+ z_coef \* \(log_z \*\* 2\)\.mean\(\)/],['takes log Z over the vocabulary',/log_z = torch\.logsumexp\(logits, dim=-1\)/],['keeps the cross-entropy term',/ce = F\.cross_entropy\(logits, targets\)/]],fault:'z_linear'},
  softcap:{id:'softcap',label:'Soft-capping',title:'Divide by the cap inside tanh',brief:'Gemma-style soft-capping should keep the final logits inside ±30 while leaving ordinary logits almost unchanged. After the change, any logit above about 3 comes out near 30, so thousands of tokens tie at the top and loss stalls near 11. Fix the cap, then launch a validation job.',file:'softcap.py',starter:`def soft_cap(logits, cap=30.0):
    return cap * torch.tanh(logits)
`,tests:[['divides by the cap inside tanh and multiplies outside',/return cap \* torch\.tanh\(logits \/ cap\)/],['defaults to a cap of 30',/def soft_cap\(logits, cap=30\.0\):/],['uses tanh for a smooth cap',/torch\.tanh\(/]],fault:'cap_sat'},
  ece:{id:'ece',label:'Calibration error',title:'Weight each bin by its share of samples',brief:'A model says 90% confident on almost every answer and is right 72% of the time. The calibration report gives an expected calibration error of 1.8, which is impossible for a quantity that lives between 0 and 1. Fix the metric, then launch a validation job.',file:'ece.py',starter:`def ece(confs, correct, n_bins=10):
    bins = [[] for _ in range(n_bins)]
    for c, y in zip(confs, correct):
        bins[min(int(c * n_bins), n_bins - 1)].append((c, y))
    total = 0.0
    for b in bins:
        if b:
            acc = sum(y for _, y in b) / len(b)
            conf = sum(c for c, _ in b) / len(b)
            total += abs(acc - conf)
    return total
`,tests:[['weights each bin by its share of the samples',/total \+= len\(b\) \/ len\(confs\) \* abs\(acc - conf\)/],['compares accuracy with mean confidence in each bin',/conf = sum\(c for c, _ in b\) \/ len\(b\)/],['puts confidence 1.0 in the last bin',/min\(int\(c \* n_bins\), n_bins - 1\)/]],fault:'ece_unw'},
  bleubp:{id:'bleubp',label:'BLEU brevity',title:'Penalize short translations, not reward them',brief:'A translation model learns to stop halfway through every sentence, and its BLEU goes up. The brevity penalty for an output half the reference length reads 1.65. Fix the penalty, then launch a validation job.',file:'bleu.py',starter:`def brevity_penalty(cand_len, ref_len):
    if cand_len > ref_len:
        return 1.0
    return math.exp(1 - cand_len / ref_len)
`,tests:[['uses exp(1 - r / c) for short candidates',/return math\.exp\(1 - ref_len \/ cand_len\)/],['adds no penalty when the candidate is longer',/if cand_len > ref_len:\n        return 1\.0/],['takes the candidate and reference lengths',/def brevity_penalty\(cand_len, ref_len\):/]],fault:'bp_inv'},
  auxlb:{id:'auxlb',label:'MoE balance loss',title:'Scale the balance loss by the number of experts',brief:'A 64-expert MoE run adds the Switch Transformer load-balancing loss, yet three experts take 71% of the tokens and the balance term reads 0.00016. Fix the loss, then launch a validation job.',file:'balance_loss.py',starter:`def load_balance_loss(router_probs, expert_idx, n_experts, alpha=0.01):
    f = torch.bincount(expert_idx, minlength=n_experts).float() / expert_idx.numel()
    p = router_probs.mean(dim=0)
    return alpha * (f * p).sum()
`,tests:[['scales by the number of experts',/return alpha \* n_experts \* \(f \* p\)\.sum\(\)/],['averages the router probabilities over tokens',/p = router_probs\.mean\(dim=0\)/],['counts the share of tokens sent to each expert',/f = torch\.bincount\(expert_idx, minlength=n_experts\)\.float\(\) \/ expert_idx\.numel\(\)/]],fault:'lb_noN'},
  tpsplit:{id:'tpsplit',label:'Tensor parallel',title:'Split a column-parallel weight by output rows',brief:'An MLP up-projection moves to 8-way tensor parallelism. The first forward pass fails on every rank: mat1 and mat2 shapes cannot be multiplied (8x4096 and 512x16384). Fix the sharding, then launch a validation job.',file:'tp_shard.py',starter:`def column_shard(weight, rank, world_size):
    out_features, in_features = weight.shape
    shards = weight.chunk(world_size, dim=1)
    return shards[rank]
`,tests:[['splits the output features across ranks',/shards = weight\.chunk\(world_size(, dim=0)?\)/],['returns the shard for this rank',/return shards\[rank\]/],['takes the rank and the world size',/def column_shard\(weight, rank, world_size\):/]],fault:'tp_dim'},
  rloo:{id:'rloo',label:'RLOO baseline',title:'Leave each sample out of its own baseline',brief:'RLOO samples k = 4 answers per prompt and uses the mean reward of the other three as each one’s baseline. When all four answers score 1.0, every advantage reads 0.25 instead of 0, so the policy keeps pushing on prompts it has already solved. Fix the baseline, then launch a validation job.',file:'rloo.py',starter:`def rloo_advantages(rewards):
    k = len(rewards)
    total = sum(rewards)
    return [r - (total - r) / k for r in rewards]
`,tests:[['divides the other rewards by k - 1',/\(total - r\) \/ \(k - 1\)/],['leaves each reward out of its own baseline',/total - r/],['takes the k rewards of one prompt',/def rloo_advantages\(rewards\):/]],fault:'rloo_k'},
  adamw:{id:'adamw',label:'AdamW decay',title:'Decouple weight decay from the gradient',brief:'The run is meant to use AdamW, but weights with a large gradient history barely shrink and the model generalizes like plain Adam with L2. Fix the decay, then launch a validation job.',file:'adamw.py',starter:`def adamw_step(p, g, m, v, t, lr=1e-3, wd=0.1, b1=0.9, b2=0.95, eps=1e-8):
    g = g + wd * p
    m = b1 * m + (1 - b1) * g
    v = b2 * v + (1 - b2) * g * g
    m_hat, v_hat = m / (1 - b1 ** t), v / (1 - b2 ** t)
    return p - lr * m_hat / (v_hat ** 0.5 + eps), m, v
`,tests:[['decays the weights directly, scaled by lr',/p = p \* \(1 - lr \* wd\)/],['keeps the decay out of the moments',/m = b1 \* m \+ \(1 - b1\) \* g/],['corrects both moments for bias',/m \/ \(1 - b1 \*\* t\), v \/ \(1 - b2 \*\* t\)/]],fault:'adamw_l2'},
  flops:{id:'flops',label:'Training FLOPs',title:'Count the backward pass in training compute',brief:'A 7B model is planned on 1.4T tokens. The compute plan books 1.96e22 FLOPs, and the cluster is reserved for a third of the time the run needs. Fix the estimate, then launch a validation job.',file:'flops.py',starter:`def training_flops(n_params, n_tokens):
    flops_per_token = 2 * n_params
    return flops_per_token * n_tokens
`,tests:[['counts forward and backward as 6N per token',/flops_per_token = 6 \* n_params/],['multiplies by the number of training tokens',/return flops_per_token \* n_tokens/],['takes parameters and tokens',/def training_flops\(n_params, n_tokens\):/]],fault:'flops_fwd'},
  chinopt:{id:'chinopt',label:'Compute-optimal size',title:'Split a compute budget the Chinchilla way',brief:'The lab has a 5.76e23 FLOP budget, about what Chinchilla used. The planner proposes a 310B-parameter model on 6.2T tokens, a run that needs twenty times the budget. Fix the sizing, then launch a validation job.',file:'scaling.py',starter:`def chinchilla_optimal(compute):
    n_params = math.sqrt(compute / 6)
    n_tokens = 20 * n_params
    return n_params, n_tokens
`,tests:[['solves C = 6ND with D = 20N',/n_params = math\.sqrt\(compute \/ 120\)/],['trains on about 20 tokens per parameter',/n_tokens = 20 \* n_params/],['returns parameters and tokens',/return n_params, n_tokens/]],fault:'chin_6'},
  mfu:{id:'mfu',label:'MFU',title:'Divide by the peak of every GPU',brief:'A 64-GPU H100 run trains a 7B model at about 690,000 tokens a second, and the dashboard reports 2,900% model FLOPs utilization. Fix the metric, then launch a validation job.',file:'mfu.py',starter:`def mfu(tokens_per_sec, n_params, n_gpus, peak_flops):
    achieved = 6 * n_params * tokens_per_sec
    return achieved / peak_flops
`,tests:[['divides by the peak of all GPUs together',/return achieved \/ \((n_gpus \* peak_flops|peak_flops \* n_gpus)\)/],['counts 6N FLOPs per trained token',/achieved = 6 \* n_params \* tokens_per_sec/],['takes the GPU count and per-GPU peak',/def mfu\(tokens_per_sec, n_params, n_gpus, peak_flops\):/]],fault:'mfu_1gpu'},
  pipebub:{id:'pipebub',label:'Pipeline bubble',title:'Measure the bubble against the whole step',brief:'An 8-stage pipeline runs 4 microbatches per step. The planner says the GPUs sit idle 175% of the time and rejects every schedule with fewer than 8 microbatches. Fix the bubble estimate, then launch a validation job.',file:'pipeline.py',starter:`def bubble_fraction(n_stages, n_microbatches):
    return (n_stages - 1) / n_microbatches
`,tests:[['divides by the m + p - 1 slots of a step',/return \(n_stages - 1\) \/ \((n_microbatches \+ n_stages - 1|n_stages - 1 \+ n_microbatches|n_stages \+ n_microbatches - 1)\)/],['counts p - 1 idle slots',/return \(n_stages - 1\) \//],['takes stages and microbatches',/def bubble_fraction\(n_stages, n_microbatches\):/]],fault:'bubble_m'},
  zero3:{id:'zero3',label:'ZeRO-3 memory',title:'Shard the weights and gradients too',brief:'A 70B model moves to ZeRO stage 3 on 64 GPUs. The memory planner says each GPU needs 293 GB and rejects the 80 GB H100s. Fix the estimate, then launch a validation job.',file:'zero_memory.py',starter:`def zero3_bytes_per_gpu(n_params, world_size):
    weights_and_grads = 4 * n_params
    optimizer_states = 12 * n_params / world_size
    return weights_and_grads + optimizer_states
`,tests:[['shards bf16 weights and gradients across ranks',/weights_and_grads = 4 \* n_params \/ world_size/],['shards the fp32 optimizer states',/optimizer_states = 12 \* n_params \/ world_size/],['adds the two parts',/return weights_and_grads \+ optimizer_states/]],fault:'zero_stage1'},
  majvote:{id:'majvote',label:'Self-consistency',title:'Vote for the most common answer',brief:'A math eval samples 40 reasoning paths per problem and keeps the majority answer. Accuracy with 40 samples is lower than with one, and on one problem it picks "9" over 31 votes for "12". Fix the vote, then launch a validation job.',file:'vote.py',starter:`def self_consistency(samples):
    answers = [extract_answer(s) for s in samples]
    return max(answers)
`,tests:[['returns the most common answer',/return (Counter\(answers\)\.most_common\(1\)\[0\]\[0\]|max\(set\(answers\), key=answers\.count\))/],['extracts an answer from each sample',/answers = \[extract_answer\(s\) for s in samples\]/],['takes the sampled reasoning paths',/def self_consistency\(samples\):/]],fault:'vote_max'},
  gnorm:{id:'gnorm',label:'Global grad norm',title:'Combine tensor norms as a root sum of squares',brief:'A model with 300 weight tensors clips to a global grad norm of 1.0. The logged norm sits near 40 even on calm steps, so every update is shrunk about 17 times more than clipping should. Fix the norm, then launch a validation job.',file:'grad_norm.py',starter:`def global_grad_norm(params):
    norms = [p.grad.norm() for p in params if p.grad is not None]
    return sum(norms)
`,tests:[['takes the root of the summed squares',/return (torch\.sqrt\(sum\(n \*\* 2 for n in norms\)\)|torch\.norm\(torch\.stack\(norms\)\)|torch\.stack\(norms\)\.norm\(\))/],['takes the norm of each gradient',/norms = \[p\.grad\.norm\(\) for p in params if p\.grad is not None\]/],['takes the parameters',/def global_grad_norm\(params\):/]],fault:'gnorm_sum'},
  kvmem:{id:'kvmem',label:'KV cache memory',title:'Count both keys and values in the cache',brief:'A 70B model with 80 layers and 8 KV heads of size 128 serves 32 requests of 8,192 tokens in bf16. The capacity planner books 43 GB of KV cache per replica, and the servers run out of memory under load. Fix the estimate, then launch a validation job.',file:'kv_memory.py',starter:`def kv_cache_bytes(n_layers, n_kv_heads, head_dim, seq_len, batch, bytes_per=2):
    per_token = n_layers * n_kv_heads * head_dim * bytes_per
    return per_token * seq_len * batch
`,tests:[['stores a key and a value in every layer',/per_token = 2 \* n_layers \* n_kv_heads \* head_dim \* bytes_per/],['scales with tokens and requests',/return per_token \* seq_len \* batch/],['takes the model shape and the load',/def kv_cache_bytes\(n_layers, n_kv_heads, head_dim, seq_len, batch, bytes_per=2\):/]],fault:'kv_noV'},
  roofline:{id:'roofline',label:'Arithmetic intensity',title:'Divide FLOPs by the bytes they move',brief:'The kernel planner labels each matmul memory-bound or compute-bound on an H100. It scores a 4096 × 4096 × 4096 matmul at 0.0007 FLOPs per byte and calls it memory-bound, while the profiler shows it running near peak compute. Fix the intensity, then launch a validation job.',file:'roofline.py',starter:`def matmul_intensity(m, n, k, bytes_per=2):
    flops = 2 * m * n * k
    bytes_moved = bytes_per * (m * k + k * n + m * n)
    return bytes_moved / flops
`,tests:[['divides FLOPs by the bytes moved',/return flops \/ bytes_moved/],['counts 2mnk FLOPs',/flops = 2 \* m \* n \* k/],['takes the matrix shape',/def matmul_intensity\(m, n, k, bytes_per=2\):/]],fault:'ai_inv'},
  onlinesm:{id:'onlinesm',label:'Online softmax',title:'Rescale the running sum when the max moves',brief:'A fused attention kernel computes softmax in one pass over the keys, keeping a running max and a running sum. On a row whose scores rise from 0 to 10, the sum comes out about 7 times too large, and the attention weights add up to 0.14. Fix the update, then launch a validation job.',file:'online_softmax.py',starter:`def online_softmax_step(m, l, x):
    m_new = max(m, x)
    l_new = l + math.exp(x - m_new)
    return m_new, l_new
`,tests:[['rescales the old sum to the new max',/l_new = l \* math\.exp\(m - m_new\) \+ math\.exp\(x - m_new\)/],['tracks the running max',/m_new = max\(m, x\)/],['takes the running state and one score',/def online_softmax_step\(m, l, x\):/]],fault:'osm_scale'},
  swa:{id:'swa',label:'Sliding window',title:'Keep the window causal',brief:'A model moves to 4,096-token sliding-window attention. After the change its training loss drops to 0.02 while held-out loss climbs to 7.3. Fix the mask, then launch a validation job.',file:'window_mask.py',starter:`def sliding_window_mask(T, window):
    i = torch.arange(T)[:, None]
    j = torch.arange(T)[None, :]
    return (i - j).abs() < window
`,tests:[['lets each query see only earlier tokens in its window',/return (\(j <= i\) & \(i - j < window\)|\(i - j < window\) & \(j <= i\))/],['limits each query to the last window tokens',/i - j < window/],['takes the length and the window',/def sliding_window_mask\(T, window\):/]],fault:'swa_future'},
  bpb:{id:'bpb',label:'Bits per byte',title:'Measure loss per byte of text',brief:'Two tokenizers are compared on the same 1 GB of text. The one with the larger vocabulary needs 30% fewer tokens and looks 43% worse on bits per byte, although both models predict the text equally well. Fix the metric, then launch a validation job.',file:'bpb.py',starter:`def bits_per_byte(total_nll_nats, n_tokens, n_bytes):
    return total_nll_nats / (n_tokens * math.log(2))
`,tests:[['divides by the bytes of text',/return total_nll_nats \/ \(n_bytes \* math\.log\(2\)\)/],['converts nats to bits with ln 2',/math\.log\(2\)/],['takes the loss, tokens and bytes',/def bits_per_byte\(total_nll_nats, n_tokens, n_bytes\):/]],fault:'bpb_tok'},
  moecap:{id:'moecap',label:'Expert capacity',title:'Give every routed copy a slot',brief:'A top-2 mixture-of-experts layer routes 8,192 tokens to 64 experts with a capacity factor of 1.25. Each expert gets 160 slots, and about 38% of routed tokens are dropped even when routing is perfectly balanced. Fix the capacity, then launch a validation job.',file:'capacity.py',starter:`def expert_capacity(n_tokens, n_experts, top_k, capacity_factor):
    return math.ceil(capacity_factor * n_tokens / n_experts)
`,tests:[['counts top_k assignments for each token',/return math\.ceil\(capacity_factor \* (n_tokens \* top_k|top_k \* n_tokens) \/ n_experts\)/],['shares the slots among the experts',/\/ n_experts\)/],['takes tokens, experts, top_k and the factor',/def expert_capacity\(n_tokens, n_experts, top_k, capacity_factor\):/]],fault:'cap_k'},
  klest:{id:'klest',label:'KL estimator',title:'Estimate KL so it can never go negative',brief:'The RL trainer logs the KL divergence from the policy to its reference model. After 300 steps it reads -0.8 nats, so the KL penalty now pays the policy to drift further. Fix the estimate, then launch a validation job.',file:'kl_estimate.py',starter:`def kl_estimate(logp_policy, logp_ref):
    log_ratio = logp_ref - logp_policy
    return log_ratio.mean()
`,tests:[['uses (r - 1) - log r for each sample',/return (\(log_ratio\.exp\(\) - 1 - log_ratio\)|\(torch\.exp\(log_ratio\) - 1 - log_ratio\))\.mean\(\)/],['takes log r = log p_ref - log p_policy',/log_ratio = logp_ref - logp_policy/],['takes both log-probabilities',/def kl_estimate\(logp_policy, logp_ref\):/]],fault:'kl_k1sign'},
  warmup:{id:'warmup',label:'LR warmup',title:'Ramp the learning rate up smoothly',brief:'A 2,000-step linear warmup to 3e-4 was added to stop early loss spikes. The learning-rate log reads 0 for the first 1,999 steps and then jumps straight to 3e-4, and the spike is back. Fix the warmup, then launch a validation job.',file:'warmup.py',starter:`def warmup_lr(step, warmup_steps, peak_lr):
    scale = min(1, step // warmup_steps)
    return peak_lr * scale
`,tests:[['ramps up with true division',/scale = min\(1, step \/ warmup_steps\)/],['scales the peak rate',/return peak_lr \* scale/],['takes the step, warmup length and peak',/def warmup_lr\(step, warmup_steps, peak_lr\):/]],fault:'warm_int'},
  tokmean:{id:'tokmean',label:'Per-token loss',title:'Average the loss over tokens, not batches',brief:'Held-out loss is computed over 400 batches holding between 900 and 64,000 real tokens each. The reported loss moves by 0.15 when only the batch size changes, because a batch of short documents counts as much as a batch of long ones. Fix the average, then launch a validation job.',file:'eval_loss.py',starter:`def eval_loss(batches):
    return sum(s / n for s, n in batches) / len(batches)
`,tests:[['divides the total loss by the total tokens',/return sum\(s for s, n in batches\) \/ sum\(n for s, n in batches\)/],['returns one average',/return sum\(/],['takes (loss sum, tokens) pairs',/def eval_loss\(batches\):/]],fault:'tok_batchmean'},
  elo:{id:'elo',label:'Arena Elo',title:'Expect the stronger model to win',brief:'The model leaderboard predicts head-to-head win rates from Elo ratings. It gives a model rated 1,300 a 24% chance against one rated 1,100, and ratings drift the wrong way after every battle. Fix the expected score, then launch a validation job.',file:'elo.py',starter:`def expected_win(r_a, r_b):
    return 1 / (1 + 10 ** ((r_a - r_b) / 400))
`,tests:[['puts the opponent’s rating first in the exponent',/return 1 \/ \(1 \+ 10 \*\* \(\(r_b - r_a\) \/ 400\)\)/],['uses the 400-point Elo scale',/\/ 400\)\)/],['takes both ratings',/def expected_win\(r_a, r_b\):/]],fault:'elo_sign'},
  recallk:{id:'recallk',label:'Recall@k',title:'Divide by the relevant documents',brief:'A RAG retriever is tuned on recall@10. Questions with 2 relevant passages can never score above 0.2, even when both are found, and raising k always lowers the score. Fix the metric, then launch a validation job.',file:'retrieval_metrics.py',starter:`def recall_at_k(retrieved, relevant, k):
    hits = len(set(retrieved[:k]) & set(relevant))
    return hits / k
`,tests:[['divides by the number of relevant documents',/return hits \/ len\(relevant\)/],['counts relevant documents in the top k',/hits = len\(set\(retrieved\[:k\]\) & set\(relevant\)\)/],['takes the ranking, the relevant set and k',/def recall_at_k\(retrieved, relevant, k\):/]],fault:'recall_k'},
  mrr:{id:'mrr',label:'Reciprocal rank',title:'Count ranks from 1',brief:'The search eval averages reciprocal rank over 5,000 queries. It crashes with ZeroDivisionError whenever the first result is correct, and when it does run, a hit at position 2 scores a full 1.0. Fix the rank, then launch a validation job.',file:'mrr.py',starter:`def reciprocal_rank(hits):
    for i, hit in enumerate(hits):
        if hit:
            return 1 / i
    return 0.0
`,tests:[['counts ranks from 1',/return 1 \/ \(i \+ 1\)/],['stops at the first relevant result',/if hit:/],['takes the ranked hit flags',/def reciprocal_rank\(hits\):/]],fault:'rr_zero'},
  gumbel:{id:'gumbel',label:'Gumbel-max',title:'Use Gumbel noise, not exponential noise',brief:'Sampling switched to the Gumbel-max trick to skip the softmax. A token with probability 0.6 is now picked 69% of the time and one with 0.1 only 7%, so samples are less varied than the model’s probabilities. Fix the noise, then launch a validation job.',file:'gumbel.py',starter:`def gumbel_sample(logits):
    u = torch.rand_like(logits)
    g = -torch.log(u)
    return torch.argmax(logits + g, dim=-1)
`,tests:[['adds Gumbel noise, -log(-log u)',/g = -torch\.log\(-torch\.log\(u\)\)/],['draws uniform noise',/u = torch\.rand_like\(logits\)/],['takes the logits',/def gumbel_sample\(logits\):/]],fault:'gumbel_exp'},
  logsm:{id:'logsm',label:'Log-softmax',title:'Take log-probabilities in one stable step',brief:'The DPO trainer collects per-token log-probabilities of the chosen answers. About 1 token in 2,000 comes back as -inf in fp32, and the loss turns NaN the first time one lands in a batch. Fix the log-probabilities, then launch a validation job.',file:'logprobs.py',starter:`def token_logprobs(logits, targets):
    logp = torch.log(torch.softmax(logits, dim=-1))
    return logp.gather(-1, targets.unsqueeze(-1)).squeeze(-1)
`,tests:[['computes log-softmax in one step',/logp = (torch|F)\.log_softmax\(logits, dim=-1\)/],['gathers the target token',/logp\.gather\(-1, targets\.unsqueeze\(-1\)\)/],['takes logits and targets',/def token_logprobs\(logits, targets\):/]],fault:'log_of_softmax'},
  jaccard:{id:'jaccard',label:'Jaccard dedup',title:'Divide shared shingles by the union',brief:'Near-duplicate filtering drops any document pair whose shingle sets have Jaccard similarity above 0.8. A short boilerplate page scores 1.0 against every long article that quotes it, and 40,312 real articles were dropped. Fix the similarity, then launch a validation job.',file:'dedup.py',starter:`def jaccard(a, b):
    a, b = set(a), set(b)
    return len(a & b) / len(a)
`,tests:[['divides by the union',/return len\(a & b\) \/ len\(a \| b\)/],['compares shingle sets',/a, b = set\(a\), set\(b\)/],['takes two shingle lists',/def jaccard\(a, b\):/]],fault:'jac_contain'},
  posinterp:{id:'posinterp',label:'Position interpolation',title:'Squeeze long positions into the trained range',brief:'A model trained on 4,096-token contexts is extended to 16,384 with position interpolation before a short fine-tune. Perplexity explodes past token 4,096, and the logged positions reach 65,536, 16 times the trained range. Fix the scaling, then launch a validation job.',file:'rope_scaling.py',starter:`def scaled_positions(seq_len, train_len):
    scale = seq_len / train_len
    positions = torch.arange(seq_len).float()
    return positions * scale
`,tests:[['divides positions by the scale',/return positions \/ scale/],['scales by target over trained length',/scale = seq_len \/ train_len/],['takes the new and trained lengths',/def scaled_positions\(seq_len, train_len\):/]],fault:'pi_mul'},
  workerseed:{id:'workerseed',label:'Worker seeds',title:'Give every data worker its own seed',brief:'Image crops are drawn in 8 DataLoader workers. An audit finds all 8 workers drawing the identical sequence of crop offsets, so each batch repeats the same 8 augmentations. Fix the worker seeding, then launch a validation job.',file:'loader.py',starter:`def worker_init_fn(worker_id, base_seed):
    seed = base_seed
    np.random.seed(seed)
    random.seed(seed)
`,tests:[['adds the worker id to the seed',/seed = base_seed \+ worker_id/],['seeds NumPy',/np\.random\.seed\(seed\)/],['takes the worker id and base seed',/def worker_init_fn\(worker_id, base_seed\):/]],fault:'seed_same'},
  exactmatch:{id:'exactmatch',label:'Exact match',title:'Normalize answers before comparing',brief:'A question-answering eval scores exact match. “The Eiffel Tower.” scores 0 against “Eiffel Tower”, and accuracy reads 41% where human graders find 78%. The file already imports a normalize() helper that lowercases and drops punctuation and articles. Fix the comparison, then launch a validation job.',file:'em.py',starter:`from squad_utils import normalize
def exact_match(pred, gold):
    return float(pred == gold)
`,tests:[['normalizes both answers',/return float\(normalize\(pred\) == normalize\(gold\)\)/],['returns a float score',/return float\(/],['takes the prediction and gold answer',/def exact_match\(pred, gold\):/]],fault:'em_raw'},
  tokf1:{id:'tokf1',label:'Token F1',title:'Divide precision by the predicted tokens',brief:'Token F1 is meant to punish long, padded answers. A 60-word answer that contains the 3-word gold answer scores F1 = 1.0, the same as the exact answer. Fix the metric, then launch a validation job.',file:'f1.py',starter:`def token_f1(pred_toks, gold_toks):
    common = sum((Counter(pred_toks) & Counter(gold_toks)).values())
    if common == 0:
        return 0.0
    precision = common / len(gold_toks)
    recall = common / len(gold_toks)
    return 2 * precision * recall / (precision + recall)
`,tests:[['precision divides by the predicted tokens',/precision = common \/ len\(pred_toks\)/],['recall divides by the gold tokens',/recall = common \/ len\(gold_toks\)/],['takes predicted and gold tokens',/def token_f1\(pred_toks, gold_toks\):/]],fault:'f1_prec'},
  cossim:{id:'cossim',label:'Cosine similarity',title:'Compare directions, not lengths',brief:'Retrieval ranks passages by how similar their embeddings are to the query. Long passages, whose unnormalized embeddings have larger norms, win 91% of queries whatever the topic. Fix the similarity, then launch a validation job.',file:'similarity.py',starter:`def cosine(a, b):
    return (a * b).sum(-1)
`,tests:[['divides by both norms',/return \(a \* b\)\.sum\(-1\) \/ \(a\.norm\(dim=-1\) \* b\.norm\(dim=-1\)\)|return F\.cosine_similarity\(a, b, dim=-1\)/],['returns a score per pair',/return /],['takes two embeddings',/def cosine\(a, b\):/]],fault:'cos_dot'},
  doublebos:{id:'doublebos',label:'Double BOS',title:'Tokenize templated text without extra special tokens',brief:'Fine-tuning examples are rendered with the model’s chat template and then tokenized. All 52,000 examples start with two beginning-of-sequence tokens, a format the model never saw in training. Fix the encoding, then launch a validation job.',file:'chat_encode.py',starter:`def encode_chat(tokenizer, messages):
    text = tokenizer.apply_chat_template(messages, tokenize=False)
    return tokenizer(text)["input_ids"]
`,tests:[['adds no second set of special tokens',/tokenizer\(text, add_special_tokens=False\)/],['renders the chat template as text',/apply_chat_template\(messages, tokenize=False\)/],['takes the tokenizer and messages',/def encode_chat\(tokenizer, messages\):/]],fault:'bos_dup'},
  minp:{id:'minp',label:'Min-p sampling',title:'Scale the cutoff by the top token',brief:'Min-p sampling should keep every token whose probability is at least min_p times the top token’s. With min_p = 0.1, flat creative steps where the top token is under 0.1 lose every token, and 31% of samples crash with NaN probabilities. Fix the threshold, then launch a validation job.',file:'sampler.py',starter:`def min_p_filter(logits, min_p):
    probs = torch.softmax(logits, dim=-1)
    threshold = min_p
    return logits.masked_fill(probs < threshold, float("-inf"))
`,tests:[['scales min_p by the top probability',/threshold = min_p \* probs\.max\(dim=-1, keepdim=True\)\.values/],['masks tokens below the threshold',/masked_fill\(probs < threshold, float\("-inf"\)\)/],['takes logits and min_p',/def min_p_filter\(logits, min_p\):/]],fault:'minp_abs'},
  ndcg:{id:'ndcg',label:'NDCG discount',title:'Discount by log2 of rank plus one',brief:'Search results are scored with NDCG. Every query whose top result is relevant crashes with a division by zero, and the dashboard quietly drops those queries, 62% of them. Fix the discount, then launch a validation job.',file:'ndcg.py',starter:`def dcg(relevances):
    total = 0.0
    for rank, rel in enumerate(relevances, start=1):
        total += rel / math.log2(rank)
    return total
`,tests:[['discounts by log2(rank + 1)',/total \+= rel \/ math\.log2\(rank \+ 1\)/],['counts ranks from 1',/enumerate\(relevances, start=1\)/],['takes the relevances in ranked order',/def dcg\(relevances\):/]],fault:'ndcg_log'},
  attnsink:{id:'attnsink',label:'Attention sinks',title:'Keep the first tokens in a rolling cache',brief:'A chatbot streams long conversations through a rolling KV cache that keeps the last 1,020 tokens. As soon as the first tokens are evicted, perplexity jumps from 9 to over 300 and replies turn to noise. Keep the attention-sink tokens, then launch a validation job.',file:'kv_evict.py',starter:`def keep_positions(cache_len, window, n_sink):
    recent = list(range(max(0, cache_len - window), cache_len))
    return recent
`,tests:[['keeps the sink tokens and the recent window',/return list\(range\(n_sink\)\) \+ recent/],['keeps the most recent window',/recent = list\(range\(max\(0, cache_len - window\), cache_len\)\)/],['takes the cache length, window and sink count',/def keep_positions\(cache_len, window, n_sink\):/]],fault:'sink_drop'},
  mup:{id:'mup',label:'μP learning rate',title:'Give wide hidden layers smaller steps',brief:'Learning rates are tuned on a 256-wide proxy and transferred to a 4,096-wide model with μP. The large run diverges in 40 steps: its hidden-layer Adam learning rate came out 16 times higher than the proxy’s, not 16 times lower. Fix the scaling, then launch a validation job.',file:'mup.py',starter:`def hidden_lr(base_lr, base_width, width):
    ratio = width / base_width
    return base_lr * ratio
`,tests:[['divides by the width ratio',/return base_lr \/ ratio|return base_lr \* base_width \/ width/],['measures width against the proxy',/ratio = width \/ base_width/],['takes the base rate and both widths',/def hidden_lr\(base_lr, base_width, width\):/]],fault:'mup_mul'},
  overlap:{id:'overlap',label:'Contamination check',title:'Match test n-grams to the training index',brief:'Before release, every benchmark question is checked for 13-gram overlap with the training corpus. The check reports 0 contaminated questions out of 14,042, yet a spot check finds questions word for word in the crawl. Fix the overlap test, then launch a validation job.',file:'contamination.py',starter:`def ngrams(tokens, n):
    return {tuple(tokens[i:i + n]) for i in range(len(tokens) - n + 1)}
def contaminated(test_tokens, train_index, n=13):
    return bool(ngrams(test_tokens, 1) & train_index)
`,tests:[['builds test n-grams with the same n',/return bool\(ngrams\(test_tokens, n\) & train_index\)/],['slices n tokens at a time',/tuple\(tokens\[i:i \+ n\]\)/],['checks 13-grams by default',/def contaminated\(test_tokens, train_index, n=13\):/]],fault:'ngram_one'},
  advdetach:{id:'advdetach',label:'Detached advantage',title:'Keep the value head out of the policy loss',brief:'An actor-critic fine-tune shares one network between the policy and its value head. After 200 steps the value estimates climb past every possible return, and the policy collapses onto one reply. Fix the advantage, then launch a validation job.',file:'pg_loss.py',starter:`def policy_loss(logp, returns, values):
    advantages = returns - values
    return -(advantages * logp).mean()
`,tests:[['detaches the advantage',/advantages = \(returns - values\)\.detach\(\)/],['weights log-probabilities by the advantage',/return -\(advantages \* logp\)\.mean\(\)/],['takes log-probs, returns and values',/def policy_loss\(logp, returns, values\):/]],fault:'adv_grad'},
  winrate:{id:'winrate',label:'Win rate ties',title:'Count a tie as half a win',brief:'A pairwise eval compares the new model with the old one on 1,000 prompts: 300 wins, 450 ties and 250 losses. The report says the new model wins only 30% of the time and the launch is blocked, though it beats the old model more often than it loses. Fix the win rate, then launch a validation job.',file:'winrate.py',starter:`def win_rate(wins, ties, losses):
    total = wins + ties + losses
    return wins / total
`,tests:[['counts each tie as half a win',/return \(wins \+ 0\.5 \* ties\) \/ total/],['divides by every comparison',/total = wins \+ ties \+ losses/],['takes wins, ties and losses',/def win_rate\(wins, ties, losses\):/]],fault:'tie_loss'},
  lossscale:{id:'lossscale',label:'Loss scale',title:'Halve the loss scale after an overflow',brief:'A float16 run uses dynamic loss scaling. After step 10 the scaler skips every update: each step finds inf gradients, and the logged loss scale is already inf. Fix the scale update, then launch a validation job.',file:'loss_scale.py',starter:`def next_scale(scale, found_inf, clean_steps):
    if found_inf:
        return scale * 2.0
    if clean_steps >= 2000:
        return scale * 2.0
    return scale
`,tests:[['halves the scale after an overflow',/if found_inf:\n\s*return scale \* 0\.5/],['grows the scale after 2,000 clean steps',/if clean_steps >= 2000:\n\s*return scale \* 2\.0/],['takes the scale, the overflow flag and the clean-step count',/def next_scale\(scale, found_inf, clean_steps\):/]],fault:'scale_up'},
  fillmin:{id:'fillmin',label:'Mask fill value',title:'Fill masked scores with the dtype’s lowest value',brief:'A float16 attention layer crashes on its first batch. The mask fills blocked scores with -1e9, a number float16 cannot hold. Fix the fill value, then launch a validation job.',file:'attn_mask.py',starter:`def attn_weights(scores, keep):
    scores = scores.masked_fill(~keep, -1e9)
    return scores.softmax(dim=-1)
`,tests:[['fills with the lowest value of the dtype',/scores = scores\.masked_fill\(~keep, torch\.finfo\(scores\.dtype\)\.min\)/],['normalizes over the keys',/return scores\.softmax\(dim=-1\)/],['takes scores and the keep mask',/def attn_weights\(scores, keep\):/]],fault:'fill_overflow'},
  alibi:{id:'alibi',label:'ALiBi slopes',title:'Use negative exponents for ALiBi slopes',brief:'A model with ALiBi attention biases should let each head look back at its own range. Instead every head attends only to the current token, and held-out loss is stuck. Fix the slopes, then launch a validation job.',file:'alibi.py',starter:`def alibi_slopes(n_heads):
    return [2 ** (8 * (i + 1) / n_heads) for i in range(n_heads)]
`,tests:[['uses slopes 2^(-8(i+1)/n)',/return \[2 \*\* \(-8 \* \(i \+ 1\) \/ n_heads\) for i in range\(n_heads\)\]/],['makes one slope per head',/for i in range\(n_heads\)/],['takes the number of heads',/def alibi_slopes\(n_heads\):/]],fault:'slope_up'},
  ringar:{id:'ringar',label:'Ring all-reduce',title:'Count both halves of a ring all-reduce',brief:'The network plan for a 64-GPU run books how many bytes each GPU sends to all-reduce 14 GB of gradients. Measured traffic is twice the plan, and every step is slower than booked. Fix the estimate, then launch a validation job.',file:'comm_plan.py',starter:`def ring_allreduce_bytes(size_bytes, n_gpus):
    return (n_gpus - 1) / n_gpus * size_bytes
`,tests:[['counts the reduce-scatter and the all-gather',/return 2 \* \(n_gpus - 1\) \/ n_gpus \* size_bytes/],['sends (N - 1) / N of the buffer per phase',/\(n_gpus - 1\) \/ n_gpus/],['takes the buffer size and the GPU count',/def ring_allreduce_bytes\(size_bytes, n_gpus\):/]],fault:'ring_half'},
  bootstrap:{id:'bootstrap',label:'Bootstrap CI',title:'Resample with replacement',brief:'An eval report puts a 95% bootstrap interval around 500 graded answers. The interval has zero width on every benchmark, so any difference looks significant. Fix the resampling, then launch a validation job.',file:'bootstrap.py',starter:`import random
def bootstrap_means(scores, n_boot=1000):
    n = len(scores)
    means = []
    for _ in range(n_boot):
        sample = random.sample(scores, n)
        means.append(sum(sample) / n)
    return means
`,tests:[['resamples with replacement',/sample = random\.choices\(scores, k=n\)/],['averages each resample',/means\.append\(sum\(sample\) \/ n\)/],['draws n_boot resamples',/for _ in range\(n_boot\):/]],fault:'boot_perm'},
  klctrl:{id:'klctrl',label:'Adaptive KL',title:'Raise the KL penalty when KL runs high',brief:'An RLHF run adapts its KL coefficient toward a target of 6 nats. KL climbs past 30 and keeps climbing while the coefficient shrinks toward zero. Fix the controller, then launch a validation job.',file:'kl_ctl.py',starter:`def update_beta(beta, kl, target):
    if kl > 1.5 * target:
        beta = beta / 2
    elif kl < target / 1.5:
        beta = beta / 2
    return beta
`,tests:[['doubles beta when KL is too high',/if kl > 1\.5 \* target:\n\s*beta = beta \* 2/],['halves beta when KL is low',/elif kl < target \/ 1\.5:\n\s*beta = beta \/ 2/],['takes beta, the KL and the target',/def update_beta\(beta, kl, target\):/]],fault:'beta_down'},
  nosync:{id:'nosync',label:'DDP no_sync',title:'Skip the all-reduce until the last micro-batch',brief:'A DDP run accumulates 8 micro-batches per step. Each step spends most of its time in the network, all-reducing gradients 8 times. Fix the accumulation loop, then launch a validation job.',file:'accum_ddp.py',starter:`import contextlib
def train_step(model, micro_batches, opt):
    for i, mb in enumerate(micro_batches):
        last = i == len(micro_batches) - 1
        with contextlib.nullcontext():
            (model(mb) / len(micro_batches)).backward()
    opt.step()
`,tests:[['syncs only on the last micro-batch',/with (?:contextlib\.nullcontext\(\) if last else model\.no_sync\(\)|\(?model\.no_sync\(\) if not last else contextlib\.nullcontext\(\)\)?):/],['averages the loss over micro-batches',/\(model\(mb\) \/ len\(micro_batches\)\)\.backward\(\)/],['steps once per batch',/^    opt\.step\(\)$/m]],fault:'sync_every'},
  params:{id:'params',label:'Parameter count',title:'Count the MLP in each layer’s parameters',brief:'A capacity plan sizes a 32-layer model of width 4,096 at 2.4 billion parameters. The first checkpoint holds 6.6 billion, so the memory and compute budgets are about a third of what the run needs. Fix the count, then launch a validation job.',file:'param_count.py',starter:`def transformer_params(n_layers, d_model, vocab):
    per_layer = 4 * d_model ** 2
    return n_layers * per_layer + vocab * d_model
`,tests:[['counts attention and MLP weights in each layer',/per_layer = 12 \* d_model \*\* 2/],['adds the embedding table',/return n_layers \* per_layer \+ vocab \* d_model/],['takes layers, width and vocabulary',/def transformer_params\(n_layers, d_model, vocab\):/]],fault:'attn_only'},
  entropy:{id:'entropy',label:'Entropy bonus',title:'Give the entropy bonus its minus sign',brief:'A PPO run adds an entropy bonus to keep the policy exploring. Instead entropy collapses within 200 steps and the policy repeats one answer. Fix the bonus, then launch a validation job.',file:'entropy_bonus.py',starter:`def entropy_bonus(logits):
    logp = logits.log_softmax(dim=-1)
    return (logp.exp() * logp).sum(dim=-1).mean()
`,tests:[['returns minus the sum of p log p',/return -\(logp\.exp\(\) \* logp\)\.sum\(dim=-1\)\.mean\(\)/],['uses log-probabilities over the vocabulary',/logp = logits\.log_softmax\(dim=-1\)/],['takes the logits',/def entropy_bonus\(logits\):/]],fault:'neg_entropy'},
  brier:{id:'brier',label:'Brier score',title:'Square the forecast errors',brief:'A calibration report scores 2,000 yes/no forecasts. It ranks a model that rounds every forecast to 0 or 1 above one that honestly says 70% on questions it gets right 70% of the time. Fix the score, then launch a validation job.',file:'brier.py',starter:`def brier_score(probs, outcomes):
    total = 0.0
    for p, y in zip(probs, outcomes):
        total += abs(p - y)
    return total / len(probs)
`,tests:[['adds squared errors',/total \+= \(p - y\) \*\* 2/],['averages over the forecasts',/return total \/ len\(probs\)/],['takes probabilities and outcomes',/def brier_score\(probs, outcomes\):/]],fault:'abs_err'},
  kappa:{id:'kappa',label:'Cohen’s kappa',title:'Divide by the agreement possible above chance',brief:'A label audit compares two annotators on 1,000 preference pairs. They agree on 90%, chance agreement is 30%, and the report shows a kappa of 2.0, which is impossible. Fix the formula, then launch a validation job.',file:'kappa.py',starter:`def cohen_kappa(p_observed, p_chance):
    return (p_observed - p_chance) / p_chance
`,tests:[['divides by the agreement possible above chance',/return \(p_observed - p_chance\) \/ \(1 - p_chance\)/],['subtracts chance agreement',/p_observed - p_chance/],['takes observed and chance agreement',/def cohen_kappa\(p_observed, p_chance\):/]],fault:'kappa_den'},
  rewnorm:{id:'rewnorm',label:'Reward scaling',title:'Divide rewards by the standard deviation',brief:'A PPO run normalizes each batch of reward-model scores before computing advantages. When the scores cluster tightly, the normalized rewards jump past 100 and the policy loss spikes. Fix the normalization, then launch a validation job.',file:'reward_norm.py',starter:`def normalize_rewards(rewards):
    mean = sum(rewards) / len(rewards)
    var = sum((r - mean) ** 2 for r in rewards) / len(rewards)
    return [(r - mean) / var for r in rewards]
`,tests:[['divides by the standard deviation',/\/ \(var \*\* 0\.5 \+ 1e-8\)/],['subtracts the batch mean',/return \[\(r - mean\) \//],['takes a batch of rewards',/def normalize_rewards\(rewards\):/]],fault:'var_div'},
  ctxfit:{id:'ctxfit',label:'Context budget',title:'Cap new tokens at the room left in the window',brief:'A serving endpoint has an 8,192-token context. Long prompts asking for 2,048 new tokens crash partway through the answer when generation runs past the last position. Fix the budget, then launch a validation job.',file:'gen_budget.py',starter:`def max_new_tokens(prompt_len, requested, ctx_len):
    if prompt_len > ctx_len:
        raise ValueError("prompt too long")
    return requested
`,tests:[['caps new tokens at the room left',/return min\((?:requested, ctx_len - prompt_len|ctx_len - prompt_len, requested)\)/],['rejects prompts longer than the window',/if prompt_len > ctx_len:/],['takes prompt length, request and window',/def max_new_tokens\(prompt_len, requested, ctx_len\):/]],fault:'ctx_overrun'},
  gelu:{id:'gelu',label:'GELU',title:'Keep the one half in the tanh GELU',brief:'A port of a GPT-2-style MLP uses the tanh approximation of GELU. Large positive activations come out twice the reference, and the ported model’s loss is far above the original’s. Fix the activation, then launch a validation job.',file:'gelu.py',starter:`import math
def gelu(x):
    return x * (1 + math.tanh(math.sqrt(2 / math.pi) * (x + 0.044715 * x ** 3)))
`,tests:[['halves the tanh form of the normal CDF',/return 0\.5 \* x \* \(1 \+ math\.tanh\(math\.sqrt\(2 \/ math\.pi\) \* \(x \+ 0\.044715 \* x \*\* 3\)\)\)/],['keeps the cubic term',/0\.044715 \* x \*\* 3/],['takes the input',/def gelu\(x\):/]],fault:'gelu_half'},
  gns:{id:'gns',label:'Critical batch',title:'Divide the noise by the squared gradient norm',brief:'A batch-size study estimates the critical batch from the gradient noise scale. It reports 600 sequences, yet runs at 2,400 still train almost four times faster per step. Fix the estimate, then launch a validation job.',file:'critical_batch.py',starter:`def critical_batch(trace_cov, grad_norm_sq):
    if grad_norm_sq <= 0:
        raise ValueError("gradient norm must be positive")
    return trace_cov / grad_norm_sq ** 0.5
`,tests:[['divides the noise by the squared gradient norm',/return trace_cov \/ grad_norm_sq\s*$/m],['rejects a zero gradient norm',/if grad_norm_sq <= 0:/],['takes the noise trace and the squared norm',/def critical_batch\(trace_cov, grad_norm_sq\):/]],fault:'gns_sqrt'},
  lion:{id:'lion',label:'Lion optimizer',title:'Step by the sign of the Lion update',brief:'A run swaps AdamW for Lion and cuts the learning rate tenfold, as the Lion paper advises. The weights barely move: updates come out thousands of times smaller than the learning rate. Fix the step, then launch a validation job.',file:'lion.py',starter:`import torch
def lion_step(p, g, m, lr, beta1=0.9, beta2=0.99):
    c = beta1 * m + (1 - beta1) * g
    p -= lr * c
    m.mul_(beta2).add_((1 - beta2) * g)
`,tests:[['steps by the sign of the update',/p -= lr \* (?:torch\.sign\(c\)|c\.sign\(\))/],['mixes momentum and gradient with beta1',/c = beta1 \* m \+ \(1 - beta1\) \* g/],['updates momentum with beta2',/m\.mul_\(beta2\)\.add_\(\(1 - beta2\) \* g\)/]],fault:'lion_nosign'},
  amdahl:{id:'amdahl',label:'Amdahl speedup',title:'Split only the parallel part across GPUs',brief:'A cluster plan predicts how much faster a data pipeline runs on 64 GPUs when 95% of its work parallelizes. It promises 1.05×, so the team almost cancels the order; the real job runs about 15× faster. Fix the formula, then launch a validation job.',file:'speedup.py',starter:`def speedup(parallel_frac, n_gpus):
    serial = 1 - parallel_frac
    return 1 / (serial / n_gpus + parallel_frac)
`,tests:[['divides only the parallel part by the GPU count',/return 1 \/ \(serial \+ parallel_frac \/ n_gpus\)/],['takes the serial share',/serial = 1 - parallel_frac/],['takes the parallel share and GPU count',/def speedup\(parallel_frac, n_gpus\):/]],fault:'amdahl_swap'},
  langsamp:{id:'langsamp',label:'Language sampling',title:'Raise each language’s size to the power alpha',brief:'A multilingual pretraining mix should upsample small languages with temperature sampling. English, with 1,000 billion tokens, still gets 97% of batches and Swahili, with 2 billion, gets 0.2%, the same as sampling by size. Fix the weights, then launch a validation job.',file:'mix_weights.py',starter:`def mix_weights(sizes, alpha=0.3):
    scaled = [n * alpha for n in sizes]
    total = sum(scaled)
    return [s / total for s in scaled]
`,tests:[['raises each size to the power alpha',/scaled = \[n \*\* alpha for n in sizes\]/],['normalizes the weights to sum to 1',/return \[s \/ total for s in scaled\]/],['takes sizes and alpha',/def mix_weights\(sizes, alpha=0\.3\):/]],fault:'mix_linear'},
  power:{id:'power',label:'Eval sample size',title:'Square the ratio in the sample-size formula',brief:'Before a launch, the eval team sizes a benchmark to detect a 2-point gain. The plan asks for 70 questions, and the gain it reports flips sign from one seed to the next. Fix the sample size, then launch a validation job.',file:'sample_size.py',starter:`import math
def questions_needed(sd, delta, z_alpha=1.96, z_power=0.84):
    return math.ceil((z_alpha + z_power) * sd / delta)
`,tests:[['squares the ratio',/return math\.ceil\(\(\(z_alpha \+ z_power\) \* sd \/ delta\) \*\* 2\)/],['rounds up to whole questions',/math\.ceil\(/],['takes spread, effect and z values',/def questions_needed\(sd, delta, z_alpha=1\.96, z_power=0\.84\):/]],fault:'power_nosq'},
  wsd:{id:'wsd',label:'WSD schedule',title:'Start the cooldown in the last tenth of training',brief:'A 100,000-step run uses a warmup-stable-decay schedule that should hold the peak learning rate for most of training and cool down over the last 10%. The rate starts falling at step 10,000 and the run ends behind its cosine baseline. Fix the schedule, then launch a validation job.',file:'wsd.py',starter:`def wsd_lr(step, peak, warmup, total, decay_frac=0.1):
    decay_start = int(total * decay_frac)
    if step < warmup:
        return peak * step / warmup
    if step < decay_start:
        return peak
    return peak * (total - step) / (total - decay_start)
`,tests:[['starts the decay in the last decay_frac of training',/decay_start = int\(total \* \(1 - decay_frac\)\)/],['holds the peak until the decay',/if step < decay_start:\s*\n\s*return peak\s*$/m],['decays linearly to zero',/return peak \* \(total - step\) \/ \(total - decay_start\)/]],fault:'wsd_early'},
  orpo:{id:'orpo',label:'ORPO odds',title:'Turn the likelihood into log odds',brief:'An ORPO fine-tune adds an odds-ratio term that should push chosen answers above rejected ones. The term logs 0.693 on every batch and never moves. Fix the log odds, then launch a validation job.',file:'orpo_odds.py',starter:`import math
def log_odds(avg_logp):
    p = math.exp(avg_logp)
    return avg_logp - math.log(p)
`,tests:[['subtracts log(1 - p)',/return avg_logp - math\.(?:log1p\(-p\)|log\(1 - p\))/],['turns the average log-likelihood into a probability',/p = math\.exp\(avg_logp\)/],['takes the average log-probability',/def log_odds\(avg_logp\):/]],fault:'orpo_logp'},
  minhash:{id:'minhash',label:'MinHash estimate',title:'Divide matching slots by the signature length',brief:'Two copies of the same web page that differ only in a footer agree on 115 of 128 MinHash slots, yet the dedup pass scores them 0.45 and keeps both. Near-duplicates are leaking into the pretraining mix. Fix the estimate, then launch a validation job.',file:'minhash.py',starter:`def minhash_similarity(sig_a, sig_b):
    if len(sig_a) != len(sig_b):
        raise ValueError("signatures must use the same hash functions")
    matches = sum(x == y for x, y in zip(sig_a, sig_b))
    return matches / (len(sig_a) + len(sig_b))
`,tests:[['divides by the number of hash slots',/return matches \/ len\(sig_a\)\s*$/m],['counts slots where both signatures agree',/matches = sum\(x == y for x, y in zip\(sig_a, sig_b\)\)/],['rejects signatures of different lengths',/if len\(sig_a\) != len\(sig_b\):/]],fault:'minhash_denom'},
  recomp:{id:'recomp',label:'Recompute memory',title:'Keep one segment’s activations, not all of them',brief:'A 64-layer model plans its memory with activation checkpointing in 8 segments. The planner says checkpointing needs 520 layers of activations, eight times more than storing everything, so the team turns it off and the run runs out of memory. Fix the estimate, then launch a validation job.',file:'checkpoint_plan.py',starter:`import math
def stored_layers(n_layers, segments):
    return segments + n_layers * segments
def best_segments(n_layers):
    return max(1, round(math.sqrt(n_layers)))
`,tests:[['stores the boundaries plus one segment',/return segments \+ n_layers \/ segments/],['picks about the square root of the depth',/return max\(1, round\(math\.sqrt\(n_layers\)\)\)/],['takes the depth and segment count',/def stored_layers\(n_layers, segments\):/]],fault:'recomp_mult'},
  busbw:{id:'busbw',label:'Bus bandwidth',title:'Rescale all-reduce speed to link bandwidth',brief:'A cluster health check reports all-reduce bus bandwidth of 140 GB/s on an 8-GPU node, half what the NCCL tests report on the same node, and flags the node as faulty. Fix the metric, then launch a validation job.',file:'busbw.py',starter:`def bus_bandwidth(n_bytes, seconds, n_ranks):
    alg_bw = n_bytes / seconds
    return alg_bw * (n_ranks - 1) / n_ranks
`,tests:[['scales by 2(n-1)/n for all-reduce',/return alg_bw \* 2 \* \(n_ranks - 1\) \/ n_ranks/],['measures algorithm bandwidth as bytes over time',/alg_bw = n_bytes \/ seconds/],['takes bytes, time and rank count',/def bus_bandwidth\(n_bytes, seconds, n_ranks\):/]],fault:'busbw_half'},
  spearman:{id:'spearman',label:'Rank correlation',title:'Use n(n² - 1) in Spearman’s formula',brief:'An LLM judge ranks 10 models almost the way human raters do, with squared rank gaps summing to 30. The agreement report prints a Spearman correlation of -1.0, and the judge is about to be dropped. Fix the correlation, then launch a validation job.',file:'rank_corr.py',starter:`def spearman(rank_a, rank_b):
    n = len(rank_a)
    d2 = sum((a - b) ** 2 for a, b in zip(rank_a, rank_b))
    return 1 - 6 * d2 / (n * (n - 1))
`,tests:[['divides by n(n² - 1)',/return 1 - 6 \* d2 \/ \(n \* \(n \*\* 2 - 1\)\)/],['sums squared rank gaps',/d2 = sum\(\(a - b\) \*\* 2 for a, b in zip\(rank_a, rank_b\)\)/],['counts the ranked items',/n = len\(rank_a\)/]],fault:'spearman_denom'},
  simpo:{id:'simpo',label:'SimPO reward',title:'Normalize both rewards by length',brief:'A SimPO fine-tune should reward the average log-likelihood of each answer. After a day the model writes answers three times longer than before, and its win rate falls. Fix the reward, then launch a validation job.',file:'simpo.py',starter:`import math
def simpo_loss(logp_w, len_w, logp_l, len_l, beta=2.0, gamma=1.0):
    r_w = beta * logp_w
    r_l = beta * logp_l / len_l
    return -math.log(1 / (1 + math.exp(-(r_w - r_l - gamma))))
`,tests:[['divides the chosen reward by its length',/r_w = beta \* logp_w \/ len_w/],['divides the rejected reward by its length',/r_l = beta \* logp_l \/ len_l/],['subtracts the margin gamma',/r_w - r_l - gamma/]],fault:'simpo_len'},
  bpe:{id:'bpe',label:'BPE merge',title:'Merge the most frequent pair',brief:'A new tokenizer’s first merges are pairs like "q z" and "x j" that appear once in the corpus, and common words still split into single letters. Fix the merge rule, then launch a validation job.',file:'bpe.py',starter:`from collections import Counter
def best_merge(words):
    counts = Counter()
    for w in words:
        for a, b in zip(w, w[1:]):
            counts[(a, b)] += 1
    return min(counts, key=counts.get)
`,tests:[['merges the most frequent pair',/return max\(counts, key=counts\.get\)/],['counts adjacent symbol pairs',/for a, b in zip\(w, w\[1:\]\):/],['adds one per occurrence',/counts\[\(a, b\)\] \+= 1/]],fault:'bpe_min'},
  nodecay:{id:'nodecay',label:'Decay groups',title:'Exempt biases and norm gains from weight decay',brief:'A run splits parameters into decayed and undecayed groups. LayerNorm gains and biases shrink toward zero while the weight matrices never decay, and the model trains worse than with no decay at all. Fix the grouping, then launch a validation job.',file:'param_groups.py',starter:`def param_groups(model, wd=0.1):
    decay, no_decay = [], []
    for name, p in model.named_parameters():
        if p.ndim >= 2:
            no_decay.append(p)
        else:
            decay.append(p)
    return [{"params": decay, "weight_decay": wd}, {"params": no_decay, "weight_decay": 0.0}]
`,tests:[['skips decay for vectors only',/if p\.ndim (?:< 2|<= 1):\s*\n\s*no_decay\.append\(p\)/],['turns decay off for that group',/"weight_decay": 0\.0/],['walks every named parameter',/for name, p in model\.named_parameters\(\):/]],fault:'nodecay_swap'},
  ipo:{id:'ipo',label:'IPO target',title:'Aim the gap at 1 / (2τ), not τ / 2',brief:'An IPO fine-tune with τ = 0.1 should push the gap between the chosen and rejected log-ratios toward 5. The gap settles at 0.05, and the tuned model is barely different from the reference. Fix the loss, then launch a validation job.',file:'ipo.py',starter:`def ipo_loss(pol_w, ref_w, pol_l, ref_l, tau=0.1):
    h = (pol_w - ref_w) - (pol_l - ref_l)
    return (h - 1 / 2 * tau) ** 2
`,tests:[['aims the gap at 1 / (2τ)',/return \(h - (?:1 \/ \(2 \* tau\)|0\.5 \/ tau)\) \*\* 2/],['measures the gap of the two log-ratios',/h = \(pol_w - ref_w\) - \(pol_l - ref_l\)/],['takes policy and reference log-probabilities',/def ipo_loss\(pol_w, ref_w, pol_l, ref_l, tau=0\.1\):/]],fault:'ipo_prec'},
  ffnratio:{id:'ffnratio',label:'SwiGLU width',title:'Shrink the SwiGLU hidden layer to 8d / 3',brief:'A 4096-wide model swaps its GELU MLP for SwiGLU and keeps the 4d hidden width. Each MLP block grows from 134M to 201M parameters, and the model no longer fits its memory plan. Fix the width, then launch a validation job.',file:'mlp_width.py',starter:`def swiglu_hidden(d_model, multiple=256):
    hidden = 4 * d_model
    return multiple * ((hidden + multiple - 1) // multiple)
`,tests:[['uses two thirds of 4d',/hidden = (?:int\(8 \* d_model \/ 3\)|8 \* d_model \/\/ 3|int\(2 \* 4 \* d_model \/ 3\))/],['rounds up to a multiple',/return multiple \* \(\(hidden \+ multiple - 1\) \/\/ multiple\)/],['takes the model width',/def swiglu_hidden\(d_model, multiple=256\):/]],fault:'ffn_width'},
  globalrank:{id:'globalrank',label:'Global rank',title:'Offset each node by its GPU count',brief:'A 2-node job with 8 GPUs per node hangs at startup. The logs show ranks 1 to 7 claimed twice and ranks 9 to 15 never claimed, so the process group never forms. Fix the rank, then launch a validation job.',file:'ranks.py',starter:`def global_rank(node_rank, local_rank, gpus_per_node):
    return node_rank + local_rank
def world_size(n_nodes, gpus_per_node):
    return n_nodes * gpus_per_node
`,tests:[['offsets each node by its GPU count',/return node_rank \* gpus_per_node \+ local_rank/],['counts every GPU in the world',/return n_nodes \* gpus_per_node/],['takes node rank, local rank and GPUs per node',/def global_rank\(node_rank, local_rank, gpus_per_node\):/]],fault:'rank_sum'},
  macroavg:{id:'macroavg',label:'Macro average',title:'Average the categories, not the questions',brief:'A benchmark report promises a macro average over 57 subjects, but one subject has 1,534 questions and most have about 100. The headline number moves with that one subject, and a model that improves on 40 small subjects barely registers. Fix the average, then launch a validation job.',file:'macro.py',starter:`def macro_accuracy(results):
    by_cat = {}
    for cat, correct in results:
        by_cat.setdefault(cat, []).append(correct)
    return sum(sum(v) for v in by_cat.values()) / len(results)
`,tests:[['averages per-category accuracies',/return sum\(sum\(v\) \/ len\(v\) for v in by_cat\.values\(\)\) \/ len\(by_cat\)/],['groups results by category',/by_cat\.setdefault\(cat, \[\]\)\.append\(correct\)/],['loops over every result',/for cat, correct in results:/]],fault:'macro_micro'},
  earlystop:{id:'earlystop',label:'Early stopping',title:'Stop only after patience runs out',brief:'Every fine-tune stops after its first validation check, even though validation loss is still falling. Fix the stopping rule, then launch a validation job.',file:'early_stop.py',starter:`def should_stop(val_losses, patience=3):
    best = min(val_losses)
    since_best = len(val_losses) - 1 - val_losses.index(best)
    return since_best <= patience
`,tests:[['stops once patience runs out',/return since_best >= patience/],['counts checks since the best loss',/since_best = len\(val_losses\) - 1 - val_losses\.index\(best\)/],['tracks the best validation loss',/best = min\(val_losses\)/]],fault:'stop_cmp'},
  mcnorm:{id:'mcnorm',label:'Choice scoring',title:'Score options by mean log-probability',brief:'On a multiple-choice benchmark scored by log-likelihood, the model picks the shortest option 71% of the time, even when it is wrong. Fix the scoring, then launch a validation job.',file:'mc_score.py',starter:`def pick_answer(choices):
    best, best_score = None, float("-inf")
    for text, logps in choices:
        score = sum(logps)
        if score > best_score:
            best, best_score = text, score
    return best
`,tests:[['scores the mean log-probability',/score = sum\(logps\) \/ len\(logps\)/],['keeps the highest score',/if score > best_score:/],['starts below every score',/best, best_score = None, float\("-inf"\)/]],fault:'mc_sum'},
  ropefreq:{id:'ropefreq',label:'RoPE frequencies',title:'Use the exponent -2i / d',brief:'A model with rotary embeddings and head dimension 128 loses track of word order past a few hundred tokens. Its slowest rotation repeats every 585 positions, where it should take about 54,000. Fix the frequencies, then launch a validation job.',file:'rope_freq.py',starter:`def rope_inv_freq(dim, base=10000.0):
    return [base ** (-i / dim) for i in range(dim // 2)]
`,tests:[['uses the exponent -2i / d',/return \[base \*\* \(-2 \* i \/ dim\) for i in range\(dim \/\/ 2\)\]|return \[base \*\* \(-i \/ dim\) for i in range\(0, dim, 2\)\]/],['makes one frequency per pair of dimensions',/range\((?:dim \/\/ 2|0, dim, 2)\)/],['starts from base 10,000',/def rope_inv_freq\(dim, base=10000\.0\):/]],fault:'rope_exp'},
  adammem:{id:'adammem',label:'Adam memory',title:'Count 16 bytes per parameter for Adam',brief:'A memory planner says a 7B model needs 56 GB for weights, gradients and optimizer state, so it plans training on a single 80 GB GPU. The job runs out of memory before the first step. Fix the count, then launch a validation job.',file:'train_memory.py',starter:`def train_bytes_per_param():
    weights = 2
    grads = 2
    optimizer = 4
    return weights + grads + optimizer
`,tests:[['counts 12 bytes of fp32 optimizer state',/^    optimizer = 12$/m],['keeps bf16 weights and gradients at 2 bytes',/weights = 2\n    grads = 2/],['adds all three',/return weights \+ grads \+ optimizer/]],fault:'adam_bytes'},
  routernorm:{id:'routernorm',label:'Router weights',title:'Renormalize the top-k gate weights',brief:'A mixture-of-experts layer routes each token to 2 of 64 experts. The two gate weights it mixes them with add up to about 0.06, so the layer’s output is a sixteenth of the size the next layer expects. Fix the routing, then launch a validation job.',file:'router.py',starter:`def route(logits, k=2):
    probs = logits.softmax(dim=-1)
    weights, experts = probs.topk(k, dim=-1)
    return weights, experts
`,tests:[['makes the k weights sum to 1',/return weights \/ weights\.sum\(dim=-1, keepdim=True\), experts/],['keeps the k most likely experts',/weights, experts = probs\.topk\(k, dim=-1\)/],['takes a softmax over all experts',/probs = logits\.softmax\(dim=-1\)/]],fault:'router_sum'},
  ngramblock:{id:'ngramblock',label:'Repeat blocking',title:'Match the prefix of each earlier n-gram',brief:'Summaries generated with no_repeat_ngram_size = 3 still loop: "the cat sat on the cat sat on the cat". The blocker never bans a single token. Fix the match, then launch a validation job.',file:'ngram_block.py',starter:`def banned_tokens(tokens, n=3):
    prefix = tuple(tokens[-(n - 1):])
    banned = set()
    for i in range(len(tokens) - n + 1):
        if tuple(tokens[i:i + n]) == prefix:
            banned.add(tokens[i + n - 1])
    return banned
`,tests:[['compares the first n - 1 tokens of each n-gram',/if tuple\(tokens\[i:i \+ n - 1\]\) == prefix:/],['bans the token that completed the earlier n-gram',/banned\.add\(tokens\[i \+ n - 1\]\)/],['takes the last n - 1 tokens as the prefix',/prefix = tuple\(tokens\[-\(n - 1\):\]\)/]],fault:'ngram_len'},
  precision:{id:'precision',label:'Precision',title:'Divide by everything the classifier flagged',brief:'A safety classifier flags 40% of harmless prompts, yet its eval reports precision 0.97. The number is the share of harmful prompts it caught, not the share of flags that were right. Fix the metric, then launch a validation job.',file:'precision.py',starter:`def precision(preds, labels):
    tp = sum(p and y for p, y in zip(preds, labels))
    fp = sum(p and not y for p, y in zip(preds, labels))
    fn = sum(y and not p for p, y in zip(preds, labels))
    return tp / (tp + fn)
`,tests:[['divides by true and false positives',/return tp \/ \(tp \+ fp\)\s*$/m],['counts flags on harmless prompts as false positives',/fp = sum\(p and not y for p, y in zip\(preds, labels\)\)/],['counts correct flags as true positives',/tp = sum\(p and y for p, y in zip\(preds, labels\)\)/]],fault:'prec_recall'},
  qknorm:{id:'qknorm',label:'QK norm',title:'Normalize each head vector on its own',brief:'A model with QK normalization still sees attention logits climb past 300 and the loss spike. The norm is taken across heads, so one head’s queries can grow as long as the others shrink. Fix the axis, then launch a validation job.',file:'qk_norm.py',starter:`def qk_rmsnorm(x, eps=1e-6):
    # x: (batch, heads, seq, head_dim)
    return x * torch.rsqrt(x.pow(2).mean(dim=1, keepdim=True) + eps)
`,tests:[['normalizes over the head dimension',/x\.pow\(2\)\.mean\(dim=-1, keepdim=True\)/],['divides by the root mean square',/return x \* torch\.rsqrt\(/],['keeps a small epsilon',/\+ eps\)/]],fault:'qk_axis'},
  logratio:{id:'logratio',label:'PPO ratio',title:'Exponentiate the log-probability difference',brief:'A PPO update makes a token less likely whenever its probability went up. The ratio divides one log-probability by another, so a token whose log-probability rose from -2.1 to -2.0 gets a ratio of 0.95, not 1.11. Fix the ratio, then launch a validation job.',file:'ppo_ratio.py',starter:`def policy_ratio(new_logp, old_logp):
    return new_logp / old_logp
`,tests:[['takes exp of the log-probability difference',/return (?:\(new_logp - old_logp\)\.exp\(\)|torch\.exp\(new_logp - old_logp\))/],['takes the new and old log-probabilities',/def policy_ratio\(new_logp, old_logp\):/],['returns one ratio per token',/^    return /m]],fault:'ratio_logs'},
  kvring:{id:'kvring',label:'Rolling KV cache',title:'Wrap the cache slot with pos mod window',brief:'A sliding-window model with a 4,096-token rolling KV cache writes every token past 4,096 into slot 4,095. Older slots never change, so long chats answer from a frozen window. Fix the slot, then launch a validation job.',file:'kv_ring.py',starter:`def cache_slot(pos, window=4096):
    return min(pos, window - 1)
`,tests:[['wraps the position around the window',/return pos % window/],['keeps one slot per window position',/def cache_slot\(pos, window=4096\):/],['returns a slot inside the window',/^    return /m]],fault:'kv_clamp'},
  samplerlen:{id:'samplerlen',label:'Sampler length',title:'Give every rank the same number of samples',brief:'An eval over 10,007 examples on 8 GPUs hangs at its last step. Ranks 0 to 6 get 1,251 examples and rank 7 gets 1,250, so rank 7 leaves before the final all-reduce. Fix the count, then launch a validation job.',file:'sampler_len.py',starter:`import math
def samples_per_rank(n_samples, rank, world_size):
    return len(range(rank, n_samples, world_size))
`,tests:[['rounds up so every rank gets the same count',/return math\.ceil\(n_samples \/ world_size\)/],['imports math',/^import math$/m],['takes the sample count, rank and world size',/def samples_per_rank\(n_samples, rank, world_size\):/]],fault:'rank_len'},
  groupquant:{id:'groupquant',label:'Group quantization',title:'Scale each group of 128 weights on its own',brief:'An int4 export of a 7B model jumps from perplexity 5.7 to 41. One outlier weight of 12.0 sets the scale for the whole matrix, so most small weights round to zero. Fix the scale, then launch a validation job.',file:'int4_quant.py',starter:`def quantize_int4(w, group=128):
    groups = w.reshape(-1, group)
    scale = w.abs().max() / 7
    q = (groups / scale).round().clamp(-8, 7)
    return q, scale
`,tests:[['takes one scale per group',/scale = groups\.abs\(\)\.amax\(dim=1, keepdim=True\) \/ 7/],['rounds into the int4 range',/q = \(groups \/ scale\)\.round\(\)\.clamp\(-8, 7\)/],['splits the weights into groups',/groups = w\.reshape\(-1, group\)/]],fault:'quant_global'},
  clipsym:{id:'clipsym',label:'CLIP loss',title:'Train both retrieval directions',brief:'A CLIP-style model reaches 71% recall@1 from images to captions but only 23% from captions to images. The loss scores each image against every caption, never each caption against every image. Fix the loss, then launch a validation job.',file:'clip_loss.py',starter:`def clip_loss(img, txt, temp=0.07):
    logits = img @ txt.T / temp
    labels = torch.arange(len(img))
    return F.cross_entropy(logits, labels)
`,tests:[['averages the image and caption directions',/return \(F\.cross_entropy\(logits, labels\) \+ F\.cross_entropy\(logits\.T, labels\)\) \/ 2/],['matches each image with its own caption',/labels = torch\.arange\(len\(img\)\)/],['scales the similarities by the temperature',/logits = img @ txt\.T \/ temp/]],fault:'clip_oneway'},
  docmask:{id:'docmask',label:'Document mask',title:'Stop packed documents attending to each other',brief:'Pretraining packs several documents into each 8,192-token sequence. The first tokens of a document attend to the end of an unrelated one, so the model leans on context that will not be there, and its loss on single documents is 9% worse. Fix the mask, then launch a validation job.',file:'doc_mask.py',starter:`def attention_mask(doc_ids):
    n = len(doc_ids)
    causal = torch.ones(n, n).tril().bool()
    return causal
`,tests:[['keeps attention inside each document',/return causal & \(doc_ids\[:, None\] == doc_ids\[None, :\]\)/],['stays causal',/causal = torch\.ones\(n, n\)\.tril\(\)\.bool\(\)/],['takes the document id of every token',/def attention_mask\(doc_ids\):/]],fault:'doc_cross'},
  clipaccum:{id:'clipaccum',label:'Clip after accumulating',title:'Clip once, after the last micro-batch',brief:'With 8 micro-batches per step, gradients are clipped after every backward pass. Early micro-batches are cut to norm 1.0 and later ones are not, so the final gradient reaches norm 3.4 and loss spikes return. Fix the clip, then launch a validation job.',file:'accum_clip.py',starter:`def train_step(model, micro_batches, opt):
    for mb in micro_batches:
        loss = model(mb) / len(micro_batches)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
    opt.step()
    opt.zero_grad()
`,tests:[['clips once, after the loop and before the step',/loss\.backward\(\)\n    torch\.nn\.utils\.clip_grad_norm_\(model\.parameters\(\), 1\.0\)\n    opt\.step\(\)/],['averages the loss over micro-batches',/loss = model\(mb\) \/ len\(micro_batches\)/],['clears gradients after the step',/opt\.step\(\)\n    opt\.zero_grad\(\)/]],fault:'clip_inner'},
  embscale:{id:'embscale',label:'Embedding scale',title:'Multiply embeddings by the square root of d_model',brief:'A 2,048-wide model scales its token embeddings by d_model instead of its square root. Embeddings enter the first layer 45 times too large, attention saturates and the loss starts at 31 instead of about 11. Fix the scale, then launch a validation job.',file:'embed.py',starter:`import math
def embed(tokens, table, d_model):
    return table[tokens] * d_model
`,tests:[['scales by the square root of d_model',/return table\[tokens\] \* math\.sqrt\(d_model\)/],['imports math',/^import math$/m],['looks tokens up in the table',/def embed\(tokens, table, d_model\):/]],fault:'emb_scale'},
  classweight:{id:'classweight',label:'Class weights',title:'Weight each class by the inverse of its share',brief:'A safety classifier trained on 95% safe and 5% unsafe examples flags only 12% of unsafe prompts. Its class weights give the common class 19 times the weight of the rare one. Fix the weights, then launch a validation job.',file:'class_weights.py',starter:`def class_weights(counts):
    total = sum(counts)
    return [c / total for c in counts]
`,tests:[['weights by total over classes times count',/return \[total \/ \(len\(counts\) \* c\) for c in counts\]/],['counts every example',/total = sum\(counts\)/],['takes one count per class',/def class_weights\(counts\):/]],fault:'weight_freq'},
  ckptavg:{id:'ckptavg',label:'Checkpoint averaging',title:'Divide by the number of checkpoints',brief:'Averaging the last 5 checkpoints of a run should give a smoother model that scores about a point higher. Instead the averaged model outputs nonsense, and every weight is about 5 times too large. Fix the average, then launch a validation job.',file:'avg_ckpt.py',starter:`def average_checkpoints(state_dicts):
    avg = {}
    for k in state_dicts[0]:
        avg[k] = sum(sd[k] for sd in state_dicts)
    return avg
`,tests:[['divides the sum by the number of checkpoints',/avg\[k\] = sum\(sd\[k\] for sd in state_dicts\) \/ len\(state_dicts\)/],['averages every tensor by name',/for k in state_dicts\[0\]:/],['takes a list of state dicts',/def average_checkpoints\(state_dicts\):/]],fault:'avg_sum'},
  prefixhash:{id:'prefixhash',label:'Prefix cache keys',title:'Key each cached block by everything before it',brief:'A serving cache reuses the KV of any 16-token block it has seen before. Replies to different users start quoting each other’s documents whenever their prompts share a block of boilerplate. Fix the cache key, then launch a validation job.',file:'prefix_cache.py',starter:`def block_key(tokens, i, block=16):
    prefix = tuple(tokens[:i * block])
    blk = tuple(tokens[i * block:(i + 1) * block])
    return hash(blk)
`,tests:[['keys the block by its prefix and its own tokens',/return hash\(\(prefix, blk\)\)/],['takes the block’s own 16 tokens',/blk = tuple\(tokens\[i \* block:\(i \+ 1\) \* block\]\)/],['collects every token before the block',/prefix = tuple\(tokens\[:i \* block\]\)/]],fault:'prefix_key'},
  padpos:{id:'padpos',label:'Left-pad positions',title:'Count positions from the first real token',brief:'A GPT-2-style model with learned position embeddings generates for left-padded batches. A 12-token prompt in a batch whose longest prompt has 40 tokens starts at position 28, so its replies are worse than the same prompt sent alone. Fix the positions, then launch a validation job.',file:'positions.py',starter:`def position_ids(attention_mask):
    pos = torch.arange(attention_mask.shape[1]).expand_as(attention_mask)
    return pos.masked_fill(attention_mask == 0, 1)
`,tests:[['counts positions from the first real token',/pos = attention_mask\.long\(\)\.cumsum\(-1\) - 1/],['gives padding a harmless position',/return pos\.masked_fill\(attention_mask == 0, 1\)/],['takes the attention mask',/def position_ids\(attention_mask\):/]],fault:'pos_pad'},
  exactdedup:{id:'exactdedup',label:'Exact dedup',title:'Hash the normalized text',brief:'An exact-dedup pass over a 2-billion-page crawl removes only 3% of pages, though a sample shows 11% are copies that differ only in case, spacing or line breaks. The normalized text is built but never used. Fix the hash, then launch a validation job.',file:'dedup.py',starter:`import hashlib
def doc_key(text):
    norm = " ".join(text.lower().split())
    return hashlib.sha1(text.encode()).hexdigest()
`,tests:[['hashes the normalized text',/return hashlib\.sha1\(norm\.encode\(\)\)\.hexdigest\(\)/],['lowercases and collapses whitespace',/norm = " "\.join\(text\.lower\(\)\.split\(\)\)/],['imports hashlib',/^import hashlib$/m]],fault:'hash_raw'},
  genprompt:{id:'genprompt',label:'Generation prompt',title:'End the prompt with the assistant header',brief:'A chat model served from a hand-written template often continues the user’s message, or writes a new user turn, instead of answering. 37% of replies start mid-sentence. Fix the prompt, then launch a validation job.',file:'chat_prompt.py',starter:`def build_prompt(messages):
    text = ""
    for m in messages:
        text += f"<|{m['role']}|>{m['content']}<|end|>"
    return text
`,tests:[['ends with the assistant header',/return text \+ "<\|assistant\|>"/],['wraps every message in its role tags',/text \+= f"<\|\{m\['role'\]\}\|>\{m\['content'\]\}<\|end\|>"/],['starts from empty text',/text = ""/]],fault:'no_gen_prompt'},
  vocabpad:{id:'vocabpad',label:'Vocab padding',title:'Pad the vocabulary to a multiple of 64',brief:'A GPT-2-sized model with a vocabulary of 50,257 spends a large share of each step in its output layer, which runs far below the GPU’s matrix-multiply peak. An odd dimension keeps it off the fastest tensor-core kernels. Fix the size, then launch a validation job.',file:'vocab.py',starter:`import math
def padded_vocab(vocab_size, multiple=64):
    return vocab_size
`,tests:[['rounds up to the next multiple',/return math\.ceil\(vocab_size \/ multiple\) \* multiple/],['imports math',/^import math$/m],['pads to a multiple of 64 by default',/def padded_vocab\(vocab_size, multiple=64\):/]],fault:'vocab_odd'},
  auroc:{id:'auroc',label:'ROC AUC',title:'Divide by every positive-negative pair',brief:'A jailbreak detector is scored on 200 harmful and 800 harmless prompts. Its AUROC comes out as 728, though the score should lie between 0 and 1. Fix the metric, then launch a validation job.',file:'auroc.py',starter:`def auroc(pos_scores, neg_scores):
    wins = sum(p > n for p in pos_scores for n in neg_scores)
    ties = sum(p == n for p in pos_scores for n in neg_scores)
    return (wins + 0.5 * ties) / len(pos_scores)
`,tests:[['divides by the number of pairs',/return \(wins \+ 0\.5 \* ties\) \/ \(len\(pos_scores\) \* len\(neg_scores\)\)/],['counts pairs the positive wins',/wins = sum\(p > n for p in pos_scores for n in neg_scores\)/],['gives ties half credit',/ties = sum\(p == n for p in pos_scores for n in neg_scores\)/]],fault:'auc_norm'},
  packpos:{id:'packpos',label:'Packed positions',title:'Restart positions at every packed document',brief:'Pretraining packs about six documents into each 8,192-token sequence and masks attention at document edges. Position ids still count across the whole sequence, so a document that starts at token 6,012 begins at position 6,012, and short documents score 4% worse than the same text alone. Fix the positions, then launch a validation job.',file:'packed_positions.py',starter:`def packed_positions(doc_lens):
    pos = []
    for n in doc_lens:
        pos.extend(range(len(pos), len(pos) + n))
    return pos
`,tests:[['restarts positions at every document',/pos\.extend\(range\(n\)\)/],['walks the documents in order',/for n in doc_lens:/],['starts with an empty list',/pos = \[\]/]],fault:'pos_runon'},
  vclip:{id:'vclip',label:'Value clipping',title:'Clip the change in value, not the value',brief:'A PPO run clips its value loss like its policy, but the clip bounds the value itself to ±0.2 while returns run from −3 to 5. The value head can never reach them, and explained variance stays near 0. Fix the clip, then launch a validation job.',file:'value_loss.py',starter:`def value_loss(v, old_v, ret, eps=0.2):
    v_clip = v.clamp(-eps, eps)
    l1 = (v - ret) ** 2
    l2 = (v_clip - ret) ** 2
    return 0.5 * torch.max(l1, l2).mean()
`,tests:[['clips the change from the old value',/v_clip = old_v \+ \(v - old_v\)\.clamp\(-eps, eps\)/],['takes the larger of the two losses',/return 0\.5 \* torch\.max\(l1, l2\)\.mean\(\)/],['scores the unclipped value too',/l1 = \(v - ret\) \*\* 2/]],fault:'vclip_abs'},
  sqrtlr:{id:'sqrtlr',label:'Adam LR scaling',title:'Scale Adam with the square root of the batch',brief:'An Adam fine-tune tuned at batch 64 and learning rate 1e-4 moves to batch 1,024. The linear rule sets 1.6e-3, and the loss diverges within 300 steps. Fix the scaling, then launch a validation job.',file:'adam_lr.py',starter:`import math
def adam_scaled_lr(base_lr, base_batch, new_batch):
    return base_lr * new_batch / base_batch
`,tests:[['scales by the square root of the batch ratio',/return base_lr \* math\.sqrt\(new_batch \/ base_batch\)/],['imports math',/^import math$/m],['takes the old and new batch sizes',/def adam_scaled_lr\(base_lr, base_batch, new_batch\):/]],fault:'adam_linear'},
  multilabel:{id:'multilabel',label:'Multi-label loss',title:'Give each label its own sigmoid',brief:'A content classifier tags prompts with any of 6 labels. Prompts that are both toxic and spam never get both tags: softmax makes the 6 probabilities share 1, so two true labels can each reach only 0.5. Fix the loss, then launch a validation job.',file:'multilabel.py',starter:`def multilabel_loss(logits, targets):
    probs = torch.softmax(logits, dim=-1)
    return F.binary_cross_entropy(probs, targets)
`,tests:[['scores each label on its own',/probs = torch\.sigmoid\(logits\)/],['uses binary cross-entropy per label',/return F\.binary_cross_entropy\(probs, targets\)/],['takes logits and 0/1 targets',/def multilabel_loss\(logits, targets\):/]],fault:'ml_softmax'},
  wer:{id:'wer',label:'Word error rate',title:'Divide edits by the reference length',brief:'A speech model that drops words is scored against the length of its own transcript. A transcript that keeps 2 of 10 reference words scores WER 4.0, and one that keeps none divides by zero. Fix the metric, then launch a validation job.',file:'wer.py',starter:`def wer(ref, hyp):
    errors = edit_distance(ref.split(), hyp.split())
    return errors / len(hyp.split())
`,tests:[['divides by the reference length',/return errors \/ len\(ref\.split\(\)\)/],['counts word-level edits',/errors = edit_distance\(ref\.split\(\), hyp\.split\(\)\)/],['takes the reference and the hypothesis',/def wer\(ref, hyp\):/]],fault:'wer_hyp'},
  logsum:{id:'logsum',label:'Log-prob sum',title:'Add log-probabilities instead of multiplying',brief:'Beam search scores 400-token candidates. After a few hundred tokens the product of token probabilities underflows to 0.0, math.log raises an error, and the beam crashes. Fix the score, then launch a validation job.',file:'seq_score.py',starter:`import math
def seq_logprob(token_probs):
    return math.log(math.prod(token_probs))
`,tests:[['adds the log-probabilities',/return sum\(math\.log\(p\) for p in token_probs\)/],['imports math',/^import math$/m],['takes one probability per token',/def seq_logprob\(token_probs\):/]],fault:'prod_underflow'},
  schedaccum:{id:'schedaccum',label:'Scheduler per step',title:'Step the scheduler once per optimizer step',brief:'With 8 micro-batches per step, a cosine schedule planned for 10,000 steps hits its minimum learning rate at step 1,250, and the run spends most of its budget learning almost nothing. Fix the step, then launch a validation job.',file:'accum_sched.py',starter:`def train_step(model, micro_batches, opt, sched):
    for mb in micro_batches:
        (model(mb) / len(micro_batches)).backward()
        sched.step()
    opt.step()
    opt.zero_grad()
`,tests:[['steps the schedule once, after the optimizer',/opt\.step\(\)\n    sched\.step\(\)\n    opt\.zero_grad\(\)/],['scales each micro-batch loss',/\(model\(mb\) \/ len\(micro_batches\)\)\.backward\(\)/],['loops over the micro-batches',/for mb in micro_batches:/]],fault:'sched_micro'},
  focal:{id:'focal',label:'Focal loss',title:'Down-weight the easy examples, not the hard ones',brief:'A detector for rare jailbreak prompts switches to focal loss so that the thousands of easy, obvious examples stop dominating training. Recall on hard jailbreaks drops from 64% to 41%: the weight shrinks the hard examples and keeps the easy ones. Fix the weight, then launch a validation job.',file:'focal.py',starter:`def focal_loss(p_true, gamma=2.0):
    weight = p_true ** gamma
    return -(weight * torch.log(p_true)).mean()
`,tests:[['weights each example by (1 - p) to the gamma',/weight = \(1 - p_true\) \*\* gamma/],['keeps the log-likelihood term',/return -\(weight \* torch\.log\(p_true\)\)\.mean\(\)/],['takes the probability of the true class',/def focal_loss\(p_true, gamma=2\.0\):/]],fault:'focal_flip'},
  fp32master:{id:'fp32master',label:'FP32 master weights',title:'Apply updates to an fp32 copy',brief:'A bf16 model is updated in place in bf16. With learning rate 1e-5 most updates are smaller than half a bf16 step at the weight\'s size, so they round away and the weights barely move after 5,000 steps. Fix the update, then launch a validation job.',file:'master.py',starter:`def sgd_step(master, params, lr):
    for m, p in zip(master, params):
        p.sub_(lr * p.grad)
        m.copy_(p.float())
`,tests:[['updates the fp32 master copy',/m\.sub_\(lr \* p\.grad\.float\(\)\)/],['copies the master back into the bf16 weights',/m\.sub_\(lr \* p\.grad\.float\(\)\)\n        p\.copy_\(m\)/],['pairs each master with its weight',/for m, p in zip\(master, params\):/]],fault:'bf16_update'},
  pagedblocks:{id:'pagedblocks',label:'KV block count',title:'Round the block count up',brief:'A paged KV cache stores each request in 16-token blocks. A 1,000-token prompt gets 62 blocks for 1,000 tokens, and its last 8 tokens overwrite another request\'s cache. Fix the count, then launch a validation job.',file:'kv_blocks.py',starter:`def blocks_needed(seq_len, block_size=16):
    return seq_len // block_size
`,tests:[['rounds up so the last partial block fits',/return -\(-seq_len \/\/ block_size\)/],['uses 16-token blocks by default',/def blocks_needed\(seq_len, block_size=16\):/],['divides by the block size',/\/\/ block_size\)?$/m]],fault:'blocks_floor'},
  tprow:{id:'tprow',label:'Row-parallel linear',title:'Sum the partial outputs, do not concatenate them',brief:'The second linear of each MLP is split by rows across 4 GPUs. Each GPU holds a partial sum of the full output, but the layer concatenates the four parts, so the hidden size comes out 4 times too wide and the next layer crashes. Fix the combine, then launch a validation job.',file:'row_parallel.py',starter:`def row_parallel_linear(x_shard, w_shard):
    partial = x_shard @ w_shard
    return torch.cat(all_gather(partial), dim=-1)
`,tests:[['adds the partial sums across GPUs',/return all_reduce\(partial\)$/m],['multiplies each shard locally',/partial = x_shard @ w_shard/],['takes the input and weight shards',/def row_parallel_linear\(x_shard, w_shard\):/]],fault:'row_cat'},
  splitleak:{id:'splitleak',label:'Split by document',title:'Assign the split by document, not by chunk',brief:'Documents are cut into 512-token chunks, and each chunk is hashed into train or test on its own text. Most long documents land in both splits, so test loss looks 12% better than on documents the model has never seen. Fix the split, then launch a validation job.',file:'split.py',starter:`import hashlib
def is_test(chunk, test_pct=10):
    h = int(hashlib.md5(chunk.text.encode()).hexdigest(), 16)
    return h % 100 < test_pct
`,tests:[['hashes the document id',/h = int\(hashlib\.md5\(chunk\.doc_id\.encode\(\)\)\.hexdigest\(\), 16\)/],['keeps 10% for test',/return h % 100 < test_pct/],['imports hashlib',/^import hashlib$/m]],fault:'chunk_split'},
  rmlast:{id:'rmlast',label:'Reward token',title:'Read the reward at the last real token',brief:'A reward model reads its score from the final position of each row. Batches are right-padded, so for every response shorter than the longest one it scores a pad token, and its pairwise accuracy is 51%. Fix the index, then launch a validation job.',file:'reward_head.py',starter:`def reward(hidden, attention_mask, head):
    last = hidden[:, -1]
    return head(last).squeeze(-1)
`,tests:[['reads each row at its last real token',/last = hidden\[torch\.arange\(len\(hidden\)\), attention_mask\.sum\(1\) - 1\]/],['projects to one score',/return head\(last\)\.squeeze\(-1\)/],['takes the attention mask',/def reward\(hidden, attention_mask, head\):/]],fault:'rm_pad'},
  fbeta:{id:'fbeta',label:'F-beta',title:'Weight recall by beta squared',brief:'A safety team picks detectors by F2, which should count recall more than precision. The formula puts beta squared on the wrong side: a cautious detector with precision 0.9 and recall 0.5 scores 0.78 and wins. Fix the metric, then launch a validation job.',file:'fbeta.py',starter:`def f_beta(p, r, beta=2.0):
    b2 = beta ** 2
    return (1 + b2) * p * r / (p + b2 * r)
`,tests:[['puts beta squared on precision in the denominator',/return \(1 \+ b2\) \* p \* r \/ \(b2 \* p \+ r\)/],['squares beta',/b2 = beta \*\* 2/],['defaults to F2',/def f_beta\(p, r, beta=2\.0\):/]],fault:'fbeta_swap'},
  llrd:{id:'llrd',label:'Layer-wise LR decay',title:'Give the top layers the full rate',brief:'A 24-layer encoder is fine-tuned with layer-wise learning-rate decay so the pretrained lower layers change least. The rates are built bottom first, but the decay grows from the bottom up: the embedding-side layer gets the full 2e-5, the top layer gets under 2e-6, and accuracy falls from 89% to 84%. Fix the rate, then launch a validation job.',file:'llrd.py',starter:`def layer_lrs(base_lr, n_layers, decay=0.9):
    lrs = []
    for i in range(n_layers):
        lrs.append(base_lr * decay ** i)
    return lrs
`,tests:[['gives the top layer the full rate',/lrs\.append\(base_lr \* decay \*\* \(n_layers - 1 - i\)\)/],['decays by 0.9 per layer',/def layer_lrs\(base_lr, n_layers, decay=0\.9\):/],['sets one rate per layer, bottom first',/for i in range\(n_layers\):/]],fault:'llrd_flip'},
  pairedse:{id:'pairedse',label:'Paired error bar',title:'Use the paired difference on shared questions',brief:'Two checkpoints are scored on the same 1,000 questions. The error bar on their gap treats the two score lists as independent, so it comes out at about ±1.6 points and a 1.2-point gain is called noise. On shared questions the scores move together, and the paired error bar is about ±0.6. Fix the error bar, then launch a validation job.',file:'paired.py',starter:`def diff_se(a, b):
    n = len(a)
    se_a = a.std() / n ** 0.5
    se_b = b.std() / n ** 0.5
    return (se_a ** 2 + se_b ** 2) ** 0.5
`,tests:[['takes the per-question differences',/d = a - b/],['returns the standard error of the mean difference',/return d\.std\(\) \/ n \*\* 0\.5/],['counts the shared questions',/n = len\(a\)/]],fault:'unpaired_se'},
  batchstop:{id:'batchstop',label:'Batch stopping',title:'Stop when every row has finished',brief:'A batch of 32 prompts is generated together. The loop stops as soon as any row emits the end token, so the other 31 answers are cut off mid-sentence, some after 12 tokens. Fix the stop, then launch a validation job.',file:'batch_gen.py',starter:`def generate(model, ids, eos, max_new=256):
    done = torch.zeros(len(ids), dtype=torch.bool)
    for _ in range(max_new):
        next_tok = model(ids)[:, -1].argmax(-1)
        done |= next_tok == eos
        ids = torch.cat([ids, next_tok[:, None]], 1)
        if done.any():
            break
    return ids
`,tests:[['stops when every row has finished',/if done\.all\(\):/],['remembers which rows finished',/done \|= next_tok == eos/],['appends one token per row',/ids = torch\.cat\(\[ids, next_tok\[:, None\]\], 1\)/]],fault:'stop_any'},
  pplstride:{id:'pplstride',label:'Strided perplexity',title:'Score each token once',brief:'Perplexity on a 100,000-token book uses 1,024-token windows that step 512 tokens, so each token can be scored with long context. Every window adds all 1,023 of its log-probabilities, so almost every token is counted twice, once with little context, and perplexity reads 14.2 instead of 11.8. Fix the count, then launch a validation job.',file:'ppl.py',starter:`def strided_nll(model, ids, window=1024, stride=512):
    total, count, scored = 0.0, 0, 1
    for start in range(0, len(ids) - 1, stride):
        chunk = ids[start:start + window]
        logp = model.log_probs(chunk)
        new = len(logp)
        total -= logp[len(logp) - new:].sum()
        count += new
        scored = start + len(chunk)
    return total / count
`,tests:[['scores only tokens not scored before',/new = start \+ len\(chunk\) - scored/],['remembers how far scoring reached',/scored = start \+ len\(chunk\)/],['averages over the scored tokens',/return total \/ count/]],fault:'stride_double'},
  temptopp:{id:'temptopp',label:'Temperature and top-p',title:'Apply temperature before the nucleus',brief:'Sampling uses temperature 0.7 and top-p 0.9. The nucleus is picked from the untempered probabilities, so it keeps about 40 tokens where the sharpened distribution reaches 90% with 12, and answers wander. Fix the order, then launch a validation job.',file:'sample.py',starter:`def sample(logits, temperature=0.7, top_p=0.9):
    probs = torch.softmax(logits, -1)
    keep = top_p_mask(probs, top_p)
    probs = torch.softmax(logits / temperature, -1)
    probs = probs * keep
    return torch.multinomial(probs / probs.sum(), 1)
`,tests:[['picks the nucleus after temperature',/probs = torch\.softmax\(logits \/ temperature, -1\)\n    keep = top_p_mask\(probs, top_p\)/],['masks tokens outside the nucleus',/probs = probs \* keep/],['renormalizes before sampling',/torch\.multinomial\(probs \/ probs\.sum\(\), 1\)/]],fault:'topp_first'},
  ropev:{id:'ropev',label:'RoPE on values',title:'Rotate the queries and keys, not the values',brief:'A model applies rotary embeddings to queries, keys and values. Rotating the values writes each source token’s position into what it contributes, so attention outputs drift with absolute position, and validation loss sits 0.15 nats above the baseline. Fix the attention, then launch a validation job.',file:'rope_attn.py',starter:`def rotary_attention(q, k, v, cos, sin):
    q = apply_rope(q, cos, sin)
    k = apply_rope(k, cos, sin)
    v = apply_rope(v, cos, sin)
    return F.scaled_dot_product_attention(q, k, v, is_causal=True)
`,tests:[['leaves the values unrotated',/k = apply_rope\(k, cos, sin\)\n    return F\.scaled_dot_product_attention\(q, k, v, is_causal=True\)/],['rotates the queries',/q = apply_rope\(q, cos, sin\)/],['keeps the causal mask',/is_causal=True/]],fault:'rope_values'},
  evaldup:{id:'evaldup',label:'Eval sampler padding',title:'Drop the samples the sampler repeated',brief:'An eval over 10,003 examples runs on 8 GPUs. The distributed sampler pads every rank to 1,251 examples by repeating 5 of them, and the gathered accuracy counts those 5 twice, so the score shifts with the GPU count. Fix the gather, then launch a validation job.',file:'eval_gather.py',starter:`def gather_accuracy(correct, dataset_len):
    parts = all_gather(correct)
    all_correct = torch.cat(parts)
    return all_correct.float().mean()
`,tests:[['restores the sampler’s order',/all_correct = torch\.stack\(parts\)\.T\.reshape\(-1\)/],['drops the padding the sampler added',/\.reshape\(-1\)\[:dataset_len\]/],['gathers from every rank',/parts = all_gather\(correct\)/]],fault:'eval_padded'},
  warmupaccum:{id:'warmupaccum',label:'Warmup with accumulation',title:'Count warmup in optimizer steps',brief:'A fine-tune accumulates 8 micro-batches per optimizer step and should warm up over 3% of training. The warmup is counted in micro-batches, but the scheduler steps once per optimizer step, so warmup lasts 24% of the run and the learning rate peaks far too late. Fix the count, then launch a validation job.',file:'warmup.py',starter:`def warmup_steps(n_batches, epochs, accum_steps=8, warmup_frac=0.03):
    total = n_batches * epochs
    return int(warmup_frac * total)
`,tests:[['counts optimizer steps, not micro-batches',/total = n_batches \* epochs \/\/ accum_steps/],['warms up over 3% of training',/return int\(warmup_frac \* total\)/],['accumulates 8 micro-batches',/accum_steps=8/]],fault:'warmup_micro'},
  answerextract:{id:'answerextract',label:'Answer extraction',title:'Read the letter from the answer line',brief:'A multiple-choice eval reads the model’s letter from replies such as “Let me think. Answer: C”. The pattern takes the first capital A to D anywhere, so the A in “Answer” wins almost every time, and accuracy reads 31% for a model that gets 68%. Fix the extraction, then launch a validation job.',file:'extract.py',starter:`def extract_choice(text):
    m = re.search(r'[ABCD]', text)
    return m.group(0) if m else None
`,tests:[['looks for the answer line',/m = re\.search\(r'Answer: \(\[ABCD\]\)', text\)/],['returns the captured letter',/return m\.group\(1\) if m else None/],['takes the model’s reply',/def extract_choice\(text\):/]],fault:'extract_first'},
  truncside:{id:'truncside',label:'Truncation side',title:'Keep the latest turns when cutting context',brief:'A chat app sends the whole conversation each turn and cuts it to the model’s 8,192-token context. Long chats keep their first 8,192 tokens, so the user’s latest message is dropped and the model answers a question from an hour ago. Fix the cut, then launch a validation job.',file:'context.py',starter:`def fit_context(ids, max_len=8192):
    if len(ids) > max_len:
        ids = ids[:max_len]
    return ids
`,tests:[['keeps the most recent tokens',/ids = ids\[-max_len:\]/],['cuts only when too long',/if len\(ids\) > max_len:/],['fits an 8K context',/max_len=8192/]],fault:'trunc_head'},
  stopstring:{id:'stopstring',label:'Stop string',title:'Match the stop string in the text, not one token',brief:'Generation should stop at the closing tag </answer>. The tag is split into 4 tokens, so no single token ever decodes to it, and every answer runs on to the 1,024-token limit. Fix the check, then launch a validation job.',file:'stop.py',starter:`def should_stop(tokens, tokenizer, stop='</answer>'):
    return tokenizer.decode(tokens[-1:]) == stop
`,tests:[['checks the end of the recent text',/return tokenizer\.decode\(tokens\[-16:\]\)\.endswith\(stop\)/],['stops on the closing tag',/stop='<\/answer>'/],['takes the generated tokens',/def should_stop\(tokens, tokenizer, stop=/]],fault:'stop_token'},
  mixtokens:{id:'mixtokens',label:'Mixture by tokens',title:'Weight sources by tokens, not documents',brief:'Sources should be sampled in proportion to their size. Size is counted in documents, so forum posts, many short documents, get 60% of batches while holding 15% of the tokens, and books get 2% while holding 30%. Fix the weights, then launch a validation job.',file:'mixture.py',starter:`def source_probs(docs_per_source, tokens_per_source):
    counts = docs_per_source
    return counts / counts.sum()
`,tests:[['weights sources by tokens',/counts = tokens_per_source$/m],['normalizes the weights to 1',/return counts \/ counts\.sum\(\)/],['takes both counts',/def source_probs\(docs_per_source, tokens_per_source\):/]],fault:'mix_docs'},
  dporef:{id:'dporef',label:'DPO reference',title:'Freeze a copy of the policy as the reference',brief:'DPO compares the policy with a frozen reference model. Here the reference is the policy itself, so their log-ratio is always 0 when the loss is read, the loss sits at 0.693, and nothing holds the policy near where it started: after 2,000 steps its replies have drifted far from the fine-tuned model. Fix the reference, then launch a validation job.',file:'dpo_setup.py',starter:`def make_models(policy):
    ref = policy
    return policy, ref
`,tests:[['copies the policy',/ref = copy\.deepcopy\(policy\)/],['freezes the reference',/\.eval\(\)\.requires_grad_\(False\)/],['returns both models',/return policy, ref/]],fault:'ref_shared'},
  losslog:{id:'losslog',label:'Logged global loss',title:'Average the loss across ranks',brief:'Training on 8 GPUs logs a global loss of 21.6 at step 0 for a model that starts near 2.7. The all-reduce adds the 8 ranks’ losses, and the log prints the sum. Fix the average, then launch a validation job.',file:'log_loss.py',starter:`def global_loss(loss, world_size):
    t = loss.detach().clone()
    dist.all_reduce(t)
    return t.item()
`,tests:[['averages across the ranks',/return t\.item\(\) \/ world_size$/m],['sums every rank first',/dist\.all_reduce\(t\)/],['copies the loss before reducing',/t = loss\.detach\(\)\.clone\(\)/]],fault:'loss_sum'},
  dropkeep:{id:'dropkeep',label:'Dropout keep rate',title:'Pass the drop rate, not the keep rate',brief:'A config ported from an older codebase sets keep_prob=0.9, meaning 90% of activations survive. PyTorch’s dropout takes the probability of zeroing, so passing keep_prob drops 90% of activations, and validation loss stalls at 4.8. Fix the rate, then launch a validation job.',file:'dropout.py',starter:`def make_dropout(keep_prob=0.9):
    return nn.Dropout(p=keep_prob)
`,tests:[['drops 10% of activations',/return nn\.Dropout\(p=1 - keep_prob\)/],['keeps 90% of activations',/keep_prob=0\.9/],['builds a dropout layer',/def make_dropout\(keep_prob=/]],fault:'drop_keep'},
  residinit:{id:'residinit',label:'Residual init',title:'Shrink the residual projections at init',brief:'A 24-layer model should start its residual projections at a standard deviation of 0.02 divided by the square root of its 48 residual layers. The scale multiplies instead, so the projections start near 0.14, the residual stream grows with every layer, and the first steps diverge. Fix the scale, then launch a validation job.',file:'init.py',starter:`def init_proj(proj, n_layer, std=0.02):
    scale = (2 * n_layer) ** 0.5
    nn.init.normal_(proj.weight, std=std * scale)
`,tests:[['shrinks the residual projections',/std=std \/ scale\)$/m],['counts two residual layers per block',/scale = \(2 \* n_layer\) \*\* 0\.5/],['starts from std 0.02',/std=0\.02/]],fault:'init_mul'},
  finalnorm:{id:'finalnorm',label:'Final norm',title:'Normalize before the output head',brief:'A pre-norm transformer normalizes each block’s input but adds every block’s output to the residual stream unnormalized. The stream grows with depth, and here it reaches the output head without the final layer norm, so logits come out far too large and the loss spikes. Fix the head, then launch a validation job.',file:'lm_head.py',starter:`def lm_logits(blocks, h, ln_f, lm_head):
    for block in blocks:
        h = block(h)
    return lm_head(h)
`,tests:[['normalizes before the head',/return lm_head\(ln_f\(h\)\)/],['runs every block',/h = block\(h\)/],['takes the final norm',/def lm_logits\(blocks, h, ln_f, lm_head\):/]],fault:'norm_skip'},
  eotmask:{id:'eotmask',label:'End-of-turn loss',title:'Train on the end-of-turn token',brief:'SFT trains only on the assistant’s reply, which runs from index start to its end-of-turn token at index end. The slice stops before end, so the model is never trained to emit the end-of-turn token, and its replies run on to the 2,048-token limit. Fix the mask, then launch a validation job.',file:'sft_mask.py',starter:`def reply_mask(ids, start, end):
    mask = torch.zeros_like(ids, dtype=torch.bool)
    mask[start:end] = True
    return mask
`,tests:[['includes the end-of-turn token',/mask\[start:end \+ 1\] = True/],['starts with nothing masked in',/mask = torch\.zeros_like\(ids, dtype=torch\.bool\)/],['returns the mask',/return mask/]],fault:'eot_cut'},
  tpbias:{id:'tpbias',label:'Row-parallel bias',title:'Add the bias once, after the all-reduce',brief:'A row-parallel layer splits its input across 8 GPUs, and an all-reduce sums their partial outputs. Each rank adds the full bias before the sum, so every output carries 8 copies of it. Fix the bias, then launch a validation job.',file:'row_parallel.py',starter:`def row_parallel(x_shard, w_shard, bias):
    y = x_shard @ w_shard.T + bias
    dist.all_reduce(y)
    return y
`,tests:[['adds the bias after the sum',/return y \+ bias/],['sums the partial products',/dist\.all_reduce\(y\)/],['multiplies the local shard',/y = x_shard @ w_shard\.T$/m]],fault:'bias_ranks'},
  fewshotleak:{id:'fewshotleak',label:'Few-shot source',title:'Draw few-shot examples from the training split',brief:'A 5-shot eval draws its worked examples from the test set. Every prompt shows 5 other test answers, and 1 prompt in 200 shows the question’s own answer, so the model scores 74% where it scores 66% with examples from the training split. Fix the sampling, then launch a validation job.',file:'fewshot.py',starter:`def build_prompt(i, test, train, k=5):
    shots = random.sample(test, k)
    return format_shots(shots) + format_question(test[i])
`,tests:[['draws examples from the training split',/shots = random\.sample\(train, k\)/],['asks the test question',/format_question\(test\[i\]\)/],['uses 5 examples',/k=5/]],fault:'shots_test'},
  judgeorder:{id:'judgeorder',label:'Judge order',title:'Ask the judge in both orders',brief:'A pairwise eval asks an LLM judge which of two answers is better, always with the new model’s answer first. The judge favours the answer it reads first, so the new model wins 71% of comparisons this way and 52% with its answer second. Fix the comparison, then launch a validation job.',file:'judge.py',starter:`def judge_win(judge, q, a, b):
    return judge(q, first=a, second=b) == 'first'
`,tests:[['also asks with the order swapped',/judge\(q, first=b, second=a\) == 'second'/],['averages both orders',/return \(\w+ \+ \w+\) \/ 2(?:\.0)?$/m],['takes both answers',/def judge_win\(judge, q, a, b\):/]],fault:'judge_fixed'},
  adambetas:{id:'adambetas',label:'Adam betas',title:'Keep momentum short and variance long',brief:'AdamW should average gradients over about 10 steps and squared gradients over about 1,000. The betas are swapped, so momentum lags about 1,000 steps behind the gradient while the step size jumps with every noisy batch, and the loss stalls at 3.9. Fix the betas, then launch a validation job.',file:'optim.py',starter:`def make_optimizer(params, lr=3e-4):
    return torch.optim.AdamW(params, lr=lr, betas=(0.999, 0.9))
`,tests:[['keeps momentum short and variance long',/betas=\(0\.9, 0\.999\)\)/],['uses AdamW',/torch\.optim\.AdamW\(params/],['starts at 3e-4',/lr=3e-4/]],fault:'betas_swap'},
  gradnormlog:{id:'gradnormlog',label:'Logged grad norm',title:'Read the gradient norm before clearing it',brief:'The dashboard plots the gradient norm every step, and it reads 0.0 throughout, so a run of gradient spikes went unnoticed. The norm is read after zero_grad has cleared the gradients. Fix the order, then launch a validation job.',file:'step.py',starter:`def train_step(model, loss, opt):
    loss.backward()
    opt.step()
    opt.zero_grad(set_to_none=True)
    return grad_norm(model)
`,tests:[['measures before the update',/norm = grad_norm\(model\)\n    opt\.step\(\)/],['returns the measured norm',/return norm$/m],['clears the gradients after stepping',/opt\.step\(\)\n    opt\.zero_grad\(set_to_none=True\)/]],fault:'norm_cleared'},
  lorainit:{id:'lorainit',label:'LoRA init',title:'Start the LoRA update at zero',brief:'LoRA adds a low-rank update B·A to frozen weights. Both factors start random here, so the update is not zero at step 0: the fine-tune starts from a damaged model, and its first eval scores 12 points below the base model. Fix the init, then launch a validation job.',file:'lora_init.py',starter:`def init_lora(A, B):
    nn.init.kaiming_uniform_(A, a=5 ** 0.5)
    nn.init.kaiming_uniform_(B, a=5 ** 0.5)
`,tests:[['starts the update at zero',/nn\.init\.zeros_\(B\)/],['randomizes A',/nn\.init\.kaiming_uniform_\(A, a=5 \*\* 0\.5\)/],['takes both factors',/def init_lora\(A, B\):/]],fault:'lora_rand'},
  allgatherdim:{id:'allgatherdim',label:'Gather axis',title:'Join sequence shards along the sequence',brief:'Sequence parallelism splits each sequence across 8 GPUs, and an all-gather rebuilds it before attention. Activations are laid out as batch, sequence, hidden. The shards are joined along the batch axis, so 4 sequences of 4,096 tokens come back as 32 sequences of 512, and attention never looks past 512 tokens. Fix the join, then launch a validation job.',file:'gather.py',starter:`def gather_seq(x_local, world_size):
    parts = [torch.empty_like(x_local) for _ in range(world_size)]
    dist.all_gather(parts, x_local)
    return torch.cat(parts, dim=0)
`,tests:[['joins the shards along the sequence',/return torch\.cat\(parts, dim=1\)/],['collects every rank',/dist\.all_gather\(parts, x_local\)/],['makes one buffer per rank',/parts = \[torch\.empty_like\(x_local\) for _ in range\(world_size\)\]/]],fault:'gather_batch'},
  initbcast:{id:'initbcast',label:'Replica init',title:'Start every replica from the same weights',brief:'A hand-written data-parallel loop averages gradients across 8 GPUs but never syncs the weights. Each replica is seeded with its rank, so all 8 start from different weights, apply the same averaged updates and never agree: evals depend on which GPU runs them. Fix the seed, then launch a validation job.',file:'replica.py',starter:`def build_replica(rank, make_model):
    torch.manual_seed(1234 + rank)
    return make_model()
`,tests:[['seeds every replica the same',/torch\.manual_seed\(1234\)$/m],['builds the model after seeding',/return make_model\(\)/],['takes the rank',/def build_replica\(rank, make_model\):/]],fault:'seed_rank'},
  pplbase:{id:'pplbase',label:'Perplexity base',title:'Exponentiate a loss in nats with e',brief:'PyTorch’s cross-entropy is in nats. The report turns a mean loss of 2.30 into perplexity with base 2, giving 4.9 where the model’s perplexity is 10.0, so it looks better than a published baseline it trails. Fix the base, then launch a validation job.',file:'ppl.py',starter:`def perplexity(mean_nll):
    # mean_nll: cross-entropy in nats per token
    return 2 ** mean_nll
`,tests:[['exponentiates nats with e',/return math\.exp\(mean_nll\)$/m],['reads the loss in nats',/# mean_nll: cross-entropy in nats per token/],['takes the mean loss',/def perplexity\(mean_nll\):/]],fault:'ppl_base2'},
  maskaftersm:{id:'maskaftersm',label:'Mask before softmax',title:'Mask the scores, not the probabilities',brief:'Attention zeroes masked positions after the softmax, so each row’s weights no longer sum to 1: early tokens, which see only a few keys, keep as little as 5% of their attention, and the outputs shrink. Fix the mask, then launch a validation job.',file:'attend.py',starter:`def attend(scores, mask, v):
    p = scores.softmax(dim=-1)
    p = p.masked_fill(~mask, 0.0)
    return p @ v
`,tests:[['masks the scores before softmax',/scores = scores\.masked_fill\(~mask, float\('-inf'\)\)\n    p = scores\.softmax\(dim=-1\)/],['normalizes over the keys',/scores\.softmax\(dim=-1\)/],['weights the values',/return p @ v/]],fault:'mask_late'},
  batchmean:{id:'batchmean',label:'Batch-mean accuracy',title:'Average over examples, not batches',brief:'An eval of 1,000 questions runs in batches of 64, so the last batch holds 40. Accuracy is the mean of the per-batch accuracies, which gives that short batch the weight of a full one; on a test file sorted with the hardest questions last, the score is 1.5 points off. Fix the average, then launch a validation job.',file:'eval_acc.py',starter:`def eval_accuracy(batches):
    accs = [(p == y).float().mean() for p, y in batches]
    return sum(accs) / len(accs)
`,tests:[['counts correct answers over all examples',/correct = sum\(\(p == y\)\.sum\(\) for p, y in batches\)/],['divides by the number of examples',/return correct \/ sum\(len\(y\) for p, y in batches\)/],['takes the batches',/def eval_accuracy\(batches\):/]],fault:'acc_batches'},
  threshtest:{id:'threshtest',label:'Threshold on test',title:'Tune the threshold on validation',brief:'A safety classifier picks the threshold that maximizes F1 on the test set, then reports F1 on that same test set: 0.91. On fresh traffic it scores 0.84, because the threshold was fitted to the test labels. Fix the tuning, then launch a validation job.',file:'threshold.py',starter:`def report_f1(scores_val, y_val, scores_test, y_test):
    t = best_threshold(scores_test, y_test)
    return f1(scores_test > t, y_test)
`,tests:[['tunes the threshold on validation',/t = best_threshold\(scores_val, y_val\)$/m],['scores the test set',/return f1\(scores_test > t, y_test\)/],['takes both splits',/def report_f1\(scores_val, y_val, scores_test, y_test\):/]],fault:'thresh_test'},
  doubledecay:{id:'doubledecay',label:'Double decay',title:'Decay the weights once',brief:'The optimizer is AdamW with weight_decay=0.1. The loss also adds an L2 penalty of 0.1 times the squared weights, so the model is decayed twice, and through Adam’s scaling the L2 term hits rarely updated weights hardest. Validation loss sits 0.2 above the reference run. Fix the loss, then launch a validation job.',file:'loss.py',starter:`def train_loss(model, batch, wd=0.1):
    loss = model(batch).loss
    return loss + wd * sum((p ** 2).sum() for p in model.parameters())
`,tests:[['leaves decay to AdamW',/return loss$/m],['computes the model loss',/loss = model\(batch\)\.loss/],['keeps the decay setting',/wd=0\.1/]],fault:'decay_twice'},
  ddpprefix:{id:'ddpprefix',label:'DDP key prefix',title:'Strip the module. prefix when loading',brief:'A checkpoint saved from a DDP-wrapped model has every key prefixed with module.. Loading it into the plain model with strict=False matches no key and raises nothing, so the eval runs on random weights and scores 25% on a 4-choice test. Fix the load, then launch a validation job.',file:'load.py',starter:`def load_weights(model, path):
    state = torch.load(path, map_location='cpu')
    model.load_state_dict(state, strict=False)
`,tests:[['strips the DDP prefix',/k\.removeprefix\('module\.'\)/],['loads strictly',/model\.load_state_dict\(\{[^\n]*\}\)$/m],['loads onto the CPU first',/map_location='cpu'/]],fault:'ckpt_prefix'},
  maskdiag:{id:'maskdiag',label:'Mask diagonal',title:'Let each token attend to itself',brief:'The mask marks the positions each token may not attend to. With diagonal=0 it also blocks each token from itself, so the first token has nothing left to attend to, its softmax row is all −inf, and NaNs spread from step 1. Fix the mask, then launch a validation job.',file:'mask.py',starter:`def causal_mask(T):
    return torch.triu(torch.ones(T, T, dtype=torch.bool), diagonal=0)
`,tests:[['blocks only future positions',/torch\.triu\(torch\.ones\(T, T, dtype=torch\.bool\), diagonal=1\)/],['builds a T by T mask',/torch\.ones\(T, T, dtype=torch\.bool\)/],['takes the length',/def causal_mask\(T\):/]],fault:'mask_self'},
  rank0collective:{id:'rank0collective',label:'Collective on one rank',title:'Call the all-reduce on every rank',brief:'Logging runs an all-reduce inside if rank == 0. A collective must be called by every rank, so rank 0 waits forever for the other 7, and training hangs at the first log step with no error. Fix the logging, then launch a validation job.',file:'log_step.py',starter:`def log_metrics(loss, rank):
    if rank == 0:
        dist.all_reduce(loss)
        print(loss.item() / dist.get_world_size())
`,tests:[['every rank joins the all-reduce',/^    dist\.all_reduce\(loss\)\n    if rank == 0:/m],['prints on rank 0 only',/if rank == 0:\n        print/],['averages over the ranks',/loss\.item\(\) \/ dist\.get_world_size\(\)/]],fault:'collective_rank0'},
  advmaskpad:{id:'advmaskpad',label:'Masked whitening',title:'Whiten advantages over real tokens',brief:'PPO whitens advantages across the batch. Responses differ in length, so 40% of positions are padding with advantage 0, and they count in the mean and spread. Real tokens get a shifted, squashed advantage, and short answers are favoured. Fix the whitening, then launch a validation job.',file:'whiten.py',starter:`def whiten(adv, mask):
    mean, std = adv.mean(), adv.std()
    return (adv - mean) / (std + 1e-8) * mask
`,tests:[['takes the mean over real tokens',/mean = \(adv \* mask\)\.sum\(\) \/ mask\.sum\(\)/],['takes the spread over real tokens',/std = \(\(\(adv - mean\) \* mask\) \*\* 2\)\.sum\(\)\.div\(mask\.sum\(\)\)\.sqrt\(\)/],['zeroes padding afterwards',/\* mask$/m]],fault:'whiten_pad'},
  clipvalue:{id:'clipvalue',label:'Clip by value',title:'Clip the global norm, not each element',brief:'The recipe clips the global gradient norm to 1.0. The code clips each element to ±1.0 instead, which bends the update’s direction whenever a few elements are large, and a loss spike at step 4,000 never settles. Fix the clip, then launch a validation job.',file:'clip.py',starter:`def clip(model, max_norm=1.0):
    torch.nn.utils.clip_grad_value_(model.parameters(), max_norm)
`,tests:[['clips the global norm',/torch\.nn\.utils\.clip_grad_norm_\(model\.parameters\(\), max_norm\)/],['clips at 1.0',/max_norm=1\.0/],['takes the model',/def clip\(model, max_norm/]],fault:'clip_elems'},
  mcletter:{id:'mcletter',label:'Answer letter tokens',title:'Score the letter with its leading space',brief:'The prompt ends with “Answer:”, and the model’s next token is “ C”, with a leading space. The scorer compares the logits of the bare letters A to D, which rarely follow a colon, so its picks are close to chance: 31% for a model at 64%. Fix the token ids, then launch a validation job.',file:'choices.py',starter:`def choice_ids(tok):
    return [tok.encode(c, add_special_tokens=False)[0] for c in 'ABCD']
`,tests:[['scores the letter after a space',/tok\.encode\(' ' \+ c, add_special_tokens=False\)\[0\]/],['covers four options',/for c in 'ABCD'/],['takes the tokenizer',/def choice_ids\(tok\):/]],fault:'letter_space'},
  bestseed:{id:'bestseed',label:'Best seed',title:'Report the mean over seeds',brief:'A method is trained with 5 seeds, and the report gives the best one, 71.4. The baseline’s number is a mean over seeds, 68.9, so the comparison favours the new method by the seed-to-seed spread alone: its own mean is 69.2. Fix the report, then launch a validation job.',file:'report.py',starter:`def report(scores_by_seed):
    # one eval score per training seed, 5 seeds
    return max(scores_by_seed)
`,tests:[['reports the mean over seeds',/return sum\(scores_by_seed\) \/ len\(scores_by_seed\)/],['keeps every seed',/# one eval score per training seed, 5 seeds/],['takes the scores',/def report\(scores_by_seed\):/]],fault:'seed_max'},
  oldlogp:{id:'oldlogp',label:'PPO old log-probs',title:'Fix the old log-probs before the epochs',brief:'PPO reuses each batch for 4 epochs, comparing the current policy with the one that collected the data. The old log-probs are recomputed at the start of every epoch, so the ratio is always 1, clipping never acts, and later epochs push the policy far past the trust region. Fix the loop, then launch a validation job.',file:'ppo_loop.py',starter:`def ppo_epochs(policy, batch, epochs=4):
    for _ in range(epochs):
        old_logp = policy.logp(batch).detach()
        loss = ppo_loss(policy.logp(batch), old_logp, batch.adv)
        step(loss)
`,tests:[['fixes the old log-probs before the epochs',/old_logp = policy\.logp\(batch\)\.detach\(\)\n    for _ in range\(epochs\):/],['runs 4 epochs',/epochs=4/],['steps on the PPO loss',/step\(loss\)/]],fault:'logp_epoch'},
  refdropout:{id:'refdropout',label:'Reference dropout',title:'Put the reference model in eval mode',brief:'The KL penalty compares the policy with a frozen copy. The copy is left in training mode, so dropout changes its log-probs on every call, and the KL estimate jumps between 0.02 and 0.4 from batch to batch on the same data. Fix the reference, then launch a validation job.',file:'reference.py',starter:`def make_ref(policy):
    ref = copy.deepcopy(policy)
    ref.requires_grad_(False)
    return ref
`,tests:[['puts the reference in eval mode',/ref\.eval\(\)/],['freezes it',/requires_grad_\(False\)/],['copies the policy',/ref = copy\.deepcopy\(policy\)/]],fault:'ref_train'},
  posoff:{id:'posoff',label:'Position offset',title:'Count positions from 0',brief:'Learned position embeddings have one row for each of 2,048 positions, numbered 0 to 2,047. Positions are counted from 1, so every token is shifted by one and a full-length sequence asks for row 2,048, which does not exist: training crashes on the first full batch. Fix the positions, then launch a validation job.',file:'positions.py',starter:`def add_positions(x, pos_emb):
    T = x.size(1)
    pos = torch.arange(1, T + 1, device=x.device)
    return x + pos_emb(pos)
`,tests:[['counts positions from 0',/pos = torch\.arange\(T, device=x\.device\)/],['reads the sequence length',/T = x\.size\(1\)/],['adds the embeddings',/return x \+ pos_emb\(pos\)/]],fault:'pos_one'},
  savebarrier:{id:'savebarrier',label:'Save barrier',title:'Wait for the checkpoint before reloading',brief:'Rank 0 writes a checkpoint, and every rank then reloads it. The other 7 ranks do not wait for the write, so they read a missing or half-written file: some crash and some load stale weights. Fix the sync, then launch a validation job.',file:'reload.py',starter:`def save_and_reload(model, rank, path):
    if rank == 0:
        torch.save(model.state_dict(), path)
    model.load_state_dict(torch.load(path))
`,tests:[['waits for rank 0 to finish writing',/^    dist\.barrier\(\)\n    model\.load_state_dict/m],['writes on rank 0 only',/if rank == 0:\n        torch\.save/],['loads on every rank',/model\.load_state_dict\(torch\.load\(path\)\)/]],fault:'no_barrier'},
  pplmean:{id:'pplmean',label:'Corpus perplexity',title:'Pool the log-loss before you exponentiate',brief:'The eval set has 2,000 documents: long reports and many one-line titles. The metric averages each document’s perplexity, so a 6-token title at 400 counts as much as a 3,000-token report at 7, and the score reads 31 where the per-token perplexity is 8.2. Fix the metric, then launch a validation job.',file:'corpus_ppl.py',starter:`def corpus_ppl(docs):
    # one (total_nll, n_tokens) pair per document
    return sum(math.exp(nll / n) for nll, n in docs) / len(docs)
`,tests:[['pools the log-loss over every token',/return math\.exp\(sum\(nll for nll, n in docs\) \/ sum\(n for nll, n in docs\)\)/],['keeps one total per document',/# one \(total_nll, n_tokens\) pair per document/],['takes the documents',/def corpus_ppl\(docs\):/]],fault:'doc_mean'},
  rankmean:{id:'rankmean',label:'Pooled accuracy',title:'Pool counts across ranks, not ratios',brief:'Eval runs on 8 ranks, and the loader groups questions by length, so one rank scores 4,000 short questions and another 600 long ones. The metric all-reduces each rank’s accuracy and divides by 8, which weights every rank the same: it reads 74.1% where the pooled accuracy is 70.3%. Fix the metric, then launch a validation job.',file:'global_acc.py',starter:`def global_accuracy(correct, total):
    acc = torch.tensor(correct / total, device='cuda')
    dist.all_reduce(acc)
    return acc.item() / dist.get_world_size()
`,tests:[['sums answers and counts across ranks',/t = torch\.tensor\(\[correct, total\], device='cuda', dtype=torch\.float64\)\n    dist\.all_reduce\(t\)\n    return \(t\[0\] \/ t\[1\]\)\.item\(\)$/m],['all-reduces across ranks',/dist\.all_reduce\(/],['takes each rank’s counts',/def global_accuracy\(correct, total\):/]],fault:'rank_mean'},
  ffnact:{id:'ffnact',label:'FFN activation',title:'Put the activation between the projections',brief:'Each block’s feed-forward layer is two projections with nothing between them, so it collapses to one linear map and its 4× wide hidden layer adds no capacity. At the same step the model trails the reference run by 0.4 in loss. Fix the block, then launch a validation job.',file:'mlp.py',starter:`def mlp(x, up, down):
    h = up(x)
    return down(h)
`,tests:[['applies GELU between the projections',/h = F\.gelu\(up\(x\)\)/],['projects back down',/return down\(h\)/],['takes both projections',/def mlp\(x, up, down\):/]],fault:'ffn_linear'},
  attndrop:{id:'attndrop',label:'Attention dropout',title:'Drop attention weights after the softmax',brief:'Loss is NaN from the first step. Attention dropout runs on the masked scores before the softmax: a dropped −inf becomes −inf × 0, which is NaN, and a dropped real score becomes 0 instead of losing its weight. Fix the attention, then launch a validation job.',file:'attend.py',starter:`def attend(scores, v, mask, p=0.1):
    scores = scores.masked_fill(mask, float('-inf'))
    w = F.softmax(F.dropout(scores, p, training=True), dim=-1)
    return w @ v
`,tests:[['drops attention weights after the softmax',/w = F\.dropout\(F\.softmax\(scores, dim=-1\), p, training=True\)/],['masks before the softmax',/scores = scores\.masked_fill\(mask, float\('-inf'\)\)/],['mixes the values',/return w @ v/]],fault:'drop_logits'},
  schedresume:{id:'schedresume',label:'Scheduler resume',title:'Restore the scheduler with the optimizer',brief:'After a preemption at step 50,000 the run reloads its weights and optimizer, but the learning-rate scheduler starts again from step 0: the rate drops into warmup, climbs back to its 3e-4 peak, and loss jumps from 2.31 to 2.58. Fix the resume, then launch a validation job.',file:'load.py',starter:`def load(ckpt, model, opt, sched):
    model.load_state_dict(ckpt['model'])
    opt.load_state_dict(ckpt['opt'])
`,tests:[['restores the scheduler',/sched\.load_state_dict\(ckpt\['sched'\]\)/],['restores the optimizer',/opt\.load_state_dict\(ckpt\['opt'\]\)/],['restores the weights',/model\.load_state_dict\(ckpt\['model'\]\)/]],fault:'sched_reset'},
  grpolen:{id:'grpolen',label:'GRPO token mean',title:'Average the loss over tokens, not answers',brief:'GRPO averages each answer’s token losses before averaging the group, so every answer counts the same however long it is. A wrong 1,800-token answer spreads its penalty thin, and the mean answer length climbs from 600 to 1,900 tokens over 300 steps with no gain in accuracy. Fix the loss, then launch a validation job.',file:'grpo_loss.py',starter:`def grpo_loss(tok_loss, mask):
    per_seq = (tok_loss * mask).sum(-1) / mask.sum(-1)
    return per_seq.mean()
`,tests:[['averages over every real token in the batch',/per_tok = \(tok_loss \* mask\)\.sum\(\)\n    return per_tok \/ mask\.sum\(\)/],['masks padding',/tok_loss \* mask/],['takes token losses and the mask',/def grpo_loss\(tok_loss, mask\):/]],fault:'seq_mean'},
  nanskip:{id:'nanskip',label:'NaN step skip',title:'Clear the gradients on a skipped step',brief:'The step skips the update when the loss is not finite, as the recipe asks. One bad batch at step 9,120 gives a NaN loss, and every step after it is NaN too: the skipped step’s gradients are never cleared, so they are added into every later batch. Fix the step, then launch a validation job.',file:'train_step.py',starter:`def train_step(model, opt, batch):
    loss = model(batch).loss
    loss.backward()
    if torch.isfinite(loss):
        opt.step()
        opt.zero_grad()
`,tests:[['clears the gradients on every step',/        opt\.step\(\)\n    opt\.zero_grad\(\)/],['skips the update on a bad loss',/if torch\.isfinite\(loss\):/],['runs the backward pass',/loss\.backward\(\)/]],fault:'skip_grads'},
  lossema:{id:'lossema',label:'Smoothed loss log',title:'Correct the moving average’s zero start',brief:'The dashboard’s smoothed loss starts at 0.06 and climbs to 2.9 over the first 200 steps, so a healthy run looks as if it is diverging. The moving average starts from 0, and nothing corrects for that start, so early values are pulled toward 0. Fix the logger, then launch a validation job.',file:'log_loss.py',starter:`def log_loss(loss, state, beta=0.98):
    state['ema'] = beta * state.get('ema', 0.0) + (1 - beta) * loss
    return state['ema']
`,tests:[['corrects the zero start',/state\['n'\] = state\.get\('n', 0\) \+ 1\n    return state\['ema'\] \/ \(1 - beta \*\* state\['n'\]\)/],['keeps the moving average',/state\['ema'\] = beta \* state\.get\('ema', 0\.0\) \+ \(1 - beta\) \* loss/],['smooths over about 50 steps',/beta=0\.98/]],fault:'zero_ema'},
  seedorder:{id:'seedorder',label:'Seed order',title:'Seed before you build the model',brief:'Two runs of the same config with seed 1234 start from different weights, and their losses differ by 0.05 at step 1,000, so a 0.03 gain from an ablation cannot be told from noise. The seed is set after the model is built, so initialization draws from an unseeded generator. Fix the setup, then launch a validation job.',file:'build.py',starter:`def build(cfg, seed=1234):
    model = Transformer(cfg)
    torch.manual_seed(seed)
    return model
`,tests:[['seeds before building the model',/torch\.manual_seed\(seed\)\n    model = Transformer\(cfg\)/],['uses the configured seed',/seed=1234/],['returns the model',/return model/]],fault:'seed_after'},
  routernoise:{id:'routernoise',label:'Router noise at eval',title:'Add router noise only in training',brief:'Noisy top-k gating adds random noise to the router logits to spread load during training. The noise is also added at evaluation, so the same prompt goes to different experts on each run and the benchmark score moves by 1.4 points between identical evals. Fix the router, then launch a validation job.',file:'route.py',starter:`def route(logits, training, k=2, noise=1.0):
    logits = logits + noise * torch.randn_like(logits)
    return logits.topk(k, dim=-1).indices
`,tests:[['adds noise only in training',/    if training:\n        logits = logits \+ noise \* torch\.randn_like\(logits\)/],['picks the top 2 experts',/logits\.topk\(k, dim=-1\)\.indices/],['takes the mode',/def route\(logits, training, k=2, noise=1\.0\):/]],fault:'router_noise'},
  zeroinit:{id:'zeroinit',label:'Zero init',title:'Break the symmetry at initialization',brief:'Every linear weight starts at zero, so the units in each layer compute the same output, receive the same gradient and stay identical. Loss starts at 10.8, the log of the 50,000-token vocabulary, and stalls near 7.6. Fix the initialization, then launch a validation job.',file:'init.py',starter:`def init_weights(module):
    if isinstance(module, nn.Linear):
        nn.init.zeros_(module.weight)
        nn.init.zeros_(module.bias)
`,tests:[['draws weights at random',/nn\.init\.normal_\(module\.weight, std=0\.02\)/],['zeroes the biases',/nn\.init\.zeros_\(module\.bias\)/],['initializes linear layers',/if isinstance\(module, nn\.Linear\):/]],fault:'zero_w'},
  pairshuffle:{id:'pairshuffle',label:'Pair shuffle',title:'Shuffle preference pairs together',brief:'DPO trains on preference pairs: a chosen and a rejected answer to the same prompt. The loader shuffles the chosen and rejected lists separately, so nearly every pair now sets one prompt’s answer against another prompt’s, and preference accuracy on held-out pairs stays at 51%. Fix the shuffle, then launch a validation job.',file:'pairs.py',starter:`def shuffle_pairs(chosen, rejected):
    random.shuffle(chosen)
    random.shuffle(rejected)
    return list(zip(chosen, rejected))
`,tests:[['shuffles whole pairs',/pairs = list\(zip\(chosen, rejected\)\)\n    random\.shuffle\(pairs\)\n    return pairs/],['pairs chosen with rejected',/zip\(chosen, rejected\)/],['takes both lists',/def shuffle_pairs\(chosen, rejected\):/]],fault:'pair_split'},
  timeoutpass:{id:'timeoutpass',label:'Timeout as pass',title:'Count only exit code 0 as a pass',brief:'A code benchmark runs each solution’s unit tests with a 10-second limit. Solutions stuck in a loop are killed at the limit, their return code is None, and not None is True, so they count as passes: pass@1 reads 48% where the real figure is 41%. Fix the check, then launch a validation job.',file:'passed.py',starter:`def passed(proc):
    # proc.returncode is None if the test run was killed at the timeout
    return not proc.returncode
`,tests:[['passes only on exit code 0',/return proc\.returncode == 0/],['keeps the timeout note',/# proc\.returncode is None if the test run was killed at the timeout/],['takes the process',/def passed\(proc\):/]],fault:'timeout_pass'},
  nccldevice:{id:'nccldevice',label:'NCCL on CPU',title:'Give NCCL a GPU tensor',brief:'Each rank counts its tokens and all-reduces the count for the throughput log. The process group uses NCCL, which only moves GPU tensors, and the count is a CPU tensor, so step 1 stops with “No backend type associated with device type cpu”. Fix the count, then launch a validation job.',file:'tokens.py',starter:`def global_tokens(n_local):
    # process group uses the NCCL backend
    t = torch.tensor(n_local)
    dist.all_reduce(t)
    return t.item()
`,tests:[['puts the tensor on the GPU',/t = torch\.tensor\(n_local, device='cuda'\)/],['keeps the backend note',/# process group uses the NCCL backend/],['sums across ranks',/dist\.all_reduce\(t\)/]],fault:'cpu_tensor'},
  doublemean:{id:'doublemean',label:'Double mean',title:'Average the loss over the batch once',brief:'The run trains with SGD and momentum. cross_entropy already averages over the 512 examples, and the code divides by 512 again, so every gradient is 512 times too small and loss falls only from 6.9 to 6.7 in 2,000 steps. Fix the loss, then launch a validation job.',file:'batch_loss.py',starter:`def batch_loss(logits, targets):
    loss = F.cross_entropy(logits, targets)
    return loss / logits.size(0)
`,tests:[['averages over the batch once',/^    return loss$/m],['uses the mean cross-entropy',/loss = F\.cross_entropy\(logits, targets\)/],['takes logits and targets',/def batch_loss\(logits, targets\):/]],fault:'double_mean'},
  fp32logits:{id:'fp32logits',label:'bf16 logits',title:'Compute the loss on fp32 logits',brief:'The model is cast to bf16 for training. Its 128,000-way logits stay in bf16 through the cross-entropy, where 8 bits of mantissa round the log-sum-exp, and the loss curve is jagged and sits 0.05 above a run that upcasts the logits. Fix the loss, then launch a validation job.',file:'lm_loss.py',starter:`def lm_loss(hidden, lm_head, targets):
    # the model's weights and activations are bf16
    logits = lm_head(hidden)
    return F.cross_entropy(logits.flatten(0, 1), targets.flatten())
`,tests:[['computes the loss in fp32',/logits = lm_head\(hidden\)\.float\(\)/],['keeps the bf16 note',/# the model's weights and activations are bf16/],['flattens the tokens',/F\.cross_entropy\(logits\.flatten\(0, 1\), targets\.flatten\(\)\)/]],fault:'bf16_logits'},
  groupreshape:{id:'groupreshape',label:'Group reshape',title:'Group rewards by prompt',brief:'Rewards come prompt by prompt, 8 samples each, but they are reshaped as 8 rows of n_prompts, so each group holds one sample from 8 different prompts. Easy prompts then look like good answers and hard prompts like bad ones, and the policy learns which prompts are easy, not which answers are right. Fix the reshape, then launch a validation job.',file:'group_adv.py',starter:`def group_advantages(rewards, n_prompts, G=8):
    # rewards are ordered prompt by prompt: 8 samples for prompt 0, then prompt 1, ...
    r = rewards.view(G, n_prompts)
    adv = (r - r.mean(dim=1, keepdim=True)) / (r.std(dim=1, keepdim=True) + 1e-6)
    return adv.flatten()
`,tests:[['groups each prompt’s samples',/r = rewards\.view\(n_prompts, G\)$/m],['normalizes within each row',/\(r - r\.mean\(dim=1, keepdim=True\)\) \/ \(r\.std\(dim=1, keepdim=True\) \+ 1e-6\)/],['keeps the reward order note',/# rewards are ordered prompt by prompt/]],fault:'group_split'},
  evalsplit:{id:'evalsplit',label:'Eval split',title:'Evaluate on the test split',brief:'The fine-tuned model scores 93% on the eval, against 71% for the base model. The eval loads the train split, which the model was fine-tuned on, so it is graded on questions it has already seen with their answers. Fix the loader, then launch a validation job.',file:'load_eval.py',starter:`def load_eval(name):
    ds = load_dataset(name, split='train')
    return ds.shuffle(seed=0).select(range(1000))
`,tests:[['loads the test split',/load_dataset\(name, split='test'\)/],['samples 1,000 questions',/select\(range\(1000\)\)/],['shuffles with a fixed seed',/shuffle\(seed=0\)/]],fault:'train_split'},
  maxnewtok:{id:'maxnewtok',label:'Answer length cap',title:'Leave room for the reasoning',brief:'A math eval asks for step-by-step reasoning that ends with “The answer is N.” Generation stops after 32 new tokens, so most solutions are cut off before the answer and scored wrong: 12% where the same model scores 58% with room to finish. Fix the generation call, then launch a validation job.',file:'generate.py',starter:`def generate_answer(model, prompt_ids):
    # answers reason step by step, then end with "The answer is N."
    return model.generate(prompt_ids, max_new_tokens=32, do_sample=False)
`,tests:[['leaves room for the reasoning',/max_new_tokens=1024/],['decodes greedily',/do_sample=False/],['keeps the answer format note',/# answers reason step by step/]],fault:'short_gen'},
  fsdpoptim:{id:'fsdpoptim',label:'FSDP optimizer',title:'Build the optimizer after wrapping',brief:'Loss stays at 10.4 for 500 steps while the gradient norm looks healthy. The optimizer is built from the model’s parameters before FSDP wraps it, and FSDP then replaces those parameters with its own sharded, flattened ones, so the optimizer updates tensors the model no longer uses. Fix the setup, then launch a validation job.',file:'setup.py',starter:`def setup(model, lr=3e-4):
    opt = torch.optim.AdamW(model.parameters(), lr=lr)
    model = FSDP(model)
    return model, opt
`,tests:[['builds the optimizer after wrapping',/model = FSDP\(model\)\n    opt = torch\.optim\.AdamW\(model\.parameters\(\), lr=lr\)/],['wraps the model in FSDP',/FSDP\(model\)/],['returns both',/return model, opt/]],fault:'optim_before'},
  unevenshard:{id:'unevenshard',label:'Uneven batches',title:'Give every rank the same number of batches',brief:'The eval set has 1,604 items split across 8 ranks by stride, so ranks 0 to 3 get 201 and ranks 4 to 7 get 200. With batches of 8, the first four ranks run 26 batches and the others 25, and on step 26 four ranks wait forever at the all-reduce. Fix the sharding, then launch a validation job.',file:'shard.py',starter:`def make_loader(ds, rank, world, bs=8):
    shard = ds[rank::world]
    return DataLoader(shard, batch_size=bs)
`,tests:[['gives every rank the same number of items',/n = len\(ds\) \/\/ world \* world\n    shard = ds\[:n\]\[rank::world\]/],['shards by rank',/\[rank::world\]/],['batches by 8',/bs=8/]],fault:'uneven_shard'},
  optimepoch:{id:'optimepoch',label:'Optimizer reset',title:'Build the optimizer once',brief:'Loss jumps up at the start of every epoch, then recovers over a few hundred steps. A new AdamW is built at the top of each epoch, so its moment estimates restart at zero and its first steps are full-size moves in noisy directions. Fix the loop, then launch a validation job.',file:'train.py',starter:`def train(model, loader, epochs=3):
    for epoch in range(epochs):
        opt = torch.optim.AdamW(model.parameters(), lr=3e-4)
        for batch in loader:
            step(model, opt, batch)
`,tests:[['builds the optimizer once',/opt = torch\.optim\.AdamW\(model\.parameters\(\), lr=3e-4\)\n    for epoch in range\(epochs\):/],['loops over the batches',/for batch in loader:/],['steps with the optimizer',/step\(model, opt, batch\)/]],fault:'optim_epoch'},
  bestckpt:{id:'bestckpt',label:'Best checkpoint',title:'Keep the lowest validation loss',brief:'The run saves best.pt whenever validation improves, and the release ships that file. The comparison is backwards, so best.pt holds the checkpoint with the highest validation loss, from step 500, and the release is the worst model of the run. Fix the check, then launch a validation job.',file:'best.py',starter:`def maybe_save(model, val_loss, best):
    if val_loss > best:
        torch.save(model.state_dict(), 'best.pt')
        return val_loss
    return best
`,tests:[['keeps the lowest loss',/if val_loss < best:/],['saves the weights',/torch\.save\(model\.state_dict\(\), 'best\.pt'\)/],['returns the new best',/return val_loss\n    return best/]],fault:'best_flip'},
  residdrop:{id:'residdrop',label:'Residual dropout',title:'Drop the sublayer output, not the stream',brief:'Dropout is applied after the residual add, so it zeroes parts of the residual stream itself. Across 48 layers an element of the stream survives every layer only 0.9⁴⁸ of the time, about 0.6%, and training is far noisier than the recipe’s. Fix the block, then launch a validation job.',file:'block.py',starter:`def block(x, attn, p=0.1):
    return F.dropout(x + attn(x), p, training=True)
`,tests:[['drops the sublayer output only',/return x \+ F\.dropout\(attn\(x\), p, training=True\)/],['keeps the rate',/p=0\.1/],['takes the attention sublayer',/def block\(x, attn, p=0\.1\):/]],fault:'drop_resid'},
  routerdetach:{id:'routerdetach',label:'Router detach',title:'Let gradients reach the router',brief:'The router’s weights never change: its gradient norm is exactly 0 from step 1, so tokens keep the experts they got at initialization. The router probabilities are detached before they weight the expert outputs, so no gradient flows back into the router. Fix the routing, then launch a validation job.',file:'moe.py',starter:`def moe_out(x, router, experts, k=2):
    probs = router(x).softmax(-1).detach()
    w, idx = probs.topk(k, dim=-1)
    return combine(experts, x, idx, w)
`,tests:[['lets gradients reach the router',/probs = router\(x\)\.softmax\(-1\)$/m],['picks the top 2 experts',/w, idx = probs\.topk\(k, dim=-1\)/],['weights the expert outputs',/return combine\(experts, x, idx, w\)/]],fault:'router_detach'},
  vtarget:{id:'vtarget',label:'Value target',title:'Train the value head on returns',brief:'The value head is trained to predict the advantages, which sit near zero, instead of the returns. Its predictions shrink toward 0, so the next advantages are just the returns, the baseline stops cutting variance, and reward climbs half as fast. Fix the value loss, then launch a validation job.',file:'value_loss.py',starter:`def value_loss(values, advantages, returns):
    return ((values - advantages) ** 2).mean()
`,tests:[['regresses values on returns',/return \(\(values - returns\) \*\* 2\)\.mean\(\)/],['takes the returns',/def value_loss\(values, advantages, returns\):/],['uses a squared error',/\*\* 2\)\.mean\(\)/]],fault:'v_on_adv'},
  skipdenom:{id:'skipdenom',label:'Skipped answers',title:'Count unanswered questions as wrong',brief:'A model that rambles without a final answer on 30% of questions scores 81%. Outputs with no parseable answer are dropped before scoring, so the accuracy covers only the 70% it answered; over all questions it is 57%. Fix the metric, then launch a validation job.',file:'accuracy.py',starter:`def accuracy(preds, golds):
    # parse() returns None when no answer can be found in the output
    scored = [(p, g) for p, g in zip(preds, golds) if parse(p) is not None]
    return sum(parse(p) == g for p, g in scored) / len(scored)
`,tests:[['divides by every question',/\/ len\(golds\)$/m],['keeps the parse note',/# parse\(\) returns None/],['counts matches',/sum\(parse\(p\) == g for p, g in scored\)/]],fault:'skip_denom'},
  bcastsrc:{id:'bcastsrc',label:'Broadcast source',title:'Broadcast from the rank that loaded',brief:'Only rank 0 loads the step 80,000 checkpoint, and the weights are then broadcast to the other ranks. The broadcast sends from rank 1, which never loaded anything, so every rank, rank 0 included, resumes from fresh weights and loss jumps back to 10.9. Fix the sync, then launch a validation job.',file:'sync.py',starter:`def sync_weights(model, rank, path):
    if rank == 0:
        model.load_state_dict(torch.load(path))
    for p in model.parameters():
        dist.broadcast(p.data, src=1)
`,tests:[['sends from the rank that loaded',/dist\.broadcast\(p\.data, src=0\)/],['loads on rank 0 only',/if rank == 0:\n        model\.load_state_dict/],['syncs every parameter',/for p in model\.parameters\(\):/]],fault:'bcast_src'},
  valloader:{id:'valloader',label:'Val loader',title:'Score every validation example',brief:'Validation loss jitters by 0.04 between epochs even when the weights barely change. The loader shuffles the 10,021 validation examples and drops the last partial batch, so each epoch scores a different 9,984 of them. Fix the loader, then launch a validation job.',file:'val_loader.py',starter:`def val_loader(ds, bs=64):
    return DataLoader(ds, batch_size=bs, shuffle=True, drop_last=True)
`,tests:[['keeps the last partial batch',/drop_last=False\)/],['batches by 64',/bs=64/],['builds a loader',/def val_loader\(ds, bs=64\):/]],fault:'val_drop'},
  freezescope:{id:'freezescope',label:'Freeze scope',title:'Freeze only the embeddings',brief:'The recipe freezes the token embeddings and trains the rest. The loop freezes every parameter in the model, so the optimizer has nothing to update: loss is flat at 2.84 from step 1 and the step time halves. Fix the freeze, then launch a validation job.',file:'freeze.py',starter:`def freeze_embeddings(model):
    for p in model.parameters():
        p.requires_grad = False
`,tests:[['freezes only the embeddings',/for p in model\.embed\.parameters\(\):/],['turns off gradients',/p\.requires_grad = False/],['takes the model',/def freeze_embeddings\(model\):/]],fault:'freeze_all'},
  attnvalues:{id:'attnvalues',label:'Attention values',title:'Mix the values, not the keys',brief:'Attention mixes the keys instead of the values, so the value projection never reaches the output: its gradient is exactly 0, and the model trails the reference run by 0.2 in loss. Fix the attention, then launch a validation job.',file:'attention.py',starter:`def attention(q, k, v):
    w = F.softmax(q @ k.transpose(-2, -1) / math.sqrt(q.size(-1)), dim=-1)
    return w @ k
`,tests:[['mixes the values',/return w @ v$/m],['scales by the head size',/math\.sqrt\(q\.size\(-1\)\)/],['normalizes over the keys',/dim=-1\)/]],fault:'mix_keys'},
  padmaskaxis:{id:'padmaskaxis',label:'Padding mask axis',title:'Mask padded keys, not queries',brief:'Padding tokens should be hidden as keys, so no real token attends to them. The mask is expanded along the query axis instead, so padded query rows become all −inf and turn NaN, while real tokens still attend to the padding. Fix the mask, then launch a validation job.',file:'pad_mask.py',starter:`def apply_pad_mask(scores, pad):
    # scores: (B, H, T, T) queries by keys; pad: (B, T), True at padding
    return scores.masked_fill(pad[:, None, :, None], float('-inf'))
`,tests:[['masks padded keys',/pad\[:, None, None, :\]/],['keeps the shape note',/# scores: \(B, H, T, T\) queries by keys/],['fills with -inf',/float\('-inf'\)/]],fault:'mask_queries'},
  prefties:{id:'prefties',label:'Tied pairs',title:'Drop pairs with tied rewards',brief:'Online DPO samples two answers per prompt and scores them with a 0 or 1 correctness reward. Half the pairs are ties, both right or both wrong, and the code still labels the first answer as chosen, so half the training signal is noise. Fix the pairing, then launch a validation job.',file:'pairs.py',starter:`def make_pairs(samples):
    # samples: (prompt, answer, reward) triples, two answers per prompt
    pairs = []
    for (p, a, ra), (_, b, rb) in samples:
        pairs.append((p, a, b) if ra >= rb else (p, b, a))
    return pairs
`,tests:[['drops tied pairs',/if ra != rb:\n            pairs\.append\(\(p, a, b\) if ra > rb else \(p, b, a\)\)/],['keeps the triple note',/# samples: \(prompt, answer, reward\) triples/],['returns the pairs',/return pairs/]],fault:'keep_ties'},
  passkgreedy:{id:'passkgreedy',label:'Greedy pass@k',title:'Sample the k attempts',brief:'pass@10 comes out equal to pass@1 on every problem: 31%. All 10 samples per problem are generated greedily, so they are 10 copies of the same answer. Fix the sampling, then launch a validation job.',file:'samples.py',starter:`def sample_solutions(model, prompt_ids, n=10):
    # pass@10 needs 10 independent samples per problem
    return [model.generate(prompt_ids, do_sample=False, max_new_tokens=512) for _ in range(n)]
`,tests:[['samples with temperature',/do_sample=True, temperature=0\.8/],['draws 10 samples',/n=10/],['keeps the sampling note',/# pass@10 needs 10 independent samples/]],fault:'greedy_k'},
  unusedparams:{id:'unusedparams',label:'Unused params',title:'Tell DDP some parameters sit out',brief:'On step 2 every rank stops with “Expected to have finished reduction in the prior iteration before starting a new one.” The auxiliary head runs only every fourth step, so on other steps its parameters get no gradient, and DDP waits for gradients that never come. Fix the wrapper, then launch a validation job.',file:'wrap.py',starter:`def wrap(model, rank):
    # the auxiliary head runs only on every fourth step
    return DDP(model, device_ids=[rank])
`,tests:[['lets DDP skip unused parameters',/find_unused_parameters=True/],['keeps the auxiliary head note',/# the auxiliary head runs only on every fourth step/],['places the model on its GPU',/device_ids=\[rank\]/]],fault:'unused_wait'},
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
`,tests:[['gives every rank the sum',/dist\.all_reduce\(t\)/],['keeps the tensor on the GPU',/device='cuda'/],['compares with the best',/return t\.item\(\) > best/]],fault:'reduce_dst'}
};
function ensureCodeLab(){
  state.codeLab ||= {version:CODE_LAB_VERSION,scenarioId:'amp',code:'',tests:[],jobs:[],nextJobId:1,scheduler:'slurm',fault:null,selectedJobId:null,review:null,history:[]};
  const c=state.codeLab;const s=CODE_SCENARIOS[c.scenarioId]||CODE_SCENARIOS.amp;if(!c.code)c.code=s.starter;c.jobs||=[];c.tests||=[];c.history||=[];
}
function codeScenario(){ensureCodeLab();return CODE_SCENARIOS[state.codeLab.scenarioId]||CODE_SCENARIOS.amp}
function codeScenarioSolved(id){const s=CODE_SCENARIOS[id],c=state.codeLab||{};return !!s&&(!!c.bugEvidence?.[id]||(c.jobs||[]).some(j=>j.scenarioId===id&&j.status==='completed'&&j.fault===s.fault))}
function codeScenarioClean(id){return codeScenarioSolved(id)&&!!(state.codeLab||{}).cleanFixes?.[id]}
// Debugger rank: a title from the share of Code Lab bugs fixed, shown beside PICK A BUG.
function codeDebuggerRank(fixed,total){const f=total?fixed/total:0;return f>=1?{id:'principal',label:'Principal debugger'}:f>=0.7?{id:'staff',label:'Staff debugger'}:f>=0.45?{id:'senior',label:'Senior debugger'}:f>=0.2?{id:'debugger',label:'Debugger'}:{id:'trainee',label:'Trainee'}}
// How many more fixed bugs reach the next debugger rank, or null at the top.
function codeRankBand(fixed,total){if(!total)return null;const cuts=[[0,'Trainee'],[0.2,'Debugger'],[0.45,'Senior'],[0.7,'Staff'],[1,'Principal']].map(([t,label])=>[Math.ceil(t*total-1e-9),label]);for(let i=1;i<cuts.length;i++){if(fixed<cuts[i][0])return{from:cuts[i-1][0],to:cuts[i][0],label:cuts[i][1],done:fixed-cuts[i-1][0],size:cuts[i][0]-cuts[i-1][0]}}return{from:total,to:total,label:'Principal',done:1,size:1}}
function codeRankBarHtml(fixed,total){const b=codeRankBand(fixed,total);if(!b)return '';const pct=Math.round(100*b.done/b.size);return `<div class="code-rank-bar" role="progressbar" aria-label="Progress to ${b.label}" aria-valuemin="0" aria-valuemax="${b.size}" aria-valuenow="${b.done}" data-code-rank-bar="${pct}"><i style="width:${pct}%"></i></div>`}
function codeRankNext(fixed,total){if(!total||fixed>=total)return null;for(const [t,label] of [[0.2,'Debugger'],[0.45,'Senior'],[0.7,'Staff'],[1,'Principal']]){const n=Math.ceil(t*total-1e-9);if(fixed<n)return{need:n-fixed,label}}return null}
// Today's pick: one unfixed bug per game day, stable while other bugs are fixed, and gone once it is paid for today.
function codeDailyPick(){const ids=Object.keys(CODE_SCENARIOS),d=Math.max(1,Math.floor(Number(state.day)||1));if(!ids.length||state.codeLab?.dailyPaid===d)return null;const n=ids.length,gcd=(a,b)=>b?gcd(b,a%b):a;let step=7;while(gcd(step,n)!==1)step++;const at=(d*step)%n;for(let k=0;k<ids.length;k++){const id=ids[(at+k)%ids.length];if(!codeScenarioSolved(id))return id}return null}
function codePickStreak(){const c=state.codeLab||{},d=Math.max(1,Math.floor(Number(state.day)||1)),n=Number(c.dailyStreak)||0;return c.dailyPaid===d||c.dailyPaid===d-1?n:0}
function codeLevelsHtml(active,native=false){const all=Object.values(CODE_SCENARIOS),fixed=all.filter(x=>codeScenarioSolved(x.id)).length,clean=all.filter(x=>codeScenarioClean(x.id)).length;const rank=codeDebuggerRank(fixed,all.length),next=codeRankNext(fixed,all.length),pick=codeDailyPick(),at=Math.max(0,all.findIndex(x=>x.id===active.id)),open=!!state.codeLab?.pickerOpen,topic=open?codePickerTopic():'';return `<section class="code-levels${open?' open':''}" aria-label="Code Lab bugs"><div class="code-levels-head"><span class="eyebrow">PICK A BUG<span class="code-rank" data-code-rank="${rank.id}"> · ${rank.label}</span>${next?`<span class="code-rank-next" data-code-rank-next="${next.need}"> · ${next.need} to ${next.label}</span>`:''}${codePickStreak()>=2?`<span class="code-pick-streak" data-code-pick-streak="${codePickStreak()}"> · ${codePickStreak()}-day pick streak</span>`:''}${(Number(state.codeLab?.cleanStreak)||0)>=2?`<span class="code-streak" data-code-streak="${Number(state.codeLab.cleanStreak)}"> · ${Number(state.codeLab.cleanStreak)} clean in a row</span>`:''}${(()=>{const c=state.codeLab||{},n=Number(c.fixToday)||0;return n>=2&&Number(c.fixDay)===(Number(state.day)||1)?`<span class="code-today" data-code-today="${n}"> · ${n} fixed today</span>`:''})()}</span><span class="code-levels-count" data-code-fixed="${fixed}">${fixed===all.length?`All ${all.length} fixed`:`${fixed} of ${all.length} fixed`}${clean?` · ${clean} clean`:''}</span></div>${codeRankBarHtml(fixed,all.length)}${open?codeTopicsHtml(all,native):''}<div class="code-level-row">${all.map((x,i)=>{const done=codeScenarioSolved(x.id),star=codeScenarioClean(x.id),on=x.id===active.id;return `<button class="code-level${on?' active':''}${done?' solved':''}${star?' clean':''}${x.id===pick?' pick':''}${Math.floor(i/3)===Math.floor(at/3)?'':' off-row'}${open&&topic&&codeScenarioTopic(x.id)!==topic?' off-topic':''}" data-code-level="${x.id}" aria-pressed="${on}" aria-label="Bug ${i+1}: ${esc(x.title)}${star?', fixed cleanly':done?', fixed':''}${x.id===pick?', today\'s pick':''}" ${native?`data-c-scenario="${x.id}"`:`onclick="codeSelectScenario('${x.id}')"`}><span class="code-level-n" aria-hidden="true">${star?'★':done?'✓':i+1}</span><b>${esc(x.label||x.title)}</b><small>${star?'Clean fix':done?'Fixed':on?'Open now':x.id===pick?'Today\'s pick':'Not fixed'}</small></button>`}).join('')}</div><button class="code-levels-more" type="button" aria-expanded="${open}" ${native?`data-c-action="levels" data-value="${open?'close':'open'}"`:`onclick="codeToggleLevels()"`}>${open?'Show fewer bugs':`All ${all.length} bugs`}<span aria-hidden="true">${open?' ▴':' ▾'}</span></button><div class="code-mission"><b>${esc(active.title)}</b><p>${esc(active.brief)}</p></div></section>`}
function codeOpen(){ensureCodeLab();state.view='codeLab';save();render()}
function codeClose(){state.view='company';save();render()}
function codeToggleLevels(){state.codeLab.pickerOpen=!state.codeLab.pickerOpen;save();render()}
function codeSelectScenario(id){const s=CODE_SCENARIOS[id];if(!s)return;const wasOpen=!!state.codeLab.pickerOpen;state.codeLab.scenarioId=id;state.codeLab.pickerOpen=false;state.codeLab.code=s.starter;state.codeLab.tests=[];state.codeLab.review=null;state.codeLab.fault=null;save();render();if(wasOpen)codeShowMission()}
// After a pick from the open phone list, bring the chosen bug's brief into view instead of leaving the page at the foot of the long list.
function codeShowMission(){setTimeout(()=>{const m=document.querySelector('.code-levels .code-mission');if(!m||typeof m.scrollIntoView!=='function')return;const calm=!!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;m.scrollIntoView({block:'start',behavior:calm?'auto':'smooth'})},0)}
// Topics for the open phone list: each bug's topic is its concept's domain.
const CODE_TOPICS=[['training','Training','Training'],['pretraining','Pretraining','Pretraining'],['post-training','Post-training','Post-training'],['distributed','Distributed','Distributed systems'],['evals','Evals','Evaluation'],['inference','Inference','Inference'],['data','Data','Data']];
function codeScenarioTopic(id){const d=window.frontierScenarioDomain?.(id);const t=CODE_TOPICS.find(x=>x[2]===d);return t?t[0]:null}
function codePickerTopic(){const t=state.codeLab?.pickerTopic;return CODE_TOPICS.some(x=>x[0]===t)?t:''}
function codeSetTopic(t){ensureCodeLab();if(CODE_TOPICS.some(x=>x[0]===t))state.codeLab.pickerTopic=t;else delete state.codeLab.pickerTopic;save();render()}
function codeNextUnsolvedId(){const all=Object.values(CODE_SCENARIOS),t=codePickerTopic(),at=Math.max(0,all.findIndex(x=>x.id===state.codeLab?.scenarioId));for(let k=1;k<=all.length;k++){const x=all[(at+k)%all.length];if(!codeScenarioSolved(x.id)&&(!t||codeScenarioTopic(x.id)===t))return x.id}return null}
function codeNextUnsolved(){const id=codeNextUnsolvedId();if(id)codeSelectScenario(id)}
function codeTopicsHtml(all,native){const t=codePickerTopic(),n={};for(const x of all){const k=codeScenarioTopic(x.id);if(k)n[k]=(n[k]||0)+1}const chip=(k,label,c)=>`<button type="button" class="code-topic${t===k?' on':''}" aria-pressed="${t===k}" data-code-topic="${k||'all'}" ${native?`data-c-action="topic" data-value="${k||'all'}"`:`onclick="codeSetTopic('${k||'all'}')"`}>${label}<span>${c}</span></button>`;const next=codeNextUnsolvedId(),ni=next?all.findIndex(x=>x.id===next):-1;return `<div class="code-topics" role="group" aria-label="Show bugs by topic">${chip('','All',all.length)}${CODE_TOPICS.filter(x=>n[x[0]]).map(x=>chip(x[0],x[1],n[x[0]])).join('')}</div>${next?`<button type="button" class="code-next-unfixed" data-code-next="${next}" ${native?'data-c-action="next-unsolved" data-value="1"':'onclick="codeNextUnsolved()"'}><span>Next unfixed: Bug ${ni+1} · ${esc(CODE_SCENARIOS[next].label||CODE_SCENARIOS[next].title)}</span><span aria-hidden="true">›</span></button>`:''}`}
function codeEdit(v){state.codeLab.code=v}
function codeRunTests(){ensureCodeLab();const s=codeScenario(),code=state.codeLab.code;state.codeLab.tests=s.tests.map(([name,rule])=>{let pass;if(rule instanceof RegExp)pass=rule.test(code);else if(typeof rule==='function')pass=!!rule(code);else if(name==='no rank skip')pass=!/if\s+rank\s*!=\s*7/.test(code);else pass=false;return {name,pass}});state.codeLab.history.push({day:state.day,type:'tests',scenario:s.id,passed:state.codeLab.tests.filter(x=>x.pass).length,total:state.codeLab.tests.length});save();render()}
function codeTestsPass(){return state.codeLab.tests.length>0&&state.codeLab.tests.every(x=>x.pass)}
function jobRankMap(world=32,tp=4,pp=4){return Array.from({length:world},(_,rank)=>({rank,node:Math.floor(rank/8),local:rank%8,tp:rank%tp,pp:Math.floor(rank/tp)%pp,dp:Math.floor(rank/(tp*pp))}))}
function injectFault(type){ensureCodeLab();state.codeLab.fault=type;const record=typeof activeIncidentRecord==='function'?activeIncidentRecord():null;if(record&&typeof recordTimeline==='function')recordTimeline(record,'player','fault_injected',{fault:type});save();render()}
const CODE_FAULT_FIX=(A=>({rank_nan:[/bfloat16|GradScaler\(|scaler\.scale\(loss\)\.backward\(\)/,[7,15]],oom:[/use_cache\s*=\s*False/,[13]],leak:[/masked_fill\(\s*future\s*,\s*float\(\s*["']-inf["']\s*\)\s*\)/],accum_scale:[/\(\s*loss\s*\/\s*len\(\s*micro_batches\s*\)\s*\)\.backward\(\)/],no_shift:[/logits\[\s*:\s*,\s*:-1\s*\]\s*,\s*tokens\[\s*:\s*,\s*1\s*:\s*\]/],sched_epoch:[/^ {12}scheduler\.step\(\)[ \t]*$/m],pad_loss:[/ignore_index\s*=\s*pad_id/],no_scale:[/\/\s*math\.sqrt\(\s*d\s*\)/],kv_pos:[/pos\s*=\s*torch\.tensor\(\[\s*cache_len\s*\]\)/],sample_dim:[/\(\s*logits\s*\/\s*temperature\s*\)\.softmax\(dim=-1\)/],clip_after:[/clip_grad_norm_\(model\.parameters\(\),\s*[\d.]+\)\s*\n\s*opt\.step\(\)/],decay_norms:[/\{'params':\s*no_decay,\s*'weight_decay':\s*0\.0\}/],same_order:[/set_epoch\(\s*epoch\s*\)/],stale_grads:[/opt\.step\(\)\s*\n\s*opt\.zero_grad\(set_to_none=True\)/],graph_leak:[/total \+= loss\.item\(\)/],fresh_optimizer:[/opt\.load_state_dict\(ckpt\['opt'\]\)/],right_pad:[/padding_side = 'left'/],all_ranks_save:[/if rank == 0:\s*\n\s*torch\.save\(state, path\)/],embed_size:[/model\.resize_token_embeddings\(len\(tok\)\)/],double_softmax:[/F\.cross_entropy\(logits\.view/],functional_dropout:[/training=self\.training/],inverted_mask:[/attn_mask=~pad\)/],clip_scaled:[/scaler\.unscale_\(opt\)\s*\n\s*torch\.nn\.utils\.clip_grad_norm_/],async_timing:[/torch\.cuda\.synchronize\(\)\s*\n\s*t1 = time\.perf_counter\(\)/],load_device:[/torch\.load\(path, map_location='cpu'\)/],head_split:[/x\.view\(B, T, n_heads, D\)\.transpose\(1, 2\)/],bf16_sum:[/dtype=torch\.float32/],non_contiguous_view:[/y = y\.(?:contiguous\(\)\.view|reshape)\(B, T, H \* D\)/],grad_sum:[/p\.grad \/= world_size/,A],softmax_dim:[/weights = (?:scores\.softmax\(dim=-1\)|torch\.softmax\(scores, dim=-1\))/],argmax_dim:[/preds = logits\.argmax\(dim=(?:-1|1)\)/],no_sampler:[/sampler = DistributedSampler\(dataset(?:, num_replicas=world_size, rank=rank)?\)/,A],prompt_loss:[/labels\[:, :prompt_len\] = -100/],temp_zero:[/if temperature == 0: return logits\.argmax\(dim=-1, keepdim=True\)/],no_eos:[/if next_id\.item\(\) == tokenizer\.eos_token_id: break/],kl_sign:[/reward = score - beta \* kl/],ppl_sum:[/return math\.exp\(total_nll \/ n_tokens\)/],ln_shape:[/self\.ln = nn\.LayerNorm\(d_model\)/,A],no_residual:[/x = x \+ self\.attn\(self\.ln1\(x\)\)/],pos_ids:[/pos = self\.pos_emb\(torch\.arange\(T, device=ids\.device\)\)/,A],topp_order:[/probs\.sort\(dim=-1, descending=True\)/],pool_pad:[/return summed \/ mask\.sum\(dim=1\)\.clamp\(min=1(?:e-9)?\)/],dpo_sign:[/margin = chosen_ratio - rejected_ratio/],gqa_repeat:[/k = k\.repeat_interleave\(n_rep, dim=1\)/],rms_sqrt:[/x = x \* torch\.rsqrt\(ms \+ eps\)/,A],glu_add:[/h = gate \* self\.w3\(x\)/],temp_mul:[/logits = logits \/ temperature/],ppo_max:[/return -torch\.min\(unclipped, clipped\)\.mean\(\)/],kd_t2:[/return F\.kl_div\(s, t, reduction='batchmean'\) \* (?:T \* T|T \*\* 2)/],rope_sign:[/rotated = torch\.cat\(\(-q2, q1\), dim=-1\)/],topk_first:[/logits\[logits < v\[\.\.\., \[-1\]\]\] = float\('-inf'\)/],rm_linear:[/loss = -F\.logsigmoid\(margin\)\.mean\(\)/],rep_div:[/scores = torch\.where\(scores < 0, scores \* penalty, scores \/ penalty\)/],init_std:[/nn\.init\.normal_\(module\.weight, mean=0\.0, std=0\.02\)/,A],adam_v:[/v = b2 \* v \+ \(1 - b2\) \* g \* g/,A],lora_scale:[/scale = alpha \/ r/],softmax_min:[/z = z - z\.max\(dim=-1, keepdim=True\)\.values/],kv_dim:[/cache_v = torch\.cat\(\(cache_v, v\), dim=2\)/],int8_mul:[/q = \(w \/ scale\)\.round\(\)\.clamp\(-127, 127\)/],nce_zero:[/labels = torch\.arange\(len\(img\)\)/],grpo_eps:[/return \(rewards - mean\) \/ \(std \+ 1e-4\)/,A],drop_scale:[/return x \* mask \/ \(1 - p\)/],smooth_eps:[/t = torch\.full\(\(len\(labels\), V\), eps \/ \(V - 1\)\)/],cos_neg:[/return floor \+ \(peak - floor\) \* 0\.5 \* \(1 \+ cos\)/,A],beam_len:[/return total \/ length \*\* alpha/],pack_eos:[/ids\.extend\(doc \+ \[eos_id\]\)/],mix_norm:[/p = \[weights\[n\] \/ sum\(weights\.values\(\)\) for n in names\]/,A],passk_bias:[/return 1 - comb\(n - c, k\) \/ comb\(n, k\)/],adam_bias:[/m_hat = m \/ \(1 - b1 \*\* t\)/,A],spec_ratio:[/ratio = p\[token\] \/ q\[token\]/],qf_flip:[/keep = \[d for d in docs if score\(d\) >= threshold\]/,A],gb_split:[/return global_batch \/\/ world_size/,A],bon_min:[/return max\(samples, key=lambda s: reward\(prompt, s\)\)/],se_var:[/se = \(p \* \(1 - p\) \/ n\) \*\* 0\.5/],ema_swap:[/e\.copy_\(decay \* e \+ \(1 - decay\) \* p\)/,A],lr_rank:[/return base_lr \* global_batch \/ base_batch/,A],gae_fwd:[/for t in reversed\(range\(len\(rewards\)\)\):/],z_linear:[/return ce \+ z_coef \* \(log_z \*\* 2\)\.mean\(\)/,A],cap_sat:[/return cap \* torch\.tanh\(logits \/ cap\)/],ece_unw:[/total \+= len\(b\) \/ len\(confs\) \* abs\(acc - conf\)/],bp_inv:[/return math\.exp\(1 - ref_len \/ cand_len\)/],lb_noN:[/return alpha \* n_experts \* \(f \* p\)\.sum\(\)/,A],tp_dim:[/shards = weight\.chunk\(world_size(, dim=0)?\)/,A],rloo_k:[/\(total - r\) \/ \(k - 1\)/],adamw_l2:[/p = p \* \(1 - lr \* wd\)/,A],flops_fwd:[/flops_per_token = 6 \* n_params/],chin_6:[/n_params = math\.sqrt\(compute \/ 120\)/],mfu_1gpu:[/return achieved \/ \((n_gpus \* peak_flops|peak_flops \* n_gpus)\)/],bubble_m:[/return \(n_stages - 1\) \/ \((n_microbatches \+ n_stages - 1|n_stages - 1 \+ n_microbatches|n_stages \+ n_microbatches - 1)\)/,A],zero_stage1:[/weights_and_grads = 4 \* n_params \/ world_size/,A],vote_max:[/return (Counter\(answers\)\.most_common\(1\)\[0\]\[0\]|max\(set\(answers\), key=answers\.count\))/],gnorm_sum:[/return (torch\.sqrt\(sum\(n \*\* 2 for n in norms\)\)|torch\.norm\(torch\.stack\(norms\)\)|torch\.stack\(norms\)\.norm\(\))/],kv_noV:[/per_token = 2 \* n_layers \* n_kv_heads \* head_dim \* bytes_per/],ai_inv:[/return flops \/ bytes_moved/],osm_scale:[/l_new = l \* math\.exp\(m - m_new\) \+ math\.exp\(x - m_new\)/],swa_future:[/return (\(j <= i\) & \(i - j < window\)|\(i - j < window\) & \(j <= i\))/],bpb_tok:[/return total_nll_nats \/ \(n_bytes \* math\.log\(2\)\)/],cap_k:[/return math\.ceil\(capacity_factor \* (n_tokens \* top_k|top_k \* n_tokens) \/ n_experts\)/,A],kl_k1sign:[/return (\(log_ratio\.exp\(\) - 1 - log_ratio\)|\(torch\.exp\(log_ratio\) - 1 - log_ratio\))\.mean\(\)/],warm_int:[/scale = min\(1, step \/ warmup_steps\)/],tok_batchmean:[/return sum\(s for s, n in batches\) \/ sum\(n for s, n in batches\)/],elo_sign:[/return 1 \/ \(1 \+ 10 \*\* \(\(r_b - r_a\) \/ 400\)\)/],recall_k:[/return hits \/ len\(relevant\)/],rr_zero:[/return 1 \/ \(i \+ 1\)/],gumbel_exp:[/g = -torch\.log\(-torch\.log\(u\)\)/],log_of_softmax:[/logp = (torch|F)\.log_softmax\(logits, dim=-1\)/],jac_contain:[/return len\(a & b\) \/ len\(a \| b\)/],pi_mul:[/return positions \/ scale/],seed_same:[/seed = base_seed \+ worker_id/],em_raw:[/return float\(normalize\(pred\) == normalize\(gold\)\)/],f1_prec:[/precision = common \/ len\(pred_toks\)/],cos_dot:[/\/ \(a\.norm\(dim=-1\) \* b\.norm\(dim=-1\)\)|F\.cosine_similarity\(a, b, dim=-1\)/],bos_dup:[/tokenizer\(text, add_special_tokens=False\)/],minp_abs:[/threshold = min_p \* probs\.max\(dim=-1, keepdim=True\)\.values/],ndcg_log:[/total \+= rel \/ math\.log2\(rank \+ 1\)/],sink_drop:[/return list\(range\(n_sink\)\) \+ recent/],mup_mul:[/return base_lr \/ ratio|return base_lr \* base_width \/ width/],ngram_one:[/return bool\(ngrams\(test_tokens, n\) & train_index\)/],adv_grad:[/advantages = \(returns - values\)\.detach\(\)/],tie_loss:[/return \(wins \+ 0\.5 \* ties\) \/ total/],scale_up:[/if found_inf:\n\s*return scale \* 0\.5/],fill_overflow:[/torch\.finfo\(scores\.dtype\)\.min/],slope_up:[/2 \*\* \(-8 \* \(i \+ 1\) \/ n_heads\)/],ring_half:[/return 2 \* \(n_gpus - 1\) \/ n_gpus \* size_bytes/],boot_perm:[/random\.choices\(scores, k=n\)/],beta_down:[/if kl > 1\.5 \* target:\n\s*beta = beta \* 2/],sync_every:[/contextlib\.nullcontext\(\) if last else model\.no_sync\(\)|model\.no_sync\(\) if not last else contextlib\.nullcontext\(\)/],attn_only:[/per_layer = 12 \* d_model \*\* 2/],neg_entropy:[/return -\(logp\.exp\(\) \* logp\)\.sum\(dim=-1\)\.mean\(\)/],abs_err:[/total \+= \(p - y\) \*\* 2/],kappa_den:[/\(p_observed - p_chance\) \/ \(1 - p_chance\)/],var_div:[/\/ \(var \*\* 0\.5 \+ 1e-8\)/],ctx_overrun:[/min\((?:requested, ctx_len - prompt_len|ctx_len - prompt_len, requested)\)/],gelu_half:[/return 0\.5 \* x \* \(1 \+ math\.tanh/],gns_sqrt:[/return trace_cov \/ grad_norm_sq\s*$/m],lion_nosign:[/p -= lr \* (?:torch\.sign\(c\)|c\.sign\(\))/],amdahl_swap:[/return 1 \/ \(serial \+ parallel_frac \/ n_gpus\)/],mix_linear:[/scaled = \[n \*\* alpha for n in sizes\]/],power_nosq:[/\(\(z_alpha \+ z_power\) \* sd \/ delta\) \*\* 2/],wsd_early:[/decay_start = int\(total \* \(1 - decay_frac\)\)/],orpo_logp:[/avg_logp - math\.(?:log1p\(-p\)|log\(1 - p\))/],minhash_denom:[/return matches \/ len\(sig_a\)\s*$/m],recomp_mult:[/return segments \+ n_layers \/ segments/],busbw_half:[/alg_bw \* 2 \* \(n_ranks - 1\) \/ n_ranks/],spearman_denom:[/6 \* d2 \/ \(n \* \(n \*\* 2 - 1\)\)/],simpo_len:[/r_w = beta \* logp_w \/ len_w/],bpe_min:[/return max\(counts, key=counts\.get\)/],nodecay_swap:[/if p\.ndim (?:< 2|<= 1):\s*\n\s*no_decay\.append\(p\)/],ipo_prec:[/h - (?:1 \/ \(2 \* tau\)|0\.5 \/ tau)\)/],ffn_width:[/hidden = (?:int\(8 \* d_model \/ 3\)|8 \* d_model \/\/ 3|int\(2 \* 4 \* d_model \/ 3\))/],rank_sum:[/return node_rank \* gpus_per_node \+ local_rank/],macro_micro:[/sum\(sum\(v\) \/ len\(v\) for v in by_cat\.values\(\)\) \/ len\(by_cat\)/],stop_cmp:[/return since_best >= patience/],mc_sum:[/score = sum\(logps\) \/ len\(logps\)/],rope_exp:[/base \*\* \(-2 \* i \/ dim\) for i in range\(dim \/\/ 2\)|base \*\* \(-i \/ dim\) for i in range\(0, dim, 2\)/],adam_bytes:[/^    optimizer = 12$/m],router_sum:[/weights \/ weights\.sum\(dim=-1, keepdim=True\)/],ngram_len:[/tuple\(tokens\[i:i \+ n - 1\]\) == prefix/],prec_recall:[/return tp \/ \(tp \+ fp\)\s*$/m],qk_axis:[/x\.pow\(2\)\.mean\(dim=-1, keepdim=True\)/],ratio_logs:[/\(new_logp - old_logp\)\.exp\(\)|torch\.exp\(new_logp - old_logp\)/],kv_clamp:[/return pos % window/],rank_len:[/return math\.ceil\(n_samples \/ world_size\)/],quant_global:[/scale = groups\.abs\(\)\.amax\(dim=1, keepdim=True\) \/ 7/],clip_oneway:[/F\.cross_entropy\(logits\.T, labels\)\) \/ 2/],doc_cross:[/causal & \(doc_ids\[:, None\] == doc_ids\[None, :\]\)/],clip_inner:[/loss\.backward\(\)\n    torch\.nn\.utils\.clip_grad_norm_\(model\.parameters\(\), 1\.0\)\n    opt\.step\(\)/],emb_scale:[/table\[tokens\] \* math\.sqrt\(d_model\)/],weight_freq:[/total \/ \(len\(counts\) \* c\)/],avg_sum:[/sum\(sd\[k\] for sd in state_dicts\) \/ len\(state_dicts\)/],prefix_key:[/return hash\(\(prefix, blk\)\)/],pos_pad:[/attention_mask\.long\(\)\.cumsum\(-1\) - 1/],hash_raw:[/sha1\(norm\.encode\(\)\)/],no_gen_prompt:[/return text \+ "<\|assistant\|>"/],vocab_odd:[/math\.ceil\(vocab_size \/ multiple\) \* multiple/],auc_norm:[/\(wins \+ 0\.5 \* ties\) \/ \(len\(pos_scores\) \* len\(neg_scores\)\)/],pos_runon:[/pos\.extend\(range\(n\)\)/],vclip_abs:[/old_v \+ \(v - old_v\)\.clamp\(-eps, eps\)/],adam_linear:[/math\.sqrt\(new_batch \/ base_batch\)/],ml_softmax:[/probs = torch\.sigmoid\(logits\)/],wer_hyp:[/errors \/ len\(ref\.split\(\)\)/],prod_underflow:[/sum\(math\.log\(p\) for p in token_probs\)/],sched_micro:[/opt\.step\(\)\n    sched\.step\(\)/],focal_flip:[/weight = \(1 - p_true\) \*\* gamma/],bf16_update:[/m\.sub_\(lr \* p\.grad\.float\(\)\)\n        p\.copy_\(m\)/],blocks_floor:[/return -\(-seq_len \/\/ block_size\)/],row_cat:[/return all_reduce\(partial\)$/m],chunk_split:[/md5\(chunk\.doc_id\.encode\(\)\)/],rm_pad:[/attention_mask\.sum\(1\) - 1\]/],fbeta_swap:[/\/ \(b2 \* p \+ r\)/],llrd_flip:[/decay \*\* \(n_layers - 1 - i\)/],unpaired_se:[/return d\.std\(\) \/ n \*\* 0\.5/],stop_any:[/if done\.all\(\):/],stride_double:[/new = start \+ len\(chunk\) - scored/],topp_first:[/probs = torch\.softmax\(logits \/ temperature, -1\)\n    keep = top_p_mask/],rope_values:[/k = apply_rope\(k, cos, sin\)\n    return F\.scaled_dot_product_attention\(q, k, v,/],eval_padded:[/\.reshape\(-1\)\[:dataset_len\]/],warmup_micro:[/total = n_batches \* epochs \/\/ accum_steps/],extract_first:[/Answer: \(\[ABCD\]\)/],trunc_head:[/ids = ids\[-max_len:\]/],stop_token:[/\.endswith\(stop\)/],mix_docs:[/counts = tokens_per_source$/m],ref_shared:[/copy\.deepcopy\(policy\)/],loss_sum:[/\/ world_size$/m],drop_keep:[/p=1 - keep_prob\)/],init_mul:[/std=std \/ scale\)$/m],norm_skip:[/lm_head\(ln_f\(h\)\)/],eot_cut:[/end \+ 1\]/],bias_ranks:[/return y \+ bias/],shots_test:[/random\.sample\(train, k\)/],judge_fixed:[/first=b, second=a\) == 'second'[^\n]*\n    return \(\w+ \+ \w+\) \/ 2(?:\.0)?$/m],betas_swap:[/betas=\(0\.9, 0\.999\)\)/],norm_cleared:[/loss\.backward\(\)\n    norm = grad_norm\(model\)\n    opt\.step\(\)/],lora_rand:[/nn\.init\.zeros_\(B\)/],gather_batch:[/torch\.cat\(parts, dim=1\)/],seed_rank:[/torch\.manual_seed\(1234\)$/m],ppl_base2:[/math\.exp\(mean_nll\)$/m],mask_late:[/masked_fill\(~mask, float\('-inf'\)\)\n    p = scores\.softmax/],acc_batches:[/return correct \/ sum\(len\(y\)/],thresh_test:[/t = best_threshold\(scores_val, y_val\)$/m],decay_twice:[/return loss$/m],ckpt_prefix:[/removeprefix\('module\.'\): v for k, v in state\.items\(\)\}\)$/m],mask_self:[/torch\.triu\(torch\.ones\(T, T, dtype=torch\.bool\), diagonal=1\)/],collective_rank0:[/^    dist\.all_reduce\(loss\)\n    if rank == 0:/m],whiten_pad:[/mean = \(adv \* mask\)\.sum\(\) \/ mask\.sum\(\)\n    std = \(\(\(adv - mean\) \* mask\)/],clip_elems:[/clip_grad_norm_\(model\.parameters\(\), max_norm\)/],letter_space:[/encode\(' ' \+ c/],seed_max:[/return sum\(scores_by_seed\) \/ len\(scores_by_seed\)/],logp_epoch:[/old_logp = policy\.logp\(batch\)\.detach\(\)\n    for _/],ref_train:[/ref\.eval\(\)/],pos_one:[/arange\(T, device/],no_barrier:[/^    dist\.barrier\(\)\n    model\.load_state_dict/m],doc_mean:[/math\.exp\(sum\(nll for nll, n in docs\) \/ sum\(n for/],rank_mean:[/dist\.all_reduce\(t\)\n    return \(t\[0\] \/ t\[1\]\)\.item\(\)$/m],ffn_linear:[/h = F\.gelu\(up\(x\)\)/],drop_logits:[/w = F\.dropout\(F\.softmax\(scores, dim=-1\)/],sched_reset:[/sched\.load_state_dict\(ckpt\['sched'\]\)/],seq_mean:[/per_tok = \(tok_loss \* mask\)\.sum\(\)\n    return per_tok \/ mask\.sum\(\)/],skip_grads:[/        opt\.step\(\)\n    opt\.zero_grad\(\)/],zero_ema:[/return state\['ema'\] \/ \(1 - beta \*\* state\['n'\]\)/],seed_after:[/torch\.manual_seed\(seed\)\n    model = Transformer/],router_noise:[/if training:\n        logits = logits \+ noise/],zero_w:[/nn\.init\.normal_\(module\.weight, std=0\.02\)/],pair_split:[/pairs = list\(zip\(chosen, rejected\)\)\n    random\.shuffle\(pairs\)/],timeout_pass:[/return proc\.returncode == 0/],cpu_tensor:[/torch\.tensor\(n_local, device='cuda'\)/],double_mean:[/^    return loss$/m],bf16_logits:[/logits = lm_head\(hidden\)\.float\(\)/],group_split:[/r = rewards\.view\(n_prompts, G\)$/m],train_split:[/split='test'/],short_gen:[/max_new_tokens=1024/],optim_before:[/model = FSDP\(model\)\n    opt = torch\.optim/],uneven_shard:[/n = len\(ds\) \/\/ world \* world\n    shard = ds\[:n\]\[rank::world\]/],optim_epoch:[/opt = torch\.optim\.AdamW\(model\.parameters\(\), lr=3e-4\)\n    for epoch/],best_flip:[/if val_loss < best:/],drop_resid:[/return x \+ F\.dropout\(attn\(x\)/],router_detach:[/probs = router\(x\)\.softmax\(-1\)$/m],v_on_adv:[/\(values - returns\) \*\* 2/],skip_denom:[/\/ len\(golds\)$/m],bcast_src:[/dist\.broadcast\(p\.data, src=0\)/],val_drop:[/drop_last=False\)/],freeze_all:[/for p in model\.embed\.parameters\(\):/],mix_keys:[/return w @ v$/m],mask_queries:[/pad\[:, None, None, :\]/],keep_ties:[/if ra != rb:\n            pairs\.append/],greedy_k:[/do_sample=True, temperature=0\.8/],unused_wait:[/find_unused_parameters=True/],seed_each_step:[/torch\.manual_seed\(1234 \+ step\)/],zero_inside:[/opt\.zero_grad\(\)\n    for mb in micro_batches:/],rope_q_only:[/q = apply_rope\(q, cos, sin\)\n    k = apply_rope\(k, cos, sin\)/],k_axes:[/k\.transpose\(-2, -1\)/],keep_all:[/if s\.reward == 1\]/],shots_all_a:[/return balanced_by_letter\(pool, k\)/],reduce_dst:[/dist\.all_reduce\(t\)/]}))([0,1,2,3,4,5,6,7]);
function launchDistributedJob(){ensureCodeLab();const c=state.codeLab,s=codeScenario(),id=`JOB-${String(c.nextJobId++).padStart(3,'0')}`,testsOk=codeTestsPass();const activeFault=c.fault||s.fault;let status='completed',failedRanks=[];const fx=CODE_FAULT_FIX[activeFault];if(!testsOk){status='failed-tests';}else if(activeFault==='desync'&&/if\s+rank\s*!=\s*7/.test(c.code)){status='hung';failedRanks=[7];}else if(activeFault==='train_mode'&&(!/^\s*model\.eval\(\)/m.test(c.code)||/model\.train\(/.test(c.code))){status='failed';failedRanks=[0];}else if(activeFault==='no_grad_forward'&&/no_grad|inference_mode|requires_grad_/.test(c.code)){status='failed';failedRanks=[0];}else if(activeFault==='inplace_saved'&&(/mul_\(/.test(c.code)||!/a = a \* 2/.test(c.code))){status='failed';failedRanks=[0];}else if(activeFault==='untied_head'&&(/clone\(/.test(c.code)||!/model\.lm_head\.weight = emb\s*(?:\n|$)/.test(c.code))){status='failed';failedRanks=[0];}else if(fx&&!fx[0].test(c.code)){status='failed';failedRanks=[...(fx[1]||[0])];}
  const job={id,day:state.day,scheduler:c.scheduler,status,scenarioId:s.id,fault:activeFault,failedRanks,command:c.scheduler==='slurm'?`srun --nodes=4 --gpus-per-node=8 torchrun --nproc-per-node=8 ${s.file}`:`kubectl create job atlas-${id.toLowerCase()} --image=frontier/train:latest`,ranks:jobRankMap(),metrics:status==='completed'?{mfu:57.8,loss:1.91,stepMs:412}:{mfu:21.4,loss:null,stepMs:null}};
  codeRewardFirstFix(c,s,job);c.jobs.unshift(job);c.selectedJobId=id;c.history.push({day:state.day,type:'job',jobId:id,status});if(typeof activeIncidentRecord==='function'&&typeof recordTimeline==='function'){const r=activeIncidentRecord();if(r)recordTimeline(r,'player','distributed_job_launched',{jobId:id,status,fault:activeFault})}save();render()}
function selectedJob(){ensureCodeLab();return state.codeLab.jobs.find(j=>j.id===state.codeLab.selectedJobId)||state.codeLab.jobs[0]||null}
// The first validated fix of each bug pays one research insight, the currency of the tech tree. Repeats and
// fixes of an injected fault pay nothing, so the reward follows learning, not grinding.
function codeRewardFirstFix(c,s,job){if(job.status!=='completed'||job.fault!==s.fault)return 0;c.rewarded||={};if(c.rewarded[s.id])return 0;c.rewarded[s.id]=job.day||state.day||1;state.research=(Number(state.research)||0)+1;job.reward=1;if(typeof log==='function')log(`Code Lab: first validated fix of ${s.label||s.title}. +1 research insight.`);if(!c.allFixedBonus&&Object.keys(CODE_SCENARIOS).every(id=>c.rewarded[id])){c.allFixedBonus=job.day||state.day||1;state.research+=CODE_ALL_FIXED_BONUS;job.bonus=CODE_ALL_FIXED_BONUS;if(typeof log==='function')log(`Code Lab: every bug fixed. +${CODE_ALL_FIXED_BONUS} research insights.`)}return 1}
// Fixing every Code Lab bug once pays a one-time bonus. It never expires and nothing is lost by waiting.
const CODE_ALL_FIXED_BONUS=3;
function codeRewardHtml(job){return (job?.reward?`<p class="code-reward" data-code-reward>+${Number(job.reward)} research insight for your first validated fix</p>`:'')+(job?.bonus?`<p class="code-reward" data-code-bonus>+${Number(job.bonus)} research insights: every Code Lab bug fixed</p>`:'')}
const CODE_FAULT_LOG={accum_scale:'micro_batches=4 grad_norm=6.88 expected≈1.72 loss_spikes=11 status=failed: every micro-batch adds a full-size gradient',train_mode:'heldout_loss run1=2.47 run2=2.31 run3=2.52 status=failed: dropout is active during evaluation',no_shift:'step=300 train_loss=0.02 heldout_loss=9.84 sample="the the the the" status=failed: each position is scored on the token it can already see',sched_epoch:'epoch=3 step=5400 lr=4.5e-07 planned_lr=3.0e-04 loss=6.91 status=failed: the schedule moved 3 times in 5,400 steps',pad_loss:'pad_share=0.71 loss=0.41 sample="Paris.<pad><pad><pad>" status=failed: 71% of the loss is spent predicting padding',no_scale:'d_head=128 attn_max_weight=0.99 attn_entropy=0.04 grad_norm_qk=3.1e-06 loss=7.21 status=failed: unscaled scores saturate the softmax',kv_pos:'prompt_tokens=412 decode_pos=[0,0,0,0] expected=[412,413,414,415] sample="Paris is is is is" status=failed: every generated token is placed at position 0',sample_dim:'batch=1 vocab=128256 max_prob=1.00 distinct_probs=1 sample="quartz ufe Hab 9031" status=failed: softmax ran over the batch, so every token is equally likely',clip_after:'step=18304 grad_norm_at_step=412.7 max_norm=1.0 loss=nan status=failed: clipping ran after opt.step(), so the spike was applied unclipped',decay_norms:'step=300000 ln_gain_mean=0.31 decayed_1d_params=184 loss=1.95 ref_loss=1.91 status=failed: weight decay is pulling LayerNorm gains and biases toward zero',same_order:'epoch=3 first_batch_ids=[88412,1203,55017] epoch0_first_batch_ids=[88412,1203,55017] status=failed: set_epoch(0) gives every epoch the same order',stale_grads:'step=4 grad_norm=[0.9,1.8,2.7,3.6] loss=3.42 status=failed: gradients were never cleared, so each step adds onto the last',graph_leak:'step=6000 host_mem_gb=41.8 step_ms=212 step0_ms=148 status=failed: total += loss keeps every loss tensor and its autograd history alive',fresh_optimizer:'step=120050 loss=2.61 loss_at_ckpt=2.10 adam_state_steps=50 status=failed: the optimizer restarted with empty moments',right_pad:'batch=8 prompt_lens=[41,17,9] new_token_after_pad=true status=failed: right padding puts pad tokens between the shorter prompts and their answers',all_ranks_save:'writers=64 save_s=540 ckpt_load=truncated_archive status=failed: every rank wrote the same file at once',embed_size:'vocab=32002 embedding_rows=32000 token_id=32000 status=failed: the tokenizer grew but the embedding table did not',double_softmax:'step=2000 loss=10.36 ln_vocab=10.37 grad_norm=1.2e-05 status=failed: cross_entropy got probabilities and applied softmax to them again',functional_dropout:'mode=eval eval_runs=3 accuracy=[61.2,63.4,59.8] status=failed: F.dropout stays on in eval unless training is passed',inverted_mask:'rows_all_masked=1 out=nan attn_on_pad=1.00 status=failed: a True in attn_mask means attend, so the padding mask was inverted',clip_scaled:'loss_scale=65536 grad_norm_seen=61000 true_grad_norm=0.93 clipped=every_step status=failed: clipping saw scaled gradients, so each update shrank to about 1/65536 of its size',async_timing:'host_ms=3.1 gpu_busy_ms=61.0 status=failed: the clock stopped when the kernels were queued, not when they finished',load_device:'gpu0_copies=8 gpu0_mem=80GB status=failed: torch.load put every rank\'s copy back on cuda:0, the device it was saved from',no_grad_forward:'step=0 status=failed: RuntimeError: element 0 of tensors does not require grad and does not have a grad_fn; the forward pass ran with gradients off',head_split:'loss=3.41 reference_loss=2.90 status=failed: view(B, H, T, D) cut the sequence into head-sized chunks, so each head attended over scrambled positions',lora_scale:'step=3000 adapter_delta=0.004 ref=0.016 status=failed: r / alpha scales the update by 0.5 instead of 2, so the adapter moves four times too little',softmax_min:'step=212 nan_rows=37 status=failed: after subtracting the minimum the largest logit equals the whole spread, and exp of anything above 88.7 overflows float32',kv_dim:'step=decode token=1 status=failed: dim=1 is the heads axis of (batch, heads, sequence, head_dim), so the new token cannot be appended there',int8_mul:'step=eval ppl=50257 ref=6.1 zero_weights=100% status=failed: multiplying by a scale near 0.0004 shrinks every weight below 0.5, so each one rounds to 0',nce_zero:'step=5000 recall_at_1=0.004 chance=0.004 status=failed: label 0 on every row teaches each image to pick the first caption in its batch, not its own',grpo_eps:'step=140 loss=nan status=failed: when every sample in a group gets the same reward, std is 0 and 0 / 0 is NaN',rope_sign:'step=eval ppl=57 ref=6.2 status=failed: without the minus sign the halves are swapped, not rotated, so q·k depends on where both tokens sit, not on how far apart they are',topk_first:'step=eval distinct_samples=1/20 status=failed: v[..., 0] is the largest logit, so only the top token survives the filter',rm_linear:'step=2000 reward_mean=11840 pair_acc=0.61 status=failed: a linear loss keeps paying for a bigger margin, so scores grow without bound',rep_div:'step=eval logit=-2.0 penalized=-1.54 status=failed: dividing a negative logit by 1.3 raises it, so the repeated token gets more likely',init_std:'step=0 loss=96.3 expected=10.8 status=failed: weights drawn with std 1.0 make the logits huge from the first step',adam_v:'step=1 loss=nan status=failed: v holds the plain gradient, so it goes negative and its square root is NaN',gqa_repeat:'step=eval ppl=41.2 ref=6.1 status=failed: query heads 0 to 3 read KV heads 0 to 3 instead of KV head 0, so groups get the wrong keys',rms_sqrt:'step=300 loss=nan status=failed: the norm divides by the mean square, so each token leaves at 1/RMS instead of RMS 1',glu_add:'step=eval loss=2.94 ref=2.11 status=failed: the gate is added to the up projection instead of multiplying it',temp_mul:'step=eval temperature=0.1 status=failed: multiplying shrinks the logits, so a low temperature flattens the distribution instead of sharpening it',ppo_max:'step=40 ratio_max=31.6 kl=4.8 status=failed: the max keeps the optimistic objective, so large ratios are never clipped',kd_t2:'step=1000 kd_grad/ce_grad=0.06 status=failed: soft-target gradients shrink by 1/T² = 1/16 without the T² factor',ln_shape:'step=0 status=failed: RuntimeError: Given normalized_shape=[1024], expected input with shape [*, 1024], but got input of size[8, 1024, 768]',no_residual:'step=2000 loss=7.91 embed_grad=1.1e-09 status=failed: the attention output replaces the residual stream instead of adding to it',pos_ids:'step=0 status=failed: IndexError: index out of range in self (token ids up to 50,256 used as positions in a 1,024-row table)',topp_order:'step=eval top_p=0.9 status=failed: the filter keeps the least likely tokens, so samples are mostly rare tokens',pool_pad:'step=eval recall@10=0.62 status=failed: pooled embeddings shrink with padding, so short documents lose dot-product comparisons',dpo_sign:'step=500 pref_acc=0.29 status=failed: the loss pushes the policy toward the rejected answer',no_sampler:'epoch=1 examples=1.2M expected=150K status=failed: every rank reads the whole dataset, so all eight see the same batches',prompt_loss:'step=200 status=failed: answer-token loss stuck at 2.91; labels keep the prompt and ignore the answer',temp_zero:'eval=repeatability status=failed: 3 runs at temperature 0 gave 3 different answers; temperature 0 is sampled at 1.0',no_eos:'eval=generate status=failed: 64 of 64 answers ran to max_new=256; decoding never checks the end-of-sequence token',kl_sign:'step=300 kl=41.7 status=failed: KL to the reference is added to the reward instead of subtracted',ppl_sum:'step=eval status=failed: OverflowError: math range error; math.exp(total_nll) with total_nll=1.84e6 over 640K tokens',softmax_dim:'probe=attention status=failed: per-query weight sums range 0.2 to 4.1, expected 1.0; softmax normalized over queries, not keys',untied_head:'params=163.0M expected=124.4M status=failed: lm_head is a separate copy of the embedding (50257 x 768 extra weights)',argmax_dim:'step=eval status=failed: RuntimeError: The size of tensor a (10) must match the size of tensor b (256) at non-singleton dimension 0',non_contiguous_view:'step=0 status=failed: RuntimeError: view size is not compatible with input tensor\'s size and stride; transpose left the heads non-contiguous',inplace_saved:'step=0 status=failed: RuntimeError: a variable needed for gradient computation was modified by an inplace operation (output 0 of SigmoidBackward0 is at version 1, expected 0)',grad_sum:'grad_norm=7.9x single_gpu status=failed: all_reduce summed the gradients of 8 ranks without dividing, so every step was 8 times too large',bf16_sum:'steps=20000 step_loss=2.30 logged_mean=0.051 status=failed: the bfloat16 total stopped growing at 1024',leak:'train_loss=0.03 heldout_loss=7.41 status=failed: attention reads tokens after the one it predicts',drop_scale:'step=eval train_mode_loss=2.90 eval_mode_loss=4.61 status=failed: training keeps 70% of each activation on average, so in eval mode every layer sees activations 1.43 times larger than it was trained on',smooth_eps:'step=1 loss=33190 target_row_sum=3200.8 status=failed: every one of the 32,000 tokens gets 0.1, so each target row sums to about 3,200 instead of 1',cos_neg:'step=75000 lr=-2.1e-4 loss=4.88 status=failed: cos(pi * t) is below 0 once t passes 0.5, so for the second half the optimizer steps uphill',beam_len:'step=eval mean_len=2.6 ref_len=21.4 bleu=4.1 status=failed: log-probabilities are negative, so multiplying by length ** alpha makes every longer beam score worse',pack_eos:'step=eval stopped_early=0% mean_len=512 status=failed: documents run straight into each other with no end-of-text token, so the model never sees one and never learns to emit it',mix_norm:'step=0 status=failed: ValueError: probabilities do not sum to 1, because the weights 60, 25 and 15 add up to 100',passk_bias:'step=eval problem=17 n=20 c=2 pass@10=0.651 exact=0.763 status=failed: 1 - (1 - c / n) ** k treats the 10 draws as independent with replacement, so it understates pass@k when n is small',adam_bias:'step=2 m_scale=-1.25 update_sign=-1 loss=11.2 status=failed: 1 - b1 * t is 1 - 1.8 = -0.8 at step 2, so the corrected momentum points the wrong way from then on',spec_ratio:'step=eval acc=0.48 baseline_acc=0.71 accept_rate=0.93 status=failed: q / p accepts the tokens the draft likes more than the target does, so outputs follow the 1B draft instead of the 70B model',qf_flip:'step=0 kept=41% sample_spam=0.80 status=failed: score(d) < threshold keeps the documents the classifier rates least like its reference text',gb_split:'step=1 local_batch=512 expected=64 status=failed: CUDA out of memory, because every rank loads the whole global batch instead of its 1/8 share',bon_min:'step=eval win_rate_vs_single=0.12 mean_reward=-1.9 status=failed: min keeps the answer the reward model likes least out of 16',se_var:'step=eval n=1000 acc=0.800 se=0.00016 bootstrap_se=0.0126 status=failed: p * (1 - p) / n is the variance of the mean, so the reported error bar is about 80 times too narrow',ema_swap:'step=4000 ema_vs_raw_diff=0.0000 eval_ema=61.2 eval_raw=61.2 status=failed: (1 - decay) * e + decay * p keeps 0.1% of the average, so the EMA copies the raw weights',lr_rank:'epoch=90 global_batch=8192 lr=0.0125 expected_lr=3.2 top1=0.71 status=failed: scaling by the 32 images on a single rank instead of the global 8,192 leaves the learning rate 256 times too small',gae_fwd:'step=120 adv_first_token=-0.02 adv_last_token=0.94 reward_at=last status=failed: the loop runs forward, so each advantage sums earlier TD errors and the end-of-sequence reward never reaches earlier tokens',z_linear:'step=20000 log_z=-38.4 ce=2.91 bf16_logit_step=0.25 status=failed: penalizing log Z rather than its square keeps pushing every logit down, so log Z slides away from 0',cap_sat:'step=500 tokens_near_top=31204 loss=11.0 status=failed: tanh(logits) saturates near a logit of 3, so cap * tanh(logits) maps every positive logit to almost 30',ece_unw:'step=eval bins=10 ece=1.80 status=failed: summing the gap of every bin without weighting by its share of samples counts a bin of 3 answers as much as a bin of 9,000 and can exceed 1',bp_inv:'step=eval cand_len=50 ref_len=100 bp=1.65 bleu_short=31.2 bleu_full=24.0 status=failed: exp(1 - c / r) is above 1 for short outputs, so the penalty rewards stopping early',lb_noN:'step=3000 experts=64 balance_loss=0.00016 top3_share=0.71 dropped_tokens=0.18 status=failed: without the factor of N the loss is 64 times too weak to push the router back toward balance',tp_dim:'step=0 rank=0..7 RuntimeError: mat1 and mat2 shapes cannot be multiplied (8x4096 and 512x16384) status=failed: chunking along dim 1 splits the input features, so each shard no longer matches the full input',rloo_k:'step=200 k=4 rewards=[1,1,1,1] advantages=[0.25,0.25,0.25,0.25] status=failed: dividing the other three rewards by k = 4 shrinks the baseline, so solved prompts still get a positive advantage',adamw_l2:'step=20000 wd=0.1 mean_weight_norm_high_v=41.2 mean_weight_norm_low_v=8.3 status=failed: adding wd * p to the gradient lets Adam divide the decay by sqrt(v), so weights with large gradients barely decay',flops_fwd:'step=plan params=7.0e9 tokens=1.4e12 flops=1.96e22 status=failed: 2N per token counts only the forward pass; the backward pass costs about twice as much, so training needs about 6N per token',chin_6:'step=plan compute=5.76e23 params=3.1e11 tokens=6.2e12 needed=1.15e25 status=failed: with D = 20N, C = 6ND becomes C = 120N^2, so dividing by 6 makes the model and its data both about 4.5 times too large',mfu_1gpu:'step=1200 gpus=64 tokens_per_sec=693000 mfu=29.4 status=failed: the achieved FLOPs come from all 64 GPUs but are divided by the peak of one, so utilization reads 64 times too high',bubble_m:'step=plan stages=8 microbatches=4 bubble=1.75 status=failed: a step has m + p - 1 slots per stage, so the idle share is (p - 1) / (m + p - 1) and can never pass 1',zero_stage1:'step=plan params=7.0e10 world=64 bytes_per_gpu=2.93e11 status=failed: stage 3 shards the bf16 weights and gradients as well as the optimizer states, but this keeps them whole on every rank',vote_max:'step=eval samples=40 votes={"12":31,"9":5,"7":4} picked=9 status=failed: max of the answer strings picks the largest string, not the most common answer',gnorm_sum:'step=900 tensors=300 grad_norm=40.1 clip=1.0 scale=0.025 status=failed: adding the norms of 300 tensors is not the norm of the whole gradient; the global norm is the root of the summed squares, about 2.3 here',kv_noV:'step=plan layers=80 kv_heads=8 head_dim=128 seq=8192 batch=32 kv_gb=42.9 status=failed: the cache holds a key and a value for every token in every layer, but this counts only one of them, so it books half the 85.9 GB needed',ai_inv:'step=plan m=n=k=4096 intensity=0.00073 ridge=295 verdict=memory-bound status=failed: arithmetic intensity is FLOPs per byte moved, but this divides bytes by FLOPs, so a 1,365 FLOP-per-byte matmul looks starved for bandwidth',osm_scale:'step=eval row=scores_0_to_10 sum=11.0 expected=1.58 weight_total=0.14 status=failed: each time the max rises the old sum was computed against the old max, so it must be multiplied by exp(m - m_new) before adding the new term',swa_future:'step=2000 train_loss=0.02 heldout_loss=7.3 future_attention=0.49 status=failed: abs(i - j) < window lets every query see the next 4,095 tokens as well as the previous ones',bpb_tok:'step=eval tokenizer_a_tokens=2.6e8 tokenizer_b_tokens=1.8e8 bpb_a=0.80 bpb_b=1.14 status=failed: dividing by tokens gives bits per token, which punishes the tokenizer that packs more text into each token',cap_k:'step=40 tokens=8192 experts=64 top_k=2 capacity=160 dropped=0.375 status=failed: top-2 routing sends every token to two experts, 16,384 assignments in all, but the slots were sized for 8,192',kl_k1sign:'step=300 kl_logged=-0.81 kl_k3=0.62 status=failed: log p_ref - log p_policy averages to minus the KL under policy samples, so the logged value is negative and the penalty rewards drift',warm_int:'step=1999 lr=0.0 step=2000 lr=3.0e-4 loss_spike=step_2014 status=failed: step // warmup_steps is integer division, so the scale is 0 until warmup ends and then jumps to 1 in one step',tok_batchmean:'step=eval batches=400 tokens=900..64000 loss_bs8=2.41 loss_bs32=2.26 status=failed: averaging per-batch means gives a batch of 900 tokens the same weight as one of 64,000',elo_sign:'step=leaderboard r_a=1300 r_b=1100 expected_a=0.24 status=failed: the exponent has the ratings the wrong way round, so the higher-rated model is expected to lose',recall_k:'step=eval k=10 relevant=2 found=2 recall=0.20 status=failed: dividing by k gives precision at k; recall divides by the number of relevant documents',rr_zero:'step=eval query=1 first_hit=0 status=failed: ZeroDivisionError: division by zero; enumerate counts from 0, but ranks start at 1',gumbel_exp:'step=eval p=[0.6,0.3,0.1] picked=[0.69,0.24,0.07] status=failed: -log(u) is exponential noise; argmax over logits plus Gumbel noise needs -log(-log(u)) to match the softmax',log_of_softmax:'step=880 logp_min=-inf loss=nan status=failed: softmax underflows to 0 for very unlikely tokens in fp32, and log(0) is -inf; log_softmax computes x - logsumexp(x) without that step',jac_contain:'step=dedup pairs=1.2e6 short_vs_long=1.00 dropped=40312 status=failed: dividing by len(a) measures how much of a sits inside b (containment), so a short page quoted by a long one scores 1.0; Jaccard divides by the union',pi_mul:'step=eval ctx=16384 max_pos=65536 trained_max=4096 ppl_8k=412 status=failed: multiplying by the scale pushes positions further past the trained range; interpolation divides, so 16,384 positions fit inside 0 to 4,096',seed_same:'step=audit workers=8 unique_crop_sequences=1 status=failed: every worker seeds NumPy with the same value, so all eight draw identical augmentations; add the worker id',em_raw:'step=eval n=10570 em=0.41 human_agree=0.78 status=failed: raw string equality fails on case, punctuation and articles; SQuAD-style scoring normalizes both strings first',f1_prec:'step=eval pred_len=60 gold_len=3 common=3 f1=1.00 status=failed: precision divides by the gold length, so it equals recall; precision is the share of predicted tokens that are right',cos_dot:'step=eval top1_long=0.91 recall_at_10=0.34 status=failed: a raw dot product grows with vector length, so large-norm embeddings win; cosine similarity divides by both norms',bos_dup:'step=data examples=52000 bos_at_0=52000 bos_at_1=52000 status=failed: the chat template already writes the BOS token, and tokenizing with special tokens on adds a second one',minp_abs:'step=sample steps=20000 all_masked=0.31 nan_samples=6200 status=failed: an absolute threshold of 0.1 removes every token when the distribution is flat; min-p multiplies min_p by the top token’s probability',ndcg_log:'step=eval queries=8000 zero_div=4960 dropped=0.62 status=failed: log2(1) is 0, so a relevant top result divides by zero; the DCG discount is log2(rank + 1)',sink_drop:'step=stream tokens=65536 window=1020 ppl_before_evict=9.1 ppl_after=318 status=failed: once the first tokens leave the cache, attention loses the sink it parks weight on; keep the first n_sink positions plus the recent window',mup_mul:'step=transfer proxy_width=256 width=4096 hidden_lr=0.16 diverged_at=40 status=failed: multiplying by the width ratio gives wide layers bigger steps; under μP with Adam the hidden learning rate scales as base_width / width',ngram_one:'step=audit questions=14042 flagged=0 spot_check_verbatim=yes status=failed: the test is cut into single tokens but the index holds 13-grams, so nothing can ever match; build the test n-grams with the same n',adv_grad:'step=rl iters=400 value_mean=58.2 max_return=1.0 status=failed: the policy loss sends gradient into the value head through the advantage and pushes every value up; detach the advantage',tie_loss:'step=eval prompts=1000 wins=300 ties=450 losses=250 win_rate=0.30 status=failed: ties were counted as losses, so two equal models would score far under 50%; count each tie as half a win',scale_up:'step=410 loss_scale=inf skipped_steps=400 status=failed: each overflow doubled the loss scale instead of halving it, so every later step overflows and its update is skipped',fill_overflow:'step=0 dtype=float16 status=failed: RuntimeError: value cannot be converted to type at::Half without overflow; -1e9 is far below float16’s lowest value of -65,504',slope_up:'step=eval n_heads=8 slopes=[2,4,8,16,32,64,128,256] attention_on_self=0.99 status=failed: positive exponents make the slopes grow, so the distance penalty swamps the content and every head attends only to its own token',ring_half:'step=plan gpus=64 grad_gb=14.0 booked_gb=13.8 measured_gb=27.6 status=failed: a ring all-reduce is a reduce-scatter and then an all-gather, and each sends (N - 1) / N of the buffer, so each GPU sends twice what was booked',boot_perm:'step=eval n=500 n_boot=1000 ci95=[0.712,0.712] width=0.000 status=failed: random.sample without replacement returns every score once in a new order, so each resample has the same mean',beta_down:'step=600 kl=38.2 target=6.0 beta=0.0004 status=failed: each time KL ran past 1.5 times the target the penalty was halved, so the policy drifted further from the reference every update',sync_every:'step=1200 micro_batches=8 allreduces_per_step=8 expected=1 comm_share=0.65 status=failed: DDP all-reduces after every backward unless the micro-batch runs inside model.no_sync()',attn_only:'step=plan layers=32 d_model=4096 planned_params=2.35e9 checkpoint_params=6.65e9 status=failed: each layer holds 4d² attention weights and 8d² MLP weights, two d by 4d matrices, and the plan counted only the attention',neg_entropy:'step=200 entropy=0.02 status=failed: the sum of p log p is minus the entropy, so the bonus rewarded certainty and the policy collapsed onto one answer',abs_err:'step=eval n=2000 honest_0.7=0.420 rounded_1.0=0.300 status=failed: mean absolute error is not a proper scoring rule, so rounding every forecast to 0 or 1 scores better than an honest 70%',kappa_den:'step=audit p_observed=0.90 p_chance=0.30 kappa=2.00 status=failed: kappa divides the agreement above chance by the most agreement possible above chance, 1 - p_chance, so it can never exceed 1',var_div:'step=900 reward_std=0.02 normalized_max=112.5 status=failed: dividing by the variance scales rewards by one over sigma squared, so a tight batch blows up instead of landing near unit scale',ctx_overrun:'step=serve ctx=8192 prompt=7000 requested=2048 failed_at=8192 status=failed: the prompt and the new tokens share one context window, so at most ctx_len - prompt_len new tokens fit',gelu_half:'step=parity x=3.0 ours=5.993 reference=2.996 status=failed: GELU is x times the normal CDF, whose tanh approximation is 0.5 times (1 + tanh(...)), so the missing half doubles every large activation',gns_sqrt:'step=study trace_cov=120 grad_norm_sq=0.04 b_crit=600 measured=3000 status=failed: the simple noise scale is the trace of the gradient covariance over the squared gradient norm, and dividing by the norm itself undercounts it fivefold',lion_nosign:'step=50 lr=3e-5 mean_update=4.1e-9 status=failed: Lion moves every weight by exactly lr times the sign of its update, and without the sign the step shrinks to the size of the gradient',amdahl_swap:'step=plan p=0.95 gpus=64 predicted=1.05x measured=15.4x status=failed: Amdahl divides only the parallel share by the GPU count, while the serial share stays the same on any number of GPUs',mix_linear:'step=mix en=1000B fr=30B sw=2B weights=0.969,0.029,0.002 status=failed: multiplying every size by alpha cancels out in the normalization, so the mix stays proportional to size instead of n to the power alpha',power_nosq:'step=plan sd=0.5 delta=0.02 n=70 needed=4900 status=failed: the standard error shrinks with the square root of n, so the number of questions grows with the square of the ratio',wsd_early:'step=10000 lr=peak*0.99 status=failed: decay_frac=0.1 should start the cooldown at step 90000, but the schedule began decaying after only 10% of training',orpo_logp:'step=40 or_loss=0.693 status=failed: log p minus log p is always 0, so chosen and rejected answers get the same log odds and the odds-ratio loss sits at log 2',minhash_denom:'step=dedup slots=128 matching=115 score=0.449 threshold=0.8 status=failed: the share of matching MinHash slots estimates Jaccard similarity, and dividing by both signature lengths halves every score',recomp_mult:'step=plan layers=64 segments=8 stored=520 status=failed: checkpointing keeps one activation per segment boundary plus one segment at a time, which is 8 + 64 / 8 = 16 layers, not 8 + 64 * 8',busbw_half:'step=nccl-check bytes=4GB time=25ms ranks=8 busbw=140GB/s expected=280GB/s status=failed: a ring all-reduce sends each byte through a reduce-scatter and an all-gather, so bus bandwidth carries a factor of 2(n-1)/n',spearman_denom:'step=agreement n=10 d2=30 rho=-1.000 status=failed: Spearman divides 6 times the squared rank gaps by n(n^2 - 1) = 990, which gives 0.818, not by n(n - 1) = 90',simpo_len:'step=600 len_chosen=612 len_rejected=188 status=failed: the chosen reward sums log-probabilities over every token while the rejected one averages them, so length alone moves the margin',bpe_min:'step=merge-1 pair=(q,z) count=1 status=failed: BPE merges the most frequent adjacent pair at each step, and min picks the rarest',nodecay_swap:'step=2000 ln_gain_mean=0.41 weight_norm=+38% status=failed: the matrices should get weight decay and the 1-D gains and biases should not, but the condition sends them to the opposite groups',ipo_prec:'step=800 tau=0.1 gap=0.05 target=5.0 status=failed: IPO regresses the log-ratio gap onto 1 / (2 tau) = 5, but 1 / 2 * tau evaluates left to right as tau / 2 = 0.05',ffn_width:'step=plan d_model=4096 hidden=16384 mlp_params=201M budget=134M status=failed: SwiGLU uses three d by h matrices, so matching a 4d GELU MLP needs h = 8d / 3, which rounds up to 11008, not 4d',rank_sum:'step=init nodes=2 gpus_per_node=8 duplicate_ranks=1..7 missing_ranks=9..15 status=failed: each node owns a block of gpus_per_node ranks, so a global rank is node_rank * gpus_per_node + local_rank',macro_micro:'step=report categories=57 largest=1534 status=failed: a macro average weighs every category equally, but this divides total correct answers by total questions, which is the micro average',stop_cmp:'step=eval-1 val_loss=2.91 since_best=0 patience=3 stop=True status=failed: early stopping should halt after patience checks without a new best, but since_best <= patience is true while the loss is still improving',mc_sum:'step=eval task=mc choices=4 picked_shortest=71% status=failed: summed log-probabilities fall with every extra token, so the shortest option wins whatever it says',rope_exp:'step=eval head_dim=128 slowest_wavelength=585 expected=54410 status=failed: RoPE frequencies are base^(-2i/d) for i < d/2, but base^(-i/d) stops at base^(-0.49), so no pair turns slowly enough for long distances',adam_bytes:'params=7.0e9 planned_gb=56 needed_gb=112 status=failed: bf16 weights and gradients take 4 bytes, but Adam also keeps an fp32 master copy and two fp32 moments, 12 more bytes per parameter',router_sum:'experts=64 top_k=2 gate_sum_mean=0.06 moe_out_rms=0.07 dense_out_rms=1.02 status=failed: the two kept softmax weights were never renormalized, so they add up to far less than 1',ngram_len:'no_repeat_ngram_size=3 banned_per_step=0 repeated_trigrams=41 status=failed: a 3-token window never equals a 2-token prefix, so nothing is ever banned',prec_recall:'flagged_harmless=0.40 reported_precision=0.97 true_precision=0.61 status=failed: tp / (tp + fn) is recall; precision divides by every flag, tp + fp',qk_axis:'step=8000 max_attn_logit=310 head_q_norm_max=41.7 status=failed: the RMS is taken across heads, so a single head can still grow without bound',ratio_logs:'logp_old=-2.10 logp_new=-2.00 ratio=0.95 expected=1.11 status=failed: dividing log-probabilities flips the ratio, so likelier tokens look less likely',kv_clamp:'window=4096 pos=6000 slot=4095 slots_written_after_4096=1 status=failed: min(pos, window - 1) sends every later token to the last slot; a rolling cache stores pos mod window',rank_len:'world=8 n=10007 per_rank=[1251,1251,1251,1251,1251,1251,1251,1250] status=hung: rank 7 left before the last all-reduce; pad every rank to ceil(n / world)',quant_global:'bits=4 outlier=12.0 scale=1.71 zero_share=0.93 ppl_fp16=5.7 ppl_int4=41.2 status=failed: one scale for the whole matrix lets a single outlier flatten every other weight',clip_oneway:'r@1_img2txt=0.71 r@1_txt2img=0.23 status=failed: only the image-to-caption cross-entropy is trained',doc_cross:'docs_per_seq=6.3 cross_doc_attn=0.18 single_doc_loss=+9% status=failed: the mask is causal but lets tokens attend across document boundaries',clip_inner:'micro_batches=8 max_norm=1.0 final_grad_norm=3.4 status=failed: clipping partial sums inside the loop does not bound the accumulated gradient',emb_scale:'d_model=2048 emb_rms=45.3 expected=1.0 step0_loss=31.2 ln_vocab=10.8 status=failed: embeddings are scaled by d_model, not sqrt(d_model)',weight_freq:'counts=[9500,500] weights=[0.95,0.05] unsafe_recall=0.12 status=failed: weights proportional to frequency favour the common class',avg_sum:'checkpoints=5 weight_scale=5.0x expected=1.0x eval_loss=nan status=failed: the tensors are summed, not averaged',prefix_key:'block=16 hit_rate=0.71 wrong_prefix_hits=0.38 status=failed: a block’s KV depends on every earlier token, but the key hashes only the block itself',pos_pad:'batch=8 max_len=40 prompt_len=12 first_position=28 expected=0 status=failed: positions count the padding, so left-padded prompts start late',hash_raw:'docs=2.0e9 removed=0.03 sampled_dupes=0.11 status=failed: the normalized text is built but the raw text is hashed',no_gen_prompt:'continues_user=0.37 writes_user_turn=0.12 status=failed: the prompt ends after the user turn, with no assistant header to answer from',vocab_odd:'vocab=50257 padded=50257 lm_head_tflops=96 matmul_peak=312 status=failed: an odd vocabulary keeps the output layer off the fastest kernels; pad to 50304',auc_norm:'pos=200 neg=800 pairs=160000 auroc=728.0 expected=0.91 status=failed: the pair count is divided by the positives alone',pos_runon:'seq_len=8192 docs_per_seq=6.1 first_pos_doc4=6012 expected=0 short_doc_loss=+4% status=failed: positions run on across document boundaries',vclip_abs:'returns=[-3.1,5.2] value_range=[-0.2,0.2] explained_var=0.02 status=failed: the clip bounds the value, not its change from the old value',adam_linear:'batch=64->1024 lr=1.6e-3 sqrt_rule=4.0e-4 loss=nan@287 status=failed: Adam was scaled with the linear SGD rule',ml_softmax:'labels=6 multi_label_share=0.18 max_joint_prob=0.5 recall_on_multi=0.31 status=failed: softmax makes labels compete; each needs its own sigmoid',wer_hyp:'ref_words=10 hyp_words=2 edits=8 wer=4.00 expected=0.80 status=failed: the edit count is divided by the hypothesis length',prod_underflow:'tokens=400 mean_p=0.1 prod=0.0 status=failed: math domain error, the product underflows before the log',sched_micro:'micro_batches=8 planned_steps=10000 schedule_done_at=1250 status=failed: the scheduler steps once per micro-batch, not once per optimizer step',focal_flip:'gamma=2 easy_weight=0.98 hard_weight=0.04 hard_recall=0.41 status=failed: p^gamma keeps easy examples and shrinks hard ones',bf16_update:'dtype=bf16 lr=1e-5 updates_lost=0.83 weight_drift=0.001 status=failed: updates smaller than half a bf16 step round away',blocks_floor:'seq_len=1000 block=16 blocks=62 tokens_fit=992 status=failed: 8 tokens wrote past the allocated blocks',row_cat:'tp=4 hidden=4096 out_dim=16384 status=failed: row-parallel partial sums were concatenated, not all-reduced',chunk_split:'chunk=512 docs_in_both=0.71 test_loss_gap=-12% status=failed: chunks of one document land in both splits',rm_pad:'padding=right short_rows=0.94 pair_acc=0.51 status=failed: the reward is read at a pad token',fbeta_swap:'beta=2 p=0.9 r=0.5 f2=0.78 expected=0.56 status=failed: beta squared weights precision instead of recall',llrd_flip:'layers=24 decay=0.9 lr_bottom=2e-5 lr_top=1.8e-6 acc=0.84 status=failed: the decay shrinks the top layers instead of the bottom ones',unpaired_se:'n=1000 gap=1.2 se_unpaired=0.82 se_paired=0.31 status=failed: the error bar ignores that both models answered the same questions',stop_any:'batch=32 finished=1 cut_off=31 shortest=12 status=failed: generation stopped when the first row finished',stride_double:'tokens=100000 window=1024 stride=512 scored=199,000 ppl=14.2 expected=11.8 status=failed: overlapping windows count most tokens twice',topp_first:'temperature=0.7 top_p=0.9 nucleus=40 expected=12 status=failed: the nucleus was picked before temperature',rope_values:'rope=q,k,v val_loss=+0.15 status=failed: rotary embeddings were applied to the values',eval_padded:'examples=10003 world=8 per_rank=1251 repeated=5 status=failed: the sampler’s padding was counted in the accuracy',warmup_micro:'micro_batches=40000 accum=8 opt_steps=5000 warmup=1200 expected=150 status=failed: warmup was counted in micro-batches',extract_first:'replies=1000 parsed_A=0.91 acc=0.31 expected=0.68 status=failed: the pattern matched the A in Answer',trunc_head:'tokens=11500 max=8192 kept=first_8192 latest_turn=dropped status=failed: truncation kept the oldest tokens',stop_token:'stop=</answer> stop_tokens=4 stopped=0 mean_len=1024 status=failed: the stop string spans several tokens',mix_docs:'forum_docs=0.60 forum_tokens=0.15 books_docs=0.02 books_tokens=0.30 status=failed: sources were weighted by document count',ref_shared:'beta=0.1 loss=0.693 every_step kl_to_sft=14.2 status=failed: the reference model is the policy',loss_sum:'world=8 rank_loss=2.70 logged=21.6 status=failed: the all-reduce sum was logged as the loss',drop_keep:'keep_prob=0.9 dropout_p=0.9 kept=0.10 val_loss=4.8 status=failed: the keep rate was passed as the drop rate',init_mul:'n_layer=24 proj_std=0.139 expected=0.0029 resid_rms_last=41.0 status=failed: the residual projections were scaled up, not down',norm_skip:'n_layer=24 pre_ln=true final_norm=skipped h_rms=38.4 logit_std=29.0 status=failed: the residual stream reached the head unnormalized',eot_cut:'replies=500 eot_in_loss=0 stopped=0.02 mean_len=2048 status=failed: the end-of-turn token was left out of the loss',bias_ranks:'tp=8 bias_copies=8 status=failed: the bias was added on every rank before the all-reduce',shots_test:'shots=5 source=test own_answer_shown=0.005 acc=0.74 expected=0.66 status=failed: few-shot examples came from the test set',judge_fixed:'pairs=800 order=fixed win_first=0.71 win_second=0.52 status=failed: the judge saw the answers in one order only',betas_swap:'beta1=0.999 beta2=0.9 momentum_horizon=1000 variance_horizon=10 loss=3.9 status=failed: the Adam betas were swapped',norm_cleared:'steps=2000 logged_grad_norm=0.0 every_step true_norm_p99=14.2 status=failed: the norm was read after the gradients were cleared',lora_rand:'rank=16 delta_w_norm_step0=3.1 base_score=64 step0_score=52 status=failed: the LoRA update was not zero at the start',gather_batch:'sp=8 in=[4,512,4096] out=[32,512,4096] expected=[4,4096,4096] status=failed: the shards were joined along the batch axis',seed_rank:'world=8 replicas_match=false weight_diff_rank0_rank1=0.41 eval_spread=3.2 status=failed: each replica started from different weights',ppl_base2:'mean_nll=2.30 unit=nats reported_ppl=4.92 expected=9.97 status=failed: a loss in nats was raised to base 2',mask_late:'seq=1024 row_sum_min=0.05 row_sum_mean=0.50 status=failed: the mask was applied after the softmax',acc_batches:'n=1000 batch=64 last_batch=40 batch_mean_acc=0.703 example_acc=0.688 status=failed: the short last batch was weighted like a full one',thresh_test:'threshold_tuned_on=test reported_f1=0.91 fresh_f1=0.84 status=failed: the threshold was chosen with the test labels',decay_twice:'adamw_wd=0.1 l2_in_loss=0.1 val_loss=2.91 reference=2.71 status=failed: weight decay was applied twice',ckpt_prefix:'keys_in_ckpt=291 matched=0 missing=291 strict=False acc=0.25 status=failed: the checkpoint keys kept the DDP prefix',mask_self:'T=2048 row0_visible=0 nan_at_step=1 status=failed: the mask also blocked each token from itself',collective_rank0:'world=8 step=100 rank0=in_all_reduce ranks1_7=next_step timeout=1800s status=failed: only rank 0 entered the collective',whiten_pad:'pad_frac=0.40 adv_mean_real=0.31 adv_std_real=0.62 status=failed: padding was counted in the advantage statistics',clip_elems:'clip=value max=1.0 clipped_elems=0.3% cos_to_raw_grad=0.62 status=failed: elements were clipped instead of the global norm',letter_space:'prompt_end=Answer: next_top=space_C scored=bare_letters acc=0.31 expected=0.64 status=failed: the letters were scored without their leading space',seed_max:'seeds=5 reported=max 71.4 mean=69.2 baseline_mean=68.9 status=failed: the best seed was reported against a mean',logp_epoch:'epochs=4 ratio_mean=1.000 clip_frac=0.000 kl_after=0.31 status=failed: old log-probs came from the current policy each epoch',ref_train:'ref_mode=train dropout=0.1 kl_same_batch_std=0.12 status=failed: the reference model kept dropout on',pos_one:'max_len=2048 pos_range=1..2048 error=IndexError status=failed: positions were counted from 1',no_barrier:'world=8 ranks_loaded_before_write=5 errors=3 stale=2 status=failed: ranks read the checkpoint before rank 0 finished writing',doc_mean:'docs=2000 tokens=1.9M pooled=no ppl=31.0 token_ppl=8.2 status=failed: document perplexities were averaged instead of pooling the log-loss',rank_mean:'world=8 per_rank_n=600..4000 reported=74.1% pooled=70.3% status=failed: per-rank accuracies were averaged instead of pooling answers and counts',ffn_linear:'ffn=up_then_down act=none block=linear loss_gap=+0.41 status=failed: the feed-forward block had no activation between its projections',drop_logits:'step=1 loss=nan dropout_on=scores masked=-inf status=failed: dropout ran on the masked scores before the softmax',sched_reset:'resume_step=50000 sched_step=0 lr=6e-7_then_3e-4 expected_lr=1.1e-4 loss=2.58 status=failed: the scheduler state was not restored',seq_mean:'steps=300 mean_len=600_to_1900 acc_gain=0.2pt norm=per_answer status=failed: each answer was averaged first, so long wrong answers were under-penalised',skip_grads:'step=9120 loss=nan skipped=yes grads_cleared=no later_steps=nan status=failed: gradients from the skipped step were never cleared',zero_ema:'step=1 raw=2.91 smoothed=0.06 step=100 smoothed=2.49 status=failed: the moving average started at 0 with no bias correction',seed_after:'runs=2 seed=1234 init_equal=no loss_diff_at_1000=0.05 status=failed: the seed was set after the model was initialized',router_noise:'evals=3 same_prompts=yes expert_overlap=71% scores=61.2,62.6,61.9 status=failed: router noise was added at evaluation',zero_w:'init=zeros distinct_units=1 loss_at_0=10.82 loss_at_2000=7.6 status=failed: linear weights started at zero, so units never broke symmetry',pair_split:'pairs=40000 same_prompt=0.003% heldout_pref_acc=0.51 status=failed: chosen and rejected were shuffled separately',timeout_pass:'problems=164 timeouts=12 counted_as_pass=12 pass1=0.48 expected=0.41 status=failed: killed runs with no return code were counted as passes',cpu_tensor:'backend=nccl tensor_device=cpu error=RuntimeError status=failed: a CPU tensor was passed to an NCCL collective',double_mean:'optimizer=sgd batch=512 grad_scale=1/512 loss_at_2000=6.7 expected=3.4 status=failed: the loss was averaged over the batch twice',bf16_logits:'dtype=bf16 vocab=128000 loss_jitter=0.03 gap_vs_fp32=+0.05 status=failed: cross-entropy ran on bf16 logits',group_split:'prompts=64 G=8 prompts_per_group=8 adv_corr_with_difficulty=0.81 status=failed: rewards were grouped across prompts instead of within each prompt',train_split:'split=train overlap_with_finetune=100% score=0.93 test_score=0.74 status=failed: the eval loaded the training split',short_gen:'max_new_tokens=32 truncated=81% acc=0.12 acc_untruncated=0.58 status=failed: generations were cut off before the final answer',optim_before:'steps=500 loss=10.4 grad_norm=1.3 param_change=0 status=failed: the optimizer held parameters that FSDP had replaced',uneven_shard:'world=8 shard_sizes=201,200 batches=26,25 hang_at_step=26 status=failed: ranks ran different numbers of batches and blocked in a collective',optim_epoch:'epochs=3 loss_jump_at_epoch_start=+0.35 adam_state=reset_each_epoch status=failed: a new optimizer was built every epoch',best_flip:'saved_at_step=500 val_loss=3.91 lowest_val_loss=2.12_at_9000 status=failed: the checkpoint with the highest validation loss was kept',drop_resid:'layers=48 dropout_on=residual_stream survive_all=0.6% loss_noise=3.1x status=failed: dropout was applied after the residual add',router_detach:'router_grad_norm=0.0 router_weight_change=0 assignment_drift=0% status=failed: the router probabilities were detached',v_on_adv:'value_mean=0.02 return_mean=3.4 explained_var=-0.1 reward_slope=0.5x status=failed: the value head was trained on advantages instead of returns',skip_denom:'questions=1000 unparsed=300 reported=0.81 over_all=0.57 status=failed: unparseable answers were dropped from the denominator',bcast_src:'resume_step=80000 loaded_on=rank0 broadcast_src=1 loss=10.9 status=failed: weights were broadcast from a rank that never loaded the checkpoint',val_drop:'val_examples=10021 scored=9984 dropped=37_random jitter=0.04 status=failed: validation dropped a different partial batch each epoch',freeze_all:'trainable_params=0 loss=2.84_flat step_time=0.5x status=failed: every parameter was frozen, not just the embeddings',mix_keys:'value_proj_grad_norm=0.0 loss_gap=+0.22 status=failed: attention mixed the keys instead of the values',mask_queries:'pad_rows=nan attention_to_pad=0.18 status=failed: the padding mask was applied to queries instead of keys',keep_ties:'pairs=20000 ties=51% kept_with_winner=yes pref_acc=0.58 status=failed: tied pairs were kept with an arbitrary winner',greedy_k:'n=10 unique_per_problem=1 pass1=0.31 pass10=0.31 status=failed: the samples were greedy, so all ten were identical',unused_wait:'step=2 error=RuntimeError unused=aux_head status=failed: DDP waited for gradients from parameters that sat out this step',seed_each_step:'seed_calls=every_step dropout_masks_unique=1 crop_offsets_unique=1 heldout_turns_up_at=3000 status=failed: the seed was reset on every step',zero_inside:'micro_batches=4 grads_kept=1_of_4 effective_batch=8 expected=32 status=failed: gradients were cleared inside the micro-batch loop',rope_q_only:'rope_q=yes rope_k=no score_depends_on=absolute_position long_doc_loss=+0.15 status=failed: keys were not rotated',k_axes:'q=(8,16,1024,64) k_t=(8,1024,16,64) error=RuntimeError status=failed: the keys were transposed on the head and token axes',keep_all:'samples=8x7500 kept=100% wrong_kept=46% acc=0.49 before=0.54 status=failed: the filter kept every sample',shots_all_a:'shots=5 golds=A,A,A,A,A pred_A=46% gold_A=25% acc_drop=6pt status=failed: every few-shot example had the answer A',reduce_dst:'op=reduce dst=0 ranks_with_sum=1_of_8 stop_decisions=mixed status=failed: only rank 0 received the reduced value'};
function rankLog(job,r){if(!job)return'';if(job.status==='completed')return `rank=${r.rank} node=${r.node} tp=${r.tp} pp=${r.pp} dp=${r.dp} step=441201 loss=1.91 grad_norm=1.72 status=healthy`;if(job.fault==='oom'&&r.rank===13)return `rank=13 CUDA out of memory. Tried to allocate 6.4 GiB; reserved=77.1 GiB`;if(job.fault==='rank_nan'&&job.failedRanks.includes(r.rank))return `rank=${r.rank} loss=nan grad_norm=84.6 autocast=float16 status=failed`;if(job.fault==='desync'&&r.rank===7)return `rank=7 skipped backward; waiting peers at all_reduce bucket=18`;const fm=job.status==='failed'&&CODE_FAULT_LOG[job.fault];if(fm)return `rank=${r.rank} ${fm}`;return `rank=${r.rank} waiting at collective peer_failure=${job.failedRanks.join(',')||'unknown'}`}
function codeRestoreCheckpoint(){const job=selectedJob();if(!job)return;job.recovery={...(job.recovery||{}),checkpoint:'ckpt-441000',verified:true,restored:true,replay:'pending'};save();render()}
function codeReplayCheckpoint(){const job=selectedJob();if(!job?.recovery?.restored)return;job.recovery.replay=codeTestsPass()?'pass':'fail';if(typeof activeIncidentRecord==='function'&&typeof recordTimeline==='function'){const r=activeIncidentRecord();if(r)recordTimeline(r,'player','checkpoint_replay',{jobId:job.id,result:job.recovery.replay})}save();render()}
function npcCodeReview(id){ensureCodeLab();const e=typeof npcById==='function'?npcById(id):null;if(!e)return;const pass=codeTestsPass(),domain=codeScenario().id==='sync'?'distributed':codeScenario().id==='evalmode'?'evaluation':codeScenario().id==='pad'?'post-training':['kvpos','sample'].includes(codeScenario().id)?'inference':'training';const skill=e.skills?.[domain]||3;let text;if(skill>=8&&pass)text='The deterministic tests are clean. I would still validate rank-local logs and one checkpoint replay before resuming the expensive run.';else if(skill>=8)text='I would not launch this yet. The code still violates at least one invariant in the deterministic test harness.';else text='I can review the control flow, but I would want a training/distributed specialist to sign off before production.';state.codeLab.review={employeeId:id,text,confidence:Math.min(94,38+skill*6)};if(typeof npcRemember==='function')npcRemember(e,`Reviewed ${codeScenario().file} for ${codeScenario().title}.`,'code-review');save();render()}
function codeJobRows(job){if(!job)return'<div class="code-empty">Launch a job to populate ranks.</div>';return job.ranks.map(r=>`<button class="rank-row ${job.failedRanks.includes(r.rank)?'failed':''}" onclick="state.codeLab.inspectRank=${r.rank};save();render()"><b>r${r.rank}</b><span>node${r.node}</span><span>TP${r.tp}</span><span>PP${r.pp}</span><span>DP${r.dp}</span></button>`).join('')}
function renderCodeLab(){ensureCodeLab();const c=state.codeLab,s=codeScenario(),job=selectedJob(),inspectRank=c.inspectRank??job?.failedRanks?.[0]??0,r=job?.ranks?.find(x=>x.rank===inspectRank);const review=c.review;return `<div class="code-shell"><header class="code-head"><div><div class="eyebrow">CODE LAB</div><h1>Distributed Training Lab</h1></div><button class="code-back" onclick="codeClose()" aria-label="Return to company">← Company</button></header>${codeLevelsHtml(s)}<div class="code-layout"><section class="code-card editor"><div class="eyebrow">EDITABLE PYTORCH</div><h2>${esc(s.file)}</h2><textarea spellcheck="false" oninput="codeEdit(this.value)">${esc(c.code)}</textarea><div class="code-actions"><button onclick="codeRunTests()">Run deterministic tests</button><select onchange="state.codeLab.scheduler=this.value;save()"><option value="slurm" ${c.scheduler==='slurm'?'selected':''}>Slurm</option><option value="k8s" ${c.scheduler==='k8s'?'selected':''}>Kubernetes</option></select><button class="primary" onclick="launchDistributedJob()">Launch distributed job</button></div>${c.tests.length?`<div class="test-results">${c.tests.map(t=>`<div class="${t.pass?'pass':'fail'}">${t.pass?'PASS':'FAIL'} · ${esc(t.name)}</div>`).join('')}</div>`:''}</section><section class="code-card"><div class="eyebrow">FAILURE INJECTION</div><h3>Controlled faults</h3><div class="fault-buttons"><button onclick="injectFault('rank_nan')">Inject rank NaN</button><button onclick="injectFault('oom')">Inject OOM</button><button onclick="injectFault('desync')">Inject sync stall</button></div><p>Fault injection is deterministic teaching simulation; it does not execute real cluster commands.</p><div class="eyebrow">NPC CODE REVIEW</div><div class="review-buttons">${(state.npcEmployees||[]).slice(0,8).map(e=>`<button onclick="npcCodeReview('${e.id}')">${esc(e.name.split(' ')[0])}</button>`).join('')}</div>${review?`<div class="npc-review"><b>${esc((typeof npcById==='function'?npcById(review.employeeId)?.name:'Engineer')||'Engineer')} · ${review.confidence}% confidence</b><p>${esc(review.text)}</p></div>`:''}</section><section class="code-card wide"><div class="eyebrow">DISTRIBUTED JOB</div>${job?`<div class="job-head"><div><h2>${esc(job.id)} · ${esc(job.status)}</h2><code>${esc(job.command)}</code>${codeRewardHtml(job)}</div><div><span>MFU</span><b>${job.metrics.mfu}%</b></div></div><div class="rank-grid">${codeJobRows(job)}</div>`:'<div class="code-empty">Run tests and launch the first job.</div>'}</section><section class="code-card"><div class="eyebrow">RANK-LOCAL DEBUGGING</div>${job&&r?`<h3>Rank ${r.rank}</h3><pre>${esc(rankLog(job,r))}</pre>`:'<p>Select a rank.</p>'}</section><section class="code-card"><div class="eyebrow">CHECKPOINT RECOVERY</div>${job?`<p>Last known-good checkpoint: <b>ckpt-441000</b></p><button onclick="codeRestoreCheckpoint()">Verify + restore checkpoint</button><button onclick="codeReplayCheckpoint()" ${job.recovery?.restored?'':'disabled'}>Replay failed window</button><div class="recovery-state">${job.recovery?`verified=${!!job.recovery.verified} · restored=${!!job.recovery.restored} · replay=${esc(job.recovery.replay||'not-run')}`:'No recovery action yet.'}</div>`:'<p>Launch a job first.</p>'}</section></div></div>`}
const codeBaseRender=render;
render=function(){ensureCodeLab();if(state.view==='codeLab'){document.getElementById('app').innerHTML=renderCodeLab();return}codeBaseRender();if(!state.started)return;const shell=document.querySelector('.game-shell');if(!shell)return;const b=document.createElement('button');b.className='code-lab-launch';b.onclick=codeOpen;b.innerHTML='<span>DISTRIBUTED TRAINING LAB</span><b>PyTorch · tests · torchrun · Slurm/K8s · rank debugging</b><small>Open code + job simulation →</small>';shell.insertBefore(b,shell.children[1]||null)};
render();
