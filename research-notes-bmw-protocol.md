
## Validated smart K+DCAN framing evidence (2026-12-14)

The supplied Deep OBD arm64 native libraries were statically inspected. `lib_EdiabasLib.dll.so` contains strings for `AdapterInfo`, `CanRxId`, `CAN_PROT_TP2`, `QISOTP`, `RIsoTp`, `KLINEF1_PARITY_*`, `FAST_SERIAL8`, `DTR_DSR`, `RTS_CTS`, and baud/protocol metadata. `lib_BmwDeepObd.dll.so` contains `Ftdi`, `raw_telegrams`, and Ediabas adapter/session terms. The AOT ELF files are stripped and do not expose a dependable readable method body or a complete byte contract. MHD's arm64 split similarly exposes FTDI/D2xx bindings but not readable BMW protocol implementation. These artifacts corroborate the architecture but are not copied into N54 Dash.

The exact smart-adapter telegram contract is corroborated by the public EdiabasX serial implementation, which is an independent source-level interoperability reference:

- Serial interface README: https://github.com/emdzej/ediabasx/blob/main/packages/interface-serial/README.md
- Telegram implementation: https://raw.githubusercontent.com/emdzej/ediabasx/main/packages/interface-serial/src/kdcan/telegram.ts
- Constants: https://raw.githubusercontent.com/emdzej/ediabasx/main/packages/interface-serial/src/kdcan/constants.ts
- Adapter-info handshake: https://raw.githubusercontent.com/emdzej/ediabasx/main/packages/interface-serial/src/kdcan/adapterInfo.ts
- D-CAN session: https://raw.githubusercontent.com/emdzej/ediabasx/main/packages/interface-serial/src/kdcan/dcan.ts
- Byte fixtures: https://raw.githubusercontent.com/emdzej/ediabasx/main/packages/interface-serial/src/kdcan/__tests__/telegram.spec.ts
- D-CAN fixtures: https://raw.githubusercontent.com/emdzej/ediabasx/main/packages/interface-serial/src/kdcan/__tests__/dcan.spec.ts

Verified contract facts:

1. The USB/FTDI command UART is kept at 115200 baud, 8 data bits, no parity, 1 stop bit. The vehicle-side baud is selected inside the adapter telegram; it is not the USB UART baud.
2. The adapter-info probe for type/version is `82 F1 F1 FD FD <additive checksum>`. The checksum is the low byte of the additive sum. A valid response echoes the probe and carries a response telegram containing adapter type and firmware version. N54 Dash now parses this response and refuses to select smart ISO-TP without the discovered capability.
3. Smart CAN ISO-TP requires adapter type >= `0x0002` and firmware >= `0x0009` in the corroborated implementation. The extended CAN telegram begins `00 03`, uses protocol `0x02` for ISO-TP, uses `0x01` for 500 kbit/s or `0x09` for 100 kbit/s, carries flags (no echo `0x01`, CAN error reporting `0x02`, optional bus check `0x04`, optional disconnect `0x08`), then 11-bit CAN TX/RX IDs, a big-endian payload length, the unsegmented diagnostic payload, and a final additive checksum.
4. The validated fixture for a 500 kbit/s ISO-TP request with TX ID `0x6F1`, RX ID `0x6F9`, disconnect enabled, and payload `22 F1 90` is:
   `00 03 02 01 0B 00 00 06 F1 06 F9 00 03 22 F1 90 AD`.
5. The adapter performs ISO-TP segmentation/reassembly for the selected CAN IDs. The bytes supplied as the payload are the diagnostic/UDS request, not an invented BMW-FAST short frame. Response handling must still be implemented against the actual adapter response behavior and a physical-cable fixture before publishing live telemetry.
6. Legacy K-line/DS2 has a different path: adapter telegrams use `00 00` or `00 02` headers and configure vehicle-side baud/parity/fast-init flags. It must not be conflated with N54 D-CAN.

N54 Dash implementation: `lib/kdcan-telegram.ts` and `lib/kdcan-telegram.test.ts` contain a clean-room codec and tests for the adapter-info probe/response and extended ISO-TP telegram. No EdiabasLib, EdiabasX, MHD, ECU binaries, or proprietary source code is bundled.

Licensing note: EdiabasLib is GPL-3.0, while EdiabasX's public repository identifies its serial package as PolyForm Noncommercial 1.0. N54 Dash uses only documented wire-format facts and independently written code; any future dependency adoption requires an explicit license review.

## CAFlash N54 comparison (2026-12-15)

The user supplied CAFlash N54 3.24 base and arm64 APKs. Static inspection of the arm64 NativeAOT library (`libCAFlashN54.so`) found a direct FTDI USB implementation rather than a reusable managed protocol library. Relevant symbols/strings include `FtdiDeviceManager`, `UsbPermissionReceiver`, `FTDI_VENDOR_ID`, `ConfigureFtdi`, `EnqueueFtdiPayload`, `CANINTERFACE`, `CANStart`, `CANStop`, `CANSend`, `CANSendRead`, and explicit FTDI requests `FTDI_SIO_RESET`, `FTDI_SIO_SET_FLOW_CTRL`, `FTDI_SIO_SET_BAUD_RATE`, `FTDI_SIO_SET_DATA`, `FTDI_SIO_SET_LATENCY_TIMER`, `FTDI_SIO_SET_BITMODE`, `FTDI_SIO_RESET_PURGE_RX`, and `FTDI_SIO_RESET_PURGE_TX`.

The native AOT image does not expose a dependable readable method body or a complete custom CAN byte contract. The public CAFlash product documentation confirms support for USB K+DCAN, MHD WiFi, and Thor WiFi, but does not publish the proprietary CAFlash transport implementation. N54 Dash therefore does not copy CAFlash code, binaries, or undocumented protocol bytes. The public D-CAN implementation sets DTR to the adapter-echo state and leaves RTS deasserted for the D-CAN concept; N54 Dash now follows that line-state combination. The K+DCAN smart telegram codec remains based on the independently validated documented wire contract above.

## Raw passthrough versus smart-adapter startup (2026-12-17)

The public EdiabasX serial README and source distinguish two transport families:

- Smart K+DCAN mode keeps the USB UART at 115200 8N1 and wraps traffic in adapter telegrams. The adapter transport is selected only after a real adapter-info response.
- Passthrough FTDI mode does not use smart telegram wrappers. It configures the UART directly for the vehicle-side protocol and uses DTR direction control where the cable's transceiver requires it. EdiabasX documents this as standard FTDI USB "INPA compatible" D-CAN/K-Line support through Deep OBD.

Sources:
- https://github.com/emdzej/ediabasx/blob/main/packages/interface-serial/README.md
- https://github.com/emdzej/ediabasx/blob/main/packages/interface-serial/src/SerialInterface.ts
- https://github.com/uholeschak/ediabaslib/blob/master/docs/Deep_OBD_for_BMW_and_VAG.md?plain=1

A second concrete startup detail was verified in EdiabasX's public `pollAdapterInfo` implementation: the smart-adapter sequence is not only ignition (`FE FE`) followed by firmware (`FD FD`). It sends an escape-mode setup telegram first:

`84 F1 F1 06 55 AA D5 40`

The first four bytes identify the command; `55`, `AA`, and `D5` are the documented XOR-0x55 encoded defaults for escape mode off, escape code `FF`, and escape mask `80`; `40` is the additive checksum. The exchange is consumed before the firmware/type probe. The firmware response is still required before selecting smart CAN; echo-only behavior is treated as a non-smart/pass-through cable.

N54 Dash now independently generates and sends this escape-mode probe between the ignition and adapter-info probes, consumes any returned bytes, and retains the existing requirement that a real VIN response must be received. This is a protocol-supported initialization correction, not a speculative raw byte sequence copied from a proprietary app.

The official product pages provide capability corroboration but no byte-level transport contract:
- CA Flash N54 supports Android USB K+DCAN, MHD WiFi, and Thor WiFi; its USB performance depends on cable quality: https://caflash.app/caflash-n54.html
- MHD Flasher supports Android KDCAN cable connections, configurable gauges, CSV logging, and 50+ engine monitors: https://mhdtuning.com/pages/mhd-flasher

CA Flash's supplied native library still statically indicates a direct FTDI manager and CAN start/send/read functions, but the stripped NativeAOT image does not reveal a trustworthy byte protocol. Therefore no CA Flash or MHD proprietary code or binary has been copied into N54 Dash.


## Direct FTDI ISO-TP transport evidence (2026-12-17)

The public EdiabasLib source provides a second, materially different path for standard FTDI D-CAN cables:

- The USB UART remains 115200 baud, 8 data bits, no parity, 1 stop bit.
- For ISO-TP, the host sends the UDS request bytes directly, without the `00 03` smart-adapter wrapper. A VIN request is therefore `22 F1 90`.
- The adapter response is a transport envelope: type byte `01` for data, two-byte big-endian payload length, the unwrapped UDS response payload, and an additive checksum over the preceding bytes. Type `02` is a status telegram.
- EdiabasLib parses the response payload as UDS data; a positive VIN response begins `62 F1 90`.

Relevant public source sections:
- https://github.com/uholeschak/ediabaslib/blob/master/EdiabasLib/EdiabasLib/EdInterfaceObd.cs
- https://github.com/uholeschak/ediabaslib/blob/master/EdiabasLib/EdiabasLib/EdFtdiInterfaceAndroid.cs

N54 Dash now keeps the smart-telegram attempt first, but when it times out it sends the raw UDS VIN request and parses the direct FTDI response envelope. It still requires a valid 17-character VIN before reporting an ECU session, and it reports the validated mode as `direct FTDI D-CAN` rather than inventing adapter firmware information. Tests cover the response envelope, checksum, VIN extraction, and fallback sequencing.

The user’s latest log confirms the smart path is not merely missing one probe: the cable echoes ignition, escape, firmware, and the complete `00 03` CAN request without any adapter-info payload or CAN response. That is consistent with a cable that is operational but not implementing this smart-adapter command mode, making the direct FTDI path the evidence-supported next test.

## Open-source Android/BMW project comparison (2026-12-17)

The closest open-source match is Deep OBD/EdiabasLib. It documents standard FTDI USB “INPA compatible” D-CAN/K-Line adapters, BMW-specific ECU jobs, configurable CAN baud and ISO-TP timing, module-oriented pages, and trace/data logging. AndrOBD is a mature generic ELM327 Android reference with Bluetooth, USB, Wi-Fi, custom PIDs, recordings, charts, and CSV export. E46Track documents BMW E46 DS2 request/response bytes and Wi-Fi K+DCAN gateway framing. Telltale documents multi-transport Android diagnostics, transcript export, and evidence-gated vehicle-specific profiles. openxc/uds-c demonstrates a clean CAN-frame interface below ISO-TP and UDS. Detailed sources and implementation implications are saved in `research-open-source-bmw-android.md`.

The public EdiabasLib D-CAN path selects `TransBmwFast` for the D-CAN concept, rather than treating the UART request as a bare `22 F1 90` payload. PC implementations in BeeEmUu and Klemme15 independently clarify that the first byte is `0x80 | payload_length`; Klemme15's D-CAN auto-detection also targets the DME at `0x12` with tester/source `0xF1`. The three-byte N54 VIN request is therefore `83 12 F1 22 F1 90 29`. They also initialize the cable with DTR and RTS deasserted. N54 Dash now tests and attempts this BMW FAST frame before retaining the older direct FTDI envelope fallback. This is an independently implemented public-contract experiment; it does not copy source code.

## PC K+DCAN implementation comparison (2026-12-17)

BeeEmUu is an open-source Rust/Tauri desktop BMW diagnostic suite with a K+DCAN FTDI transport. Its transport source documents 115200 8N1 for D-CAN, a BMW FAST frame of `[0x80 | payload length] [target] [tester] [payload] [additive checksum]`, byte echo removal, and up to 252-byte length-prefixed responses. Its test asserts that a two-byte payload uses `82`, not a raw total-length byte. Sources: https://github.com/ohgeeceee/beemuu and `src-tauri/src/transport/kdcan.rs`.

Klemme15 is an open-source cross-platform BMW diagnostic tool with real E90 D-CAN testing. Its serial transport uses 115200 8N1, clears both DTR and RTS on open, and its BMW FAST channel also builds the `0x80 | payload_length` header. Its D-CAN auto-detection sends tester-present to ECU target `0x12`, not the tester address `0xF1`; this is the target used by the N54 Dash VIN request. It detects the FTDI class by VID `0403`, separates BMW FAST from DS2 and K-line transports, and uses functional addressing to collect replies from multiple modules. Sources: https://github.com/Expos-AI/Klemme15 and `src/Klemme15.Serial/SerialPortTransport.cs`.

E46M3 Monitoring demonstrates a different but relevant Android path: direct WebUSB FTDI control and bulk transfers. Its implementation sends FTDI vendor control requests for reset, latency, flow control, baud, data format, modem control, and receive purge; discovers bulk endpoints from descriptors; strips two-byte FTDI status headers from every packet; and tests the full setup order. Its shown E46 DS2 path uses 9600 8E1, so those settings are not N54 D-CAN settings, but the USB architecture is directly relevant. Source: https://github.com/mushitaro/E46M3-Monitoring.
