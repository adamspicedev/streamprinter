export type PrinterConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting";

export type PrinterStatus = {
  connection: PrinterConnectionState;
  updatedAt: number; // epoch ms

  // Identity
  serial: string;
  ip: string;

  // Job
  gcodeState?: string;
  lifecycle?: string;
  printStage?: string;
  percent?: number;
  remainingMinutes?: number;
  subtaskName?: string;
  currentLayer?: number;
  totalLayers?: number;

  // Temperatures
  nozzleTemp?: number;
  nozzleTargetTemp?: number;
  bedTemp?: number;
  bedTargetTemp?: number;
  chamberTemp?: number;

  // Misc
  wifiSignal?: string;
  printError?: number;

  // Camera metadata (if present)
  rtspUrl?: string;
};



