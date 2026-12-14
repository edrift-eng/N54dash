# N54 Dash architecture

## Design options considered
- Instrument-cluster noir (0.74): dark graphite surfaces, lime ready-state signal, redline warning marks, compact telemetry typography.
- Workshop card deck (0.16): warmer slate surfaces, amber controls, card-heavy diagnostic panels.
- OEM data lab (0.10): cool blue-gray palette, strict tables, engineering-first hierarchy.

## Chosen design: instrument-cluster noir

### Design movement
Modern motorsport instrument clusters translated into a calm, touch-first utility interface.

### Core principles
1. Readable at a glance: one dominant live value, short labels, clear units.
2. Honest telemetry: demo data is visibly labeled and never presented as a real connected vehicle.
3. Focused density: information-rich without the visual noise of a generic OBD reader.
4. Configurable by touch: every gauge is a control surface, not just decoration.

### Color philosophy
Graphite and near-black surfaces reduce glare and make the data glow. Acid lime is reserved for a healthy/active signal, amber for connection and attention, and red for limits or fault-related urgency. Text is warm white rather than blue-white to keep the cluster feeling physical.

### Layout paradigm
A vertical cockpit feed with a wide dominant boost gauge, compact secondary readouts, and bottom navigation that stays within thumb reach. The dashboard intentionally mixes one large analogue dial with smaller digital cards instead of a uniform grid.

### Signature elements
- Lime status dot and “ready signal” line.
- Redline ticks and needle-like accent on analogue gauges.
- Micro-labels that pair an engineering name with a human action, e.g. “N54 boost / load request”.

### Interaction philosophy
Tapping a gauge opens only the controls relevant to that gauge. Presets are explicit and reversible. Setup language is direct and distinguishes transport selection from actual ECU availability.

### Animation
Use short ease-out transitions for mode changes and button feedback. Do not animate telemetry aggressively; live values should feel stable. Keep any future gauge needle interpolation under 180ms.

### Typography system
Use the system sans family for legibility, with uppercase compact labels, generous numeric weight, and restrained tracking. Large gauge values are heavy and tabular-looking through `fontVariant: ["tabular-nums"]` where available.

### Brand essence
An honest, N54-first instrument panel for drivers who want the right numbers without tuning-app clutter.

Personality: focused, mechanical, transparent.

### Brand voice
Short, direct, workshop-fluent.
- “BMW-specific boost signal”
- “Connect an adapter to replace demo telemetry”

### Wordmark & logo
A square icon built from a lime tachometer arc with a red pointer and a compact N54 marker, designed to remain legible without baked-in rounded corners.

### Signature brand color
`#B9F227` — a sharp acid-lime signal that reads clearly on graphite and is ownable without imitating BMW branding.

## Technical architecture
- Expo Router + React Native + TypeScript + NativeWind starter.
- `lib/n54-data.ts` owns telemetry types, parameter metadata, unit conversions, and presets.
- `components/n54-gauge.tsx` owns analogue/digital gauge rendering.
- `app/(tabs)/index.tsx` owns the current prototype's Dashboard / Logs / Setup experience and local interaction state.
- AsyncStorage persists user-facing preferences and the latest layout choice. Datalog capture is held in local state for the current session and exported as CSV text through the platform share surface.
- `lib/use-usb-obd.native.ts` owns Android USB serial discovery and connect/disconnect state through `react-native-serial-transport`; `app.config.ts` registers its Expo config plugin for FTDI, CH340, PL2303 and CP210x vendor IDs. `lib/use-usb-obd.web.ts` is an explicit unsupported fallback for preview.
- The transport boundary is intentionally separate from the BMW ECU protocol layer. K+DCAN cables expose a serial transport, but BMW D-CAN/K-line/EDIABAS session negotiation and proprietary PID decoding are not equivalent to ELM327 AT commands. Only a successful ECU session may replace demo telemetry with live values.
- Future BMW session code should feed normalized `TelemetrySnapshot` records into the same gauge and logger model. BMW boost remains modeled separately from generic MAP so the UI does not silently substitute the inaccurate generic value.
- `lib/bmw-fast-codec.ts` implements clean-room BMW-FAST telegram length parsing, checksum calculation, validation, and split-stream reassembly. `lib/bmw-session.ts` models adapter configuration and ECU-session state, but refuses to publish live telemetry until a validated response is available. `lib/n54-jobs.ts` names the N54 signal boundary without inventing proprietary offsets or job IDs.
- `lib/bmw-job-model.ts` is the evidence-backed configuration boundary. It stores named ECU jobs/results from the inspected Deep OBD sample without embedding ECU binaries or EdiabasLib code, maps `STAT_LADEDRUCK_WERT` and `STAT_LADEDRUCK_SOLL_WERT` separately, plans all-module scans, and normalizes DTC records. Unknown module-to-SGBD mappings remain explicitly pending rather than being guessed.
- `lib/kdcan-telegram.ts` is the clean-room smart-adapter boundary recovered from the supplied Deep OBD evidence and corroborating public fixtures. It keeps the USB UART at 115200 8N1, parses the adapter type/version probe, and encodes 500 kbit/s ISO-TP CAN requests with TX/RX IDs and additive checksums. It is deliberately separate from ECU-level UDS/EDIABAS job semantics and the Android read loop.
