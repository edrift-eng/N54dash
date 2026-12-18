# APK analysis notes

Analysis date: 2026-12-14.

## User-provided sources

Deep OBD public Google Drive folder:
https://drive.google.com/drive/folders/19hvijCkX25Xc33JSw2mB8x6RhWd-NEN3

Deep OBD files downloaded from that folder:
- Deep OBD 1.3.296 base APK, 8.4 MB; local `/home/ubuntu/upload/DeepOBD-1.3.296-base.apk`
- Deep OBD 1.3.296 arm64 split, 67.5 MB; local `/home/ubuntu/upload/DeepOBD-1.3.296-arm64.apk`
- Deep OBD 1.3.296 assets split, 571.8 MB; local `/home/ubuntu/upload/DeepOBD-1.3.296-assets1.apk`

MHD link provided by the user:
https://drive.google.com/file/d/16gLPRHlOz-U9rK3FgKcnkc5JrvUUmHku/view?usp=drivesdk

MHD base/local split artifacts:
- `/home/ubuntu/upload/MHDFlasher5.44-base.apk` downloaded from the supplied Drive file
- `/home/ubuntu/upload/MHDFlasher5.44-split_config.arm64_v8a.apk`
- `/home/ubuntu/upload/MHDFlasher5.44-split_config.xxhdpi.apk`
- `/home/ubuntu/upload/MHDFlasher5.44-split_config.en.apk`

## MHD findings

The supplied MHD arm64 split is an Android .NET MAUI/Xamarin native AOT ABI split. It contains `libaot-FTDI_Bind.dll.so`, `libaot-MHD_App.dll.so`, and many framework libraries. Static strings show Android FTDI D2xx classes (`com/ftdi/j2xx/D2xxManager`, `FT_Device`, FTDI UART config) and MHD-specific FTDI binding. It does not by itself expose the application classes, ECU job definitions, or readable protocol code. The xxhdpi split is UI resources only. The base APK is now downloaded and must be analyzed separately.

## Deep OBD findings

The arm64 split contains native AOT assemblies including:
- `lib_EdiabasLib.dll.so`
- `lib_BmwDeepObd.dll.so`
- `lib_InTheHand.Net.Bluetooth.dll.so`
- `lib_PsdzRpcClientLibrary.dll.so`
- serial-driver/runtime libraries.

Static strings from the Deep OBD native assemblies show:
- `EdFtdi` / EdiabasLib and EDIABAS interfaces
- `CAN_PROT_TP2`, `CanRxId`, `QISOTP`, `RIsoTp`
- `DS2`, `DTC`, ECU/job/result terminology
- USB serial support and Bluetooth/Wi-Fi-related components.

The assets split contains six large files:
- `assets/Ecu22_00.bin` through `assets/Ecu22_05.bin` (five 100 MiB chunks and one ~75 MiB chunk)
- `assets/Sample.zip`

`Sample.zip` contains:
- `Ccc.ccpage`, `Dsc.ccpage`, `Errors.ccpage`, `Ihk.ccpage`
- `Motor.ccpage`, `MotorGrid.ccpage`, `MotorPm.ccpage`
- `obd.sim`
- `Sample.ccpages`, `SampleSim.cccfg`

The sample configuration includes XML-style ECU/job definitions and exposes concrete signal names including:
- `STAT_LADEDRUCK_WERT` — actual boost pressure, displayed as `Boost pressure act [mbar]`
- `STAT_LADEDRUCK_SOLL_WERT` — requested boost pressure, displayed as `Boost pressure set [mbar]`
- `OELSENSOR_LESEN`
- `STATUS_MESSWERTBLOCK_LESEN`
- module entries such as `ACSM`, `DSC`, `EKPS`, `IHK`, `KOMBI`, `DME/DDE`-style modules and others.

The sample configuration also contains `<read_errors ...>` entries and multiple `sgbd` ECU definitions, demonstrating that Deep OBD uses ECU files plus named EDIABAS jobs/results rather than generic OBD-II PIDs alone.

## MHD targeted static analysis update

The supplied MHD 5.44 APK was inspected as a .NET MAUI/native-AOT application. The base APK has no readable protocol configuration or packet transcript. The arm64 split contains `libaot-MHD_App.dll.so`, `libaot-FTDI_Bind.dll.so`, and framework networking libraries, but string/offset searches exposed only generic `System.Net.Sockets`, FTDI, KWP/CAN/ENET labels and a `35000` literal. No byte-level MHD handshake, authenticated session format, verified `192.168.4.1` endpoint, or proprietary frame schema could be established from the supplied static artifacts. The app therefore must not claim MHD Universal compatibility or send guessed MHD commands.

The clean-room implementation added separately to N54 Dash uses the documented ELM327 interface, not MHD code: it enables CAN headers, configures BMW FAST extended addressing and flow control (`ATSH6F1`, `ATCEAxx`, `ATCRA6xx`, `ATFCSH6F1`, `ATFCSD300000`, `ATFCSM1`), validates a real DME `5A 80` identify response, and only then offers serialized BMW module DTC reads/clears. Generic OBD-II remains available when a dongle does not pass the BMW FAST probe. A user-supplied packet capture or verbatim connection transcript from an MHD adapter would be required for further MHD interoperability work; no credentials, licensing bypass, proprietary code, or binary was copied.

Important user-visible strings found in Deep OBD:
- “For BMW vehicles with DS2 protocol always scan all ECUs (slow)”
- “A connection of the adapter pins 7 and 8 is required to detect more ECUs.”
- “Updated ECU files are available for this application.”
- “No data tables have been found for this ECU.”
- “Bluetooth connection to the adapter failed.”
- “Baud rate deviation ... higher than allowed 3%”.
- USB serial driver classes include `FtdiSerialDriver`, `Ch34xSerialDriver`, `Cp21xxSerialDriver`, `ProlificSerialDriver`, `CdcAcmSerialDriver`, and related serial-port manager classes.

## Existing public source references

Deep OBD documentation:
https://uholeschak.github.io/ediabaslib/docs/Deep_OBD_for_BMW_and_VAG.html

EdiabasLib repository:
https://github.com/uholeschak/ediabaslib

EdiabasLib AdapterTypes:
https://github.com/uholeschak/ediabaslib/blob/master/docs/AdapterTypes.md

Deep OBD is built around EdiabasLib and ECU/job configuration. The app should use the sample names and architecture as a clean-room interoperability reference, not copy GPL implementation code or proprietary MHD code.
