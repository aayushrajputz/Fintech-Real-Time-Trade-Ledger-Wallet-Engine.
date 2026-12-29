# FinFlow Core

**A real-time fintech backend for wallet management, trade execution, and agent-assisted financial operations.**

[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Kafka](https://img.shields.io/badge/Kafka-231F20?logo=apachekafka&logoColor=white)](https://kafka.apache.org/)
[![Go](https://img.shields.io/badge/Go-00ADD8?logo=go&logoColor=white)](https://go.dev/)

FinFlow Core is a fintech backend that manages INR wallets, crypto asset balances, limit orders, and transaction ledger operations.

It combines a TypeScript API, PostgreSQL-backed financial operations, Redis-based infrastructure, asynchronous job processing, and a LangGraph-powered AI co-pilot.

Authenticated users can interact with wallet and trading functionality through REST APIs or natural-language AI workflows.

> **Project maturity:** Development project. Some modules are integrated, while others remain standalone prototypes or incomplete integrations. See [Project Status](#project-status).

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Order Processing](#order-processing-and-reliability)
- [Technology Stack](#technology-stack)
- [Getting Started](#getting-started)
- [Configuration](#configuration)
- [API Reference](#api-reference)
- [AI Co-Pilot](#ai-co-pilot)
- [Testing](#testing)
- [Project Structure](#project-structure)
- [Project Status](#project-status)
- [Roadmap](#roadmap)

## Features

### Wallets and ledger

- INR wallet creation and balance management.
- Deposits, withdrawals, and peer-to-peer transfers.
- Transaction history with cursor-based pagination.
- Decimal-based storage for monetary values and asset quantities.
- Idempotency keys on supported money-moving endpoints.
- PostgreSQL-backed transaction records.

### Trading

- Limit-order placement.
- Price-time priority matching in the integrated TypeScript matching path.
- Partial order fills.
- Fund and asset reservation during order placement.
- PostgreSQL row-level locking during settlement.
- Self-match prevention.
- Asynchronous order processing through BullMQ and Kafka-based paths.

### Authentication and security

- Argon2 password hashing.
- Short-lived access tokens.
- Refresh-token rotation and revocation.
- HTTP-only refresh-token cookies.
- Zod request validation.
- Helmet security headers.
- Redis-backed rate limiting.
- Prompt-injection screening for AI requests.

### AI co-pilot

- LangGraph supervisor with specialised Treasury and Trading agents.
- Natural-language wallet and trading interactions.
- Tool-based execution with authenticated user context.
- Server-Sent Events for streaming responses.
- PostgreSQL-backed conversation checkpointing.

### Observability

- Prometheus metrics endpoint.
- Correlation IDs.
- Structured logging using Winston.
- Docker Compose-based local infrastructure.

## Architecture

The application currently has two order-processing paths. They should be treated separately because they use different infrastructure and reservation mechanisms.

### Integrated TypeScript application

```mermaid
flowchart TD
    Client([Client]) --> API[Express API]

    API --> REST[REST Order Endpoint]
    API --> AI[LangGraph Supervisor]

    REST --> Redis[(Redis Lua Reservation)]
    Redis --> BullMQ[BullMQ]
    BullMQ --> Worker[Order Worker]

    AI --> Treasury[Treasury Agent]
    AI --> Trading[Trading Agent]

    Trading --> Kafka[Kafka order-events]
    Kafka --> Consumer[Node.js Consumer]

    Worker --> Matcher[TypeScript Matching Engine]
    Consumer --> Matcher

    Treasury --> DB[(PostgreSQL)]
    Matcher --> DB
```

### Polyglot Go matching & settlement pipeline

```mermaid
flowchart LR
    API[Express API] -->|order-events| Kafka[Apache Kafka]
    Kafka --> Go[Go Matching Engine]
    Go -->|trade-events| Settlement[Node.js Trade Settlement Consumer]
    Settlement --> DB[(PostgreSQL)]
    Settlement -->|order:updated| WS[WebSocket /ws]
```

The Go matching engine consumes `order-events`, matches orders in-memory, and emits `trade-events` to Kafka, which `runTradeSettlementConsumer` settles in PostgreSQL and pushes to clients over `/ws`.

### Infrastructure responsibilities

| Component | Responsibility |
|---|---|
| PostgreSQL | Persistent financial records and application data |
| Redis | Wallet cache, reservations, idempotency, rate limiting, token revocation |
| BullMQ | REST order-processing jobs |
| Kafka | Asynchronous AI trading events |
| TypeScript matcher | Integrated order-matching path |
| Go matcher | High-speed Kafka-backed order-matching service (`trade-events`) |
| LangGraph | AI workflow orchestration |

PostgreSQL is the authoritative persistence layer for financial records. Redis is used for supporting infrastructure and should not be treated as the permanent financial source of truth.

## Order Processing and Reliability

### REST order flow

The REST order endpoint currently uses the following flow:

1. The authenticated client submits an order with an idempotency key.
2. Redis Lua performs the configured balance-reservation operation.
3. The order is submitted to BullMQ.
4. A background worker processes the job.
5. Database transactions and the matching service handle subsequent order processing.

### AI trading flow

The AI trading path follows a different sequence:

1. The authenticated user sends a natural-language request.
2. The LangGraph supervisor routes the request to the Trading agent.
3. The agent invokes the order-placement tool.
4. The AI order path performs its database-side fund-locking operation.
5. An order event is published to Kafka.
6. A Node.js consumer processes the event and invokes the matching service.

### Reliability considerations

Asynchronous processing introduces failure scenarios that require explicit recovery strategies.

| Failure scenario | Required handling |
|---|---|
| Redis unavailable | Reject or defer new reservation requests |
| BullMQ worker failure | Retry eligible jobs and reconcile pending reservations |
| Kafka publish failure | Preserve the order state and retry or compensate |
| Kafka duplicate delivery | Make consumer-side processing idempotent |
| Database transaction failure | Roll back the affected database transaction |
| Matching failure | Keep the order recoverable and reconcile its state |
| Worker timeout | Verify settlement state before releasing reserved funds |

**Important:** Redis, BullMQ, Kafka, and PostgreSQL do not share one distributed ACID transaction. A successful operation in one system does not automatically guarantee success in another.

The application should not release a reservation solely because a worker timed out. It must first verify whether the corresponding order has already been processed or settled.

### Idempotency

Idempotency keys help prevent duplicate processing of supported client requests.

For asynchronous consumers, a separate durable processing guard is necessary. A consumer should identify an event using a stable event or order identifier and enforce uniqueness within the database transaction that performs the financial operation.

This protects against duplicate message delivery and acknowledgement failures.

> The exact retry, reservation-expiry, reconciliation, and compensation guarantees depend on the implemented worker and persistence logic. They should not be interpreted as cross-system exactly-once execution.

## Technology Stack

| Layer | Technology |
|---|---|
| API | Node.js, TypeScript, Express 5, Zod |
| Database | PostgreSQL 15, pgvector, Prisma |
| Cache and job processing | Redis 7, BullMQ |
| Event streaming | Apache Kafka, KafkaJS |
| AI orchestration | LangGraph, LangChain |
| AI providers | OpenAI-compatible API, Groq-compatible endpoint |
| Embeddings | Google GenAI |
| Matching engine | Go, kafka-go |
| Infrastructure | Docker Compose, Nginx |
| Monitoring | Prometheus, Grafana |
| Testing | Vitest, Supertest, k6 |

## Getting Started

### Prerequisites

- Node.js 22 LTS recommended.
- Docker and Docker Compose.
- PostgreSQL, Redis, and Kafka infrastructure.
- `OPENAI_API_KEY` for AI functionality.
- `GEMINI_API_KEY` for embedding functionality.

### Installation

```bash
git clone <repository-url>
cd <repository-folder>

npm install
```

Create a `.env` file using the configuration below.

Start the infrastructure:

```bash
docker compose up -d postgres redis zookeeper kafka
```

Generate Prisma Client and apply migrations:

```bash
npx prisma generate
npx prisma migrate deploy
```

Start the development server:

```bash
npm run dev
```

The API is available at:

```text
http://localhost:3000
```

### Kubernetes (Local Cluster)

Build the multi-stage container image (`Dockerfile`), inject `.env` as a Kubernetes Secret, and deploy 2 API replicas behind a `NodePort` service (`30080`):

```bash
docker build -t finflow-api:latest .
kubectl create secret generic finflow-secrets --from-env-file=.env
kubectl apply -f k8s/
kubectl get pods,svc
```

| Resource | Details |
|---|---|
| `k8s/deployment.yaml` | `finflow-api` Deployment (`replicas: 2`, `containerPort: 3000`, `secretRef: finflow-secrets`) |
| `k8s/service.yaml` | `finflow-api-service` (`NodePort 30080` $\rightarrow$ `targetPort: 3000`) |

## Configuration

Example development configuration:

```env
# Server
PORT=3000
NODE_ENV=development
CORS_ORIGIN=http://localhost:5173

# PostgreSQL
DATABASE_URL=postgresql://dev_user:change_me@localhost:5432/fintech_ledger
POSTGRES_PASSWORD=change_me

# Grafana
GRAFANA_ADMIN_PASSWORD=change_me

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379

# Kafka
KAFKA_BROKERS=localhost:9092

# Authentication
JWT_SECRET=replace_with_a_random_secret_of_at_least_32_characters
JWT_REFRESH_SECRET=replace_with_a_different_random_secret

# AI
OPENAI_API_KEY=
OPENAI_BASE_URL=https://api.groq.com/openai/v1
GEMINI_API_KEY=
```

The configured model identifiers are defined in:

```text
src/ai/utils/model.router.ts
```

The selected provider must support the configured model identifiers.

**Security note:** These are development placeholders. Use unique secrets and managed credentials in any deployed environment. Never commit real API keys or production passwords.

## API Reference

Base URL:

```text
/api/v1
```

Protected endpoints require:

```http
Authorization: Bearer <accessToken>
```

Supported idempotent endpoints require:

```http
X-Idempotency-Key: <unique-key>
```

### Authentication

| Method | Endpoint | Request fields | Notes |
|---|---|---|---|
| POST | `/auth/signUp` | `name`, `email`, `password` | Rate limited |
| POST | `/auth/login` | `email`, `password` | Rate limited |
| POST | `/auth/refresh` | Refresh cookie | Refreshes access credentials |
| POST | `/auth/logout` | Refresh cookie | Revokes refresh token |

### Wallet and ledger

| Method | Endpoint | Request fields | Notes |
|---|---|---|---|
| POST | `/wallet/create` | None | One wallet per user |
| POST | `/wallet/deposit` | `amount` | Idempotent |
| POST | `/wallet/withdraw` | `amount` | Idempotent |
| POST | `/wallet/transfer` | `toUserId`, `amount` | Idempotent |
| POST | `/wallet/airdrop` | `asset`, `amount` | Development faucet |
| GET | `/wallet/history` | `limit`, `cursor` | Maximum 100 records per page |
| GET | `/ledger/history` | None | Ledger history |

### Trading and AI

| Method | Endpoint | Request fields | Notes |
|---|---|---|---|
| POST | `/order/place` | `symbol`, `side`, `type`, `quantity`, `price` | LIMIT orders; returns HTTP 202 |
| POST | `/ai/stream` | `prompt` | Server-Sent Events; rate limited |
| POST | `/webhook/razorpay` | Razorpay `payment.captured` payload | HMAC-SHA256 signature (`x-razorpay-signature`) + Redis idempotency |
| WS | `/ws?token=<jwt>` | Query param `token` | JWT-authenticated real-time order notifications |

### Example: Place a limit order

```bash
curl -X POST http://localhost:3000/api/v1/order/place \
  -H "Authorization: Bearer $TOKEN" \
  -H "X-Idempotency-Key: $(uuidgen)" \
  -H "Content-Type: application/json" \
  -d '{
    "symbol": "BTC_INR",
    "side": "BUY",
    "type": "LIMIT",
    "quantity": 0.001,
    "price": 5000000
  }'
```

## AI Co-Pilot

FinFlow includes a LangGraph-based supervisor that routes user requests to specialised agents.

### Agent capabilities

| Agent | Available tools |
|---|---|
| Treasury | `get_wallet_balance`, `search_user`, `transfer_funds`, `get_transaction_history` |
| Trading | `get_market_ticker`, `place_trading_order` |

### Streaming

The `/ai/stream` endpoint uses Server-Sent Events.

Supported event types include:

- `status`
- `tool_status`
- `token`
- `done`
- `error`

Conversation state is checkpointed in PostgreSQL. Threads older than 30 days are pruned.

### Terminal client

A terminal-based chat client is available:

```bash
npx tsx src/ai/chat.ts
```

### AI safety and execution boundaries

AI-generated instructions should not be treated as trusted financial commands.

The AI co-pilot operates through application-defined tools and authenticated execution context. Its model output is distinct from the actual financial operations performed by backend services.

Risk scoring and human-in-the-loop approval modules exist, but are not currently connected to the live transfer flow. See [Project Status](#project-status).

## Testing

Run the test suite:

```bash
npm test
```

Run the order API load test:

```bash
k6 run -e AUTH_TOKEN=<token> load-test.js
```

Run the AI streaming load test:

```bash
k6 run -e AUTH_TOKEN=<token> load-test-ai.js
```

Run end-to-end and adversarial AI checks:

```bash
node hardtest.mjs
```

Integration tests require the infrastructure services to be running.

### Load-test preparation

Create a funded test user:

```bash
npx tsx scripts/seed-load-user.ts
```

> Benchmark results should be reported with the tested environment, virtual-user count, duration, request count, HTTP success rate, latency percentiles, and error rate. No throughput figure is presented here as a production capacity guarantee.

## Project Structure

```text
├── src/
│   ├── ai/              # Agents, tools, RAG and guardrails
│   ├── config/          # Environment, database, Redis, Kafka and queue
│   ├── controllers/     # HTTP controllers
│   ├── services/        # Business logic and matching
│   ├── repositories/    # Data access
│   ├── middlewares/     # Authentication, idempotency, rate limiting, metrics
│   ├── routes/          # API routes
│   ├── validators/      # Zod schemas
│   └── workers/         # Order worker and checkpoint pruner
├── k8s/                 # Kubernetes Deployment (2 replicas) & NodePort Service
├── matching-engine/     # Standalone Go matching prototype
├── prisma/              # Schema and migrations
├── scripts/             # Utility scripts
├── Dockerfile           # Multi-stage Node 22 Alpine build
├── docker-compose.yml
└── nginx.conf
```

## Project Status

FinFlow Core is a development project and is not production-ready.

The following table distinguishes integrated functionality from modules that still require integration or persistence work.

| Component | Current status |
|---|---|
| Wallets, ledger, orders and authentication | Integrated |
| AI streaming and agent workflows | Integrated |
| Risk scoring and human-in-the-loop approval | Implemented and tested; not connected to live transfer flow |
| Hash-chained audit trail | In-memory; not persisted |
| Portfolio rebalancing | Planning and simulation module; no API |
| UPI-style VPA handle (`User.vpa` + Redis resolver) | `generateVpaFromEmail` wired to signup; `resolveVpaToUser` ready for P2P transfer lookup |
| Razorpay webhook | Integrated (`POST /api/v1/webhook/razorpay` with HMAC-SHA256 + Redis idempotency) |
| WebSocket notifications | Integrated (`/ws` initialized on HTTP server with JWT auth) |
| Kubernetes deployment | Multi-stage `Dockerfile` + 2-replica Deployment + `NodePort 30080` Service (`k8s/`) |
| Go matching engine | Integrated via Kafka (`order-events` $\rightarrow$ Go $\rightarrow$ `trade-events` $\rightarrow$ `runTradeSettlementConsumer` + WebSocket) |
| Reservation failure recovery | Requires additional recovery and reconciliation handling |

## Roadmap

- [ ] Connect risk scoring and human approval to AI-initiated transfers.
- [ ] Persist the hash-chained audit trail.
- [ ] Wire `resolveVpaToUser` into P2P transfers (signup VPA generation already wired).
- [x] Register the Razorpay webhook with signature verification (`POST /api/v1/webhook/razorpay`).
- [x] Initialise the WebSocket server (`/ws` in `src/server.ts`).
- [x] Complete Go matching-engine integration (`runTradeSettlementConsumer` on `trade-events`).
- [ ] Implement reservation expiry and safe release workflows.
- [ ] Add durable reconciliation for failed asynchronous processing.
- [ ] Strengthen duplicate-event protection across processing paths.
- [ ] Evaluate a transactional outbox for reliable event publication.

## License

ISC, as declared in `package.json`.
