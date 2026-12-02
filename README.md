# Quick ERP

Quick ERP is a multi-tenant enterprise management application with a React frontend and a Spring Boot API. It has tenant workspaces for operations and a separate Super Admin workspace for platform management. The frontend covers sales, purchasing, inventory, POS, accounting, HR, projects, documents, notifications, and reporting.

## Repository layout

| Path | Purpose |
| --- | --- |
| [`frontend/`](frontend/) | React, TypeScript, Vite application and workflow QA scripts |
| [`backend/`](backend/) | Java 21, Spring Boot API, Flyway migrations, and PostgreSQL persistence |
| [`website-inquiries/`](website-inquiries/) | Separate website inquiry service |
| [`deploy/`](deploy/) | EC2 and VPS deployment scripts |

## Run locally

You need Node.js 22 or newer. To run with persistent data, you also need Docker with Compose, or Java 21 and PostgreSQL 16 for a native backend. The commands below use PowerShell from the repository root.

### 1. Start the backend and database

The Docker setup starts PostgreSQL and the API. Copy the backend environment template, then edit `backend/.env`: set `DB_PASSWORD` and a random `JWT_SECRET` of at least 32 characters, and add `http://localhost:3000` to `CORS_ALLOWED_ORIGINS`.

```powershell
Copy-Item backend/.env.example backend/.env
cd backend
docker compose up -d --build
cd ..
```

Check [http://localhost:8000/api/v1/health](http://localhost:8000/api/v1/health). A healthy response includes `"status":"ok"` and `"database":"up"`. Flyway applies database migrations when the API starts.

For a native Java/PostgreSQL setup, see [backend setup](backend/README.md#run-locally). The backend reads `backend/.env` when started from `backend/` or the repository root.

### 2. Start the frontend

Copy the frontend environment template and set `VITE_USE_MOCKS="false"` in `frontend/.env.local` to sign in through the API and load/save ERP records in PostgreSQL. Keep `VITE_API_BASE_URL="http://localhost:8000/api/v1"` for the local backend.

```powershell
Copy-Item frontend/.env.example frontend/.env.local
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open [http://localhost:3000](http://localhost:3000). The local starter accounts and their initial passwords are documented in [backend setup](backend/README.md#starter-accounts); change default credentials before any live deployment.

To explore the frontend without the API, leave `VITE_USE_MOCKS="true"` (the default). Mock records are for local workflows and are not PostgreSQL records. Switching modes does not migrate mock records to the backend.

## Data and configuration

In backend mode, the API authenticates users, scopes records to their tenant and permitted branches, and persists ERP changes in PostgreSQL. Resetting administrator access changes credentials and sessions; it does not reset the tenant's business records. Back up the database before upgrades or production changes. A fresh database can receive starter data; `SEED_DEMO_DATA=false` disables demo transactions. See [backend configuration](backend/README.md#configuration-environment-variables) for seed, SMTP, CORS, session, and production settings.

The AI assistant uses backend-only configuration such as `GEMINI_API_KEY`; never put secrets in `VITE_*` values, which are exposed to the browser. Email delivery requires SMTP configuration. Without SMTP, password reset messages are written to the backend log for local development. See [AI release readiness](backend/AI_RELEASE_READINESS.md) for AI setup and verification boundaries.

## Checks

Run frontend checks from `frontend/`:

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
npm.cmd run qa:all
```

Run backend tests from `backend/` with Java 21:

```powershell
.\mvnw.cmd test
```

Backend database integration tests require `QUICKERP_TEST_DB_URL`; without it, the unit tests still run and database tests are skipped. The frontend QA scripts check source and service workflows; they do not prove browser behavior or live email, payment, or AI provider delivery.

## More documentation

- [Frontend architecture and modules](frontend/README.md)
- [Backend API, security, and deployment details](backend/README.md)
- [Frontend/backend contract map](frontend/docs/BACKEND_API_HANDOFF.md)
- [Website inquiry service](website-inquiries/README.md)
- [EC2 deployment script](deploy/ec2/setup-server.sh) and [VPS deployment script](deploy/vps/setup-vps.sh)
