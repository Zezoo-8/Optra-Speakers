# Optra Speakers

Synced multi-phone car audio web app powered by **Cloudflare Workers + Durable Objects (WebSockets)** and **GitHub Pages**.

## Files Included
- `wrangler.toml` — Cloudflare Worker & Free-tier SQLite Durable Object config.
- `worker.js` — Real-time sync room server + cached YouTube Data API v3 search proxy.
- `index.html` — Optra Speakers mobile-first web app (YouTube Search, Direct Links, OLED Black Mode, Per-Phone Latency Calibration, Queue, MediaSession API).
- `manifest.json` — Allows adding the app to iPhone/Android Home Screen as a fullscreen app.

---

## Setup Guide (5 Minutes)

### 1. Upload to GitHub
1. Create a new GitHub repository named `optra-speakers`.
2. Extract this ZIP and upload all files (`wrangler.toml`, `worker.js`, `index.html`, `manifest.json`, `README.md`) to the `main` branch.

### 2. Deploy Server on Cloudflare Workers
1. Open [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Import a repository**.
2. Select `optra-speakers` and click **Deploy**.
3. Copy your deployed Worker URL (e.g., `https://optra-speakers.yourname.workers.dev`).

### 3. Enable Direct YouTube Search (Free YouTube API Key)
1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a new project (e.g., `Optra Speakers`).
2. Go to **APIs & Services** → **Library** → search for **YouTube Data API v3** → click **Enable**.
3. Go to **APIs & Services** → **Credentials** → **+ Create Credentials** → **API key** → copy the key.
4. Back in **Cloudflare Dashboard** → open your `optra-speakers` Worker → **Settings** → **Variables and Secrets** → **Add**:
   - Type: **Secret**
   - Variable name: `YOUTUBE_API_KEY`
   - Value: *(paste your API key)*
   - Click **Deploy / Save**.

### 4. Connect Frontend to Worker
1. Open `index.html` in your GitHub repo and edit this line near the `<script>` tag:
   ```js
   const WORKER_WS_URL = "wss://optra-speakers.YOUR-SUBDOMAIN.workers.dev";
   ```
   Replace it with your Worker URL using **`wss://`** instead of `https://`, then commit changes.

### 5. Enable GitHub Pages
1. In your GitHub repo → **Settings** → **Pages**.
2. Under **Branch**, choose `main` and `/ (root)` → click **Save**.
3. Open your live link (`https://<your-username>.github.io/optra-speakers/`), tap **مشاركة**, and send it to everyone in the car.
4. *(Tip)* On iPhone Safari tap **Share → Add to Home Screen** (or Chrome → **Install app**) to launch **Optra Speakers** fullscreen like a native app.
