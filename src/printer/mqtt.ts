import mqtt, { type IClientOptions, type MqttClient } from "mqtt";
import type { PrinterConnectionState, PrinterStatus } from "./types";

type PrinterMqttConfig = {
  ip: string;
  serial: string;
  accessCode: string;
  requestPush: boolean;
};

type StatusListener = (status: PrinterStatus) => void;

type ReportPayload = {
  print?: {
    nozzle_temper?: number;
    nozzle_target_temper?: number;
    bed_temper?: number;
    bed_target_temper?: number;
    chamber_temper?: number;
    mc_print_stage?: string;
    mc_percent?: number;
    mc_remaining_time?: number; // minutes
    lifecycle?: string;
    wifi_signal?: string;
    gcode_state?: string;
    subtask_name?: string;
    layer_num?: number;
    total_layer_num?: number;
    print_error?: number;
    ipcam?: {
      rtsp_url?: string;
    };
  };
};

function now(): number {
  return Date.now();
}

function toNumberMaybe(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function toStringMaybe(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function buildBaseStatus(cfg: PrinterMqttConfig, connection: PrinterConnectionState): PrinterStatus {
  return {
    connection,
    updatedAt: now(),
    serial: cfg.serial,
    ip: cfg.ip,
  };
}

export class BambuMqttClient {
  private client: MqttClient | null = null;
  private status: PrinterStatus;
  private listeners = new Set<StatusListener>();

  private readonly topicReport: string;
  private readonly topicRequest: string;

  constructor(private readonly cfg: PrinterMqttConfig) {
    this.topicReport = `device/${cfg.serial}/report`;
    this.topicRequest = `device/${cfg.serial}/request`;
    this.status = buildBaseStatus(cfg, "disconnected");
  }

  onStatus(listener: StatusListener): () => void {
    this.listeners.add(listener);
    // Emit immediately so the UI has something to render.
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  getStatus(): PrinterStatus {
    return this.status;
  }

  start(): void {
    if (this.client) return;

    this.setConnection("connecting");

    const url = `mqtts://${this.cfg.ip}:8883`;
    const opts: IClientOptions = {
      protocolVersion: 4,
      username: "bblp",
      password: this.cfg.accessCode,
      keepalive: 5,
      reconnectPeriod: 1000,
      connectTimeout: 3000,
      // Many clients disable verification for Bambu’s local cert by default.
      // You can harden this later with a pinned CA if desired.
      rejectUnauthorized: false,
    };

    const client = mqtt.connect(url, opts);
    this.client = client;

    client.on("connect", () => {
      this.setConnection("connected");
      client.subscribe(this.topicReport, { qos: 0 });

      if (this.cfg.requestPush) {
        // This does not pause/stop prints; it just asks the printer to start pushing status.
        const payload = JSON.stringify({ pushing: { sequence_id: "0", command: "start" } });
        client.publish(this.topicRequest, payload, { qos: 0 });
      }
    });

    client.on("reconnect", () => {
      this.setConnection("reconnecting");
    });

    client.on("close", () => {
      this.setConnection("disconnected");
    });

    client.on("error", () => {
      // Errors are often transient; connection state will be reflected by reconnect/close.
      this.setConnection(this.status.connection === "connected" ? "reconnecting" : this.status.connection);
    });

    client.on("message", (_topic, payload) => {
      const decoded = this.decodeReport(payload);
      if (!decoded?.print) return;
      this.applyPrint(decoded.print);
    });
  }

  stop(): void {
    const c = this.client;
    this.client = null;
    if (c) c.end(true);
    this.setConnection("disconnected");
  }

  private setConnection(connection: PrinterConnectionState): void {
    this.status = { ...this.status, connection, updatedAt: now() };
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.status);
  }

  private decodeReport(payload: Buffer): ReportPayload | null {
    try {
      const str = payload.toString("utf8");
      const parsed: unknown = JSON.parse(str);
      return (parsed ?? null) as ReportPayload;
    } catch {
      return null;
    }
  }

  private applyPrint(p: NonNullable<ReportPayload["print"]>): void {
    const next: PrinterStatus = {
      ...this.status,
      updatedAt: now(),
      nozzleTemp: toNumberMaybe(p.nozzle_temper) ?? this.status.nozzleTemp,
      nozzleTargetTemp: toNumberMaybe(p.nozzle_target_temper) ?? this.status.nozzleTargetTemp,
      bedTemp: toNumberMaybe(p.bed_temper) ?? this.status.bedTemp,
      bedTargetTemp: toNumberMaybe(p.bed_target_temper) ?? this.status.bedTargetTemp,
      chamberTemp: toNumberMaybe(p.chamber_temper) ?? this.status.chamberTemp,
      printStage: toStringMaybe(p.mc_print_stage) ?? this.status.printStage,
      percent: toNumberMaybe(p.mc_percent) ?? this.status.percent,
      remainingMinutes: toNumberMaybe(p.mc_remaining_time) ?? this.status.remainingMinutes,
      lifecycle: toStringMaybe(p.lifecycle) ?? this.status.lifecycle,
      wifiSignal: toStringMaybe(p.wifi_signal) ?? this.status.wifiSignal,
      gcodeState: toStringMaybe(p.gcode_state) ?? this.status.gcodeState,
      subtaskName: toStringMaybe(p.subtask_name) ?? this.status.subtaskName,
      currentLayer: toNumberMaybe(p.layer_num) ?? this.status.currentLayer,
      totalLayers: toNumberMaybe(p.total_layer_num) ?? this.status.totalLayers,
      printError: toNumberMaybe(p.print_error) ?? this.status.printError,
      rtspUrl: toStringMaybe(p.ipcam?.rtsp_url) ?? this.status.rtspUrl,
    };

    this.status = next;
    this.emit();
  }
}



