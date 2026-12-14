# BMW K+DCAN / protocol research notes

These facts were checked on 2026-12-14 while planning end-to-end connectivity.

- Deep OBD documentation: https://uholeschak.github.io/ediabaslib/docs/Deep_OBD_for_BMW_and_VAG.html
  - Standard FTDI-based USB "INPA compatible" D-CAN/K-Line adapters are supported for BMW protocols.
  - The app uses ECU files and configuration/job definitions to discover/read ECU values; it is not just generic OBD-II PID polling.
  - FTDI USB adapter configuration includes CAN baud rate (500 kbit/100 kbit or K-Line), CAN separation time and block size.
- EdiabasLib adapter matrix: https://github.com/uholeschak/ediabaslib/blob/master/docs/AdapterTypes.md
  - FTDI USB supports BMW-DS2, BMW-FAST and D-CAN.
  - BMW-DS2 covers older BMWs such as E46/E39/E53/E83/E85/E86 and requires the adapter's OBD pins 7+8 connection where applicable.
  - BMW-FAST is the E-series successor protocol and D-CAN is used for newer E-series cars.
  - It warns against fake FT232R chips.
- EdiabasLib project: https://github.com/uholeschak/ediabaslib
  - GPL-3.0 licensed .NET/Mono BMW diagnostic library.
  - Supports D-CAN, BMW-FAST, KWP-2000 BMW, DS2 and other BMW concepts.
  - Its Android path uses FTDI USB or Bluetooth SSP and relies on ECU files/configuration.
  - Do not copy GPL implementation into this app without making the app's licensing strategy explicit; use the facts and design a clean-room/native protocol boundary or obtain permission.
- Expo native-module/config plugin docs: https://docs.expo.dev/modules/config-plugin-and-native-module-tutorial/
  - An Expo app can add Android-only native functionality through a config plugin and Expo Modules/native code, but a new native build is required.
- USB serial transport package used in this project: https://github.com/luk3skyw4lker/react-native-serial-transport
  - Provides Android USB serial access for FTDI, CH340, PL2303 and CP210x-style devices with an Expo config plugin.
  - It exposes listDevices, requestPermission, connect, read/rawRead, write, flush and disconnect.

Conclusion: a real end-to-end BMW implementation needs a BMW protocol/session layer above USB serial, plus ECU files or a well-scoped N54 job/PID map. Opening the serial port alone is not enough to read N54 data or all BMW module faults.
