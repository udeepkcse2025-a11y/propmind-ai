# PropMind AI — System Architecture

PropMind AI is a full-stack property management platform built around one core workflow: **turning multilingual tenant complaints into explainable, owner-verified infrastructure insights**.

## High-Level Data Flow

```mermaid
flowchart LR
    T["Tenant Portal (React + TS)"] -->|JWT + REST| API["FastAPI Backend (/api)"]
    O["Owner Dashboard (React + TS)"] -->|JWT + REST| API

    API -->|SQLAlchemy 2 + Alembic| DB[("PostgreSQL")]
    API -->|Private images| FS["Local Private Storage"]

    API -->|Image draft & translation & normalization| AI["Gemini Interactions API (optional)"]
    API -->|BackgroundTasks| BG["Async Post-Submit Pipeline"]

    BG -->|1. Translate to owner language| AI
    BG -->|2. Normalize to English + symptoms| AI
    BG -->|3. Group active complaints| DET["Recurring Issue Detection Engine"]
    DET -->|Read units & stacks| DB
    DET -->|Persist clusters & signals| DB

    O -->|Review evidence & verify| API
    O -->|Manage stacks & heatmap| API
```

## Components

| Layer | Technology | Responsibility |
| :--- | :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, React Router 7 | Tenant portal, owner complaint dashboard, dynamic building heatmap, AI Insights & evidence modal, infrastructure topology manager. |
| **API** | FastAPI, Pydantic v2, `httpx` | Strict role-based auth (`OWNER` / `TENANT`), property isolation, multipart image validation, async background translation & detection. |
| **Security** | Argon2id (`argon2-cffi`), JWT (`PyJWT`) | Hashed passwords, composite foreign keys enforcing property consistency in PostgreSQL, private authenticated image streaming. |
| **Database** | PostgreSQL 14+, SQLAlchemy 2, Alembic | Users, properties, blocks, units, tenant assignments, invitations, complaints, attachments, infrastructure topology, recurring issue clusters. |
| **AI Layer** | Gemini Interactions API (`gemini-3.5-flash-lite`) with `Disabled*` fallbacks | Vision draft assistant (tenant language), complaint translation (tenant → owner language), multilingual symptom normalization (`en`, `ta`, `te`, `hi`, `ml`). |
| **Detection** | Pure Python deterministic service (`app/services/issue_detection.py`) | Groups active complaints across distinct apartments, scores explicit topology links, computes rule-based `attention_level`, auto-resolves/reopens clusters. |

## Key Design Invariants

- **Strict tenant & property isolation:** Every owner query scopes by `Property.owner_id == current_owner.id` and returns `404` for foreign IDs. Composite foreign keys guarantee `(unit_id, property_id)` and `(complaint_id, property_id)` consistency at the database layer.
- **Original text is immutable:** Translations and English normalizations live in dedicated columns alongside the verbatim tenant complaint.
- **Non-blocking AI:** Tenant complaint creation returns immediately; translation and detection run in FastAPI `BackgroundTasks` and degrade gracefully when `GEMINI_API_KEY` is unset or unreachable.
- **No fake probabilities:** `attention_level` (`HIGH` / `MEDIUM` / `LOW`) is a transparent rule-based heuristic, never a percentage or ML probability.
