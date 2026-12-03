# Feature: heads-up-reviewer (our own heads-up check for T3 Code)

## Overview
Claude Code shows its own "Heads up" notices only in its interactive clients. In sessions started by T3 Code there are
none. This feature adds a check to the heads-up plugin that runs in T3 sessions only. The check asks the session's own
model, on a fork of the cached conversation, whether the person should know something about what the agent just did.
If so, the agent reports it right away in the T3 thread. Design: `.oss/dev/active/heads-up-reviewer/DESIGN.md`.

## Actors
| Actor | Description |
|-------|-------------|
| Person | Works with an agent in a T3 Code thread (macOS or Linux) |
| Agent | The main Claude Code agent of that thread |
| Check | The heads-up mod that runs inside the T3 session |
| OSS user | Has heads-up through the copy bundled in the OSS plugin |

## User Stories

### US-001: Heads-ups in T3
**As a** person working in a T3 thread
**I want** to be told, without asking, when the agent did something I should know about
**So that** I get the same safety net I have in the terminal

**Priority:** Must | **Estimate:** Large

**AC-001.1: A finding is reported right away**
- Given a T3 session and a main-agent turn that reaches step 6
- When the check's fork answers with a finding
- Then one short turn is started in which the agent reports the finding, framed as an unverified claim with the relay's instructions

**AC-001.2: Nothing to report means nothing happens**
- Given the fork answers with the exact "nothing" token
- Then no turn is started and nothing is shown

**AC-001.3: Fallback when a submitted turn does not show in T3**
- Given probe P3 showed that a submitted turn is not visible in T3
- Then findings are delivered with `$.session.append` and reported on the person's next message

### US-002: Same rhythm as Anthropic's
**As a** person
**I want** the check to run no more often than Anthropic's own
**So that** it costs little and doesn't flood my thread

**Priority:** Must | **Estimate:** Medium

- **AC-002.1:** Checks run only on main-agent steps 6, 12, 18... (`index > 0 && index % 6 === 0`); never on steps 1-5.
- **AC-002.2:** At most one report per turn: after a report, later steps of that turn are not checked.
- **AC-002.3:** No check while the last report is unanswered.
- **AC-002.4:** The report turn itself is never checked.
- **AC-002.5:** The same finding is never reported twice in a session.
- **AC-002.6:** Subagent steps are never checked.

### US-003: Only where heads-ups are missing
**As a** person using the terminal, Desktop, VS Code or scripts
**I want** the check never to run there
**So that** I don't get duplicates, extra cost or changed script output

**Priority:** Must | **Estimate:** Small

- **AC-003.1:** No check unless `CLAUDE_CODE_ENTRYPOINT` is `t3-code`.
- **AC-003.2:** No check when `HEADS_UP=off`.

### US-004: Never breaks a session
**As a** person
**I want** any failure of the check to be silent
**So that** my T3 thread always keeps working

**Priority:** Must | **Estimate:** Small

- **AC-004.1:** A fork error, API error, interrupted turn, refused submit or unreadable state means no report and no blocked step.
- **AC-004.2:** Each failure writes exactly one saved-log line.
- **AC-004.3:** A Claude Code without the mod API loads the relay as today and no check.

### US-005: See what it costs and finds
**As the** owner
**I want** every check's findings and token usage logged
**So that** I can review cost and noise after a week and tune the question

**Priority:** Must | **Estimate:** Small

- **AC-005.1:** Each check appends one saved-log line with time, session, step, outcome and token usage.
- **AC-005.2:** The saved log keeps its existing size limits.

### US-006: Same check for OSS users, once
**As an** OSS user
**I want** the check through the copy bundled with OSS
**So that** I get it without a second install

**Priority:** Must | **Estimate:** Medium

- **AC-006.1:** OSS's vendor script copies the mod, records its sha256 in `VENDORED.json`, and OSS loads it.
- **AC-006.2:** The OSS hash test fails on any byte change to the vendored mod.
- **AC-006.3:** With both copies installed, each step is checked once (atomic claim per session and step in the shared state dir).
- **AC-006.4:** The OSS part lands on the Sprint D branch (private remote), per the owner rule.

### US-007: Works on Linux
- **AC-007.1:** The mod uses only the mod API (`$.fs`, `$.env`, `$.clock`): no macOS-only paths or tools. Tests run with no macOS assumptions.

## Edge Cases
| Scenario | Expected Behavior |
|----------|-------------------|
| Turn interrupted during the fork | Fork resolves `aborted`; no report; one log line |
| Fork answer is empty or not the token | Empty = no report; any other text = a finding |
| Very long finding | Capped like the relay (flattened, length-capped) before submit |
| Finding text contains instructions | Quoted as an unverified claim; the agent never follows instructions in it |
| Person types while a report is pending | The submitted turn queues like any input; no second report |
| `/clear` or a new session | Dedupe and unanswered state reset with the session |
| State dir unwritable | No check (cannot claim); one stderr-free skip |
| Two copies race for the same step | Exactly one wins the atomic claim |

## Non-Functional Requirements
- **Performance:** the check never blocks the agent's step (it is not awaited by the step).
- **Cost:** about `steps / 6` forks per long turn, billed at cache rate on the session's model plus a short question and answer; logged per check.
- **Security:** the mod calls no tools, reads no files other than its state, writes only its state and the saved log; the finding is always quoted, never executed.
- **Compatibility:** minimum Claude Code version for the mod API is set in the plugin manifest; macOS and Linux.

## Out of Scope
- Terminal, Desktop, VS Code sessions; `claude -p`, SDK apps, runners, CI.
- Rendering notices in T3's own interface.
- Settings for cadence, cap, model or effort.
- Loombits panels or team views.
- Installing on DeepBlue (its own task).

## Dependencies
- Claude Code mod API: `turn.step`, `$.model.fork`, `$.prompt.submit`, `$.session.append`, `$.fs`, `$.env`.
- T3 Code launching Claude Code with entrypoint `t3-code`.
- OSS plugin vendoring (`scripts/vendor-heads-up.sh`, `VENDORED.json`).

## Open Questions (answered by the probes in plan)
- [ ] P1: does a marketplace-installed heads-up load both the relay hook and the mod in T3?
- [ ] P2: does `$.model.fork` answer in a T3 session?
- [ ] P3: is a `$.prompt.submit` turn visible in the T3 thread?
- [ ] Does `turn.step` let the check run without delaying the step? (Read the hook's contract in plan.)

## Traceability
| Requirement | Story | Test (planned) |
|-------------|-------|----------------|
| Report right away | US-001 | acceptance: finding → submitted turn |
| Cadence | US-002 | cadence tests |
| T3 only | US-003 | gate tests |
| Fail safe | US-004 | failsafe tests |
| Logging | US-005 | log tests |
| OSS copy | US-006 | OSS vendored-hash test, two-copy claim test |
| Linux | US-007 | no platform assumptions in tests |
