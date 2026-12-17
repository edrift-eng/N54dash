import { useCallback, useState } from "react";

import type { UsbObdController, UsbStatus } from "@/lib/usb-obd.types";

export function useUsbObd(): UsbObdController {
  const [status] = useState<UsbStatus>("unsupported");
  const [error] = useState("USB K+DCAN access is available in the Android native build, not Expo Web preview.");
  const refresh = useCallback(async () => undefined, []);
  const connect = useCallback(async () => false, []);
  const disconnect = useCallback(async () => undefined, []);
  return { devices: [], status, error, validation: null, diagnostics: ["USB diagnostics are available in the Android native build."], liveTelemetry: null, lastLiveSampleAt: null, refresh, connect, disconnect, clearDiagnostics: () => undefined };
}
