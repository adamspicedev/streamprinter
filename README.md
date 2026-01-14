## StreamPrinter (Bambu LAN → OBS overlay)

This is a **read-only** local bridge + web overlay for Bambu printers with **Developer Mode** enabled.

- Subscribes to the printer’s LAN **MQTT** telemetry.
- Serves a transparent overlay page for OBS Browser Source: `GET /overlay`.

### Requirements

- Bun installed
- Printer on the same LAN with **Developer Mode** enabled
- You know:
  - Printer IP
  - Printer serial
  - Printer access code

### Setup

1. Install deps:

```bash
cd /Users/spicey/projects/streamprinter
bun install
```

2. Export env vars (copy from `config.example.env`):

```bash
export PRINTER_IP="192.168.1.123"
export PRINTER_SERIAL="01S00C123400001"
export PRINTER_ACCESS_CODE="12345678"

# optional
export PORT="3001"
export PRINTER_REQUEST_PUSH="true"

# branding (optional)
export BRAND_LOGO_FILE="/Users/spicey/path/to/logo.png"
```

3. Run:

```bash
bun run dev
```

### OBS

Add a **Browser Source** pointing at:

- `http://localhost:3001/overlay`

### Notes on "read-only"

This project does **not** expose pause/resume/stop/etc.

By default it sends one “start push” MQTT request (`PRINTER_REQUEST_PUSH=true`) so the printer will stream status updates.
If you want _zero publishes_, set:

```bash
export PRINTER_REQUEST_PUSH="false"
```
