# Published measurements on sub agent delegation

Research for the Umbra sub agent design. Every item below was opened through a page fetch tool on 2026-12-13. That tool returns a summary of the page produced by a small model, not the raw page text, and it limits direct quotes. Numbers were therefore read from the summarizer's extraction of the primary page. Where two sources disagree, or the page itself disagrees with its own text, the report says so.

Labels: `[PRIMARY url]` the original page was opened. `[SECONDARY url]` the number came from a search result snippet or a page that quotes the original. `[NOT VERIFIED]` no source confirmed it.

Two conventions used in the numbers. Percent changes in the Kim paper are relative to the single agent score. Percentages from vendors are the vendors' own and were not reproduced by anyone else unless stated.

---

## A. Does splitting work across agents help or hurt?

### A1. Anthropic, "How we built our multi agent research system" (2025)
[PRIMARY https://www.anthropic.com/engineering/multi-agent-research-system]

- The 90.2% figure: a multi agent system with Claude Opus 4 as the lead and Claude Sonnet 4 as sub agents "outperformed single agent Claude Opus 4 by 90.2% on our internal research eval". The task is open ended web research. The post says the initial test set was about 20 queries. The metric is an internal rubric score and is not a public benchmark.
- Token multipliers: agents use about 4x the tokens of chat. Multi agent systems use about 15x the tokens of chat.
- Variance: on BrowseComp, three factors explain 95% of performance variance. Token usage alone explains 80%. Tool call count and model choice are the other two.
- Parallelism: parallel tool calling cut research time by up to 90% on complex queries. The lead launches 3 to 5 sub agents in parallel and each sub agent uses 3 or more tools in parallel.
- Scaling effort rules written into the lead's prompt: simple fact finding gets 1 agent with 3 to 10 tool calls. Direct comparisons get 2 to 4 sub agents with 10 to 15 calls each. Complex research gets more than 10 sub agents with clearly divided responsibilities.
- Delegation brief guidance: each sub agent needs "an objective, an output format, guidance on the tools and sources to use" and clear task boundaries.
- Failure of vague briefs: an instruction such as "research the semiconductor shortage" led sub agents to misinterpret the task or to duplicate each other's searches. Early lead agents also spawned up to 50 sub agents for simple queries.
- Which tasks fit: tasks with heavy parallelization, information that exceeds one context window, and many complex tools. The post says most coding tasks have fewer truly parallelizable parts than research, so they fit worse.
- Other: a rewrite of tool descriptions cut task completion time by 40%. Context is truncated beyond 200,000 tokens.
- Read for Umbra: the 90.2% is a comparison on a breadth first research task, with a very strong lead. The token variance finding says a large share of the multi agent gain is spending more tokens. The post is a vendor statement and the eval is internal.

### A1b. Anthropic, "Building multi agent systems: when and how to use them"
[PRIMARY https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them]

- "Multi agent implementations typically use 3-10x more tokens than single agent approaches."
- Isolation pays off when a subtask adds more than 1,000 tokens and most of them are irrelevant. The worked example: an order history lookup adds 2,000 or more tokens and the main agent needs 50 to 100 of them.
- Tool selection struggles at "often 20+" tools. Another passage says 15 to 20 or more tools is a sign to consider splitting.
- Three situations where it helps: context protection, parallelization, specialization. On parallelization: "the primary benefit of parallelization is thoroughness, not speed."
- When it hurts: more failure points, duplicated context, handoff summaries, and total time that often rises despite parallelism. Splitting by role (planner, implementer, tester, reviewer) causes a "telephone game". In one experiment sub agents spent more tokens on coordination than on work.
- Split by context boundary. Good splits: independent research paths, components with clean interfaces, blackbox verification. Poor splits: sequential phases of the same work, tightly coupled components, work needing shared state.
- A verification sub agent "consistently works well across domains". The failure mode is "early victory", where the verifier runs a few tests and declares success. The post says a more capable orchestrator such as Opus 4.5 can sometimes verify work itself.
- The post advises "start with the simplest approach that works".
- All numbers here are vendor statements without an experiment attached. The 3 to 10x range has no method given.

### A2. Cognition, "Don't Build Multi Agents" (Walden Yan, 2025.06.12)
[PRIMARY https://cognition.com/blog/dont-build-multi-agents] (the cognition.ai URL redirects here)

- Principle 1: "Share context, and share full agent traces, not just individual messages."
- Principle 2: "Actions carry implicit decisions, and conflicting decisions carry bad results."
- Example: a parent splits a Flappy Bird clone into a background and a bird. One sub agent builds a Super Mario style background and the other builds a bird that does not match. The final step must combine two miscommunications. Passing the original task to each sub agent does not fully fix it because neither sees the other's work.
- Recommended design: a single threaded linear agent. For very large tasks, add a model that compresses history into key details, events and decisions. Cognition says it fine tuned smaller models for this and that it is hard to get right.
- On Claude Code, as of June 2025: it spawns sub tasks but never runs them in parallel with the main agent. Sub task agents usually answer a well defined question and do not write code because they lack the main agent's context. The benefit is that the investigation stays out of the main agent's history. The post calls the design "purposefully simple".
- Numbers: none. The post is an argument with one worked example.
- Update, Cognition "Multi Agents: What's Actually Working" (2026.04.22) [PRIMARY https://cognition.com/blog/multi-agents-working]. The central claim is that multi agent systems work when writes stay single threaded and the extra agents contribute intelligence. Three patterns: a generator and verifier review loop with the reviewer given clean context so it can "reason backward from the implementation without the spec"; a "smart friend" where a smaller primary model calls a stronger model and shares "a fork of the full context"; and a manager that spawns child agents ("map reduce and manage"). The only numbers are for Devin Review: an average of 2 bugs found per PR, about 58% of them severe. The post also says SWE-1.5 (950 tokens per second) paired with Sonnet 4.5 for planning was not strong enough as the primary model, and that SWE-1.6 reaches Opus 4.5 level on SWE-bench and closes enough of the gap for smart friend to start paying off. No measured improvement is given for the delegation patterns.
- Cognition product data, Devin Fusion, The Batch, 2026-09-25 [PRIMARY https://www.deeplearning.ai/the-batch/one-agent-works-another-directs]. A strong lead model plans, delegates with constraints and success criteria, and reviews. A cheaper model (SWE-2) does most reading, editing and testing. Briefs and results are exchanged, not full conversations. On the Artificial Analysis Coding Agent Index v1.5: lead Fable 5.1 plus SWE-2 scored 62 at $7.90 per task and 35.8 minutes. Claude Code with Fable 5.1 alone scored 62 at $12.40 and 34.8 minutes. Lead GPT-6 Astra plus SWE-2 scored 59 at $4.54 and 24.7 minutes. Codex with GPT-6 Astra alone scored 62 at $7.47 and 29.4 minutes. With Fable 5.1 the combined system used about 70% more tokens and about three times as many turns but cost about 36% less, because the worker tokens are cheaper. On Vals AI Code Migration: 57.3% at $42.00 against 54.6% at $70.97 for Fable 5.1, and 61.3% at $35.51 against 67.7% at $44.36 for GPT-6 Astra. This is a controlled style comparison of a vendor's own product, with one run configuration and no variance reported.

### A3. Cemri et al., "Why Do Multi Agent LLM Systems Fail?" (MAST)
[PRIMARY https://arxiv.org/html/2503.13657] and abstract [PRIMARY https://arxiv.org/abs/2503.13657]

- Data: 1,642 annotated traces from seven frameworks (ChatDev, MetaGPT, HyperAgent, AppWorld, AG2 MathChat, Magentic One, OpenManus), models GPT-4o, GPT-4, GPT-4o-mini, Claude 3.7 Sonnet, Qwen2.5 Coder 32B Instruct, CodeLlama 7B. Coding traces are ChatDev and MetaGPT on ProgramDev, and HyperAgent on SWE-bench Lite. The taxonomy was built from 150 traces.
- Annotator agreement: Cohen's kappa 0.88 between three human experts. The o1 based LLM annotator agrees with humans at 94% accuracy, kappa 0.77.
- 14 failure modes in three categories. Prevalence per mode as printed; the category totals are sums I took from the fetch tool's extraction and are not printed in the text it read.

| Category | Mode | Prevalence |
|---|---|---|
| FC1 System design (sum 44.2%) | 1.1 Disobey task specification | 11.8% |
| | 1.2 Disobey role specification | 1.5% |
| | 1.3 Step repetition | 15.7% |
| | 1.4 Loss of conversation history | 2.80% |
| | 1.5 Unaware of termination conditions | 12.4% |
| FC2 Inter agent misalignment (sum 32.35%) | 2.1 Conversation reset | 2.20% |
| | 2.2 Fail to ask for clarification | 6.80% |
| | 2.3 Task derailment | 7.40% |
| | 2.4 Information withholding | 0.85% |
| | 2.5 Ignored other agent's input | 1.90% |
| | 2.6 Reasoning action mismatch | 13.2% |
| FC3 Task verification (sum 23.5%) | 3.1 Premature termination | 6.20% |
| | 3.2 No or incomplete verification | 8.20% |
| | 3.3 Incorrect verification | 9.10% |

- Interventions: a workflow change in ChatDev gave +9.4% task success with the same prompt and GPT-4o. An added high level objective verification step gave +15.6% on ProgramDev. The authors say gains were not consistent and completion rates stayed low. MetaGPT had 60 to 68% fewer FC1 and FC2 failures than ChatDev but 1.56 times more FC3 failures.
- Which a parent and child coding design would hit (my reading, not the paper's): 1.1 and 2.6 (a child ignores or misreads the brief, or says one thing and does another), 2.2 (the child does not ask for the clarification it needs), 2.3 (child drifts from the task), 2.4 (child does not report what the parent needs), 1.3 and 1.5 (child loops, does not know when to stop), and all three FC3 modes (parent accepts the child's claim of success without checking). The paper's systems are role playing multi agent chats, which differ from a one way parent and child call.

### A4. Kim et al., "Towards a Science of Scaling Agent Systems" (arXiv 2512.08296)
[PRIMARY https://arxiv.org/html/2512.08296] (version 2, revised 2026-04-08; abstract page and summary [SECONDARY https://research.google/blog/towards-a-science-of-scaling-agent-systems-when-and-why-agent-systems-work/])

The fetch tool read only the first 100,000 of 190,814 characters, so appendix material is unread.

- Setup: single agent versus four multi agent architectures (Independent, Decentralized, Centralized, Hybrid). Models: GPT-5 nano, mini and full; Gemini 2.0 Flash, 2.5 Flash, 2.5 Pro; Claude Sonnet 3.7, 4, 4.5 (Sonnet 3.7 excluded from SWE-bench Verified and Terminal Bench). Benchmarks: BrowseComp Plus, Finance Agent, PlanCraft, Workbench, SWE-bench Verified, Terminal Bench. 260 configurations. All systems matched to about 4,800 reasoning tokens per trial. Centralized means an orchestrator delegating to workers, which is the parent and child shape.
- Results by task, relative change against the single agent:
  - Finance Agent (parallelizable): Centralized +80.8% (0.631 against 0.349), Decentralized +74.5%, Hybrid +73.1%.
  - Workbench: Decentralized +5.6%, Centralized and Hybrid -1.2%.
  - BrowseComp Plus: Decentralized +9.2%, Centralized +0.2%.
  - PlanCraft (sequential): Hybrid -39.1%, Decentralized -41.5%, Centralized -50.3%, Independent -70.0%.
  - SWE-bench Verified: Hybrid -2.1%, Centralized -3.1%, Decentralized -5.4%, Independent -14.9%.
  - Terminal Bench: Independent +1.7%, Centralized -19.2%.
  - Averaged across all multi agent results: -0.3% (95% confidence interval -58.7% to +77.2%).
- A search result snippet [SECONDARY https://www.ajayk.sh/blog/multi-agent-systems-when-they-help-2026/ via search] says the SWE-bench and Terminal Bench intervals used n = 20 instances. I could not confirm this in the paper text I read. Treat the coding rows as noisy.
- Error amplification (trace level): single 1.0, Independent 17.2, Decentralized 7.8, Centralized 4.4, Hybrid 5.1. The regression finds the error amplification effect not significant (p = 0.658). The paper attributes differences mainly to efficiency and overhead.
- Overhead: success rate, overhead, turns, success per 1,000 tokens. Single agent 0.466, 0%, 7.2 turns, 67.7. Independent 0.370, 58%, 11.4, 42.4. Decentralized 0.477, 263%, 26.1, 23.9. Centralized 0.463, 285%, 27.7, 21.5. Hybrid 0.452, 515%, 44.3, 13.6.
- Capability saturation: the single agent baseline times log(1 + agents) has a negative coefficient (beta -0.236, p = 0.004). Tasks where the single agent already scores above about 45% see negative returns from adding agents.
- Tool count: the efficiency and tools interaction has beta -0.096 (p = 0.002). Tasks with 4 or fewer tools show negligible effects (change in performance under 0.05).
- Predictive rule: a regression on model capability index, task features and architecture. Cross validated R squared 0.413 with the paper's recommended capability index (0.373 with the Intelligence Index). It selects the best architecture for 87% of held out configurations, against 20% for random choice and 54% for a capability only model. The R squared of 0.41 is moderate and the rule is fitted to six benchmarks.
- Read for Umbra: the controlled coding results (SWE-bench Verified, Terminal Bench) are all flat or negative for orchestrated multi agent against one agent at equal token budget. The benefit appears where the work decomposes into independent pieces (Finance Agent).

### A5. Gao et al., "Single agent or Multi agent Systems? Why Not Both?" (arXiv 2505.18286, 2025-05-23)
[PRIMARY https://arxiv.org/html/2505.18286v1]

- Claim: the accuracy gain of multi agent systems shrinks as the base model gets stronger. Table 2 (single agent, multi agent, gap as the paper reports it):
  - HumanEval with MetaGPT: ChatGPT in the original paper 67.0 to 87.7; Gemini 2.0 Flash 90.2 to 93.2.
  - MBPP with Self Collaboration: ChatGPT 52.2 to 68.2; Gemini 2.0 Flash 79.6 to 80.8.
  - GSM8K with Math Debate: ChatGPT 77 to 85; Gemini 2.0 Flash 93.8 to 94.6.
  - The paper summarizes the gain as falling from 10% to 3%. The "reported gap" column in the paper does not equal the raw differences (87.7 minus 67.0 is 20.7, printed as 10.7). I report the raw table values.
- Token cost (Table 3, average per request, multi agent to single agent ratio of prefill tokens): MBPP 5.05x, HumanEval 5.14x, DS1000 4.42x, BigCodeBench Hard 14.82x, BigCodeBench 8.65x, GSM8K 34.66x, AIME 220.22x, FinRobot 9.00x, HoVer 1.20x. Decode ratios run from 2.10x to 21.64x. The text says "4 to 220x" prefill but the HoVer row is 1.20x.
- Hybrid methods: a router that sends each request to single or multi agent ("agent routing"), and a cascade that tries the single agent first. Routing: "2% better accuracy at 50% cost" against the multi agent baseline on GSM8K plus AIME. Cascade accuracy, single, multi, cascade: HumanEval 90.2, 93.3, 94.5; MBPP 79.6, 80.8, 84.4; DS1000 62.9, 62.3, 71.2; BigCodeBench 47.4, 46.0, 54.9; BigCodeBench Hard 22.3, 23.0, 32.4; GSM8K 94.0, 93.6, 94.8; AIME 25.0, 38.3, 38.3.
- Internal inconsistency: the abstract says cost drops "by up to 20%", the introduction and conclusion say up to 88.1%. The abstract's 12% accuracy gain exceeds the largest gap in Table 4 (about 10 points).
- The compared multi agent systems are code generation and math pipelines (MetaGPT, Self Collaboration, Debate) on single turn benchmarks. They are not tool calling repository agents.
- Later papers on the shrinking benefit: Kim et al. above (the 45% saturation threshold). I did not find a separate 2025 or 2026 paper that isolates the effect for coding agents. [NOT VERIFIED beyond these two.]

### A6. LangChain, "Benchmarking Multi Agent Architectures" (2025)
[PRIMARY https://www.langchain.com/blog/benchmarking-multi-agent-architectures]

- Setup: a modified tau bench, first 100 retail examples, plus six distractor domains (home improvement, tech support, pharmacy, automotive, restaurant, Spotify), each with 19 tools and a wiki that the task does not need. Model: gpt-4o throughout.
- Single agent: score falls sharply with two or more distractor domains. With one distractor domain it is slightly better than the multi agent setups. Single agent token use rises steadily as domains are added. Swarm and supervisor token use stays roughly flat. Supervisor uses more tokens than swarm. Swarm slightly beats supervisor everywhere.
- No numeric scores or token counts appear in the text. They are in charts that were not readable. The only number: supervisor changes produced a "nearly 50% increase in performance".
- What fixed the supervisor: removing handoff messages from sub agent state, a `forward_message` tool so the supervisor passes a sub agent's answer through without paraphrasing it (the paraphrase, which the post calls "translation", was a source of errors), and tool naming (`delegate_to_` against `transfer_to_`, no result given).
- Read for Umbra: the benefit of splitting here is isolating irrelevant tools from the main context. This matches the Kim finding on tool heavy tasks and the Anthropic 20 or more tools rule.

### A7. Coding benchmarks: sub agents or several agents against one agent, same model
Controlled comparisons that isolate sub agent delegation in a coding agent on SWE-bench Verified, SWE-bench Pro or Terminal Bench: I found one, Kim et al., and no other. [NOT VERIFIED that none exist; my searches did not find another.]

- Kim et al. (A4): centralized orchestrators on SWE-bench Verified -3.1% and on Terminal Bench -19.2% against a single agent at matched budget. [PRIMARY https://arxiv.org/html/2512.08296]
- Warp, SWE-bench Verified, 71% (later 75.8%) [PRIMARY https://www.warp.dev/blog/swe-bench-verified]. Warp says it tried dedicated testing and reasoning agents, a planning and context gathering agent, and a best of k system that produced several diffs and chose one. It submitted a single agent, single attempt. It gives no numbers for the variants. Its reasons: "most consistent, reliable architecture" and better context window preservation. This is an anecdote from a vendor.
- Trae Agent (arXiv 2507.23370) [PRIMARY https://arxiv.org/html/2507.23370v1]. This is test time scaling by several attempts and a selector agent, not delegation. Pass@1 on SWE-bench Verified: full system 62.27% (Gemini 2.5 Pro), 66.40% (Claude 3.7 Sonnet), 59.00% (GPT-4.1), 65.67% (mixture of the three). Removing the selector agent and using Augment's ensembler: 59.80, 64.60, 57.20, 61.80. Removing majority voting: 59.60, 63.60, 57.40, 62.60. Removing pruning: 58.40, 63.60, 56.20, 61.80. No cost or token numbers are reported. The abstract elsewhere reports a 75.20% leaderboard result [SECONDARY via search]. It shows that multiple attempts and selection help, and costs several times the tokens. It says nothing about parent and child delegation.
- Augment, Claude 3.7 plus o1, 65.4% on SWE-bench Verified (2025-03-31) [SECONDARY https://www.augmentcode.com/blog/1-open-source-agent-on-swe-bench-verified-by-combining-claude-3-7-and-o1]. A single driver agent plus an o1 ensembler that picks among candidates. The post says scores are driven mostly by the base model and that prompt tuning saturates. Not opened beyond the search snippet.
- MASAI (28.33% on SWE-bench Lite) [PRIMARY https://arxiv.org/abs/2406.11638], CodeR (28.33% on SWE-bench Lite, one submission) [PRIMARY https://arxiv.org/abs/2406.01304], HyperAgent (abstract gives no numbers) [PRIMARY https://arxiv.org/abs/2409.16299]. The abstracts report no single agent baseline with the same model. [NOT VERIFIED] whether the full papers contain one.
- Anthropic on Opus 4.5 [PRIMARY https://www.anthropic.com/news/claude-opus-4-5]: describes the model as "very effective at managing a team of subagents". A footnote gives a BrowseComp Plus result of 70.48% without a combination of techniques and 85.30% with it. The combination is context management, memory and sub agents together, so the sub agent share is not separable. No coding benchmark number for sub agents is given. Opus 4.5 at medium effort matches Sonnet 4.5's best SWE-bench Verified score with 76% fewer output tokens (a model effect, not a delegation effect).
- Anthropic on Haiku 4.5 [PRIMARY https://www.anthropic.com/news/claude-haiku-4-5]: Sonnet 4.5 can "break down a complex problem into multi step plans, then orchestrate a team of multiple Haiku 4.5s". Haiku 4.5 scores 73.3% on SWE-bench Verified (average of 50 trials), at $1 and $5 per million input and output tokens against $3 and $15 for Sonnet. No delegation result is given.
- Factory Droid, Refact, OpenHands: not checked. [NOT VERIFIED]
- Morph WarpGrep and Cognition SWE-grep are search sub agents and are in D below. They are the closest thing to a controlled coding result for one kind of delegation.

### A8. Recursive Language Models (Zhang, Kraska, Khattab; arXiv 2512.24601)
[PRIMARY https://arxiv.org/html/2512.24601v2] (read first 100,000 of 140,932 characters)

- Mechanism: the long prompt is placed in a code environment as a variable. The root model writes code to inspect and slice it and calls an LM on snippets. Maximum recursion depth is one: sub calls are plain LM calls. GPT-5 (medium reasoning) with GPT-5 mini for sub calls; also Qwen3 Coder 480B A35B and Qwen3 8B.
- Table 1 scores (CodeQA, BrowseComp Plus with 1K documents, OOLONG, OOLONG Pairs):
  - GPT-5 base: 24.0*, 0.0*, 44.0, 0.1 (* means it sometimes hit the context limit).
  - GPT-5 summary agent: 58.0, 70.5, 46.0, 0.1.
  - GPT-5 CodeAct with BM25: 22.0*, 51.0, 38.0, 24.7.
  - GPT-5 RLM: 62.0, 91.3, 56.5, 58.0.
  - GPT-5 RLM without sub calls: 58.0, 88.0, 36.0, 43.9.
  - Qwen3 Coder base: 20.0*, 0.0*, 36.0, 0.1. Summary agent: 50.0, 38.0, 44.1, 0.31. RLM: 56.0, 44.7, 48.0, 23.1. RLM without sub calls: 66.0, 46.0, 43.5, 17.3.
  - Qwen3 8B base: 4.0*, 0.0*, 0.0*, 0.1. RLM: 26.0, 2.0, 24.0, 4.3. Fine tuned RLM: 32.0, 14.0, 32.0, 5.2. The fine tuned model improves 28.3% on average over the Qwen3 8B RLM.
- Cost: reported as mean and standard deviation per query. GPT-5 RLM: $0.11 (SD $0.10) on CodeQA and $0.99 (SD $1.22) on BrowseComp Plus. The paper says RLM costs have high variance with long tail runs much more expensive than the base model. The 3x cheaper than the summarization baseline claim comes from VentureBeat [SECONDARY https://venturebeat.com/ai/mits-new-recursive-framework-lets-llms-process-10-million-tokens-without] and I did not find it in the text I read.
- Delegation behavior of an open weight model: without an added prompt line, Qwen3 Coder tries "thousands of LM subcalls for basic tasks" and launched a sub call per line on OOLONG. GPT-5 was more conservative. The fix was a line telling the model to batch. Smaller models like Qwen3 8B struggled without enough coding ability.
- Note: on three of four tasks the RLM without sub calls is within a few points of the full RLM for GPT-5 on CodeQA and BrowseComp Plus (58.0 against 62.0; 88.0 against 91.3). Most of the gain there comes from the code environment, not from recursion. For Qwen3 Coder without sub calls scores higher on CodeQA (66.0 against 56.0).

---

## B. Folding or branching inside one agent

### B9. Context Folding (Sun et al., arXiv 2510.11967)
Abstract [PRIMARY https://arxiv.org/abs/2510.11967]. Results [PRIMARY https://context-folding.github.io/] (the authors' project page). The arXiv HTML returned 404 and the PDF text could not be decoded, so the table below was not cross checked against the paper.

- Mechanism: the agent can branch into a sub trajectory for a subtask and "fold it upon completion". The intermediate steps collapse and a short summary of the outcome stays. Trained end to end with FoldGRPO, which uses process rewards for task decomposition and context management. The branch shares the parent's context up to the branch point.
- Abstract claim: matches or beats ReAct baselines on Deep Research and SWE tasks while keeping the active context about 10 times smaller, and clearly beats summarization based context management.
- Table (pass@1; BrowseComp Plus N=150, SWE-bench Verified N=500; context as active window and number of windows):

| Agent | Context | BrowseComp Plus | SWE-bench Verified |
|---|---|---|---|
| GPT-5 ReAct | 327K | 79.3% | 71.8% |
| GPT-4.1 ReAct | 327K | 64.0% | 48.6% |
| DeepSeek V3.1 ReAct | 327K | 61.3% | 61.0% |
| GLM 4.5 Air ReAct | 327K | 56.6% | 57.6% |
| Qwen3 235B ReAct | 327K | 56.0% | 34.4% |
| Seed OSS 36B ReAct | 32K | 28.6% | 43.6% |
| same, plus GRPO | 32K | 44.6% | 48.0% |
| Seed OSS 36B ReAct | 327K | 47.8% | 55.2% |
| same, plus GRPO | 327K | 54.0% | 57.4% |
| Seed OSS 36B Summary Agent | 32K x 10 | 38.6% | 48.8% |
| same, plus GRPO | 32K x 10 | 52.7% | 55.0% |
| Seed OSS 36B Folding Agent (prompted) | 32K x 10 | 42.0% | 49.2% |
| same, plus GRPO | 32K x 10 | 56.7% | 56.4% |
| Folding Agent plus FoldGRPO | 32K x 10 | 62.0% | 58.0% |

- Read for Umbra: the gain over the summary agent is 9.3 points on BrowseComp Plus and 3.0 points on SWE-bench Verified, with RL training specific to folding. The prompted folding agent without training is only 3.4 and 0.4 points above the prompted summary agent. A system that only prompts a model to fold, which is what Umbra could do with local models, has little published support. ReSum baseline, branch counts and exact context reduction factor are not in the text I could read.

### B10. AgentFold, ACON, ReSum, MEM1 (abstract level only)
- AgentFold [PRIMARY https://arxiv.org/abs/2510.24699]: the agent condenses its history at several scales, either fine grained condensations or deep consolidations of multi step subtasks. AgentFold 30B A3B, supervised fine tuning only. BrowseComp 36.2%, BrowseComp ZH 47.3%. Matches or beats larger open models such as DeepSeek V3.1 671B and beats OpenAI o4 mini. No ablation against unfolded history appears in the abstract.
- ACON [PRIMARY https://arxiv.org/abs/2510.00615]: compresses observations and history, refines the compression guidelines in natural language from failure analysis (no fine tuning), then distills the compressor into smaller models. Peak tokens drop 26 to 54%, task success improves over compression baselines, smaller LMs gain up to 46% as agents. AppWorld, OfficeBench, multi objective QA.
- ReSum [PRIMARY https://arxiv.org/abs/2509.13313]: periodically summarizes history into a compact state for web search agents. Training free ReSum beats ReAct by 4.5% on average. ReSum GRPO adds 8.2%. Per benchmark scores were not on the abstract page.
- MEM1 [PRIMARY https://arxiv.org/abs/2506.15841]: reinforcement learning keeps one compact internal state per turn so memory stays constant. MEM1 7B against Qwen2.5 14B Instruct on a 16 objective multi hop task: 3.5x performance and 3.7x lower memory use.
- All four are trained or tuned methods for web search tasks. None is a coding agent measurement.

### B11. "The Complexity Trap" (Lindenbauer et al., arXiv 2508.21433)
[PRIMARY https://arxiv.org/html/2508.21433] (read first 100,000 of 135,194 characters). The JetBrains affiliation was not on the page I read.

- Setup: SWE-agent on SWE-bench Verified, 500 instances, 250 turn limit. Observation masking (OM) keeps the last 10 turns' observations and hides older ones with a placeholder. LLM summary summarizes 21 turns at a time and keeps 10.
- Results, solve rate and instance cost:

| Model | Raw | OM | LLM summary |
|---|---|---|---|
| Qwen3 32B | 17.0%, $1.12 | 15.0%, $0.55 | 16.0%, $0.50 |
| Qwen3 32B thinking | 23.0%, $0.51 | 24.6%, $0.46 | 24.8%, $0.51 |
| Qwen3 Coder 480B | 53.4%, $1.29 | 54.8%, $0.61 | 53.8%, $0.64 |
| Gemini 2.5 Flash | 32.8%, $0.41 | 35.6%, $0.18 | 36.0%, $0.24 |
| Gemini 2.5 Flash thinking | 40.4%, $0.56 | 36.4%, $0.24 | 31.4%, $0.25 |

- Masking roughly halves cost and matches or slightly exceeds the solve rate of summarization. On Qwen3 Coder 480B, OM is about $0.03 per instance cheaper than summarization.
- Trajectory elongation: Gemini 2.5 Flash averages 52 turns with summarization, 15% more than OM (44) and 4% more than the raw agent (50). Qwen3 Coder 480B summarization trajectories are 15% longer than raw and 13% longer than OM. The summary calls cost 0.65% to 7.20% of total instance cost (7.20% for Qwen3 Coder 480B, $0.0439 per instance).
- Hybrid (masking plus summarization, tested on a 50 instance subset with Qwen3 Coder 480B): 2.6 points above the raw agent, 7% cheaper than OM and 11% cheaper than summarization. Small sample.
- Read for Umbra: dropping old tool outputs is as good as an LLM summary in this benchmark, and cheaper.

---

## C. Why long contexts hurt, and what isolation buys

### C12. Chroma, "Context Rot" (2025)
[PRIMARY https://www.trychroma.com/research/context-rot]

- 18 LLMs from four families (5 Anthropic, 7 OpenAI, 3 Google, 3 Alibaba). 194,480 LLM calls. 8 input lengths and 11 needle positions.
- Performance fell as input length grew in every experiment, including a repeated words task from 25 to 10,000 words. Needle and question pairs with lower similarity degrade faster. Needle position had no notable effect.
- One distractor lowers accuracy against the needle only baseline and four lower it more. Claude models had the lowest hallucination rates and often abstained. GPT models had the highest hallucination rates.
- LongMemEval, 306 prompts: full inputs averaged about 113k tokens, focused inputs about 300 tokens. All models scored significantly higher on the focused input. Per model scores are in charts and were not extractable.
- Shuffled haystacks scored better than logically ordered ones across all 18 models.
- These are chat style retrieval tasks, not tool calling agents.

### C13. Accuracy against context length for coding agents
I did not find a direct measurement for coding agents. [NOT VERIFIED] for the Sonnet 4.5 and Opus "context awareness" notes; I did not open them.
- Indirect: Context Folding shows the same 36B model scoring 43.6% at a 32K window and 55.2% at 327K on SWE-bench Verified, so more room helped when the agent had no other way to manage context (B9).
- Indirect: The Complexity Trap shows hiding old observations does not hurt the solve rate (B11), which says old tool output adds little.
- Morph says model performance "degrades past roughly 100k tokens" without a source [SECONDARY https://www.morphllm.com/blog/warpgrep-v2.md]. Treat as a vendor assertion.

### C14. Anthropic, "Effective context engineering for AI agents" (2025)
[PRIMARY https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents]
- Context is "a finite resource with diminishing marginal returns". Recall drops as token count rises, and the post points to the n squared pairwise relationships of attention.
- Sub agents: each can "explore extensively, using tens of thousands of tokens or more" and returns "only a condensed, distilled summary of its work (often 1,000-2,000 tokens)". This isolates detailed search context from the lead.
- Other techniques: compaction (Claude Code keeps the summary plus the five most recently accessed files), clearing old tool results as the lightest compaction, structured notes written outside the context, and just in time retrieval through file paths and queries.
- No measured results. This is guidance.

### C15. Anthropic, context editing and the memory tool (2025)
[PRIMARY https://claude.com/blog/context-management]
- Context editing alone: 29% improvement over baseline. Memory tool combined with context editing: 39% over baseline. Both on "an internal evaluation set for agentic search".
- 84% fewer tokens in a 100 turn web search evaluation, where context editing also let workflows finish that would otherwise fail from context exhaustion.
- The page does not name the model used in the evaluations and does not define the metric. Vendor statement with no method.

---

## D. Fewer model turns for the same work

### D16. Anthropic, "Introducing advanced tool use" (2025)
[PRIMARY https://www.anthropic.com/engineering/advanced-tool-use]
- Tool Search Tool: context use from about 77K to about 8.7K tokens, an 85% reduction (the page also says 191,300 tokens preserved against 122,800, which does not match). A five server setup with 58 tools uses about 55K tokens, and definitions have reached 134K before optimization. MCP eval accuracy: Opus 4 from 49% to 74%, Opus 4.5 from 79.5% to 88.1%.
- Programmatic Tool Calling (the model writes code that calls tools): average tokens on complex research tasks 43,588 to 27,297 (37% lower). Internal knowledge retrieval 25.6% to 28.5%. GIA benchmark 46.5% to 51.2%. Model not named. A budget example sends about 1 KB to the context instead of about 200 KB of raw data.
- Tool Use Examples: complex parameter handling 72% to 90% in internal testing. Model and benchmark not named.

### D17. Anthropic, "Code execution with MCP" (2025-11-04)
[PRIMARY https://www.anthropic.com/engineering/code-execution-with-mcp]
- "Reduces the token usage from 150,000 tokens to 2,000 tokens", described as saving 98.7%. The page does not give the full workload behind the 150,000 figure. It follows a Google Drive to Salesforce example where the tool definitions are loaded on demand as code files and intermediate data stays in the sandbox.
- A 10,000 row spreadsheet filtered in code shows the model 5 rows instead of 10,000. A 2 hour meeting transcript passed through the model twice would add about 50,000 tokens.
- Illustrative example, not a benchmark.

### D18. Cloudflare "Code Mode" [PRIMARY https://blog.cloudflare.com/code-mode/]
- MCP tools are converted into a TypeScript API and the agent gets one tool that runs TypeScript in a V8 isolate sandbox. Chained calls do not pass intermediate outputs through the model.
- The post gives no token, accuracy or comparison numbers. Its claim that models write TypeScript better than they emit tool calls is qualitative. [NOT VERIFIED] for any later numbers; I found none on the page.

### D19. Fast search sub agents
- Cognition SWE-grep and Fast Context [PRIMARY https://cognition.com/blog/swe-grep]: at most 4 serial turns (3 exploring and 1 answering) against a typical 10 to 20 for agentic search. Up to 8 parallel tool calls per turn. Going from 4 to 8 parallel searches per turn cut search turns from 6 to 4 at the same performance. SWE-grep mini over 2,800 tokens per second, SWE-grep over 650, Claude Haiku 4.5 at 140 (the second fastest model they tested). Accuracy metric is weighted F1 with beta 0.5 against ground truth files and line ranges on an internal eval. Trajectories spent more than 60% of the first turn retrieving context. Fast Context returns files with line ranges instead of prose. Exact F1 scores and latencies are in charts only. On hard SWE-bench Verified tasks with Sonnet 4.5 as main model, the sub agent gave "significantly lower end to end time"; the post calls it an informal demo, not a rigorous benchmark.
- Morph WarpGrep v2 [PRIMARY https://www.morphllm.com/blog/warpgrep-v2.md], vendor numbers. SWE-bench Pro solve rate without and with WarpGrep: Opus 4.6 55.4% to 57.5%; Codex 5.3 CLI 56.0% to 59.1%; MiniMax 2.5 55.4% to 57.6%. On Opus 4.6: $2.51 against $3.06 per task (15.6% lower) and 445 against 618 seconds (28% faster). Up to 8 parallel calls per turn, up to 4 turns, about 2,500 tokens per second. Run counts, variance and harness are not stated. The post's own text says both 32 and 36 maximum tool calls. Earlier v1 numbers from a search snippet [SECONDARY https://www.ycombinator.com/launches/Ovu-warpgrep-a-20x-faster-subagent-to-grep-for-code]: with Claude 4.5 Opus, 39% fewer input tokens, 26% fewer turns, solve rate 74.4% to 81.9%. I did not open that page. Morph's SWE-bench Pro page lists MiniMax 2.5 prompt tokens down about 16% and cost per instance $0.18 to $0.15 [SECONDARY via search].
- Relace: not checked. [NOT VERIFIED]
- Amp: Finder, Librarian and Oracle sit under the Task sub agent; per the docs they run on the same model as the thread [SECONDARY via search, https://ampcode.com/docs/models-and-subagents, not opened]. Amp's oracle post gives no numbers [PRIMARY https://ampcode.com/news/gpt-5-oracle]. Amp using a Haiku search agent: no source found. [NOT VERIFIED]
- Claude Code Explore agent [PRIMARY https://code.claude.com/docs/en/sub-agents]: Explore is a read oriented agent (no Edit, Write or NotebookEdit; Bash is allowed) that skips CLAUDE.md and the git status snapshot "to stay fast and cheap". It is not Haiku by default. It runs on the parent's model with listed exceptions, and runs on Haiku only if the user defines a replacement agent with `model: haiku`. Its thoroughness is set by the caller as quick, medium or very thorough. Sub agents can nest three layers by default, at least 20 can run concurrently. Documented guidance: use the main conversation for iterative work, shared context across phases, and when latency matters; use sub agents for verbose output you do not need and self contained work that can return a summary. The sub agent receives a delegation message written by the parent and does not see the conversation, except for a fork, which inherits it. No measurement is published on the page.

---

## E. Small and local models as orchestrators or workers

### E20a. Delegation behavior of open weight models
- RLM paper (A8): Qwen3 Coder 480B makes thousands of sub calls on basic tasks until told to batch, and one per line on OOLONG. GPT-5 does not. Qwen3 8B cannot use the environment well. [PRIMARY https://arxiv.org/html/2512.24601v2]
- MS-Eval (arXiv 2610.22869) [PRIMARY https://arxiv.org/html/2610.22869v1], first 100,000 of 202,229 characters read. 166 tasks from Toolathlon Gym. It measures under delegation rate (UDR) and over delegation rate (ODR). Models: GPT-5.6 Sol, Claude Sonnet 5, Qwen 3.8 Max, Kimi K3, GLM 5.3, MiniMax M3, GLM 5.3 Flash, DeepSeek V4 Flash. With the specialized prompt: GPT-5.6 Sol ODR 93.5%; Claude Sonnet 5 UDR 39.3%, ODR 29.8%; GLM 5.3 UDR 8.9%, ODR 64.9%; Kimi K3 UDR 50.5%, ODR 16.8%. For DeepSeek V4 Flash, the general prompt gave UDR 52.8% and ODR 9.0%, the specialized prompt UDR 16.8% and ODR 57.1%, and the oracle delegation policy UDR 2.2%, ODR 1.3%, F1 hit rate 92.5%. The oracle policy's combined quality index is only 39.1% because its cost utility is 23.6%. Delegation raised cost per task by $0.1 (GLM 5.3 Flash) to $4.2 (GPT-5.6 Sol). Qwen 3.8 Max paid $1.0 more for a 10.2 point rise in success. Kimi K3 with the specialized prompt was the only setting that cut cost ($0.4 per task) and raised success (10.2 points). "Delegated failure propagation" accounts for over half of success to failure cases; 625 beneficial and 703 adverse delegation cases across models. The top six settings by combined index excluding the oracle are all open weight. Closed models had negative utilities. The paper's summary: delegation "generally raises cost with contingent payoff".
- SwarmBench (arXiv 2608.30661) [PRIMARY https://arxiv.org/html/2608.30661]. 8 tasks, 50 samples each. Open weight orchestrators: Qwen3.5 397B A17B, Qwen3 30B A3B, Kimi K2.5, DeepSeek V3.2, GLM 5.1. Best overall GPT-5.4 at 50.49 average. Aggregation of sub agent results is the most consistent bottleneck. Qwen3 30B A3B is weakest at delegation and aggregation (25.15 overall against 24.41 for the best single model, GPT-5 mini). GLM 5.1 and Qwen3 30B A3B score near zero on one hard task (TH). Weaker orchestrators often spend more without better results. A cost matched test with Claude Haiku 4.5 on 4 tasks: the swarm beat the single agent on 3 and lost on 1 (3.11 single against 2.00 swarm). Limited evidence: 4 tasks, one model.
- ClawArena Team (arXiv 2606.31174): the PDF exceeded the fetch size limit. Only a search snippet exists. [NOT VERIFIED]
- A practitioner log of orchestration traces [SECONDARY https://github.com/akitaonrails/llm-coding-benchmark/blob/master/docs/orchestration_traces.md, via search only]: GLM and Qwen 3.6 Plus sub agents often returned empty task results while the work was on disk, so the orchestrator had to check files directly. Anecdote; not opened.
- Nothing found for Qwen 2.5 Coder, Gemma 3, Devstral or Qwen3 Coder as a delegating parent in a coding agent. [NOT VERIFIED] Nothing found measuring brief quality directly.

### E20b. Strong planner with cheap worker, and cheap main agent with strong advisor
- Anthropic, "The advisor strategy" [PRIMARY https://claude.com/blog/the-advisor-strategy]. Executor (Sonnet or Haiku) runs the task and decides when to call an Opus advisor. The advisor never calls tools and returns a plan, a correction or a stop signal, typically 400 to 700 text tokens, in the same API request, capped by `max_uses` (example value 3). SWE-bench Multilingual (300 problems, nine languages, five trials averaged): Sonnet 4.6 with an Opus advisor is +2.7 points and 11.9% lower cost per task than Sonnet alone. Conditions: the solo run used adaptive thinking, the advisor run used the suggested coding system prompt with thinking off. A third party summary gives 74.8% against 72.1% and $0.96 against $1.09 [SECONDARY via search, dev.to and others, not opened]. BrowseComp (1,266 problems, one attempt, thinking off): Haiku with the Opus advisor 41.2% against 19.7% for Haiku alone. That is 29% below Sonnet solo and 85% cheaper per task. Terminal Bench 2.0 (89 tasks, five attempts): Sonnet with advisor improved on Sonnet solo and cost less; exact scores are in a chart only.
- Cognition smart friend and Devin Fusion (A2): strong lead, cheap worker. 36% lower cost at equal score with one lead model, a 3 point loss with the other.
- Amp oracle: a read only sub agent on a stronger model (o3, then GPT-5, later GPT-5.4 by Amp's changelog [SECONDARY via search]). No numbers published [PRIMARY https://ampcode.com/news/gpt-5-oracle].
- Anthropic Haiku 4.5: Sonnet 4.5 plans and several Haiku 4.5 execute in parallel (statement only, no result) (A7).
- Two directions of the same idea, both single vendor results: a cheap executor that asks a strong model for a plan (advisor, smart friend), and a strong lead that gives briefs to a cheap worker (Fusion, Haiku 4.5 workers). No source compared the two directions against each other.

---

## What the evidence supports

Strength labels: controlled experiment (a published comparison with stated setup), vendor statement (a company reporting its own result, usually without method), anecdote.

1. Delegation helps when the work splits into independent pieces and hurts when the steps depend on each other. Kim et al.: Finance Agent +80.8% for a centralized orchestrator, PlanCraft -50.3%, SWE-bench Verified -3.1%, Terminal Bench -19.2%. Anthropic says the same about coding and research (A1, A1b). Strength: one controlled experiment with a regression across six benchmarks (the coding rows have small samples), plus consistent vendor statements.
2. Part of every multi agent gain is extra tokens, and the cost is large. Anthropic: 4x for agents, 15x for multi agent, 3 to 10x in the later post. Kim: Centralized overhead 285% and 27.7 turns against 7.2 for one agent. Gao: prefill ratios 1.2x to 220x. MS-Eval: +$0.1 to +$4.2 per task. Anthropic found token use alone explains 80% of variance on BrowseComp. Strength: controlled experiments for the multipliers; the 80% is a vendor statement.
3. The benefit shrinks as the single agent gets stronger. Kim: negative returns above about 45% single agent accuracy. Gao: gaps fall from about 10 points to about 3 on code tasks when the base model changes. Strength: two papers, one weakly connected to repository agents (Gao uses single turn benchmarks).
4. Isolation helps when a subtask produces a lot of text the parent will not need. Anthropic says to isolate when a subtask adds more than 1,000 tokens and most are irrelevant, and to return 1,000 to 2,000 tokens. LangChain shows a single agent losing accuracy and using more tokens as irrelevant tools accumulate. The Claude Code documentation gives the same guidance. Strength: vendor statements and one benchmark blog on gpt-4o (no numbers in text). No published coding agent measurement of the 1,000 token threshold.
5. A search sub agent with a small turn budget and parallel tool calls saves time and some money, and may raise solve rate slightly. Cognition: 4 turns, 8 calls per turn, same performance as 6 turns at 4 calls. Morph: solve rate +2.1 to +3.7 points, cost 15.6% lower on Opus 4.6. Strength: vendor statements about their own products, no variance reported, no independent replication.
6. Dropping old tool outputs is a strong and cheap baseline for context management, and an LLM summary is not clearly better. The Complexity Trap: roughly half the cost with the same solve rate across five configurations, and summaries lengthen trajectories by up to 15%. Strength: controlled experiment on SWE-bench Verified with SWE-agent. Single scaffold, though the authors report early evidence on OpenHands.
7. Folding a branch inside one agent beats a summary agent when the model is trained for it. Context Folding: 62.0% against 52.7% on BrowseComp Plus, 58.0% against 55.0% on SWE-bench Verified, with a 32K window. The prompted version without RL gains 3.4 and 0.4 points. Strength: controlled experiment by the method's authors, one base model.
8. A strong model advising a cheaper executor can raise the score and lower cost. Anthropic: +2.7 points and 11.9% cheaper on SWE-bench Multilingual, Haiku from 19.7% to 41.2% on BrowseComp. Cognition Fusion: equal score at 36% lower cost with one lead. Strength: vendor statements with named conditions. The cost comparison for Sonnet used different thinking settings in the two arms.
9. Open weight models do not delegate reliably. They either under delegate or over delegate depending on the prompt (MS-Eval, UDR and ODR in the tens of percent), over call without batching (Qwen3 Coder in the RLM paper), and weaker orchestrators aggregate poorly (SwarmBench). Strength: three benchmark papers, none on a repository coding agent, and all use model names I could not cross check.
10. Role split sub agents (planner, implementer, tester, reviewer) fail through lost information. MAST: 32% of failures are inter agent misalignment, with the largest single modes being step repetition (15.7%), reasoning action mismatch (13.2%) and unaware of termination (12.4%). Anthropic calls it a telephone game. Strength: a large annotated trace study, but of role playing chat frameworks, not parent and child tool calls.
11. A verifier given clean context catches bugs, with the risk of declaring success early. Cognition Devin Review: 2 bugs per PR, 58% severe. Anthropic: verifier early victory. MAST: three verification modes make up 23.5% of failures. Strength: vendor statements and one trace study.

Claims the evidence does not support:

- That sub agents raise accuracy on coding tasks at equal token budget. The only controlled test (Kim) is negative on SWE-bench Verified and Terminal Bench. The positive coding numbers are for search helpers (D19) and strong advisors (E20b), which are specific designs and come from vendors.
- That the 90.2% figure applies to coding. It is a research task with an internal eval and a 15x token cost.
- That a threshold such as "delegate when the subtask exceeds N tokens" has been measured. N of 1,000 tokens is guidance with no experiment.
- That LLM summarization is the right way to shrink context. The one controlled comparison favors masking on cost and ties on accuracy.
- That Explore style sub agents run on Haiku in Claude Code. The documentation says they do not by default.
- That small local models can orchestrate. No source measured Qwen 2.5 Coder, Gemma 3, Devstral, or Qwen3 Coder as the delegating parent in a coding agent. The nearest evidence (E20a) is negative or mixed.
- That the quality of the parent's brief has been measured. The only evidence is Anthropic's anecdote about vague instructions and Cognition's argument.
- That context length alone degrades coding agents by a known amount. Chroma measures chat retrieval, and nothing found measures coding agents directly.

Sources not opened or not usable: Anthropic's context awareness notes for Sonnet 4.5; Relace; Factory Droid; OpenHands sub agent ablations; ClawArena Team (PDF too large for the fetch tool); the unread remainder of the Kim, MS-Eval, Gao and RLM pages. The Context Folding arXiv HTML and PDF could not be read, so its table came from the authors' project page.
