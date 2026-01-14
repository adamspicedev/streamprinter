import { BambuMqttClient } from "./printer/mqtt";
import type { PrinterStatus } from "./printer/types";

type UpgradeServer = {
  upgrade(req: Request): boolean;
};

type ServerWs = {
  readonly readyState: number;
  send(data: string): void;
};

type Env = {
  PRINTER_IP: string;
  PRINTER_SERIAL: string;
  PRINTER_ACCESS_CODE: string;
  PORT?: string;
  PRINTER_REQUEST_PUSH?: string;
  BRAND_LOGO_FILE?: string;
};

function mustGetEnv(key: keyof Env): string {
  const v = process.env[key];
  if (!v) throw new Error(`Missing required env var: ${key}`);
  return v;
}

function getBool(v: string | undefined, defaultValue: boolean): boolean {
  if (v == null) return defaultValue;
  const s = v.trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(s)) return true;
  if (["0", "false", "no", "n", "off"].includes(s)) return false;
  return defaultValue;
}

const ip = mustGetEnv("PRINTER_IP");
const serial = mustGetEnv("PRINTER_SERIAL");
const accessCode = mustGetEnv("PRINTER_ACCESS_CODE");

const port = Number(process.env.PORT ?? "3001");
if (!Number.isFinite(port) || port <= 0)
  throw new Error("PORT must be a positive number");

const requestPush = getBool(process.env.PRINTER_REQUEST_PUSH, true);
const brandLogoFile = process.env.BRAND_LOGO_FILE?.trim() || "";

const mqttClient = new BambuMqttClient({
  ip,
  serial,
  accessCode,
  requestPush,
});
mqttClient.start();

let latestStatus: PrinterStatus = mqttClient.getStatus();

type WsMessage =
  | { type: "status"; data: PrinterStatus }
  | { type: "hello"; data: Record<string, never> };

const sockets = new Set<WebSocket>();

function broadcast(msg: WsMessage): void {
  const payload = JSON.stringify(msg);
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

mqttClient.onStatus((s) => {
  latestStatus = s;
  broadcast({ type: "status", data: latestStatus });
});

function overlayHtml(): string {
  const hasLogo = brandLogoFile.length > 0;
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>StreamPrinter Overlay</title>
    <style>
      :root {
        --fg: rgba(255,255,255,0.95);
        --muted: rgba(255,255,255,0.70);
        --bg: rgba(0,0,0,0.0);
        --panel: rgba(0,0,0,0.40);
        --panel2: rgba(0,0,0,0.22);
        /* Brand palette (from your logo) */
        --brand-cyan: #18c6ff;
        --brand-magenta: #d400ff;
        --brand-navy: #061a3a;

        --good: var(--brand-cyan);
        --warn: #fbbf24;
        --bad: var(--brand-magenta);
      }
      html, body {
        margin: 0;
        padding: 0;
        background: var(--bg);
        color: var(--fg);
        font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji";
      }
      .wrap {
        width: min(520px, calc(100vw - 32px));
        padding: 16px;
      }
      .panel {
        /* Solid (non-transparent) panel background for OBS readability */
        background: var(--brand-navy);
        border: 1px solid rgba(255,255,255,0.14);
        border-radius: 14px;
        padding: 14px;
        box-shadow: 0 10px 30px rgba(0,0,0,0.35);
      }
      .brand {
        display: flex;
        gap: 10px;
        align-items: center;
        min-width: 0;
        flex: 1 1 auto;
      }
      .brandText {
        min-width: 0; /* allow ellipsis */
        flex: 1 1 auto;
      }
      .logo {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        overflow: hidden;
        flex: 0 0 auto;
        border: 1px solid rgba(255,255,255,0.14);
        background: rgba(0,0,0,0.22);
      }
      .logo img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      .top {
        display: flex;
        gap: 12px;
        align-items: center;
        justify-content: space-between;
      }
      .top > div:first-child {
        flex: 1 1 auto;
        min-width: 0; /* allow ellipsis */
      }
      .title {
        font-weight: 700;
        letter-spacing: 0.2px;
        font-size: 16px;
        line-height: 1.15;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 100%;
      }
      .sub {
        margin-top: 4px;
        font-size: 12px;
        color: var(--muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .badge {
        font-size: 12px;
        padding: 6px 10px;
        border-radius: 999px;
        border: 1px solid rgba(255,255,255,0.18);
        background: rgba(0,0,0,0.25);
        color: var(--muted);
        white-space: nowrap;
        flex: 0 0 auto;
      }
      .badge.good { color: var(--good); border-color: rgba(56,189,248,0.5); }
      .badge.warn { color: var(--warn); border-color: rgba(251,191,36,0.5); }
      .badge.bad { color: var(--bad); border-color: rgba(251,113,133,0.55); }
      .bar {
        margin-top: 12px;
        height: 10px;
        border-radius: 999px;
        background: rgba(255,255,255,0.12);
        overflow: hidden;
      }
      .bar > div {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, rgba(24,198,255,0.98), rgba(212,0,255,0.85));
      }
      .grid {
        margin-top: 12px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }
      @media (max-width: 460px) {
        .wrap { width: calc(100vw - 32px); }
        .grid { grid-template-columns: 1fr; }
      }
      .kv {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 10px;
        border-radius: 12px;
        border: 1px solid rgba(255,255,255,0.12);
        background: rgba(0,0,0,0.18);
      }
      .k { color: var(--muted); font-size: 12px; }
      .v {
        font-variant-numeric: tabular-nums;
        font-weight: 650;
        text-align: right;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .camera {
        display: none;
      }
      .camera img { width: 100%; display: block; }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="panel">
        <div class="top">
          <div class="brand">
            ${
              hasLogo
                ? `<div class="logo"><img src="/brand-logo" alt="Brand logo" /></div>`
                : ``
            }
            <div class="brandText">
              <div class="title" id="jobTitle">Bambu Lab A1 mini</div>
            </div>
          </div>
          <div class="badge" id="connBadge">connecting…</div>
        </div>

        <div class="bar"><div id="barFill"></div></div>

        <div class="grid">
          <div class="kv"><div class="k">Progress</div><div class="v" id="progressV">—</div></div>
          <div class="kv"><div class="k">ETA</div><div class="v" id="etaV">—</div></div>
          <div class="kv"><div class="k">Nozzle</div><div class="v" id="nozzleV">—</div></div>
          <div class="kv"><div class="k">Bed</div><div class="v" id="bedV">—</div></div>
          <div class="kv"><div class="k">State</div><div class="v" id="stateV">—</div></div>
          <div class="kv"><div class="k">Layer</div><div class="v" id="layerV">—</div></div>
        </div>

      </div>
    </div>

    <script>
      const wsUrl = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";
      const badge = document.getElementById("connBadge");
      const barFill = document.getElementById("barFill");
      const jobTitle = document.getElementById("jobTitle");

      const progressV = document.getElementById("progressV");
      const etaV = document.getElementById("etaV");
      const nozzleV = document.getElementById("nozzleV");
      const bedV = document.getElementById("bedV");
      const stateV = document.getElementById("stateV");
      const layerV = document.getElementById("layerV");

      function setBadge(state, err) {
        badge.className = "badge";
        if (state === "connected") badge.classList.add("good");
        else if (state === "reconnecting" || state === "connecting") badge.classList.add("warn");
        else badge.classList.add("bad");
        badge.textContent = err ? (state + " (" + err + ")") : state;
      }

      function fmtTemp(cur, target) {
        if (cur == null && target == null) return "—";
        if (cur != null && target != null) return cur.toFixed(0) + "° / " + target.toFixed(0) + "°";
        if (cur != null) return cur.toFixed(0) + "°";
        return "→ " + target.toFixed(0) + "°";
      }

      function fmtEtaMinutes(mins) {
        if (mins == null || !Number.isFinite(mins)) return "—";
        if (mins <= 0) return "0m";
        const h = Math.floor(mins / 60);
        const m = Math.floor(mins % 60);
        return h > 0 ? (h + "h " + m + "m") : (m + "m");
      }

      function truncateTitle(t) {
        const max = 42; // tuned to avoid colliding with the badge in common OBS sizes
        if (!t || typeof t !== "string") return null;
        const trimmed = t.trim();
        if (trimmed.length <= max) return trimmed;
        return trimmed.slice(0, max - 3) + "...";
      }

      function applyStatus(s) {
        setBadge(s.connection);

        const pct = (s.percent != null && Number.isFinite(s.percent)) ? Math.max(0, Math.min(100, s.percent)) : null;
        barFill.style.width = pct == null ? "0%" : (pct + "%");
        progressV.textContent = pct == null ? "—" : (pct.toFixed(0) + "%");

        etaV.textContent = fmtEtaMinutes(s.remainingMinutes);
        nozzleV.textContent = fmtTemp(s.nozzleTemp, s.nozzleTargetTemp);
        bedV.textContent = fmtTemp(s.bedTemp, s.bedTargetTemp);

        const stateBits = [];
        if (s.gcodeState) stateBits.push(s.gcodeState);
        if (s.printStage) stateBits.push("stage " + s.printStage);
        stateV.textContent = stateBits.length ? stateBits.join(" · ") : "—";

        if (s.currentLayer != null && s.totalLayers != null && s.totalLayers > 0) {
          layerV.textContent = s.currentLayer + " / " + s.totalLayers;
        } else {
          layerV.textContent = "—";
        }

        if (s.subtaskName) {
          jobTitle.textContent = truncateTitle(s.subtaskName) ?? "Bambu Printer";
          jobTitle.title = s.subtaskName;
        } else {
          jobTitle.title = "";
        }
      }

      const ws = new WebSocket(wsUrl);
      ws.addEventListener("open", () => setBadge("connecting"));
      ws.addEventListener("close", () => setBadge("disconnected"));
      ws.addEventListener("message", (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "hello") {
          }
          if (msg.type === "status") applyStatus(msg.data);
        } catch {}
      });
    </script>
  </body>
</html>`;
}

const server = Bun.serve({
  port,
  fetch: async (req: Request, server: UpgradeServer) => {
    const url = new URL(req.url);

    if (url.pathname === "/ws") {
      if (server.upgrade(req)) return new Response(null, { status: 101 });
      return new Response("upgrade failed", { status: 400 });
    }

    if (url.pathname === "/" || url.pathname === "/overlay") {
      return new Response(overlayHtml(), {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    if (url.pathname === "/status.json") {
      return new Response(JSON.stringify(latestStatus, null, 2), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    if (url.pathname === "/brand-logo") {
      if (!brandLogoFile)
        return new Response("logo not configured", { status: 404 });
      const f = Bun.file(brandLogoFile);
      if (!(await f.exists()))
        return new Response("logo file not found", { status: 404 });
      // Let the browser infer type by extension; default to png.
      const ext = brandLogoFile.toLowerCase().split(".").pop() ?? "png";
      const contentType =
        ext === "svg"
          ? "image/svg+xml"
          : ext === "jpg" || ext === "jpeg"
          ? "image/jpeg"
          : ext === "webp"
          ? "image/webp"
          : "image/png";
      return new Response(f, {
        headers: {
          "content-type": contentType,
          "cache-control": "no-store",
        },
      });
    }

    return new Response("not found", { status: 404 });
  },
  websocket: {
    open(ws: ServerWs) {
      sockets.add(ws as unknown as WebSocket);
      ws.send(JSON.stringify({ type: "hello", data: {} }));
      ws.send(JSON.stringify({ type: "status", data: latestStatus }));
    },
    close(ws: ServerWs) {
      sockets.delete(ws as unknown as WebSocket);
    },
    message(_ws: ServerWs, _message: string | Uint8Array) {
      // read-only overlay: ignore inbound messages
    },
  },
});

// eslint-disable-next-line no-console
console.log(
  `StreamPrinter overlay running on http://localhost:${server.port}/overlay`
);
