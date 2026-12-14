# N54 Dash requirements

## Product
N54 Dash is an installable Android-oriented mobile app for BMW N54 owners. It is inspired by tuning dashboards but uses its own visual identity and interaction model.

## Core experience
- Display live and demo telemetry for speed, RPM, coolant temperature, intake air temperature, oil temperature, boost pressure, throttle position, AFR, STFT, LTFT and additional generic OBD-II/BMW-specific parameters.
- Offer analogue automotive-gauge and digital display styles.
- Allow each gauge card to be configured for parameter and display style.
- Support metric and imperial units.
- Provide starter presets for Street, Track and Diagnostics layouts.
- Provide a datalogging surface that captures telemetry rows locally and can export a CSV-style log.
- Provide a connection/setup surface for wired OBD-II, Bluetooth and Wi-Fi adapters.
- Provide a BMW module scan surface covering DME, DSC, EGS, FRM, EPS and ACSM, not only DME.
- Make clear in the UI when the app is showing demo data rather than a real vehicle link.
- Prioritise Android USB OBD-II connectivity for BMW K+DCAN cables, including USB device discovery, permission flow, FTDI/CH340/PL2303/CP210x vendor matching, 115200 serial transport, connect/disconnect state, and clear transport-vs-ECU status.

## Current integration boundary
- The Android native build now has a real USB serial transport boundary for K+DCAN-style cables. It can enumerate compatible USB serial devices and open/close the selected adapter after Android USB permission is granted.
- BMW D-CAN/K-line session negotiation, ECU polling, proprietary PID decoding and module-specific fault-code transport remain a separate protocol layer. A USB transport connection must never be shown as live vehicle telemetry by itself.
- Generic OBD-II and BMW-specific measurement names are represented in the product model, with emphasis on using BMW/N54-derived boost rather than generic MAP as the primary boost signal.
- The protocol layer now includes an independent BMW-FAST/D-CAN telegram codec with length/checksum validation, stream reassembly, a session state contract, N54 signal definitions, validated smart K+DCAN adapter telegram framing, adapter type/version handshake parsing, and tests. It deliberately does not send guessed proprietary job bytes: the remaining hardware integration is the Android raw read loop, physical adapter-response fixture, and validated ECU job request/response mapping.
- The clean-room job model now records Deep OBD sample-reference metadata only: `d_motor` jobs such as `STATUS_MESSWERTBLOCK_LESEN` and `OELSENSOR_LESEN`, result names such as `STAT_LADEDRUCK_WERT`, and separate actual/requested boost roles. It converts absolute BMW charge pressure to gauge PSI using an explicit ambient-pressure input; generic MAP is never used as the N54 boost source.
- The module scan model distinguishes sample-confirmed SGBD mappings (`DME`/`d_motor`, `DSC`/`d_dsc`, `ACSM`/`d_sim`) from product targets that still require a validated ECU-file mapping (`EGS`, `FRM`, `EPS`). DTC normalization is transport-independent and cannot fabricate a fault code when the module or code is missing.
- The app should be ready for an Android APK build from the Manus Dashboard after the source checkpoint is saved.

## Interaction requirements
- One-handed portrait flow with a clear Dashboard / Logs / Setup navigation.
- High-contrast dark theme suitable for use in a vehicle.
- Tap a gauge to open a compact configuration sheet.
- Persist unit choice, adapter type, preset, and gauge style choices when practical.
