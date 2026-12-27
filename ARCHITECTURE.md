# Architecture

## Diagram

```mermaid
flowchart TD
  Web[React web app] -->|REST| API[Express API]
  Web <-->|WebSocket| Hub[WebSocket hub]
  Sim[Ball simulator] --> DB[(Postgres)]
  API --> DB
  Hub --> DB
  Sim -->|new ball| Hub
  Sim -->|new ball| Jobs[Commentary, summaries, alerts]
  Jobs --> DB
  Jobs --> AI[Google Gemini]
  API --> AI
  Jobs --> Push[Browser push service]
  Hub <--> Redis[(Redis)]
  Redis <--> Other[Another server instance]
```

One Node server runs the API, WebSocket hub, simulator and background jobs. In production it also serves the web app.

## Data model

| Table | What it holds |
|---|---|
| users | name, email, password hash, role |
| matches | teams, venue, overs, line-ups |
| balls | every delivery with its sequence number, score and commentary |
| predictions | one per fan per over, with points |
| chat_messages | fan chat |
| chat_attempts | used for the chat rate limit |
| innings_summaries | summary and highlights for each innings |
| push_keys, push_subscriptions | wicket alerts |

A user has many predictions and chat messages. A match has many balls, predictions, messages and summaries.

## Trade-offs

- **The database is the source of truth.** Every ball has a sequence number, so a fan who reconnects gets exactly what they missed. This costs some extra database reads.
- **Commentary comes after the ball.** The score is never held up by the AI, but the line appears a few seconds later. Balls are grouped into one AI call to save quota.
- **AI answers are checked.** If a number is not in the match data, the answer is refused. Sometimes a correct answer gets refused too.
- **Redis only passes messages between servers.** If it goes down, each server still serves its own fans.
- **The login token is kept in localStorage.** It is simple, but less safe than a cookie if a script were ever injected.
- **Free hosting.** The server sleeps when idle, so the first visit is slow.