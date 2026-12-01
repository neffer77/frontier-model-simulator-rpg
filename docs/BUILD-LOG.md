# FrontierOS Build Log

Every change shipped to Frontier Model Simulator, counted by the Pacific day it went live on GitHub Pages. Newest first.

**Weight:** S = 1 polish · M = 2 new working feature or mechanic · L = 3 new mode, mission or screen. Upkeep (CI, docs, test-only) is listed but not counted. A change counts only once its squash merge is on `main` and the Pages `build-info.json` SHA matches it.

## Tally

| Day (Pacific) | Features | Weighted | Note |
|---|---:|---:|---|
| 30 November 2026 | 8 | 14 | #131 live at `8be541e` (7:45 PM), #132 at `d035553` (7:59 PM), #133 at `0b0fb2c` (8:21 PM) |

## 30 November 2026

### Live

PR #131, squash-merged as `8be541e`. Pages `build-info.json` showed `gitSha` 8be541e at 7:45 PM Pacific (03:45 UTC on 1 December).

1. **Contamination investigation across apps** · M · 2 · PR #131
   - Before: a contamination incident in Run Monitor had no way to check the training data or the evals that might be contaminated.
   - After: Run Monitor opens Data Explorer at the suspect source's provenance and EvalBench at the trust comparison, with a way back, and reading never changes the run.
2. **Loading a save no longer claims a funding round** · S · 1 · PR #131
   - Before: reloading the page could close a seed round and add 20,000 compute, skipping the difficulty rules.
   - After: rounds close only through play, so a reload is a pure read.

PR #132, squash-merged as `d035553`. Pages `build-info.json` showed `gitSha` d035553 at 7:59 PM Pacific (03:59 UTC on 1 December). The Next up card was checked on the live phone home with `?frontieros=1`.

3. **Next up on the phone home** · M · 2 · PR #132
   - Before: the phone home was a grid of 15 apps with nothing saying what to do next.
   - After: one card names the next grounded action (incident step 1 of 4, waiting decisions, the campaign goal or the run), says why now, and opens the right app at the right view.
4. **Incident concepts in three depths** · M · 2 · PR #132
   - Before: an incident named its acronym (GRAD, PP, CONTAM, TTFT, DPO) and moved on.
   - After: the Run Monitor overview explains the concept in plain words, technically and with the math, names the common trap, and cites dated primary sources. Numbers in incidents are labelled as simulated.
5. **Decide before the reasoning shows** · S · 1 · PR #132
   - Before: the native Run Monitor printed each production action's explanation, so the right answer could be read off the buttons.
   - After: the explanations stay hidden until you decide, as in the classic workstation.
6. **Hypothesis before action** · M · 2 · PR #132
   - Before: you could press a production action without committing to any explanation.
   - After: actions unlock once a hypothesis is committed, and a rejected action says why and what it cost (a day and 1% run progress).
7. **Incident debrief with a transfer check** · M · 2 · PR #132
   - Before: a solved incident showed a grade and one sentence.
   - After: the debrief says whether your hypothesis matched the cause, what the diagnosis cost, why each other action fails, and offers one optional question that applies the concept to a new case. It is not graded or saved.

PR #133, squash-merged as `0b0fb2c`. Pages `build-info.json` showed `gitSha` 0b0fb2c at 8:21 PM Pacific (04:21 UTC on 1 December).

8. **Mastery evidence instead of points** · M · 2 · PR #133
   - Before: solving an incident added points, and the points were the only sign of mastery. A diagnosis with three hints and a rejected action counted like a clean one.
   - After: each resolution records what you showed. Run Monitor's overview and debrief say Not met yet, Seen before, Applied with help, Applied on your own, or Applied on your own twice, with the last day and what to show next. Old points count only as exposure.

### Merged, waiting to deploy

PR #134 (launch and advance training runs from Run Monitor) was squash-merged as `965e9d7` at 8:55 PM Pacific. Its Pages deploy stopped on one screenshot capture (`wide/company-early`), a screen the PR does not touch; the same tree had passed every check on the PR. It counts on the day the next deploy carries it live.

Upkeep: the release screenshot gate has failed on one unchanged capture per run in two of the last four runs (`wide/company-early` on the `965e9d7` deploy, `phone-landscape/more-unlocked` on PR #135). No alternate hash is accepted without reviewing the image, so these runs are retried by the next real change. The skip-link accessibility check now waits for its focus transition to finish instead of sampling it mid-flight, and the run control test taps Continue on the incident milestone card it opens.

Upkeep: Run Monitor and EvalBench tests now find buttons by data hook, because a disabled button's accessible name gains "Unavailable now". Job logs now name screenshot mismatches and investigation failure details, because CI artifacts are not always reachable.
