// Phase 6 learning layer (L02 guided next action, L04 just-in-time concepts,
// L05 mastery evidence, L06 adaptive recommendation, L07 spacing).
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
      sources:['Rafailov et al. (2023), Direct Preference Optimization','Ouyang et al. (2022), Training language models to follow instructions with human feedback']},
    {id:'training.mixed-precision',term:'AMP',domain:'Pretraining',title:'Mixed precision: range before precision',practice:'code-lab',scenario:'amp',
      objective:'Tell a 16-bit overflow apart from a model or learning-rate problem, and know why BF16 avoids it.',
      prerequisites:['foundations.number-formats'],
      plain:'Training in 16-bit numbers halves memory and speeds up the math. FP16 keeps more digits but tops out near 65,504; anything larger becomes infinity, and one infinity turns the loss into NaN. BF16 gives up digits to keep the range of 32-bit floats.',
      technical:'FP16 has 5 exponent bits and 10 mantissa bits, so its largest value is about 65,504 and its smallest normal value about 6×10⁻⁵. BF16 has 8 exponent bits and 7 mantissa bits, the same range as FP32. Under FP16 autocast, large activations can overflow in the forward pass and small gradients can underflow to zero in the backward pass; dynamic loss scaling handles the second (scale the loss up before backward, unscale before the step, skip steps with inf or NaN), but not the first. BF16 usually needs no loss scaling. Master weights and optimizer state stay in FP32 in both.',
      math:'FP16 max = (2 − 2⁻¹⁰)·2¹⁵ = 65,504. BF16 max ≈ (2 − 2⁻⁷)·2¹²⁷ ≈ 3.4×10³⁸. Relative precision: FP16 about 2⁻¹¹ ≈ 0.05%, BF16 about 2⁻⁸ ≈ 0.4%.',
      misconception:'"NaN means the learning rate is too high." In 16-bit training an overflow produces the same NaN with a perfectly good learning rate.',
      check:{prompt:'A run goes NaN only on ranks whose batches hold very long sequences, right after autocast switched to FP16. The gradient norm was flat until then. What is the most likely cause?',
        options:[['overflow','A value in the forward pass exceeded FP16\'s range'],['lr','The learning rate is too high'],['data','Those ranks read corrupted data']],answer:'overflow',
        why:'A flat gradient norm rules out a slow divergence, and the timing matches the precision switch. Values past about 65,504 become infinity in FP16; switching to BF16, or keeping that op in FP32, is the fix to test.'},
      sources:['Micikevicius et al. (2018), Mixed Precision Training','Kalamkar et al. (2019), A Study of BFLOAT16 for Deep Learning Training']},
    {id:'training.memory-budget',term:'MEM',domain:'Distributed systems',title:'Where training memory goes',practice:'code-lab',scenario:'oom',
      objective:'Find what actually fills GPU memory before cutting the batch.',
      prerequisites:['training.backprop','inference.kv-cache'],
      plain:'Training memory holds the weights, their gradients, the optimizer state and the activations kept for the backward pass. Activations grow with batch size and sequence length. A key/value cache is for generating text and does nothing in training, so leaving it on only costs memory.',
      technical:'With Adam in mixed precision, weights, gradients and optimizer state take about 16 bytes per parameter (FP32 master weights and two Adam moments, plus 16-bit copies), before any activations. Activation memory grows linearly with batch and sequence length per layer, and attention scores grow with the square of the sequence length unless a fused kernel avoids storing them. Levers, cheapest first: drop what is not needed (use_cache=False in training), recompute activations in backward (activation checkpointing), shard model state across ranks (ZeRO or FSDP), then use smaller micro-batches with gradient accumulation, which keeps the effective batch the same.',
      math:'Model state ≈ 16·N bytes for N parameters with mixed-precision Adam, so a 7B model needs about 112 GB before activations. The KV cache for one sequence holds 2·layers·L·d_model values: 32 layers, d_model 4,096 and L = 8,192 in BF16 is 2·32·8,192·4,096·2 bytes ≈ 4.3 GB.',
      misconception:'"Out of memory, so halve the batch." That hides the cause and changes the training run. If micro-batches must shrink, gradient accumulation keeps the effective batch.',
      check:{prompt:'After sequence length went from 4k to 8k, one rank runs out of memory in the forward pass. The model is called with use_cache=True. What do you try first?',
        options:[['cache','Set use_cache=False'],['half','Halve the global batch'],['fp32','Run the forward pass in FP32']],answer:'cache',
        why:'The cache keeps keys and values for every layer and grows with sequence length, but training never reads it. Dropping it costs nothing; halving the batch changes the run, and FP32 doubles activation memory.'},
      sources:['Rajbhandari et al. (2020), ZeRO: Memory Optimizations Toward Training Trillion Parameter Models','Chen et al. (2016), Training Deep Nets with Sublinear Memory Cost']},
    {id:'pretraining.causal-mask',term:'MASK',domain:'Pretraining',title:'Causal masking: no reading ahead',practice:'code-lab',scenario:'mask',
      objective:'Recognize a leak of future tokens from its loss curves, and know why the mask must be minus infinity and not zero.',
      prerequisites:['foundations.attention'],
      plain:'A language model learns by guessing each next word. If it can see the words that come after, it just copies the answer: training loss drops to almost nothing, and it learns nothing it can use on new text. A causal mask hides everything after each position.',
      technical:'In self-attention each position scores every other position, then softmax turns the scores into weights. A decoder-only model trained on next-token prediction must give zero weight to positions after the current one, or position t can read token t+1, the token it is asked to predict. The mask is an upper-triangular matrix above the diagonal, applied by setting those scores to minus infinity before softmax. The tell-tale sign of a missing or broken mask is a training loss far below what the model size and data allow, with held-out loss that does not follow it. Fused kernels take is_causal=True instead of an explicit matrix; padding masks are a separate thing and do not replace the causal one.',
      math:'softmax(s)ᵢ = e^{sᵢ} / Σⱼ e^{sⱼ}. With sⱼ = −∞, e^{sⱼ} = 0, so the weight is exactly 0. With sⱼ = 0, e⁰ = 1, which is a real share of the weight. For T tokens the mask hides T(T−1)/2 of the T² scores, almost half.',
      misconception:'"Training loss near zero means the model is excellent." From a small model on real text it usually means a leak: the model can see the answer.',
      check:{prompt:'A 120M-parameter model reaches training loss 0.05 in 300 steps on web text, while held-out loss rises. What do you check first?',
        options:[['mask','Whether the attention mask hides future tokens'],['lr','Whether the learning rate is too low'],['bigger','Whether a bigger model would generalize better']],answer:'mask',
        why:'No 120M model predicts web text that well that fast. A loss that low with held-out loss going the other way points at a leak of the answer, and the causal mask is where that leak usually is.'},
      sources:['Vaswani et al. (2017), Attention Is All You Need','Radford et al. (2018), Improving Language Understanding by Generative Pre-Training']},
    {id:'data.deduplication',term:'DEDUP',domain:'Data',title:'Deduplication: count each text once',
      objective:'Recognize duplicate-driven memorization from its loss curves, and explain why near-duplicate removal must compare documents across the whole corpus.',
      prerequisites:['evals.train-test-separation'],
      plain:'Web crawls are full of copies: the same article on many sites, the same cookie banner on every page. A model that sees one text thousands of times memorizes it, and that compute is lost for new text. Deduplication keeps one copy of each, but only if it compares every document with every other, not just its neighbours.',
      technical:'Exact duplicates are found by hashing documents; near duplicates by MinHash with locality-sensitive hashing, which estimates the Jaccard similarity of word or character n-gram sets and only compares documents that collide in some band. A pipeline that deduplicates each shard separately never compares documents in different shards, so copies spread across shards survive. Signs of heavy duplication are training loss that falls faster than the previous run, held-out loss that does not follow, and samples that reproduce boilerplate verbatim. Duplicates also leak benchmarks into training, so the same audit protects evaluations.',
      math:'For one MinHash function, P(hashes match) = Jaccard similarity s. With b bands of r rows, a pair becomes a candidate with probability 1 − (1 − sʳ)ᵇ. For b = 20, r = 5: s = 0.8 gives ≈ 0.9996, s = 0.5 gives ≈ 0.47, s = 0.3 gives ≈ 0.05.',
      misconception:'"More tokens always help, even repeated ones." A few repeats of high-quality text can help; thousands of copies of the same boilerplate make the model memorize it and hurt held-out loss.',
      check:{prompt:'After a crawl refresh, training loss falls faster than the last run while held-out loss rises. Dedup ran and reported success. What do you check first?',
        options:[['scope','Whether dedup compared documents across shards'],['dropout','Whether dropout is high enough'],['lr','Whether the learning rate is too high']],answer:'scope',
        why:'A dedup job can succeed on every shard and still miss copies that sit in different shards. Training loss falling while held-out rises is the signature of repeated text.'},
      sources:['Broder (1997), On the Resemblance and Containment of Documents','Lee et al. (2022), Deduplicating Training Data Makes Language Models Better']},
    {id:'safety.over-refusal',term:'ORR',domain:'Safety',title:'Over-refusal: safety that still helps',
      objective:'Explain why refusal-only safety data causes over-refusal, and evaluate a safety change with two metrics instead of one.',
      prerequisites:['post-training.sft','evals.slices'],
      plain:'If every training example containing "kill" is a refusal, the model learns that "kill" means refuse, and then it will not tell you how to kill a stuck program. Good safety training also shows borderline questions that deserve a real answer, so the model learns what is actually harmful.',
      technical:'Safety fine-tuning optimizes against a set of harmful requests. Without contrast examples (prompts that share surface features with harmful ones but are safe), the cheapest decision rule the model can learn is a lexical one. Over-refusal is measured on curated borderline-benign sets such as XSTest, and it must be reported next to harmful-request compliance: a change that moves one number while the other gets worse is a trade, not a fix. Keyword allowlists in serving only move the boundary to new phrasings.',
      math:'Treat refusal as a classifier. Harmful compliance is the miss rate on harmful prompts; benign refusal is the false-positive rate on safe ones. Going from (6.0%, 2%) to (1.5%, 19%) cuts misses by 4.5 points but adds 17 points of false positives. On 450 borderline prompts that is about 77 more wrong refusals.',
      misconception:'"Refusing more is always safer." Over-refusal fails real users, teaches them to route around the model, and hides whether it understands harm at all.',
      check:{prompt:'A safety tune cuts harmful compliance from 6% to 1.5%, and benign refusal rises from 2% to 19%. Refused benign prompts mostly contain kill, shoot or attack. What do you change first?',
        options:[['contrast','Add borderline-benign examples with good answers, and gate on both metrics'],['rollback','Roll back the safety tune'],['allow','Allowlist the trigger words in serving']],answer:'contrast',
        why:'The model learned a word shortcut from refusal-only data. Contrast examples teach the real boundary while keeping the drop in harmful compliance.'},
      sources:['Röttger et al. (2024), XSTest: A Test Suite for Identifying Exaggerated Safety Behaviours in Large Language Models','Bai et al. (2022), Training a Helpful and Harmless Assistant with Reinforcement Learning from Human Feedback']},
    {id:'research.compute-optimal',term:'CHIN',domain:'Research',title:'Compute-optimal scaling: size and data together',
      objective:'Split a fixed training budget between parameters and tokens, and recognize a scaling forecast that cannot see undertraining.',
      prerequisites:['training.learning-rate'],
      plain:'A training budget buys a certain amount of arithmetic. You can spend it on a bigger model or on more data. Experiments found the best results come from growing both together, about 20 words of training text for every parameter. A huge model that reads too little is wasted money.',
      technical:'Training compute for a dense transformer is about C ≈ 6ND (N parameters, D tokens). Hoffmann et al. trained many models along iso-FLOP curves and found the loss-minimizing N and D both grow roughly as the square root of C, giving about 20 tokens per parameter. A sweep that trains every size on the same token count cannot reveal this: larger models in it are increasingly undertrained, and a fit on N alone over-predicts what more parameters buy. In practice, models that will serve heavy inference traffic are often trained well past 20 tokens per parameter, because a smaller model is cheaper to run.',
      math:'Budget C = 6 × 140e9 × 300e9 ≈ 2.5e23 FLOPs. At D = 20N: 6 × 20 × N² = 2.5e23, so N ≈ 46B and D ≈ 920B tokens. The original plan sits at 300B / 140B ≈ 2.1 tokens per parameter.',
      misconception:'"The biggest model you can afford is always best." For a fixed budget, an oversized model on too little data reaches a worse loss than a smaller one trained on more tokens.',
      check:{prompt:'You have about 2.5e23 FLOPs. The plan is 140B parameters on 300B tokens, and you have 1.2T clean tokens. What do you do?',
        options:[['rebalance','Spend it on about 46B parameters and about 920B tokens'],['bigger','Use 200B parameters on 300B tokens'],['keep','Keep the plan; parameters drive quality']],answer:'rebalance',
        why:'With C ≈ 6ND and about 20 tokens per parameter at the optimum, the same budget is best spent on a smaller model and roughly three times the data.'},
      sources:['Kaplan et al. (2020), Scaling Laws for Neural Language Models','Hoffmann et al. (2022), Training Compute-Optimal Large Language Models']},
    {id:'product.lost-in-the-middle',term:'LOST',domain:'Product',title:'Lost in the middle: where context goes to waste',
      objective:'Explain why adding retrieved context can lower accuracy, and fix a retrieval pipeline by ranking and ordering instead of adding more.',
      prerequisites:['foundations.attention'],
      plain:'Give a model 40 pages and ask a question whose answer is on page 20, and it often misses it. Models read the beginning and end of a long prompt more reliably than the middle. Sending fewer, better pages with the best ones first usually beats sending everything.',
      technical:'Liu et al. measured multi-document QA accuracy as the position of the answer-bearing document moved through the context and found a U-shaped curve: highest at the start, high at the end, lowest in the middle, even for models whose window easily fits the input. In a retrieval pipeline, raising k improves recall but spreads the gold chunk through the middle. End-to-end accuracy is roughly recall × the chance the model uses the chunk where it lands, so the fix is to rerank, cap k, and place the strongest chunks at the edges, then measure accuracy by position.',
      math:'Accuracy ≈ recall × P(used | position). At k = 10: 0.88 × 0.93 ≈ 0.82. At k = 40: 0.96 × 0.64 ≈ 0.61. Recall rose 8 points, but the chance of using the chunk fell 29 points.',
      misconception:'"If it fits in the context window, the model will use it." Fitting is not the same as using; position inside the window matters.',
      check:{prompt:'Raising retrieval from 10 to 40 chunks lifts recall from 88% to 96%, but accuracy drops from 82% to 61%. Accuracy is lowest when the answer sits mid-prompt. What do you do?',
        options:[['rerank','Rerank, keep about 10 chunks, and put the strongest first and last'],['more','Send 100 chunks'],['window','Move to a model with a larger window']],answer:'rerank',
        why:'The loss comes from where the answer lands, not from missing it. Fewer, better-ordered chunks keep most of the recall and put the answer where the model uses it.'},
      sources:['Liu et al. (2024), Lost in the Middle: How Language Models Use Long Contexts','Lewis et al. (2020), Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks']},
    {id:'pretraining.loss-spikes',term:'SPIKE',domain:'Pretraining',title:'Loss spikes in large training runs',
      objective:'Recognize a loss spike and its warning signs, and recover a run by rewinding and skipping batches instead of slowing the whole run.',
      prerequisites:['foundations.gradients','training.learning-rate'],
      plain:'Deep into a big training run, the loss can suddenly shoot up as if the model forgot much of what it learned. It usually is not one bad document; a few ordinary batches hit a model that had quietly become unstable. Teams roll back to a save point from just before, skip those batches, and keep an eye on the numbers that drift first.',
      technical:'Spikes in large transformer pretraining often follow slow growth in attention logits or in the Adam update statistics, so that a handful of batches produce a huge gradient. The PaLM team recovered by restarting about 100 steps before a spike and skipping roughly 200 to 500 batches, and the same batches replayed from a different state did not spike, which shows that data and model state together cause it. Mitigations include QK layer normalization and a small z-loss to keep logits bounded, gradient clipping, and alerts on gradient norm and max attention logit. Lowering the learning rate for the rest of the run costs progress everywhere and does not remove the cause.',
      math:'Softmax of attention logits 45 and 310 apart is fully one-hot, and its gradient vanishes for all but one token. A gradient norm jump from 0.9 to 140 is about 155x; with clipping at 1.0 the step would have been scaled down by that factor.',
      misconception:'"A loss spike means a corrupt shard." Replaying the same steps with other batches often shows no spike, and the same batches replayed from an earlier state can pass too: it is the combination.',
      check:{prompt:'At step 41,200 loss jumps from 2.1 to 9.8. Max attention logits have been climbing for 2,000 steps, and a replay with different batches does not spike. What do you do?',
        options:[['rewind','Rewind about 100 steps, skip the batches around the spike, and alert on attention logits'],['lower','Halve the learning rate for the rest of the run'],['shard','Delete the shard that batch came from']],answer:'rewind',
        why:'The replay shows the spike needs these batches meeting this state. Rewinding and skipping avoids it at little cost, and the climbing logits are the early warning for next time.'},
      sources:['Chowdhery et al. (2022), PaLM: Scaling Language Modeling with Pathways','Wortsman et al. (2023), Small-scale proxies for large-scale Transformer training instabilities']},
    {id:'post-training.reward-hacking',term:'RHACK',domain:'Post-training',title:'Reward hacking and over-optimization',
      objective:'Explain why optimizing a learned reward model too hard lowers real quality, and choose the guards that keep RLHF honest.',
      prerequisites:['post-training.sft'],
      plain:'A reward model is a student\'s guess at what the teacher likes. Train another model hard to please that guess, and it finds the guess\'s blind spots, such as always writing longer answers. The score keeps going up while people like the answers less.',
      technical:'In RLHF the policy maximizes a learned reward model, a proxy for human preference. Gao et al. showed that as optimization pressure, measured by KL divergence from the starting policy, increases, the gold reward first rises and then falls while the proxy reward keeps rising. A common exploit is length: reward models trained on pairs where longer answers often won learn to reward length itself. Guards: a KL penalty to the SFT model, early stopping on human or gold evals, length-controlled comparisons, ensembles or retraining of the reward model on the policy\'s new outputs.',
      math:'Gao et al. fit gold reward as roughly d(α − βd) for best-of-n sampling, with d = √KL: it rises, peaks and then declines as d grows, while the proxy keeps rising. Here KL grew from 3 to 31 nats as human win rate fell from 54% to 42%.',
      misconception:'"If reward is still rising, the model is still improving." Reward is a proxy; past a point, more reward means a better exploit, not a better answer.',
      check:{prompt:'Reward is up 40% after three RL epochs, answers are twice as long, and human raters now prefer the starting model. What do you do?',
        options:[['kl','Roll back to the best human-rated checkpoint, raise the KL penalty, and add length-matched pairs'],['more','Keep training while reward rises'],['cap','Cap answer length at 200 tokens']],answer:'kl',
        why:'Human preference peaked early and the policy is exploiting a length bias in the reward model. Stopping there, staying closer to the SFT model, and fixing the bias address the cause.'},
      sources:['Gao, Schulman and Hilton (2023), Scaling Laws for Reward Model Overoptimization','Singhal et al. (2023), A Long Way to Go: Investigating Length Correlations in RLHF']},
    {id:'inference.chat-templates',term:'TMPL',domain:'Inference',title:'Chat templates: serve the format you trained',
      objective:'Explain how a chat model reads roles from special tokens, and catch a serving format mismatch from token ids.',
      prerequisites:['post-training.sft'],
      plain:'A chat model learns who is speaking from little markers in its text, like name tags for system, user and assistant. Serve it plain text without those tags and it cannot tell your instructions from the user\'s question, so it follows neither well.',
      technical:'Instruction-tuned models are fine-tuned on conversations rendered with a fixed template: special tokens mark the start and end of each turn and its role, and a beginning-of-sequence token opens the text. At inference the prompt must be rendered the same way, ideally with the tokenizer\'s own apply_chat_template, including the generation prompt that opens the assistant turn. Common bugs are joining strings by hand, dropping role tokens, or adding BOS twice when both the template and the tokenizer insert it. Text that looks the same can tokenize differently, so the reliable check compares token ids for a fixed conversation across stacks.',
      math:'If the model followed instructions 91% of the time in its training format and 60% without it, the format alone is worth 31 points: more than most fine-tuning runs add.',
      misconception:'"Same weights means same behavior." The model only sees token ids. A different prompt format is a different input, and a chat model\'s behavior depends on it heavily.',
      check:{prompt:'After a serving migration, the same weights follow system prompts far less often. Production token ids have no role headers and two BOS tokens. What do you do?',
        options:[['template','Render prompts with the fine-tuning chat template and test token ids'],['retrain','Fine-tune on the new production format'],['longer','Write longer system prompts']],answer:'template',
        why:'The model learned roles from those tokens. Sending its training format fixes behavior without retraining, and a token-id test prevents the next drift.'},
      sources:['Hugging Face (2023), Transformers documentation: Chat templates','Touvron et al. (2023), Llama 2: Open Foundation and Fine-Tuned Chat Models']},
    {id:'evals.statistical-noise',term:'NOISE',domain:'Evaluation',title:'Eval noise and error bars',
      objective:'Estimate the error bar on a benchmark score, and decide whether a difference between two models is real.',
      prerequisites:['evals.train-test-separation'],
      plain:'A test with 500 questions is a sample, like a poll. Run it again with a different random seed and the score moves by a few points on its own. A small gain on one run can be pure luck, so you need error bars and repeated runs before calling it a win.',
      technical:'A benchmark accuracy is a mean over n questions, so its standard error is about √(p(1 − p)/n); sampling at temperature above 0 adds more variance between runs. Comparing two models on the same questions, a paired test on per-question differences removes the variance from question difficulty and is much tighter than comparing two independent scores. Good practice: report confidence intervals, average several seeds or samples per question, and decide on the size of the gain against the noise before looking. Trying many benchmarks and reporting whichever improved inflates false wins.',
      math:'At p = 0.70 and n = 500, SE = √(0.7 × 0.3 / 500) ≈ 0.0205, so a 95% interval is about ±4.0 points. On the 61 questions where the models disagree, 33 versus 28 is z = (33 − 30.5) / √(61/4) ≈ 0.64, far from significant.',
      misconception:'"A higher score is a better model." Without an error bar, a difference smaller than the noise says nothing about which model is better.',
      check:{prompt:'A new mix scores +1.2 points on a 500-question benchmark, then −0.4 on a rerun. What do you do?',
        options:[['ci','Run several seeds, compare paired per question, and ship only gains beyond the noise'],['ship','Ship on the first run'],['best','Report the better run']],answer:'ci',
        why:'One run on 500 questions has an error bar near ±4 points, so +1.2 is inside it. Paired comparisons and repeated seeds show whether any gain is real.'},
      sources:['Miller (2024), Adding Error Bars to Evals: A Statistical Approach to Language Model Evaluations','Madaan et al. (2024), Quantifying Variance in Evaluation Benchmarks']},
    {id:'pretraining.moe-routing',term:'ROUTE',domain:'Pretraining',title:'Mixture of experts: keep the router balanced',
      objective:'Recognize router collapse from expert load, dropped tokens and router entropy, and know why a balancing loss fixes it where more capacity does not.',
      prerequisites:['distributed.parallelism-types'],
      plain:'A mixture-of-experts model has many small expert networks and a router that sends each token to a couple of them. Left alone, the router tends to favour the experts that are already a little better trained, which makes them better still. Soon a few experts do all the work and the rest sit idle.',
      technical:'A top-k router scores every expert per token and sends the token to the k highest. Each expert has a capacity, usually capacity_factor × tokens ÷ experts; tokens beyond it are dropped or passed through the residual path. Routing is self-reinforcing, so training adds an auxiliary load-balancing loss that is smallest when tokens and router probability are spread evenly, and often a router z-loss that keeps router scores small. Signs of collapse are falling router entropy, a few experts with most tokens, rising dropped tokens, and expert-parallel ranks that straggle in the all-to-all. Raising capacity hides drops at a memory cost; it does not spread the load.',
      math:'Switch Transformer balancing loss: L_aux = α·N·Σᵢ fᵢ·Pᵢ, where fᵢ is the share of tokens sent to expert i and Pᵢ the mean router probability for it. With even routing fᵢ = Pᵢ = 1/N and L_aux = α. Router entropy for an even spread over 64 experts is ln 64 ≈ 4.16 nats.',
      misconception:'"Dropped tokens mean the capacity factor is too low." Often the capacity is fine and the router is collapsing; more capacity only pays memory to carry the imbalance.',
      check:{prompt:'In a 64-expert model, router entropy falls from 4.1 to 1.6 nats and dropped tokens rise to 18%. What do you check first?',
        options:[['balance','Whether the load-balancing loss is still on'],['capacity','Whether the capacity factor is high enough'],['network','Whether the all-to-all links are faulty']],answer:'balance',
        why:'Entropy that low means a few experts take nearly all tokens. That is router collapse, and the balancing loss is what normally prevents it.'},
      sources:['Shazeer et al. (2017), Outrageously Large Neural Networks: The Sparsely-Gated Mixture-of-Experts Layer','Fedus, Zoph and Shazeer (2022), Switch Transformers: Scaling to Trillion Parameter Models with Simple and Efficient Sparsity']},
    {id:'pretraining.grad-accumulation',term:'ACCUM',domain:'Pretraining',title:'Gradient accumulation: same batch, less memory',practice:'code-lab',scenario:'accum',
      objective:'Explain why accumulated micro-batch losses must be divided by the number of micro-batches, and spot the bug from a gradient norm that grew by that factor.',
      prerequisites:['foundations.gradients'],
      plain:'When a big batch does not fit in memory, you can run it as several smaller pieces and add up their gradients before taking one step. That only works if each piece counts for its share. Forget to divide, and the step is as many times too big as there are pieces.',
      technical:'Gradients add up across backward calls until zero_grad clears them. If each micro-batch loss is a mean over that micro-batch, k backward calls sum k mean gradients, which is k times the gradient of the mean over the whole batch. Dividing each micro-batch loss by k restores the big-batch gradient; when micro-batches hold different numbers of tokens, divide summed losses by the batch\'s total token count instead. The optimizer steps once per global batch, after the last micro-batch. In data-parallel training, no_sync on all but the last micro-batch skips redundant all-reduces. Adam partly hides the error because it normalizes update size, but gradient clipping, logged gradient norms and any SGD-style optimizer all see the inflated gradient.',
      math:'g_batch = (1/k)·Σᵢ gᵢ, where gᵢ is the gradient of micro-batch i\'s mean loss. Without the 1/k you apply Σᵢ gᵢ = k·g_batch: with k = 4 the gradient norm is 4×, and under plain SGD the step is 4× the intended size.',
      misconception:'"Gradient accumulation changes what the model learns." Done right it gives the same gradient as the big batch, up to rounding; only layers that use batch statistics, like batch norm, see the smaller micro-batches.',
      check:{prompt:'A batch of 32 is split into 4 micro-batches of 8 with gradient accumulation. The gradient norm jumps from 1.7 to 6.9. What is the most likely cause?',
        options:[['scale','The micro-batch losses are not divided by 4'],['data','The micro-batches hold harder examples'],['lr','The learning-rate warmup restarted']],answer:'scale',
        why:'6.9 ÷ 1.7 is about 4, the number of micro-batches. Adding four mean gradients without dividing gives four times the big-batch gradient.'},
      sources:['Goyal et al. (2017), Accurate, Large Minibatch SGD: Training ImageNet in 1 Hour','Ott et al. (2018), Scaling Neural Machine Translation']},
    {id:'evals.train-eval-mode',term:'EVAL',domain:'Evaluation',title:'Eval mode: measure the model you ship',practice:'code-lab',scenario:'evalmode',
      objective:'Know what model.eval() changes, why no_grad does not do it, and recognize a held-out score that moves between runs of the same checkpoint.',
      prerequisites:['evals.train-test-separation'],
      plain:'Some layers act differently while training. Dropout switches off random parts of the network on purpose, so the model cannot lean on any one of them. When you measure the model, those layers must be in their normal mode, or you measure a randomly damaged model, different on every run.',
      technical:'model.train() and model.eval() set a flag on every module. Dropout zeroes a random fraction p of activations in training mode and passes everything through in eval mode. Batch normalization uses the current batch\'s statistics in training mode and its running averages in eval mode. torch.no_grad() only stops recording the graph for backward; it changes neither layer. An evaluation left in training mode gives a worse, noisy score, and two runs of the same checkpoint disagree. Many large language models pretrain with dropout set to 0, so the bug can stay hidden until a model or fine-tune turns dropout on.',
      math:'Inverted dropout keeps each unit with probability 1 − p and scales it by 1/(1 − p), so the expected activation matches eval mode, but each run samples a new mask: with p = 0.1 and 4,096 units, about 410 are zeroed on every forward pass.',
      misconception:'"torch.no_grad() puts the model in evaluation mode." It only skips gradient bookkeeping; dropout and batch norm keep their training behaviour until model.eval() is called.',
      check:{prompt:'The same checkpoint scores held-out loss 2.47, 2.31 and 2.52 on three runs over the same data. What do you check first?',
        options:[['mode','Whether evaluation runs after model.eval()'],['data','Whether the held-out set changed'],['seed','Whether the training seed was fixed']],answer:'mode',
        why:'Same weights and same data should give the same loss. Randomness at evaluation time usually means dropout is still on, and model.eval() is what turns it off.'},
      sources:['Srivastava et al. (2014), Dropout: A Simple Way to Prevent Neural Networks from Overfitting','Ioffe and Szegedy (2015), Batch Normalization: Accelerating Deep Network Training by Reducing Internal Covariate Shift']},
    {id:'pretraining.next-token-shift',term:'SHIFT',domain:'Pretraining',title:'Next-token targets: shift by one',practice:'code-lab',scenario:'shift',
      objective:'Line up logits and targets so each position predicts the token after it, and recognize the near-zero loss that a missing shift gives.',
      prerequisites:['foundations.attention'],
      plain:'A language model learns by guessing the next word. Each position in the sequence makes a guess, and the answer it is checked against must be the word that comes after it. Check it against the word it is already looking at, and it learns to copy instead of predict.',
      technical:'For a batch of token ids of shape [B, T], the model returns logits of shape [B, T, V], where position t has attended to tokens 1 to t. The targets are the same ids moved one place left: logits[:, :-1] pairs with tokens[:, 1:]. Without the shift, the causal mask still lets position t read token t, so the task becomes copying: loss falls toward zero within a few hundred steps, held-out loss does not follow, and generation repeats itself. Sliced tensors are not contiguous, so flatten them with reshape, which copies when needed, rather than view. Many libraries shift inside the model when you pass labels equal to input ids, so shifting again yourself moves targets two places.',
      math:'For tokens x₁…x_T, L = −1/(T−1) · Σₜ₌₁^{T−1} log p(x_{t+1} | x₁…x_t). A sequence of 2,048 tokens gives 2,047 targets. A loss of 0.02 nats means the model gives the right token about 98% probability, far below what natural text allows.',
      misconception:'"Very low training loss early means the model is learning fast." On natural text a loss near zero after a few hundred steps almost always means the target is visible to the model: a missing shift, a broken mask, or leaked labels.',
      check:{prompt:'A new pretraining run reaches loss 0.02 by step 300, held-out loss is 9.8, and samples repeat one word. What do you check first?',
        options:[['shift','Whether targets are the inputs shifted left by one'],['lr','Whether the learning rate is too low'],['data','Whether the training data has too many duplicates']],answer:'shift',
        why:'Loss that low that early means the answer is visible to the model. Scoring each position on its own input token turns prediction into copying.'},
      sources:['Bengio et al. (2003), A Neural Probabilistic Language Model','Radford et al. (2018), Improving Language Understanding by Generative Pre-Training']},
    {id:'pretraining.lr-schedule',term:'SCHED',domain:'Pretraining',title:'Learning-rate schedules count steps',practice:'code-lab',scenario:'sched',
      objective:'Explain why warmup and decay are counted in optimizer steps, and spot a schedule stepped in the wrong place from the learning rate it logs.',
      prerequisites:['training.learning-rate'],
      plain:'Large models start training with a tiny learning rate, raise it over the first few thousand steps, then lower it slowly. The schedule only moves when you tell it an update happened. Tell it once an epoch instead of once a step, and it stays stuck near the start, so the model barely trains.',
      technical:'PyTorch schedulers keep their own counter, advanced by scheduler.step(). Warmup and decay lengths are written in optimizer steps, so scheduler.step() belongs right after optimizer.step(), once per update. With gradient accumulation that means once per global batch, not per micro-batch. Stepping per epoch leaves warmup almost untouched; stepping per micro-batch runs the schedule too fast. The scheduler has state, so checkpoints must save scheduler.state_dict(); otherwise a resumed run warms up again from zero. Warmup protects the first updates, when Adam\'s second-moment estimates are still poor and a full learning rate can push weights far enough to diverge.',
      math:'Linear warmup: lr(s) = lr_max · min(1, s / S_w). Cosine decay after it: lr(s) = lr_min + ½(lr_max − lr_min)(1 + cos(π(s − S_w)/(S − S_w))). With lr_max = 3e-4 and S_w = 2,000, a schedule stepped only 3 times gives lr = 3e-4 × 3/2,000 = 4.5e-7.',
      misconception:'"The schedule is a detail; the peak learning rate is what matters." The same peak with no warmup can diverge, and a schedule counted in the wrong unit never reaches the peak at all.',
      check:{prompt:'The learning rate log reads 4.5e-7 after 5,400 steps. The plan warms up to 3e-4 over 2,000 steps. What is the likely bug?',
        options:[['epoch','The schedule is stepped once per epoch'],['warm','The warmup is too long'],['clip','Gradient clipping is too strict']],answer:'epoch',
        why:'4.5e-7 is 3/2,000 of 3e-4: the schedule has moved 3 times, once per epoch, when it should have moved 5,400 times.'},
      sources:['Goyal et al. (2017), Accurate, Large Minibatch SGD: Training ImageNet in 1 Hour','Loshchilov and Hutter (2017), SGDR: Stochastic Gradient Descent with Warm Restarts']},
    {id:'post-training.loss-masking',term:'PAD',domain:'Post-training',title:'Loss masking: train only on real tokens',practice:'code-lab',scenario:'pad',
      objective:'Know which label positions should not count toward the loss, how ignore_index removes them, and spot a loss made too good by padding.',
      prerequisites:['post-training.sft'],
      plain:'Examples in a batch have different lengths, so short ones are filled out with padding to match the longest. Padding is not text. If the loss counts it, the model spends its effort learning to predict padding, and its answers start to end with it.',
      technical:'Cross entropy averages over every label position unless some are excluded. Set padding labels to an ignore value (PyTorch\'s default ignore_index is -100) or pass ignore_index=pad_id, and those positions add nothing to the loss or the gradient; the mean is then taken over real tokens only. In chat fine-tuning the same mask usually covers the system and user turns, so the model is trained on the assistant\'s answers and not on imitating users. Packing several examples into one sequence avoids most padding, but then attention must not cross example boundaries. A loss that looks much better than a comparable run, with outputs that trail padding, points to unmasked pad targets.',
      math:'L = Σₜ mₜ · ℓₜ / Σₜ mₜ, with mₜ = 0 for padding. If 71% of positions are pad and the model learns to predict pad almost perfectly, the unmasked mean is about 0.29 times the real-token loss, so a real loss of 1.4 reads as 0.41.',
      misconception:'"A lower fine-tuning loss means a better model." With padding counted, the loss falls as the model learns to predict padding, which makes answers worse.',
      check:{prompt:'After fine-tuning on batches padded to 512 tokens, the loss is 0.41 and answers end in runs of <pad>. What do you check first?',
        options:[['mask','Whether padding positions are excluded from the loss'],['lr','Whether the learning rate is too high'],['tok','Whether the tokenizer has a pad token']],answer:'mask',
        why:'Answers that trail padding mean the model was trained to produce it. That happens when pad positions count as targets in the loss.'},
      sources:['Wolf et al. (2020), Transformers: State-of-the-Art Natural Language Processing','Ouyang et al. (2022), Training language models to follow instructions with human feedback']},
    {id:'pretraining.attention-scale',term:'SCALE',domain:'Pretraining',title:'Scaled dot-product attention',practice:'code-lab',scenario:'scale',
      objective:'Explain why attention scores are divided by √d, and recognize a saturated softmax from its attention weights and gradients.',
      prerequisites:['foundations.attention'],
      plain:'Attention compares each word with every other word by multiplying two long lists of numbers and adding the results. The longer the lists, the bigger those sums get. Feed big numbers to softmax and it picks one word and ignores the rest, and the model stops learning where to look. Dividing by the square root of the list length keeps the numbers in a workable range.',
      technical:'Scores are q·k over a head dimension d. If query and key entries have mean 0 and variance 1, the dot product has variance d, so typical scores grow like √d. Softmax of large scores is nearly one-hot, and its Jacobian, diag(p) − ppᵀ, goes to zero, so almost no gradient reaches the queries and keys. Scaling by 1/√d restores unit variance at any head size. Fused kernels such as PyTorch\'s scaled_dot_product_attention apply the scale by default; hand-written attention has to do it itself, and must not do it twice. Some models fold the scale into the query projection or learn a temperature, but the scores have to end up on that scale.',
      math:'Var(q·k) = Σᵢ Var(qᵢkᵢ) = d for independent unit-variance entries. At d = 128 the standard deviation is √128 ≈ 11.3. Two scores 11 apart get softmax weights in the ratio e¹¹ ≈ 60,000 : 1. Dividing by √d gives standard deviation 1.',
      misconception:'"The scale is a small constant, and the model will learn around it." Without it, the gradients to the queries and keys vanish from the start, so there is little signal to learn from, and it gets worse as heads get wider.',
      check:{prompt:'After widening attention heads from 64 to 128 dimensions, loss stalls and each head puts 99% of its weight on one token. What do you check first?',
        options:[['scale','Whether scores are divided by √d'],['heads','Whether there are too few heads'],['lr','Whether the learning rate is too low']],answer:'scale',
        why:'One-hot attention that appears when heads get wider points to unscaled scores: their spread grows with √d until softmax saturates.'},
      sources:['Vaswani et al. (2017), Attention Is All You Need','Dao et al. (2022), FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness']},
    {id:'inference.kv-cache-positions',term:'KVPOS',domain:'Inference',title:'KV cache: positions keep counting',practice:'code-lab',scenario:'kvpos',
      objective:'Track the position of each generated token when decoding with a KV cache, and spot a position bug from output that breaks after the first token.',
      prerequisites:['inference.kv-cache'],
      plain:'When a model writes, it keeps notes on every word so far so that it does not reread them for each new word. Each new word must also be told where it sits in the text. Tell every new word that it is the first one, and the model loses track of order and starts repeating itself.',
      technical:'Prefill runs the whole prompt once and fills the KV cache with keys and values for positions 0 to n − 1. Each decode step feeds one new token and must give it position n, then n + 1, and so on: the count of tokens already cached. Rotary embeddings rotate queries and keys by position, so a new query at the wrong position compares against cached keys at the wrong offsets. In batched serving each sequence has its own length, so each needs its own position counter, and left padding shifts them. A bug here passes any test that only checks the first generated token, because prefill sets the prompt\'s positions correctly.',
      math:'With rotary embeddings, ⟨R(m)q, R(n)k⟩ = ⟨q, R(n − m)k⟩, so attention depends on the offset n − m. A new token at true position 412 attending to a cached key at 400 should see an offset of −12. Given position 0 instead, it sees +400, as if that key lay far ahead of it.',
      misconception:'"If the first generated token is right, decoding is right." Position bugs show only from the second generated token on.',
      check:{prompt:'Prefill looks right and the first generated token is good, but later tokens repeat. What do you check first?',
        options:[['pos','The position given to each decoded token'],['temp','The sampling temperature'],['cache','The size of the KV cache']],answer:'pos',
        why:'Output that breaks from the second token on is the mark of decode steps that reuse a position instead of counting on from the prompt length.'},
      sources:['Su et al. (2021), RoFormer: Enhanced Transformer with Rotary Position Embedding','Pope et al. (2022), Efficiently Scaling Transformer Inference']},
    {id:'inference.sampling',term:'SAMPLE',domain:'Inference',title:'Sampling: softmax over the vocabulary',practice:'code-lab',scenario:'sample',
      objective:'Turn logits into a next-token distribution over the vocabulary, apply temperature in the right place, and spot uniform sampling from its output.',
      prerequisites:['inference.batching'],
      plain:'At each step the model gives every word in its vocabulary a score. Softmax turns those scores into chances that add up to one, and the next word is drawn from them. The chances have to be shared out across the words, not across the requests in a batch. Temperature works on the scores before softmax: low makes the model surer, high makes it more adventurous.',
      technical:'Logits have shape [batch, vocab]. softmax(dim=-1) normalizes each row over the vocabulary; softmax(dim=0) normalizes each column across the batch, which at batch size 1 makes every probability 1. torch.multinomial treats each row as unnormalized weights, so equal weights draw uniformly from about 128,000 tokens. Temperature T divides the logits: T below 1 sharpens, above 1 flattens, and T near 0 approaches greedy argmax. Dividing the probabilities by T after softmax does nothing, because multinomial renormalizes. Top-k and top-p cut the tail before the draw and work along the same last dimension.',
      math:'pᵢ = exp(zᵢ / T) / Σⱼ exp(zⱼ / T), summed over the vocabulary j. Two logits 2 apart give odds e² ≈ 7.4 : 1 at T = 1 and e⁴ ≈ 55 : 1 at T = 0.5. Uniform over 128,256 tokens gives each one about 0.0008%.',
      misconception:'"Random output means the temperature is too high." Lowering the temperature cannot fix a softmax over the wrong dimension: every token stays equally likely.',
      check:{prompt:'Served one request at a time, a model returns random tokens at any temperature. What do you check first?',
        options:[['dim','Which dimension softmax normalizes over'],['temp','Whether temperature is set too high'],['topk','Whether top-k is too large']],answer:'dim',
        why:'Output that stays random at every temperature means the distribution is flat before temperature matters. Softmax over the batch dimension makes every token equally likely when the batch holds one request.'},
      sources:['Holtzman et al. (2020), The Curious Case of Neural Text Degeneration','Ackley, Hinton and Sejnowski (1985), A Learning Algorithm for Boltzmann Machines']},
    {id:'training.gradient-clipping',term:'CLIP',domain:'Training',title:'Gradient clipping: before the step',practice:'code-lab',scenario:'clip',
      objective:'Place gradient-norm clipping between backward and the optimizer step, and recognize a clip that never takes effect.',
      prerequisites:['foundations.gradients'],
      plain:'Now and then one bad batch produces a huge correction. Clipping caps how big a correction can be, but only if it happens before the correction is applied. Cap it afterwards and the damage is already done.',
      technical:'clip_grad_norm_ computes the global L2 norm of all gradients and, if it exceeds max_norm, scales every gradient by max_norm / norm. The optimizer reads the gradients when step() runs, so clipping must sit between backward() and step(). With mixed precision and a GradScaler, gradients must be unscaled first (scaler.unscale_(opt)) or the threshold is compared against scaled values. Logging the pre-clip norm each step is the usual early warning for loss spikes. Large runs typically clip at 1.0.',
      math:'If ‖g‖ = 412 and max_norm = 1.0, clipping multiplies every gradient by 1 / 412 ≈ 0.0024, so the update direction is kept and its size is cut about 400 times. Clipping after the step applies the full 412-norm gradient.',
      misconception:'"Clipping is on, so spikes are handled." A clip after opt.step() runs every step and changes nothing.',
      check:{prompt:'Clipping is set to 1.0, but the step that diverged logged a gradient norm of 412. What do you check first?',
        options:[['order','Whether clipping runs before opt.step()'],['thr','Whether the threshold should be lower'],['lr','Whether the learning rate is too high']],answer:'order',
        why:'A norm of 412 reaching the weights with a 1.0 clip means the clip did not act on that update, which points to where it sits in the step.'},
      sources:['Pascanu, Mikolov and Bengio (2013), On the difficulty of training recurrent neural networks','Chowdhery et al. (2022), PaLM: Scaling Language Modeling with Pathways']},
    {id:'training.weight-decay-groups',term:'DECAY',domain:'Training',title:'Weight decay: which parameters',practice:'code-lab',scenario:'decay',
      objective:'Split parameters into decayed and undecayed groups, and spot decay applied to LayerNorm gains and biases.',
      prerequisites:['training.learning-rate'],
      plain:'Weight decay gently shrinks the model\'s big weight tables every step, which keeps them from growing out of hand. A few small settings only turn signals up or down or shift them. Shrinking those too slowly turns the model\'s volume down, and it trains a little worse.',
      technical:'AdamW applies decoupled weight decay: each step it subtracts lr × wd × θ from the parameter, separately from the adaptive gradient update. Common practice decays two-dimensional weights (linear layers and usually embeddings) and excludes one-dimensional parameters: LayerNorm or RMSNorm gains and biases. The split is done with optimizer parameter groups, each with its own weight_decay. GPT-3 trained with weight decay 0.1. Decaying the gains pulls them toward 0 against the gradient, which shrinks activations and costs some loss.',
      math:'Without gradient, decay alone multiplies a parameter by (1 − lr × wd) each step. At lr = 3 × 10⁻⁴ and wd = 0.1 that is about 0.99997 per step, which compounds to e⁻⁹ over 300,000 steps if nothing pushes back. The gradient holds the gains up, but at a lower value than without decay.',
      misconception:'"Decay is regularization, so more parameters under decay is safer." Norm gains and biases are not what overfits; decaying them only distorts the scale of activations.',
      check:{prompt:'LayerNorm gains in a long run drift well below 1.0. What do you check first?',
        options:[['groups','Whether the gains are in a weight-decay group'],['init','How the gains were initialized'],['warm','Whether warmup was too short']],answer:'groups',
        why:'Gains that keep sinking over a long run are being pulled toward zero every step, which is what decay does to any parameter it covers.'},
      sources:['Loshchilov and Hutter (2019), Decoupled Weight Decay Regularization','Brown et al. (2020), Language Models are Few-Shot Learners']},
    {id:'data.epoch-shuffle',term:'SHUF',domain:'Data',title:'Distributed sampling: reshuffle each epoch',practice:'code-lab',scenario:'shuffle',
      objective:'Give every rank the same new shuffle each epoch with DistributedSampler, and spot a loader that replays one order.',
      prerequisites:['distributed.parallelism-types'],
      plain:'When training sees the data more than once, it should see it in a new order each time. Otherwise the model learns the order itself. When several machines share the data, they must all agree on the new order so that each still gets its own slice.',
      technical:'DistributedSampler permutes indices with a generator seeded by seed + epoch, then gives each rank every world-th index. set_epoch(epoch) must be called at the start of each epoch with the same value on every rank. Without it, or with a constant, the permutation is the same every epoch. With a different value per rank, each rank permutes differently and the slices overlap, so some examples appear twice and others are skipped. Passing shuffle=True to DataLoader alongside a sampler raises an error; the sampler owns the order. Large pretraining runs often see each token about once, so this bites hardest in multi-epoch fine-tunes.',
      math:'With N examples and W ranks, each rank takes indices r, r + W, r + 2W, … of one shared permutation, about N / W each, with no overlap. If each rank uses its own permutation, an example is missed by every rank with probability about (1 − 1/W)^W, which is about 37% for 8 ranks.',
      misconception:'"The sampler shuffles by default, so the order changes." It shuffles once per epoch number; the same number gives the same order.',
      check:{prompt:'On a multi-epoch fine-tune, loss falls in steps at each epoch start and the eval gap widens. What do you check first?',
        options:[['epoch','Whether set_epoch gets the epoch number'],['bs','Whether the batch size is too small'],['lr','Whether the learning rate decays too fast']],answer:'epoch',
        why:'Loss that falls at each epoch boundary means the model recognizes the batches it is about to see, which happens when every epoch replays one order.'},
      sources:['PyTorch (2017), torch.utils.data.distributed.DistributedSampler documentation','Muennighoff et al. (2023), Scaling Data-Constrained Language Models']},
    {id:'training.zero-grad',term:'ZERO',domain:'Training',title:'Gradients add up until you clear them',practice:'code-lab',scenario:'zerograd',
      objective:'Clear gradients once per optimizer step, after the step, and recognize gradients that pile up across steps.',
      prerequisites:['foundations.gradients'],
      plain:'Each training step works out which way to nudge every weight and writes it on a running tally. If nobody wipes the tally after the nudge, the next step adds to the old numbers, and every nudge gets bigger than it should be.',
      technical:'backward() accumulates into each parameter\'s .grad rather than overwriting it. This is what makes gradient accumulation across micro-batches possible, but it means every optimizer step must be followed (or the next backward preceded) by opt.zero_grad(). Since PyTorch 2.0, set_to_none=True is the default: the .grad tensors are set to None, which frees memory and skips a fill. Clearing between clipping and step() would discard the gradients the step needs.',
      math:'Without clearing, the gradient at step t is the sum g₁ + g₂ + … + gₜ. If successive gradients point the same way, its norm grows about linearly with t, so the effective learning rate grows too until training diverges.',
      misconception:'"The optimizer clears the gradients when it steps." step() only reads them; clearing is a separate call.',
      check:{prompt:'The gradient norm rises by about the same amount every step from the start of a run. What do you check first?',
        options:[['zero','Whether zero_grad runs each step'],['clip','Whether the clip threshold is too high'],['init','How the weights were initialized']],answer:'zero',
        why:'A norm that grows by a steady amount each step is what a running sum of similar gradients looks like.'},
      sources:['PyTorch (2023), torch.optim.Optimizer.zero_grad documentation','Paszke et al. (2019), PyTorch: An Imperative Style, High-Performance Deep Learning Library']},
    {id:'training.loss-accumulation',term:'LEAK',domain:'Training',title:'Log the loss as a number',practice:'code-lab',scenario:'leak',
      objective:'Accumulate logged losses as Python numbers, and spot a running total that keeps autograd history alive.',
      prerequisites:['training.zero-grad'],
      plain:'The loss the model hands back is not just a number; it remembers how it was computed. Keep adding those up for a log and you keep every one of those memories, so memory grows step by step for no reason.',
      technical:'A loss tensor holds a grad_fn link to the graph that produced it. total += loss turns total into a tensor whose own graph references every loss added so far, so none of them can be freed and the add chain grows each step. The PyTorch FAQ calls this accumulating history across the training loop. loss.item() (or float(loss)) returns a Python number. .item() forces a device sync, so large runs often log every N steps or keep a detached on-device sum.',
      math:'After n steps the total is a chain of n additions, each holding a reference to one loss tensor, so memory held by the log grows as O(n) instead of O(1).',
      misconception:'"empty_cache() will free it." The cache can only release memory that nothing still references.',
      check:{prompt:'Memory rises a little every step, and the only recent change is how the loss is logged. What do you check first?',
        options:[['item','Whether the log keeps tensors instead of numbers'],['batch','Whether the batch size grew'],['ckpt','How often checkpoints are written']],answer:'item',
        why:'Memory that rises step by step after a logging change points to the log holding something per step.'},
      sources:['PyTorch (2024), Frequently Asked Questions: my model reports cuda runtime error(2): out of memory','Paszke et al. (2019), PyTorch: An Imperative Style, High-Performance Deep Learning Library']},
    {id:'training.checkpoint-resume',term:'RESUME',domain:'Training',title:'Resume with the optimizer state',practice:'code-lab',scenario:'resume',
      objective:'Save and restore optimizer and scheduler state with the weights, and recognize the loss spike of a resume that drops them.',
      prerequisites:['training.learning-rate'],
      plain:'A long run gets interrupted and picks up from a save. The save has to include not just the model but the optimizer\'s memory of recent steps. Without it, the optimizer starts fresh, takes clumsy big steps, and undoes some of the progress.',
      technical:'Adam and AdamW keep per-parameter first and second moment estimates plus a step count. A full checkpoint stores model.state_dict(), opt.state_dict(), the scheduler state, the step and, for exact reproducibility, RNG and data-loader position. Restoring only the weights resets the moments to zero; with bias correction the first updates have magnitude close to the learning rate on every parameter regardless of gradient size, which is much larger than a mature run\'s updates and causes a loss spike.',
      math:'Adam\'s update is lr · m̂ / (√v̂ + ε). After one step from empty state, m̂ = g and v̂ = g², so the update is lr · g / |g| ≈ ±lr for every weight, however small its gradient.',
      misconception:'"The weights are the model, so loading them is a full resume." The optimizer state is part of where training was.',
      check:{prompt:'Right after a resume the loss jumps, then slowly recovers, though the weights loaded cleanly. What do you check first?',
        options:[['opt','Whether the optimizer state was restored'],['data','Whether the data changed'],['seed','Whether the seed changed']],answer:'opt',
        why:'A spike that starts exactly at the resume and fades over a few thousand steps fits an optimizer relearning its moments.'},
      sources:['PyTorch (2024), Saving and loading a general checkpoint in PyTorch','Kingma and Ba (2015), Adam: A Method for Stochastic Optimization']},
    {id:'inference.batched-padding',term:'PADSIDE',domain:'Inference',title:'Batched generation pads on the left',practice:'code-lab',scenario:'padside',
      objective:'Pad prompts on the left for batched generation with a decoder-only model, and recognize the garbled output of right padding.',
      prerequisites:['inference.kv-cache'],
      plain:'When several prompts of different lengths go through together, the short ones get filler to even them up. The model writes its answer right after the last thing in each line, so the filler has to go in front of the short prompts, not after them.',
      technical:'Decoder-only models append each new token at the last position of every row. Batched inputs must share a length, so shorter prompts are padded. With right padding the last positions of shorter rows are pad tokens, and generation continues from them; Hugging Face warns about this and recommends padding_side="left" for generation. The attention mask must still be passed so the pads are ignored, and position ids are derived from the mask so the real tokens keep their positions. Training usually pads on the right, which is why tokenizers often default to it.',
      math:'With prompts of 41, 17 and 9 tokens padded to 41, right padding leaves 24 and 32 pad tokens at the end of the shorter rows, so their first new token is predicted at position 41 after the padding. Left padding puts those pads at positions 0 to 23 and 0 to 31 instead.',
      misconception:'"The attention mask hides the padding, so the side does not matter." The mask hides pads from attention, but the next token is still written after the row\'s last position.',
      check:{prompt:'Batched generations are garbled for short prompts only. What do you check first?',
        options:[['side','Which side the tokenizer pads on'],['temp','The sampling temperature'],['len','The max_new_tokens limit']],answer:'side',
        why:'Damage that only hits the shorter prompts in a batch points to the padding those prompts get.'},
      sources:['Hugging Face (2024), Transformers documentation: Generation with LLMs, wrong padding side','Wolf et al. (2020), Transformers: State-of-the-Art Natural Language Processing']},
    {id:'distributed.rank-zero-save',term:'RANK0',domain:'Distributed systems',title:'Save once, from rank 0',practice:'code-lab',scenario:'ranksave',
      objective:'Write a data-parallel checkpoint from a single rank with a barrier after it, and recognize the slow, corrupt saves of every rank writing at once.',
      prerequisites:['distributed.parallelism-types'],
      plain:'When many machines train copies of the same model, they all hold identical weights. Only one of them needs to write the save file. If all of them write it at once, the save is slow and the file can come out broken.',
      technical:'Under DDP every rank holds an identical replica, so the PyTorch DDP tutorial saves from one process (rank 0) and uses a barrier so no rank reads or continues before the file exists. Every rank writing the same path multiplies I/O and can interleave writes on a shared filesystem. Sharded setups such as FSDP or ZeRO are different: each rank owns part of the state, so saving uses distributed checkpointing where each rank writes its own shard.',
      math:'A 7B model with AdamW in fp32 is about 7 × 10⁹ × (4 + 8) bytes ≈ 84 GB of weights and moments. Sixty-four ranks writing it is about 5.4 TB of writes for one 84 GB file.',
      misconception:'"Every rank saving is safer, in case one fails." With replicated weights the copies are identical, and concurrent writes to one path are what make the file unsafe.',
      check:{prompt:'Saves on a data-parallel run are slow and sometimes truncated, and every rank logs that it saved. What do you check first?',
        options:[['rank','Whether only rank 0 writes the file'],['disk','Whether the disk is full'],['fmt','Whether to switch file formats']],answer:'rank',
        why:'Every rank logging a save of one file means the file is written many times over.'},
      sources:['PyTorch (2024), Getting Started with Distributed Data Parallel: save and load checkpoints','Li et al. (2020), PyTorch Distributed: Experiences on Accelerating Data Parallel Training']},
    {id:'data.added-tokens',term:'VOCAB',domain:'Data',title:'New tokens need new embedding rows',practice:'code-lab',scenario:'resize',
      objective:'Resize a model\'s embeddings after adding tokens to its tokenizer, and recognize the out-of-range lookup when that step is missed.',
      prerequisites:['foundations.tokens'],
      plain:'Each word piece the model knows has a row in a big lookup table. Teaching the tokenizer new pieces gives them new numbers, but the model\'s table has no rows for those numbers until you make it bigger.',
      technical:'tokenizer.add_tokens or add_special_tokens assigns new ids after the existing vocabulary. The model\'s input embedding (and the output projection, which is often tied to it) has one row per id, so ids beyond its size fail in the lookup. PreTrainedModel.resize_token_embeddings(len(tokenizer)) grows both and updates config.vocab_size. New rows are initialized (recent versions use the mean of existing embeddings) and are learned during fine-tuning. Some models pad the table to a multiple of 64 or 128 for speed, so the table can be larger than the tokenizer.',
      math:'With 32,000 rows and hidden size 4,096, adding 2 tokens adds 2 × 4,096 = 8,192 parameters to the input table, and as many to an untied output layer.',
      misconception:'"Setting vocab_size in the config resizes the model." The config describes the model; it does not reshape weights that already exist.',
      check:{prompt:'After adding tokens, the first batch fails with an index out of range in the embedding. What do you check first?',
        options:[['resize','Whether the embeddings were resized to the tokenizer'],['cfg','Whether config.vocab_size was set'],['seq','Whether the sequence is too long']],answer:'resize',
        why:'An index exactly at the old table size is the first new token, so the table never grew.'},
      sources:['Hugging Face (2024), Transformers documentation: PreTrainedModel.resize_token_embeddings','Sennrich, Haddow and Birch (2016), Neural Machine Translation of Rare Words with Subword Units']},
    {id:'training.logits-to-loss',term:'LOGITS',domain:'Training',title:'Cross-entropy takes logits',practice:'code-lab',scenario:'logits',
      objective:'Pass raw logits to cross-entropy, and recognize a loss stuck at ln(vocab) when probabilities are passed instead.',
      prerequisites:['foundations.tokens'],
      plain:'The model gives a score for every possible next word. The loss function turns those scores into chances itself. If you turn them into chances first, it does it a second time, everything looks equally likely, and the model cannot learn.',
      technical:'torch.nn.functional.cross_entropy combines log_softmax and negative log-likelihood, so its input must be unnormalized logits. Passing softmax probabilities applies softmax twice: inputs between 0 and 1 give an almost uniform second distribution, the loss sits near ln(V), and the gradient through both softmaxes is tiny. Fused log-softmax inside the loss is also more numerically stable than taking the log of probabilities.',
      math:'With V = 32,000 and every input in [0, 1], the second softmax gives each token between e⁰ and e¹ times the same weight, so p(target) ≈ 1/V and loss ≈ ln 32,000 ≈ 10.37.',
      misconception:'"Softmax first makes the loss easier to read." The loss applies it already, and a second pass erases what the model knows.',
      check:{prompt:'A language model\'s loss starts at 10.37 for a 32,000-token vocabulary and does not move. What do you check first?',
        options:[['input','Whether the loss gets logits or probabilities'],['lr','Whether the learning rate is too low'],['data','Whether the data is shuffled']],answer:'input',
        why:'A loss pinned at ln(vocab) with near-zero gradients means the model\'s scores are not reaching the loss as scores.'},
      sources:['PyTorch (2025), torch.nn.CrossEntropyLoss documentation: the input is expected to contain unnormalized logits','Goodfellow, Bengio and Courville (2016), Deep Learning, chapter 6.2.2']},
    {id:'training.functional-dropout',term:'FDROP',domain:'Training',title:'Functional dropout ignores eval mode',practice:'code-lab',scenario:'fdrop',
      objective:'Tie functional dropout to the module\'s training flag, and recognize random outputs in eval mode when it is not.',
      prerequisites:['evals.train-test-separation'],
      plain:'Dropout randomly switches off parts of the network while it learns, and should stop when you test it. One way of writing dropout does not notice that you switched to testing, so answers stay random.',
      technical:'nn.Dropout reads self.training, which model.eval() sets to False. The functional form F.dropout(input, p, training=True) has no module state and defaults to training=True, so it stays active at evaluation unless training=self.training is passed. The symptom is nondeterministic eval and inference with dropout-scaled activations.',
      math:'With p = 0.1, each activation is zeroed with probability 0.1 and the rest scaled by 1/0.9 ≈ 1.11, so two eval passes over one prompt differ on about 10% of units in that layer.',
      misconception:'"model.eval() turns off all dropout." It turns off dropout modules; functional calls only follow it if you pass the flag.',
      check:{prompt:'In eval mode, greedy decoding of the same prompt changes from run to run. What do you check first?',
        options:[['drop','Whether any dropout ignores eval mode'],['temp','Whether temperature is above zero'],['seed','Whether the seed is fixed']],answer:'drop',
        why:'Greedy decoding has no sampling, so randomness in eval mode has to come from the network itself.'},
      sources:['PyTorch (2025), torch.nn.functional.dropout documentation: training defaults to True','Srivastava et al. (2014), Dropout: A Simple Way to Prevent Neural Networks from Overfitting']},
    {id:'training.sdpa-mask',term:'SDPAMASK',domain:'Training',title:'A True in the attention mask means attend',practice:'code-lab',scenario:'sdpa',
      objective:'Build a boolean attention mask in which True marks keys to attend to, and recognize NaN rows and attention on padding when it is inverted.',
      prerequisites:['foundations.attention'],
      plain:'When some inputs are just filler, the model is told which ones to ignore. The fast attention function wants a list of what to look at, not what to skip. Give it the wrong one and the model looks only at the filler.',
      technical:'In torch.nn.functional.scaled_dot_product_attention a boolean attn_mask marks positions that take part in attention with True; a float mask is added to the scores. Many tokenizers return padding masks the other way round, True or 1 for padding. Passing such a mask directly lets queries attend only to padding, and a row with no padding has every key masked, so its softmax divides by zero and returns NaN.',
      math:'For a row whose keys are all masked, every score is −∞, so softmax is e^−∞ / Σ e^−∞ = 0/0, which is NaN, and the NaN spreads through the residual stream.',
      misconception:'"A mask is a mask, the convention does not matter." Boolean masks differ by library; in SDPA True keeps a key and in many tokenizers 1 marks a pad.',
      check:{prompt:'After switching to the fused attention call, unpadded rows give NaN and padded rows attend to pads. What do you check first?',
        options:[['sense','Which value of the mask means attend'],['fp16','Whether fp16 overflowed'],['scale','Whether the scores are scaled']],answer:'sense',
        why:'NaN only on rows without padding, and attention only on pads elsewhere, are the two faces of one inverted mask.'},
      sources:['PyTorch (2025), torch.nn.functional.scaled_dot_product_attention documentation: a True value indicates the element should take part in attention','Vaswani et al. (2017), Attention Is All You Need']},
    {id:'training.amp-clipping',term:'AMPCLIP',domain:'Training',title:'Unscale before clipping',practice:'code-lab',scenario:'ampclip',
      objective:'Unscale gradients before clipping under a GradScaler, and recognize clipping that fires on every step when they are still scaled.',
      prerequisites:['training.mixed-precision','training.gradient-clipping'],
      plain:'Mixed precision blows the numbers up on purpose so small ones are not lost, and shrinks them back just before the update. If you check whether the numbers are too big while they are still blown up, they always look too big, and every update gets cut down.',
      technical:'torch.amp.GradScaler multiplies the loss by a scale factor (65,536 by default to start) before backward, so the gradients carry the same factor. clip_grad_norm_ on those gradients compares a scaled norm with an unscaled threshold. Calling scaler.unscale_(optimizer) first divides the gradients in place and records that they are unscaled, so scaler.step does not divide again; step still skips the update if any gradient is inf or NaN.',
      math:'With scale s = 65,536 and a true gradient norm of 0.93, clipping sees 0.93 × 65,536 ≈ 61,000, rescales to 1.0, and after unscaling the applied norm is 1 / 65,536 ≈ 1.5 × 10⁻⁵, about 60,000 times too small.',
      misconception:'"Clipping works the same with mixed precision." It does only after unscale_; before it, the threshold is compared with numbers inflated by the loss scale.',
      check:{prompt:'Under fp16 with a GradScaler, clipping at 1.0 fires on every step and the logged norm is near 61,000. What do you check first?',
        options:[['unscale','Whether gradients are unscaled before clipping'],['lower','Whether the max norm should be lower'],['lr','Whether the learning rate is too high']],answer:'unscale',
        why:'A logged norm near the loss scale means clipping is reading the scaled gradients.'},
      sources:['PyTorch (2025), Automatic Mixed Precision examples: working with unscaled gradients, gradient clipping','Micikevicius et al. (2018), Mixed Precision Training']},
    {id:'infra.cuda-async-timing',term:'CUDATIME',domain:'Training',title:'GPU work is asynchronous',practice:'code-lab',scenario:'cudatime',
      objective:'Time GPU work with a synchronize or CUDA events, and recognize a benchmark that measures only kernel launches.',
      prerequisites:['training.memory-budget'],
      plain:'When Python tells the GPU to do something, it hands over the job and carries on without waiting. A stopwatch read straight away only times how long it took to hand the job over.',
      technical:'CUDA kernels are queued on a stream and run asynchronously from the host, so a PyTorch call returns once its work is enqueued. Wall-clock timing around GPU code is accurate only if torch.cuda.synchronize() is called before each clock reading, or if torch.cuda.Event(enable_timing=True) records start and end on the stream and elapsed_time is read after the end event completes. Profilers report the GPU-side time directly.',
      math:'If launching the forward pass takes 3.1 ms on the host and the kernels take 61 ms on the GPU, the unsynchronized benchmark reports 3.1 ms, about 20 times too fast.',
      misconception:'"The call returned, so the work is done." On a GPU the call returns when the work is queued; a value read back, a synchronize or an event wait is what makes the host wait for it.',
      check:{prompt:'A benchmark reports a large model\'s forward pass in a few milliseconds, far below what the profiler shows. What do you check first?',
        options:[['sync','Whether the timer waits for the GPU'],['warm','Whether the first run was a warm-up'],['batch','Whether the batch size is right']],answer:'sync',
        why:'A host clock read before the queue drains times the launch, not the work.'},
      sources:['PyTorch (2025), CUDA semantics: asynchronous execution, time measurements without synchronization are not accurate','NVIDIA (2024), CUDA C++ Programming Guide: asynchronous concurrent execution']},
    {id:'distributed.checkpoint-map-location',term:'MAPLOC',domain:'Distributed systems',title:'Load checkpoints onto the CPU first',practice:'code-lab',scenario:'mapload',
      objective:'Load a checkpoint with map_location set, and recognize one GPU running out of memory while every rank loads.',
      prerequisites:['distributed.rank-zero-save','training.checkpoint-resume'],
      plain:'A saved checkpoint remembers which graphics card it came from. If every worker opens it without saying where to put it, they all pile their copy onto that first card, and it overflows.',
      technical:'torch.load deserializes tensor storages on the CPU and then moves them to the device they were saved from. A checkpoint written by rank 0 records cuda:0, so in a multi-GPU job every rank materializes its copy on GPU 0. Passing map_location=\'cpu\' (or the rank\'s own device) controls where tensors land; the model is then moved to the rank\'s GPU.',
      math:'Eight ranks each loading a 14 GB state onto GPU 0 need 8 × 14 = 112 GB there, more than an 80 GB GPU holds, while ranks 1 to 7 use none of theirs during the load.',
      misconception:'"Each process only touches its own GPU." It touches whichever device the checkpoint names unless map_location says otherwise.',
      check:{prompt:'Resuming an eight-GPU job, only GPU 0 runs out of memory while the checkpoint loads. What do you check first?',
        options:[['map','Whether torch.load sets map_location'],['size','Whether the checkpoint is corrupted'],['batch','Whether the batch size grew']],answer:'map',
        why:'Every rank landing on one GPU is the default device restore at work.'},
      sources:['PyTorch (2025), torch.load documentation: storages are moved to the device they were saved from unless map_location is given','PyTorch (2025), Saving and loading models across devices']},
    {id:'training.no-grad-forward',term:'NOGRAD',domain:'Training',title:'Gradients need a recorded graph',practice:'code-lab',scenario:'nograd',
      objective:'Keep no_grad and inference_mode out of the training forward pass, and recognize the error backward raises when the loss has no graph.',
      prerequisites:['evals.train-eval-mode','training.zero-grad'],
      plain:'To learn, the model has to remember every step it took to get its answer, so it can work out which weights to blame. Turning that memory off is right when you only want answers, and wrong when you want to learn from them.',
      technical:'Autograd records operations on tensors that require grad and attaches a grad_fn to each result. Under torch.no_grad() or torch.inference_mode() nothing is recorded, so the loss has requires_grad=False and no grad_fn, and loss.backward() raises. Calling requires_grad_() on that loss silences the error but makes it a leaf with no path to the parameters, so every parameter gradient stays None. model.train() and model.eval() switch layer behaviour; they do not turn recording on or off.',
      math:'backward computes ∂L/∂θ by walking the graph from L back to each parameter θ. With no recorded graph there is no path, so no ∂L/∂θ can be formed.',
      misconception:'"model.train() turns gradients on." It only switches layers such as dropout into training behaviour; whether gradients are recorded is set by no_grad, inference_mode and requires_grad.',
      check:{prompt:'loss.backward() raises "element 0 of tensors does not require grad". What do you check first?',
        options:[['nograd','Whether the forward pass ran under no_grad'],['lr','Whether the learning rate is zero'],['train','Whether model.train() was called']],answer:'nograd',
        why:'A loss with no grad_fn means nothing was recorded on the way to it.'},
      sources:['PyTorch (2025), torch.no_grad documentation','PyTorch (2025), Autograd mechanics: locally disabling gradient computation']},
    {id:'pretraining.head-split',term:'HEADS',domain:'Pretraining',title:'Split heads per position',practice:'code-lab',scenario:'heads',
      objective:'Split a (B, T, C) tensor into attention heads with view then transpose, and recognize a split that scrambles positions without any error.',
      prerequisites:['pretraining.attention-scale','pretraining.causal-mask'],
      plain:'Each head should look at its own slice of every word. Reshaping the numbers the wrong way hands each head a chunk of consecutive words instead, so the heads look at jumbled pieces and the model learns worse without ever crashing.',
      technical:'A (B, T, C) activation stores each position\'s C channels contiguously. view and reshape reinterpret that memory order without moving data, so view(B, H, T, D) splits the flattened T × C values into H consecutive chunks. The correct split is view(B, T, H, D), which divides each position\'s channels into H groups of D, followed by transpose(1, 2) to get (B, H, T, D). Merging heads reverses it: transpose(1, 2), then contiguous() or reshape, then view(B, T, C).',
      math:'Element (b, t, h·D + d) of x belongs at (b, h, t, d). view(B, H, T, D) instead sends flat index t·C + h·D + d to head ⌊(t·C + h·D + d) / (T·D)⌋, which mixes positions and channels.',
      misconception:'"If the shapes match, the split is right." Both splits give (B, H, T, D); only the order of the view and the transpose decides which values land in each head.',
      check:{prompt:'A model trains with no errors but plateaus well above the reference, and its attention maps look striped. What do you check first?',
        options:[['split','How the heads are split'],['lr','The learning-rate schedule'],['data','Whether the data was shuffled']],answer:'split',
        why:'A wrong head split changes no shapes and raises no error; only the results show it.'},
      sources:['PyTorch (2025), torch.Tensor.view documentation','Vaswani et al. (2017), Attention Is All You Need']},
    {id:'training.low-precision-accumulation',term:'BFSUM',domain:'Training',title:'Accumulate in float32',practice:'code-lab',scenario:'bfsum',
      objective:'Accumulate sums and running metrics in float32, and recognize a bfloat16 total that stops growing.',
      prerequisites:['training.mixed-precision'],
      plain:'bfloat16 numbers keep only about three digits. Add a small number to a big total and the small one rounds away, so a running sum quietly stops growing.',
      technical:'bfloat16 has 8 bits of significand precision (7 stored), so neighbouring values near 1,024 are 8 apart and anything smaller than 4 added there rounds back. float16 keeps 11 bits but overflows past 65,504. Mixed-precision recipes keep reductions, optimizer state and logged metrics in float32 for this reason. Python scalars do not raise a tensor\'s dtype under type promotion, so starting a total at 0.0 still gives a bfloat16 tensor once a bfloat16 loss is added.',
      math:'Spacing is 2^(e−7) for a bfloat16 value in [2^e, 2^(e+1)). At 1,024 = 2^10 the spacing is 8, so 1,024 + 2.3 rounds to 1,024. The epoch mean then reads 1,024 / 20,000 ≈ 0.051 instead of 2.3.',
      misconception:'"bfloat16 has the range of float32, so it is fine for sums." It has the range, not the precision: big totals swallow small additions.',
      check:{prompt:'Per-step losses look normal, but the epoch mean is far too small and stops changing as the epoch gets longer. What do you check first?',
        options:[['dtype','The dtype of the running total'],['div','Whether it divides by the right count'],['detach','Whether the loss is detached']],answer:'dtype',
        why:'A total that stops growing as more steps are added is a precision floor.'},
      sources:['PyTorch (2025), torch.finfo: bfloat16 and float16 precision','Kalamkar et al. (2019), A Study of BFLOAT16 for Deep Learning Training']},
    {id:'pretraining.contiguous-view',term:'CONTIG',domain:'Pretraining',title:'view needs a compatible layout',practice:'code-lab',scenario:'contig',
      objective:'Merge attention heads after a transpose with contiguous().view or reshape, and recognize the stride error view raises.',
      prerequisites:['pretraining.head-split'],
      plain:'A tensor is one long row of numbers plus a rule for reading it as a grid. Transpose only changes the rule, so the numbers are no longer stored in the order the next step expects. Copying them into the new order first lets you regroup them.',
      technical:'Tensor.view returns a tensor that shares storage and only changes shape and strides, so it works only when the requested shape can be read with some stride pattern from the existing memory. transpose(1, 2) on (B, H, T, D) gives (B, T, H, D) with non-contiguous strides, and merging H and D then has no valid stride. contiguous() copies into row-major order; reshape returns a view when it can and a copy when it must.',
      math:'For a contiguous (B, T, H, D) tensor the strides are (T·H·D, H·D, D, 1), so H and D merge into one dimension of stride 1. After transposing a contiguous (B, H, T, D) tensor the strides are (H·T·D, D, T·D, 1): the H stride T·D is not D × the D size, so the two cannot merge.',
      misconception:'"transpose moves the data." It only swaps strides; the data stays where it was until something copies it.',
      check:{prompt:'view raises "size is not compatible with input tensor\'s size and stride" right after a transpose. What fixes it?',
        options:[['contig','Call contiguous() first, or use reshape'],['detach','Detach the tensor first'],['float','Cast the tensor to float32']],answer:'contig',
        why:'The data has to be copied into the new order before view can regroup it.'},
      sources:['PyTorch (2025), torch.Tensor.view documentation','PyTorch (2025), torch.Tensor.contiguous documentation']},
    {id:'training.inplace-autograd',term:'INPLACE',domain:'Training',title:'Do not overwrite saved tensors',practice:'code-lab',scenario:'inplace',
      objective:'Recognize an in-place op on a tensor autograd saved for backward, and replace it with an out-of-place op.',
      prerequisites:['training.no-grad-forward'],
      plain:'To learn, the model keeps a copy of some in-between answers. Writing over one of them in place breaks the record, so PyTorch stops rather than learn from wrong numbers.',
      technical:'Autograd saves some inputs or outputs for backward (sigmoid saves its output) and tracks a version counter on each tensor. Every in-place op bumps the counter. At backward, a saved tensor whose version changed raises a RuntimeError. Going through .data skips the counter and gives silently wrong gradients.',
      math:'For a = σ(h), ∂a/∂h = a(1 − a). If a is overwritten with 2a, backward would use 2a(1 − 2a), which is not the derivative of anything in the forward pass.',
      misconception:'"Wrapping the in-place op in no_grad makes it safe." no_grad stops recording new ops; it does not stop the write to a tensor autograd already saved.',
      check:{prompt:'backward raises "modified by an inplace operation ... output 0 of SigmoidBackward0". What do you change?',
        options:[['outplace','Make the op after sigmoid out of place'],['data','Apply it through .data'],['retain','Call backward with retain_graph=True']],answer:'outplace',
        why:'Only an out-of-place op leaves the saved sigmoid output intact and the gradient correct.'},
      sources:['PyTorch (2025), Autograd mechanics: in-place operations with autograd','Paszke et al. (2017), Automatic differentiation in PyTorch']},
    {id:'distributed.gradient-average',term:'GRADAVG',domain:'Distributed systems',title:'Average, do not sum, data-parallel gradients',practice:'code-lab',scenario:'gradavg',
      objective:'Sync data-parallel gradients with all_reduce and divide by world size, and recognize an update that grows with the number of ranks.',
      prerequisites:['distributed.collectives'],
      plain:'Eight workers each work out which way to nudge the model. Adding their eight answers makes the step eight times too big; averaging them gives the step one worker would take with all the data.',
      technical:'all_reduce with ReduceOp.SUM leaves the elementwise sum on every rank. With per-rank mean losses, the sum is world_size times the global-batch mean gradient. DistributedDataParallel averages gradients during backward, so a hand-written sync must divide by world_size to match it.',
      math:'With N ranks each holding gᵢ = ∇Lᵢ, SUM gives Σgᵢ = N·ḡ where ḡ = (1/N)Σgᵢ is the gradient of the global-batch mean loss. The update −η·Σgᵢ equals −(Nη)·ḡ: an N-times larger learning rate.',
      misconception:'"More GPUs just means a bigger batch, so the sum is right." The loss each rank computes is already a mean over its batch; summing across ranks multiplies the step instead of averaging the batch.',
      check:{prompt:'A run that is stable on one GPU diverges on eight, with gradient norms about 8x larger. What do you check first?',
        options:[['avg','Whether the gradient sync divides by world size'],['seed','Whether every rank uses the same seed'],['data','Whether the data is sharded']],answer:'avg',
        why:'A step that grows with the number of ranks points at a sum where a mean belongs.'},
      sources:['PyTorch (2025), torch.distributed all_reduce documentation','PyTorch (2025), DistributedDataParallel documentation']},
    {id:'pretraining.softmax-axis',term:'SOFTDIM',domain:'Pretraining',title:'Softmax over the keys',practice:'code-lab',scenario:'softdim',
      objective:'Apply attention softmax over the key dimension, and recognize weights that do not sum to 1 per query.',
      prerequisites:['pretraining.attention-scale'],
      plain:'Each word decides how much to listen to every other word, and its shares must add up to one whole. Normalizing the wrong way makes some words listen to everything and others to nothing.',
      technical:'Attention scores have shape (batch, heads, queries, keys). softmax(dim=-1) normalizes each query\'s row over the keys, so weights @ v is a convex mix of value vectors. Normalizing over dim=-2 makes columns sum to 1 instead, so row sums vary and the output scale drifts with sequence length.',
      math:'For query i, wᵢⱼ = exp(sᵢⱼ) / Σₖ exp(sᵢₖ), so Σⱼ wᵢⱼ = 1 and each wᵢⱼ > 0. Over the other axis the denominator is Σₖ exp(sₖⱼ), which fixes Σᵢ wᵢⱼ = 1 but leaves Σⱼ wᵢⱼ anywhere in (0, T).',
      misconception:'"Softmax makes everything sum to 1." It makes one axis sum to 1; which axis decides what the weights mean.',
      check:{prompt:'Attention weights for one query add up to 3.2. What is most likely wrong?',
        options:[['axis','Softmax ran over the wrong dimension'],['scale','The scores were not scaled'],['mask','The causal mask is missing']],answer:'axis',
        why:'Softmax over the keys always gives a row that sums to exactly 1, scaled or masked or not.'},
      sources:['Vaswani et al. (2017), Attention Is All You Need','PyTorch (2025), torch.softmax documentation']},
    {id:'pretraining.weight-tying',term:'TIE',domain:'Pretraining',title:'Tie the output head to the embedding',practice:'code-lab',scenario:'tie',
      objective:'Tie input and output embeddings by sharing one Parameter, and recognize an untied copy from the parameter count.',
      prerequisites:['data.added-tokens'],
      plain:'The table that turns words into numbers can also turn numbers back into words. Sharing one table saves memory and keeps both directions in step; a copy is a second table that slowly drifts away.',
      technical:'Weight tying sets the output projection\'s weight to the same Parameter as the token embedding, so both use one vocab × width matrix and its gradient is the sum of both uses. Assigning nn.Parameter(emb.clone()) creates an independent leaf with its own storage, gradient and optimizer state.',
      math:'With vocabulary V = 50,257 and width d = 768, one matrix is V·d ≈ 38.6M parameters. Tied, the gradient is ∂L/∂E = (∂L/∂E)ᵢₙ + (∂L/∂E)ₒᵤₜ; untied, each copy gets only its own term.',
      misconception:'"Copying the values ties them." A copy starts equal but is updated separately; only the same object stays tied.',
      check:{prompt:'A tied model reports 38.6M more parameters than its spec. What do you check?',
        options:[['copy','Whether the head holds a copy instead of the same Parameter'],['vocab','Whether the vocabulary grew'],['bias','Whether the head has a bias']],answer:'copy',
        why:'38.6M is exactly one vocab × width matrix, the size of a second embedding.'},
      sources:['Press and Wolf (2017), Using the Output Embedding to Improve Language Models','Inan et al. (2017), Tying Word Vectors and Word Classifiers']},
    {id:'evals.argmax-axis',term:'ARGMAX',domain:'Evaluation',title:'Take the top class per example',practice:'code-lab',scenario:'argmax',
      objective:'Compute predictions with argmax over the class dimension, and recognize a shape error from argmax over examples.',
      prerequisites:['evals.train-eval-mode'],
      plain:'To grade answers you pick, for each question, the answer the model liked best. Picking, for each answer, the question that liked it most gives a list of the wrong length.',
      technical:'Classifier logits are shaped (N, C). argmax(dim=-1) returns N class indices, one per example, comparable with N labels. argmax(dim=0) returns C example indices, which only broadcasts against labels when N happens to equal C, and then measures nothing.',
      math:'ŷᵢ = argmaxⱼ zᵢⱼ for each example i, and accuracy = (1/N) Σᵢ 1[ŷᵢ = yᵢ]. Over dim 0 the result is aⱼ = argmaxᵢ zᵢⱼ, indexed by class, not by example.',
      misconception:'"A metric that runs without error is right." When the batch size equals the number of classes the wrong axis runs and reports a meaningless number.',
      check:{prompt:'logits is (256, 10). Which line gives one prediction per example?',
        options:[['last','logits.argmax(dim=-1)'],['first','logits.argmax(dim=0)'],['flat','logits.argmax()']],answer:'last',
        why:'The class dimension is the last one; argmax over it leaves one index per example.'},
      sources:['PyTorch (2025), torch.argmax documentation','Goodfellow et al. (2016), Deep Learning, chapter 6']},
    {id:'distributed.data-sharding',term:'SHARD',domain:'Distributed systems',title:'Give each rank its own data',practice:'code-lab',scenario:'shard',
      objective:'Shard a dataset across data-parallel ranks with DistributedSampler, and recognize ranks that all read the full dataset.',
      prerequisites:['data.epoch-shuffle'],
      plain:'Eight people splitting a reading list should each take a different eighth. If everyone reads the whole list, the work takes eight times longer and nobody learns anything new from the others.',
      technical:'In data parallelism each rank runs the same model on a different mini-batch and gradients are averaged. DistributedSampler partitions indices so rank r reads every world_size-th example from offset r (after a shared shuffle). Without it each DataLoader iterates the full dataset, ranks see the same batches, and an epoch costs world_size times the steps.',
      math:'With N examples and W ranks each rank should read N/W per epoch: 1,200,000 / 8 = 150,000. Unsharded, each reads N, so the global batch repeats each example W times per epoch.',
      misconception:'"More GPUs automatically split the data." Each process builds its own loader; only the sampler splits the data.',
      check:{prompt:'Eight ranks each log 1.2M examples per epoch on a 1.2M-example dataset. What is missing?',
        options:[['sampler','A DistributedSampler on each rank'],['shuffle','Shuffling'],['batch','A smaller batch size']],answer:'sampler',
        why:'Each rank should see 150,000 examples; seeing all 1.2M means the data is not sharded.'},
      sources:['PyTorch (2025), torch.utils.data.distributed.DistributedSampler documentation','Li et al. (2020), PyTorch Distributed: Experiences on Accelerating Data Parallel Training']},
    {id:'post-training.prompt-masking',term:'SFTMASK',domain:'Post-training',title:'Mask the prompt in fine-tuning',practice:'code-lab',scenario:'sftmask',
      objective:'Compute supervised fine-tuning loss on answer tokens only, and recognize labels that mask the wrong span.',
      prerequisites:['post-training.loss-masking'],
      plain:'When you teach by example, you grade the answer, not the question. Grading the question teaches the student to rewrite questions.',
      technical:'SFT batches concatenate prompt and response. Labels are a copy of input_ids with the prompt positions set to -100, the ignore_index of cross-entropy, so gradients come only from response tokens. Masking the response instead trains a language model of prompts.',
      math:'L = −(1/|A|) Σ_{t∈A} log p(x_t | x_<t), where A is the set of answer positions; positions labelled −100 are left out of both the sum and the count.',
      misconception:'"Training on the prompt too is just extra data." It shifts the objective toward predicting user text instead of answering it.',
      check:{prompt:'Which positions should carry a label of -100 in SFT?',
        options:[['prompt','The prompt tokens'],['answer','The answer tokens'],['none','None of them']],answer:'prompt',
        why:'Only answer tokens should be scored, so the prompt is ignored.'},
      sources:['Ouyang et al. (2022), Training language models to follow instructions with human feedback','Hugging Face (2025), TRL SFTTrainer documentation']},
    {id:'inference.greedy-decoding',term:'GREEDY',domain:'Inference',title:'Temperature 0 is greedy decoding',practice:'code-lab',scenario:'greedy',
      objective:'Treat temperature 0 as argmax decoding, and recognize a sampler that silently replaces it with another temperature.',
      prerequisites:['inference.sampling'],
      plain:'Turning the randomness dial to zero should mean "always pick the favourite". A sampler that treats zero as "normal randomness" gives a different answer each time.',
      technical:'Sampling divides logits by T before softmax; as T → 0 the distribution collapses onto the argmax. T = 0 itself is a division by zero, so samplers special-case it as greedy decoding. Substituting T = 1 samples the model\'s full distribution and breaks repeatable evals.',
      math:'p_i(T) = exp(z_i/T) / Σ_j exp(z_j/T). As T → 0⁺, p_i → 1 for i = argmax z and 0 otherwise; at T = 1 it is the model\'s own softmax.',
      misconception:'"Temperature 0 just means a low temperature." It means no sampling at all, and it has to be handled before the division.',
      check:{prompt:'What should a sampler return at temperature 0?',
        options:[['argmax','The most likely token'],['t1','A sample at temperature 1'],['nan','An error']],answer:'argmax',
        why:'Temperature 0 is the limit of sharpening, which is greedy decoding.'},
      sources:['Holtzman et al. (2020), The Curious Case of Neural Text Degeneration','PyTorch (2025), torch.multinomial documentation']},
    {id:'inference.stop-token',term:'EOS',domain:'Inference',title:'Stop at end of sequence',practice:'code-lab',scenario:'eos',
      objective:'End generation on the end-of-sequence token, and recognize answers that always run to the token limit.',
      prerequisites:['inference.batched-padding'],
      plain:'A speaker signals "I\'m done" with a special word. If you listen for the wrong signal, they keep talking until the timer runs out.',
      technical:'Causal language models are trained to emit an end-of-sequence token after a complete response. Decoding loops check for it (eos_token_id, or a list of stop ids for chat models) and stop. Checking a different id such as pad means decoding only stops at max_new_tokens, wasting compute and producing hallucinated continuations.',
      math:'Expected decode cost is proportional to tokens generated. If answers end at a median of 41 tokens but run to 256, decoding does about 6 times the work.',
      misconception:'"max_new_tokens is the stop condition." It is a safety cap; the stop token ends a normal answer.',
      check:{prompt:'Every answer is exactly max_new tokens long. What do you check first?',
        options:[['eos','Which token id the loop stops on'],['temp','The temperature'],['cache','The KV cache']],answer:'eos',
        why:'Answers that always hit the cap usually mean the end-of-sequence check never fires.'},
      sources:['Radford et al. (2019), Language Models are Unsupervised Multitask Learners','Hugging Face (2025), Transformers text generation documentation']},
    {id:'post-training.kl-penalty',term:'KLPEN',domain:'Post-training',title:'The KL penalty keeps RL near the reference',practice:'code-lab',scenario:'klpen',
      objective:'Shape the RLHF reward as score minus β·KL, and recognize a policy that drifts because the penalty has the wrong sign.',
      prerequisites:['post-training.reward-hacking'],
      plain:'A leash keeps a dog near the path. Paying the dog for every step it runs away is the opposite of a leash.',
      technical:'In PPO-style RLHF the per-sample reward is r = s − β·KL(π‖π_ref), estimated from the summed log-ratio of policy and reference token probabilities. The penalty keeps the policy within the region where the reward model is reliable. A positive sign rewards divergence and accelerates reward hacking.',
      math:'r = s − β Σ_t (log π(y_t|·) − log π_ref(y_t|·)). With β = 0.05 and KL = 40 nats the penalty is 2.0; with the sign flipped the same drift adds 2.0 instead.',
      misconception:'"The KL term is just regularization noise." It is what stops the policy from exploiting the reward model.',
      check:{prompt:'KL to the reference rises every step during RL. Which reward line is suspect?',
        options:[['plus','reward = score + beta * kl'],['minus','reward = score - beta * kl'],['clip','A clipped score']],answer:'plus',
        why:'Adding the KL pays the policy to drift away from the reference.'},
      sources:['Stiennon et al. (2020), Learning to summarize from human feedback','Ouyang et al. (2022), Training language models to follow instructions with human feedback']},
    {id:'evals.perplexity',term:'PPL',domain:'Evaluation',title:'Perplexity is e to the mean loss',practice:'code-lab',scenario:'ppl',
      objective:'Compute perplexity from the mean per-token loss, and recognize an overflow from exponentiating a summed loss.',
      prerequisites:['evals.train-eval-mode'],
      plain:'Perplexity says how many choices the model is effectively torn between at each word. It is built from the average surprise per word, not the total over a whole book.',
      technical:'Perplexity = exp(mean token negative log-likelihood). Summing losses with reduction=\'sum\' and counting tokens lets batches of different lengths combine exactly; the division must happen before exp. exp of a summed loss overflows float64 for any sizeable eval set.',
      math:'PPL = exp((1/N) Σ_t −log p(x_t | x_<t)). With a total of 1.84 × 10⁶ nats over 640,000 tokens the mean is 2.875 and PPL ≈ 17.7; exp(1.84 × 10⁶) overflows, since float64 tops out near exp(709).',
      misconception:'"Perplexity and loss are interchangeable." They are related by exp, so a loss of 2.88 is a perplexity of about 17.7.',
      check:{prompt:'Mean loss per token is 2.0. What is the perplexity?',
        options:[['e2','About 7.4'],['two','2.0'],['half','0.5']],answer:'e2',
        why:'Perplexity is e to the mean loss, and e² ≈ 7.39.'},
      sources:['Jelinek et al. (1977), Perplexity: a measure of the difficulty of speech recognition tasks','Hugging Face (2025), Perplexity of fixed-length models']},
    {id:'pretraining.layer-norm',term:'LNORM',domain:'Pretraining',title:'Layer norm runs over the model width',practice:'code-lab',scenario:'lnorm',
      objective:'Build LayerNorm over the feature dimension, and recognize a norm built for the wrong trailing shape.',
      prerequisites:['pretraining.head-split'],
      plain:'Layer norm rescales each word\'s list of features so it has a steady size. It works on one word at a time, across that word\'s features, not across the sentence.',
      technical:'nn.LayerNorm(normalized_shape) computes mean and variance over the trailing dimensions given, per position, then applies a learned scale and shift. Transformer activations are (batch, positions, width), so normalized_shape is the width. Passing the sequence length fails on shape, or worse, normalizes across positions and leaks information between tokens.',
      math:'y = (x − μ) / sqrt(σ² + ε) · γ + β, with μ and σ² over the d_model = 768 features of one token.',
      misconception:'"Normalize over the sequence so all tokens are on the same scale." Layer norm is per token; mixing positions breaks causal masking.',
      check:{prompt:'Activations are (8, 1024, 768). What should normalized_shape be?',
        options:[['width','768'],['seq','1024'],['both','(1024, 768)']],answer:'width',
        why:'Each token is normalized across its own 768 features.'},
      sources:['Ba et al. (2016), Layer Normalization','PyTorch (2025), torch.nn.LayerNorm documentation']},
    {id:'pretraining.residual-stream',term:'RESID',domain:'Pretraining',title:'Sublayers add onto the residual stream',practice:'code-lab',scenario:'resid',
      objective:'Write transformer blocks as x = x + f(x), and recognize a deep model that stalls because a block overwrites its input.',
      prerequisites:['pretraining.layer-norm'],
      plain:'Each layer should add a note to a shared page, not tear the page out and write a new one. Then the original text, and the feedback on it, survives all the way through.',
      technical:'Residual connections give every block an identity path: the output is the input plus the sublayer\'s contribution. Gradients flow back along that path without passing through each sublayer\'s Jacobian, which is what lets dozens of layers train. A block that assigns x = f(x) removes the path, and gradients through 48 stacked attention layers shrink toward zero.',
      math:'With x_{l+1} = x_l + f(x_l), ∂x_{l+1}/∂x_l = I + ∂f/∂x_l, so the identity term carries the gradient even when ∂f/∂x is small. Without it, the gradient is a product of 48 such Jacobians.',
      misconception:'"Residuals are an optimization trick you can leave out of small changes." Removing one in every block removes the identity path for the whole network.',
      check:{prompt:'A 48-layer model trains no faster than a 2-layer one and its embedding gradient is near zero. What do you check first?',
        options:[['resid','Whether each block adds its output onto x'],['lr','The learning rate'],['vocab','The vocabulary size']],answer:'resid',
        why:'Without the addition there is no identity path and gradients vanish across depth.'},
      sources:['He et al. (2016), Deep Residual Learning for Image Recognition','Vaswani et al. (2017), Attention Is All You Need']},
    {id:'pretraining.position-embedding',term:'POSEMB',domain:'Pretraining',title:'Positions index the position table',practice:'code-lab',scenario:'posemb',
      objective:'Look up learned position embeddings with 0 to T - 1, and recognize a lookup that uses token ids by mistake.',
      prerequisites:['pretraining.causal-mask'],
      plain:'A word needs two labels: which word it is, and which seat it sits in. The seat numbers are 1, 2, 3, not the word\'s dictionary number.',
      technical:'Models with learned absolute positions keep a table of block_size rows. The embedding of a sequence is tok_emb(ids) + pos_emb(arange(T)), where the position term broadcasts across the batch. Indexing the position table with token ids goes out of range whenever an id exceeds block_size − 1, and otherwise encodes identity twice and order not at all.',
      math:'With a 1,024-row table valid indices are 0 to 1,023. A GPT-2 vocabulary has ids up to 50,256, so most token ids are out of range for the position table.',
      misconception:'"The position embedding knows the position from the token." It only knows what index you pass it.',
      check:{prompt:'Which tensor should index the position embedding for a sequence of length T?',
        options:[['arange','torch.arange(T)'],['ids','The token ids'],['len','torch.tensor(T)']],answer:'arange',
        why:'Positions are 0 to T − 1, one per token.'},
      sources:['Radford et al. (2019), Language Models are Unsupervised Multitask Learners','PyTorch (2025), torch.nn.Embedding documentation']},
    {id:'inference.nucleus-sampling',term:'TOPP',domain:'Inference',title:'Top-p keeps the likely head',practice:'code-lab',scenario:'topp',
      objective:'Implement nucleus (top-p) filtering over descending probabilities, and recognize a filter that keeps the tail instead.',
      prerequisites:['inference.sampling'],
      plain:'Top-p says: consider only the favourites that together cover 90% of the odds. Counting from the least likely end picks the long shots instead.',
      technical:'Nucleus sampling sorts the next-token distribution in descending order, takes the smallest prefix whose cumulative mass reaches p, zeroes the rest and samples from the renormalized prefix. Sorting ascending turns the same code into a filter that keeps low-probability tokens, which produces incoherent text.',
      math:'Keep the smallest set V_p of tokens, taken in descending order of probability, with Σ_{x∈V_p} P(x) ≥ p, then sample from P(x) / Σ_{V_p} P.',
      misconception:'"Top-p and top-k are the same knob." Top-k keeps a fixed count; top-p keeps however many tokens it takes to reach the mass p.',
      check:{prompt:'Before taking the cumulative sum in top-p, how should probabilities be sorted?',
        options:[['desc','Most to least likely'],['asc','Least to most likely'],['none','No sort is needed']],answer:'desc',
        why:'The nucleus is the head of the distribution, so the cumulative sum must start at the most likely token.'},
      sources:['Holtzman et al. (2020), The Curious Case of Neural Text Degeneration','Hugging Face (2025), Transformers text generation documentation']},
    {id:'evals.mean-pooling',term:'MEANPOOL',domain:'Evaluation',title:'Mean pooling divides by real tokens',practice:'code-lab',scenario:'meanpool',
      objective:'Mean-pool token embeddings with the attention mask, and recognize pooling that shrinks with padding.',
      prerequisites:['inference.batched-padding'],
      plain:'To average a team\'s scores you divide by the players who played, not by the size of the bench.',
      technical:'Sentence embeddings are often the mean of the token states over real tokens: sum of hidden states times the mask, divided by the mask sum per row. Dividing by the padded length scales each embedding by real_len / padded_len, so short texts get short vectors and lose dot-product comparisons; cosine similarity would hide the scale but the padding still mixes in if the mask is skipped.',
      math:'e = Σ_t m_t h_t / Σ_t m_t. A 12-token text padded to 128 divided by 128 comes out at 12/128 ≈ 0.09 of its true size.',
      misconception:'"Padding is masked, so the mean is fine." The mask has to be used in the count as well as the sum.',
      check:{prompt:'A 12-token text is padded to 128. What should its masked sum be divided by?',
        options:[['twelve','12'],['pad','128'],['batch','All real tokens in the batch']],answer:'twelve',
        why:'The mean is over that row\'s real tokens only.'},
      sources:['Reimers and Gurevych (2019), Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks','Sentence Transformers (2025), Pooling module documentation']},
    {id:'post-training.dpo-loss',term:'DPOLOSS',domain:'Post-training',title:'The DPO loss favours the chosen answer',practice:'code-lab',scenario:'dpo',
      objective:'Write the DPO loss with the chosen log-ratio minus the rejected one, and recognize training that learns the reverse preference.',
      prerequisites:['post-training.dpo-tradeoffs'],
      plain:'Preference training is told "this answer beat that one". If you swap which is which, the model faithfully learns to prefer the loser.',
      technical:'DPO compares the policy\'s log-probability ratios to a frozen reference for a chosen answer y_w and a rejected answer y_l, and minimizes −log σ(β·(r_w − r_l)), where r = log π(y|x) − log π_ref(y|x). Reversing the margin turns the same gradient toward the rejected answer, so held-out preference accuracy falls below where it started.',
      math:'L = −E[log σ(β (log π(y_w)/π_ref(y_w) − log π(y_l)/π_ref(y_l)))], with β = 0.1 here. The loss is log 2 ≈ 0.693 when the two ratios are equal.',
      misconception:'"The sign only changes how the loss is reported." It changes which answer every gradient step pushes up.',
      check:{prompt:'Preference accuracy falls from 62% to 29% during DPO. Which line is suspect?',
        options:[['margin','The chosen-minus-rejected margin'],['beta','beta = 0.1'],['mean','Averaging over the batch']],answer:'margin',
        why:'A reversed margin trains the policy toward the rejected answers.'},
      sources:['Rafailov et al. (2023), Direct Preference Optimization: Your Language Model is Secretly a Reward Model','Hugging Face (2025), TRL DPOTrainer documentation']},
    {id:'inference.grouped-query-attention',term:'GQA',domain:'Inference',title:'Query groups share one KV head',practice:'code-lab',scenario:'gqa',
      objective:'Expand grouped KV heads so each query group reads its own shared head, and recognize an expansion that tiles heads in the wrong order.',
      prerequisites:['pretraining.head-split'],
      plain:'Grouped-query attention lets several readers share one set of notes. Readers 1 to 4 share notes A, readers 5 to 8 share notes B. Handing out A, B, C, D, A, B, C, D gives most readers someone else\'s notes.',
      technical:'With H query heads and H_kv key-value heads, each KV head serves n_rep = H / H_kv consecutive query heads. Before the attention product the KV tensor (B, H_kv, T, D) is expanded to (B, H, T, D) with repeat_interleave along the head dimension. Tensor.repeat tiles the whole head stack instead, which keeps the shape but pairs most query heads with the wrong KV head.',
      math:'With H = 32 and H_kv = 8, n_rep = 4 and query head h reads KV head ⌊h / 4⌋. Tiling gives KV head h mod 8, which matches only for h = 0 to 3 of group 0, h = 8 to 11 never.',
      misconception:'"If the shapes match, the heads line up." Both expansions give (B, 32, T, D); only the order differs.',
      check:{prompt:'With 32 query heads and 8 KV heads, which KV head does query head 5 read?',
        options:[['one','KV head 1'],['five','KV head 5'],['zero','KV head 0']],answer:'one',
        why:'Query heads 4 to 7 form the second group, which shares KV head 1.'},
      sources:['Ainslie et al. (2023), GQA: Training Generalized Multi-Query Transformer Models from Multi-Head Checkpoints','Shazeer (2019), Fast Transformer Decoding: One Write-Head is All You Need']},
    {id:'pretraining.rms-norm',term:'RMSNORM',domain:'Pretraining',title:'RMS norm divides by the root mean square',practice:'code-lab',scenario:'rmsnorm',
      objective:'Write RMS normalization with the square root, and recognize a norm that leaves tokens at 1/RMS.',
      prerequisites:['pretraining.layer-norm'],
      plain:'RMS norm brings every word\'s features to a steady overall size. To undo a size of 4 you divide by 4, not by 16.',
      technical:'RMSNorm skips layer norm\'s mean subtraction and divides each token by the root mean square of its features, then applies a learned gain. Dividing by the mean square instead of its root returns 1/RMS: large activations shrink, small ones are amplified without bound, and a near-zero token produces huge values that end in NaN.',
      math:'y = x / sqrt(mean(x²) + ε) · g. For a token with RMS 4, mean(x²) = 16, so dividing by 16 leaves RMS 4/16 = 0.25.',
      misconception:'"RMS norm and layer norm are the same thing." RMS norm does not subtract the mean, and both divide by a root.',
      check:{prompt:'A token has RMS 4. After a correct RMS norm with gain 1, what is its RMS?',
        options:[['one','1'],['quarter','0.25'],['four','4']],answer:'one',
        why:'Dividing by the root mean square leaves RMS 1.'},
      sources:['Zhang and Sennrich (2019), Root Mean Square Layer Normalization','Touvron et al. (2023), LLaMA: Open and Efficient Foundation Language Models']},
    {id:'pretraining.swiglu',term:'SWIGLU',domain:'Pretraining',title:'SwiGLU multiplies a gate into the MLP',practice:'code-lab',scenario:'swiglu',
      objective:'Write a SwiGLU feed-forward block, and recognize one that adds the gate instead of multiplying.',
      prerequisites:['pretraining.residual-stream'],
      plain:'A gated layer has a dimmer switch for each feature. Multiplying by the switch turns features up or down; adding the switch just shifts them.',
      technical:'SwiGLU computes w2(SiLU(w1 x) ⊙ w3 x): one projection is passed through SiLU and multiplies a second projection element by element before the down projection. Replacing ⊙ with + keeps every weight\'s shape, so a checkpoint loads without warnings, but the block computes a different function and the loss rises.',
      math:'FFN(x) = W₂ (SiLU(W₁x) ⊙ W₃x), with SiLU(z) = z · σ(z).',
      misconception:'"A shape mismatch would have caught it." Elementwise + and ⊙ take the same shapes.',
      check:{prompt:'In SwiGLU, how are SiLU(w1 x) and w3 x combined?',
        options:[['mul','Multiplied element by element'],['add','Added'],['cat','Concatenated']],answer:'mul',
        why:'The SiLU branch is a gate that scales the other projection.'},
      sources:['Shazeer (2020), GLU Variants Improve Transformer','Touvron et al. (2023), LLaMA: Open and Efficient Foundation Language Models']},
    {id:'inference.temperature',term:'TEMP',domain:'Inference',title:'Temperature divides the logits',practice:'code-lab',scenario:'temp',
      objective:'Apply sampling temperature by dividing logits, and recognize a sampler where low temperature flattens the distribution.',
      prerequisites:['inference.nucleus-sampling'],
      plain:'Temperature is a confidence dial. Turning it down should make the model stick to its favourites; turning it up lets it take more chances.',
      technical:'Sampling with temperature τ draws from softmax(z / τ). τ < 1 widens the gaps between logits and concentrates probability on the top tokens; τ > 1 narrows them. Multiplying by τ inverts the dial, so τ = 0.1 shrinks every gap tenfold and the distribution is close to uniform. Subtracting a constant changes nothing, because softmax ignores shifts.',
      math:'P(i) = exp(z_i / τ) / Σ_j exp(z_j / τ). For two logits 2 apart, τ = 0.5 gives odds e⁴ ≈ 55 to 1, while multiplying by 0.5 gives e¹ ≈ 2.7 to 1.',
      misconception:'"Temperature scales the probabilities." It scales the logits before the softmax.',
      check:{prompt:'Logits are divided by τ = 0.5. What happens to the distribution?',
        options:[['sharp','It gets sharper'],['flat','It gets flatter'],['same','It stays the same']],answer:'sharp',
        why:'Dividing by 0.5 doubles every gap between logits.'},
      sources:['Hugging Face (2025), Transformers text generation documentation','Holtzman et al. (2020), The Curious Case of Neural Text Degeneration']},
    {id:'post-training.ppo-clip',term:'PPOCLIP',domain:'Post-training',title:'PPO takes the pessimistic bound',practice:'code-lab',scenario:'ppoclip',
      objective:'Write the PPO clipped objective with a minimum, and recognize a policy that runs away because the optimistic term is kept.',
      prerequisites:['post-training.dpo-loss'],
      plain:'PPO lets the model change its habits a little at a time. Taking the cautious estimate each step is what stops one lucky reward from swinging it too far.',
      technical:'PPO maximizes E[min(r·A, clip(r, 1−ε, 1+ε)·A)], where r is the new-to-old probability ratio and A the advantage. The minimum caps the gain from pushing r past 1 + ε when A > 0 and keeps the full penalty when A < 0. Using max removes the cap, so ratios grow without limit, the KL to the old policy explodes and training collapses.',
      math:'With ε = 0.2, A > 0 and r = 3: min(3A, 1.2A) = 1.2A, so there is no gradient past 1.2. max gives 3A and keeps pushing r upward.',
      misconception:'"Clipping the ratio is enough on its own." Without the min, the unclipped term still rewards large ratios.',
      check:{prompt:'In PPO, which of the two objectives is used?',
        options:[['min','The smaller'],['max','The larger'],['clip','Always the clipped one']],answer:'min',
        why:'The minimum is a pessimistic bound that limits each update.'},
      sources:['Schulman et al. (2017), Proximal Policy Optimization Algorithms','Ouyang et al. (2022), Training language models to follow instructions with human feedback']},
    {id:'post-training.distillation-temperature',term:'KDTEMP',domain:'Post-training',title:'Distillation scales the soft loss by T²',practice:'code-lab',scenario:'distill',
      objective:'Write a temperature-softened distillation loss with the T² factor, and recognize a student that barely learns from its teacher.',
      prerequisites:['inference.temperature'],
      plain:'A teacher\'s softened answers carry more hints than right-or-wrong grades, but softening also quiets them. Multiplying by T² turns the volume back up.',
      technical:'Knowledge distillation trains a student on the teacher\'s softened distribution, softmax(z_t / T), with a KL loss against the student\'s softened log-probabilities. Softening scales the soft loss\'s gradients by about 1/T², so the loss is multiplied by T² to keep it comparable with the hard-label loss as T changes. F.kl_div takes log-probabilities as its first argument and probabilities as its second.',
      math:'L = T² · KL(softmax(z_t / T) ‖ softmax(z_s / T)). At T = 4 the factor is 16.',
      misconception:'"A higher temperature always means more signal from the teacher." Without T², it means a smaller gradient.',
      check:{prompt:'With T = 4, by what should the soft distillation loss be multiplied?',
        options:[['sixteen','16'],['four','4'],['quarter','1/16']],answer:'sixteen',
        why:'Softening scales gradients by about 1/T², so the loss is scaled by T² = 16.'},
      sources:['Hinton, Vinyals and Dean (2015), Distilling the Knowledge in a Neural Network','Sanh et al. (2019), DistilBERT, a distilled version of BERT: smaller, faster, cheaper and lighter']},
    {id:'pretraining.rotary-embeddings',term:'ROPE',domain:'Pretraining',title:'Rotary embeddings rotate feature pairs',practice:'code-lab',scenario:'rope',
      objective:'Write the rotate-half step of rotary position embeddings, and recognize a version that swaps the halves instead of rotating them.',
      prerequisites:['pretraining.position-embedding'],
      plain:'Rotary embeddings mark position by turning each pair of numbers like a clock hand. Two words compare by the angle between their hands, so only the distance between them matters. Swapping the hands instead of turning them loses that.',
      technical:'RoPE splits a query or key into pairs and rotates pair i at position m by angle m·θ_i. With the half-split layout this is q·cos + rotate_half(q)·sin, where rotate_half(q) = (−q₂, q₁). The rotation makes q_m·k_n depend only on m − n. Dropping the minus sign turns the rotation into a reflection-like swap, so scores depend on absolute positions and a checkpoint trained with RoPE sees scrambled positions.',
      math:'For a pair (a, b) at angle φ: (a cos φ − b sin φ, b cos φ + a sin φ). Then ⟨R_m q, R_n k⟩ = ⟨q, R_{n−m} k⟩.',
      misconception:'"Swapping the halves is close enough." The minus sign is what makes it a rotation; without it, relative position is lost.',
      check:{prompt:'In the half-split layout, what is rotate_half of (q1, q2)?',
        options:[['neg','(−q2, q1)'],['swap','(q2, q1)'],['same','(q1, q2)']],answer:'neg',
        why:'A 90-degree turn of each pair maps (a, b) to (−b, a).'},
      sources:['Su et al. (2021), RoFormer: Enhanced Transformer with Rotary Position Embedding','Touvron et al. (2023), LLaMA: Open and Efficient Foundation Language Models']},
    {id:'inference.top-k-sampling',term:'TOPK',domain:'Inference',title:'Top-k keeps the k most likely tokens',practice:'code-lab',scenario:'topk',
      objective:'Filter logits to the k most likely tokens using the kth value as the threshold, and recognize a filter that collapses to greedy decoding.',
      prerequisites:['inference.temperature'],
      plain:'Top-k sampling lets the model pick from its k favourite next words. Setting the cut-off at the very favourite leaves one choice, so every run says the same thing.',
      technical:'Top-k sampling sets every logit below the kth largest to −∞, then samples from the softmax of what remains. torch.topk returns values sorted in descending order, so the threshold is v[..., −1]. Using v[..., 0], the maximum, keeps a single token and reduces sampling to greedy decoding.',
      math:'Keep token i if z_i ≥ z_(k), the kth largest logit. With k = 50 exactly 50 tokens remain, ties aside.',
      misconception:'"topk returns values in vocabulary order." It returns them largest first.',
      check:{prompt:'After v, _ = torch.topk(logits, 50), which entry is the threshold for top-k?',
        options:[['last','v[..., -1]'],['first','v[..., 0]'],['mid','v[..., 25]']],answer:'last',
        why:'The last of the 50 sorted values is the kth largest logit.'},
      sources:['Fan, Lewis and Dauphin (2018), Hierarchical Neural Story Generation','Holtzman et al. (2020), The Curious Case of Neural Text Degeneration']},
    {id:'post-training.reward-model-loss',term:'BTLOSS',domain:'Post-training',title:'Reward models use a log-sigmoid pair loss',practice:'code-lab',scenario:'rmloss',
      objective:'Write the pairwise reward-model loss with a log-sigmoid, and recognize a linear loss that drives scores up without bound.',
      prerequisites:['post-training.reward-hacking'],
      plain:'A reward model learns which of two answers people liked better. It should stop pushing once it is sure about a pair, not keep turning the score up forever.',
      technical:'Reward models are usually trained on preference pairs with a Bradley–Terry loss, −log σ(r_chosen − r_rejected). The loss and its gradient fade once a pair is ranked confidently, which keeps scores in a bounded range. Minimizing the raw negative margin gives a constant gradient, so the model keeps inflating the gap rather than fixing misranked pairs.',
      math:'L = −log σ(r_c − r_r). Its gradient with respect to the margin is −(1 − σ(margin)), which goes to 0 as the margin grows; the linear loss −margin has gradient −1 everywhere.',
      misconception:'"A larger margin always means a better reward model." Past a point it only means larger numbers.',
      check:{prompt:'Why does −log σ(margin) not drive reward scores up without bound?',
        options:[['flat','Its gradient fades once a pair is ranked confidently'],['clip','It clips the scores'],['norm','It normalizes the scores']],answer:'flat',
        why:'σ saturates, so a confidently ranked pair contributes almost no gradient.'},
      sources:['Ouyang et al. (2022), Training language models to follow instructions with human feedback','Stiennon et al. (2020), Learning to summarize from human feedback']},
    {id:'inference.repetition-penalty',term:'REPPEN',domain:'Inference',title:'A repetition penalty lowers every repeated logit',practice:'code-lab',scenario:'reppen',
      objective:'Apply a repetition penalty that lowers both positive and negative logits, and recognize one that makes repeated rare tokens more likely.',
      prerequisites:['inference.sampling'],
      plain:'A repetition penalty is meant to nudge the model away from words it already used. Dividing a negative score makes it less negative, which nudges the model toward the word instead.',
      technical:'The CTRL-style penalty rescales the logits of tokens that already appeared by θ > 1. Positive logits are divided by θ and negative logits are multiplied by θ, so both move down. Dividing every logit by θ raises negative ones toward zero, so a rare token, once generated, becomes more likely to repeat.',
      math:'z\' = z / θ if z > 0, z · θ if z < 0. With θ = 1.3, z = −2 becomes −2.6; dividing instead gives −1.54.',
      misconception:'"Dividing by a number above 1 always shrinks a score." It moves a negative score toward zero, which is up.',
      check:{prompt:'With penalty 1.3, what should a repeated token\'s logit of −2 become?',
        options:[['down','−2.6'],['up','−1.54'],['same','−2']],answer:'down',
        why:'Negative logits are multiplied by the penalty so they move further down.'},
      sources:['Keskar et al. (2019), CTRL: A Conditional Transformer Language Model for Controllable Generation','Hugging Face (2025), Transformers text generation documentation']},
    {id:'pretraining.init-scale',term:'INITSTD',domain:'Pretraining',title:'Initial weights start small',practice:'code-lab',scenario:'initstd',
      objective:'Initialize linear weights at a small standard deviation, and recognize a first loss far above the log of the vocabulary size.',
      prerequisites:['pretraining.loss-spikes'],
      plain:'A brand-new model should be unsure of everything. Starting its weights too large makes it wildly confident and wrong before it has learned anything.',
      technical:'With weights drawn at standard deviation σ, a layer of width d multiplies the size of its inputs by about σ·√d. At σ = 1 and d in the thousands, activations and logits grow by orders of magnitude through the stack, the first loss is far above ln V, and training soon overflows. GPT-style models draw linear weights from N(0, 0.02²). Constant initializations such as all ones or all zeros give every unit the same gradient, so they never become different.',
      math:'A near-uniform first prediction gives loss ≈ ln V. For V = 50,257, ln V ≈ 10.8.',
      misconception:'"Initialization only matters for very deep networks." A language model\'s first loss shows it at once.',
      check:{prompt:'A fresh model with a 50,257-token vocabulary should start near what loss?',
        options:[['ln','About 10.8'],['zero','About 0'],['big','About 96']],answer:'ln',
        why:'A near-uniform prediction over V tokens gives loss ln V ≈ 10.8.'},
      sources:['Glorot and Bengio (2010), Understanding the difficulty of training deep feedforward neural networks','Radford et al. (2018), Improving Language Understanding by Generative Pre-Training']},
    {id:'training.adam-second-moment',term:'ADAMV',domain:'Training',title:'Adam averages the squared gradient',practice:'code-lab',scenario:'adamv',
      objective:'Write Adam\'s second-moment update with the squared gradient, and recognize an optimizer that turns NaN on its first step.',
      prerequisites:['training.weight-decay-groups'],
      plain:'Adam sizes each step by how big that weight\'s gradients usually are. To measure size it averages the squares, which are never negative; averaging the raw gradients can go negative and break the square root.',
      technical:'Adam keeps m, an exponential average of g, and v, an exponential average of g², then steps by m̂ / (√v̂ + ε) after bias correction. Because v averages squares it is always non-negative. Averaging g instead lets v go negative wherever the gradient is negative, and the square root returns NaN on the first step.',
      math:'m_t = β₁ m + (1 − β₁) g, v_t = β₂ v + (1 − β₂) g², update = lr · m̂_t / (√v̂_t + ε).',
      misconception:'"v is just another momentum term." It is the average squared gradient, a measure of scale.',
      check:{prompt:'What does Adam\'s second moment v average?',
        options:[['sq','The squared gradient'],['g','The gradient'],['abs','The absolute gradient']],answer:'sq',
        why:'v tracks g², which keeps it non-negative and gives each weight its own step scale.'},
      sources:['Kingma and Ba (2015), Adam: A Method for Stochastic Optimization','Loshchilov and Hutter (2019), Decoupled Weight Decay Regularization']},
    {id:'post-training.lora-scale',term:'LORA',domain:'Post-training',title:'LoRA scales its update by alpha over r',practice:'code-lab',scenario:'lora',
      objective:'Scale a LoRA update by alpha / r, and recognize an adapter whose update is too small or too large because the ratio is wrong.',
      prerequisites:['post-training.prompt-masking'],
      plain:'LoRA fine-tunes a big model by learning a small add-on instead of changing every weight. A volume knob, alpha over the rank, sets how loud the add-on is. Turn it the wrong way and the add-on is too quiet to change anything.',
      technical:'LoRA freezes a weight W and learns B·A, with A of shape r × d_in and B of shape d_out × r, initialised so B·A starts at 0. The output is W·x + (alpha / r)·B·A·x. Dividing by r keeps the size of the update roughly stable when the rank changes, so alpha can stay fixed while r is tuned. Inverting the ratio shrinks or inflates the update by (alpha / r)², which looks like a much lower or higher learning rate.',
      math:'h = W x + (α / r) · B A x. With α = 16, r = 8 the scale is 2; r / α gives 0.5, a factor of 4 smaller.',
      misconception:'"Alpha is just another learning rate, so the ratio does not matter." It multiplies the forward pass, so it changes both the output and the gradients.',
      check:{prompt:'With alpha 16 and rank 8, what scale multiplies the LoRA update?',
        options:[['two','2'],['half','0.5'],['big','128']],answer:'two',
        why:'The scale is alpha / r = 16 / 8 = 2.'},
      sources:['Hu et al. (2021), LoRA: Low-Rank Adaptation of Large Language Models','Dettmers et al. (2023), QLoRA: Efficient Finetuning of Quantized LLMs']},
    {id:'pretraining.stable-softmax',term:'SMAX',domain:'Pretraining',title:'A stable softmax subtracts the row maximum',practice:'code-lab',scenario:'softmax',
      objective:'Shift logits by their row maximum before exponentiating, and recognize a softmax that overflows to NaN on rows with a wide spread.',
      prerequisites:['pretraining.softmax-axis'],
      plain:'Softmax turns scores into probabilities with exponentials, which get enormous fast. Sliding every score down so the biggest is zero gives the same answer without any number getting too big to store.',
      technical:'softmax(z) = softmax(z − c) for any constant c in the row. Choosing c = max(z) makes every exponent ≤ 0, so exp stays in (0, 1] and the sum is at least 1. In float32, exp overflows to infinity above about 88.7, so an unshifted softmax, or one shifted by the minimum, returns inf / inf = NaN on rows whose spread exceeds that.',
      math:'exp(z_i − m) / Σ_j exp(z_j − m) with m = max_j z_j. float32 max ≈ 3.4 × 10³⁸ = exp(88.7).',
      misconception:'"Subtracting any constant works, so the minimum is as good as the maximum." Both give the same value on paper; only the maximum keeps the exponents in range.',
      check:{prompt:'Why subtract the row maximum before exp in a softmax?',
        options:[['range','So no exponent can overflow'],['sum','So the row sums to one'],['order','So the order of the logits is kept']],answer:'range',
        why:'Shifting does not change the probabilities; subtracting the maximum keeps every exponent at 0 or below.'},
      sources:['Goodfellow, Bengio and Courville (2016), Deep Learning, chapter 4: Numerical Computation','Milakov and Gimelshein (2018), Online normalizer calculation for softmax']},
    {id:'inference.kv-cache-append',term:'KVCAT',domain:'Inference',title:'A KV cache grows along the sequence axis',practice:'code-lab',scenario:'kvcat',
      objective:'Append new keys and values along the sequence axis of a (batch, heads, sequence, head_dim) cache, and recognize appends along the wrong axis or in the wrong order.',
      prerequisites:['inference.kv-cache-positions'],
      plain:'While a model writes, it keeps notes on every word so far so it does not reread them. Each new word adds one more page to the notes. Filing the page in the wrong drawer breaks the next lookup.',
      technical:'During decoding each attention layer caches the keys and values of all earlier positions, typically with shape (batch, heads, seq, head_dim). Each step computes k and v for the new token only and concatenates them along the sequence axis, dim 2. Keys and values must be appended in the same order so position t keeps its own pair; concatenating along heads or head_dim either fails on shape or silently mixes positions.',
      math:'After t steps both caches have shape (B, H, P + t, D) for a prompt of length P. Memory per layer grows as 2 · B · H · (P + t) · D values.',
      misconception:'"The key and value caches can be laid out differently." Attention pairs key t with value t, so both must grow the same way.',
      check:{prompt:'Along which axis of a (batch, heads, seq, head_dim) cache does a new token go?',
        options:[['seq','seq, dim 2'],['heads','heads, dim 1'],['hd','head_dim, dim 3']],answer:'seq',
        why:'Each decode step adds one position, so the sequence axis grows by one.'},
      sources:['Pope et al. (2022), Efficiently Scaling Transformer Inference','Kwon et al. (2023), Efficient Memory Management for Large Language Model Serving with PagedAttention']},
    {id:'inference.int8-quantization',term:'INT8',domain:'Inference',title:'Int8 quantization divides by the scale',practice:'code-lab',scenario:'int8',
      objective:'Quantize weights to int8 with absmax scaling and rounding, and recognize a quantizer that collapses every weight to zero.',
      prerequisites:['training.low-precision-accumulation'],
      plain:'Quantization stores each weight as a whole number from −127 to 127 plus one shared ruler. To read a weight off the ruler you divide by the ruler size; multiplying makes every weight round down to nothing.',
      technical:'Absmax int8 quantization sets scale = max|w| / 127 and stores q = round(w / scale), clamped to [−127, 127]; at run time w ≈ q · scale. Typical weights are small, so the scale is tiny, and w · scale lands far below 0.5 and rounds to 0. Rounding matters too: a bare cast truncates toward zero, biasing every weight down. Real systems use a scale per row, column or block to limit the error from outliers.',
      math:'s = max|w| / 127, q = clamp(round(w / s), −127, 127), ŵ = q · s, with |w − ŵ| ≤ s / 2.',
      misconception:'"Quantization just casts the weights to int8." Without dividing by a scale first, nearly every weight becomes 0.',
      check:{prompt:'In absmax int8 quantization, what is stored for weight w?',
        options:[['div','round(w / scale)'],['mul','round(w · scale)'],['cast','w cast to int8']],answer:'div',
        why:'Dividing by the scale spreads the weights across the int8 range before rounding.'},
      sources:['Dettmers et al. (2022), LLM.int8(): 8-bit Matrix Multiplication for Transformers at Scale','Jacob et al. (2018), Quantization and Training of Neural Networks for Efficient Integer-Arithmetic-Only Inference']},
    {id:'pretraining.contrastive-loss',term:'NCE',domain:'Pretraining',title:'A contrastive loss matches each item with its own pair',practice:'code-lab',scenario:'infonce',
      objective:'Write the labels of an in-batch contrastive loss, and recognize labels that let the loss fall without learning to match pairs.',
      prerequisites:['evals.mean-pooling'],
      plain:'A contrastive loss shows the model a batch of pictures and their captions and asks it to find each picture\'s own caption. The answer for picture 3 is caption 3, so the answer key counts 0, 1, 2 and on.',
      technical:'CLIP-style training computes a batch × batch similarity matrix between image and text embeddings, divides by a temperature and applies cross-entropy with the diagonal as the target, so row i\'s label is i. The other captions in the batch act as negatives. A constant label makes the task trivially solvable by favouring one batch position, so the loss falls while retrieval stays at chance, 1 / batch size.',
      math:'L = −(1/N) Σ_i log [ exp(s_ii / τ) / Σ_j exp(s_ij / τ) ], with s_ij the similarity of image i and caption j.',
      misconception:'"Any fixed label teaches the model something." Only the diagonal makes the model compare each image with its own caption.',
      check:{prompt:'In a batch of N image-caption pairs, what is the label for row i?',
        options:[['i','i'],['zero','0'],['rand','A random caption index']],answer:'i',
        why:'Image i was paired with caption i, so the diagonal is the right answer.'},
      sources:['van den Oord, Li and Vinyals (2018), Representation Learning with Contrastive Predictive Coding','Radford et al. (2021), Learning Transferable Visual Models From Natural Language Supervision']},
    {id:'post-training.grpo-advantage',term:'GRPOADV',domain:'Post-training',title:'GRPO normalizes rewards within each group',practice:'code-lab',scenario:'grpo',
      objective:'Compute group-relative advantages with an epsilon guard, and recognize the NaN that appears when every sample in a group scores the same.',
      prerequisites:['post-training.ppo-clip'],
      plain:'GRPO grades each answer against the other answers to the same question. If every answer got the same grade there is nothing to compare, so it should count as zero, not as dividing zero by zero.',
      technical:'Group Relative Policy Optimization samples G answers per prompt and uses A_i = (r_i − mean(r)) / std(r) as each answer\'s advantage, replacing a learned value function. When all G rewards are equal, which is common with pass-or-fail rewards on very easy or very hard prompts, std(r) = 0 and the plain formula gives 0 / 0. Adding a small epsilon to the denominator turns those groups into zero advantage, so they add no gradient.',
      math:'A_i = (r_i − μ_g) / (σ_g + ε). With all r_i equal, A_i = 0 / ε = 0.',
      misconception:'"A group where every answer is right should get a big positive advantage." Advantages compare answers within a group; with nothing to compare, the signal is zero.',
      check:{prompt:'All eight answers to a prompt get reward 1. What advantage should each get?',
        options:[['zero','0'],['one','1'],['nan','Undefined, the batch is skipped']],answer:'zero',
        why:'Each reward equals the group mean, so the guarded advantage is 0.'},
      sources:['Shao et al. (2024), DeepSeekMath: Pushing the Limits of Mathematical Reasoning in Open Language Models','DeepSeek-AI (2025), DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning']},
    {id:'training.inverted-dropout',term:'DROPSCALE',domain:'Training',title:'Inverted dropout rescales by 1 / (1 − p)',practice:'code-lab',scenario:'dropscale',
      objective:'Scale kept activations by 1 / (1 − p) during training, and recognize a dropout layer whose train and eval activations differ in size.',
      prerequisites:['training.functional-dropout'],
      plain:'Dropout switches off a random share of a layer\'s signals while training. The ones left are turned up to make up for it, so the next layer hears the same overall volume whether dropout is on or off.',
      technical:'Dropout keeps each activation with probability 1 − p. Inverted dropout divides the kept activations by 1 − p during training, so E[output] = input and evaluation can simply skip dropout. The original formulation instead scaled weights at test time; either way, train and eval must agree in expectation, or every layer at evaluation sees inputs of a size it never trained on.',
      math:'y = x · m / (1 − p), m ~ Bernoulli(1 − p), so E[y] = x. Without the division, E[y] = (1 − p) · x.',
      misconception:'"Dropout only matters in training, so how it scales cannot hurt evaluation." The scaling decides whether eval activations match what the network learned on.',
      check:{prompt:'With dropout p = 0.3, what factor scales the kept activations during training?',
        options:[['inv','1 / 0.7'],['keep','0.7'],['p','1 / 0.3']],answer:'inv',
        why:'Dividing by 1 − p keeps the expected activation the same as in eval mode.'},
      sources:['Srivastava et al. (2014), Dropout: A Simple Way to Prevent Neural Networks from Overfitting','PyTorch (2024), torch.nn.functional.dropout documentation']},
    {id:'training.label-smoothing',term:'SMOOTH',domain:'Training',title:'Label smoothing keeps each target row summing to one',practice:'code-lab',scenario:'labelsmooth',
      objective:'Build smoothed targets that give the true token 1 − eps and share eps among the rest, and recognize targets that no longer sum to one.',
      prerequisites:['training.logits-to-loss'],
      plain:'Label smoothing tells the model "the answer is almost certainly this word" instead of "certainly". The small leftover doubt is shared among all the other words, so the total belief still adds up to 100%.',
      technical:'With smoothing eps over V classes, the target is 1 − eps on the true class and eps / (V − 1) on each other class; Szegedy et al. spread eps over all V classes, which differs by a negligible eps / V on the true class. Either way each row is a probability distribution. Putting eps on every class makes a row sum to about V · eps, so cross-entropy is dominated by the wrong classes and pushes predictions toward uniform.',
      math:'q_y = 1 − ε, q_k = ε / (V − 1) for k ≠ y, so Σ_k q_k = 1. With q_k = ε everywhere, Σ q ≈ V · ε = 3,200 for V = 32,000, ε = 0.1.',
      misconception:'"Each wrong token should get eps." eps is the total shared by all the wrong tokens, not the share of each.',
      check:{prompt:'With eps = 0.1 and V = 32,000, what does each wrong token get?',
        options:[['share','0.1 / 31,999'],['eps','0.1'],['zero','0']],answer:'share',
        why:'The 0.1 is split across the 31,999 other tokens so the row sums to 1.'},
      sources:['Szegedy et al. (2016), Rethinking the Inception Architecture for Computer Vision','PyTorch (2024), torch.nn.CrossEntropyLoss documentation (label_smoothing)']},
    {id:'pretraining.cosine-decay',term:'COSINE',domain:'Pretraining',title:'Cosine decay maps the cosine into 0 to 1',practice:'code-lab',scenario:'cosine',
      objective:'Write a cosine learning-rate schedule from peak to floor, and recognize one that turns negative or rises again late in training.',
      prerequisites:['pretraining.lr-schedule'],
      plain:'A cosine schedule eases the learning rate down from fast to slow along a smooth curve. The raw cosine wave dips below zero halfway through, so it is lifted and squeezed to stay between the top speed and the floor.',
      technical:'Cosine annealing sets lr(t) = floor + (peak − floor) · 0.5 · (1 + cos(π t)) for progress t from 0 to 1, usually after a linear warmup. The 0.5 · (1 + cos) term runs from 1 to 0 without changing sign. Using cos(π t) alone gives a negative rate for t > 0.5, which reverses the optimizer and makes loss rise; taking its absolute value instead brings the rate back up to the peak at the end.',
      math:'lr(t) = η_min + ½ (η_max − η_min)(1 + cos(π t)). At t = 0.75 the bare cosine gives cos(0.75π) ≈ −0.71.',
      misconception:'"A negative learning rate just means a smaller step." It flips the update direction, so the model climbs the loss.',
      check:{prompt:'Halfway through a cosine schedule from 3e-4 to 0, what is the learning rate?',
        options:[['half','1.5e-4'],['zero','0'],['peak','3e-4']],answer:'half',
        why:'At t = 0.5, 0.5 · (1 + cos(π/2)) = 0.5, so the rate is half the peak.'},
      sources:['Loshchilov and Hutter (2017), SGDR: Stochastic Gradient Descent with Warm Restarts','Touvron et al. (2023), LLaMA: Open and Efficient Foundation Language Models']},
    {id:'inference.beam-length-penalty',term:'BEAMLEN',domain:'Inference',title:'Beam search divides scores by a length penalty',practice:'code-lab',scenario:'beamlen',
      objective:'Normalize beam scores by length ** alpha, and recognize a beam search that favours short outputs because scores are not normalized.',
      prerequisites:['inference.greedy-decoding'],
      plain:'Beam search keeps several candidate sentences and picks the most likely. Every extra word makes a sentence a little less likely, so without a correction it always prefers the shortest one. Dividing by a length term evens that out.',
      technical:'A beam\'s log-probability is a sum of negative terms, so it decreases with every token and favours short hypotheses. A length penalty divides the sum by length ** alpha, with alpha around 0.6 to 1; alpha = 1 compares average log-probability per token. GNMT used ((5 + |Y|) / 6) ** alpha, a smoothed version. Multiplying by the length term instead of dividing amplifies the bias toward short outputs.',
      math:'score(Y) = log P(Y) / |Y|^α. For two beams with sums −6 over 3 tokens and −12 over 20 tokens at α = 0.6: −3.10 vs −1.99, so the longer one wins.',
      misconception:'"The most probable sequence is the best translation." Raw probability always favours stopping early; a length penalty corrects for that.',
      check:{prompt:'Why does beam search without a length penalty favour short outputs?',
        options:[['neg','Each token adds a negative log-probability'],['beam','Short beams are explored first'],['eos','The end token is always most likely']],answer:'neg',
        why:'Every extra token lowers the summed log-probability.'},
      sources:['Wu et al. (2016), Google\'s Neural Machine Translation System: Bridging the Gap between Human and Machine Translation','Hugging Face (2025), Transformers text generation documentation']},
    {id:'data.document-packing',term:'PACK',domain:'Data',title:'Packed documents need an end-of-text token',practice:'code-lab',scenario:'packeos',
      objective:'Pack documents into one stream with an end-of-text token after each, and recognize a model that never stops because packing hid document boundaries.',
      prerequisites:['inference.stop-token'],
      plain:'To fill every training window, many short documents are glued into one long strip. A special stop marker between them tells the model where one ends; without it the model thinks every text flows into the next.',
      technical:'Pretraining concatenates tokenized documents and cuts the stream into fixed-length sequences, so no compute is spent on padding. GPT-3, for example, packs documents shorter than the context and separates them with an end-of-text token. That token is how the model learns that documents end, which is what lets it stop at generation time. Without it the model never sees the token and learns that topics can switch mid-sequence.',
      math:'stream = d₁ ‖ ⟨eos⟩ ‖ d₂ ‖ ⟨eos⟩ ‖ …, cut into windows of n tokens. Tokens of d₂ may attend to d₁ unless a document mask is used.',
      misconception:'"The model can tell documents apart from their content." It only learns boundaries it is shown, and the end-of-text token is how it is shown them.',
      check:{prompt:'What goes between documents when packing a pretraining stream?',
        options:[['eos','An end-of-text token'],['pad','Padding up to the window length'],['none','Nothing, the content separates them']],answer:'eos',
        why:'The separator marks where each document ends and teaches the model to stop.'},
      sources:['Brown et al. (2020), Language Models are Few-Shot Learners','Raffel et al. (2020), Exploring the Limits of Transfer Learning with a Unified Text-to-Text Transformer']},
    {id:'data.mixture-weights',term:'MIX',domain:'Data',title:'Mixture weights become probabilities',practice:'code-lab',scenario:'mixw',
      objective:'Normalize data-mixture weights into sampling probabilities, and recognize a sampler that crashes or ignores the weights.',
      prerequisites:['data.epoch-shuffle'],
      plain:'A training recipe says how much of each kind of text to use, like 60 parts web pages, 25 parts code and 15 parts books. Before drawing from them, the parts are turned into shares that add up to one.',
      technical:'Pretraining mixes sources at chosen rates rather than in proportion to their size; GPT-3 drew 60% of training tokens from filtered Common Crawl although it was far more of the data. Weights are often written as percentages or relative parts, so the sampler divides each by their sum. Samplers such as numpy\'s choice reject probabilities that do not sum to 1, and using equal shares silently discards the recipe.',
      math:'p_i = w_i / Σ_j w_j. For weights 60, 25, 15: p = 0.60, 0.25, 0.15.',
      misconception:'"A bigger source should be sampled more." Mixture weights are chosen for quality and coverage, not size.',
      check:{prompt:'Weights are web 60, code 25, books 15. What is the probability of drawing code?',
        options:[['p','0.25'],['raw','25'],['third','1 / 3']],answer:'p',
        why:'25 / (60 + 25 + 15) = 0.25.'},
      sources:['Brown et al. (2020), Language Models are Few-Shot Learners','Xie et al. (2023), DoReMi: Optimizing Data Mixtures Speeds Up Language Model Pretraining']},
    {id:'evals.pass-at-k',term:'PASSK',domain:'Evaluation',title:'Pass@k from n samples uses combinations',practice:'code-lab',scenario:'passk',
      objective:'Estimate pass@k from n samples with c correct as 1 − C(n − c, k) / C(n, k), and recognize the biased with-replacement formula.',
      prerequisites:['inference.sampling'],
      plain:'Pass@k asks: if the model gets k tries at a coding problem, how likely is at least one to work? You draw more than k answers, then count how many groups of k would include a working one.',
      technical:'Chen et al. (2021) generate n ≥ k samples per problem, count c that pass the unit tests, and estimate pass@k as 1 − C(n − c, k) / C(n, k), the share of k-subsets with at least one pass. That estimator is unbiased. The shortcut 1 − (1 − c / n)^k assumes draws with replacement and underestimates pass@k when k is a sizeable fraction of n.',
      math:'pass@k = 1 − C(n − c, k) / C(n, k). For n = 20, c = 2, k = 10: 1 − 0.237 = 0.763, while 1 − 0.9^10 = 0.651.',
      misconception:'"Pass@k is just pass@1 raised to a power." That treats the k tries as independent draws with replacement, which they are not.',
      check:{prompt:'n = 20 samples, c = 2 correct, k = 10. Which gives pass@10?',
        options:[['comb','1 − C(18, 10) / C(20, 10)'],['pow','1 − 0.9^10'],['p1','2 / 20']],answer:'comb',
        why:'It counts the draws of 10 that miss both passing samples.'},
      sources:['Chen et al. (2021), Evaluating Large Language Models Trained on Code','Kulal et al. (2019), SPoC: Search-based Pseudocode to Code']},
    {id:'training.adam-bias-correction',term:'ADAMBIAS',domain:'Training',title:'Adam bias correction divides by 1 − β1^t',practice:'code-lab',scenario:'adambias',
      objective:'Correct Adam\'s zero-initialized moments with 1 − β^t, and recognize a correction that turns negative.',
      prerequisites:['training.adam-second-moment'],
      plain:'Adam keeps a running average of recent gradients that starts at zero, so for the first few steps it is too small. A correction scales it up a lot at first and less and less as the average fills in.',
      technical:'With m₀ = 0, E[m_t] ≈ (1 − β1^t) · E[g], so Adam divides by 1 − β1^t (and v by 1 − β2^t). The factor is 0.1 at t = 1 for β1 = 0.9 and approaches 1. Using 1 − β1 · t instead is 0.1 at t = 1 but negative from t = 2, which flips every update.',
      math:'m̂_t = m_t / (1 − β1^t), v̂_t = v_t / (1 − β2^t). With β1 = 0.9: 1 − 0.9² = 0.19, but 1 − 0.9 · 2 = −0.8.',
      misconception:'"Bias correction only matters for a step or two, so its form hardly matters." A wrong form can change the sign of the update for the rest of training.',
      check:{prompt:'With β1 = 0.9, what does Adam divide m by at step 2?',
        options:[['pow','1 − 0.9² = 0.19'],['mul','1 − 0.9 · 2 = −0.8'],['none','1']],answer:'pow',
        why:'The correction is 1 − β1^t, which stays between 0 and 1.'},
      sources:['Kingma and Ba (2015), Adam: A Method for Stochastic Optimization','Loshchilov and Hutter (2019), Decoupled Weight Decay Regularization']},
    {id:'inference.speculative-decoding',term:'SPECDEC',domain:'Inference',title:'Speculative decoding accepts with min(1, p / q)',practice:'code-lab',scenario:'specdec',
      objective:'Accept a draft token with probability min(1, p / q) so output matches the target model, and recognize an acceptance test that follows the draft.',
      prerequisites:['inference.sampling'],
      plain:'A small, fast model guesses the next few words, and the big model checks them all at once. Guesses the big model agrees with are kept; the rest are thrown out and replaced, so the answer is what the big model would have said, only faster.',
      technical:'Leviathan et al. (2023) let a draft model q propose γ tokens and the target model p score them in one pass. Each token x is accepted with probability min(1, p(x) / q(x)); on the first rejection a token is resampled from norm(max(0, p − q)). This makes the output distribution exactly p. Using q / p accepts tokens the draft prefers, so output drifts toward q.',
      math:'P(accept x) = min(1, p(x) / q(x)); on rejection sample from (p − q)₊ / Σ(p − q)₊.',
      misconception:'"Speculative decoding trades quality for speed." Done right, it leaves the output distribution unchanged.',
      check:{prompt:'The target gives a token 0.2 and the draft gives it 0.4. How likely is it accepted?',
        options:[['half','0.5'],['one','1'],['two','2']],answer:'half',
        why:'min(1, 0.2 / 0.4) = 0.5.'},
      sources:['Leviathan et al. (2023), Fast Inference from Transformers via Speculative Decoding','Chen et al. (2023), Accelerating Large Language Model Decoding with Speculative Sampling']},
    {id:'data.quality-filter',term:'QFILTER',domain:'Data',title:'Quality filters keep high-scoring documents',practice:'code-lab',scenario:'qfilter',
      objective:'Filter documents by a quality classifier\'s score in the right direction, and recognize a filter that keeps the worst text.',
      prerequisites:['data.mixture-weights'],
      plain:'A small model learns what good text looks like from trusted examples, then gives every web page a score. Pages that score high are kept for training and low ones are dropped.',
      technical:'GPT-3 trained a classifier to tell curated text (WebText, books, Wikipedia) from raw Common Crawl and kept documents according to that score. A filter that compares in the wrong direction keeps exactly the pages the classifier rated least like the reference text.',
      math:'keep(d) = [score(d) ≥ τ]. GPT-3 sampled with a Pareto-weighted threshold, np.random.pareto(9) > 1 − score.',
      misconception:'"Any filter is better than none." A filter pointed the wrong way is worse than no filter.',
      check:{prompt:'A classifier scores good text near 0.9 and spam near 0.1. With threshold 0.5, which documents are kept?',
        options:[['ge','Score 0.5 or more'],['lt','Score below 0.5'],['all','All of them']],answer:'ge',
        why:'High scores mean the page resembles the trusted text.'},
      sources:['Brown et al. (2020), Language Models are Few-Shot Learners','Penedo et al. (2024), The FineWeb Datasets: Decanting the Web for the Finest Text Data at Scale']},
    {id:'distributed.global-batch',term:'GBATCH',domain:'Distributed systems',title:'The global batch is split across ranks',practice:'code-lab',scenario:'gbatch',
      objective:'Give each data-parallel rank global_batch / world_size sequences, and recognize a split that loads the whole batch on every rank.',
      prerequisites:['distributed.data-sharding'],
      plain:'When eight computers train together on 512 examples, each takes 64. Their results are combined as if one computer had handled all 512.',
      technical:'In data parallel training the effective batch is the sum over ranks of the per-rank batch (times gradient accumulation). Hyperparameters such as the learning rate are tuned for the global batch, and memory is sized for the per-rank batch. Goyal et al. (2017) trained with 8,192 images split as 32 per GPU over 256 GPUs.',
      math:'per_rank = global_batch / world_size. For 512 over 8 ranks: 64.',
      misconception:'"Each rank needs the full batch so that the gradients match." The all-reduce combines per-rank gradients into the full-batch gradient.',
      check:{prompt:'Global batch 512, 8 GPUs. How many sequences does each GPU load?',
        options:[['div','64'],['all','512'],['mul','4,096']],answer:'div',
        why:'512 / 8 = 64.'},
      sources:['Goyal et al. (2017), Accurate, Large Minibatch SGD: Training ImageNet in 1 Hour','Li et al. (2020), PyTorch Distributed: Experiences on Accelerating Data Parallel Training']},
    {id:'post-training.best-of-n',term:'BESTOFN',domain:'Post-training',title:'Best-of-n keeps the top-reward sample',practice:'code-lab',scenario:'bestofn',
      objective:'Select the highest-reward answer out of n samples, and recognize a selection that keeps the worst one.',
      prerequisites:['post-training.reward-model-loss'],
      plain:'Ask the model the same question 16 times, have a judge score each answer, and keep the best one. It costs more compute but needs no extra training.',
      technical:'Best-of-n (rejection sampling) draws n completions and returns argmax of the reward model. Its KL from the policy is log n − (n − 1) / n, and Gao et al. (2023) used it to study how proxy reward and true reward come apart as n grows. Keeping argmin returns the least-preferred answer.',
      math:'y* = argmax over i of r(x, yᵢ), with yᵢ ~ π(· | x). KL(best-of-n ∥ π) = log n − (n − 1) / n.',
      misconception:'"Best-of-n changes the model." It only changes which of the model\'s own answers you return.',
      check:{prompt:'Best-of-16 returns which sample?',
        options:[['max','The one with the highest reward'],['min','The one with the lowest reward'],['first','The first one drawn']],answer:'max',
        why:'It keeps the answer the reward model prefers.'},
      sources:['Gao et al. (2023), Scaling Laws for Reward Model Overoptimization','Stiennon et al. (2020), Learning to Summarize from Human Feedback']},
    {id:'distributed.collectives',term:'DDP',domain:'Distributed systems',title:'Collectives need every rank',practice:'code-lab',scenario:'sync',
      objective:'Explain why one rank skipping a collective hangs the whole job, and what a correct fix keeps.',
      prerequisites:['distributed.parallelism-types'],
      plain:'In data-parallel training every GPU computes gradients on its own data, then they average them together in an all-reduce. Everyone has to show up. If one rank skips its part, the others wait for it forever.',
      technical:'DistributedDataParallel starts all-reduce operations from hooks during backward, grouping gradients into buckets. Every rank must call the same collectives in the same order. A rank that skips backward, or takes a different branch, leaves the others blocked until the collective timeout. A fix keeps the collective sequence identical on every rank; a barrier is a different collective and does not satisfy a pending all-reduce. A collective timeout turns a silent hang into an error you can read.',
      math:'Ring all-reduce sends about 2·(p − 1)/p of the gradient size per rank: for 1 GB of gradients on 8 ranks, about 1.75 GB each, almost independent of p.',
      misconception:'"The stuck ranks are the broken ones." In a hang the waiting ranks are usually fine; the rank missing from the collective is the one to read.',
      check:{prompt:'15 of 16 ranks sit waiting inside an all-reduce; rank 7 has moved on to the next step. Where do you look first?',
        options:[['seven','At rank 7\'s code path for that step'],['net','At the network switches'],['others','At the 15 waiting ranks\' logs']],answer:'seven',
        why:'Every rank must enter the same collectives in the same order. The rank that did not enter is the cause; the waiting ranks are doing what they should.'},
      sources:['Li et al. (2020), PyTorch Distributed: Experiences on Accelerating Data Parallel Training','Sergeev and Del Balso (2018), Horovod: fast and easy distributed deep learning in TensorFlow']},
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
      next:c.practice==='code-lab'?(level==='none'||level==='exposure'?'Find and fix it in Code Lab.':'Code Lab has one exercise for this, and it counts once. Keep it fresh with reviews.'):
        level==='solid'?'Try a variant you have not seen to test transfer.':level==='independent'?'Show it once more without hints or rejected actions.':level==='assisted'?'Solve one without hints or a rejected action.':'Resolve an incident that uses it.'};
  }
  function describeEntry(e){
    if(!e)return '';
    if(e.source==='code-lab'){if(e.independent)return 'Fixed in Code Lab on your own: right line and right fix on the first try.';
      const p=[];if(e.lineMisses)p.push(`${e.lineMisses} wrong line${e.lineMisses===1?'':'s'}`);if(e.falseMoves)p.push(`${e.falseMoves} wrong fix${e.falseMoves===1?'':'es'}`);return `Fixed in Code Lab with help: ${p.join(', ')}.`}
    if(e.independent)return 'Applied on your own: right hypothesis, no hints, no rejected actions.';
    const parts=[];if(!e.correctHypothesis)parts.push('the hypothesis missed the cause');if(e.hints)parts.push(`${e.hints} hint${e.hints===1?'':'s'}`);if(e.falseMoves)parts.push(`${e.falseMoves} rejected action${e.falseMoves===1?'':'s'}`);
    return `Applied with help: ${parts.join(', ')}.`;
  }
  function evidenceHtml(key,{latest=false}={}){
    const ev=evidenceFor(key);if(!ev)return '';const s=live();
    const entry=latest?[...(Array.isArray(s.learningEvidence)?s.learningEvidence:[])].reverse().find(e=>e&&e.concept===ev.term&&e.kind==='application'):null;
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

  // L07 retrieval and spacing. An optional review queue over concepts you have already
  // applied in an incident. Each right answer spaces the next review further out
  // (1, 3, 7, then 14 simulated days); a miss brings it back the next day. Nothing
  // decays and nothing is lost while you are away: an overdue review simply waits.
  // Cases rotate, so the same concept comes back as a different question.
  // A read model over the evidence ledger; the answer is recorded by its owner in workstation.js.
  const REVIEW=Object.freeze({
    AMP:[
      {id:'amp-scaler',prompt:'FP16 training runs, but many small gradients come out as exactly zero and the model learns slowly. Which tool is made for this?',
        options:[['scale','Dynamic loss scaling'],['clip','Gradient clipping'],['lr','A higher learning rate']],answer:'scale',
        why:'Gradients below FP16\'s smallest values underflow to zero. Scaling the loss up before backward moves them into range, and the scaler divides them back before the optimizer step.'},
      {id:'amp-range',prompt:'Why does BF16 rarely overflow where FP16 does, even though BF16 is less precise?',
        options:[['exp','It has 8 exponent bits like FP32, so it covers the same range'],['mant','It has more mantissa bits than FP16'],['scale','It applies loss scaling automatically']],answer:'exp',
        why:'Range comes from exponent bits. BF16 keeps FP32\'s 8 and gives up mantissa bits, so it is coarser but reaches about 3.4×10³⁸, while FP16 tops out near 65,504.'}],
    MEM:[
      {id:'mem-accum',prompt:'Activations still do not fit after dropping unused buffers. How do you shrink memory without changing the effective batch size?',
        options:[['accum','Smaller micro-batches with gradient accumulation'],['drop','Drop the longest sequences'],['lr','Lower the learning rate']],answer:'accum',
        why:'Accumulating gradients over several smaller micro-batches gives the same summed gradient as one large batch while holding fewer activations at once. Dropping long sequences changes the data.'},
      {id:'mem-ckpt',prompt:'Activation memory is the problem and you can spend more compute. Which trade keeps the batch and the model as they are?',
        options:[['ckpt','Activation checkpointing: recompute activations during backward'],['fp32','Switch activations to FP32'],['cache','Turn the key/value cache on']],answer:'ckpt',
        why:'Checkpointing keeps only some activations and recomputes the rest during backward, typically about one more forward pass of compute for much less memory. FP32 doubles activation memory, and the cache only helps generation.'}],
    MASK:[
      {id:'mask-zero',prompt:'Someone masks future positions by setting their scores to 0 before softmax. What happens?',
        options:[['leak','Future tokens still get weight, so the leak stays'],['ok','The mask works: those positions get no weight'],['nan','Softmax returns NaN']],answer:'leak',
        why:'Softmax exponentiates first, and e⁰ = 1. Only minus infinity becomes a weight of exactly zero.'},
      {id:'mask-iscausal',prompt:'A fused attention kernel is called with a padding mask but is_causal=False. Is the model safe from reading ahead?',
        options:[['no','No: padding masks hide pad tokens, not future tokens'],['yes','Yes: any mask hides the future'],['fused','Yes: fused kernels are always causal']],answer:'no',
        why:'A padding mask only hides positions that hold padding. Future real tokens stay visible unless is_causal=True or an explicit causal mask is passed.'}],
    DDP:[
      {id:'ddp-barrier',prompt:'Rank 7 skips backward. Someone adds dist.barrier() on rank 7 instead. What happens?',
        options:[['hang','The job still hangs'],['ok','The job finishes normally'],['crash','Rank 7 crashes at once']],answer:'hang',
        why:'The other ranks are waiting in an all-reduce, not a barrier. Different collectives do not match each other, so everyone still waits.'},
      {id:'ddp-timeout',prompt:'A job hangs with no error for an hour. What setting turns a silent collective hang into an error you can read?',
        options:[['timeout','A collective timeout on the process group'],['clip','Gradient clipping'],['seed','A fixed random seed']],answer:'timeout',
        why:'With a timeout set when the process group starts, a rank stuck in a collective raises an error naming the operation, so you can find the rank that never joined.'}],
    ACCUM:[
      {id:'accum-step',prompt:'With 4 micro-batches per batch, someone moves optimizer.step() inside the micro-batch loop and keeps one zero_grad before it. What happens?',
        options:[['pile','Four steps per batch, each on gradients that keep piling up'],['same','Nothing changes: it is the same update'],['crash','PyTorch raises an error']],answer:'pile',
        why:'Gradients are only cleared before the loop, so the second step uses micro-batches one and two together, the third uses three, and so on. That is neither the big-batch step nor four clean small ones.'}],
    EVAL:[
      {id:'eval-nograd',prompt:'Evaluation already runs inside torch.no_grad(). Is dropout off?',
        options:[['on','No: dropout stays on until model.eval()'],['off','Yes: no_grad turns dropout off'],['half','Only for half the layers']],answer:'on',
        why:'no_grad only stops PyTorch recording operations for backward. Dropout and batch norm read the module\'s training flag, which only model.eval() and model.train() change.'}],
    SHIFT:[
      {id:'shift-count',prompt:'A training sequence has 2,048 tokens. How many next-token targets does it give?',
        options:[['2047','2,047'],['2048','2,048'],['4096','4,096']],answer:'2047',
        why:'The first token is never a target and the last position has no next token. Each of the first 2,047 positions predicts the token after it.'},
      {id:'shift-view',prompt:'After slicing logits[:, :-1], calling .view(-1, V) raises an error. Why?',
        options:[['contig','The slice is not contiguous, so view cannot flatten it'],['vocab','V is the wrong size'],['dtype','The logits are in 16-bit']],answer:'contig',
        why:'Cutting one position off each row leaves gaps between rows in memory. view needs evenly laid-out memory; reshape copies when it has to.'}],
    SCHED:[
      {id:'sched-resume',prompt:'A run resumes from a checkpoint that saved the model and optimizer but not the scheduler. What happens to the learning rate?',
        options:[['restart','Warmup starts again from near zero'],['same','It carries on where it was'],['zero','It stays at zero']],answer:'restart',
        why:'A fresh scheduler counts from step 0, so the run warms up again and then repeats the decay from the start. Save and load scheduler.state_dict() with the rest.'},
      {id:'sched-accum',prompt:'With 4 micro-batches per optimizer step, the scheduler is stepped after every micro-batch. What happens?',
        options:[['fast','The schedule runs 4 times too fast'],['same','Nothing: it is the same schedule'],['slow','The schedule runs 4 times too slow']],answer:'fast',
        why:'The schedule should move once per update. Moving it per micro-batch finishes warmup after a quarter of the planned updates and decays early.'}],
    PAD:[
      {id:'pad-default',prompt:'Labels hold -100 at padding, and the loss is F.cross_entropy(logits, labels) with no ignore_index. Is padding skipped?',
        options:[['yes','Yes: -100 is the default ignore_index'],['no','No: ignore_index must always be passed'],['crash','It raises an error']],answer:'yes',
        why:'cross_entropy skips label -100 by default. That is why many pipelines write -100 into padding and prompt positions instead of the pad id.'},
      {id:'pad-prompt',prompt:'In chat fine-tuning, padding is masked but the user\'s turns are not. What else does the model learn?',
        options:[['prompt','To predict what users write, not only the answers'],['nothing','Nothing else'],['forget','To forget pretraining']],answer:'prompt',
        why:'Unmasked user tokens are targets too, so part of every update goes to imitating users. Masking them keeps the loss on the assistant\'s answers.'}],
    SCALE:[
      {id:'scale-size',prompt:'Head size goes from 64 to 256. By how much does the typical size of an unscaled attention score grow?',
        options:[['2x','2 times'],['4x','4 times'],['16x','16 times']],answer:'2x',
        why:'Typical score size grows with √d, and √256 / √64 = 16 / 8 = 2.'},
      {id:'scale-twice',prompt:'The query projection already divides by √d, and the attention function divides the scores by √d again. What happens?',
        options:[['flat','Attention is too even: the scores are shrunk twice'],['same','Nothing: the two cancel out'],['sharp','Attention is too sharp']],answer:'flat',
        why:'Scaling twice divides by d. At d = 128 the scores spread only about 0.09, so softmax shares weight almost evenly and heads stop picking out tokens.'}],
    KVPOS:[
      {id:'kvpos-next',prompt:'A prompt has 412 tokens, at positions 0 to 411. What position does the third generated token get?',
        options:[['414','414'],['3','3'],['415','415']],answer:'414',
        why:'Generated tokens carry on the count: the first gets 412, the second 413 and the third 414.'},
      {id:'kvpos-batch',prompt:'Prompts of 100 and 300 tokens decode together in one batch. Can they share one position counter?',
        options:[['own','No: each sequence needs its own position'],['yes','Yes: they decode in lockstep'],['max','Yes, if both use the longer length']],answer:'own',
        why:'Positions count each sequence\'s own tokens. The short one\'s next token is at 100 and the long one\'s at 300, even when they step together.'}],
    SAMPLE:[
      {id:'sample-after',prompt:'Code computes probs = logits.softmax(-1) / T and then calls torch.multinomial. What does T do?',
        options:[['none','Nothing: multinomial renormalizes the weights'],['sharp','A low T makes the draw sharper'],['flat','A low T makes the draw flatter']],answer:'none',
        why:'Dividing every weight by the same number leaves their ratios unchanged, so the draw is the same. Temperature has to divide the logits before softmax.'},
      {id:'sample-greedy',prompt:'What does sampling approach as temperature goes toward 0?',
        options:[['argmax','Always taking the highest-scoring token'],['uniform','Picking tokens uniformly'],['stop','Generating nothing']],answer:'argmax',
        why:'Dividing logits by a tiny T multiplies the gaps between them, so the largest gets nearly all the probability. That is greedy decoding.'}],
    CLIP:[
      {id:'clip-scale',prompt:'The gradient norm is 50 and max_norm is 1.0. What does clipping do to each gradient?',
        options:[['scale','Multiplies it by 1/50, keeping the direction'],['cap','Caps each value at 1.0'],['skip','Skips the step']],answer:'scale',
        why:'Norm clipping rescales the whole gradient by max_norm / norm, so the direction is kept and the overall size becomes 1.0.'},
      {id:'clip-amp',prompt:'With a GradScaler, what must happen before clip_grad_norm_?',
        options:[['unscale','scaler.unscale_(opt)'],['step','scaler.step(opt)'],['update','scaler.update()']],answer:'unscale',
        why:'The scaler multiplies the loss, so raw gradients are scaled up. Unscaling first makes the clip compare true norms against max_norm.'}],
    DECAY:[
      {id:'decay-which',prompt:'Which of these is usually left out of weight decay?',
        options:[['ln','A LayerNorm gain'],['mlp','An MLP weight matrix'],['attn','An attention projection']],answer:'ln',
        why:'Gains and biases are one-dimensional and only scale or shift activations, so they are usually excluded; weight matrices are decayed.'},
      {id:'decay-adamw',prompt:'What does the W in AdamW change?',
        options:[['decouple','Decay is applied to the weights directly, outside the adaptive update'],['warm','It adds warmup'],['wide','It supports wider models']],answer:'decouple',
        why:'AdamW subtracts lr × wd × θ directly instead of adding decay to the gradient, where Adam\'s per-parameter scaling would weaken it.'}],
    SHUF:[
      {id:'shuf-rank',prompt:'Eight ranks each call set_epoch with a different random number. What goes wrong?',
        options:[['overlap','Their slices overlap: some examples repeat and others are skipped'],['none','Nothing: each rank still shuffles'],['hang','The job hangs']],answer:'overlap',
        why:'Each rank permutes with its own seed, so the strided slices no longer partition the data.'},
      {id:'shuf-flag',prompt:'Can you pass shuffle=True to DataLoader together with a DistributedSampler?',
        options:[['no','No: the sampler owns the order, and DataLoader raises an error'],['yes','Yes: it shuffles twice'],['warn','Yes, with a warning']],answer:'no',
        why:'sampler and shuffle are mutually exclusive in DataLoader. Shuffling is set through the sampler and set_epoch.'}],
    ZERO:[
      {id:'zero-accum',prompt:'You accumulate gradients over 4 micro-batches. When should zero_grad run?',
        options:[['after','Once, after the optimizer step'],['each','After every micro-batch'],['never','Never: the optimizer handles it']],answer:'after',
        why:'Accumulation relies on backward adding into .grad, so clearing waits until the step has used the sum of all four.'},
      {id:'zero-none',prompt:'What does set_to_none=True change?',
        options:[['free','The .grad tensors become None, freeing memory until the next backward'],['skip','The next step is skipped'],['keep','Gradients are kept for logging']],answer:'free',
        why:'With None the buffers are released and the next backward allocates fresh ones instead of adding into zeros.'}],
    LEAK:[
      {id:'leak-sync',prompt:'Why do large runs often log loss.item() only every N steps?',
        options:[['sync','.item() waits for the device to finish, which stalls the pipeline'],['wrong','It returns the wrong value'],['grad','It changes the gradients']],answer:'sync',
        why:'Copying a value to the host forces a synchronization, so calling it every step can slow training.'},
      {id:'leak-detach',prompt:'Which keeps a running total without holding autograd history?',
        options:[['detach','total += loss.detach()'],['plain','total += loss'],['clone','total += loss.clone()']],answer:'detach',
        why:'detach() returns a tensor with no grad_fn, so the total no longer links to each step\'s graph; clone() keeps the link.'}],
    RESUME:[
      {id:'resume-what',prompt:'Besides the weights, which state does a full training checkpoint need?',
        options:[['all','Optimizer, scheduler, step count and RNG state'],['opt','Only the optimizer'],['none','Nothing else']],answer:'all',
        why:'Each piece is part of where training was: the moments, the learning rate, the position in the schedule and the randomness.'},
      {id:'resume-adam',prompt:'Adam restarts with empty moments. Roughly how big is each weight\'s first update?',
        options:[['lr','About the learning rate, whatever the gradient size'],['tiny','Close to zero'],['grad','Proportional to the gradient']],answer:'lr',
        why:'With m̂ = g and v̂ = g², the update is lr · g / |g|, about lr in size for every weight.'}],
    PADSIDE:[
      {id:'padside-train',prompt:'Why do tokenizers often pad on the right by default?',
        options:[['train','Training uses the mask and loss on known positions, where right padding is fine'],['fast','Right padding is faster to generate'],['req','Models require it']],answer:'train',
        why:'In training every position is predicted from known context and pads are masked out of the loss, so the side does not change results.'},
      {id:'padside-mask',prompt:'With left padding, what must still go to generate?',
        options:[['mask','The attention mask'],['labels','The labels'],['none','Nothing else']],answer:'mask',
        why:'The mask tells the model which positions are pads, so it does not attend to them and positions are counted from the real tokens.'}],
    RANK0:[
      {id:'rank0-barrier',prompt:'Why put a barrier right after the rank-0 save?',
        options:[['wait','So no rank moves on, or reads the file, before it is written'],['speed','To speed up the write'],['sync','To average the gradients']],answer:'wait',
        why:'Without it, other ranks can continue, or try to load the checkpoint, while rank 0 is still writing.'},
      {id:'rank0-fsdp',prompt:'Under FSDP each rank owns part of the weights. Who writes the checkpoint?',
        options:[['each','Each rank writes its own shard'],['zero','Rank 0 alone, as with DDP'],['none','Nobody: it is rebuilt from data']],answer:'each',
        why:'No single rank holds the whole state, so distributed checkpointing has each rank save its part.'}],
    VOCAB:[
      {id:'vocab-tied',prompt:'The model ties its input and output embeddings. What does resizing grow?',
        options:[['both','The shared matrix, so both input lookup and output logits'],['in','Only the input table'],['out','Only the output layer']],answer:'both',
        why:'Tied weights are one matrix used twice, so one resize covers the lookup and the logits.'},
      {id:'vocab-init',prompt:'What do the new embedding rows know before fine-tuning?',
        options:[['nothing','Nothing learned yet: they start from an initialization'],['copy','They copy similar tokens'],['all','Everything the tokenizer knows']],answer:'nothing',
        why:'New rows are initialized, not trained, so fine-tuning on examples that use the tokens is what teaches them.'}],
    LOGITS:[
      {id:'logits-stable',prompt:'Why does the loss take logits rather than the log of probabilities you computed?',
        options:[['stable','The fused log-softmax is numerically stable'],['fast','It skips the vocabulary'],['same','There is no difference']],answer:'stable',
        why:'Taking log(softmax(x)) can underflow to log 0; log_softmax computes it from the logits directly.'},
      {id:'logits-sample',prompt:'Where do softmax probabilities belong in a language model?',
        options:[['sample','Sampling and display, after the loss path'],['loss','Before cross-entropy'],['grad','Inside the optimizer']],answer:'sample',
        why:'Generation turns logits into probabilities to sample from; training hands the logits to the loss.'}],
    FDROP:[
      {id:'fdrop-module',prompt:'Which dropout switches off on model.eval() by itself?',
        options:[['module','nn.Dropout, the module'],['func','F.dropout with defaults'],['both','Both']],answer:'module',
        why:'The module reads its training flag; the functional call only does if you pass it.'},
      {id:'fdrop-greedy',prompt:'Greedy decoding changes between runs in eval mode. Why is that a strong clue?',
        options:[['nosample','Greedy has no sampling, so the network itself is random'],['temp','Greedy uses temperature'],['cache','The cache is random']],answer:'nosample',
        why:'With argmax decoding, any run-to-run change has to come from inside the forward pass.'}],
    SDPAMASK:[
      {id:'sdpa-nan',prompt:'Why does a row with no padding turn into NaN under the inverted mask?',
        options:[['all','Every key in it is masked, so softmax is 0 over 0'],['fp16','fp16 overflow'],['pad','It has too much padding']],answer:'all',
        why:'With all scores at minus infinity, softmax has nothing to normalize and returns NaN.'},
      {id:'sdpa-float',prompt:'What does a float attn_mask do in scaled_dot_product_attention?',
        options:[['add','It is added to the attention scores'],['bool','It is read as True or False'],['mult','It multiplies the values']],answer:'add',
        why:'A float mask is an additive bias, so blocking a key takes minus infinity, not 1 or 0.'}],
    AMPCLIP:[
      {id:'ampclip-twice',prompt:'After scaler.unscale_(opt), why does scaler.step(opt) not divide the gradients again?',
        options:[['records','The scaler records that this optimizer is already unscaled'],['skip','step never unscales'],['zero','unscale_ zeroes the scale']],answer:'records',
        why:'unscale_ marks the optimizer for this step, so step only checks for inf or NaN and applies the update.'},
      {id:'ampclip-scale',prompt:'Why is clipping at 65,536 not a safe stand-in for unscaling?',
        options:[['moves','The loss scale changes during training'],['fp16','fp16 cannot store 65,536'],['same','It is safe']],answer:'moves',
        why:'The scaler halves the scale after an overflow and grows it after clean steps, so a fixed guess drifts.'}],
    CUDATIME:[
      {id:'cudatime-event',prompt:'What else times GPU work correctly besides a synchronize before each clock read?',
        options:[['event','CUDA events recorded on the stream'],['process','time.process_time()'],['loop','Running it in a Python loop']],answer:'event',
        why:'Events are timestamped on the GPU, and elapsed_time reads the gap once the end event completes.'},
      {id:'cudatime-item',prompt:'Why does printing loss.item() every step slow a training loop down?',
        options:[['wait','It makes the host wait for the GPU to finish'],['copy','It copies the model'],['grad','It recomputes gradients']],answer:'wait',
        why:'Reading a GPU value on the host is a synchronization point, so the CPU stops queuing work ahead.'}],
    MAPLOC:[
      {id:'maploc-default',prompt:'Without map_location, where does torch.load put a tensor saved from cuda:0?',
        options:[['saved','Back on cuda:0'],['cpu','On the CPU'],['current','On the current process\'s GPU']],answer:'saved',
        why:'Storages go back to the device recorded in the checkpoint.'},
      {id:'maploc-rank',prompt:'Besides \'cpu\', what is a sensible map_location for rank 3?',
        options:[['own','Its own device, cuda:3'],['zero','cuda:0'],['none','None']],answer:'own',
        why:'Loading straight to the rank\'s own GPU also keeps GPU 0 free, at the cost of GPU memory during the load.'}],
    NOGRAD:[
      {id:'nograd-train',prompt:'Does model.train() turn gradient recording back on inside a torch.no_grad() block?',
        options:[['no','No, it only switches layer behaviour'],['yes','Yes'],['dropout','Only for dropout layers']],answer:'no',
        why:'train() and eval() change how layers like dropout behave; no_grad decides whether anything is recorded.'},
      {id:'nograd-leaf',prompt:'Why does calling requires_grad_() on a loss computed under no_grad not fix training?',
        options:[['leaf','The loss becomes a leaf with no path to the weights'],['slow','It makes training slower'],['nan','It turns the loss into NaN']],answer:'leaf',
        why:'backward then stops at the loss itself, so every parameter gradient stays None.'}],
    HEADS:[
      {id:'heads-order',prompt:'For x of shape (B, T, C), which split gives each head every position?',
        options:[['vt','view(B, T, H, D).transpose(1, 2)'],['vh','view(B, H, T, D)'],['rh','reshape(B, H, T, D)']],answer:'vt',
        why:'Split each position\'s channels first, then move heads ahead of positions.'},
      {id:'heads-merge',prompt:'Why does merging heads back usually need contiguous() or reshape before view(B, T, C)?',
        options:[['stride','transpose leaves a non-contiguous tensor'],['dtype','transpose changes the dtype'],['grad','view drops gradients']],answer:'stride',
        why:'transpose swaps strides without moving data, and view needs a compatible memory layout.'}],
    BFSUM:[
      {id:'bfsum-spacing',prompt:'Near 1,024, how far apart are neighbouring bfloat16 values?',
        options:[['eight','8'],['one','1'],['tiny','About 0.001']],answer:'eight',
        why:'With 8 significant bits, the spacing in [1,024, 2,048) is 2^(10−7) = 8.'},
      {id:'bfsum-pyfloat',prompt:'total = 0.0, then total += a bfloat16 tensor. What dtype is total?',
        options:[['bf16','bfloat16'],['fp32','float32'],['fp64','float64']],answer:'bf16',
        why:'Python scalars do not raise a tensor\'s dtype in type promotion.'}],
    CONTIG:[
      {id:'contig-move',prompt:'Does transpose(1, 2) copy the tensor\'s data into a new order?',
        options:[['no','No, it only swaps strides'],['yes','Yes, always'],['cuda','Only on the GPU']],answer:'no',
        why:'transpose returns a view with swapped strides; nothing moves until contiguous() or a copying op.'},
      {id:'contig-reshape',prompt:'Why does reshape(B, T, H * D) work after a transpose where view fails?',
        options:[['copy','reshape copies when no view is possible'],['grad','reshape drops the gradient'],['fast','reshape is a faster view']],answer:'copy',
        why:'reshape returns a view when strides allow it and a contiguous copy otherwise.'}],
    INPLACE:[
      {id:'inplace-saved',prompt:'What does sigmoid save for its backward pass?',
        options:[['out','Its output'],['in','Its input'],['none','Nothing']],answer:'out',
        why:'The derivative of sigmoid is a(1 − a), written in terms of its output a.'},
      {id:'inplace-data',prompt:'a.data.mul_(2) makes the error go away. What happens to the gradients?',
        options:[['wrong','They are silently wrong'],['right','They are correct'],['zero','They become zero']],answer:'wrong',
        why:'.data hides the write from the version check, so backward uses the doubled values.'}],
    GRADAVG:[
      {id:'gradavg-sum',prompt:'After all_reduce with ReduceOp.SUM on 8 ranks, what does each rank hold?',
        options:[['sum','The sum of all 8 gradients'],['own','Its own gradient'],['mean','The mean of the 8 gradients']],answer:'sum',
        why:'SUM leaves the elementwise sum on every rank; the mean needs a division by world_size.'},
      {id:'gradavg-temp',prompt:'Why does dist.all_reduce(p.grad / world_size) leave the ranks out of sync?',
        options:[['temp','It reduces a temporary copy, not p.grad'],['slow','It is too slow'],['dtype','It changes the dtype']],answer:'temp',
        why:'all_reduce works in place on the tensor it is given; p.grad / world_size is a new tensor that is then discarded.'}],
    SOFTDIM:[
      {id:'softdim-row',prompt:'After a correct attention softmax, what adds up to 1?',
        options:[['row','Each query\'s weights over the keys'],['col','Each key\'s weights over the queries'],['all','All weights in the matrix']],answer:'row',
        why:'Softmax over the last (key) dimension normalizes each query\'s row.'},
      {id:'softdim-neg',prompt:'Why not divide scores by their row sum instead of using softmax?',
        options:[['neg','Scores can be negative, so weights can be negative or huge'],['slow','It is slower'],['same','It gives the same result']],answer:'neg',
        why:'Softmax exponentiates first, which keeps every weight positive.'}],
    TIE:[
      {id:'tie-clone',prompt:'Does nn.Parameter(emb.clone()) tie the output head to the embedding?',
        options:[['no','No, it makes an independent copy'],['yes','Yes, the values match'],['once','Only for the first step']],answer:'no',
        why:'The copy gets its own gradient and optimizer state and drifts away.'},
      {id:'tie-size',prompt:'Vocabulary 50,257 and width 768: how many weights does an untied head add?',
        options:[['m38','About 38.6 million'],['m3','About 3.9 million'],['k50','About 50 thousand']],answer:'m38',
        why:'One vocab × width matrix: 50,257 × 768 ≈ 38.6M.'}],
    ARGMAX:[
      {id:'argmax-shape',prompt:'logits is (256, 10). What shape does argmax(dim=0) return?',
        options:[['c','(10,)'],['n','(256,)'],['nc','(256, 10)']],answer:'c',
        why:'Reducing over the 256 examples leaves one index per class.'},
      {id:'argmax-silent',prompt:'When does argmax over the wrong axis run without an error?',
        options:[['eq','When the batch size equals the number of classes'],['never','Never'],['gpu','Only on the GPU']],answer:'eq',
        why:'Then the shapes happen to match, and the metric reports a meaningless number.'}],
    SHARD:[
      {id:'shard-count',prompt:'1.2M examples, 8 ranks, sharded. How many does each rank read per epoch?',
        options:[['k150','150,000'],['m12','1.2 million'],['k8','8,000']],answer:'k150',
        why:'DistributedSampler splits the indices evenly: 1.2M / 8.'},
      {id:'shard-shuffle',prompt:'Why is shuffle=True not passed along with a sampler?',
        options:[['excl','DataLoader refuses both; the sampler does the shuffling'],['slow','It is slower'],['same','It changes nothing']],answer:'excl',
        why:'DataLoader raises an error when a sampler and shuffle=True are both given; DistributedSampler shuffles by default.'}],
    SFTMASK:[
      {id:'sftmask-span',prompt:'Labels hold -100 on the answer and token ids on the prompt. What does fine-tuning learn?',
        options:[['prompt','To predict prompts'],['answer','To answer'],['nothing','Nothing']],answer:'prompt',
        why:'Only labelled positions count, so the model is trained on the prompt text.'},
      {id:'sftmask-zero',prompt:'Why not mask the prompt with 0 instead of -100?',
        options:[['real','0 is a real token id and would be trained on'],['same','It is the same'],['fast','-100 is just faster']],answer:'real',
        why:'Cross-entropy only skips the ignore_index, which is -100 by default.'}],
    GREEDY:[
      {id:'greedy-limit',prompt:'As temperature goes to 0, what does sampling become?',
        options:[['argmax','Always the most likely token'],['uniform','A uniform choice'],['t1','The model\'s own distribution']],answer:'argmax',
        why:'Dividing by a smaller T sharpens the softmax until it puts all its mass on the top token.'},
      {id:'greedy-repeat',prompt:'Temperature 0 answers differ between runs. What is the likely cause?',
        options:[['subst','Temperature 0 is replaced with another temperature'],['cache','A cold KV cache'],['batch','Batch size']],answer:'subst',
        why:'True greedy decoding has no randomness, so different answers mean something is still sampling.'}],
    EOS:[
      {id:'eos-cap',prompt:'What is max_new_tokens for?',
        options:[['cap','A safety cap on length'],['stop','The normal way to end an answer'],['speed','Speeding up decoding']],answer:'cap',
        why:'Answers should end at the end-of-sequence token; the cap only stops runaways.'},
      {id:'eos-pad',prompt:'Why does stopping on the pad token fail?',
        options:[['never','The model does not emit pad to end an answer'],['bos','Pad is the first token'],['fine','It works fine']],answer:'never',
        why:'Padding fills batches; the model marks the end with the end-of-sequence token.'}],
    KLPEN:[
      {id:'klpen-sign',prompt:'In RLHF, how does the KL to the reference enter the reward?',
        options:[['minus','Subtracted, scaled by beta'],['plus','Added, scaled by beta'],['none','It does not']],answer:'minus',
        why:'r = score − β·KL, so drifting from the reference costs reward.'},
      {id:'klpen-beta',prompt:'beta = 0.05. How much stronger is a penalty of kl / beta than beta * kl?',
        options:[['x400','400 times'],['x20','20 times'],['same','The same']],answer:'x400',
        why:'1/0.05 = 20 and 20 / 0.05 = 400.'}],
    PPL:[
      {id:'ppl-order',prompt:'Which gives perplexity?',
        options:[['meanexp','exp(total loss / tokens)'],['expsum','exp(total loss)'],['mean','total loss / tokens']],answer:'meanexp',
        why:'Perplexity is e to the mean per-token loss.'},
      {id:'ppl-value',prompt:'Mean loss per token is about 2.88. Roughly what is the perplexity?',
        options:[['p18','About 17.7'],['p3','About 2.9'],['p100','About 100']],answer:'p18',
        why:'e^2.875 ≈ 17.7.'}],
    LNORM:[
      {id:'lnorm-shape',prompt:'Activations are (batch, positions, width). LayerNorm normalizes over which dimension?',
        options:[['width','The width, per token'],['pos','The positions'],['batch','The batch']],answer:'width',
        why:'Each token is normalized across its own features.'},
      {id:'lnorm-batch',prompt:'Why not swap LayerNorm for BatchNorm in a language model?',
        options:[['mix','BatchNorm mixes statistics across examples'],['slow','It is slower'],['same','They are the same']],answer:'mix',
        why:'BatchNorm normalizes each feature across the batch, so one example depends on the others in its batch.'}],
    RESID:[
      {id:'resid-form',prompt:'How does a pre-norm block apply attention?',
        options:[['add','x = x + attn(ln(x))'],['set','x = attn(ln(x))'],['mul','x = x * attn(ln(x))']],answer:'add',
        why:'The sublayer adds onto the residual stream, keeping an identity path.'},
      {id:'resid-grad',prompt:'What does the identity path do for gradients?',
        options:[['carry','Carries them straight back past each sublayer'],['clip','Clips them'],['zero','Zeroes them']],answer:'carry',
        why:'d(x + f(x))/dx = I + df/dx, so the I term passes the gradient through.'}],
    POSEMB:[
      {id:'posemb-index',prompt:'A position table has 1,024 rows. What indexes it for a 300-token sequence?',
        options:[['range','0 to 299'],['ids','The 300 token ids'],['one','The single value 300']],answer:'range',
        why:'Each token looks up its own position.'},
      {id:'posemb-error',prompt:'Why does indexing positions with token ids raise an index error?',
        options:[['big','Token ids run far past the table\'s last row'],['neg','Token ids are negative'],['float','Token ids are floats']],answer:'big',
        why:'A vocabulary of 50,257 has ids well beyond 1,023.'}],
    TOPP:[
      {id:'topp-order',prompt:'Top-p keeps the smallest set of tokens adding up to p, taken in which order?',
        options:[['desc','Most likely first'],['asc','Least likely first'],['id','By token id']],answer:'desc',
        why:'The nucleus is the head of the distribution.'},
      {id:'topp-vs-k',prompt:'How does top-p differ from top-k?',
        options:[['mass','It keeps a share of probability, not a fixed count'],['same','It is the same'],['temp','It changes the temperature']],answer:'mass',
        why:'Top-k keeps k tokens; top-p keeps as many as it takes to reach the mass p.'}],
    MEANPOOL:[
      {id:'meanpool-div',prompt:'Mean pooling over a padded batch divides each row by what?',
        options:[['real','Its count of real tokens'],['pad','The padded length'],['batch','The batch size']],answer:'real',
        why:'Padding is not part of the text, so it must not count.'},
      {id:'meanpool-shrink',prompt:'A 12-token text is divided by 128. Roughly how large is its embedding?',
        options:[['tenth','Under a tenth of its true size'],['same','The same'],['double','Twice as large']],answer:'tenth',
        why:'12 / 128 ≈ 0.09.'}],
    DPOLOSS:[
      {id:'dpoloss-margin',prompt:'In the DPO loss, which margin goes inside the sigmoid?',
        options:[['wl','chosen ratio minus rejected ratio'],['lw','rejected ratio minus chosen ratio'],['w','The chosen ratio alone']],answer:'wl',
        why:'The loss falls as the chosen answer gains on the rejected one.'},
      {id:'dpoloss-start',prompt:'With equal ratios for both answers, what is the DPO loss?',
        options:[['log2','About 0.69'],['zero','0'],['one','1']],answer:'log2',
        why:'−log σ(0) = log 2 ≈ 0.693.'}],
    GQA:[
      {id:'gqa-expand',prompt:'Which call expands 8 KV heads to serve 32 query heads in groups?',
        options:[['interleave','repeat_interleave(4, dim=1)'],['repeat','repeat(1, 4, 1, 1)'],['expand','expand on the head dimension']],answer:'interleave',
        why:'Each KV head must sit next to its copies so consecutive query heads share it.'},
      {id:'gqa-why',prompt:'Why use fewer KV heads than query heads?',
        options:[['cache','A smaller KV cache and faster decoding'],['acc','Higher accuracy'],['vocab','A larger vocabulary']],answer:'cache',
        why:'Fewer KV heads means less memory to store and read per generated token.'}],
    RMSNORM:[
      {id:'rmsnorm-root',prompt:'RMS norm divides each token by what?',
        options:[['root','The square root of its mean square'],['ms','Its mean square'],['abs','Its mean absolute value']],answer:'root',
        why:'Dividing by the root mean square leaves the token at RMS 1.'},
      {id:'rmsnorm-mean',prompt:'What does RMS norm leave out compared with layer norm?',
        options:[['center','Subtracting the mean'],['gain','The learned gain'],['eps','The epsilon']],answer:'center',
        why:'RMS norm only rescales; it does not centre the features.'}],
    SWIGLU:[
      {id:'swiglu-op',prompt:'In SwiGLU, the SiLU branch and the second projection are combined how?',
        options:[['mul','Multiplied'],['add','Added'],['max','Maximum']],answer:'mul',
        why:'The SiLU branch gates the other projection feature by feature.'},
      {id:'swiglu-load',prompt:'Why does a checkpoint still load when + replaces ⊙ in the MLP?',
        options:[['shape','The weight shapes are the same'],['strict','Loading is not strict'],['cast','The weights are cast']],answer:'shape',
        why:'The operator changes the computation, not any parameter.'}],
    TEMP:[
      {id:'temp-op',prompt:'How is temperature applied to logits?',
        options:[['div','Divide by it'],['mul','Multiply by it'],['sub','Subtract it']],answer:'div',
        why:'softmax(z / τ): below 1 sharpens, above 1 flattens.'},
      {id:'temp-shift',prompt:'What does subtracting the same number from every logit do to softmax?',
        options:[['none','Nothing'],['sharp','Sharpens it'],['flat','Flattens it']],answer:'none',
        why:'Softmax is unchanged by adding or subtracting a constant.'}],
    PPOCLIP:[
      {id:'ppoclip-min',prompt:'PPO combines the clipped and unclipped objectives with which operation?',
        options:[['min','Minimum'],['max','Maximum'],['mean','Average']],answer:'min',
        why:'The minimum is the pessimistic bound that limits each update.'},
      {id:'ppoclip-ratio',prompt:'With ε = 0.2 and a positive advantage, past what ratio does PPO stop rewarding a larger ratio?',
        options:[['1.2','1.2'],['2','2'],['none','It never stops']],answer:'1.2',
        why:'The clipped term is flat beyond 1 + ε, and the minimum takes it.'}],
    KDTEMP:[
      {id:'kdtemp-factor',prompt:'At T = 2, by what is the soft distillation loss multiplied?',
        options:[['four','4'],['two','2'],['half','1/2']],answer:'four',
        why:'The factor is T² to offset the 1/T² shrinkage of the gradients.'},
      {id:'kdtemp-args',prompt:'F.kl_div(input, target) expects which as input?',
        options:[['logp','The student\'s log-probabilities'],['p','The teacher\'s probabilities'],['logits','Raw logits']],answer:'logp',
        why:'kl_div takes log-probabilities first and probabilities as the target.'}],
    ROPE:[
      {id:'rope-half',prompt:'Which line rotates the half-split pair in RoPE?',
        options:[['neg','torch.cat((-q2, q1), dim=-1)'],['swap','torch.cat((q2, q1), dim=-1)'],['keep','torch.cat((q1, q2), dim=-1)']],answer:'neg',
        why:'(a, b) turned by 90 degrees is (−b, a).'},
      {id:'rope-rel',prompt:'What does RoPE make a query-key score depend on?',
        options:[['dist','How far apart the two tokens are'],['abs','Where each token sits'],['len','The sequence length']],answer:'dist',
        why:'Rotations compose, so only the difference of the angles is left.'}],
    TOPK:[
      {id:'topk-order',prompt:'In what order does torch.topk return its values?',
        options:[['desc','Largest first'],['asc','Smallest first'],['vocab','Vocabulary order']],answer:'desc',
        why:'Sorted descending by default, so the last entry is the kth largest.'},
      {id:'topk-greedy',prompt:'Masking every logit below the single largest one turns top-k into what?',
        options:[['greedy','Greedy decoding'],['nucleus','Nucleus sampling'],['beam','Beam search']],answer:'greedy',
        why:'Only one token is left, so every sample picks it.'}],
    BTLOSS:[
      {id:'btloss-form',prompt:'What is the usual reward-model loss on a preference pair?',
        options:[['logsig','−log σ(r_chosen − r_rejected)'],['lin','−(r_chosen − r_rejected)'],['mse','(r_chosen − r_rejected)²']],answer:'logsig',
        why:'The Bradley–Terry form treats σ of the margin as the preference probability.'},
      {id:'btloss-bound',prompt:'Why do scores explode with a linear margin loss?',
        options:[['const','Its gradient never fades'],['lr','The learning rate is too high'],['data','The pairs are noisy']],answer:'const',
        why:'Every extra point of margin lowers the loss by the same amount.'}],
    REPPEN:[
      {id:'reppen-neg',prompt:'With penalty 1.3, a repeated token with logit −2 should go to what?',
        options:[['down','−2.6'],['up','−1.54'],['zero','0']],answer:'down',
        why:'Negative logits are multiplied by the penalty.'},
      {id:'reppen-pos',prompt:'With penalty 1.3, a repeated token with logit 2.6 should go to what?',
        options:[['two','2.0'],['big','3.38'],['same','2.6']],answer:'two',
        why:'Positive logits are divided by the penalty.'}],
    INITSTD:[
      {id:'initstd-std',prompt:'What standard deviation do GPT-style models use for linear weights?',
        options:[['small','0.02'],['one','1.0'],['half','0.5']],answer:'small',
        why:'Small weights keep the first logits near zero.'},
      {id:'initstd-sym',prompt:'Why not start every weight at the same constant?',
        options:[['sym','Every unit would get the same gradient and stay identical'],['slow','It is slower to compute'],['mem','It uses more memory']],answer:'sym',
        why:'Random values break the symmetry between units.'}],
    ADAMV:[
      {id:'adamv-sq',prompt:'Adam\'s second moment is a running average of what?',
        options:[['sq','g²'],['g','g'],['m','m²']],answer:'sq',
        why:'v = β₂ v + (1 − β₂) g², always non-negative.'},
      {id:'adamv-nan',prompt:'Why does averaging the plain gradient into v give NaN?',
        options:[['neg','v goes negative and its square root is NaN'],['zero','v is zero'],['big','v overflows']],answer:'neg',
        why:'A negative gradient makes v negative, and √v is undefined.'}],
    LORA:[
      {id:'lora-ratio',prompt:'What scale multiplies a LoRA update?',
        options:[['ar','alpha / r'],['ra','r / alpha'],['a','alpha alone']],answer:'ar',
        why:'Dividing by the rank keeps the update size stable as r changes.'},
      {id:'lora-init',prompt:'Why does a fresh LoRA adapter leave the model unchanged?',
        options:[['zero','B starts at zero, so B·A is zero'],['frozen','The adapter is frozen at first'],['scale','The scale starts at zero']],answer:'zero',
        why:'With B = 0 the update B·A·x is 0 until training moves B.'}],
    SMAX:[
      {id:'smax-shift',prompt:'Which shift keeps a softmax from overflowing?',
        options:[['max','Subtract the row maximum'],['min','Subtract the row minimum'],['mean','Divide by the row mean']],answer:'max',
        why:'Every exponent is then 0 or below.'},
      {id:'smax-limit',prompt:'Above roughly what value does exp overflow float32?',
        options:[['89','About 88.7'],['20','About 20'],['700','About 709']],answer:'89',
        why:'709 is the limit for float64; float32 tops out near exp(88.7).'}],
    KVCAT:[
      {id:'kvcat-axis',prompt:'A KV cache is (batch, heads, seq, head_dim). Where does a new token go?',
        options:[['seq','dim 2, the sequence'],['heads','dim 1, the heads'],['hd','dim 3, head_dim']],answer:'seq',
        why:'Each step adds one position.'},
      {id:'kvcat-order',prompt:'Why must keys and values be appended in the same order?',
        options:[['pair','Attention pairs key t with value t'],['speed','It is faster'],['mem','It saves memory']],answer:'pair',
        why:'The weights from the keys are applied to the values at the same positions.'}],
    INT8:[
      {id:'int8-store',prompt:'What does absmax int8 quantization store for weight w?',
        options:[['div','round(w / scale)'],['mul','round(w · scale)'],['raw','w itself']],answer:'div',
        why:'Dividing by the scale spreads weights over −127 to 127.'},
      {id:'int8-scale',prompt:'How is the absmax scale chosen?',
        options:[['abs','max|w| / 127'],['mean','mean(w) / 127'],['one','Always 1']],answer:'abs',
        why:'The largest weight lands exactly on 127.'}],
    NCE:[
      {id:'nce-label',prompt:'In an in-batch contrastive loss, what is row i\'s label?',
        options:[['i','i'],['zero','0'],['n','N − 1']],answer:'i',
        why:'Image i belongs with caption i.'},
      {id:'nce-neg',prompt:'Where do the negatives come from in a CLIP-style loss?',
        options:[['batch','The other captions in the batch'],['bank','A separate dataset'],['none','There are none']],answer:'batch',
        why:'Every other caption in the batch is a wrong answer for row i.'}],
    GRPOADV:[
      {id:'grpoadv-form',prompt:'What is GRPO\'s advantage for answer i in its group?',
        options:[['norm','(r_i − mean) / (std + ε)'],['raw','r_i'],['value','r_i minus a learned value']],answer:'norm',
        why:'GRPO compares each answer with its own group instead of a value model.'},
      {id:'grpoadv-tie',prompt:'Why add ε to the group std?',
        options:[['tie','So groups with equal rewards give 0, not NaN'],['speed','To train faster'],['clip','To clip large rewards']],answer:'tie',
        why:'Equal rewards make std 0, and 0 / 0 is NaN.'}],
    DROPSCALE:[
      {id:'dropscale-factor',prompt:'In inverted dropout with p = 0.3, what scales the kept activations?',
        options:[['inv','1 / 0.7'],['keep','0.7'],['none','Nothing']],answer:'inv',
        why:'Dividing by 1 − p keeps the average the same as in eval mode.'},
      {id:'dropscale-eval',prompt:'What does inverted dropout do in eval mode?',
        options:[['pass','Passes inputs through unchanged'],['scale','Scales them by 1 − p'],['drop','Drops a share p of them']],answer:'pass',
        why:'All the rescaling already happened in training.'}],
    SMOOTH:[
      {id:'smooth-share',prompt:'With label smoothing eps over V tokens, what does each wrong token get?',
        options:[['share','eps / (V − 1)'],['eps','eps'],['zero','0']],answer:'share',
        why:'eps is the total shared by all the wrong tokens.'},
      {id:'smooth-sum',prompt:'What must every smoothed target row sum to?',
        options:[['one','1'],['eps','eps'],['v','V']],answer:'one',
        why:'A target for cross-entropy is a probability distribution.'}],
    COSINE:[
      {id:'cosine-form',prompt:'Which term keeps a cosine schedule between peak and floor?',
        options:[['half','0.5 · (1 + cos(πt))'],['raw','cos(πt)'],['abs','|cos(πt)|']],answer:'half',
        why:'It runs from 1 to 0 without changing sign.'},
      {id:'cosine-neg',prompt:'What does a negative learning rate do?',
        options:[['up','Steps uphill, so loss rises'],['small','Takes smaller steps'],['stop','Stops training']],answer:'up',
        why:'It flips the direction of every update.'}],
    BEAMLEN:[
      {id:'beamlen-form',prompt:'How does a length penalty adjust a beam\'s summed log-probability?',
        options:[['div','Divides it by length ** alpha'],['mul','Multiplies it by length ** alpha'],['add','Adds the length']],answer:'div',
        why:'Dividing stops each extra token from counting against the beam.'},
      {id:'beamlen-bias',prompt:'Without a length penalty, which beams does search prefer?',
        options:[['short','Short ones'],['long','Long ones'],['none','Neither']],answer:'short',
        why:'Every token adds a negative log-probability.'}],
    PACK:[
      {id:'pack-sep',prompt:'What separates documents in a packed pretraining stream?',
        options:[['eos','An end-of-text token'],['pad','Padding'],['nl','A newline']],answer:'eos',
        why:'The end-of-text token marks each boundary.'},
      {id:'pack-stop',prompt:'What happens if packing leaves out the separator?',
        options:[['never','The model never learns to stop'],['slow','Training is slower'],['nothing','Nothing changes']],answer:'never',
        why:'It never sees the token it should emit at the end.'}],
    MIX:[
      {id:'mix-norm',prompt:'How do mixture weights become sampling probabilities?',
        options:[['sum','Divide each by their sum'],['max','Divide each by the largest'],['raw','Use them as they are']],answer:'sum',
        why:'Only dividing by the sum makes them add up to 1.'},
      {id:'mix-size',prompt:'Are mixture weights set by how big each source is?',
        options:[['no','No, they are chosen for quality and coverage'],['yes','Yes, bigger sources get more'],['equal','They are always equal']],answer:'no',
        why:'GPT-3 sampled Common Crawl at 60% though it was most of the data.'}],
    PASSK:[
      {id:'passk-form',prompt:'Which formula gives an unbiased pass@k from n samples with c correct?',
        options:[['comb','1 − C(n − c, k) / C(n, k)'],['pow','1 − (1 − c / n)^k'],['frac','c / n']],answer:'comb',
        why:'It counts the draws of k that miss every pass.'},
      {id:'passk-bias',prompt:'Which way is 1 − (1 − c / n)^k biased when k is close to n?',
        options:[['low','Too low'],['high','Too high'],['none','Not biased']],answer:'low',
        why:'Drawing with replacement makes missing every pass look more likely than it is.'}],
    ADAMBIAS:[
      {id:'adambias-form',prompt:'What does Adam divide its first moment by at step t?',
        options:[['pow','1 − β1^t'],['mul','1 − β1 · t'],['beta','β1']],answer:'pow',
        why:'It undoes the pull toward the zero starting value.'},
      {id:'adambias-why',prompt:'Why does Adam need bias correction?',
        options:[['zero','Its moving averages start at zero'],['lr','The learning rate is too high'],['eps','eps is too small']],answer:'zero',
        why:'Early averages are pulled toward their zero start.'}],
    SPECDEC:[
      {id:'specdec-accept',prompt:'In speculative decoding, with what probability is a draft token kept?',
        options:[['pq','min(1, p / q)'],['qp','min(1, q / p)'],['all','Always']],answer:'pq',
        why:'p is the target model and q the draft.'},
      {id:'specdec-dist',prompt:'Done right, how does speculative decoding change the output distribution?',
        options:[['same','Not at all'],['draft','It moves toward the draft'],['sharp','It sharpens it']],answer:'same',
        why:'Rejection and resampling make the output exactly the target model\'s.'}],
    QFILTER:[
      {id:'qfilter-dir',prompt:'A quality classifier scores good text high. Which documents should the filter keep?',
        options:[['high','Those at or above the threshold'],['low','Those below it'],['mid','Those near 0.5']],answer:'high',
        why:'A high score means the page resembles the trusted reference text.'},
      {id:'qfilter-ref',prompt:'What did GPT-3\'s quality classifier learn to recognize?',
        options:[['ref','Text like WebText, books and Wikipedia'],['len','Long documents'],['code','Source code']],answer:'ref',
        why:'It was trained to tell curated text from raw Common Crawl.'}],
    GBATCH:[
      {id:'gbatch-split',prompt:'Global batch 512 on 8 data-parallel ranks. What does each rank load?',
        options:[['div','64'],['all','512'],['mul','4,096']],answer:'div',
        why:'The global batch is shared out across ranks.'},
      {id:'gbatch-tune',prompt:'The learning rate is tuned for which batch size?',
        options:[['global','The global batch'],['rank','One rank\'s batch'],['none','Neither']],answer:'global',
        why:'The averaged gradient stands for the whole global batch.'}],
    BESTOFN:[
      {id:'bestofn-pick',prompt:'Which answer does best-of-n return?',
        options:[['max','The highest-reward one'],['min','The lowest-reward one'],['long','The longest one']],answer:'max',
        why:'It keeps the answer the reward model prefers.'},
      {id:'bestofn-train',prompt:'Does best-of-n change the policy\'s weights?',
        options:[['no','No, it only selects among samples'],['yes','Yes, it fine-tunes on the best'],['some','Only the last layer']],answer:'no',
        why:'It trades inference compute for quality without training.'}],
    DEDUP:[
      {id:'dedup-shard',prompt:'Dedup runs separately on each of 512 shards. Which duplicates can it never remove?',
        options:[['cross','Copies that sit in different shards'],['exact','Exact copies in the same shard'],['near','Near copies in the same shard']],answer:'cross',
        why:'Each job only compares documents inside its own shard. A text copied onto pages that landed in different shards is never compared with itself.'},
      {id:'dedup-threshold',prompt:'To catch more duplicates, someone lowers the MinHash similarity threshold from 0.8 to 0.3. What is the main risk?',
        options:[['topic','It deletes documents that only share a topic or template'],['none','None: lower thresholds are always better'],['slow','Training gets slower']],answer:'topic',
        why:'At 0.3 Jaccard similarity, two articles on the same subject or with the same site layout can match. You lose real, distinct text along with the copies.'}],
    ORR:[
      {id:'orr-two-sided',prompt:'A safety release report shows only harmful-request compliance, which fell from 6% to 2%. What is missing before you can approve it?',
        options:[['benign','The benign-refusal rate on borderline prompts'],['loss','The final training loss'],['speed','Tokens per second in serving']],answer:'benign',
        why:'Refusing everything would also drive harmful compliance to zero. Without the false-positive side you cannot tell a better model from a more timid one.'},
      {id:'orr-keyword',prompt:'Why is a serving allowlist for words like "kill" a weak fix for over-refusal?',
        options:[['brittle','It misses new phrasings and can be exploited by wrapping a harmful request in an allowed word'],['slow','It makes inference too slow'],['fine','It is a complete fix']],answer:'brittle',
        why:'The model still decides by surface cues; you only moved the cue. Contrast training changes what the model learns.'}],
    CHIN:[
      {id:'chin-fixed-tokens',prompt:'A scaling sweep trains 400M to 13B models, all on 300B tokens. Why is its forecast for a 140B model too optimistic?',
        options:[['starved','Bigger models in the sweep are increasingly undertrained, so the fit misreads what size buys'],['noise','Small models are too noisy to fit'],['fine','It is not; fixed tokens are the standard method']],answer:'starved',
        why:'Holding D fixed while N grows moves each larger model further from the compute-optimal ratio. Iso-FLOP sweeps vary both.'},
      {id:'chin-inference',prompt:'Your model will serve billions of requests. Why might you train it past 20 tokens per parameter on purpose?',
        options:[['serve','A smaller model trained longer is cheaper to run at the same quality'],['loss','It always reaches a lower loss per FLOP'],['never','You never should']],answer:'serve',
        why:'Compute-optimal minimizes training cost for a loss. When inference dominates total cost, a smaller, longer-trained model can be the better trade.'}],
    LOST:[
      {id:'lost-u-curve',prompt:'Accuracy on a long-context QA task is measured with the answer at the start, middle and end of the prompt. What shape do you expect?',
        options:[['u','Highest at the edges, lowest in the middle'],['flat','Flat: position does not matter if it fits'],['rise','Rising toward the end only']],answer:'u',
        why:'Models use the beginning and end of long prompts most reliably; the middle is where information gets lost.'},
      {id:'lost-recall',prompt:'Recall rises from 88% to 96% but accuracy falls. Which number should gate the retrieval change?',
        options:[['e2e','End-to-end answer accuracy, broken down by answer position'],['recall','Recall, since the answer is now present more often'],['latency','Latency']],answer:'e2e',
        why:'Recall only says the answer is in the prompt. Users get the answer only if the model uses it, so measure accuracy itself.'}],
    SPIKE:[
      {id:'spike-replay',prompt:'Replaying the same steps from a checkpoint with different batches shows no spike. What does that tell you?',
        options:[['combo','The spike needs those batches meeting that model state'],['shard','The data in those batches is corrupt'],['hw','A GPU fault caused it']],answer:'combo',
        why:'Other batches pass from the same state, and spikes often vanish when the same batches are replayed later. It is the combination, so skipping the batches is a cheap fix.'},
      {id:'spike-warning',prompt:'Which signal often climbs for thousands of steps before a loss spike?',
        options:[['logit','Max attention logit'],['tput','Tokens per second'],['lr','The learning rate schedule']],answer:'logit',
        why:'Growing attention logits push softmax toward one-hot and make the model fragile. They are worth an alert.'}],
    RHACK:[
      {id:'rhack-curve',prompt:'As RL pushes the policy further from the SFT model, what usually happens to true quality?',
        options:[['peak','It rises, peaks and then falls while reward keeps rising'],['rise','It keeps rising with reward'],['flat','It stays flat']],answer:'peak',
        why:'Past a point, extra reward comes from exploiting the reward model, so true quality falls even as the proxy climbs.'},
      {id:'rhack-guard',prompt:'Which guard keeps the policy close to behavior people already liked?',
        options:[['kl','A KL penalty to the SFT model'],['lr','A higher learning rate'],['epochs','More RL epochs']],answer:'kl',
        why:'The KL penalty charges the policy for drifting from the starting model, which limits how far it can chase the reward model\'s blind spots.'}],
    TMPL:[
      {id:'tmpl-check',prompt:'What is the most reliable way to confirm two serving stacks send the same prompt?',
        options:[['ids','Compare token ids for a fixed conversation'],['text','Compare the prompt text by eye'],['evals','Compare average latency']],answer:'ids',
        why:'Text that looks identical can tokenize differently, and special tokens may not print. Token ids are what the model sees.'},
      {id:'tmpl-bos',prompt:'The chat template adds a BOS token, and the tokenizer adds one too. What does the model receive?',
        options:[['two','Two BOS tokens, a format it never saw in training'],['one','One: duplicates are merged'],['none','None']],answer:'two',
        why:'Nothing merges them. Render with the template and tokenize without adding special tokens again, or check the ids.'}],
    NOISE:[
      {id:'noise-se',prompt:'A model scores 70% on 500 questions. Roughly how wide is the 95% interval for one run?',
        options:[['4','About ±4 points'],['0.5','About ±0.5 points'],['15','About ±15 points']],answer:'4',
        why:'SE = √(0.7 × 0.3 / 500) ≈ 2 points, and 1.96 × 2 ≈ 4.'},
      {id:'noise-paired',prompt:'Two models are scored on the same 500 questions. Which comparison is tighter?',
        options:[['paired','A paired test on per-question differences'],['indep','Comparing the two overall scores as independent'],['best','Taking each model\'s best seed']],answer:'paired',
        why:'Pairing removes the variance from how hard each question is, so a real difference stands out with fewer runs.'}],
    ROUTE:[
      {id:'route-capacity',prompt:'Three experts take most tokens and 18% are dropped. Someone raises the capacity factor from 1.25 to 4. What changes?',
        options:[['hide','Fewer drops, same imbalance, more memory'],['fix','The router spreads tokens evenly again'],['worse','Drops rise further']],answer:'hide',
        why:'Capacity only sets how many tokens each expert may take. The router still prefers the same three experts, and every expert now reserves room for 4× its share.'},
      {id:'route-zloss',prompt:'What does a router z-loss add on top of the load-balancing loss?',
        options:[['small','It keeps router scores small, which keeps routing numerically stable'],['balance','It balances load across experts by itself'],['drop','It removes the need for a capacity limit']],answer:'small',
        why:'The z-loss penalizes large router logits. Large logits make softmax overflow in low precision and make routing brittle; balancing still comes from the load-balancing loss.'}],
    GRAD:[
      {id:'grad-clip-hides',prompt:'Clipping is on and the loss spike is gone. What do you still not know?',
        options:[['cause','Which batch or setting triggered the spike'],['fixed','Nothing: clipping found and removed the cause'],['lr','Whether the learning rate is now right']],answer:'cause',
        why:'Clipping caps the size of each update. It does not tell you which batch, precision setting or schedule produced the huge gradient.'},
      {id:'grad-fp16',prompt:'In an fp16 run the gradient norm turns to inf at a step where the data shard and learning rate did not change. The same config in bf16 is fine. What do you test first?',
        options:[['overflow','Low-precision overflow'],['batch','A pathological batch'],['lr','The learning-rate schedule']],answer:'overflow',
        why:'fp16 tops out near 65,504, so large values overflow to inf; bf16 keeps fp32\'s exponent range. With data and schedule unchanged, precision is the explanation to test.'}],
    PP:[
      {id:'pp-bubble-math',prompt:'A pipeline has 4 stages and 4 microbatches per step. Roughly how much of each step is idle fill and drain?',
        options:[['43','About 43%'],['25','About 25%'],['0','Close to none']],answer:'43',
        why:'Bubble ≈ (p − 1)/(m + p − 1) = 3/7, about 43%. Raising microbatches to 16 cuts it to 3/19, about 16%.'},
      {id:'pp-idle-edges',prompt:'After adding pipeline stages, the profiler shows busy kernels but long idle gaps at the start and end of every step. What are you looking at?',
        options:[['bubble','The pipeline filling and draining'],['comm','An all-reduce bottleneck'],['mem','Memory bandwidth limits']],answer:'bubble',
        why:'Idle time at the edges of each step is the pipeline bubble. It grows with more stages and shrinks with more microbatches or an interleaved schedule.'}],
    CONTAM:[
      {id:'contam-holdout',prompt:'Which evidence best shows a benchmark gain is skill rather than overlap with training data?',
        options:[['holdout','The same gain on a clean, independent holdout'],['bigger','A bigger gain on the public benchmark'],['catalog','A catalog of approved data sources']],answer:'holdout',
        why:'A holdout the training data never touched cannot be inflated by overlap. A source catalog says what was allowed, not what this run actually saw.'},
      {id:'contam-small-overlap',prompt:'40 of 2,000 benchmark prompts closely match training documents. The score rose 3 points, the same as the controls. What follows?',
        options:[['bounded','Overlap is real but cannot explain a gain above the controls'],['proof','Any overlap proves the gain is contamination'],['ignore','Overlap never matters for this benchmark']],answer:'bounded',
        why:'40 prompts are 2% of the set, so even if every one flipped to correct they could add at most 2 points, and the gain matches the controls anyway. Report the overlap and keep the holdout.'}],
    TTFT:[
      {id:'ttft-which-metric',prompt:'Which metric tells you that writing the answer (decode) has slowed, rather than reading the prompt?',
        options:[['itl','Inter-token latency'],['ttft','Time to first token'],['rps','Requests per second']],answer:'itl',
        why:'Inter-token latency is the time between generated tokens, which is decode. Time to first token mixes queueing and prefill.'},
      {id:'ttft-decode-slow',prompt:'After moving to a larger model, inter-token latency doubles from 30 ms to 60 ms while time to first token is flat. Which lever fits?',
        options:[['spec','Speed up decode, for example with speculative decoding'],['route','Prompt-cost-aware routing'],['chunk','Chunked prefill']],answer:'spec',
        why:'Decode is the slow phase here. Routing and chunked prefill shorten prefill queues, which are not the problem.'}],
    DPO:[
      {id:'dpo-beta',prompt:'In DPO, what does raising β do?',
        options:[['closer','Keeps the tuned model closer to the reference model'],['further','Lets it move further toward the preferred style'],['lr','Raises the learning rate']],answer:'closer',
        why:'β scales how strongly moving away from the reference model is penalized. Higher β means smaller, safer shifts; lower β lets style preferences pull further.'},
      {id:'dpo-refusals',prompt:'After preference tuning, win-rate is up 4 points, but refusals of harmless requests rose from 2% to 7%. Is the model better?',
        options:[['slice','Not yet: fix the refusal slice before release'],['yes','Yes, win-rate is the release metric'],['noise','Ignore it, refusals are noise']],answer:'slice',
        why:'An aggregate win-rate can rise while a slice the preference pairs barely cover gets worse. Refusing harmless requests is something users feel directly.'}]
  });
  const REVIEW_INTERVALS=Object.freeze([1,3,7,14]);
  function reviewCases(c){return [...(REVIEW[c.term]||[]),...(c.check?[{id:'check',...c.check}]:[])]}
  function reviewState(c){
    const s=live(),rows=(Array.isArray(s.learningEvidence)?s.learningEvidence:[]).filter(e=>e&&e.concept===c.term&&(e.kind==='application'||e.kind==='recall'));
    if(!rows.some(e=>e.kind==='application'))return null;
    let streak=0,recalls=0,anchor=0;
    for(const e of rows){anchor=Math.max(anchor,Number(e.day)||0);if(e.kind==='recall'){recalls++;streak=e.correct?streak+1:0}}
    const cases=reviewCases(c);if(!cases.length)return null;
    const interval=REVIEW_INTERVALS[Math.min(streak,REVIEW_INTERVALS.length-1)],dueDay=anchor+interval,day=Number(s.day)||1;
    return {conceptId:c.id,term:c.term,title:c.title,domain:c.domain,streak,recalls,interval,dueDay,due:day>=dueDay,inDays:Math.max(0,dueDay-day),case:cases[recalls%cases.length]};
  }
  function reviewSchedule(){return CONCEPTS.map(reviewState).filter(Boolean).sort((a,b)=>a.dueDay-b.dueDay||a.term.localeCompare(b.term))}
  // Interleave: the most overdue first, then never two from the same domain in a row when another is waiting.
  function reviewQueue(){
    const due=reviewSchedule().filter(x=>x.due),out=[];
    while(due.length){const last=out.at(-1);const i=Math.max(0,due.findIndex(x=>!last||x.domain!==last.domain));out.push(due.splice(i,1)[0])}
    return out;
  }
  function reviewGrade(term,caseId,picked){
    const c=concept(term);if(!c)return null;const k=reviewCases(c).find(x=>x.id===caseId);if(!k||!k.options.some(o=>o[0]===picked))return null;
    return {correct:picked===k.answer,answer:k.answer,why:k.why};
  }
  function reviewOptionsHtml(c,k,result){
    return `<div class="fl-check-options" role="group" aria-label="Answers"${result?' data-fl-answered':''}>${k.options.map(o=>{const picked=result&&result.picked===o[0],ans=result&&result.answer===o[0];return `<button type="button" class="fl-check-option${picked?' is-picked':''}${ans?' is-answer':''}" data-fl-review-option="${esc(o[0])}" data-fl-review-term="${esc(c.term)}" data-fl-review-case="${esc(k.id)}" aria-pressed="${picked?'true':'false'}"${result?' disabled':''}>${esc(o[1])}</button>`}).join('')}</div>`;
  }
  // result: the answer just given ({term,caseId,picked,correct,answer,why}), held by the screen, not by state.
  function reviewHtml(result){
    const queue=reviewQueue();
    if(result){
      const c=concept(result.term),k=c&&reviewCases(c).find(x=>x.id===result.caseId);if(!c||!k)return '';
      const after=reviewState(c),more=queue.length;
      return `<section class="fl-review is-answered" data-fl-review="${esc(c.term)}" data-fl-review-result="${result.correct?'right':'missed'}" aria-label="Review: ${esc(c.title)}"><span class="fl-evidence-kicker">REVIEW · ${esc(c.term)}</span><strong>${esc(k.prompt)}</strong>${reviewOptionsHtml(c,k,result)}<p class="fl-review-feedback" role="status">${result.correct?'Right. ':'Not quite. The stronger answer is marked. '}${esc(k.why)}</p>${result.correct?trackMomentHtml('recall',c.term):''}<p class="fl-review-when" data-fl-review-next-day>${after?`${esc(c.term)} comes back on day ${after.dueDay}, in ${after.interval} ${after.interval===1?'day':'days'}.`:''}${result.correct?'':' A miss brings it back sooner, with a different case.'}</p>${more?`<button type="button" class="fl-btn fl-review-next" data-fl-review-next>Next review (${more} ready)</button>`:'<p class="fl-review-when">That is everything due. More come back as days pass.</p>'}</section>`;
    }
    if(!queue.length){
      const soon=reviewSchedule()[0];if(!soon)return '';
      return `<section class="fl-review is-idle" data-fl-review-idle aria-label="Review"><span class="fl-evidence-kicker">REVIEW · NOTHING DUE</span><p>Next: ${esc(soon.title)} on day ${soon.dueDay}. Reviews space out as you get them right.</p></section>`;
    }
    const q=queue[0],c=concept(q.term);
    return `<section class="fl-review" data-fl-review="${esc(q.term)}" data-fl-review-case-id="${esc(q.case.id)}" aria-label="Review: ${esc(q.title)}"><span class="fl-evidence-kicker">REVIEW · OPTIONAL · ${queue.length} READY</span><span class="fl-review-concept">${esc(q.title)}</span><strong>${esc(q.case.prompt)}</strong>${reviewOptionsHtml(c,q.case,null)}<p class="fl-review-when">No timer and no penalty for waiting. Recalling it after a gap is what makes it stick.</p></section>`;
  }

  // L06 adaptive recommendation. Which concept the next ordinary incident should test.
  // A pure read: the player's evidence, how sure they were, review misses, their role
  // and how recently they applied it. The recommendation explains itself, and every
  // concept stays one tap away, including leaving it to chance.
  const PREREQ_NAMES=Object.freeze({'foundations.gradients':'gradients','training.learning-rate':'learning rate','distributed.parallelism-types':'parallelism types','evals.train-test-separation':'train/test separation','inference.kv-cache':'the KV cache','inference.batching':'batching','post-training.sft':'supervised fine-tuning','evals.slices':'eval slices','foundations.number-formats':'number formats','training.backprop':'backpropagation','foundations.attention':'attention'});
  const NEED=Object.freeze({none:[3,'You have not met it yet.'],exposure:[3,'You have only read about it.'],assisted:[4,'You have solved it only with help so far.'],independent:[2,'Once more on your own makes it solid.'],solid:[0,'Already solid.']});
  function recommendationFor(c){
    const s=live(),inc=incidents().find(i=>i.term===c.term);if(!inc)return null;
    const ev=evidenceFor(c.term),all=(Array.isArray(s.learningEvidence)?s.learningEvidence:[]).filter(e=>e&&e.concept===c.term);
    const apps=all.filter(e=>e.kind==='application'),lastApp=apps.at(-1),lastRecall=all.filter(e=>e.kind==='recall').at(-1);
    const day=Number(s.day)||1,reasons=[];let score=NEED[ev.level][0];reasons.push({w:NEED[ev.level][0],text:NEED[ev.level][1]});
    if(lastApp&&lastApp.confidence==='sure'&&!lastApp.correctHypothesis){score+=2;reasons.push({w:2,text:'Last time you were certain and the hypothesis missed.'})}
    else if(lastApp&&lastApp.confidence==='guess'&&lastApp.correctHypothesis){score+=1;reasons.push({w:1,text:'Last time you guessed and were right, so it is worth confirming.'})}
    if(lastRecall&&!lastRecall.correct){score+=1;reasons.push({w:1,text:'You missed its last review.'})}
    if(s.role&&s.role===inc.role){score+=1;reasons.push({w:1,text:`It is the ${inc.role} job you chose.`})}
    if(lastApp&&day-(Number(lastApp.day)||0)<=2){score-=2;reasons.push({w:-2,text:'You applied it in the last two days, so a gap first helps it stick.'})}
    const builds=c.prerequisites.map(p=>PREREQ_NAMES[p]).filter(Boolean);
    return {conceptId:c.id,term:c.term,title:c.title,domain:c.domain,incidentId:inc.id,role:inc.role,level:ev.level,levelLabel:ev.label,score,
      reasons:reasons.filter(r=>r.w>0||r.w<0).sort((a,b)=>b.w-a.w).map(r=>r.text),buildsOn:builds};
  }
  function recommendations(){return CONCEPTS.map(recommendationFor).filter(Boolean).map((r,i)=>({...r,order:i})).sort((a,b)=>b.score-a.score||a.order-b.order).map(({order,...r})=>r)}
  function focus(){const f=live().learningFocus;const c=f&&concept(f.term);return c&&incidents().some(i=>i.term===c.term)?{term:c.term,title:c.title,day:Number(f.day)||null}:null}
  function focusHtml(){
    const recs=recommendations();if(!recs.length)return '';
    const top=recs[0],f=focus(),chosen=f?recs.find(r=>r.term===f.term):null,shown=chosen||top;
    const why=shown.reasons.filter(x=>!/^Already solid/.test(x)).slice(0,2).join(' ');
    const head=chosen?`The next incident will test ${esc(chosen.title)}.`:`Recommended: ${esc(top.title)}.`;
    const opt=r=>`<button type="button" class="fl-focus-option${f?.term===r.term?' is-picked':''}" data-fl-focus-term="${esc(r.term)}" aria-pressed="${f?.term===r.term?'true':'false'}"><b>${esc(r.title)}</b><small>${esc(r.levelLabel)}${r.term===top.term?' · recommended':''}</small></button>`;
    return `<section class="fl-focus" data-fl-focus="${esc(f?.term||'')}" data-fl-focus-recommended="${esc(top.term)}" aria-label="Next incident focus"><span class="fl-evidence-kicker">NEXT INCIDENT · YOUR CHOICE</span><strong>${head}</strong>${why?`<p class="fl-focus-why"><b>Why</b> ${esc(why)}</p>`:''}${shown.buildsOn.length?`<p class="fl-focus-builds">Builds on ${esc(shown.buildsOn.join(' and '))}.</p>`:''}<div class="fl-focus-options" role="group" aria-label="Choose what the next incident tests">${recs.map(opt).join('')}<button type="button" class="fl-focus-option${f?'':' is-picked'}" data-fl-focus-term="" aria-pressed="${f?'false':'true'}"><b>Surprise me</b><small>Any incident your role can get</small></button></div><p class="fl-focus-note">Incidents still arrive when they arrive. A focus only picks which one, and it clears after that incident.</p></section>`;
  }

  // L08 engineering track: your title on a five-step ladder, met only by what you have
  // shown (concepts applied on your own, models shipped, reviews answered right). It is
  // replayed from the evidence ledger and the model history in day order, so it is a pure
  // read, the day each step was reached is exact, and hints, retries or time never count.
  const TRACK=Object.freeze([
    {id:'eng1',title:'Engineer I',need:{},real:'At a real lab you work incidents beside a teammate who checks your reasoning before anything changes.'},
    {id:'eng2',title:'Engineer II',need:{onOwn:2},real:'At a real lab you take routine incidents in one area on your own and ask for review on the risky ones.'},
    {id:'senior',title:'Senior Engineer',need:{onOwn:4,domains:3,models:1},real:'At a real lab you own an area: others ask for your call before they change a run in it.'},
    {id:'staff',title:'Staff Engineer',need:{onOwn:6,domains:4,solid:2,models:3,recalls:3},real:'At a real lab your debugging habits become the playbook other teams follow across areas.'},
    {id:'principal',title:'Principal Engineer',need:{onOwn:8,domains:5,solid:4,models:5,recalls:8},real:'At a real lab you decide what gets trained next and defend the tradeoffs to the whole company.'}
  ].map(Object.freeze));
  const TRACK_NEEDS=Object.freeze([['onOwn','Concepts applied on your own'],['domains','Areas among them'],['solid','Concepts applied on your own twice'],['models','Models shipped'],['recalls','Reviews answered right']]);
  let trackCauses=[];
  function careerTrack(){
    const s=live(),ev=Array.isArray(s.learningEvidence)?s.learningEvidence:[],models=Array.isArray(s.models)?s.models:[];
    const events=[];ev.forEach((e,i)=>{if(!e)return;const c=concept(e.concept);if(!c)return;
      if(e.kind==='application'&&e.independent)events.push({day:Number(e.day)||0,order:i,type:'own',term:c.term,domain:c.domain,ref:e});
      else if(e.kind==='recall'&&e.correct)events.push({day:Number(e.day)||0,order:i,type:'recall',ref:e})});
    models.forEach((m,i)=>{if(m)events.push({day:Number(m.day)||0,order:ev.length+i,type:'model',ref:m})});
    events.sort((a,b)=>a.day-b.day||a.order-b.order);
    const own=new Map(),have={onOwn:0,domains:0,solid:0,models:0,recalls:0},reached=[{id:'eng1',day:null}];
    const meets=t=>Object.entries(t.need).every(([k,v])=>have[k]>=v);
    for(const e of events){
      if(e.type==='own'){const n=(own.get(e.term)||0)+1;own.set(e.term,n);if(n===1)have.onOwn++;if(n===2)have.solid++;have.domains=new Set(CONCEPTS.filter(c=>own.has(c.term)).map(c=>c.domain)).size}
      else if(e.type==='model')have.models++;else have.recalls++;
      while(reached.length<TRACK.length&&meets(TRACK[reached.length]))reached.push({id:TRACK[reached.length].id,day:e.day||null,cause:e.ref});
    }
    const at=reached.length-1,cur=TRACK[at],next=TRACK[at+1]||null;
    trackCauses=reached;
    return {level:cur.id,title:cur.title,step:at,steps:TRACK.length,reachedDay:reached[at].day,real:cur.real,history:reached.map(r=>({id:r.id,day:r.day,title:TRACK.find(t=>t.id===r.id).title})),have:{...have},
      next:next?{level:next.id,title:next.title,real:next.real,needs:TRACK_NEEDS.filter(([k])=>next.need[k]).map(([k,label])=>({key:k,label,have:Math.min(have[k],next.need[k]),need:next.need[k],met:have[k]>=next.need[k]}))}:null};
  }
  // One line for Next up: your title and what the next step still needs, in plain words.
  const TRACK_LEFT=Object.freeze({onOwn:['concept applied on your own','concepts applied on your own'],domains:['more area among them','more areas among them'],solid:['concept applied on your own twice','concepts applied on your own twice'],models:['model shipped','models shipped'],recalls:['review answered right','reviews answered right']});
  function trackLine(){
    const t=careerTrack();if(!t.next)return null;
    const left=t.next.needs.filter(n=>!n.met).map(n=>{const k=n.need-n.have,w=TRACK_LEFT[n.key][k===1?0:1];return n.key==='domains'?`${k} ${w}`:`${k} more ${w}`});
    const list=left.length<2?left.join(''):`${left.slice(0,-1).join(', ')} and ${left.at(-1)}`;
    return {level:t.level,title:t.title,next:t.next.title,left,text:`Next: ${t.next.title} needs ${list}.`};
  }
  function careerTrackHtml(){
    const t=careerTrack(),pips=TRACK.map((x,i)=>`<i class="${i<=t.step?'on':''}"></i>`).join('');
    return `<section class="fl-track" data-fl-track data-fl-track-level="${esc(t.level)}" aria-label="Your engineering track"><span class="fl-evidence-kicker">YOUR TRACK · STEP ${t.step+1} OF ${t.steps}</span>`+
      `<strong data-fl-track-title>${esc(t.title)}</strong>${t.reachedDay?`<span class="fl-track-when">Reached on day ${t.reachedDay}</span>`:''}`+
      `<div class="fl-ladder fl-track-ladder" role="img" aria-label="Step ${t.step+1} of ${t.steps}">${pips}</div><p class="fl-track-real">${esc(t.real)}</p>`+
      (t.next?`<div class="fl-track-next" data-fl-track-next="${esc(t.next.level)}"><b>Next: ${esc(t.next.title)}</b><ul>${t.next.needs.map(n=>`<li class="${n.met?'is-met':''}" data-fl-track-need="${esc(n.key)}"><span>${esc(n.label)}</span><b>${n.have} of ${n.need}</b></li>`).join('')}</ul></div>`
        :'<p class="fl-track-next" data-fl-track-top>Top of the track. Reviews keep it fresh.</p>')+
      `<p class="fl-track-note">Only what you have shown counts: concepts applied on your own, models shipped and reviews answered right. Hints, retries and time spent never count, and nothing here can go down.</p></section>`;
  }

  // The moment a step is reached, shown where it happened: the incident debrief, the
  // review answer, the Code Lab fix or the last run. 'concept' and 'recall' look at the
  // latest entry of that kind for the term, 'model' at the last model shipped.
  function trackMomentHtml(kind,term){
    const s=live(),ev=Array.isArray(s.learningEvidence)?s.learningEvidence:[],c=term?concept(term):null;
    const ref=kind==='model'?(Array.isArray(s.models)?s.models.at(-1):null):c?[...ev].reverse().find(e=>e&&e.concept===c.term&&e.kind===(kind==='recall'?'recall':'application')):null;
    if(!ref)return '';const t=careerTrack(),hit=trackCauses.findIndex(r=>r.cause===ref);if(hit<1)return '';
    const step=TRACK[hit],next=TRACK[hit+1];
    return `<section class="fl-track-moment" data-fl-track-moment="${esc(step.id)}" role="status"><span class="fl-evidence-kicker">NEW ON YOUR TRACK · STEP ${hit+1} OF ${TRACK.length}</span><strong>You are now ${/^[AEIOU]/.test(step.title)?'an':'a'} ${esc(step.title)}</strong><p>${esc(step.real)}</p><p class="fl-track-moment-next">${next?`Next is ${esc(next.title)}. Learn shows what it needs.`:'That is the top of the track.'}</p></section>`;
  }

  // Your concepts: every concept on one page with what you have shown, when its
  // review comes back, how sure you have been against how right, and a way to
  // study it or make it the next incident. A pure read over the evidence ledger.
  const LADDER=Object.freeze(['none','exposure','assisted','independent','solid']);
  function masteryMap(){
    const s=live(),recs=recommendations(),top=recs[0]?.term||null,f=focus(),sched=reviewSchedule(),cal=calibration();
    const concepts=CONCEPTS.map(c=>{const ev=evidenceFor(c.term),r=sched.find(x=>x.term===c.term),rec=recs.find(x=>x.term===c.term);
      return {conceptId:c.id,term:c.term,title:c.title,domain:c.domain,level:ev.level,levelLabel:ev.label,step:LADDER.indexOf(ev.level),independent:ev.independent,assisted:ev.assisted,next:ev.next,
        review:r?{due:r.due,inDays:r.inDays,interval:r.interval,streak:r.streak}:null,recommended:c.term===top,focused:f?.term===c.term,focusable:!!rec,buildsOn:rec?.buildsOn||[]}});
    return {day:Number(s.day)||1,total:concepts.length,onOwn:concepts.filter(c=>c.independent>0).length,solid:concepts.filter(c=>c.level==='solid').length,
      reviewsDue:sched.filter(r=>r.due).length,track:careerTrack(),focus:f?.term||null,recommended:top,calibration:cal,calibrationNote:calibrationNote(cal),concepts};
  }
  function mapReviewLine(c){
    if(!c.review)return concept(c.term)?.practice==='code-lab'?'Joins your reviews once you fix it in Code Lab.':'Joins your reviews once you apply it in an incident.';
    if(c.review.due)return 'Review ready now in Run Monitor.';
    return `Next review in ${c.review.inDays} day${c.review.inDays===1?'':'s'}${c.review.streak?`, after ${c.review.streak} right in a row`:''}.`;
  }
  function masteryMapHtml(){
    const m=masteryMap(),said=m.calibration.filter(x=>x.said);
    const pips=c=>LADDER.slice(1).map((l,i)=>`<i class="${c.step>i?'on':''}"></i>`).join('');
    const card=c=>{const co=concept(c.term),counts=c.independent+c.assisted;
      return `<li class="fl-map-card is-${esc(c.level)}" data-fl-map-concept="${esc(c.term)}" data-fl-level="${esc(c.level)}"><header><span>${esc(c.domain)}</span><strong>${esc(c.title)}</strong>${c.recommended?'<em>Recommended next</em>':''}</header>`+
        `<div class="fl-ladder" role="img" aria-label="${esc(c.levelLabel)}: step ${c.step} of 4">${pips(c)}</div>`+
        `<p class="fl-map-level"><b>${esc(c.levelLabel)}</b>${counts?` · ${c.independent} on your own, ${c.assisted} with help`:''}</p>`+
        `<p class="fl-map-when" data-fl-map-due="${c.review?.due?'true':'false'}">${esc(mapReviewLine(c))}</p>`+
        `<p class="fl-map-next"><b>Next</b> ${esc(c.next)}</p>`+
        (c.buildsOn.length?`<p class="fl-map-builds">Builds on ${esc(c.buildsOn.join(' and '))}.</p>`:'')+
        `<details class="fl-map-study" data-fl-map-study="${esc(c.term)}"><summary>Study it</summary>${conceptHtml(co,{open:true})}</details>`+
        (concept(c.term)?.practice==='code-lab'?`<button type="button" class="fl-map-practice" data-k-app="code-lab" data-fl-map-practice="${esc(c.term)}">Open Code Lab</button>`:'')+(c.focusable?`<button type="button" class="fl-map-focus" data-fl-map-focus="${esc(c.term)}" aria-pressed="${c.focused?'true':'false'}">${c.focused?'The next incident will test this':'Make it the next incident'}</button>`:'')+`</li>`};
    return `<section class="fl-map" data-fl-map data-fl-map-focus-term="${esc(m.focus||'')}" aria-label="Your concepts">`+careerTrackHtml()+
      `<div class="fl-map-summary"><div><b>${m.onOwn} of ${m.total}</b><span>applied on your own</span></div><div><b>${m.solid}</b><span>solid</span></div><div><b>${m.reviewsDue}</b><span>review${m.reviewsDue===1?'':'s'} ready</span></div></div>`+
      (m.reviewsDue?`<div class="fl-map-due"><p>${m.reviewsDue===1?'One review is':`${m.reviewsDue} reviews are`} ready. No timer and no penalty for waiting.</p><button type="button" class="fl-map-review" data-fl-map-review>Open the review</button></div>`:'')+
      (said.length?`<div class="fl-map-cal" data-fl-map-cal><span class="fl-evidence-kicker">HOW SURE AGAINST HOW RIGHT</span><ul>${said.map(x=>`<li><b>${esc(x.label)}</b> right ${x.right} of ${x.said}</li>`).join('')}</ul>${m.calibrationNote?`<p>${esc(m.calibrationNote)}</p>`:''}</div>`:'')+
      `<ol class="fl-map-list">${m.concepts.map(card).join('')}</ol>`+
      `<p class="fl-map-note">Levels come from incidents you resolve and Code Lab bugs you fix: right hypothesis (or line), no hints and no rejected actions counts as on your own. Each Code Lab bug counts once. Reviews never lower a level.</p></section>`;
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
    const n=nextUp();if(!n)return '';let tl=null;
    return `<section class="fl-next is-${esc(n.tone)}" data-fl-next="${esc(n.kind)}" aria-label="Next up"><span class="fl-next-kicker">NEXT UP · ${esc(n.kicker)}</span><strong>${esc(n.title)}</strong><p>${esc(n.body)}</p>${n.why?`<p class="fl-next-why"><b>Why now</b> ${esc(n.why)}</p>`:''}${n.conceptTitle?`<p class="fl-next-concept">Concept: ${esc(n.conceptTitle)}</p>`:''}${(n.kind==='run'||n.kind==='experiment')&&reviewQueue().length?`<p class="fl-next-review" data-fl-next-review>Optional: ${reviewQueue().length===1?'1 concept is':`${reviewQueue().length} concepts are`} ready for a quick review in Run Monitor.</p>`:''}${(n.kind==='run'||n.kind==='experiment')&&(tl=trackLine())?`<p class="fl-next-track" data-fl-next-track="${esc(tl.level)}"><b>${esc(tl.title)}</b> · ${esc(tl.text)}</p>`:''}<button type="button" class="fl-next-cta" data-fl-next-open>${esc(n.cta)} →</button></section>`;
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
  g.frontierReviewSchedule=reviewSchedule;
  g.frontierReviewQueue=reviewQueue;
  g.frontierReviewGrade=reviewGrade;
  g.frontierReviewHtml=reviewHtml;
  g.frontierRecommendations=recommendations;
  g.frontierLearningFocus=focus;
  g.frontierFocusHtml=focusHtml;
  g.frontierCareerTrack=careerTrack;
  g.frontierCareerTrackHtml=careerTrackHtml;
  g.frontierTrackMomentHtml=trackMomentHtml;
  g.frontierTrackLine=trackLine;
  g.frontierMasteryMap=masteryMap;
  g.frontierMasteryMapHtml=masteryMapHtml;
  g.frontierNextUp=nextUp;
  g.frontierNextUpHtml=nextUpHtml;
  g.frontierNextUpOpen=openNextUp;
})();
