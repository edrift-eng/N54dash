import { useCallback, useState } from "react";

import type { UsbObdController, UsbStatus } from "@/lib/usb-obd.types";

export function useUsbObd(): UsbObdController {
  const [status] = useState<UsbStatus>("unsupported");
  const [error] = useState("USB K+DCAN access is available in the Android native build, not Expo Web preview.");
  const refresh = useCallback(async () => undefined, []);
  const connect = useCallback(async () => false, []);
  const disconnect = useCallback(async () => undefined, []);
  const scanDtcs = useCallback(async () => [], []);
  const clearDtcs = useCallback(async () => false, []);
  return { devices: [], status, error, validation: null, diagnostics: ["USB diagnostics are available in the Android native build."], liveTelemetry: null, lastLiveSampleAt: null, dtcScans: [], scanningDtcs: false, clearingDtcs: false, scanDtcs, clearDtcs, refresh, connect, disconnect, clearDiagnostics: () => undefined };
}
