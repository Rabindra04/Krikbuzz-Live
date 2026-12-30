# Krikbuzz Live

A live cricket match centre built for phones. A demo match runs all the time, so you can follow the score ball by ball, predict overs, chat with other fans and ask questions about the game.

**Live:** https://krikbuzz-live-od4l.onrender.com

It runs on free hosting, so the first visit can take about a minute to wake up.

## Test login

| Role | Email | Password |
|---|---|---|
| Fan | demo@email.com | demo1234@ |

## Setup

You need Node 20.19+ (or 22.12+) and Docker Desktop.

```bash
npm install
cp .env.example .env
npm run db:up
npm run dev
npm run dev:web
```

Run the last two in separate terminals, then open http://localhost:5173. Run the tests with `npm test`.

In `.env`, set these (the rest can stay as they are):

- `JWT_SECRET`: any long random text
- `ADMIN_EMAIL` and `ADMIN_PASSWORD`: your admin account
- `GEMINI_API_KEY`: your Google Gemini key

## Feature status

| Feature | Status |
|---|---|
| Sign up and login, with fan and admin roles | Working |
| Live score and ball-by-ball feed | Working |
| Catching up on missed balls after a network drop | Working |
| Over predictions and leaderboard | Working |
| Fan chat with rate limit and AI moderation | Working |
| AI ball commentary | Working |
| Ask the match (typing or voice) | Working |
| AI innings summary | Working |
| Running two server instances with Redis | Working locally |
| Wicket alerts | Working |
| Offline scorecard | Working |

If the AI is busy, the app shows plain text instead.

## AI usage log

I built this project with the help of AI tools, Claude and Lovable, which I used for designing the UI,coding in many areas like Ask the match, Accessibility and dependency upgrades, AI innings summary, Live score ball feed and simulator, Render setup, etc and Docs. I handeled Coding in areas like Two servers with Redis, Login and roles, WebSocket catch-up, Fan chat and moderation, etc along with Debugging the setup, Testing, Git, writing the Core features and deployment on Render.

Inside the app, Google Gemini writes the commentary and summaries, answers questions and moderates chat.

## Future updates

1. **Stricter AI checking**, because a wrong stat would make fans stop trusting the app.
2. **Always-on hosting**, so the first visit isn't slow.
3. **Real match data.**