# Krikbuzz Live

A real-time, mobile-first cricket match centre with AI. An always-on demo match (`demo`) bowls a ball every 2 seconds.

**Live link:** TODO (not deployed yet)

## Setup

Needs Node 20.19+ (or 22.12+) and Docker Desktop.

```bash
npm install
cp .env.example .env    # set JWT_SECRET, ADMIN_PASSWORD, GEMINI_API_KEY
npm run db:up           # Postgres 16 and Redis 7
npm run dev             # API on http://localhost:4000
npm run dev:web         # second terminal: http://localhost:5173
npm test                # needs the databases running
```