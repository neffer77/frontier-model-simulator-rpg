// Item 10 — technical realism audit, source registry, and teaching-approximation labels.
(function(){
  const g=window;
  const VERSION=1;
  const EFFECTIVE_H100_FLOPS=3.3e14; // 330 TFLOP/s effective teaching baseline, not hardware peak.
  const SOURCES10={
    chinchilla:{title:'Training Compute-Optimal Large Language Models',url:'https://arxiv.org/abs/2203.15556'},
    switch:{title:'Switch Transformers',url:'https://arxiv.org/abs/2101.03961'},
    h100:{title:'NVIDIA H100 Tensor Core GPU specifications',url:'https://www.nvidia.com/en-us/data-center/h100/'},
    fsdp:{title:'PyTorch FullyShardedDataParallel',url:'https://docs.pytorch.org/docs/stable/fsdp.html'},
    torchrun:{title:'PyTorch torchrun / Elastic Launch',url:'https://docs.pytorch.org/docs/stable/elastic/run'},
    fp8:{title:'NVIDIA Transformer Engine FP8 primer',url:'https://docs.nvidia.com/deeplearning/transformer-engine/user-guide/examples/fp8_primer.html'},
    flash:{title:'FlashAttention',url:'https://arxiv.org/abs/2205.14135'},
    vllm:{title:'PagedAttention / vLLM',url:'https://arxiv.org/abs/2309.06180'},
    megatron:{title:'Megatron Core parallelism strategies',url:'https://docs.nvidia.com/megatron-core/developer-guide/latest/user-guide/parallelism-guide.html'},
    dpo:{title:'Direct Preference Optimization',url:'https://arxiv.org/abs/2305.18290'},
    contam:{title:'Evaluation data contamination in LLMs',url:'https://arxiv.org/abs/2411.03923'},
    sre:{title:'Google SRE error-budget policy',url:'https://sre.google/workbook/error-budget-policy/'},
    dedup:{title:'Deduplicating Training Data Makes Language Models Better',url:'https://arxiv.org/abs/2107.06499'},
    xstest:{title:'XSTest: exaggerated safety behaviours in LLMs',url:'https://arxiv.org/abs/2308.01263'},
    lost:{title:'Lost in the Middle: How Language Models Use Long Contexts',url:'https://arxiv.org/abs/2307.03172'},
    palm:{title:'PaLM: Scaling Language Modeling with Pathways',url:'https://arxiv.org/abs/2204.02311'},
    rmopt:{title:'Scaling Laws for Reward Model Overoptimization',url:'https://arxiv.org/abs/2210.10760'},
    chattmpl:{title:'Hugging Face Transformers: chat templates',url:'https://huggingface.co/docs/transformers/chat_templating'},
    clipnorm:{title:'PyTorch torch.nn.utils.clip_grad_norm_',url:'https://docs.pytorch.org/docs/stable/generated/torch.nn.utils.clip_grad_norm_.html'},
    adamw:{title:'Decoupled Weight Decay Regularization (AdamW)',url:'https://arxiv.org/abs/1711.05101'},
    zerograd:{title:'PyTorch torch.optim.Optimizer.zero_grad',url:'https://docs.pytorch.org/docs/stable/generated/torch.optim.Optimizer.zero_grad.html'},
    torchfaq:{title:'PyTorch Frequently Asked Questions',url:'https://docs.pytorch.org/docs/stable/notes/faq.html'},
    ckptrecipe:{title:'PyTorch recipe: saving and loading a general checkpoint',url:'https://docs.pytorch.org/tutorials/recipes/recipes/saving_and_loading_a_general_checkpoint.html'},
    ptampclip:{title:'PyTorch: Automatic Mixed Precision examples',url:'https://docs.pytorch.org/docs/stable/notes/amp_examples.html'},
    ptcudasem:{title:'PyTorch: CUDA semantics',url:'https://docs.pytorch.org/docs/stable/notes/cuda.html'},
    ptload:{title:'PyTorch: torch.load',url:'https://docs.pytorch.org/docs/stable/generated/torch.load.html'},
    ptnograd:{title:'PyTorch: torch.no_grad',url:'https://docs.pytorch.org/docs/stable/generated/torch.no_grad.html'},
    ptview:{title:'PyTorch: torch.Tensor.view',url:'https://docs.pytorch.org/docs/stable/generated/torch.Tensor.view.html'},
    ptfinfo:{title:'PyTorch: torch.finfo',url:'https://docs.pytorch.org/docs/stable/type_info.html'},
    ptcontig:{title:'PyTorch: torch.Tensor.contiguous',url:'https://docs.pytorch.org/docs/stable/generated/torch.Tensor.contiguous.html'},
    ptautograd:{title:'PyTorch: Autograd mechanics',url:'https://docs.pytorch.org/docs/stable/notes/autograd.html'},
    ptallreduce:{title:'PyTorch: torch.distributed',url:'https://docs.pytorch.org/docs/stable/distributed.html'},
    ptsoftmax:{title:'PyTorch: torch.softmax',url:'https://docs.pytorch.org/docs/stable/generated/torch.softmax.html'},
    tiepaper:{title:'Press and Wolf (2017): Using the Output Embedding to Improve Language Models',url:'https://arxiv.org/abs/1608.05859'},
    ptargmax:{title:'PyTorch: torch.argmax',url:'https://docs.pytorch.org/docs/stable/generated/torch.argmax.html'},
    trlsft:{title:'Hugging Face TRL: SFTTrainer (train on completions only)',url:'https://huggingface.co/docs/trl/sft_trainer'},
    hfgenerate:{title:'Hugging Face Transformers: text generation (eos_token_id)',url:'https://huggingface.co/docs/transformers/main_classes/text_generation'},
    instructgpt:{title:'Ouyang et al. (2022): Training language models to follow instructions with human feedback',url:'https://arxiv.org/abs/2203.02155'},
    hfppl:{title:'Hugging Face Transformers: Perplexity of fixed-length models',url:'https://huggingface.co/docs/transformers/perplexity'},
    ptlayernorm:{title:'PyTorch: torch.nn.LayerNorm',url:'https://docs.pytorch.org/docs/stable/generated/torch.nn.LayerNorm.html'},
    resnet:{title:'He et al. (2016): Deep Residual Learning for Image Recognition',url:'https://arxiv.org/abs/1512.03385'},
    ptembedding:{title:'PyTorch: torch.nn.Embedding',url:'https://docs.pytorch.org/docs/stable/generated/torch.nn.Embedding.html'},
    sbert:{title:'Reimers and Gurevych (2019): Sentence-BERT',url:'https://arxiv.org/abs/1908.10084'},
    gqa:{title:'Ainslie et al. (2023): GQA, Training Generalized Multi-Query Transformer Models',url:'https://arxiv.org/abs/2305.13245'},
    rmsnorm:{title:'Zhang and Sennrich (2019): Root Mean Square Layer Normalization',url:'https://arxiv.org/abs/1910.07467'},
    gluvariants:{title:'Shazeer (2020): GLU Variants Improve Transformer',url:'https://arxiv.org/abs/2002.05202'},
    ppo:{title:'Schulman et al. (2017): Proximal Policy Optimization Algorithms',url:'https://arxiv.org/abs/1707.06347'},
    distill:{title:'Hinton, Vinyals and Dean (2015): Distilling the Knowledge in a Neural Network',url:'https://arxiv.org/abs/1503.02531'},
    topkfan:{title:'Fan, Lewis and Dauphin (2018): Hierarchical Neural Story Generation',url:'https://arxiv.org/abs/1805.04833'},
    summarize:{title:'Stiennon et al. (2020): Learning to summarize from human feedback',url:'https://arxiv.org/abs/2009.01325'},
    ctrl:{title:'Keskar et al. (2019): CTRL, A Conditional Transformer Language Model for Controllable Generation',url:'https://arxiv.org/abs/1909.05858'},
    glorot:{title:'Glorot and Bengio (2010): Understanding the difficulty of training deep feedforward neural networks',url:'https://proceedings.mlr.press/v9/glorot10a.html'},
    adam:{title:'Kingma and Ba (2015): Adam, A Method for Stochastic Optimization',url:'https://arxiv.org/abs/1412.6980'},
    lora:{title:'Hu et al. (2021): LoRA, Low-Rank Adaptation of Large Language Models',url:'https://arxiv.org/abs/2106.09685'},
    dlbook:{title:'Goodfellow, Bengio and Courville (2016): Deep Learning, chapter 4, Numerical Computation',url:'https://www.deeplearningbook.org/contents/numerical.html'},
    pope:{title:'Pope et al. (2022): Efficiently Scaling Transformer Inference',url:'https://arxiv.org/abs/2211.05102'},
    llmint8:{title:'Dettmers et al. (2022): LLM.int8(), 8-bit Matrix Multiplication for Transformers at Scale',url:'https://arxiv.org/abs/2208.07339'},
    clipnet:{title:'Radford et al. (2021): Learning Transferable Visual Models From Natural Language Supervision',url:'https://arxiv.org/abs/2103.00020'},
    grpo:{title:'Shao et al. (2024): DeepSeekMath, Pushing the Limits of Mathematical Reasoning in Open Language Models',url:'https://arxiv.org/abs/2402.03300'},
    ptcrossent:{title:'PyTorch: torch.nn.CrossEntropyLoss',url:'https://docs.pytorch.org/docs/stable/generated/torch.nn.CrossEntropyLoss.html'},
    ptfdropout:{title:'PyTorch: torch.nn.functional.dropout',url:'https://docs.pytorch.org/docs/stable/generated/torch.nn.functional.dropout.html'},
    ptsdpa:{title:'PyTorch: torch.nn.functional.scaled_dot_product_attention',url:'https://docs.pytorch.org/docs/stable/generated/torch.nn.functional.scaled_dot_product_attention.html'},
    hfpadside:{title:'Hugging Face Transformers: Generation with LLMs (wrong padding side)',url:'https://huggingface.co/docs/transformers/llm_tutorial'},
    ddpsave:{title:'PyTorch tutorial: Getting Started with Distributed Data Parallel',url:'https://docs.pytorch.org/tutorials/intermediate/ddp_tutorial.html'},
    hfresize:{title:'Hugging Face Transformers: PreTrainedModel.resize_token_embeddings',url:'https://huggingface.co/docs/transformers/main_classes/model'},
    distsampler:{title:'PyTorch torch.utils.data.distributed.DistributedSampler',url:'https://docs.pytorch.org/docs/stable/data.html#torch.utils.data.distributed.DistributedSampler'},
    errbars:{title:'Adding Error Bars to Evals',url:'https://arxiv.org/abs/2411.00640'},
    xent:{title:'PyTorch torch.nn.functional.cross_entropy',url:'https://docs.pytorch.org/docs/stable/generated/torch.nn.functional.cross_entropy.html'},
    lrsched:{title:'PyTorch: how to adjust the learning rate',url:'https://docs.pytorch.org/docs/stable/optim.html#how-to-adjust-learning-rate'},
    goyal:{title:'Accurate, Large Minibatch SGD (linear scaling and warmup)',url:'https://arxiv.org/abs/1706.02677'},
    vaswani:{title:'Attention Is All You Need (scaled dot-product attention)',url:'https://arxiv.org/abs/1706.03762'},
    sdpa:{title:'PyTorch torch.nn.functional.scaled_dot_product_attention',url:'https://docs.pytorch.org/docs/stable/generated/torch.nn.functional.scaled_dot_product_attention.html'},
    rope:{title:'RoFormer: Enhanced Transformer with Rotary Position Embedding',url:'https://arxiv.org/abs/2104.09864'},
    multinomial:{title:'PyTorch torch.multinomial',url:'https://docs.pytorch.org/docs/stable/generated/torch.multinomial.html'},
    holtzman:{title:'The Curious Case of Neural Text Degeneration',url:'https://arxiv.org/abs/1904.09751'}
  };
  const AUDIT=[
    {domain:'Training compute',status:'approx',claim:'Dense pretraining uses a 6 × parameters × tokens teaching estimate.',note:'Useful for order-of-magnitude reasoning, not a kernel-level accounting. Architecture, sequence length, recomputation, optimizer work and implementation details matter.',sources:['chinchilla']},
    {domain:'Sparse MoE compute',status:'corrected',claim:'MoE compute is based on active parameters rather than total stored parameters.',note:'Sparse experts avoid activating the full parameter set for each token. The simulator now uses active parameters as a proxy, while omitting routing and communication overhead.',sources:['switch','chinchilla']},
    {domain:'H100-hours',status:'approx',claim:'The simulator converts FLOPs to H100-hours with a 330 TFLOP/s effective baseline.',note:'This is deliberately an effective-throughput assumption, not NVIDIA peak throughput. Real achieved throughput depends on precision, sparsity, MFU, topology and workload.',sources:['h100','megatron']},
    {domain:'FSDP',status:'grounded',claim:'FULL_SHARD shards parameters, gradients and optimizer state and uses collectives to materialize/synchronize model state.',note:'Real deployments also depend on wrapping policy, device mesh, mixed precision and checkpoint strategy.',sources:['fsdp']},
    {domain:'Distributed launcher',status:'approx',claim:'The code lab models multi-process rank behavior and scheduler-launched torchrun jobs.',note:'Rank concepts are grounded, but the displayed Slurm/Kubernetes commands are illustrative. Real multi-node torchrun requires consistent node count plus rendezvous/job configuration supplied directly or through the scheduler environment.',sources:['torchrun']},
    {domain:'FP8',status:'grounded',claim:'FP8 training uses formats/scaling recipes selectively; not every operation is safe in FP8.',note:'FP8 is not technically dependent on FlashAttention. Any dependency shown in the research tree is a lab-progression prerequisite.',sources:['fp8']},
    {domain:'FlashAttention',status:'grounded',claim:'FlashAttention is exact attention reorganized to reduce GPU-memory traffic.',note:'It is useful for efficiency and long contexts but is not itself a mandatory prerequisite for FP8 or long-context research.',sources:['flash']},
    {domain:'Parallelism',status:'grounded',claim:'DP, TP, PP, CP/EP and sharded data parallelism solve different memory/throughput constraints and can be composed.',note:'The game research graph simplifies this into unlocks; those unlock edges are organizational progression, not universal technical dependencies.',sources:['megatron']},
    {domain:'Architecture economics',status:'game',claim:'MoE, dense, long-context and FP8 architectures have different operational tradeoffs.',note:'The direction of several tradeoffs is plausible, but lock-in, reliability, migration days, cost multipliers and risk percentages are synthetic company-game parameters.',sources:['megatron','switch','fp8']},
    {domain:'Paged KV cache',status:'grounded',claim:'PagedAttention addresses KV-cache fragmentation and enables more efficient memory sharing/serving throughput.',note:'Serving performance still depends on batching, scheduling, prefill/decode mix and hardware.',sources:['vllm']},
    {domain:'DPO',status:'grounded',claim:'DPO optimizes preference data without an explicit reward-model + RL training loop.',note:'Beta/reference-policy behavior follows the standard objective, but exact behavior is implementation and dataset dependent.',sources:['dpo']},
    {domain:'Eval contamination',status:'grounded',claim:'Train/eval overlap can inflate benchmark performance and should be measured rather than ignored.',note:'The simulator’s overlap percentages and 5% quarantine threshold are synthetic lab policy, not an industry standard.',sources:['contam']},
    {domain:'Loss spikes',status:'grounded',claim:'Large pretraining runs can spike; restarting from a checkpoint before the spike and skipping a few hundred batches is a documented recovery.',note:'The step numbers, logit values and replay result in the spike incident are synthetic; the recovery follows the cited report.',sources:['palm']},
    {domain:'Reward hacking',status:'grounded',claim:'Optimizing a learned reward model too hard raises the proxy reward while true quality peaks and then falls.',note:'The reward, KL and win-rate figures in the RLHF incident are synthetic; the length exploit and the guards follow published work.',sources:['rmopt']},
    {domain:'Chat templates',status:'grounded',claim:'Chat models expect the role tokens they were fine-tuned with, and prompts should be built with the tokenizer\'s chat template.',note:'The before and after instruction-following scores in the serving incident are synthetic.',sources:['chattmpl']},
    {domain:'Eval error bars',status:'grounded',claim:'Benchmark scores carry sampling error of a few points on hundreds of questions, and paired comparisons over the same questions are tighter.',note:'The run scores in the eval incident are synthetic; the standard-error arithmetic is exact.',sources:['errbars']},
    {domain:'MoE routing',status:'grounded',claim:'Sparse experts need an auxiliary load-balancing loss, or the router can collapse onto a few experts.',note:'The router-entropy values and token shares in the MoE incident are synthetic; the failure mode and the fix follow the cited work.',sources:['switch']},
    {domain:'Deduplication',status:'grounded',claim:'Removing near-duplicate training text reduces memorization, and MinHash with banding finds near duplicates at scale.',note:'The duplicate rates and loss values in the dedup incident are synthetic. The banding probabilities are computed exactly from 1 − (1 − sʳ)ᵇ.',sources:['dedup']},
    {domain:'Over-refusal',status:'grounded',claim:'Safety tuning can make models refuse safe prompts that look like unsafe ones; this is measured on borderline-benign test sets.',note:'The refusal rates in the safety incident are synthetic; the two-sided evaluation follows the cited test suite.',sources:['xstest']},
    {domain:'Compute-optimal scaling',status:'approx',claim:'For a fixed training budget, loss is lowest near 20 tokens per parameter for dense transformers.',note:'The ratio is an empirical fit for one model family and data setup, not a law; inference-heavy models are often trained well past it.',sources:['chinchilla']},
    {domain:'Long-context position',status:'grounded',claim:'Language models use information at the start and end of long prompts more reliably than in the middle.',note:'The accuracy-by-position numbers in the doc Q&A incident are synthetic; the U-shaped effect is from the cited study.',sources:['lost']},
    {domain:'Next-token targets',status:'grounded',claim:'A causal language model is trained to predict token t+1 from tokens 1 to t, so logits and targets are offset by one position.',note:'The Code Lab loss, sample text and step counts are synthetic; the shift itself is standard.',sources:['xent']},
    {domain:'Learning-rate schedules',status:'grounded',claim:'Warmup and decay are counted in optimizer steps, and scheduler.step() is called once per update.',note:'The 3e-4 peak and 2,000-step warmup are typical teaching values, not a recommendation for any particular model.',sources:['lrsched','goyal']},
    {domain:'Loss masking',status:'grounded',claim:'Padding positions are excluded from the cross-entropy loss with ignore_index, whose PyTorch default is -100.',note:'The 71% padding share in the Code Lab bug is synthetic; real shares depend on length spread and packing.',sources:['xent']},
    {domain:'Attention scale',status:'grounded',claim:'Scaled dot-product attention divides query-key scores by the square root of the head dimension so that softmax does not saturate as heads get wider.',note:'The 99% attention weight and stalled loss in the Code Lab bug are synthetic illustrations of saturation.',sources:['vaswani','sdpa']},
    {domain:'KV cache positions',status:'grounded',claim:'With rotary position embeddings, attention depends on the offset between query and key positions, so each decoded token must take the next position after the cached ones.',note:'The 412-token prompt and the repeated sample text are synthetic.',sources:['rope']},
    {domain:'Sampling',status:'grounded',claim:'Next-token probabilities are a softmax over the vocabulary dimension, temperature divides the logits before softmax, and torch.multinomial draws from each row as its own distribution.',note:'The vocabulary size matches common 2024 to 2026 tokenizers; the random sample text is synthetic.',sources:['multinomial','holtzman']},
    {domain:'Gradient clipping',status:'grounded',claim:'Gradient-norm clipping rescales all gradients when their global norm exceeds a threshold, and it has to run after backward and before the optimizer step to affect the update.',note:'The step number and the 412 norm in the Code Lab bug are synthetic.',sources:['clipnorm']},
    {domain:'Weight decay groups',status:'grounded',claim:'AdamW applies weight decay decoupled from the gradient update, and common practice excludes one-dimensional parameters such as normalization gains and biases from decay.',note:'The drift of LayerNorm gains to 0.3 is a synthetic illustration.',sources:['adamw']},
    {domain:'Epoch shuffling',status:'grounded',claim:'DistributedSampler needs set_epoch to be called with the same epoch number on every rank, or each epoch repeats one order.',note:'The batch ids in the Code Lab log are synthetic.',sources:['distsampler']},
    {domain:'Clearing gradients',status:'grounded',claim:'PyTorch accumulates gradients into .grad on every backward pass, so they must be cleared with zero_grad once per optimizer step.',note:'The gradient norms in the Code Lab bug are synthetic.',sources:['zerograd']},
    {domain:'Logging the loss',status:'grounded',claim:'Adding loss tensors to a running total keeps their autograd history alive across the loop; converting with .item() or float() avoids it.',note:'The memory and timing figures in the Code Lab log are synthetic.',sources:['torchfaq']},
    {domain:'Resuming training',status:'grounded',claim:'A checkpoint that training can resume from saves the optimizer state dict alongside the model state dict, and both are loaded on resume.',note:'The loss spike from 2.10 to 2.61 is a synthetic illustration.',sources:['ckptrecipe']},
    {domain:'Batched generation padding',status:'grounded',claim:'Decoder-only models generating a padded batch need left padding, because new tokens are appended after the last position of each row.',note:'The prompt lengths in the Code Lab log are synthetic.',sources:['hfpadside']},
    {domain:'Data-parallel checkpoints',status:'grounded',claim:'With DDP every rank holds the same weights, so a checkpoint is saved from one process and a barrier keeps the others waiting until it is written.',note:'The 9-minute save on 64 GPUs is a synthetic illustration.',sources:['ddpsave']},
    {domain:'Added tokens',status:'grounded',claim:'After tokens are added to a tokenizer, the model\'s embedding matrix has to be resized to the new vocabulary size before those ids can be looked up.',note:'The vocabulary sizes in the Code Lab bug are synthetic.',sources:['hfresize']},
    {domain:'Cross-entropy input',status:'grounded',claim:'PyTorch cross-entropy applies log-softmax itself and expects unnormalized logits, so passing probabilities softmaxes them twice.',note:'The loss and gradient values in the Code Lab bug are synthetic.',sources:['ptcrossent']},
    {domain:'Functional dropout',status:'grounded',claim:'torch.nn.functional.dropout defaults to training=True, so it stays active in eval mode unless the module passes its own training flag.',note:'The eval scores in the Code Lab bug are synthetic.',sources:['ptfdropout']},
    {domain:'Attention mask convention',status:'grounded',claim:'In scaled_dot_product_attention a boolean mask value of True means the key takes part in attention; a float mask is added to the scores.',note:'The NaN row in the Code Lab bug illustrates a fully masked softmax.',sources:['ptsdpa']},
    {domain:'Clipping under a GradScaler',status:'grounded',claim:'With a GradScaler, gradients must be unscaled with scaler.unscale_(optimizer) before clip_grad_norm_, or the threshold is compared with scaled gradients.',note:'The loss scale and gradient norms in the Code Lab bug are illustrative.',sources:['ptampclip']},
    {domain:'Timing GPU work',status:'grounded',claim:'CUDA operations run asynchronously, so wall-clock timings need torch.cuda.synchronize() or CUDA events to be accurate.',note:'The 3.1 ms and 61 ms in the Code Lab bug are synthetic.',sources:['ptcudasem']},
    {domain:'Checkpoint device placement',status:'grounded',claim:'torch.load moves tensors back to the device they were saved from unless map_location says otherwise.',note:'The eight copies on GPU 0 in the Code Lab bug illustrate a multi-GPU resume.',sources:['ptload']},
    {domain:'Gradients under no_grad',status:'grounded',claim:'Inside torch.no_grad() results have requires_grad=False even when their inputs require grad, so a loss computed there cannot be backpropagated.',note:'The failing training step in the Code Lab bug is illustrative.',sources:['ptnograd']},
    {domain:'Splitting attention heads',status:'grounded',claim:'Tensor.view returns the same data with a new shape and does not reorder elements, so splitting heads needs view(B, T, H, D) followed by a transpose.',note:'The 3.4 and 2.9 losses in the Code Lab bug are synthetic.',sources:['ptview']},
    {domain:'bfloat16 precision',status:'grounded',claim:'bfloat16 has a machine epsilon of 0.0078125, about 2 to 3 decimal digits, so long sums lose small additions unless they accumulate in float32.',note:'The 20,000-step epoch in the Code Lab bug is illustrative.',sources:['ptfinfo']},
    {domain:'Merging heads after transpose',status:'grounded',claim:'view only works when the new shape is compatible with the tensor\'s existing strides; after a transpose, contiguous() or reshape is needed to copy the data before merging dimensions.',note:'The attention merge in the Code Lab bug is illustrative.',sources:['ptview','ptcontig']},
    {domain:'In-place ops and autograd',status:'grounded',claim:'Autograd keeps a version counter on tensors it saves for backward and raises an error at backward if one was modified in place.',note:'The gated MLP in the Code Lab bug is illustrative.',sources:['ptautograd']},
    {domain:'Data-parallel gradient averaging',status:'grounded',claim:'all_reduce with ReduceOp.SUM leaves the sum on every rank; DistributedDataParallel averages gradients across ranks, so a hand-written sync must divide by world size.',note:'The eight-rank run in the Code Lab bug is illustrative.',sources:['ptallreduce']},
    {domain:'Attention softmax axis',status:'grounded',claim:'softmax normalizes along the dimension it is given, so attention weights sum to 1 per query only when it runs over the key dimension.',note:'The weight sums in the Code Lab bug are illustrative.',sources:['ptsoftmax']},
    {domain:'Tied input and output embeddings',status:'grounded',claim:'Language models can share one matrix between the input embedding and the output projection, which removes a vocabulary-by-width block of parameters.',note:'The 38.6 million figure is 50,257 tokens times a width of 768.',sources:['tiepaper']},
    {domain:'Classifier predictions',status:'grounded',claim:'argmax returns the indices of the maximum values along the given dimension, so per-example predictions come from the class dimension.',note:'The batch of 256 and 10 classes in the Code Lab bug are illustrative.',sources:['ptargmax']},
    {domain:'Data-parallel sharding',status:'grounded',claim:'DistributedSampler restricts each process to its own subset of the dataset, so data-parallel ranks read different examples.',note:'The 1.2 million examples and eight ranks in the Code Lab bug are illustrative.',sources:['distsampler']},
    {domain:'Fine-tuning on completions',status:'grounded',claim:'Supervised fine-tuning can compute the loss on completion tokens only, with prompt labels set to the ignore index.',note:'The stuck answer loss in the Code Lab bug is illustrative.',sources:['trlsft']},
    {domain:'Greedy decoding',status:'grounded',claim:'Sampling draws from a probability distribution that must be finite and non-negative; greedy decoding takes the most likely token instead.',note:'Temperature 0 as greedy is a common convention; the three differing runs are illustrative.',sources:['multinomial']},
    {domain:'End-of-sequence stopping',status:'grounded',claim:'Generation stops when the model produces an end-of-sequence token, with a maximum length as a cap.',note:'The 256-token cap and 64 answers in the Code Lab bug are illustrative.',sources:['hfgenerate']},
    {domain:'KL-penalized RLHF reward',status:'grounded',claim:'RLHF adds a per-token KL penalty from the supervised policy to the reward, so the policy is pushed to stay near it.',note:'The 40-nat drift in the Code Lab bug is illustrative.',sources:['instructgpt']},
    {domain:'Perplexity',status:'grounded',claim:'Perplexity is the exponentiated average negative log-likelihood of a sequence.',note:'The 640,000-token eval in the Code Lab bug is illustrative.',sources:['hfppl']},
    {domain:'Layer normalization',status:'grounded',claim:'LayerNorm computes its mean and standard deviation over the last dimensions named by normalized_shape, so a transformer normalizes each token over its feature width.',note:'The 1,024 positions and 768 width in the Code Lab bug are illustrative.',sources:['ptlayernorm']},
    {domain:'Residual connections',status:'grounded',claim:'Residual connections add a block\'s input to its output, and they made much deeper networks trainable.',note:'The 48 layers and gradient size in the Code Lab bug are illustrative.',sources:['resnet']},
    {domain:'Position embeddings',status:'grounded',claim:'An embedding is a lookup table indexed by integers, so every index must be below the number of rows.',note:'The 1,024-row table in the Code Lab bug is illustrative.',sources:['ptembedding']},
    {domain:'Nucleus sampling',status:'grounded',claim:'Nucleus (top-p) sampling draws from the smallest set of most likely tokens whose cumulative probability reaches p.',note:'p = 0.9 in the Code Lab bug is a common setting, not a rule.',sources:['holtzman']},
    {domain:'Mean pooling',status:'grounded',claim:'Sentence-BERT derives a fixed-size sentence embedding by mean pooling the token outputs.',note:'Dividing by real tokens rather than padding follows the standard masked mean; the recall figures in the Code Lab bug are illustrative.',sources:['sbert']},
    {domain:'Grouped-query attention',status:'grounded',claim:'Grouped-query attention divides query heads into groups that each share a single key and value head.',note:'The 32 and 8 head counts and the perplexities in the Code Lab bug are illustrative.',sources:['gqa']},
    {domain:'RMS normalization',status:'grounded',claim:'RMSNorm rescales each input by its root mean square and drops the mean subtraction of layer norm.',note:'The RMS values in the Code Lab bug are illustrative.',sources:['rmsnorm']},
    {domain:'SwiGLU',status:'grounded',claim:'SwiGLU feed-forward layers multiply a Swish-activated projection element by element with a second linear projection.',note:'The losses in the Code Lab bug are illustrative.',sources:['gluvariants']},
    {domain:'Sampling temperature',status:'grounded',claim:'Sampling temperature divides the logits before the softmax, so values below 1 sharpen the distribution.',note:'The temperatures in the Code Lab bug are common settings, not rules.',sources:['holtzman']},
    {domain:'PPO clipping',status:'grounded',claim:'PPO\'s clipped objective takes the minimum of the clipped and unclipped terms, a pessimistic bound on the improvement.',note:'eps = 0.2 matches a setting used in the paper; the ratios in the Code Lab bug are illustrative.',sources:['ppo']},
    {domain:'Distillation temperature',status:'grounded',claim:'Distillation with softened targets multiplies the soft loss by T squared, because softening scales its gradients by 1/T squared.',note:'T = 4 in the Code Lab bug is illustrative.',sources:['distill']},
    {domain:'LoRA scaling',status:'grounded',claim:'LoRA adds a trainable low-rank update to frozen weights and scales it by alpha divided by the rank.',note:'Rank 8 and alpha 16 are common settings; the epochs and percentages in the Code Lab bug are illustrative.',sources:['lora']},
    {domain:'Stable softmax',status:'grounded',claim:'Softmax is unchanged by subtracting a constant from every input, and subtracting the maximum avoids overflow in the exponentials.',note:'The 88.7 limit is float32\'s; the step and row counts in the Code Lab bug are illustrative.',sources:['dlbook']},
    {domain:'KV cache',status:'grounded',claim:'During decoding, attention keys and values of earlier positions are cached and the new token\'s are appended at each step.',note:'The (batch, heads, sequence, head_dim) layout is a common convention; the error message is illustrative.',sources:['pope','vllm']},
    {domain:'Int8 quantization',status:'grounded',claim:'Absmax int8 quantization scales values so the largest magnitude maps to 127 and rounds the scaled values to integers.',note:'Production methods use finer-grained scales and outlier handling; the perplexities in the Code Lab bug are illustrative.',sources:['llmint8']},
    {domain:'Contrastive loss',status:'grounded',claim:'CLIP trains image and text encoders with a cross-entropy over in-batch similarities whose targets are the matching pairs.',note:'Batch 256 and temperature 0.07 are illustrative; CLIP learns its temperature.',sources:['clipnet']},
    {domain:'GRPO advantage',status:'grounded',claim:'GRPO computes each sampled answer\'s advantage by normalizing its reward with the mean and standard deviation of its group.',note:'The epsilon guard is common implementation practice; the step and group size in the Code Lab bug are illustrative.',sources:['grpo']},
    {domain:'Rotary position embeddings',status:'grounded',claim:'Rotary embeddings rotate pairs of query and key features by position-dependent angles, so their dot product depends on relative position.',note:'The perplexities in the Code Lab bug are illustrative.',sources:['rope']},
    {domain:'Top-k sampling',status:'grounded',claim:'Top-k sampling keeps only the k most likely next tokens and samples among them.',note:'k = 50 in the Code Lab bug is a common setting; the sample counts are illustrative.',sources:['topkfan']},
    {domain:'Reward model loss',status:'grounded',claim:'Reward models are trained on human comparisons with a loss on the log-sigmoid of the reward difference between the preferred and the other answer.',note:'The scores and accuracy in the Code Lab bug are illustrative.',sources:['instructgpt','summarize']},
    {domain:'Repetition penalty',status:'grounded',claim:'The CTRL repetition penalty discounts the scores of tokens that were already generated.',note:'Penalty 1.3 is close to the value suggested in the paper; the logits in the Code Lab bug are illustrative.',sources:['ctrl']},
    {domain:'Initialization scale',status:'grounded',claim:'The scale of the initial weights decides whether activations and gradients stay in a workable range as they pass through many layers.',note:'Standard deviation 0.02 matches common GPT-style practice; the losses in the Code Lab bug are illustrative.',sources:['glorot']},
    {domain:'Adam second moment',status:'grounded',claim:'Adam scales each update by the square root of a running average of squared gradients.',note:'The betas in the Code Lab bug are common choices; the failure is illustrative.',sources:['adam']},
    {domain:'DPO loss',status:'grounded',claim:'DPO trains on preference pairs by increasing the policy-to-reference log-ratio of the preferred answer relative to the dispreferred one.',note:'The preference accuracies in the Code Lab bug are illustrative.',sources:['dpo']},
    {domain:'SLOs / error budgets',status:'grounded',claim:'Error budgets are used to balance reliability and release velocity.',note:'The simulator’s concrete SLO targets and budget burn are game values, not prescribed production targets.',sources:['sre']},
    {domain:'Incidents',status:'synthetic',claim:'Incident telemetry and answer choices are constructed scenarios.',note:'They are designed to teach evidence-based diagnosis; the exact metric values are not claims about a specific real incident.',sources:[]},
    {domain:'Capability / eval scores',status:'synthetic',claim:'Capability index, migrated model scores, data-mixture projections and experiment deltas are simulated.',note:'They should be read as gameplay feedback, not empirical benchmark predictions.',sources:[]},
    {domain:'Company finance',status:'game',claim:'Funding thresholds, valuation, burn, dilution and compute grants are gameplay abstractions.',note:'They create strategic pressure but are not financial forecasts or typical financing terms.',sources:[]},
    {domain:'Board governance',status:'game',claim:'Board votes, control risk, vetoes and CEO confidence are compressed governance mechanics.',note:'Vote probabilities, fiduciary posture effects and founder-control scores are fictional game rules, not legal advice or a model of any specific company charter.',sources:[]},
    {domain:'Policy / regulation',status:'game',claim:'Jurisdictions, export exposure and access-policy outcomes are fictional strategic scenarios.',note:'Atlantic Union, Pacific Federation and Growth Bloc are invented jurisdictions. Scores and outcomes do not encode current law, export-control rules or compliance requirements.',sources:[]},
    {domain:'Public communications',status:'game',claim:'Media sentiment, public trust, transparency and testimony outcomes are game state.',note:'The direction of reputation tradeoffs is narrative simulation; response effects and percentages are not empirical communications research.',sources:[]},
    {domain:'Dedicated AI safety / security',status:'gap',claim:'The current live main runtime does not load dedicated AI-safety or security gameplay modules.',note:'This audit does not claim coverage for systems that are absent from the live runtime. Those modules require a separate fact-check when they are integrated.',sources:[]}
  ];
  g.REALISM_SOURCES=SOURCES10;g.REALISM_AUDIT=AUDIT;

  function ensure(){state.realismAudit ||= {version:VERSION,moeMigrationDone:false};state.realismAudit.version=VERSION;return state.realismAudit}
  const basePhysics=g.trainingPhysics;
  if(typeof basePhysics==='function')g.trainingPhysics=function(t){
    const computeParamsB=Number(t?.activeB||t?.paramsB||0),tokens=Number(t?.tokensB||0)*1e9,params=computeParamsB*1e9;
    const flops=6*params*tokens;
    const baseGpuHours=Math.ceil(flops/(EFFECTIVE_H100_FLOPS*3600));
    const techBoost=(hasTech('flash')?0.08:0)+(hasTech('fp8')?0.14:0)+(hasTech('3d')?0.05:0);
    const gpuHours=Math.ceil(baseGpuHours/(1+techBoost));
    const target=(t?.paramsB||0)<2?262144:(t?.paramsB||0)<10?1048576:4194304;
    const batch=Math.max(262144,Math.round(target/8192)*8192),steps=Math.ceil(tokens/batch);
    return {flops,gpuHours,batch,steps,tokens:steps*batch,techBoost,computeParamsB,totalParamsB:t?.paramsB||0,activeParamsB:t?.activeB||null,effectiveH100TFLOPS:EFFECTIVE_H100_FLOPS/1e12,flopsMethod:t?.activeB?'6 × active-parameter proxy × tokens':'6 × parameters × tokens',teachingApproximation:true};
  };

  function migrateActiveMoe(){
    const a=ensure(),r=state.activeRun;if(a.moeMigrationDone||!r||r.tier!=='moe')return;a.moeMigrationDone=true;
    const t=typeof MODEL_TIERS!=='undefined'?MODEL_TIERS.find(x=>x.id==='moe'):null;if(!t)return;const old=Number(r.physics?.gpuHours||0),fresh=g.trainingPhysics(t);r.physics=fresh;
    if(old>fresh.gpuHours){const refund=old-fresh.gpuHours;state.compute=(state.compute||0)+refund;log?.(`⚙ Realism migration: sparse-MoE compute now uses active parameters; refunded ${fmt(refund,0)} simulated H100h.`)}
    save?.();
  }

  function sourceLinks(keys){return (keys||[]).map(k=>{const s=SOURCES10[k];return s?`<a href="${s.url}" target="_blank" rel="noopener">${s.title}</a>`:''}).join('')}
  function realismPage(){
    const counts=AUDIT.reduce((m,x)=>(m[x.status]=(m[x.status]||0)+1,m),{});
    return `<div class="realism-shell"><header class="realism-head"><div><div class="eyebrow">ITEM 10 · FACT-CHECKED SIMULATION</div><h1>Technical Realism Audit</h1><p>This simulator separates primary-source-grounded concepts from teaching approximations, synthetic scenarios, deliberate gameplay abstractions, and known coverage gaps.</p></div><button onclick="realismClose()">Return to company</button></header><section class="realism-summary"><div><span>Grounded</span><b>${counts.grounded||0}</b></div><div><span>Corrected</span><b>${counts.corrected||0}</b></div><div><span>Approximations</span><b>${counts.approx||0}</b></div><div><span>Synthetic / game</span><b>${(counts.synthetic||0)+(counts.game||0)}</b></div><div><span>Coverage gaps</span><b>${counts.gap||0}</b></div></section><main class="realism-grid">${AUDIT.map(x=>`<article class="realism-card ${x.status}"><header><span>${x.domain}</span><b>${x.status}</b></header><h3>${x.claim}</h3><p>${x.note}</p>${x.sources?.length?`<footer>${sourceLinks(x.sources)}</footer>`:''}</article>`).join('')}</main><section class="realism-method"><h2>Interpretation rule</h2><p><b>Grounded</b> means the concept matches the cited source. <b>Approximation</b> means the direction/formula is useful but incomplete. <b>Synthetic</b> means the scenario or number was authored for gameplay. <b>Game</b> means the mechanic intentionally compresses organizational, legal or financial reality. <b>Gap</b> means the live runtime does not currently contain the system needed for a meaningful audit.</p></section></div>`
  }
  g.realismOpen=()=>{state.view='realism';save();render()};
  g.realismClose=()=>{state.view='company';save();render()};

  function note(host,text){if(!host||host.querySelector(':scope > .realism-inline-note'))return;const n=document.createElement('div');n.className='realism-inline-note';n.textContent=text;host.appendChild(n)}
  function annotate(){
    if(!state?.started||state.view==='realism')return;
    document.querySelectorAll('.tech-node small').forEach(s=>{if(s.textContent.trim().startsWith('Requires '))s.textContent=s.textContent.replace(/^Requires /,'Lab prerequisite: ')});
    note(document.querySelector('.tech.panel'),'Research-tree edges are lab progression prerequisites, not claims that one technology universally requires another.');
    const moe=[...document.querySelectorAll('.tier')].find(x=>x.textContent.includes('8×22B MoE'));if(moe){const b=moe.querySelector('b');if(b)b.textContent='176B total · 44B active/token';note(moe,'Sparse-MoE compute uses an active-parameter proxy; routing/communication overhead remains simplified.')}
    const sim=document.querySelector('.sim-note');if(sim&&state.activeRun){const p=state.activeRun.physics||{};sim.textContent=`Training FLOPs: ${p.flopsMethod||'6 × parameters × tokens'}; H100h uses ${p.effectiveH100TFLOPS||330} TFLOP/s effective throughput. Teaching approximation, not peak hardware throughput.`}
    document.querySelectorAll('.de-card').forEach(card=>{const text=card.textContent;if(/Projected capability pressure/i.test(text))note(card,'Synthetic projection: these score responses are gameplay curves, not empirical scaling laws.');if(/DEDUP ENGINEERING/i.test(text))note(card,'Dedup percentages and rare-pattern-loss curves are synthetic; real thresholds must be calibrated to the corpus and matching method.');if(/SLICE-LEVEL EVALS/i.test(text))note(card,'Overlap values are simulated. The 5% quarantine cutoff is a lab policy for the game, not an industry-standard contamination threshold.')});
    document.querySelectorAll('.lab-panel').forEach(card=>{if(/LATEST EVAL/i.test(card.textContent))note(card,'Historical/migrated capability scores are synthetic unless a specific recorded eval artifact says otherwise.');if(/EXPERIMENT NOTEBOOK/i.test(card.textContent))note(card,'Experiment outcomes and deltas are simulated gameplay results; use them to practice experimental reasoning, not as real performance estimates.')});
    note(document.querySelector('.code-shell'),'The debugging concepts are grounded, but tests, rank logs, faults and launcher commands are deterministic teaching simulation. Real multi-node torchrun needs scheduler/rendezvous-specific configuration.');
    note(document.querySelector('.arch-shell'),'Architecture tradeoff directions are educationally plausible; lock-in, reliability, migration time, cash and risk multipliers are synthetic gameplay values.');
    document.querySelectorAll('.qb-shell,.fs-shell').forEach(card=>note(card,'Capital, valuation, runway and financing numbers are strategic gameplay abstractions rather than typical financing terms or forecasts.'));
    note(document.querySelector('.gv-shell'),'Board composition and control matter in real companies, but vote probabilities, founder-control risk, veto logic and fiduciary effects here are fictional governance mechanics—not legal advice.');
    note(document.querySelector('.policy-shell'),'All jurisdictions and policy coefficients on this screen are fictional. Do not treat this simulator as a statement of current law, export controls, licensing requirements or market-access rules.');
    note(document.querySelector('.cm-shell'),'Media, trust and testimony percentages are narrative gameplay variables rather than empirical predictions about communications outcomes.');
    document.querySelectorAll('.slo-shell').forEach(card=>note(card,'SLO/error-budget concepts are grounded in SRE practice; the specific targets and burn values here are game parameters.'));
    const shell=document.querySelector('.game-shell');if(shell&&!shell.querySelector('.realism-launch')){const b=document.createElement('button');b.className='realism-launch';b.onclick=g.realismOpen;b.innerHTML='<span>REALISM AUDIT</span><b>Primary sources + approximation labels</b><small>See what is grounded, synthetic, simplified, or not yet covered →</small>';shell.appendChild(b)}
  }

  const baseRender=g.render;
  if(typeof baseRender==='function')g.render=function(){ensure();migrateActiveMoe();if(state.view==='realism'){document.getElementById('app').innerHTML=realismPage();return}const out=baseRender();requestAnimationFrame(annotate);return out};
  ensure();migrateActiveMoe();requestAnimationFrame(annotate);
})();