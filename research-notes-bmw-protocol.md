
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

The native AOT image does not expose a dependable readable method body or a complete custom CAN byte contract. The public CAFlash product documentation confirms support for USB K+DCAN, MHD WiFi, and Thor WiFi, but does not publish the proprietary CAFlash transport implementation. N54 Dash therefore does not copy CAFlash code, binaries, or undocumented protocol bytes. The actionable clean-room interoperability detail is startup sequencing: before the adapter-info probe, N54 Dash now flushes the serial queue and asserts DTR/RTS, matching the observable FTDI initialization behavior. The K+DCAN smart telegram codec remains based on the independently validated documented wire contract above.
