# FinFlow
### Real-Time Trade Ledger & AI-Powered Financial Operations Engine

**A distributed fintech backend combining wallet infrastructure, event-driven order processing, risk controls, and agentic AI.**

[![TypeScript](https://img.shields.io/badge/TypeScript-7.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Go](https://img.shields.io/badge/Go-Matching%20Service-00ADD8?logo=go&logoColor=white)](https://go.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Kafka](https://img.shields.io/badge/Apache%20Kafka-Event%20Streaming-231F20?logo=apachekafka&logoColor=white)](https://kafka.apache.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![LangGraph](https://img.shields.io/badge/LangGraph-Multi--Agent-1C3C3C?logo=langchain&logoColor=white)](https://www.langchain.com/langgraph)

</div>

---

## Overview

FinFlow is a backend engineering project developed over **4+ months**, exploring the systems behind real-time financial applications. It brings together a transactional wallet and ledger API, asynchronous order processing, a matching-engine service, and an AI interface for authenticated financial operations.

The platform is designed around a simple boundary:

> **AI can interpret intent and propose an operation. Deterministic backend services own authorization, validation, risk checks, and financial state changes.**

The application is composed of a TypeScript API, PostgreSQL persistence, Redis coordination and caching, Kafka event pipelines, and a separate Go matching-engine process. LangGraph coordinates specialized Treasury and Trading agents that call validated backend tools.

## At a glance

**Development timeline:** 4+ months of design, implementation, integration, and testing.

| Area | Implementation |
|---|---|
| API | Node.js 22, TypeScript, Express 5 |
| Persistence | PostgreSQL, Prisma |
| Vector retrieval | pgvector, PostgreSQL full-text search |
| Cache and coordination | Redis 7, Lua scripts, BullMQ |
| Event streaming | Apache Kafka, KafkaJS |
| Matching service | Go |
| Agent orchestration | LangGraph, LangChain |
| AI interfaces | Tool calling, structured output, Server-Sent Events |
| Real-time notifications | WebSockets |
| Security controls | JWT, Argon2, Zod validation, rate limiting, idempotency, HITL |
| Observability | Prometheus metrics, Grafana, Winston |
| Deployment assets | Docker, Docker Compose, Kubernetes manifests, Nginx |
| Tests and load scripts | Vitest, Supertest, k6 |

---

## System architecture

```mermaid
flowchart TB
    U[Client / API Consumer] --> N[Nginx]
    N --> API[FinFlow API<br/>Express + TypeScript]

    API --> AUTH[Authentication & Validation]
    AUTH --> WALLET[Wallet / Ledger Services]
    AUTH --> ORDER[Order Application Service]
    AUTH --> AI[AI Gateway]

    WALLET --> PG[(PostgreSQL)]
    WALLET --> REDIS[(Redis)]
    ORDER --> PG
    ORDER --> REDIS
    ORDER --> K[(Kafka)]

    K --> MATCH[Matching Engine<br/>Go Service]
    MATCH --> K
    K --> SETTLE[Trade / Settlement Consumers]
    SETTLE --> PG

    AI --> LG[LangGraph Supervisor]
    LG --> TA[Treasury Agent]
    LG --> TRA[Trading Agent]
    TA --> TOOLS[Validated Backend Tools]
    TRA --> TOOLS
    TOOLS --> WALLET
    TOOLS --> ORDER
    AI --> RAG[Hybrid Retrieval / Graph Risk]
    RAG --> PG

    API --> WS[WebSocket Notifications]
    API --> MET[Prometheus Metrics]
    MET --> G[Grafana]
```

### Architectural responsibilities

| Component | Responsibility |
|---|---|
| Express API | HTTP entry point, middleware chain, routing, request lifecycle |
| Wallet and ledger services | Wallet operations, balance changes, ledger history |
| Order services | Order validation, application flow, matching coordination |
| Redis | Idempotency state, rate limits, wallet-related coordination, short-lived approval challenges |
| PostgreSQL | Durable users, wallets, orders, trades, ledger entries, and AI knowledge records |
| Kafka | Asynchronous order and trade event transport |
| Go matching engine | In-memory order-book processing and trade-event publication |
| LangGraph | Supervisor routing and specialized agent execution |
| Backend tool dispatcher | Schema validation and authenticated tool execution |
| Prometheus / Grafana | Metrics collection and visualization |

---

## Core capabilities

### 1. Wallet and ledger infrastructure

- User registration, login, logout, and refresh-token flows.
- Wallet creation and authenticated wallet operations.
- Deposit, withdrawal, transfer, and transaction-history routes.
- Decimal database columns for financial amounts rather than binary floating-point storage.
- Ledger entries recording transaction direction, amount, and resulting balance.
- PostgreSQL transactions for grouped database writes.
- Redis-backed idempotency middleware to prevent duplicate request execution and replay completed responses.
- Razorpay `payment.captured` webhook handling with signature verification and duplicate-event protection.

### 2. Event-driven order processing

- Authenticated order placement through the API.
- Order-processing components backed by BullMQ and Redis.
- Kafka producer and consumer services for asynchronous processing.
- Matching logic with price-time priority, partial fills, and self-match prevention in the TypeScript matching path.
- A separate Go matching-engine service with per-symbol in-memory order books.
- Trade events published back to Kafka for downstream processing.
- Settlement and analytics consumer components.

### 3. Go matching-engine service

The `matching-engine/` module is a separate Go process. It consumes order events, maintains in-memory books by symbol, and attempts to match crossing buy and sell orders.

The current order-book implementation includes:

- Separate buy and sell sides for each symbol.
- Price ordering: highest bid first and lowest ask first.
- Stable sorting to preserve insertion order at equal prices.
- Partial-fill quantity handling.
- Maker-price execution in the implemented matching routine.
- Kafka publication of matched trade events.

**Implementation boundary:** the Go order book is currently in-memory. Durable order-book recovery, replicated state, and production-grade failover are not implied by this implementation.

### 4. Agentic AI financial assistant

FinFlow exposes an authenticated AI streaming endpoint backed by LangGraph.

The multi-agent graph contains:

- **Supervisor:** classifies the request and routes it to a specialized worker.
- **Treasury agent:** handles wallet balance, transfers, transaction history, and user discovery tools.
- **Trading agent:** handles market ticker and trading-order tools.
- **Tool dispatcher:** validates arguments and supplies the authenticated user context before executing supported operations.

The graph uses PostgreSQL-backed LangGraph checkpointing and a user-scoped thread identifier.

#### AI execution boundary

```text
User prompt
    |
    v
Prompt guard + authenticated user context
    |
    v
LangGraph supervisor
    |
    +------> Treasury worker
    |            |
    |            v
    |       Validated financial tools
    |
    +------> Trading worker
                 |
                 v
            Validated trading tools
```

The LLM is not the source of truth for wallet balances or transaction state. Financial operations are dispatched to backend handlers, where application rules and persistence logic execute.

### 5. Risk evaluation and human approval

The transfer-risk service combines several signals:

- Transfer velocity from Redis.
- New-beneficiary detection using ledger history.
- Deviation from the sender's historical average debit amount.
- Graph-based counterparty risk signals.

When the risk score reaches the configured suspension threshold, the guarded transfer flow creates a short-lived approval challenge. The token is HMAC-signed, expires after five minutes, and is consumed using Redis `GETDEL` to prevent reuse.

This is an application-level approval mechanism. It should not be represented as a complete regulatory-grade fraud or identity-verification system.

### 6. Retrieval and graph-based risk context

The AI/RAG modules include:

- Document chunking and ingestion.
- Embedding generation and vector persistence using pgvector.
- Vector similarity retrieval.
- PostgreSQL full-text keyword retrieval.
- Reciprocal Rank Fusion (RRF) to combine ranked retrieval results.
- Graph traversal over modeled financial entities and relationships.
- Risk-context generation for downstream evaluation.

The current graph service contains an in-memory set of sample blacklisted entities. External sanctions-list integrations are not included in this repository.

### 7. Real-time interfaces and observability

- Server-Sent Events at the AI streaming endpoint.
- WebSocket notification service.
- Correlation middleware for request tracing.
- Prometheus metrics endpoint at `/metrics`.
- Prometheus scrape configuration and Grafana service in Docker Compose.
- Winston-based application logging and AI tracing utilities.

---

## Repository structure

```text
.
├── docker/
│   └── postgres/
│       └── init.sql
├── k8s/
│   ├── deployment.yaml
│   ├── go-matcher-deployment.yaml
│   └── service.yaml
├── matching-engine/
│   ├── consumer/
│   ├── engine/
│   ├── models/
│   ├── producer/
│   ├── main.go
│   ├── go.mod
│   └── Dockerfile
├── prisma/
│   ├── migrations/
│   └── schema.prisma
├── scripts/
│   └── seed-load-user.ts
├── src/
│   ├── ai/
│   │   ├── graph/
│   │   │   └── multi_agent/
│   │   ├── rag/
│   │   ├── schema/
│   │   ├── tests/
│   │   ├── tools/
│   │   └── utils/
│   ├── config/
│   ├── controllers/
│   ├── errors/
│   ├── middlewares/
│   ├── repositories/
│   ├── routes/
│   ├── scripts/
│   ├── services/
│   ├── tests/
│   │   └── integration/
│   ├── types/
│   ├── utils/
│   ├── validators/
│   ├── workers/
│   ├── app.ts
│   └── server.ts
├── docker-compose.yml
├── Dockerfile
├── nginx.conf
├── prometheus.yml
├── load-test.js
├── load-test-ai.js
├── hardtest.mjs
├── package.json
└── README.md
```

### Important source areas

| Path | What lives here |
|---|---|
| `src/routes/` | Versioned API route definitions |
| `src/controllers/` | HTTP request handlers |
| `src/services/` | Wallet, order, risk, approval, Kafka, and notification services |
| `src/repositories/` | Database access abstractions |
| `src/middlewares/` | Authentication, validation, correlation, rate limiting, idempotency, and metrics |
| `src/ai/graph/` | LangGraph state, supervisor, workers, and streaming runner |
| `src/ai/rag/` | Ingestion, embeddings, vector search, hybrid retrieval, and graph context |
| `src/ai/tools/` | Guarded AI tool execution |
| `src/workers/` | Background order worker and checkpoint pruning |
| `matching-engine/` | Standalone Go Kafka consumer and order-book process |
| `prisma/` | Data model and SQL migrations |

---

## API reference

All application routes are mounted under `/api/v1`.

| Method | Endpoint | Authentication | Purpose |
|---|---|---:|---|
| `POST` | `/auth/signUp` | No | Create an account |
| `POST` | `/auth/login` | No | Authenticate and issue tokens |
| `POST` | `/auth/logout` | Refresh cookie | Revoke refresh session |
| `POST` | `/auth/refresh` | Refresh cookie | Rotate/refresh tokens |
| `POST` | `/wallet/create` | Yes | Create a wallet |
| `POST` | `/wallet/deposit` | Yes | Deposit funds |
| `POST` | `/wallet/withdraw` | Yes | Withdraw funds |
| `POST` | `/wallet/transfer` | Yes | Transfer funds |
| `POST` | `/wallet/airdrop` | Yes | Development faucet; disabled in production |
| `GET` | `/wallet/history` | Yes | Wallet transaction history |
| `POST` | `/order/place` | Yes | Place a trading order |
| `GET` | `/ledger/history` | Yes | Retrieve ledger history |
| `POST` | `/ai/stream` | Yes | Stream an AI assistant response over SSE |
| `POST` | `/webhook/razorpay` | Webhook signature | Process Razorpay payment webhook |
| `GET` | `/metrics` | No route-level auth | Expose Prometheus metrics |

### Request conventions

- Authenticated endpoints use the access token expected by the JWT authentication middleware.
- Wallet and order mutation routes use the `X-Idempotency-Key` header.
- Request payloads are validated with Zod schemas.
- The AI streaming route expects a JSON body containing a non-empty `prompt` string.
- The Razorpay webhook requires a valid `x-razorpay-signature` header and `RAZORPAY_WEBHOOK_SECRET`.

Example order request:

```http
POST /api/v1/order/place
Authorization: Bearer <access-token>
Content-Type: application/json
X-Idempotency-Key: order-unique-request-001
```

```json
{
  "symbol": "BTC_USDT",
  "type": "LIMIT",
  "side": "BUY",
  "quantity": 0.001,
  "price": 50000
}
```

Example AI streaming request:

```http
POST /api/v1/ai/stream
Authorization: Bearer <access-token>
Content-Type: application/json
Accept: text/event-stream
```

```json
{
  "prompt": "Summarize my recent wallet activity."
}
```

The stream emits named SSE events such as `status`, `tool_status`, `token`, `done`, and `error`.

---

## Data model

The Prisma schema currently defines these primary entities:

| Model | Purpose |
|---|---|
| `User` | Account identity and authentication data |
| `Wallet` | Per-user INR wallet with balance, locked amount, and version |
| `Order` | Buy/sell order details, type, price, quantity, and status |
| `Trade` | Executed trade linking buy and sell orders |
| `LedgerEntry` | Wallet credit/debit history and resulting balance |
| `DocumentKnowledge` | Chunked knowledge content and vector embedding |
| `AssetBalance` | Per-user asset quantity and locked quantity |

Financial amounts use PostgreSQL `Decimal` columns. The `DocumentKnowledge` model declares a 1536-dimensional pgvector embedding.

---

## Local development

### Prerequisites

Install the following before starting:

- Node.js 22+
- npm
- Docker and Docker Compose
- Go toolchain compatible with the `matching-engine/go.mod` declaration
- An LLM provider API key for AI functionality
- k6 for load testing (optional)

### 1. Clone and install

```bash
git clone <your-repository-url>
cd <repository-directory>

npm ci
```

### 2. Configure environment variables

Create a `.env` file in the repository root.

```dotenv
# Application
PORT=3000
NODE_ENV=development
CORS_ORIGIN=http://localhost:3000

# Authentication: use long, random secrets (32+ characters)
JWT_SECRET=replace_with_a_long_random_secret_at_least_32_chars
JWT_REFRESH_SECRET=replace_with_another_long_random_secret_32_chars

# PostgreSQL
POSTGRES_USER=dev_user
POSTGRES_PASSWORD=replace_with_a_local_database_password
POSTGRES_DB=fintech_ledger
DATABASE_URL=postgresql://dev_user:replace_with_a_local_database_password@localhost:5432/fintech_ledger?schema=public

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=

# Kafka
KAFKA_BROKERS=localhost:9092

# Matching implementation: ts or go
MATCHING_ENGINE=ts

# AI provider configuration
OPENAI_API_KEY=your_provider_api_key
OPENAI_BASE_URL=https://your-compatible-provider-base-url/v1
GEMINI_API_KEY=your_gemini_api_key

# Optional integrations
RAZORPAY_WEBHOOK_SECRET=your_razorpay_webhook_secret

# Grafana
GRAFANA_ADMIN_PASSWORD=replace_with_a_strong_local_password
```

Use the provider-compatible base URL and credentials required by your selected model provider. Never commit `.env` or real credentials.

### 3. Start infrastructure

```bash
docker compose up -d
```

The Compose stack defines:

| Service | Local address |
|---|---|
| PostgreSQL | `localhost:5432` |
| Redis | `localhost:6379` |
| Kafka | `localhost:9092` |
| Prometheus | `http://localhost:9090` |
| Grafana | `http://localhost:3000` |
| Nginx | `http://localhost:80` |

The Compose file also defines Zookeeper for the configured Kafka broker.

### 4. Generate Prisma Client and apply migrations

```bash
npx prisma generate
npx prisma migrate deploy
```

The repository includes PostgreSQL initialization SQL and versioned Prisma migrations. Review the migration history and database state before applying migrations to any non-disposable database.

### 5. Build and start the API

```bash
npm run build
npm run dev
```

The development script uses `tsc-watch` and starts the compiled server after successful compilation.

The API listens on the configured `PORT` (default: `3000`).

### 6. Run the Go matching engine

In a separate terminal:

```bash
cd matching-engine
go mod download
go run .
```

The Go process expects its Kafka broker configuration to be reachable using the broker address configured in its source. Verify the broker address and topic configuration before running it outside the intended local environment.

---

## Testing

### Run the automated test suite

```bash
npm test
```

Vitest is configured to discover tests under `src/**/*.test.ts`.

The repository includes tests covering areas such as:

- Authentication, wallet, and order integration flows.
- Ledger and audit-trail behavior.
- Risk-policy rules.
- Human approval flows.
- Security guardrails.
- Rebalance logic.
- Chaos/recovery scenarios.
- AI evaluation and tracing.

### Run the k6 API load test

```bash
k6 run \
  -e TARGET_URL=http://localhost:3000 \
  -e AUTH_TOKEN=<access-token> \
  load-test.js
```

### Run the AI streaming load test

```bash
k6 run \
  -e TARGET_URL=http://localhost:3000 \
  -e AUTH_TOKEN=<access-token> \
  load-test-ai.js
```

The scripts define their own virtual-user stages and thresholds. Actual throughput and latency depend on hardware, database configuration, network conditions, workload mix, and upstream LLM limits.

**Do not treat a configured k6 target, a passing test threshold, or a script comment as a measured benchmark result.** Publish performance figures only with reproducible run details and captured results.

---

## Configuration and infrastructure notes

- `docker-compose.yml` defines the local PostgreSQL, Redis, Kafka/Zookeeper, Prometheus, Grafana, and Nginx services.
- `Dockerfile` builds the TypeScript API into a Node.js runtime image.
- `matching-engine/Dockerfile` builds the Go matching-engine service.
- `k8s/` contains Kubernetes deployment and service manifests for the API and Go matching service.
- `nginx.conf` contains the Nginx reverse-proxy configuration.
- `prometheus.yml` configures scraping of the API metrics endpoint.

The Kubernetes manifests are deployment starting points, not a complete production cluster configuration. Review image publishing, secrets, networking, storage, probes, resource requests/limits, and broker/database service discovery before deploying.

---

## Engineering decisions

| Decision | Why it matters |
|---|---|
| PostgreSQL for durable financial state | Transactional persistence and relational integrity |
| Decimal columns for money | Avoid binary floating-point representation errors in stored financial values |
| Redis for short-lived coordination | Fast access to idempotency, rate-limit, and approval state |
| Kafka for asynchronous events | Decouple order processing and downstream consumers |
| Separate Go matching process | Isolate order-book processing from the HTTP API process |
| LangGraph for orchestration | Explicit supervisor/worker flow and checkpointed conversations |
| Zod before tool dispatch | Reject malformed tool arguments before business handlers execute |
| Authenticated user context | Bind sensitive operations to the requesting account |
| Human approval for elevated-risk transfers | Require an explicit approval step before a suspended transfer proceeds |
| Prometheus metrics | Make service behavior observable during development and load tests |

---

## Current implementation boundaries

FinFlow is an engineering project and should not be presented as a regulated, production-ready exchange or banking platform without further work.

The following boundaries are visible in the current codebase and should be considered before production use:

1. **Go order-book durability:** the Go matching engine stores its order books in process memory. Persistence, replay/recovery, leader election, and replicated matching state are not implemented in that module.
2. **Audit-trail persistence:** the current hash-linked audit-trail service stores entries in an in-memory array. It is not a durable, tamper-proof external audit log.
3. **Graph intelligence data:** the graph-risk service uses modeled graph relationships and sample blacklisted entities. A live sanctions or external intelligence provider is not integrated.
4. **Financial reconciliation:** payment, wallet, trade, and ledger flows need end-to-end reconciliation, idempotent settlement guarantees, and failure-recovery testing before handling real funds.
5. **Distributed consistency:** Redis, Kafka, and PostgreSQL operations span separate systems. Their failure modes, retries, outbox/inbox patterns, and reconciliation behavior need explicit production validation.
6. **Deployment hardening:** the Kubernetes manifests and Compose stack are useful development/deployment assets, but require environment-specific secrets, network policies, health checks, persistent storage, and operational controls.
7. **Security review:** perform a full threat model and independent security review, including webhook raw-body signature verification, token lifecycle, authorization boundaries, rate limits, secret rotation, and observability data exposure.

These are deliberate engineering boundaries to make clear; they should be closed and verified before real-money usage.

---

## Roadmap

Potential next engineering milestones:

- [ ] Add durable order-book snapshots and deterministic Kafka replay.
- [ ] Introduce an outbox/inbox strategy for database-to-Kafka event consistency.
- [ ] Add reconciliation jobs for wallet, ledger, payment, and trade state.
- [ ] Persist audit events in durable storage with externally anchored integrity checks.
- [ ] Replace sample graph intelligence with a governed, versioned data source.
- [ ] Add end-to-end failure-injection tests for Kafka, Redis, PostgreSQL, and worker restarts.
- [ ] Add service health/readiness probes and production-grade Kubernetes configuration.
- [ ] Publish benchmark reports with hardware, workload, test duration, and p50/p95/p99 latency.
- [ ] Add API contract documentation and reproducible local demo data.

---

## Contributing

Contributions and engineering feedback are welcome.

1. Fork the repository.
2. Create a focused branch.
3. Keep financial state changes inside validated application/service boundaries.
4. Add or update tests for behavior changes.
5. Run the build and test suite.
6. Open a pull request describing the design, trade-offs, and verification performed.

For security-sensitive issues, do not publish credentials, tokens, or exploitable details in a public issue.

## License

No explicit open-source license is currently declared in the project manifest. All rights reserved unless a license is added to this repository.
