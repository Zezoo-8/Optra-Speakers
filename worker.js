import { DurableObject } from "cloudflare:workers";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function decodeHtmlEntities(str = "") {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

export class SyncRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.state = null;
    this.lastAutoNext = 0;

    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get("room_state");
      this.state = saved || this.defaultState();
    });
  }

  defaultState() {
    return {
      source: null, // 'youtube' | 'soundcloud' | 'audio'
      url: "",
      videoId: "",
      title: "مفيش أغنية شغالة دلوقتي",
      thumbnail: "",
      status: "paused", // 'playing' | 'paused'
      trackOffset: 0,
      startAtServerTime: 0,
      queue: []
    };
  }

  async saveAndBroadcast() {
    await this.ctx.storage.put("room_state", this.state);
    this.broadcast({
      type: "state",
      state: this.state,
      serverTime: Date.now(),
      peers: this.ctx.getWebSockets().length
    });
  }

  broadcast(payload) {
    const raw = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(raw);
      } catch (_) {}
    }
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Optra Speakers Sync Room Active", {
        status: 200,
        headers: CORS_HEADERS
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);

    const peers = this.ctx.getWebSockets().length;
    server.send(
      JSON.stringify({
        type: "state",
        state: this.state,
        serverTime: Date.now(),
        peers
      })
    );

    this.broadcast({ type: "peers", peers });

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }

    const now = Date.now();

    // High-precision NTP clock sync ping
    if (msg.type === "ping") {
      ws.send(JSON.stringify({ type: "pong", t0: msg.t0, serverTime: now }));
      return;
    }

    if (msg.type === "setTrack") {
      this.state = {
        ...this.state,
        source: msg.source,
        url: msg.url || "",
        videoId: msg.videoId || "",
        title: msg.title || "أغنية جديدة",
        thumbnail: msg.thumbnail || "",
        status: "playing",
        trackOffset: 0,
        startAtServerTime: now + 2200
      };
      await this.saveAndBroadcast();
      return;
    }

    if (msg.type === "play") {
      if (!this.state.source) return;
      this.state.status = "playing";
      this.state.trackOffset =
        typeof msg.trackOffset === "number" ? Math.max(0, msg.trackOffset) : this.state.trackOffset;
      this.state.startAtServerTime = now + 1500;
      await this.saveAndBroadcast();
      return;
    }

    if (msg.type === "pause") {
      if (!this.state.source) return;
      let offset = this.state.trackOffset;
      if (this.state.status === "playing" && now > this.state.startAtServerTime) {
        offset += (now - this.state.startAtServerTime) / 1000;
      }
      this.state.status = "paused";
      this.state.trackOffset =
        typeof msg.trackOffset === "number" ? Math.max(0, msg.trackOffset) : offset;
      this.state.startAtServerTime = now;
      await this.saveAndBroadcast();
      return;
    }

    if (msg.type === "seek") {
      if (!this.state.source) return;
      this.state.trackOffset = Math.max(0, Number(msg.trackOffset) || 0);
      this.state.startAtServerTime = this.state.status === "playing" ? now + 1400 : now;
      await this.saveAndBroadcast();
      return;
    }

    if (msg.type === "addQueue") {
      this.state.queue.push({
        id: crypto.randomUUID(),
        source: msg.source,
        url: msg.url || "",
        videoId: msg.videoId || "",
        title: msg.title || "أغنية في القائمة",
        thumbnail: msg.thumbnail || ""
      });
      await this.saveAndBroadcast();
      return;
    }

    if (msg.type === "playFromQueue") {
      const idx = this.state.queue.findIndex((item) => item.id === msg.id);
      if (idx === -1) return;
      const [picked] = this.state.queue.splice(idx, 1);
      this.state = {
        ...this.state,
        source: picked.source,
        url: picked.url,
        videoId: picked.videoId,
        title: picked.title,
        thumbnail: picked.thumbnail || "",
        status: "playing",
        trackOffset: 0,
        startAtServerTime: now + 2200
      };
      await this.saveAndBroadcast();
      return;
    }

    if (msg.type === "removeQueue") {
      this.state.queue = this.state.queue.filter((item) => item.id !== msg.id);
      await this.saveAndBroadcast();
      return;
    }

    if (msg.type === "clearQueue") {
      this.state.queue = [];
      await this.saveAndBroadcast();
      return;
    }

    if (msg.type === "nextTrack") {
      // Prevent duplicate auto-advance when multiple phones finish simultaneously
      if (msg.auto && now - this.lastAutoNext < 4000) return;
      if (msg.auto && msg.finishedUrl && msg.finishedUrl !== this.state.url) return;

      if (this.state.queue.length > 0) {
        this.lastAutoNext = now;
        const next = this.state.queue.shift();
        this.state = {
          ...this.state,
          source: next.source,
          url: next.url,
          videoId: next.videoId,
          title: next.title,
          thumbnail: next.thumbnail || "",
          status: "playing",
          trackOffset: 0,
          startAtServerTime: now + 2200
        };
        await this.saveAndBroadcast();
      } else if (msg.auto) {
        this.state.status = "paused";
        this.state.trackOffset = 0;
        await this.saveAndBroadcast();
      }
      return;
    }
  }

  async webSocketClose() {
    this.broadcast({ type: "peers", peers: this.ctx.getWebSockets().length });
  }

  async webSocketError() {
    this.broadcast({ type: "peers", peers: this.ctx.getWebSockets().length });
  }
}

async function handleYouTubeSearch(request, env) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 120);

  if (!q) {
    return new Response(JSON.stringify({ error: "EMPTY_QUERY", items: [] }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
    });
  }

  if (!env.YOUTUBE_API_KEY) {
    return new Response(
      JSON.stringify({
        error: "MISSING_API_KEY",
        message: "YOUTUBE_API_KEY is not configured in Cloudflare Worker Secrets."
      }),
      {
        status: 503,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      }
    );
  }

  // Check Cloudflare Edge Cache (15 min TTL) to preserve daily quota
  const cache = caches.default;
  const cacheKey = new Request(
    `https://optra-speakers.cache/yt-search?q=${encodeURIComponent(q.toLowerCase())}`,
    { method: "GET" }
  );
  const cached = await cache.match(cacheKey);
  if (cached) {
    const resp = new Response(cached.body, cached);
    Object.entries(CORS_HEADERS).forEach(([k, v]) => resp.headers.set(k, v));
    return resp;
  }

  const ytUrl =
    "https://www.googleapis.com/youtube/v3/search?" +
    new URLSearchParams({
      part: "snippet",
      type: "video",
      videoEmbeddable: "true",
      maxResults: "8",
      q,
      key: env.YOUTUBE_API_KEY
    }).toString();

  const apiRes = await fetch(ytUrl);
  const data = await apiRes.json();

  if (!apiRes.ok) {
    const reason = data?.error?.errors?.[0]?.reason || "YOUTUBE_API_ERROR";
    return new Response(
      JSON.stringify({
        error: reason,
        message: data?.error?.message || "YouTube search failed"
      }),
      {
        status: apiRes.status,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      }
    );
  }

  const items = (data.items || [])
    .filter((it) => it?.id?.videoId)
    .map((it) => ({
      source: "youtube",
      videoId: it.id.videoId,
      url: `https://www.youtube.com/watch?v=${it.id.videoId}`,
      title: decodeHtmlEntities(it.snippet?.title || "YouTube Video"),
      channel: decodeHtmlEntities(it.snippet?.channelTitle || ""),
      thumbnail:
        it.snippet?.thumbnails?.medium?.url ||
        it.snippet?.thumbnails?.default?.url ||
        ""
    }));

  const responseBody = JSON.stringify({ items });
  const cacheResp = new Response(responseBody, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=900"
    }
  });

  await cache.put(cacheKey, cacheResp.clone());
  return cacheResp;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === "/api/search") {
      return handleYouTubeSearch(request, env);
    }

    const rawRoom = url.searchParams.get("room") || "OPTRA";
    const roomCode =
      rawRoom
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "")
        .slice(0, 16) || "OPTRA";

    const id = env.SYNC_ROOM.idFromName(roomCode);
    const stub = env.SYNC_ROOM.get(id);
    return stub.fetch(request);
  }
};
