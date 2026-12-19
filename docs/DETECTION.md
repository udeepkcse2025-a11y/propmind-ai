# Recurring Issue Detection & Evidence Guide

> **Principle:** *"Other platforms manage complaints. PropMind finds the problem behind them."*

The detection engine lives in `backend/app/services/issue_detection.py`. It is **deterministic, explainable, and strictly scoped to a single property**.

---

## 1. Grouping Rules

1. **Same property only:** Complaints from different properties are never compared.
2. **Active statuses only:** Only `OPEN`, `ACKNOWLEDGED`, and `IN_PROGRESS` complaints participate in clustering. `RESOLVED` and `CLOSED` complaints are excluded from building active clusters.
3. **Rolling time window:** Defaults to the last `30` days (`1–365` configurable on manual re-run).
4. **At least 2 distinct apartments:** Repeated complaints from the same unit never form a shared-building cluster.
5. **Semantic + area matching (negative-case safe):**
   - Each complaint is normalized (via Gemini when configured, or a strict English-only keyword fallback when disabled) into `{area, component, issue_type, symptoms}`.
   - Complaints are grouped by `(area, issue_family)` with category compatibility checks (`PLUMBING` ↔ `DRAINAGE` allowed only when the symptom family matches).
   - Generic words like `"water"` or `"leak"` alone **never** trigger grouping.
   - Fixture leaks (`sink_leak`, `shower_leak`, `tap_leak`) promote to `pipe_leak` **only** when `"pipe_leak"` is explicitly present in the normalized `symptoms` array.
   - Kitchen tap leaks never group with bathroom drain blockages; electrical issues never group with plumbing/drainage.
6. **Explicit topology (no vertical assumptions):** Vertically aligned apartments are **never** assumed to share a pipe. A cluster is linked to an `InfrastructureGroup` only when **all** affected units share an explicit `UnitInfrastructureLink`.
7. **Idempotency & lifecycle:**
   - Each cluster uses a deterministic `cluster_key` (`{category}:{area}:{issue_family}:{scope}`).
   - Existing `POSSIBLE_SHARED_ISSUE` clusters auto-resolve to `RESOLVED` when fewer than 2 distinct units retain an active linked complaint.
   - `RESOLVED` clusters reopen to `POSSIBLE_SHARED_ISSUE` if 2+ distinct units submit matching active complaints again.
   - Owner decisions `DISMISSED` and `CONFIRMED` are **never** overwritten automatically.

---

## 2. Structured Evidence Signals

Every cluster persists an `evidence_signals` array of `{key, label, matched, detail}` objects:

| Key | Matched When | Example Detail |
| :--- | :--- | :--- |
| `same_issue_family` | Always `true` for a valid cluster | `drainage / flow` |
| `same_area` | Normalized area is not `unknown` | `bathroom` |
| `same_block_or_tower` | All affected units share one `BuildingBlock` | `Tower A` |
| `shared_infrastructure_link` | All affected units share an explicit `InfrastructureGroup` | `Tower A Drainage Stack 1 (DRAINAGE_STACK)` |
| `time_proximity` | All linked active complaints fall within `7` days | `3 complaints within 2 days` |
| `multi_language` | Linked complaints span `2+` languages | `EN, HI, TE` |
| `historical_recurrence` | `>= 1` `RESOLVED`/`CLOSED` matching complaint in the same block/group within the last `180` days | `1 resolved/closed matching complaint(s) in last 180 days` |

---

## 3. Rule-Based Attention Level

`attention_level` is a **rule-based heuristic, NOT a statistical probability**:

- **`HIGH`**: `shared_infrastructure_link` is matched **AND** `time_proximity` is matched (≤ 7 days) **AND** `>= 3` distinct apartments are affected.
- **`MEDIUM`**: `>= 3` distinct apartments affected, **OR** exactly `2` distinct apartments with `shared_infrastructure_link` matched.
- **`LOW`**: All other clusters (e.g., 2 apartments without an explicit stack link).

---

## 4. Known Limitations

- **Unconfigured AI key:** When `GEMINI_API_KEY` is blank, non-English complaints cannot be translated or normalized by AI and are marked `SKIPPED`. Only the strict English-only keyword fallback runs.
- **No automatic stack inference:** Owners must map drainage stacks/risers in **Building & Flats** for `shared_infrastructure_link` to match.
- **Heuristic, not predictive:** Detection finds co-occurring complaints; owners must physically verify faults before confirming.
- **Single-process background tasks:** Auto-translation and auto-detection run in FastAPI `BackgroundTasks` (suitable for single-instance deployment; a durable task queue is recommended for multi-worker production).
