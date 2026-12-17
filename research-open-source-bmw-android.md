# Open-source BMW and Android OBD projects

The closest open-source match to N54 Dash is Deep OBD with EdiabasLib. It is the only project reviewed here that documents Android support for standard FTDI “INPA compatible” D-CAN/K-Line cables, BMW-specific ECU jobs, configurable live-data pages, and module-oriented diagnostics. Its public source also supplied the direct FTDI transport evidence used for the current N54 Dash work. [1] [2]

## Project comparison

| Project | Android transport | BMW-specific scope | Useful insight for N54 Dash | License |
|---|---|---|---|---|
| Deep OBD / EdiabasLib | FTDI USB, Bluetooth, Wi-Fi ELM327, custom BMW-FAST Bluetooth, ENET Wi-Fi | BMW EDIABAS ECU files, ECU/job selection, module pages, coding and logging | Separate adapter families; configurable CAN baud and ISO-TP timing; real ECU/job metadata drives the UI | GPL-3.0 [2] |
| AndrOBD | Bluetooth, USB and Wi-Fi ELM327 | Generic OBD-II, DTCs, live data and vehicle information | Mature transport abstraction, custom PID conversions, charts, CSV export and plugin structure | GPL-3.0 [3] |
| E46Track | Wi-Fi K+DCAN gateway; Android client | BMW E46 M3 DS2 live telemetry and selected module data | Documents real BMW DS2 request/response bytes, XOR checksums, gateway framing and signal decoding | Apache-2.0 [4] |
| Telltale | Bluetooth Classic RFCOMM, Bluetooth LE GATT UART and Wi-Fi TCP | Generic diagnostics plus vehicle-specific profiles and custom PIDs | Uses explicit evidence gates, transcript export, connection generations and fail-closed profile decoding | Repository licensing and exact reusable-code terms must be checked before reuse [5] |
| openxc/uds-c | Lower-layer CAN callback interface; not an Android app | Generic UDS and OBD-II over CAN/ISO-TP | Clean separation between UDS, ISO-TP and the CAN adapter; useful architecture for a native USB CAN layer | BSD-3-Clause [6] |
| BeeEmUu | Windows/Linux desktop K+DCAN FTDI and ENET/DoIP | BMW KWP2000, UDS, module faults, N54/N52/N55 profiles and logging | Confirms BMW FAST uses `0x80 | payload_length`, removes cable echo, and treats the FTDI cable as a serial bridge | GPL-3.0-or-later [7] |
| Klemme15 | Windows/macOS/Linux K+DCAN FTDI and ELM327 | E-series BMW module faults, live data and service functions | Independently confirms `0x80 | payload_length`, DTR/RTS low startup, 115200 8N1 D-CAN, functional module scans and separate DS2/K-line paths | GPL-3.0-or-later [8] |
| E46M3 Monitoring | Desktop Web Serial and Android WebUSB FTDI | E46 DS2 module reads, faults, live values and logs | Provides a tested direct Android FTDI control/bulk-transfer architecture, including endpoint discovery and FTDI status-header stripping | MIT, with BMW-derived data kept out of the public tree [9] |

## Deep OBD and EdiabasLib

Deep OBD supports standard FTDI USB “INPA compatible” D-CAN/K-Line adapters for all supported protocols. It also supports ELM327 Bluetooth and Wi-Fi adapters for D-CAN, a custom Bluetooth D-CAN/K-Line adapter that uses BMW FAST, ELM327 replacement firmware, and ENET Wi-Fi for BMW F-series vehicles. The app exposes CAN baud rate, ISO-TP separation time, block size, firmware update, ECU selection, job selection, and trace/data logging. [1]

This explains why a BMW app can cover more than generic OBD-II. The application is not merely polling standard PIDs. It loads BMW ECU descriptions and selects BMW jobs and result definitions for each module. N54 Dash should use the same separation of concerns: transport, BMW session, ECU/module catalog, job request, response decoder, and gauge mapping.

The project is GPL-3.0. N54 Dash should not copy its source. Its documented behavior and independently implemented wire-format facts can be used as interoperability references, subject to the existing licensing boundary in the project notes. [2]

## AndrOBD

AndrOBD is a long-running Android application for ELM327 adapters. Its README lists Bluetooth, USB and Wi-Fi connections, fault-code reading and clearing, freeze-frame data, live-data recording, dashboards, saved recordings and CSV export. It also supports custom PID data items and data conversions. [3]

AndrOBD is useful as a product-architecture reference for generic OBD-II. It does not provide the missing CA Flash/MHD FTDI CAN-interface protocol. Its ELM327-centered transport model should remain separate from N54 Dash’s BMW K+DCAN transport.

## E46Track

E46Track is a BMW E46 M3 telemetry project with an Android client connected through a Wi-Fi K+DCAN interface or a K+DCAN cable attached to a Raspberry Pi or laptop. It states that it mimics INPA and communicates with the car using the BMW DS2 request/response protocol. [4]

Its documentation includes concrete DS2 frames. A documented Motronic request is `12 05 0b 03 1f`, where the first byte is the ECU address, the next byte is the length, and the final byte is an XOR checksum. It also documents a Wi-Fi gateway wrapper beginning `00 02 12 c0 21 00 00 3c 00`, followed by a length, DS2 request and additive checksum. [4]

The important lesson is that BMW adapter framing and BMW ECU protocol are separate layers. E46Track also shows that live telemetry can require several sequential BMW queries and that query timing affects usable sample rate. Its DS2 examples are for E46 and must not be sent to an N54 D-CAN ECU without a vehicle-specific protocol decision.

## Telltale

Telltale is a newer cross-platform open-source diagnostic application with Android as its primary physically tested platform. Its documented transports include Bluetooth Classic RFCOMM, Bluetooth LE GATT UART and Wi-Fi TCP. It supports dashboards, live PIDs, fault codes, freeze frames, readiness, custom PIDs and diagnostic transcript export. [5]

Its strongest reusable design idea is evidence gating. Vehicle-specific profiles are labelled by verification status, and derived values are hidden until the driver confirms the relevant identity evidence. The app also records raw diagnostic transcripts and distinguishes physical transport evidence from simulated tests. N54 Dash already follows part of this principle by refusing to label demo telemetry as live data; it should apply the same rule to BMW-specific PID maps and module scans.

Telltale’s documented physical evidence is for a BLE ELM327 adapter and a Toyota GT86. It is not evidence that its generic transport reaches a BMW N54 ECU or a K+DCAN cable. [5]

## openxc/uds-c

openxc/uds-c is a platform-agnostic C library for UDS over CAN using ISO-TP. Its API injects a `send_can` function and passes received CAN frames back into the diagnostic state machine. The library supports standard PID requests and lower-level requests such as diagnostic trouble-code reads. [6]

This is a useful architecture for a future native Android transport. A direct FTDI USB layer should expose CAN-frame send/receive operations to an ISO-TP implementation. UDS decoding should not know whether the frames came from a USB bulk endpoint, an ELM327 socket, a Bluetooth UART or a smart K+DCAN adapter. The library is BSD-3-Clause, but any reuse still needs a separate Android integration and a review of its dependency licenses. [6]

## PC projects clarify the K+DCAN byte contract

BeeEmUu’s public Rust transport says the K+DCAN cable is a serial bridge. For D-CAN it uses 115200 8N1 and sends a BMW FAST frame with `[0x80 | payload length]`, target address, tester address, payload and additive checksum. It reads and discards the cable echo before parsing the ECU frame. Its source explicitly calls a raw length byte such as `0x05` incorrect for a two-byte payload. [7]

Klemme15 independently uses the same BMW FAST header and confirms that the cable’s normal D-CAN startup keeps both DTR and RTS low. It also gives real E90 D-CAN coverage, separate from its DS2 and pre-2007 K-line paths. [8]

For the N54 VIN request, this changes the candidate from bare `22 f1 90` or `03 f1 f1 22 f1 90 88` to `83 f1 f1 22 f1 90 08`. N54 Dash now attempts this corrected frame with DTR and RTS deasserted. The earlier smart-adapter and direct-envelope paths remain available for other cable families.

E46M3 Monitoring supplies a concrete Android USB design. It configures FTDI using vendor control transfers, selects bulk endpoints from USB descriptors, reads multiple FTDI packets through a continuous pump, removes the two-byte FTDI status header from each packet, and records line-status errors. Its E46 DS2 transport uses 9600 8E1, so only the USB architecture transfers directly to N54 D-CAN; the vehicle protocol and serial format do not. [9]

## What these projects change for N54 Dash

The research supports five implementation changes.

1. Keep smart K+DCAN, standard FTDI D-CAN, ELM327, and BMW-FAST adapters as separate transport families. Deep OBD explicitly treats them as different adapter types. [1]
2. Add a native Android USB bulk transport path instead of assuming a React Native serial abstraction can reproduce a CA Flash-style FTDI CAN interface. CA Flash’s supplied library already showed direct FTDI control and bulk-transfer symbols.
3. Introduce a CAN-frame interface below ISO-TP and UDS. openxc/uds-c demonstrates the boundary needed for this design. [6]
4. Treat BMW ECU jobs and module maps as data-driven assets. Deep OBD’s ECU/job workflow and E46Track’s documented module-specific frames show why generic OBD-II PIDs cannot provide full BMW module coverage. [1] [4]
5. Store raw request/response transcripts and require a validated vehicle/session identity before enabling live BMW gauges. Telltale provides a strong example of this evidence boundary. [5]

The projects reviewed do not publish the proprietary CA Flash or MHD USB CAN byte protocol. None provides a verified drop-in implementation for the user’s exact 0403:6001 cable, the N54 DME, and the CA Flash/MHD-compatible setup. The next N54 Dash transport step therefore remains a native FTDI USB implementation driven by byte-level evidence from public FTDI behavior and controlled traces, not another speculative serial request.

## References

[1]: https://github.com/uholeschak/ediabaslib/blob/master/docs/Deep_OBD_for_BMW_and_VAG.md "Deep OBD for BMW and VAG documentation"
[2]: https://github.com/uholeschak/ediabaslib "EdiabasLib source repository"
[3]: https://github.com/fr3ts0n/AndrOBD "AndrOBD source repository"
[4]: https://github.com/tomicooler/E46Track "E46Track source repository and protocol notes"
[5]: https://github.com/akari-sora/telltale "Telltale source repository and transport documentation"
[6]: https://github.com/openxc/uds-c "openxc UDS-C source repository"
[7]: https://github.com/ohgeeceee/beemuu/blob/main/src-tauri/src/transport/kdcan.rs "BeeEmUu K+DCAN Rust transport"
[8]: https://github.com/Expos-AI/Klemme15/blob/main/src/Klemme15.Protocols/Channels/BmwFastChannel.cs "Klemme15 BMW FAST channel"
[9]: https://github.com/mushitaro/E46M3-Monitoring/blob/main/packages/ds2-core/src/webUsbFtdiTransport.ts "E46M3 Monitoring Android WebUSB FTDI transport"
