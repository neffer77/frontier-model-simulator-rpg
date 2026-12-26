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
  const LIB=g.FRONTIER_CONCEPT_LIBRARY||{c:{},r:{}};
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
    LIB.c.AMP,
    LIB.c.MEM,
    LIB.c.MASK,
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
    LIB.c.ACCUM,
    LIB.c.EVAL,
    LIB.c.SHIFT,
    LIB.c.SCHED,
    LIB.c.PAD,
    LIB.c.SCALE,
    LIB.c.KVPOS,
    LIB.c.SAMPLE,
    LIB.c.CLIP,
    LIB.c.DECAY,
    LIB.c.SHUF,
    LIB.c.ZERO,
    LIB.c.LEAK,
    LIB.c.RESUME,
    LIB.c.PADSIDE,
    LIB.c.RANK0,
    LIB.c.VOCAB,
    LIB.c.LOGITS,
    LIB.c.FDROP,
    LIB.c.SDPAMASK,
    LIB.c.AMPCLIP,
    LIB.c.CUDATIME,
    LIB.c.MAPLOC,
    LIB.c.NOGRAD,
    LIB.c.HEADS,
    LIB.c.BFSUM,
    LIB.c.CONTIG,
    LIB.c.INPLACE,
    LIB.c.GRADAVG,
    LIB.c.SOFTDIM,
    LIB.c.TIE,
    LIB.c.ARGMAX,
    LIB.c.SHARD,
    LIB.c.SFTMASK,
    LIB.c.GREEDY,
    LIB.c.EOS,
    LIB.c.KLPEN,
    LIB.c.PPL,
    LIB.c.LNORM,
    LIB.c.RESID,
    LIB.c.POSEMB,
    LIB.c.TOPP,
    LIB.c.MEANPOOL,
    LIB.c.DPOLOSS,
    LIB.c.GQA,
    LIB.c.RMSNORM,
    LIB.c.SWIGLU,
    LIB.c.TEMP,
    LIB.c.PPOCLIP,
    LIB.c.KDTEMP,
    LIB.c.ROPE,
    LIB.c.TOPK,
    LIB.c.BTLOSS,
    LIB.c.REPPEN,
    LIB.c.INITSTD,
    LIB.c.ADAMV,
    LIB.c.LORA,
    LIB.c.SMAX,
    LIB.c.KVCAT,
    LIB.c.INT8,
    LIB.c.NCE,
    LIB.c.GRPOADV,
    LIB.c.DROPSCALE,
    LIB.c.SMOOTH,
    LIB.c.COSINE,
    LIB.c.BEAMLEN,
    LIB.c.PACK,
    LIB.c.MIX,
    LIB.c.PASSK,
    LIB.c.ADAMBIAS,
    LIB.c.SPECDEC,
    LIB.c.QFILTER,
    LIB.c.GBATCH,
    LIB.c.BESTOFN,
    LIB.c.EVALSE,
    LIB.c.EMA,
    LIB.c.LRSCALE,
    LIB.c.GAE,
    LIB.c.ZLOSS,
    LIB.c.SOFTCAP,
    LIB.c.ECE,
    LIB.c.BLEUBP,
    LIB.c.AUXLB,
    LIB.c.TPSPLIT,
    LIB.c.RLOO,
    LIB.c.ADAMW,
    LIB.c.FLOPS,
    LIB.c.CHINOPT,
    LIB.c.MFU,
    LIB.c.PIPEBUB,
    LIB.c.ZERO3,
    LIB.c.MAJVOTE,
    LIB.c.GNORM,
    LIB.c.KVMEM,
    LIB.c.ROOFLINE,
    LIB.c.ONLINESM,
    LIB.c.SWA,
    LIB.c.BPB,
    LIB.c.MOECAP,
    LIB.c.KLEST,
    LIB.c.WARMUP,
    LIB.c.TOKMEAN,
    LIB.c.ELO,
    LIB.c.RECALLK,
    LIB.c.MRR,
    LIB.c.GUMBEL,
    LIB.c.LOGSM,
    LIB.c.JACCARD,
    LIB.c.POSINTERP,
    LIB.c.WORKERSEED,
    LIB.c.EXACTMATCH,
    LIB.c.TOKF1,
    LIB.c.COSSIM,
    LIB.c.DOUBLEBOS,
    LIB.c.MINP,
    LIB.c.NDCG,
    LIB.c.ATTNSINK,
    LIB.c.MUP,
    LIB.c.NGRAMLAP,
    LIB.c.ADVDETACH,
    LIB.c.WINRATE,
    LIB.c.LSCALE,
    LIB.c.FILLMIN,
    LIB.c.ALIBI,
    LIB.c.RINGAR,
    LIB.c.BOOTSTRAP,
    LIB.c.KLCTRL,
    LIB.c.NOSYNC,
    LIB.c.PARAMS,
    LIB.c.ENTROPY,
    LIB.c.BRIER,
    LIB.c.KAPPA,
    LIB.c.REWNORM,
    LIB.c.CTXFIT,
    LIB.c.GELU,
    LIB.c.GNS,
    LIB.c.LION,
    LIB.c.AMDAHL,
    LIB.c.LANGSAMP,
    LIB.c.POWER,
    LIB.c.WSD,
    LIB.c.ORPO,
    LIB.c.MINHASH,
    LIB.c.RECOMP,
    LIB.c.BUSBW,
    LIB.c.SPEARMAN,
    LIB.c.SIMPO,
    LIB.c.BPE,
    LIB.c.NODECAY,
    LIB.c.IPO,
    LIB.c.FFNRATIO,
    LIB.c.GLOBALRANK,
    LIB.c.MACROAVG,
    LIB.c.EARLYSTOP,
    LIB.c.MCNORM,
    LIB.c.ROPEFREQ,
    LIB.c.ADAMMEM,
    LIB.c.ROUTERNORM,
    LIB.c.NGRAMBLOCK,
    LIB.c.PRECISION,
    LIB.c.QKNORM,
    LIB.c.LOGRATIO,
    LIB.c.KVRING,
    LIB.c.SAMPLERLEN,
    LIB.c.GROUPQUANT,
    LIB.c.CLIPSYM,
    LIB.c.DOCMASK,
    LIB.c.CLIPACCUM,
    LIB.c.EMBSCALE,
    LIB.c.CLASSWEIGHT,
    LIB.c.CKPTAVG,
    LIB.c.PREFIXHASH,
    LIB.c.PADPOS,
    LIB.c.EXACTDEDUP,
    LIB.c.GENPROMPT,
    LIB.c.VOCABPAD,
    LIB.c.AUROC,
    LIB.c.PACKPOS,
    LIB.c.VCLIP,
    LIB.c.SQRTLR,
    LIB.c.MULTILABEL,
    LIB.c.WER,
    LIB.c.LOGSUM,
    LIB.c.SCHEDACCUM,
    LIB.c.FOCAL,
    LIB.c.FP32MASTER,
    LIB.c.PAGEDBLOCKS,
    LIB.c.TPROW,
    LIB.c.SPLITLEAK,
    LIB.c.RMLAST,
    LIB.c.FBETA,
    LIB.c.LLRD,
    LIB.c.PAIREDSE,
    LIB.c.BATCHSTOP,
    LIB.c.PPLSTRIDE,
    LIB.c.TEMPTOPP,
    LIB.c.ROPEV,
    LIB.c.EVALDUP,
    LIB.c.WARMUPACCUM,
    LIB.c.ANSWEREXTRACT,
    LIB.c.TRUNCSIDE,
    LIB.c.STOPSTRING,
    LIB.c.MIXTOKENS,
    LIB.c.DPOREF,
    LIB.c.LOSSLOG,
    LIB.c.DROPKEEP,
    LIB.c.RESIDINIT,
    LIB.c.FINALNORM,
    LIB.c.EOTMASK,
    LIB.c.TPBIAS,
    LIB.c.FEWSHOTLEAK,
    LIB.c.JUDGEORDER,
    LIB.c.ADAMBETAS,
    LIB.c.GRADNORMLOG,
    LIB.c.LORAINIT,
    LIB.c.ALLGATHERDIM,
    LIB.c.INITBCAST,
    LIB.c.PPLBASE,
    LIB.c.MASKAFTERSM,
    LIB.c.BATCHMEAN,
    LIB.c.THRESHTEST,
    LIB.c.DOUBLEDECAY,
    LIB.c.DDPPREFIX,
    LIB.c.MASKDIAG,
    LIB.c.RANK0COLLECTIVE,
    LIB.c.ADVMASKPAD,
    LIB.c.CLIPVALUE,
    LIB.c.MCLETTER,
    LIB.c.BESTSEED,
    LIB.c.OLDLOGP,
    LIB.c.REFDROPOUT,
    LIB.c.POSOFF,
    LIB.c.SAVEBARRIER,
    LIB.c.PPLMEAN,
    LIB.c.RANKMEAN,
    LIB.c.FFNACT,
    LIB.c.ATTNDROP,
    LIB.c.SCHEDRESUME,
    LIB.c.GRPOLEN,
    LIB.c.NANSKIP,
    LIB.c.LOSSEMA,
    LIB.c.SEEDORDER,
    LIB.c.ROUTERNOISE,
    LIB.c.ZEROINIT,
    LIB.c.PAIRSHUFFLE,
    LIB.c.TIMEOUTPASS,
    LIB.c.NCCLDEVICE,
    LIB.c.DOUBLEMEAN,
    LIB.c.FP32LOGITS,
    LIB.c.GROUPRESHAPE,
    LIB.c.EVALSPLIT,
    LIB.c.MAXNEWTOK,
    LIB.c.FSDPOPTIM,
    LIB.c.UNEVENSHARD,
    LIB.c.OPTIMEPOCH,
    LIB.c.BESTCKPT,
    LIB.c.RESIDDROP,
    LIB.c.ROUTERDETACH,
    LIB.c.VTARGET,
    LIB.c.SKIPDENOM,
    LIB.c.BCASTSRC,
    LIB.c.VALLOADER,
    LIB.c.FREEZESCOPE,
    LIB.c.ATTNVALUES,
    LIB.c.PADMASKAXIS,
    LIB.c.PREFTIES,
    LIB.c.PASSKGREEDY,
    LIB.c.UNUSEDPARAMS,
    LIB.c.SEEDSTEP,
    LIB.c.ACCUMZERO,
    LIB.c.ROPEQK,
    LIB.c.KTRANSPOSE,
    LIB.c.RFTFILTER,
    LIB.c.FEWSHOTPOS,
    LIB.c.REDUCEDST,
    LIB.c.SCHEDORDER,
    LIB.c.LATEPARAMS,
    LIB.c.MTPSHIFT,
    LIB.c.GREEDYROLL,
    LIB.c.ASYNCWAIT,
    LIB.c.CLUSTERSE,
    LIB.c.SETDEVICE,
    LIB.c.SCALERSTEP,
    LIB.c.ACCUMREM,
    LIB.c.HEADSCALE,
    LIB.c.KLSELF,
    LIB.c.ALIASGATHER,
    LIB.c.FSDPCLIP,
    LIB.c.MANYCOMP,
    LIB.c.SYNCBN,
    LIB.c.COSEND,
    LIB.c.SEQLOGP,
    LIB.c.ROUGETOK,
    LIB.c.STEPWORLD,
    LIB.c.SHUFBUF,
    LIB.c.ROLLTEMP,
    LIB.c.EVALGRAD,
    LIB.c.GENSPENT,
    LIB.c.CKPTLORA,
    LIB.c.NODESHARD,
    LIB.c.LOCALRANK,
    LIB.c.SCALEAVG,
    LIB.c.MISSINGEOS,
    LIB.c.RECOMPILE,
    LIB.c.DOUBLESHIFT,
    LIB.c.KLARGS,
    LIB.c.ZEROSAVE,
    LIB.c.DDPDIV,
    LIB.c.SELFMATCH,
    LIB.c.LASTBATCH,
    LIB.c.SAVEMODEL,
    LIB.c.LNEPS,
    LIB.c.ROLLDROP,
    LIB.c.SYNCBNORDER,
    LIB.c.EVALSMOOTH,
    LIB.c.LAMBDALR,
    LIB.c.SETEPOCHRANK,
    LIB.c.TWOBACK,
    LIB.c.COMPILEDKEYS,
    LIB.c.RECOMPUTERNG,
    LIB.c.PADEOS,
    LIB.c.WORLDSIZE,
    LIB.c.PERTEST,
    LIB.c.NONEVOTE,
    LIB.c.NONEGRADS,
    LIB.c.BACKTOTRAIN,
    LIB.c.CTXLEN,
    LIB.c.DPOBETA,
    LIB.c.BYPASSDDP,
    LIB.c.SHUFGOLD,
    LIB.c.SELFPAIRS,
    LIB.c.NANCOMPARE,
    LIB.c.SECONDOPT,
    LIB.c.LORAMERGE,
    LIB.c.MAXLENGTH,
    LIB.c.ALWAYSNOSYNC,
    LIB.c.SUBSETSEED,
    LIB.c.FEWSAMPLES,
    LIB.c.LASTTOKEN,
    LIB.c.DATARESUME,
    LIB.c.ZEROLATE,
    LIB.c.AMPFLAG,
    LIB.c.BESTPERPROMPT,
    LIB.c.PREDIVIDE,
    LIB.c.CUTOFF,
    LIB.c.NORMINIT,
    LIB.c.CHUNKOFF,
    LIB.c.SCALEDLOG,
    LIB.c.TIECOUNT,
    LIB.c.PASTEOS,
    LIB.c.NCCLTO,
    LIB.c.TYPECMP,
    LIB.c.DOUBLESTEP,
    LIB.c.CLAMPEDLOSS,
    LIB.c.WSCOLLAPSE,
    LIB.c.PROMPTFREE,
    LIB.c.SHAREDLOG,
    LIB.c.INDEXBASE,
    LIB.c.NAMEDJUDGE,
    LIB.c.MASKEDMEAN,
    LIB.c.PADIDX,
    LIB.c.RETAINGRAPH,
    LIB.c.SPLITHALVES,
    LIB.c.KLTARGET,
    LIB.c.SAMPLERSEED,
    LIB.c.PRECISIONK,
    LIB.c.LRATTR,
    LIB.c.REENTRANT,
    LIB.c.LOWERCASE,
    LIB.c.KLSIGN,
    LIB.c.DLBARRIER,
    LIB.c.DUPHITS,
    LIB.c.SCOREPARSE,
    LIB.c.STEPZERO,
    LIB.c.ACCUMBOUND,
    LIB.c.DOUBLESCALE,
    LIB.c.FORMATREWARD,
    LIB.c.SEEDGROUP,
    LIB.c.COLLORDER,
    LIB.c.SHAREDIDS,
    LIB.c.DETACHEDAUX,
    LIB.c.TOKENCOUNT,
    LIB.c.PREPACKTRUNC,
    LIB.c.BETASCOPE,
    LIB.c.INTAVG,
    LIB.c.ANYGOLD,
    LIB.c.EVALHEAD,
    LIB.c.LABELLAYOUT,
    LIB.c.ADDITIVEMASK,
    LIB.c.VALUEZERO,
    LIB.c.REFCACHE,
    LIB.c.RANK0STEP,
    LIB.c.MISALIGNED,
    LIB.c.EVALDEN,
    LIB.c.TOTALSTEPS,
    LIB.c.SPECIALTEXT,
    LIB.c.DETRATIO,
    LIB.c.LATEADAPTER,
    LIB.c.RANK0RESUME,
    LIB.c.CORPUSBLEU,
    LIB.c.MINUSSIGN,
    LIB.c.COMPOUNDLR,
    LIB.c.PLATEAULR,
    LIB.c.MLMSPECIAL,
    LIB.c.MULTITURN,
    LIB.c.REDUCEOP,
    LIB.c.VOTENORM,
    LIB.c.STALECACHE,
    LIB.c.EMABUFFERS,
    LIB.c.REINITLOAD,
    LIB.c.TOKENSHUFFLE,
    LIB.c.GROUPONE,
    LIB.c.VOCABSHARD,
    LIB.c.AUCTHRESH,
    LIB.c.ZEROPOINT,
    LIB.c.SCALERRESUME,
    LIB.c.LENSORT,
    LIB.c.SPLITDEDUP,
    LIB.c.VALUEMASK,
    LIB.c.MASTERADDR,
    LIB.c.JUDGETEMP,
    LIB.c.LASTLOGITS,
    LIB.c.WARMUPLEN,
    LIB.c.CHARCOUNT,
    LIB.c.KLPROMPT,
    LIB.c.FLOATREDUCE,
    LIB.c.FLOATEQ,
    LIB.c.SPECRESID,
    LIB.c.DEDUPTHRESH,
    LIB.c.BCELOGITS,
    LIB.c.POSMOD,
    LIB.c.RMOPTIM,
    LIB.c.A2ASPLIT,
    LIB.c.GOLDFIRST,
    LIB.c.NIBBLE,
    LIB.c.ZIPTRUNC,
    LIB.c.ARGMAXLOSS,
    LIB.c.EPOCHCOUNT,
    LIB.c.CUTOFFEOS,
    LIB.c.RSOUTSIZE,
    LIB.c.ONESIDENORM,
    LIB.c.TOKDECODE,
    LIB.c.TOKSAMPLE,
    LIB.c.WHERENAN,
    LIB.c.PARTROT,
    LIB.c.PRMAGG,
    LIB.c.FP16REDUCE,
    LIB.c.EMPTYCAT,
    LIB.c.BLOCKLEAK,
    LIB.c.SEEDSPLIT,
    LIB.c.DECAYSTEP,
    LIB.c.MOEFLOPS,
    LIB.c.RMMARGIN,
    LIB.c.SENDDEADLOCK,
    LIB.c.NUMCOMMAS,
    LIB.c.RANKSAMPLE,
    LIB.c.SALTEDHASH,
    LIB.c.DOUBLESMOOTH,
    LIB.c.TIEDCOUNT,
    LIB.c.TOPPLOGP,
    LIB.c.LOCALEXPERT,
    LIB.c.SUBMATCH,
    LIB.c.BIASORDER,
    LIB.c.DROPCOPIES,
    LIB.c.ADAMEPS,
    LIB.c.CUSEQLENS,
    LIB.c.KTOSIGN,
    LIB.c.DPGROUP,
    LIB.c.WILSONCI,
    LIB.c.BEAMINIT,
    LIB.c.HTMLENTITY,
    LIB.c.HEINIT,
    LIB.c.MINLRRATIO,
    LIB.c.CDPO,
    LIB.c.TPCOMMS,
    LIB.c.PASSHATK,
    LIB.c.DECODETPS,
    LIB.c.RESERVOIR,
    LIB.c.WDLR,
    LIB.c.ATTNFLOPS,
    LIB.c.NEFTUNE,
    LIB.c.CPZIGZAG,
    LIB.c.MAPDENOM,
    LIB.c.SPECBONUS,
    LIB.c.SHARDREM,
    LIB.c.EMAINIT,
    LIB.c.SPIKECHECK,
    LIB.c.SYNCWEIGHTS,
    LIB.c.TPDROPSEED,
    LIB.c.FUNCCORRECT,
    LIB.c.TYPICAL,
    LIB.c.MINHASHSEED,
    LIB.c.TRAINABLE,
    LIB.c.MASKSHIFT,
    LIB.c.ADVBROADCAST,
    LIB.c.ONEFONEB,
    LIB.c.PARSEFAIL,
    LIB.c.CACHEADAPTER,
    LIB.c.DEDUPORDER,
    LIB.c.BNMOMENTUM,
    LIB.c.ROPEFP32,
    LIB.c.REFTOKENS,
    LIB.c.ERRFEEDBACK,
    LIB.c.ZCRIT,
    LIB.c.MULTIEOS,
    LIB.c.MOJIBAKE,
    LIB.c.MUONNORM,
    LIB.c.FIMORDER,
    LIB.c.TOOLMASK,
    LIB.c.RINGMERGE,
    LIB.c.BESSEL,
    LIB.c.GRAMMARMASK,
    LIB.c.NFKC,
    LIB.c.SAMRESTORE,
    LIB.c.PREFIXLM,
    LIB.c.TASKVEC,
    LIB.c.DILOCO,
    LIB.c.MCNEMAR,
    LIB.c.FP8SCALE,
    LIB.c.GOPHERLEN,
    LIB.c.LOOKAHEAD,
    LIB.c.PARALLELBLOCK,
    LIB.c.CAIREVISE,
    LIB.c.GROUPARG,
    LIB.c.PERMPVAL,
    LIB.c.PERCHANNEL,
    LIB.c.PPLFILTER,
    LIB.c.SCHEDFREE,
    LIB.c.AUXFREE,
    LIB.c.PERPROMPT,
    LIB.c.ASYNCSNAP,
    LIB.c.HOLM,
    LIB.c.LRUEVICT,
    LIB.c.CJKCOUNT,
    LIB.c.SWABN,
    LIB.c.WORKERSHARD,
    LIB.c.QLORAMERGE,
    LIB.c.HSDPMESH,
    LIB.c.MACROF1,
    LIB.c.NTKSCALE,
    LIB.c.MINHASHBANDS,
    LIB.c.LAMBTRUST,
    LIB.c.REWARM,
    LIB.c.CLIPHIGHER,
    LIB.c.ELASTICACCUM,
    LIB.c.MCC,
    LIB.c.PRESENCEPEN,
    LIB.c.DUPLINES,
    LIB.c.ADAFACTOR,
    LIB.c.DOREMI,
    LIB.c.DRGRPO,
    LIB.c.INTERBUBBLE,
    LIB.c.BALACC,
    LIB.c.CFGTEXT,
    LIB.c.TERMPUNCT,
    LIB.c.AGC,
    LIB.c.SEQWARM,
    LIB.c.BONKL,
    LIB.c.STRAGGLER,
    LIB.c.BHFDR,
    LIB.c.EPSSAMPLE,
    LIB.c.STOPWORDS,
    LIB.c.NESTEROV,
    LIB.c.REPEATDATA,
    LIB.c.RMENSEMBLE,
    LIB.c.ACTMEM,
    LIB.c.KENDALL,
    LIB.c.CONTRASTSEARCH,
    LIB.c.BLOOMFP,
    LIB.c.STOCHDEPTH,
    LIB.c.FERTILITY,
    LIB.c.RPONLL,
    LIB.c.ALLGATHER,
    LIB.c.MICROF1,
    LIB.c.ETASAMPLE,
    LIB.c.DOMAINBLOCK,
    LIB.c.SHRINKPERT,
    LIB.c.DIGITSPLIT,
    LIB.c.SLICHINGE,
    LIB.c.ZERO2MEM,
    LIB.c.COHENSD,
    LIB.c.MLACACHE,
    LIB.c.ELLIPSISRULE,
    LIB.c.EMAHALF,
    LIB.c.SQRTCOOL,
    LIB.c.RFTDEDUP,
    LIB.c.PPCOMM,
    LIB.c.UNPAIREDSE,
    LIB.c.SMOOTHQ,
    LIB.c.ALPHAWORDS,
    LIB.c.DDP,
  ].filter(Boolean).map(Object.freeze));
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
    AMP:LIB.r.AMP,
    MEM:LIB.r.MEM,
    MASK:LIB.r.MASK,
    DDP:LIB.r.DDP,
    ACCUM:LIB.r.ACCUM,
    EVAL:LIB.r.EVAL,
    SHIFT:LIB.r.SHIFT,
    SCHED:LIB.r.SCHED,
    PAD:LIB.r.PAD,
    SCALE:LIB.r.SCALE,
    KVPOS:LIB.r.KVPOS,
    SAMPLE:LIB.r.SAMPLE,
    CLIP:LIB.r.CLIP,
    DECAY:LIB.r.DECAY,
    SHUF:LIB.r.SHUF,
    ZERO:LIB.r.ZERO,
    LEAK:LIB.r.LEAK,
    RESUME:LIB.r.RESUME,
    PADSIDE:LIB.r.PADSIDE,
    RANK0:LIB.r.RANK0,
    VOCAB:LIB.r.VOCAB,
    LOGITS:LIB.r.LOGITS,
    FDROP:LIB.r.FDROP,
    SDPAMASK:LIB.r.SDPAMASK,
    AMPCLIP:LIB.r.AMPCLIP,
    CUDATIME:LIB.r.CUDATIME,
    MAPLOC:LIB.r.MAPLOC,
    NOGRAD:LIB.r.NOGRAD,
    HEADS:LIB.r.HEADS,
    BFSUM:LIB.r.BFSUM,
    CONTIG:LIB.r.CONTIG,
    INPLACE:LIB.r.INPLACE,
    GRADAVG:LIB.r.GRADAVG,
    SOFTDIM:LIB.r.SOFTDIM,
    TIE:LIB.r.TIE,
    ARGMAX:LIB.r.ARGMAX,
    SHARD:LIB.r.SHARD,
    SFTMASK:LIB.r.SFTMASK,
    GREEDY:LIB.r.GREEDY,
    EOS:LIB.r.EOS,
    KLPEN:LIB.r.KLPEN,
    PPL:LIB.r.PPL,
    LNORM:LIB.r.LNORM,
    RESID:LIB.r.RESID,
    POSEMB:LIB.r.POSEMB,
    TOPP:LIB.r.TOPP,
    MEANPOOL:LIB.r.MEANPOOL,
    DPOLOSS:LIB.r.DPOLOSS,
    GQA:LIB.r.GQA,
    RMSNORM:LIB.r.RMSNORM,
    SWIGLU:LIB.r.SWIGLU,
    TEMP:LIB.r.TEMP,
    PPOCLIP:LIB.r.PPOCLIP,
    KDTEMP:LIB.r.KDTEMP,
    ROPE:LIB.r.ROPE,
    TOPK:LIB.r.TOPK,
    BTLOSS:LIB.r.BTLOSS,
    REPPEN:LIB.r.REPPEN,
    INITSTD:LIB.r.INITSTD,
    ADAMV:LIB.r.ADAMV,
    LORA:LIB.r.LORA,
    SMAX:LIB.r.SMAX,
    KVCAT:LIB.r.KVCAT,
    INT8:LIB.r.INT8,
    NCE:LIB.r.NCE,
    GRPOADV:LIB.r.GRPOADV,
    DROPSCALE:LIB.r.DROPSCALE,
    SMOOTH:LIB.r.SMOOTH,
    COSINE:LIB.r.COSINE,
    BEAMLEN:LIB.r.BEAMLEN,
    PACK:LIB.r.PACK,
    MIX:LIB.r.MIX,
    PASSK:LIB.r.PASSK,
    ADAMBIAS:LIB.r.ADAMBIAS,
    SPECDEC:LIB.r.SPECDEC,
    QFILTER:LIB.r.QFILTER,
    GBATCH:LIB.r.GBATCH,
    BESTOFN:LIB.r.BESTOFN,
    EVALSE:LIB.r.EVALSE,
    EMA:LIB.r.EMA,
    LRSCALE:LIB.r.LRSCALE,
    GAE:LIB.r.GAE,
    ZLOSS:LIB.r.ZLOSS,
    SOFTCAP:LIB.r.SOFTCAP,
    ECE:LIB.r.ECE,
    BLEUBP:LIB.r.BLEUBP,
    AUXLB:LIB.r.AUXLB,
    TPSPLIT:LIB.r.TPSPLIT,
    RLOO:LIB.r.RLOO,
    ADAMW:LIB.r.ADAMW,
    FLOPS:LIB.r.FLOPS,
    CHINOPT:LIB.r.CHINOPT,
    MFU:LIB.r.MFU,
    PIPEBUB:LIB.r.PIPEBUB,
    ZERO3:LIB.r.ZERO3,
    MAJVOTE:LIB.r.MAJVOTE,
    GNORM:LIB.r.GNORM,
    KVMEM:LIB.r.KVMEM,
    ROOFLINE:LIB.r.ROOFLINE,
    ONLINESM:LIB.r.ONLINESM,
    SWA:LIB.r.SWA,
    BPB:LIB.r.BPB,
    MOECAP:LIB.r.MOECAP,
    KLEST:LIB.r.KLEST,
    WARMUP:LIB.r.WARMUP,
    TOKMEAN:LIB.r.TOKMEAN,
    ELO:LIB.r.ELO,
    RECALLK:LIB.r.RECALLK,
    MRR:LIB.r.MRR,
    GUMBEL:LIB.r.GUMBEL,
    LOGSM:LIB.r.LOGSM,
    JACCARD:LIB.r.JACCARD,
    POSINTERP:LIB.r.POSINTERP,
    WORKERSEED:LIB.r.WORKERSEED,
    EXACTMATCH:LIB.r.EXACTMATCH,
    TOKF1:LIB.r.TOKF1,
    COSSIM:LIB.r.COSSIM,
    DOUBLEBOS:LIB.r.DOUBLEBOS,
    MINP:LIB.r.MINP,
    NDCG:LIB.r.NDCG,
    ATTNSINK:LIB.r.ATTNSINK,
    MUP:LIB.r.MUP,
    NGRAMLAP:LIB.r.NGRAMLAP,
    ADVDETACH:LIB.r.ADVDETACH,
    WINRATE:LIB.r.WINRATE,
    LSCALE:LIB.r.LSCALE,
    FILLMIN:LIB.r.FILLMIN,
    ALIBI:LIB.r.ALIBI,
    RINGAR:LIB.r.RINGAR,
    BOOTSTRAP:LIB.r.BOOTSTRAP,
    KLCTRL:LIB.r.KLCTRL,
    NOSYNC:LIB.r.NOSYNC,
    PARAMS:LIB.r.PARAMS,
    ENTROPY:LIB.r.ENTROPY,
    BRIER:LIB.r.BRIER,
    KAPPA:LIB.r.KAPPA,
    REWNORM:LIB.r.REWNORM,
    CTXFIT:LIB.r.CTXFIT,
    GELU:LIB.r.GELU,
    GNS:LIB.r.GNS,
    LION:LIB.r.LION,
    AMDAHL:LIB.r.AMDAHL,
    LANGSAMP:LIB.r.LANGSAMP,
    POWER:LIB.r.POWER,
    WSD:LIB.r.WSD,
    ORPO:LIB.r.ORPO,
    MINHASH:LIB.r.MINHASH,
    RECOMP:LIB.r.RECOMP,
    BUSBW:LIB.r.BUSBW,
    SPEARMAN:LIB.r.SPEARMAN,
    SIMPO:LIB.r.SIMPO,
    BPE:LIB.r.BPE,
    NODECAY:LIB.r.NODECAY,
    IPO:LIB.r.IPO,
    FFNRATIO:LIB.r.FFNRATIO,
    GLOBALRANK:LIB.r.GLOBALRANK,
    MACROAVG:LIB.r.MACROAVG,
    EARLYSTOP:LIB.r.EARLYSTOP,
    MCNORM:LIB.r.MCNORM,
    ROPEFREQ:LIB.r.ROPEFREQ,
    ADAMMEM:LIB.r.ADAMMEM,
    ROUTERNORM:LIB.r.ROUTERNORM,
    NGRAMBLOCK:LIB.r.NGRAMBLOCK,
    PRECISION:LIB.r.PRECISION,
    QKNORM:LIB.r.QKNORM,
    LOGRATIO:LIB.r.LOGRATIO,
    KVRING:LIB.r.KVRING,
    SAMPLERLEN:LIB.r.SAMPLERLEN,
    GROUPQUANT:LIB.r.GROUPQUANT,
    CLIPSYM:LIB.r.CLIPSYM,
    DOCMASK:LIB.r.DOCMASK,
    CLIPACCUM:LIB.r.CLIPACCUM,
    EMBSCALE:LIB.r.EMBSCALE,
    CLASSWEIGHT:LIB.r.CLASSWEIGHT,
    CKPTAVG:LIB.r.CKPTAVG,
    PREFIXHASH:LIB.r.PREFIXHASH,
    PADPOS:LIB.r.PADPOS,
    EXACTDEDUP:LIB.r.EXACTDEDUP,
    GENPROMPT:LIB.r.GENPROMPT,
    VOCABPAD:LIB.r.VOCABPAD,
    AUROC:LIB.r.AUROC,
    PACKPOS:LIB.r.PACKPOS,
    VCLIP:LIB.r.VCLIP,
    SQRTLR:LIB.r.SQRTLR,
    MULTILABEL:LIB.r.MULTILABEL,
    WER:LIB.r.WER,
    LOGSUM:LIB.r.LOGSUM,
    SCHEDACCUM:LIB.r.SCHEDACCUM,
    FOCAL:LIB.r.FOCAL,
    FP32MASTER:LIB.r.FP32MASTER,
    PAGEDBLOCKS:LIB.r.PAGEDBLOCKS,
    TPROW:LIB.r.TPROW,
    SPLITLEAK:LIB.r.SPLITLEAK,
    RMLAST:LIB.r.RMLAST,
    FBETA:LIB.r.FBETA,
    LLRD:LIB.r.LLRD,
    PAIREDSE:LIB.r.PAIREDSE,
    BATCHSTOP:LIB.r.BATCHSTOP,
    PPLSTRIDE:LIB.r.PPLSTRIDE,
    TEMPTOPP:LIB.r.TEMPTOPP,
    ROPEV:LIB.r.ROPEV,
    EVALDUP:LIB.r.EVALDUP,
    WARMUPACCUM:LIB.r.WARMUPACCUM,
    ANSWEREXTRACT:LIB.r.ANSWEREXTRACT,
    TRUNCSIDE:LIB.r.TRUNCSIDE,
    STOPSTRING:LIB.r.STOPSTRING,
    MIXTOKENS:LIB.r.MIXTOKENS,
    DPOREF:LIB.r.DPOREF,
    LOSSLOG:LIB.r.LOSSLOG,
    DROPKEEP:LIB.r.DROPKEEP,
    RESIDINIT:LIB.r.RESIDINIT,
    FINALNORM:LIB.r.FINALNORM,
    EOTMASK:LIB.r.EOTMASK,
    TPBIAS:LIB.r.TPBIAS,
    FEWSHOTLEAK:LIB.r.FEWSHOTLEAK,
    JUDGEORDER:LIB.r.JUDGEORDER,
    ADAMBETAS:LIB.r.ADAMBETAS,
    GRADNORMLOG:LIB.r.GRADNORMLOG,
    LORAINIT:LIB.r.LORAINIT,
    ALLGATHERDIM:LIB.r.ALLGATHERDIM,
    INITBCAST:LIB.r.INITBCAST,
    PPLBASE:LIB.r.PPLBASE,
    MASKAFTERSM:LIB.r.MASKAFTERSM,
    BATCHMEAN:LIB.r.BATCHMEAN,
    THRESHTEST:LIB.r.THRESHTEST,
    DOUBLEDECAY:LIB.r.DOUBLEDECAY,
    DDPPREFIX:LIB.r.DDPPREFIX,
    MASKDIAG:LIB.r.MASKDIAG,
    RANK0COLLECTIVE:LIB.r.RANK0COLLECTIVE,
    ADVMASKPAD:LIB.r.ADVMASKPAD,
    CLIPVALUE:LIB.r.CLIPVALUE,
    MCLETTER:LIB.r.MCLETTER,
    BESTSEED:LIB.r.BESTSEED,
    OLDLOGP:LIB.r.OLDLOGP,
    REFDROPOUT:LIB.r.REFDROPOUT,
    POSOFF:LIB.r.POSOFF,
    SAVEBARRIER:LIB.r.SAVEBARRIER,
    PPLMEAN:LIB.r.PPLMEAN,
    RANKMEAN:LIB.r.RANKMEAN,
    FFNACT:LIB.r.FFNACT,
    ATTNDROP:LIB.r.ATTNDROP,
    SCHEDRESUME:LIB.r.SCHEDRESUME,
    GRPOLEN:LIB.r.GRPOLEN,
    NANSKIP:LIB.r.NANSKIP,
    LOSSEMA:LIB.r.LOSSEMA,
    SEEDORDER:LIB.r.SEEDORDER,
    ROUTERNOISE:LIB.r.ROUTERNOISE,
    ZEROINIT:LIB.r.ZEROINIT,
    PAIRSHUFFLE:LIB.r.PAIRSHUFFLE,
    TIMEOUTPASS:LIB.r.TIMEOUTPASS,
    NCCLDEVICE:LIB.r.NCCLDEVICE,
    DOUBLEMEAN:LIB.r.DOUBLEMEAN,
    FP32LOGITS:LIB.r.FP32LOGITS,
    GROUPRESHAPE:LIB.r.GROUPRESHAPE,
    EVALSPLIT:LIB.r.EVALSPLIT,
    MAXNEWTOK:LIB.r.MAXNEWTOK,
    FSDPOPTIM:LIB.r.FSDPOPTIM,
    UNEVENSHARD:LIB.r.UNEVENSHARD,
    OPTIMEPOCH:LIB.r.OPTIMEPOCH,
    BESTCKPT:LIB.r.BESTCKPT,
    RESIDDROP:LIB.r.RESIDDROP,
    ROUTERDETACH:LIB.r.ROUTERDETACH,
    VTARGET:LIB.r.VTARGET,
    SKIPDENOM:LIB.r.SKIPDENOM,
    BCASTSRC:LIB.r.BCASTSRC,
    VALLOADER:LIB.r.VALLOADER,
    FREEZESCOPE:LIB.r.FREEZESCOPE,
    ATTNVALUES:LIB.r.ATTNVALUES,
    PADMASKAXIS:LIB.r.PADMASKAXIS,
    PREFTIES:LIB.r.PREFTIES,
    PASSKGREEDY:LIB.r.PASSKGREEDY,
    UNUSEDPARAMS:LIB.r.UNUSEDPARAMS,
    SEEDSTEP:LIB.r.SEEDSTEP,
    ACCUMZERO:LIB.r.ACCUMZERO,
    ROPEQK:LIB.r.ROPEQK,
    KTRANSPOSE:LIB.r.KTRANSPOSE,
    RFTFILTER:LIB.r.RFTFILTER,
    FEWSHOTPOS:LIB.r.FEWSHOTPOS,
    REDUCEDST:LIB.r.REDUCEDST,
    SCHEDORDER:LIB.r.SCHEDORDER,
    LATEPARAMS:LIB.r.LATEPARAMS,
    MTPSHIFT:LIB.r.MTPSHIFT,
    GREEDYROLL:LIB.r.GREEDYROLL,
    ASYNCWAIT:LIB.r.ASYNCWAIT,
    CLUSTERSE:LIB.r.CLUSTERSE,
    SETDEVICE:LIB.r.SETDEVICE,
    SCALERSTEP:LIB.r.SCALERSTEP,
    ACCUMREM:LIB.r.ACCUMREM,
    HEADSCALE:LIB.r.HEADSCALE,
    KLSELF:LIB.r.KLSELF,
    ALIASGATHER:LIB.r.ALIASGATHER,
    FSDPCLIP:LIB.r.FSDPCLIP,
    MANYCOMP:LIB.r.MANYCOMP,
    SYNCBN:LIB.r.SYNCBN,
    COSEND:LIB.r.COSEND,
    SEQLOGP:LIB.r.SEQLOGP,
    ROUGETOK:LIB.r.ROUGETOK,
    STEPWORLD:LIB.r.STEPWORLD,
    SHUFBUF:LIB.r.SHUFBUF,
    ROLLTEMP:LIB.r.ROLLTEMP,
    EVALGRAD:LIB.r.EVALGRAD,
    GENSPENT:LIB.r.GENSPENT,
    CKPTLORA:LIB.r.CKPTLORA,
    NODESHARD:LIB.r.NODESHARD,
    LOCALRANK:LIB.r.LOCALRANK,
    SCALEAVG:LIB.r.SCALEAVG,
    MISSINGEOS:LIB.r.MISSINGEOS,
    RECOMPILE:LIB.r.RECOMPILE,
    DOUBLESHIFT:LIB.r.DOUBLESHIFT,
    KLARGS:LIB.r.KLARGS,
    ZEROSAVE:LIB.r.ZEROSAVE,
    DDPDIV:LIB.r.DDPDIV,
    SELFMATCH:LIB.r.SELFMATCH,
    LASTBATCH:LIB.r.LASTBATCH,
    SAVEMODEL:LIB.r.SAVEMODEL,
    LNEPS:LIB.r.LNEPS,
    ROLLDROP:LIB.r.ROLLDROP,
    SYNCBNORDER:LIB.r.SYNCBNORDER,
    EVALSMOOTH:LIB.r.EVALSMOOTH,
    LAMBDALR:LIB.r.LAMBDALR,
    SETEPOCHRANK:LIB.r.SETEPOCHRANK,
    TWOBACK:LIB.r.TWOBACK,
    COMPILEDKEYS:LIB.r.COMPILEDKEYS,
    RECOMPUTERNG:LIB.r.RECOMPUTERNG,
    PADEOS:LIB.r.PADEOS,
    WORLDSIZE:LIB.r.WORLDSIZE,
    PERTEST:LIB.r.PERTEST,
    NONEVOTE:LIB.r.NONEVOTE,
    NONEGRADS:LIB.r.NONEGRADS,
    BACKTOTRAIN:LIB.r.BACKTOTRAIN,
    CTXLEN:LIB.r.CTXLEN,
    DPOBETA:LIB.r.DPOBETA,
    BYPASSDDP:LIB.r.BYPASSDDP,
    SHUFGOLD:LIB.r.SHUFGOLD,
    SELFPAIRS:LIB.r.SELFPAIRS,
    NANCOMPARE:LIB.r.NANCOMPARE,
    SECONDOPT:LIB.r.SECONDOPT,
    LORAMERGE:LIB.r.LORAMERGE,
    MAXLENGTH:LIB.r.MAXLENGTH,
    ALWAYSNOSYNC:LIB.r.ALWAYSNOSYNC,
    SUBSETSEED:LIB.r.SUBSETSEED,
    FEWSAMPLES:LIB.r.FEWSAMPLES,
    LASTTOKEN:LIB.r.LASTTOKEN,
    DATARESUME:LIB.r.DATARESUME,
    ZEROLATE:LIB.r.ZEROLATE,
    AMPFLAG:LIB.r.AMPFLAG,
    BESTPERPROMPT:LIB.r.BESTPERPROMPT,
    PREDIVIDE:LIB.r.PREDIVIDE,
    CUTOFF:LIB.r.CUTOFF,
    NORMINIT:LIB.r.NORMINIT,
    CHUNKOFF:LIB.r.CHUNKOFF,
    SCALEDLOG:LIB.r.SCALEDLOG,
    TIECOUNT:LIB.r.TIECOUNT,
    PASTEOS:LIB.r.PASTEOS,
    NCCLTO:LIB.r.NCCLTO,
    TYPECMP:LIB.r.TYPECMP,
    DOUBLESTEP:LIB.r.DOUBLESTEP,
    CLAMPEDLOSS:LIB.r.CLAMPEDLOSS,
    WSCOLLAPSE:LIB.r.WSCOLLAPSE,
    PROMPTFREE:LIB.r.PROMPTFREE,
    SHAREDLOG:LIB.r.SHAREDLOG,
    INDEXBASE:LIB.r.INDEXBASE,
    NAMEDJUDGE:LIB.r.NAMEDJUDGE,
    MASKEDMEAN:LIB.r.MASKEDMEAN,
    PADIDX:LIB.r.PADIDX,
    RETAINGRAPH:LIB.r.RETAINGRAPH,
    SPLITHALVES:LIB.r.SPLITHALVES,
    KLTARGET:LIB.r.KLTARGET,
    SAMPLERSEED:LIB.r.SAMPLERSEED,
    PRECISIONK:LIB.r.PRECISIONK,
    LRATTR:LIB.r.LRATTR,
    REENTRANT:LIB.r.REENTRANT,
    LOWERCASE:LIB.r.LOWERCASE,
    KLSIGN:LIB.r.KLSIGN,
    DLBARRIER:LIB.r.DLBARRIER,
    DUPHITS:LIB.r.DUPHITS,
    SCOREPARSE:LIB.r.SCOREPARSE,
    STEPZERO:LIB.r.STEPZERO,
    ACCUMBOUND:LIB.r.ACCUMBOUND,
    DOUBLESCALE:LIB.r.DOUBLESCALE,
    FORMATREWARD:LIB.r.FORMATREWARD,
    SEEDGROUP:LIB.r.SEEDGROUP,
    COLLORDER:LIB.r.COLLORDER,
    SHAREDIDS:LIB.r.SHAREDIDS,
    DETACHEDAUX:LIB.r.DETACHEDAUX,
    TOKENCOUNT:LIB.r.TOKENCOUNT,
    PREPACKTRUNC:LIB.r.PREPACKTRUNC,
    BETASCOPE:LIB.r.BETASCOPE,
    INTAVG:LIB.r.INTAVG,
    ANYGOLD:LIB.r.ANYGOLD,
    EVALHEAD:LIB.r.EVALHEAD,
    LABELLAYOUT:LIB.r.LABELLAYOUT,
    ADDITIVEMASK:LIB.r.ADDITIVEMASK,
    VALUEZERO:LIB.r.VALUEZERO,
    REFCACHE:LIB.r.REFCACHE,
    RANK0STEP:LIB.r.RANK0STEP,
    MISALIGNED:LIB.r.MISALIGNED,
    EVALDEN:LIB.r.EVALDEN,
    TOTALSTEPS:LIB.r.TOTALSTEPS,
    SPECIALTEXT:LIB.r.SPECIALTEXT,
    DETRATIO:LIB.r.DETRATIO,
    LATEADAPTER:LIB.r.LATEADAPTER,
    RANK0RESUME:LIB.r.RANK0RESUME,
    CORPUSBLEU:LIB.r.CORPUSBLEU,
    MINUSSIGN:LIB.r.MINUSSIGN,
    COMPOUNDLR:LIB.r.COMPOUNDLR,
    PLATEAULR:LIB.r.PLATEAULR,
    MLMSPECIAL:LIB.r.MLMSPECIAL,
    MULTITURN:LIB.r.MULTITURN,
    REDUCEOP:LIB.r.REDUCEOP,
    VOTENORM:LIB.r.VOTENORM,
    STALECACHE:LIB.r.STALECACHE,
    EMABUFFERS:LIB.r.EMABUFFERS,
    REINITLOAD:LIB.r.REINITLOAD,
    TOKENSHUFFLE:LIB.r.TOKENSHUFFLE,
    GROUPONE:LIB.r.GROUPONE,
    VOCABSHARD:LIB.r.VOCABSHARD,
    AUCTHRESH:LIB.r.AUCTHRESH,
    ZEROPOINT:LIB.r.ZEROPOINT,
    SCALERRESUME:LIB.r.SCALERRESUME,
    LENSORT:LIB.r.LENSORT,
    SPLITDEDUP:LIB.r.SPLITDEDUP,
    VALUEMASK:LIB.r.VALUEMASK,
    MASTERADDR:LIB.r.MASTERADDR,
    JUDGETEMP:LIB.r.JUDGETEMP,
    LASTLOGITS:LIB.r.LASTLOGITS,
    WARMUPLEN:LIB.r.WARMUPLEN,
    CHARCOUNT:LIB.r.CHARCOUNT,
    KLPROMPT:LIB.r.KLPROMPT,
    FLOATREDUCE:LIB.r.FLOATREDUCE,
    FLOATEQ:LIB.r.FLOATEQ,
    SPECRESID:LIB.r.SPECRESID,
    DEDUPTHRESH:LIB.r.DEDUPTHRESH,
    BCELOGITS:LIB.r.BCELOGITS,
    POSMOD:LIB.r.POSMOD,
    RMOPTIM:LIB.r.RMOPTIM,
    A2ASPLIT:LIB.r.A2ASPLIT,
    GOLDFIRST:LIB.r.GOLDFIRST,
    NIBBLE:LIB.r.NIBBLE,
    ZIPTRUNC:LIB.r.ZIPTRUNC,
    ARGMAXLOSS:LIB.r.ARGMAXLOSS,
    EPOCHCOUNT:LIB.r.EPOCHCOUNT,
    CUTOFFEOS:LIB.r.CUTOFFEOS,
    RSOUTSIZE:LIB.r.RSOUTSIZE,
    ONESIDENORM:LIB.r.ONESIDENORM,
    TOKDECODE:LIB.r.TOKDECODE,
    TOKSAMPLE:LIB.r.TOKSAMPLE,
    WHERENAN:LIB.r.WHERENAN,
    PARTROT:LIB.r.PARTROT,
    PRMAGG:LIB.r.PRMAGG,
    FP16REDUCE:LIB.r.FP16REDUCE,
    EMPTYCAT:LIB.r.EMPTYCAT,
    BLOCKLEAK:LIB.r.BLOCKLEAK,
    SEEDSPLIT:LIB.r.SEEDSPLIT,
    DECAYSTEP:LIB.r.DECAYSTEP,
    MOEFLOPS:LIB.r.MOEFLOPS,
    RMMARGIN:LIB.r.RMMARGIN,
    SENDDEADLOCK:LIB.r.SENDDEADLOCK,
    NUMCOMMAS:LIB.r.NUMCOMMAS,
    RANKSAMPLE:LIB.r.RANKSAMPLE,
    SALTEDHASH:LIB.r.SALTEDHASH,
    DOUBLESMOOTH:LIB.r.DOUBLESMOOTH,
    TIEDCOUNT:LIB.r.TIEDCOUNT,
    TOPPLOGP:LIB.r.TOPPLOGP,
    LOCALEXPERT:LIB.r.LOCALEXPERT,
    SUBMATCH:LIB.r.SUBMATCH,
    BIASORDER:LIB.r.BIASORDER,
    DROPCOPIES:LIB.r.DROPCOPIES,
    ADAMEPS:LIB.r.ADAMEPS,
    CUSEQLENS:LIB.r.CUSEQLENS,
    KTOSIGN:LIB.r.KTOSIGN,
    DPGROUP:LIB.r.DPGROUP,
    WILSONCI:LIB.r.WILSONCI,
    BEAMINIT:LIB.r.BEAMINIT,
    HTMLENTITY:LIB.r.HTMLENTITY,
    HEINIT:LIB.r.HEINIT,
    MINLRRATIO:LIB.r.MINLRRATIO,
    CDPO:LIB.r.CDPO,
    TPCOMMS:LIB.r.TPCOMMS,
    PASSHATK:LIB.r.PASSHATK,
    DECODETPS:LIB.r.DECODETPS,
    RESERVOIR:LIB.r.RESERVOIR,
    WDLR:LIB.r.WDLR,
    ATTNFLOPS:LIB.r.ATTNFLOPS,
    NEFTUNE:LIB.r.NEFTUNE,
    CPZIGZAG:LIB.r.CPZIGZAG,
    MAPDENOM:LIB.r.MAPDENOM,
    SPECBONUS:LIB.r.SPECBONUS,
    SHARDREM:LIB.r.SHARDREM,
    EMAINIT:LIB.r.EMAINIT,
    SPIKECHECK:LIB.r.SPIKECHECK,
    SYNCWEIGHTS:LIB.r.SYNCWEIGHTS,
    TPDROPSEED:LIB.r.TPDROPSEED,
    FUNCCORRECT:LIB.r.FUNCCORRECT,
    TYPICAL:LIB.r.TYPICAL,
    MINHASHSEED:LIB.r.MINHASHSEED,
    TRAINABLE:LIB.r.TRAINABLE,
    MASKSHIFT:LIB.r.MASKSHIFT,
    ADVBROADCAST:LIB.r.ADVBROADCAST,
    ONEFONEB:LIB.r.ONEFONEB,
    PARSEFAIL:LIB.r.PARSEFAIL,
    CACHEADAPTER:LIB.r.CACHEADAPTER,
    DEDUPORDER:LIB.r.DEDUPORDER,
    BNMOMENTUM:LIB.r.BNMOMENTUM,
    ROPEFP32:LIB.r.ROPEFP32,
    REFTOKENS:LIB.r.REFTOKENS,
    ERRFEEDBACK:LIB.r.ERRFEEDBACK,
    ZCRIT:LIB.r.ZCRIT,
    MULTIEOS:LIB.r.MULTIEOS,
    MOJIBAKE:LIB.r.MOJIBAKE,
    MUONNORM:LIB.r.MUONNORM,
    FIMORDER:LIB.r.FIMORDER,
    TOOLMASK:LIB.r.TOOLMASK,
    RINGMERGE:LIB.r.RINGMERGE,
    BESSEL:LIB.r.BESSEL,
    GRAMMARMASK:LIB.r.GRAMMARMASK,
    NFKC:LIB.r.NFKC,
    SAMRESTORE:LIB.r.SAMRESTORE,
    PREFIXLM:LIB.r.PREFIXLM,
    TASKVEC:LIB.r.TASKVEC,
    DILOCO:LIB.r.DILOCO,
    MCNEMAR:LIB.r.MCNEMAR,
    FP8SCALE:LIB.r.FP8SCALE,
    GOPHERLEN:LIB.r.GOPHERLEN,
    LOOKAHEAD:LIB.r.LOOKAHEAD,
    PARALLELBLOCK:LIB.r.PARALLELBLOCK,
    CAIREVISE:LIB.r.CAIREVISE,
    GROUPARG:LIB.r.GROUPARG,
    PERMPVAL:LIB.r.PERMPVAL,
    PERCHANNEL:LIB.r.PERCHANNEL,
    PPLFILTER:LIB.r.PPLFILTER,
    SCHEDFREE:LIB.r.SCHEDFREE,
    AUXFREE:LIB.r.AUXFREE,
    PERPROMPT:LIB.r.PERPROMPT,
    ASYNCSNAP:LIB.r.ASYNCSNAP,
    HOLM:LIB.r.HOLM,
    LRUEVICT:LIB.r.LRUEVICT,
    CJKCOUNT:LIB.r.CJKCOUNT,
    SWABN:LIB.r.SWABN,
    WORKERSHARD:LIB.r.WORKERSHARD,
    QLORAMERGE:LIB.r.QLORAMERGE,
    HSDPMESH:LIB.r.HSDPMESH,
    MACROF1:LIB.r.MACROF1,
    NTKSCALE:LIB.r.NTKSCALE,
    MINHASHBANDS:LIB.r.MINHASHBANDS,
    LAMBTRUST:LIB.r.LAMBTRUST,
    REWARM:LIB.r.REWARM,
    CLIPHIGHER:LIB.r.CLIPHIGHER,
    ELASTICACCUM:LIB.r.ELASTICACCUM,
    MCC:LIB.r.MCC,
    PRESENCEPEN:LIB.r.PRESENCEPEN,
    DUPLINES:LIB.r.DUPLINES,
    ADAFACTOR:LIB.r.ADAFACTOR,
    DOREMI:LIB.r.DOREMI,
    DRGRPO:LIB.r.DRGRPO,
    INTERBUBBLE:LIB.r.INTERBUBBLE,
    BALACC:LIB.r.BALACC,
    CFGTEXT:LIB.r.CFGTEXT,
    TERMPUNCT:LIB.r.TERMPUNCT,
    AGC:LIB.r.AGC,
    SEQWARM:LIB.r.SEQWARM,
    BONKL:LIB.r.BONKL,
    STRAGGLER:LIB.r.STRAGGLER,
    BHFDR:LIB.r.BHFDR,
    EPSSAMPLE:LIB.r.EPSSAMPLE,
    STOPWORDS:LIB.r.STOPWORDS,
    NESTEROV:LIB.r.NESTEROV,
    REPEATDATA:LIB.r.REPEATDATA,
    RMENSEMBLE:LIB.r.RMENSEMBLE,
    ACTMEM:LIB.r.ACTMEM,
    KENDALL:LIB.r.KENDALL,
    CONTRASTSEARCH:LIB.r.CONTRASTSEARCH,
    BLOOMFP:LIB.r.BLOOMFP,
    STOCHDEPTH:LIB.r.STOCHDEPTH,
    FERTILITY:LIB.r.FERTILITY,
    RPONLL:LIB.r.RPONLL,
    ALLGATHER:LIB.r.ALLGATHER,
    MICROF1:LIB.r.MICROF1,
    ETASAMPLE:LIB.r.ETASAMPLE,
    DOMAINBLOCK:LIB.r.DOMAINBLOCK,
    SHRINKPERT:LIB.r.SHRINKPERT,
    DIGITSPLIT:LIB.r.DIGITSPLIT,
    SLICHINGE:LIB.r.SLICHINGE,
    ZERO2MEM:LIB.r.ZERO2MEM,
    COHENSD:LIB.r.COHENSD,
    MLACACHE:LIB.r.MLACACHE,
    ELLIPSISRULE:LIB.r.ELLIPSISRULE,
    EMAHALF:LIB.r.EMAHALF,
    SQRTCOOL:LIB.r.SQRTCOOL,
    RFTDEDUP:LIB.r.RFTDEDUP,
    PPCOMM:LIB.r.PPCOMM,
    UNPAIREDSE:LIB.r.UNPAIREDSE,
    SMOOTHQ:LIB.r.SMOOTHQ,
    ALPHAWORDS:LIB.r.ALPHAWORDS,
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
  const BY_SCENARIO=new Map(CONCEPTS.filter(c=>c.scenario).map(c=>[c.scenario,c]));
  g.frontierScenarioDomain=id=>BY_SCENARIO.get(String(id))?.domain||null;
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
