# Port notes

Working notes for porting the single-file prototype into this app. **Every
agent working on this repo should read this first.** Line numbers refer to
`_reference/gzclp-artifact-reference.html` (gitignored; 548 lines).

The reference is the spec for behaviour and look. Where its code and the
written requirements disagree, the disagreement is recorded below with the
decision taken — don't resolve one silently.

---

## 1. Field name mapping

Storage uses spelled-out names; the reference uses terse keys.

| Reference | Here | Notes |
|---|---|---|
| `P` | `Program` | |
| `e.w` | `ProgramExercise.weight` | next session's working weight |
| `e.st` | `.stage` | 0–2; T3 only ever 0 |
| `e.inc` | `.increment` | |
| `e.rest` | `.restSeconds` | |
| `e.base` | `.base` | T2 only |
| `A` | `ActiveWorkout` | |
| `x.tw` | `ActiveExercise.prescribedWeight` | frozen at start |
| `s.tr` | `ActiveSet.targetReps` | |
| `s.rx` | `.isPrescribed` | added sets are `false` |
| `s.am` | `.isAmrap` | |
| `S` + `HIST` | one `Session[]` table | distinguished by `source` |
| `s.d` | `Session.date` | local ISO to the minute, **not** UTC |
| `s.min` | `.minutes` | |
| `s.ex` | `.exercises` | tuples become objects |
| `P.buddy` | `Settings.coach` | |

Dates are local-ISO strings (`isoLocal`, line 182) — a UTC `toISOString()`
would shift an evening workout onto the next day.

---

## 2. The reference is not the whole spec

Four things the requirements ask for that the prototype does not do:

1. **It is lb-only.** `r5` rounds to 5 (line 176), `PLATES` is the lb plate set
   (185), every label is `" lb"`, default `inc` is 5. Dual units is new work,
   not a port — see §4.
2. **There is no first-run setup.** It ships a `SEED` constant (167). Setup
   (name → unit → template or CSV import) is new.
3. **The name is hardcoded.** `"Mollie"` appears in `vHome` (374) and
   `coachPrompt` (350). Both become the stored `Settings.userName`.
4. **CSV is write-only.** The reference exports (481–499) and never parses.
   The importer is new work — see §7.

### `claude.use(...)` replacements

| Reference | Here |
|---|---|
| `claude.use("db")` (210) | Dexie behind `StorageAdapter` |
| `claude.use("downloads")` (496) | Blob + `<a download>`, keeping the clipboard fallback (498) |
| `claude.use("sample")` (361) | phase 4: Vercel serverless function |

The `sync`/`setSync` status line (204–205) and the Firestore `put`/`drain`
retry queue (195–196) are Firestore-specific. Drop the retry machinery; keep
the **debounce** (700 ms program, 1200 ms active) and keep `flushP()` on tab
hide and on nav (201, 508) — without it, an edit made right before
backgrounding the app is lost.

### No personal data ships

`SEED` (167) and `HIST` (168) stay out of the repo. The default template may
reuse the A–D **structure** — which lifts, tiers, rest seconds — since that's
program design, but **not** the embedded weights (`w: 160`, `w: 190`, …),
which are one person's working weights. The template ships with weights the
user enters during setup.

---

## 3. Blockers found in plan review (all resolved below)

| # | Issue | Resolution |
|---|---|---|
| B1 | Re-importing a CSV duplicated all history | `Session.id` is deterministic; import upserts (§7) |
| B2 | Unit switch rewrote stored weights irreversibly | Store the unit per record, convert at display (§4) |
| B3 | 250ms tick would drop keystrokes in set rows | Clock/timer are isolated leaves; inputs uncontrolled (§6) |
| B4 | Three async stores raced to pick the first screen | One awaited `hydrate()` (§6) |
| B5 | `increment` could be set to 0, freezing progression | Clamp on blur; unit-aware fallback (§5) |
| B6 | Rounding every weight would break 2.5-increment lifts | Rounding is scoped to resets and conversion only (§4) |

---

## 4. Units

Weights, increments, rounding, and plate math are all unit-aware.

| | lb | kg |
|---|---|---|
| Bar | 45 | 20 |
| Plates (per side) | 45, 35, 25, 10, 5, 2.5 | 25, 20, 15, 10, 5, 2.5, 1.25 |
| Default increment | 5 | 2.5 |
| Reset rounding grid | nearest 5 | nearest 2.5 |

**Storage (B2).** Each `Session` and the `Program` carries the unit it was
recorded in. A unit switch does **not** rewrite stored numbers; history is
converted at display time. Rewriting history on a toggle is irreversible,
and a half-applied conversion corrupts every chart and stat.

The program's *next weights* are the exception: they have to sit on a loadable
grid in whatever unit you're lifting in. So switching units re-grids the
program's weights and increments, behind a confirm. History is untouched
either way.

**Corrected in phase 2: `program.unit === settings.unit` is an invariant.**
This file originally said declining the re-grid would leave the program in its
old unit and convert only for display. Two of the three screen builds
independently hit the same wall: the set-row inputs showed pounds under a kilos
header, `previous` values converted from the wrong unit, and the plate hint
listed plates that weren't on the bar. Declining now cancels the switch
outright, so the user-facing choice is confirm or cancel. The guarantee that
actually mattered — history is never rewritten — is unaffected.

**Rounding (B6).** `roundToIncrement` applies **only** to the T1 85% reset,
the T2 reset, and unit conversion. It must never touch a plain hit. A hit is
`weight + increment`, which is already on-grid, and the real data contains
`82.5` on a 2.5 increment — rounding that to 5 would corrupt it.

---

## 5. Progression rules

Re-derived from `evaluate()` (239–255). Ladders from `SCH` (169):
T1 `5×3+ → 6×2+ → 10×1+`, T2 `3×10 → 3×8 → 3×6`, T3 `3×15+` (one stage).

```
untouched := no prescribed set completed          → nothing changes at all
hit       := every prescribed set done
             AND logged weight >= prescribed
             AND logged reps   >= target          (line 245)

T3   last prescribed set done AND reps >= 25 AND weight >= prescribed
       → weight + increment, same stage                      (246)
     else → hold: nothing changes (not a miss)
T1/T2 hit          → weight + increment, same stage          (247)
     miss, stage<2 → next stage, same weight                 (248)
     miss, T1 st=2 → round(weight × 0.85), back to stage 0    (249)
     miss, T2 st=2 → (base or weight) + 2 × increment, stage 0 (250)

then, T2 only, keyed off the stage that was evaluated:
     stage was 0            → base = the weight just performed  (251)
     stage was 2 and reset  → base = the new weight             (252)
```

### Divergences from the written rules — decisions taken

1. **T3 also requires weight ≥ prescribed** (246). The written rules say only
   "last set reaches 25+ reps". 25 reps at a *lighter* weight does **not**
   progress. Ported as the reference has it.
2. **An exercise where only an added set was completed.** The reference sets
   `did` from *any* set including added ones (242) but computes `hit` from
   prescribed sets only — so logging one extra set and none of the prescribed
   ones advances the stage. That contradicts both "extra added sets don't
   count" and "an exercise with no completed sets stays unchanged".
   **Decision: follow the written rules, not the reference.** No prescribed set
   completed ⇒ `untouched`. Advancing a stage on the strength of a set that
   wasn't part of the prescription is a bug, not a feature. Flagged to the user.
3. **`base` updates on a 3×10 miss too** (251 is not gated on the outcome).
   `base` means "most recent 3×10 weight", not "last successful one". Ported
   as written.
4. **The `||`-zero trap** (250). `num(nb || x.tw)` falls through to the current
   weight when `base` is 0 *or* undefined, and *then* adds two increments —
   resetting a failing lifter above the weight they just missed, with no 3×10
   history to justify it. Treat 0 and undefined alike, and when `base` is
   unknown restart 3×10 at the missed weight instead.

   **Corrected.** An earlier revision of this file called for clamping the
   result so a reset could *never* exceed the missed weight. That was wrong:
   with a known `base`, `base + 2 × increment` legitimately lands above the
   missed weight whenever few hits happened at 3×8/3×6, and that is textbook
   GZCLP. The clamp now applies only to the unknown-`base` fallback. Pinned by
   a test either way, since the two readings differ on real inputs
   (`base` 140, missed at 145, increment 5 → 150, not 145).
5. **`increment` of 0** (B5). The program editor writes `num(value)` on every
   keystroke (538), so clearing the field stores 0 and progression silently
   stops forever. Clamp to the unit's minimum plate on blur.
6. **Stage out of range.** `stage < 2` is false for a corrupt `stage: 3`, which
   falls straight into the reset branch. Clamp stage to 0–2 on import and in
   the editor.
7. **Removing sets changes the hit test.** `rm` pops from the end (518); added
   sets sit after prescribed ones so they pop first, but popping into the
   prescribed sets means fewer sets can satisfy a "full" hit, and popping the
   AMRAP set makes the last remaining set the one T3 reads. Ported as written,
   with tests pinning it.

### Test matrix (engine must cover every row)

- T1 × stage {0,1,2} × {hit, miss-undone, miss-underweight, miss-underreps}
- T1 stage 2 miss → 85% on the rounding grid, including a half-increment case
  (150 → 127.5 → 130 lb) and the kg equivalent
- T2 × stage {0,1,2} × {hit, miss}, each asserting `base` afterwards:
  stage 0 sets `base` on **both** outcomes, stage 1 leaves it alone,
  stage 2 miss sets `base` to the new weight
- T2 stage 2 miss with `base` unset / 0
- T3 at 24 reps, 25 reps, 25-but-underweight, last-set-not-done, 25-on-an-added-set
- Untouched exercise: nothing changes, `base` included
- `increment` 0; blank weight/reps strings; overshoot weight still a hit
- Stage 3 (corrupt) clamped rather than treated as a reset
- `nextLetter` when `last` is `'-'` or null

---

## 6. React porting hazards

**The 250ms tick (B3).** `setInterval(tick, 250)` (289) never re-renders the
app — it writes `#elapsed`, `#clock` and the progress bar via `textContent`
and `style` only. The reference rebuilds `app.innerHTML` on *user actions*
(457–467) and nothing else. Preserve that split:

- The elapsed clock and the rest-timer readout are **isolated leaf components**
  owning a private interval. They must not write to any store the rest of the
  tree subscribes to.
- `SetRow` weight/reps inputs are **uncontrolled**, keyed by `ActiveSet.id`,
  flushed to the store on change. A 4-times-a-second re-render of controlled
  inputs drops keystrokes and steals focus on iOS.

**Boot (B4).** The reference decides `view = A ? "workout" : "home"` from a
synchronous localStorage read (188–191). Dexie is async, so do one awaited
`hydrate()` before the first paint; don't let the screen be chosen before the
in-progress workout is known.

**Shared "armed" state.** There are **two** two-tap confirms — discard a
workout (525) and start-while-one-is-running (533) — and a single `armDel`
token that any other click clears (505). Model it as one "armed action" value,
not independent booleans per button.

**`celebrate`** (264, 464) is a one-shot: set on save, consumed on the next
Home render to fire the confetti. Under StrictMode a plain boolean in a
reactive store either double-fires or never fires — make it a consume-once
action.

**Rest timer details** beyond −15/+15/skip/mute: the tick sound is deduped per
second and suppressed while the tab is hidden (286); the chime fires once
(`al`); `+15` clears the chimed/tick flags while `−15` does not (519–520); the
banner auto-dismisses 20 s after reaching zero (287).

**Wake lock and audio re-acquisition** (278): on every return to visible, the
wake lock is dropped and re-requested and the AudioContext is resumed. Losing
this means the screen sleeps after an app switch — a real gym failure.
`arm()` (272) is a module-level AudioContext singleton unlocked on the first
user gesture; it's called on both start and set-check.

**Chart** (422) early-returns when the SVG has no measured size, so the React
component needs a resize observer or a ref-ready gate, not just a mount effect.
`tierOf` (406) colours a series by the exercise's *current* tier, so a series
can change colour if the program is edited — that's the reference's behaviour.

---

## 7. CSV

**Facts about the real exports** (verified by parsing, not eyeballing):

- The program export has **23** exercise rows (A has 5, B/C/D have 6), then a
  blank line, then `last_completed,C,2026-11-26T10:22`. A naive row loop emits
  a junk exercise from the trailing line.
- Workout rows quote dates containing commas — `"16 Mar 2026, 17:36"` — so
  splitting on `,` shifts every later column. Use a real parser.
- Titles are `Gzclp A`…`Gzclp D` plus 20 `Other workout` **rows**, which are a
  single session — the real file yields letters A:18 B:17 C:17 D:16 and one
  `'-'`, for 69 sessions from 1256 rows. Don't let anyone "fix" that to 20.

**Import must be header-name-driven**, never positional, to accept both
`weight_lbs` and `weight_kg`, and the legacy program headers
`next_weight_lbs` / `add_lbs` / `t2_reset_base_lbs`.

Also needed: stage strings round-trip as `5x3+` / `3x8` / `10x1+` (the exporter
does `.replace("×","x")`, line 489) and `T1` → tier 1. **Both parsers live in
the engine** — `parseStageLabel(tier, raw)` and `parseTier(raw)` in
`engine/schemes.ts` — so the importer calls them rather than carrying its own
copy. Workout rows group into sessions by (title, start_time); `minutes` comes
from `end_time − start_time`.

**Idempotency (B1).** `Session.id` is deterministic — app sessions
`app:<startedAt>`, imported ones a stable key from (title, start_time) — and
import upserts. Appending instead would duplicate every session on a second
import and corrupt stats, `previous` values, bests, and the chart.

**Tolerate other people's exports.** This particular file happens to be clean:
every row is `set_type: normal`, with no supersets, no RPE, no blank weights.
That is not evidence the importer is ready for friends. Real Hevy exports carry
`warmup` / `dropset` / `failure` set types and blank weights for bodyweight
work. Skip non-`normal` set types on import — counting a warmup as a working
set would inflate both "previous" and the chart's heaviest-set line — and
coerce blank weights to 0 so bodyweight sets keep their real rep count.

Two further import decisions, both found by testing against the real file:

- **Honour the `source` column.** The exporter writes `app` or `hevy` per row
  (line 484). Rows marked `app` are re-assigned the `app:<startedAt>` id this
  app would have minted itself. Without that, a user re-importing *our own*
  export — which is exactly what happens on a new phone — gets every
  app-logged session back under a fresh `hevy:` id beside the original, which
  is B1 again through a door the id scheme didn't cover.
- **Drop rows with neither usable weight nor reps.** A duration-only row
  (plank, treadmill) carries its payload in `duration_seconds`; importing it as
  `{0, 0}` plants a zero-weight point on the progress chart and shows "0 × 0"
  as the previous set. Bodyweight work with a real rep count still imports at
  weight 0, which is correct.

**Known limits** (not handled, recorded so nobody rediscovers them): supersets
are flattened, since `superset_id` is ignored and rows merge by exercise title;
month names are matched against English abbreviations, so a localised export's
dates fail to parse and those rows are skipped; decimal commas (`82,5`) parse
as `82`. All three are fine for the exports we've seen and would need real
non-English sample data to fix properly.

---

## 8. File ownership

Phase 1 writes the engine, including the helpers the UI will need, so that no
two phase-2 agents invent their own version of the same calculation.

| File | Contents | Reference |
|---|---|---|
| `engine/schemes.ts` | ladders, stage labels, `parseStageLabel`, `parseTier`, `clampStage`, `nextLetter` | 169–178, 231, 489 |
| `engine/units.ts` | unit metadata, rounding, conversion | 176 |
| `engine/plates.ts` | per-side plate breakdown | 185–186 |
| `engine/progression.ts` | `evaluate` | 239–255 |
| `engine/stats.ts` | `allSessions`, `prevSets`, `bestBefore`, `newBests`, `moodNow`, `exNames` | 229–230, 321–330, 401 |
| `engine/format.ts` | `setStr`, `shortName`, weight/date formatting, CSV cell quoting, Hevy date format | 320, 420, 477–480 |

`moodNow`/`newBests` live in the engine, not in the Clawd component: the finish
toast and the Home mood both need them, and two implementations would drift.
The Clawd component consumes a `MoodState` and never computes one.

---

## 9. Deferred

- **Fonts** are loaded from Google Fonts in `index.html`. A cross-origin
  stylesheet won't reliably service-worker cache, so an offline launch loses
  Fredoka/Nunito. Self-host in phase 3.
- **Node** here is v25 (via conda), which is ahead of Vercel's supported
  runtimes — pin the Node version in Vercel config at deploy time rather than
  assuming parity with local.
- **Pep talk** (phase 4): prompt must use `Settings.userName` and
  `Settings.coach.name`. The reference's `coachPrompt` (350) hardcodes a name.

---

## 10. Phase 2 handover

Open decisions and the one genuinely risky gap, recorded so the phase-2 agents
don't each answer them differently.

**The finish write-back is the highest-risk unwritten code.** Phase 1 tests
`evaluate()` per exercise, but nothing yet calls `evaluateWorkout()` and
*applies* its results: assigning `nextWeight`/`nextStage`/`nextBase` back onto
each `ProgramExercise`, building the `Session`, and writing both. A correct
engine still corrupts the program if that write-back is wrong, and it's the
one place where an off-by-one in `base` silently changes next week's weights.
Assign it to **one** agent, with tests that drive a whole workout through
start → log → finish → re-read.

**Session ids must be minted through `data/sessionId.ts`.** `Session.startedAt`
is minute-granular (see the doc on the field). The save path calls
`sessionStartedAt()` and `appSessionId()`; nothing should build an `app:` id by
hand. `sessionId.test.ts` pins the export/re-import round trip.

**Exact-string exercise matching is intentional in `bestBefore` too**, not just
`prevSets`. `Bench Press (Dumbbell)` and `Bench Press (Barbell)` are different
exercises, so a dumbbell best never suppresses a barbell PR. Do not "improve"
either into fuzzy or cross-equipment matching.

**Units are threaded through the engine as explicit parameters** — `moodNow`
takes both the program's unit and the display unit, and `bestBefore` takes a
comparison unit. That's correct but verbose, and if five screens each pass
units into engine calls it will drift. Phase 2 should put a single display
boundary in the UI layer (one place that converts storage units to display
units) so screens never pass a unit into an engine call. Decide this before
building the screens, not after.
