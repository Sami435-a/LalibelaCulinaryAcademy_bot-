# Lalibela Culinary Academy — Telegram Bot

## What's in this folder
- `bot.js` — the bot (chef freelancing + student enrollment flows, admin approval, course catalog, EN/AM language toggle)
- `package.json` — dependencies (`dotenv`, `node-telegram-bot-api`)
- `.env.example` — template for your local bot token (copy to `.env`, never commit `.env` itself)
- `.gitignore` — keeps `node_modules/`, `.env`, and the local `data/` folder out of GitHub

## 1. Push to GitHub
```bash
git init
git add .
git commit -m "Lalibela Culinary Academy bot"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```
If you already have a repo (like `LalibelaCulinaryAcademy_bot-`), just copy these files into it at the **root** — not inside a subfolder — then commit and push as usual.

## 2. Get a fresh bot token (important)
Your previous token was hardcoded in the old `bot.js` and pushed to GitHub, which means it's exposed. Before going live:
1. Open **@BotFather** on Telegram
2. Send `/mybots` → select your bot → **API Token** → **Revoke current token**
3. Copy the new token — you'll paste it into Render in the next step, not into any file

## 3. Connect to Render
1. Go to [render.com](https://render.com) → **New +** → **Web Service**
2. Connect your GitHub repo
3. Settings:
   - **Build Command:** `npm install`
   - **Start Command:** `node bot.js`
4. Under **Environment** → add an environment variable:
   - Key: `BOT_TOKEN`
   - Value: *(your new token from BotFather)*
5. Click **Create Web Service**

Render will install dependencies, run `bot.js`, and this time it'll detect the open port from the built-in HTTP server, so the deploy will go green instead of hanging on "No open ports detected."

## Webhook mode (why this bot no longer needs polling or an uptime pinger)
This bot uses Telegram **webhooks** instead of polling. On startup it automatically registers itself with Telegram using Render's built-in `RENDER_EXTERNAL_URL` — no extra setup needed. Practically, this means:
- Telegram pushes messages to the bot instead of the bot repeatedly asking for them
- That inbound push is exactly what wakes a sleeping free-tier Render service back up
- If the service is asleep when a message arrives, Telegram automatically retries delivery, so messages aren't silently dropped

You can keep an UptimeRobot monitor running too as extra insurance, but it's no longer required for the bot to work correctly.


## Notes on persistence
`bot.js` stores submissions/applications as JSON files in a local `data/` folder. On Render's free tier, the filesystem is **ephemeral** — it resets on every redeploy or restart, so that data won't survive long-term. That's fine for testing, but if you want applications to persist reliably, you'd eventually want a real database (or Render's paid persistent disk) instead of local JSON files. Happy to help with that migration whenever you're ready.
