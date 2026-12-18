import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Modal,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { N54Gauge } from "@/components/n54-gauge";
import { ScreenContainer } from "@/components/screen-container";
import { useUsbObd } from "@/lib/use-usb-obd";
import { useWifiObd } from "@/lib/use-wifi-obd";
import type { BmwDtcHistoryEntry, UsbDevice, UsbStatus } from "@/lib/usb-obd.types";
import type { KdcanVehicleValidation } from "@/lib/kdcan-vehicle";
import type { BmwDtcScanResult } from "@/lib/bmw-dtc";
import {
  DEFAULT_GAUGES,
  displayUnit,
  formatTelemetry,
  PARAMETER_META,
  PRESETS,
  toCsv,
  type GaugeConfig,
  type GaugeMode,
  type ParameterKey,
  type TelemetrySnapshot,
  type UnitSystem,
} from "@/lib/n54-data";

const C = {
  bg: "#0E1110",
  panel: "#171A19",
  panelRaised: "#202522",
  border: "#2D332F",
  text: "#F7F4ED",
  muted: "#89918B",
  lime: "#B9F227",
  red: "#FF5C5C",
  amber: "#FFB547",
  blue: "#7CC7FF",
};

type Screen = "dashboard" | "logs" | "setup";
type AdapterType = "Wired" | "Bluetooth" | "Wi-Fi";
type LogRow = { time: string; snapshot: TelemetrySnapshot };

const QUICK_METRICS: ParameterKey[] = ["oil", "coolant", "iat", "stft", "ltft"];
const MODULES = ["JBBF", "ACSM", "SZL", "DME", "EKP", "EGS", "CVM", "DSC", "CAS", "FZD", "KOMBI", "FRM", "IHKA"];

function Pill({ children, tone = "neutral" }: { children: string; tone?: "neutral" | "lime" | "amber" | "red" }) {
  const color = tone === "lime" ? C.lime : tone === "amber" ? C.amber : tone === "red" ? C.red : C.muted;
  return (
    <View style={[styles.pill, { borderColor: `${color}55`, backgroundColor: `${color}12` }]}>
      <View style={[styles.pillDot, { backgroundColor: color }]} />
      <Text style={[styles.pillText, { color }]}>{children}</Text>
    </View>
  );
}

function SectionTitle({ eyebrow, title, action, onAction }: { eyebrow: string; title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionTitleRow}>
      <View>
        <Text style={styles.sectionEyebrow}>{eyebrow}</Text>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {action ? <Pressable onPress={onAction} hitSlop={8}><Text style={styles.sectionAction}>{action}</Text></Pressable> : null}
    </View>
  );
}

function BottomNav({ screen, onChange }: { screen: Screen; onChange: (screen: Screen) => void }) {
  return (
    <View style={styles.bottomNav}>
      {([
        ["dashboard", "Dashboard", "⌁"],
        ["logs", "Datalog", "≋"],
        ["setup", "Setup", "⌘"],
      ] as const).map(([id, label, icon]) => {
        const active = screen === id;
        return (
          <Pressable key={id} onPress={() => onChange(id)} style={[styles.navItem, active && styles.navItemActive]}>
            <Text style={[styles.navIcon, { color: active ? C.lime : C.muted }]}>{icon}</Text>
            <Text style={[styles.navLabel, { color: active ? C.text : C.muted }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function QuickMetric({ parameter, telemetry, units }: { parameter: ParameterKey; telemetry: TelemetrySnapshot; units: UnitSystem }) {
  const meta = PARAMETER_META[parameter];
  return (
    <View style={styles.quickMetric}>
      <Text style={styles.quickLabel}>{meta.label.toUpperCase()}</Text>
      <Text style={styles.quickValue}>{formatTelemetry(parameter, telemetry[parameter], units)}</Text>
      <Text style={styles.quickUnit}>{displayUnit(parameter, units)}</Text>
    </View>
  );
}

function DashboardView({
  telemetry,
  units,
  setUnits,
  gauges,
  setSelectedGauge,
  preset,
  setPreset,
  connected,
  live,
  onConnect,
  logging,
  onOpenLogs,
  scanning,
  dtcScans,
  onScan,
  onClear,
  clearing,
  onHistory,
  historyCount,
  onFaultModule,
}: {
  telemetry: TelemetrySnapshot;
  units: UnitSystem;
  setUnits: (units: UnitSystem) => void;
  gauges: GaugeConfig[];
  setSelectedGauge: (id: string) => void;
  preset: string;
  setPreset: (preset: string) => void;
  connected: boolean;
  live: boolean;
  onConnect: () => void;
  logging: boolean;
  onOpenLogs: () => void;
  scanning: boolean;
  dtcScans: BmwDtcScanResult[];
  onScan: () => void;
  onClear: () => void;
  clearing: boolean;
  onHistory: () => void;
  historyCount: number;
  onFaultModule: (scan: BmwDtcScanResult) => void;
}) {
  const hero = gauges.find((gauge) => gauge.id === "hero") ?? DEFAULT_GAUGES[0];
  const secondary = gauges.filter((gauge) => gauge.id !== "hero");
  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.overline}>BMW / N54 PLATFORM</Text>
          <Text style={styles.brand}>N54 <Text style={styles.brandAccent}>DASH</Text></Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable onPress={() => setUnits(units === "metric" ? "imperial" : "metric")} style={styles.unitToggle}>
            <Text style={[styles.unitToggleText, units === "metric" && styles.unitSelected]}>M</Text>
            <View style={styles.unitDivider} />
            <Text style={[styles.unitToggleText, units === "imperial" && styles.unitSelected]}>I</Text>
          </Pressable>
          <Pressable onPress={onConnect} style={[styles.statusButton, connected && styles.statusButtonConnected]}>
            <View style={[styles.statusDot, { backgroundColor: connected ? C.lime : C.amber }]} />
            <Text style={[styles.statusButtonText, { color: live ? C.lime : C.amber }]}>{live ? "LIVE" : connected ? "USB" : "OFFLINE"}</Text>
          </Pressable>
        </View>
      </View>

      <Pressable onPress={onConnect} style={[styles.connectionBanner, connected && styles.connectionBannerConnected]}>
        <View style={styles.connectionMain}>
          <View style={[styles.signalIcon, { borderColor: connected ? C.lime : C.amber }]}>
            <View style={[styles.signalBar, { height: 9, backgroundColor: connected ? C.lime : C.amber }]} />
            <View style={[styles.signalBar, { height: 14, backgroundColor: connected ? C.lime : C.amber }]} />
            <View style={[styles.signalBar, { height: 19, backgroundColor: connected ? C.lime : C.amber }]} />
          </View>
          <View>
            <Text style={styles.connectionTitle}>{live ? "Live DME telemetry active" : connected ? "USB transport active" : "No live telemetry"}</Text>
            <Text style={styles.connectionSub}>{live ? "Standard OBD-II values are being read from the validated DME" : connected ? "K+DCAN serial link open · live polling starting" : "Connect the K+DCAN cable to read the vehicle"}</Text>
          </View>
        </View>
        <Text style={[styles.connectionAction, { color: connected ? C.lime : C.amber }]}>{connected ? "OPEN" : "SETUP"}  ›</Text>
      </Pressable>

      <View style={styles.presetRow}>
        <Text style={styles.presetLabel}>PRESET</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetScroll}>
          {Object.entries(PRESETS).map(([key, item]) => (
            <Pressable key={key} onPress={() => setPreset(key)} style={[styles.presetChip, preset === key && styles.presetChipActive]}>
              <Text style={[styles.presetChipText, preset === key && styles.presetChipTextActive]}>{item.label}</Text>
              <Text style={[styles.presetCaption, preset === key && styles.presetCaptionActive]}>{item.caption}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <View style={styles.heroRow}>
        <View style={styles.heroCopy}>
          <Text style={styles.sectionEyebrow}>LIVE SIGNAL</Text>
          <Text style={styles.heroTitle}>{live ? "Live signals, clearly marked." : "Waiting for live signals."}</Text>
          <Text style={styles.heroBody}>Primary readout uses the BMW-specific N54 signal, not generic MAP.</Text>
          <View style={styles.heroFoot}><Pill tone={live ? "lime" : connected ? "amber" : "neutral"}>{live ? "OBD LIVE" : connected ? "USB OPEN" : "NO DATA"}</Pill><Text style={styles.heroFootText}>{logging && live ? "DATALOGGING" : "READY"}</Text></View>
        </View>
        <N54Gauge config={hero} telemetry={telemetry} units={units} size={190} onPress={() => setSelectedGauge(hero.id)} />
      </View>

      <View style={styles.secondaryRow}>
        {secondary.map((gauge) => <N54Gauge key={gauge.id} config={gauge} telemetry={telemetry} units={units} onPress={() => setSelectedGauge(gauge.id)} />)}
      </View>

      <SectionTitle eyebrow="AT A GLANCE" title="Thermal & trim" action={logging ? "Logging" : "Start log"} onAction={onOpenLogs} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.metricsScroll}>
        {QUICK_METRICS.map((parameter) => <QuickMetric key={parameter} parameter={parameter} telemetry={telemetry} units={units} />)}
      </ScrollView>

      <View style={styles.scanPanel}>
        <View style={styles.scanPanelTop}>
          <View>
            <Text style={styles.sectionEyebrow}>BMW MODULES</Text>
            <Text style={styles.scanTitle}>{scanning ? "Reading BMW modules" : dtcScans.length ? "BMW scan complete" : "BMW fault scan"}</Text>
          </View>
          <Pressable onPress={onScan} style={[styles.scanButton, (scanning || clearing) && styles.scanButtonDisabled]} disabled={scanning || clearing}>
            <Text style={styles.scanButtonText}>{scanning ? "SCANNING" : dtcScans.length ? "RESCAN" : "SCAN"}</Text>
          </Pressable>
        </View>
        <Text style={styles.scanBody}>{dtcScans.length ? `${dtcScans.filter((scan) => scan.supported).length} module(s) responded; ${dtcScans.reduce((count, scan) => count + scan.dtcs.length, 0)} fault(s) reported.` : "Reads DME, DSC, EGS, KOMBI, gear, FRM, EPS and ACSM over BMW FAST. Each result is shown only after a real response."}</Text>
        {dtcScans.map((scan) => <Text key={scan.module} style={styles.scanBody}>{scan.module}: {scan.message}{scan.dtcs.length ? ` · ${scan.dtcs.map((dtc) => `${dtc.code} (0x${dtc.status.toString(16).padStart(2, "0").toUpperCase()})`).join(", ")}` : ""}</Text>)}
        <View style={styles.moduleRow}>{MODULES.map((module) => { const result = dtcScans.find((scan) => scan.module === module); const hasFault = Boolean(result?.dtcs.length); return <Pressable key={module} disabled={!hasFault} onPress={() => result && onFaultModule(result)} style={styles.moduleChip}><View style={[styles.moduleDot, { backgroundColor: hasFault ? C.red : result?.supported ? C.lime : result ? C.red : C.muted }]} /><Text style={styles.moduleText}>{module}{hasFault ? " FAULT" : result ? result.supported ? " clear" : " no response" : " pending"}</Text></Pressable>; })}</View>
        <View style={styles.scanActions}><Pressable onPress={onClear} disabled={scanning || clearing || !dtcScans.length} style={styles.outlineButton}><Text style={styles.outlineButtonText}>{clearing ? "CLEARING" : "CLEAR FAULTS"}</Text></Pressable><Pressable onPress={onHistory} style={styles.outlineButton}><Text style={styles.outlineButtonText}>HISTORY {historyCount ? `(${historyCount})` : ""}</Text></Pressable></View>
      </View>

      <View style={styles.footerNote}><Text style={styles.footerNoteText}>Generic OBD-II + BMW-specific PID model</Text><Text style={styles.footerNoteText}>v0.1 prototype</Text></View>
    </ScrollView>
  );
}

function LogsView({ units, rows, logging, onToggleLogging, onExport }: { units: UnitSystem; rows: LogRow[]; logging: boolean; onToggleLogging: () => void; onExport: () => void }) {
  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}><View><Text style={styles.overline}>SESSION CAPTURE</Text><Text style={styles.pageTitle}>Datalog</Text></View><Pill tone={logging ? "red" : "neutral"}>{logging ? "REC" : "IDLE"}</Pill></View>
      <View style={styles.logHero}>
        <View><Text style={styles.sectionEyebrow}>CURRENT SESSION</Text><Text style={styles.logDuration}>{logging ? "00:18" : "00:00"}</Text><Text style={styles.logMeta}>{rows.length} samples · {units === "metric" ? "metric" : "imperial"} export</Text></View>
        <Pressable onPress={onToggleLogging} style={[styles.recordButton, logging && styles.recordButtonActive]}><View style={[styles.recordDot, logging && styles.recordDotActive]} /><Text style={[styles.recordButtonText, logging && styles.recordButtonTextActive]}>{logging ? "STOP LOG" : "START LOG"}</Text></Pressable>
      </View>
      <View style={styles.exportRow}><Text style={styles.exportHint}>CSV includes BMW boost, trims and thermal channels.</Text><Pressable onPress={onExport} style={styles.exportButton}><Text style={styles.exportButtonText}>EXPORT CSV</Text></Pressable></View>
      <SectionTitle eyebrow="SAMPLE STREAM" title="Latest readings" />
      <View style={styles.table}>
        <View style={styles.tableHeader}><Text style={[styles.tableCell, styles.tableHeaderCell]}>TIME</Text><Text style={[styles.tableCell, styles.tableHeaderCell]}>RPM</Text><Text style={[styles.tableCell, styles.tableHeaderCell]}>BOOST</Text><Text style={[styles.tableCell, styles.tableHeaderCell]}>AFR</Text></View>
        {rows.slice(0, 7).map((row, index) => <View style={[styles.tableRow, index === 0 && styles.tableRowLatest]} key={`${row.time}-${index}`}><Text style={styles.tableCell}>{row.time}</Text><Text style={styles.tableCell}>{formatTelemetry("rpm", row.snapshot.rpm, units)}</Text><Text style={[styles.tableCell, { color: C.lime }]}>{formatTelemetry("boost", row.snapshot.boost, units)}</Text><Text style={styles.tableCell}>{formatTelemetry("afr", row.snapshot.afr, units)}</Text></View>)}
      </View>
      <View style={styles.logCallout}><Text style={styles.calloutMark}>i</Text><Text style={styles.calloutText}>This preview stores log rows locally in the session. The Android build can share the exported CSV to Files, Drive or your tuning workflow.</Text></View>
    </ScrollView>
  );
}

function FaultDetailsModal({ scan, onClose }: { scan: BmwDtcScanResult | null; onClose: () => void }) {
  const searchUnknown = (code: string) => { const query = encodeURIComponent(`BMW ${scan?.module ?? "module"} fault code ${code} E88 N54`); void Linking.openURL(`https://www.google.com/search?q=${query}`); };
  return <Modal transparent animationType="slide" visible={Boolean(scan)} onRequestClose={onClose}><View style={styles.modalBackdrop}><View style={styles.modalSheet}><View style={styles.modalHandle} /><View style={styles.modalHeader}><View><Text style={styles.sectionEyebrow}>BMW FAULT DETAILS</Text><Text style={styles.modalTitle}>{scan?.module}</Text></View><Pressable onPress={onClose}><Text style={styles.modalClose}>CLOSE</Text></Pressable></View><Text style={styles.scanBody}>{scan?.label} · target 0x{scan?.target.toString(16).padStart(2, "0").toUpperCase()}</Text>{scan?.dtcs.map((dtc) => <View key={`${dtc.module}-${dtc.code}`} style={styles.faultDetailCard}><Pressable onPress={() => searchUnknown(dtc.code)}><Text style={styles.faultCodeLink}>{dtc.code} · STATUS 0x{dtc.status.toString(16).padStart(2, "0").toUpperCase()} · SEARCH GOOGLE</Text></Pressable>{dtc.system || dtc.severity ? <Text style={styles.historyMeta}>{dtc.system ?? "BMW module fault"}{dtc.severity ? ` · ${dtc.severity.toUpperCase()} PRIORITY` : ""}</Text> : null}<Text style={styles.faultDetailText}>{dtc.description}</Text><Text style={styles.modalLabel}>POSSIBLE RESOLUTION</Text><Text style={styles.faultDetailText}>{dtc.resolution}</Text></View>)}<Text style={styles.setupDisclaimer}>Catalog descriptions and severity are curated guidance, not official BMW ISTA text or guaranteed repairs. Confirm with freeze-frame data and a BMW-capable tool before replacing parts or clearing safety faults.</Text><Pressable onPress={onClose} style={styles.primaryButton}><Text style={styles.primaryButtonText}>DONE</Text><Text style={styles.primaryButtonArrow}>›</Text></Pressable></View></View></Modal>;
}

function FaultHistoryModal({ history, visible, onClose }: { history: BmwDtcHistoryEntry[]; visible: boolean; onClose: () => void }) {
  return <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}><View style={styles.modalBackdrop}><View style={styles.modalSheet}><View style={styles.modalHandle} /><View style={styles.modalHeader}><View><Text style={styles.sectionEyebrow}>BMW FAULT HISTORY</Text><Text style={styles.modalTitle}>Previous scans</Text></View><Pressable onPress={onClose}><Text style={styles.modalClose}>CLOSE</Text></Pressable></View><ScrollView style={styles.historyScroll}>{history.length ? history.map((entry) => <View key={entry.timestamp} style={styles.historyCard}><Text style={styles.historyDate}>{new Date(entry.timestamp).toLocaleString()}</Text><Text style={styles.historyMeta}>{entry.scans.filter((scan) => scan.supported).length} module responses · {entry.scans.reduce((count, scan) => count + scan.dtcs.length, 0)} fault(s)</Text>{entry.scans.filter((scan) => scan.dtcs.length).map((scan) => <Text key={`${entry.timestamp}-${scan.module}`} style={styles.historyFault}>{scan.module}: {scan.dtcs.map((dtc) => dtc.code).join(", ")}</Text>)}{entry.scans.every((scan) => !scan.dtcs.length) ? <Text style={styles.historyClear}>No stored faults in this scan</Text> : null}</View>) : <Text style={styles.setupDisclaimer}>No historical scans have been saved yet. Run a BMW module scan while connected to create a local record.</Text>}</ScrollView><Pressable onPress={onClose} style={styles.primaryButton}><Text style={styles.primaryButtonText}>DONE</Text><Text style={styles.primaryButtonArrow}>›</Text></Pressable></View></View></Modal>;
}

function SetupView({ adapter, setAdapter, connected, onConnect, onDisconnect, usbStatus, usbDevices, usbError, validation, diagnostics, clearDiagnostics, onRefreshUsb, onUsbConnect, wifiEndpoint, setWifiEndpoint, scanning, dtcScans, onScan }: { adapter: AdapterType; setAdapter: (adapter: AdapterType) => void; connected: boolean; onConnect: () => void; onDisconnect: () => void; usbStatus: UsbStatus; usbDevices: UsbDevice[]; usbError: string | null; validation: KdcanVehicleValidation | null; diagnostics: string[]; clearDiagnostics: () => void; onRefreshUsb: () => void; onUsbConnect: (deviceName?: string) => void; wifiEndpoint: string; setWifiEndpoint: (endpoint: string) => void; scanning: boolean; dtcScans: BmwDtcScanResult[]; onScan: () => void }) {
  const [copied, setCopied] = useState(false);
  const copyDiagnostics = async () => {
    const report = ["N54 Dash USB diagnostics", `status=${usbStatus}`, `error=${usbError ?? "none"}`, ...diagnostics].join("\n");
    await Clipboard.setStringAsync(report);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}><View><Text style={styles.overline}>ADAPTER & ECU ACCESS</Text><Text style={styles.pageTitle}>Setup</Text></View><Pill tone={usbStatus === "vehicle_validated" ? "lime" : "amber"}>{usbStatus === "vehicle_validated" ? "ECU VALIDATED" : connected ? "USB OPEN" : "NOT LINKED"}</Pill></View>
      <View style={styles.setupIntro}><Text style={styles.setupHeadline}>Connect once. Read the right signals.</Text><Text style={styles.setupBody}>Choose your transport. Hardware discovery and BMW module decoding plug into this flow without changing your gauge layout.</Text></View>
      <SectionTitle eyebrow="TRANSPORT" title="How will you connect?" />
      <View style={styles.adapterList}>
        {(["Wired", "Bluetooth", "Wi-Fi"] as AdapterType[]).map((item) => <Pressable key={item} onPress={() => setAdapter(item)} style={[styles.adapterCard, adapter === item && styles.adapterCardActive]}><View style={[styles.adapterIcon, adapter === item && styles.adapterIconActive]}><Text style={[styles.adapterIconText, adapter === item && styles.adapterIconTextActive]}>{item === "Wired" ? "USB" : item === "Bluetooth" ? "BT" : "IP"}</Text></View><View style={styles.adapterCopy}><Text style={styles.adapterTitle}>{item} OBD-II</Text><Text style={styles.adapterCaption}>{item === "Wired" ? "Reliable bench or cable connection" : item === "Bluetooth" ? "Quick pairing with an ELM327-style dongle" : "Local network adapter, BMW-ready"}</Text></View><View style={[styles.radio, adapter === item && styles.radioActive]}>{adapter === item && <View style={styles.radioInner} />}</View></Pressable>)}
      </View>
      {adapter === "Wi-Fi" ? <View style={styles.wifiPanel}><Text style={styles.sectionEyebrow}>WI-FI OBD TCP</Text><Text style={styles.setupBody}>For common ELM327-style dongles, join the dongle&apos;s Wi-Fi network first. The default endpoint is 192.168.0.10:35000.</Text><TextInput value={wifiEndpoint} onChangeText={setWifiEndpoint} autoCapitalize="none" autoCorrect={false} keyboardType="numbers-and-punctuation" placeholder="192.168.0.10:35000" placeholderTextColor={C.muted} style={styles.wifiInput} /><Text style={styles.setupDisclaimer}>Generic OBD-II is validated first. The app then probes BMW FAST over ELM extended addressing; module scans and clearing appear only after a real BMW response. MHD Universal protocol is not assumed to be ELM327.</Text></View> : null}
      {adapter === "Wired" ? <View style={styles.usbDiscoveryPanel}>
        <View style={styles.protocolTop}><View><Text style={styles.sectionEyebrow}>ANDROID USB HOST</Text><Text style={styles.scanTitle}>{usbStatus === "vehicle_validated" ? "BMW ECU validated" : usbStatus === "validating" ? "Validating adapter + ECU" : usbStatus === "validation_failed" ? "Self-check incomplete" : connected ? "Cable connected" : "K+DCAN cable discovery"}</Text></View><Pressable onPress={onRefreshUsb} style={styles.usbRefresh}><Text style={styles.usbRefreshText}>{usbStatus === "discovering" ? "SCANNING" : "REFRESH"}</Text></Pressable></View>
        {usbDevices.length > 0 ? usbDevices.map((device) => <View key={device.deviceName} style={styles.usbDeviceRow}><View style={styles.adapterIcon}><Text style={styles.adapterIconText}>FTDI</Text></View><View style={styles.adapterCopy}><Text style={styles.usbDeviceTitle}>{device.productName}</Text><Text style={styles.usbDeviceMeta}>{device.manufacturerName} · VID {device.vendorId.toString(16).toUpperCase()} / PID {device.productId.toString(16).toUpperCase()}</Text></View><Pressable onPress={connected ? onDisconnect : () => onUsbConnect(device.deviceName)} style={styles.usbConnectButton}><Text style={styles.usbConnectButtonText}>{connected ? "DISCONNECT" : "CONNECT"}</Text></Pressable></View>) : <Text style={styles.usbEmpty}>{usbStatus === "unsupported" ? "Build and install the Android native app to access USB. Web preview cannot see the phone's OTG port." : "Plug the K+DCAN cable into the phone with USB-OTG, turn the ignition on, then tap Refresh."}</Text>}
        {usbError ? <Text style={styles.usbError}>{usbError}</Text> : null}
        {validation ? <Text style={styles.usbDeviceMeta}>VIN {validation.vin} · adapter {validation.adapterHandshake === "fallback" ? "CAN fallback" : validation.adapterHandshake === "bmw-fast" ? "BMW FAST D-CAN" : validation.adapterHandshake === "direct" ? "direct FTDI D-CAN" : `0x${validation.adapter.adapterType.toString(16).padStart(4, "0").toUpperCase()}`} · {validation.adapterHandshake === "direct" || validation.adapterHandshake === "bmw-fast" ? "pass-through cable · firmware N/A" : `firmware 0x${validation.adapter.adapterVersion.toString(16).padStart(4, "0").toUpperCase()}`}</Text> : null}
      </View> : null}
      <Pressable onPress={connected ? onDisconnect : adapter === "Wired" ? () => onUsbConnect() : adapter === "Wi-Fi" ? () => onUsbConnect(wifiEndpoint) : onConnect} style={styles.primaryButton}><Text style={styles.primaryButtonText}>{connected ? `DISCONNECT ${adapter.toUpperCase()} TRANSPORT` : adapter === "Wired" ? "CONNECT K+DCAN USB" : adapter === "Wi-Fi" ? "CONNECT WI-FI OBD" : `PAIR ${adapter.toUpperCase()} ADAPTER`}</Text><Text style={styles.primaryButtonArrow}>›</Text></Pressable>
      {(adapter === "Wired" || adapter === "Wi-Fi") ? <View style={styles.diagnosticsPanel}><View style={styles.protocolTop}><View><Text style={styles.sectionEyebrow}>TROUBLESHOOTING</Text><Text style={styles.scanTitle}>{adapter} diagnostics</Text></View><Text style={styles.usbDeviceMeta}>{diagnostics.length} events</Text></View><Text style={styles.diagnosticsHint}>Copy this report after a failed attempt and paste it into the support chat.</Text><View style={styles.diagnosticsBox}><Text selectable style={styles.diagnosticsText}>{diagnostics.length ? diagnostics.slice(-40).join("\n") : `No ${adapter} events yet.`}</Text></View><View style={styles.diagnosticsActions}><Pressable onPress={copyDiagnostics} style={styles.outlineButton}><Text style={styles.outlineButtonText}>{copied ? "COPIED" : "COPY DIAGNOSTICS"}</Text></Pressable><Pressable onPress={clearDiagnostics} style={styles.clearDiagnosticsButton}><Text style={styles.clearDiagnosticsText}>CLEAR</Text></Pressable></View></View> : null}
      <View style={styles.protocolPanel}><View style={styles.protocolTop}><Text style={styles.sectionEyebrow}>PROTOCOLS</Text><Pill tone="amber">N54 FIRST</Pill></View><View style={styles.protocolLine}><Text style={styles.protocolName}>Generic OBD-II model</Text><Text style={styles.protocolState}>MODEL READY</Text></View><View style={styles.protocolLine}><Text style={styles.protocolName}>BMW module fault read</Text><Text style={[styles.protocolState, { color: dtcScans.length ? C.lime : C.amber }]}>{dtcScans.length ? "TESTED" : "READY"}</Text></View><View style={styles.protocolLine}><Text style={styles.protocolName}>Targets</Text><Text style={styles.protocolState}>8 MODULES</Text></View></View>
      <View style={styles.setupScan}><View><Text style={styles.sectionEyebrow}>VALIDATED BMW SESSION</Text><Text style={styles.scanTitle}>Read all BMW module faults</Text><Text style={styles.scanBody}>{dtcScans.length ? dtcScans.map((scan) => `${scan.module}: ${scan.message}`).join(" · ") : "No scan has been run."}</Text></View><Pressable onPress={onScan} disabled={scanning || usbStatus !== "vehicle_validated"} style={styles.outlineButton}><Text style={styles.outlineButtonText}>{scanning ? "SCANNING" : "SCAN MODULES"}</Text></Pressable></View>
      <Text style={styles.setupDisclaimer}>{usbStatus === "vehicle_validated" ? "The scanner sends BMW KWP service 18 02 FF FF sequentially to each configured E8x/E9x target. Clear faults is available from the dashboard after a scan and requires confirmation." : connected ? "USB transport is open, but no validated ECU response has been received. Connect with ignition on before scanning." : "No fault scan is available until an Android native USB transport and BMW ECU session are connected."}</Text>
    </ScrollView>
  );
}

function GaugeConfigModal({ selectedGauge, gauges, setGauges, onClose }: { selectedGauge: string | null; gauges: GaugeConfig[]; setGauges: (gauges: GaugeConfig[]) => void; onClose: () => void }) {
  const current = gauges.find((gauge) => gauge.id === selectedGauge);
  if (!current) return null;
  const update = (patch: Partial<GaugeConfig>) => setGauges(gauges.map((gauge) => gauge.id === current.id ? { ...gauge, ...patch } : gauge));
  return (
    <Modal transparent animationType="slide" visible={Boolean(selectedGauge)} onRequestClose={onClose}>
      <View style={styles.modalBackdrop}><View style={styles.modalSheet}><View style={styles.modalHandle} /><View style={styles.modalHeader}><View><Text style={styles.sectionEyebrow}>GAUGE CONFIGURATION</Text><Text style={styles.modalTitle}>{current.label}</Text></View><Pressable onPress={onClose}><Text style={styles.modalClose}>CLOSE</Text></Pressable></View><Text style={styles.modalLabel}>DISPLAY STYLE</Text><View style={styles.modalChoiceRow}>{(["analog", "digital"] as GaugeMode[]).map((mode) => <Pressable key={mode} onPress={() => update({ mode })} style={[styles.modalChoice, current.mode === mode && styles.modalChoiceActive]}><Text style={[styles.modalChoiceText, current.mode === mode && styles.modalChoiceTextActive]}>{mode.toUpperCase()}</Text></Pressable>)}</View><Text style={styles.modalLabel}>PARAMETER</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.parameterScroll}>{(Object.keys(PARAMETER_META) as ParameterKey[]).map((parameter) => <Pressable key={parameter} onPress={() => update({ parameter, label: PARAMETER_META[parameter].label })} style={[styles.parameterChip, current.parameter === parameter && styles.parameterChipActive]}><Text style={[styles.parameterChipText, current.parameter === parameter && styles.parameterChipTextActive]}>{PARAMETER_META[parameter].label}</Text></Pressable>)}</ScrollView><Text style={styles.modalHint}>{PARAMETER_META[current.parameter].note} · {displayUnit(current.parameter, "metric")} base signal</Text><Pressable onPress={onClose} style={styles.primaryButton}><Text style={styles.primaryButtonText}>APPLY TO DASHBOARD</Text><Text style={styles.primaryButtonArrow}>›</Text></Pressable></View></View>
    </Modal>
  );
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const [screen, setScreen] = useState<Screen>("dashboard");
  const [units, setUnitsState] = useState<UnitSystem>("metric");
  const [preset, setPresetState] = useState("street");
  const [gauges, setGauges] = useState<GaugeConfig[]>(DEFAULT_GAUGES);
  const [adapter, setAdapter] = useState<AdapterType>("Wired");
  const [logging, setLogging] = useState(false);
  const [selectedGauge, setSelectedGauge] = useState<string | null>(null);
  const [selectedFaultModule, setSelectedFaultModule] = useState<BmwDtcScanResult | null>(null);
  const [faultHistory, setFaultHistory] = useState<BmwDtcHistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [wifiEndpoint, setWifiEndpoint] = useState("192.168.0.10:35000");
  const [rows, setRows] = useState<LogRow[]>([]);
  const usb = useUsbObd();
  const wifi = useWifiObd();
  const active = adapter === "Wi-Fi" ? wifi : usb;
  const { devices: usbDevices, status: usbStatus, error: usbError, validation, liveTelemetry, lastLiveSampleAt, dtcScans, scanningDtcs, clearingDtcs, scanDtcs, clearDtcs, refresh: refreshUsb, connect: connectUsb, disconnect: disconnectUsb } = active;
  const connected = usbStatus === "transport_connected" || usbStatus === "validating" || usbStatus === "vehicle_validated" || usbStatus === "validation_failed";
  const usbDiscoveryAttempted = useRef(false);
  const live = usbStatus === "vehicle_validated" && lastLiveSampleAt !== null;
  const telemetry = useMemo<TelemetrySnapshot>(() => ({ rpm: NaN, speed: NaN, boost: NaN, coolant: NaN, iat: NaN, oil: NaN, throttle: NaN, afr: NaN, stft: NaN, ltft: NaN, ...(liveTelemetry ?? {}) }), [liveTelemetry]);

  useEffect(() => {
    AsyncStorage.multiGet(["n54dash.units", "n54dash.preset", "n54dash.gauges", "n54dash.adapter"]).then((values) => {
      const stored = Object.fromEntries(values);
      if (stored["n54dash.units"] === "metric" || stored["n54dash.units"] === "imperial") setUnitsState(stored["n54dash.units"] as UnitSystem);
      if (stored["n54dash.preset"] && PRESETS[stored["n54dash.preset"]]) setPresetState(stored["n54dash.preset"]);
      if (stored["n54dash.gauges"]) {
        try { setGauges(JSON.parse(stored["n54dash.gauges"])); } catch { /* keep defaults */ }
      }
      if (stored["n54dash.adapter"] === "Wired" || stored["n54dash.adapter"] === "Bluetooth" || stored["n54dash.adapter"] === "Wi-Fi") setAdapter(stored["n54dash.adapter"] as AdapterType);
    }).catch(() => undefined);
  }, []);

  useEffect(() => { AsyncStorage.setItem("n54dash.units", units).catch(() => undefined); }, [units]);
  useEffect(() => { AsyncStorage.setItem("n54dash.gauges", JSON.stringify(gauges)).catch(() => undefined); }, [gauges]);
  useEffect(() => { AsyncStorage.setItem("n54dash.adapter", adapter).catch(() => undefined); }, [adapter]);

  useEffect(() => {
    if (screen !== "setup" || adapter !== "Wired") {
      usbDiscoveryAttempted.current = false;
      return;
    }
    if (!usbDiscoveryAttempted.current && usbStatus === "idle") {
      usbDiscoveryAttempted.current = true;
      void refreshUsb();
    }
  }, [adapter, refreshUsb, screen, usbStatus]);

  useEffect(() => {
    if (!logging || !live) return;
    const timer = setInterval(() => {
      const now = new Date();
      const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
      setRows((previous) => [{ time, snapshot: telemetry }, ...previous].slice(0, 20));
    }, 2800);
    return () => clearInterval(timer);
  }, [live, logging, telemetry]);

  useEffect(() => {
    AsyncStorage.getItem("n54dash.faultHistory").then((stored) => {
      if (!stored) return;
      try { setFaultHistory(JSON.parse(stored)); } catch { /* ignore corrupt historical data */ }
    }).catch(() => undefined);
  }, []);

  const setUnits = (next: UnitSystem) => setUnitsState(next);
  const setPreset = (next: string) => { setPresetState(next); setGauges(PRESETS[next].gauges); AsyncStorage.setItem("n54dash.preset", next).catch(() => undefined); };
  const runScan = () => {
    if (scanningDtcs || clearingDtcs || usbStatus !== "vehicle_validated") return;
    void scanDtcs().then((scans) => {
      if (!scans.length) return;
      const snapshot: BmwDtcHistoryEntry = { timestamp: new Date().toISOString(), vin: validation?.vin ?? null, scans: scans.map(({ responsePayload: _responsePayload, ...scan }) => scan) };
      setFaultHistory((previous) => {
        const next = [snapshot, ...previous].slice(0, 50);
        void AsyncStorage.setItem("n54dash.faultHistory", JSON.stringify(next));
        return next;
      });
    });
  };
  const confirmClear = () => {
    if (scanningDtcs || clearingDtcs || usbStatus !== "vehicle_validated") return;
    Alert.alert("Clear BMW faults?", "This sends the BMW clear-all request to every configured module. Safety-related faults may return immediately if the underlying problem remains.", [
      { text: "CANCEL", style: "cancel" },
      { text: "CLEAR FAULTS", style: "destructive", onPress: () => { void clearDtcs(); } },
    ]);
  };
  const exportLog = async () => {
    const csv = toCsv(rows, units);
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "n54-dash-log.csv";
      anchor.click();
      URL.revokeObjectURL(url);
      window.alert("N54 Dash log exported as CSV.");
      return;
    }
    await Share.share({ title: "N54 Dash log", message: csv });
  };

  const body = screen === "logs"
    ? <LogsView units={units} rows={rows} logging={logging} onToggleLogging={() => setLogging((previous) => !previous)} onExport={exportLog} />
    : screen === "setup"
      ? <SetupView adapter={adapter} setAdapter={setAdapter} connected={connected} onConnect={() => undefined} onDisconnect={disconnectUsb} usbStatus={usbStatus} usbDevices={usbDevices} usbError={usbError} validation={validation} diagnostics={active.diagnostics} clearDiagnostics={active.clearDiagnostics} onRefreshUsb={refreshUsb} onUsbConnect={(deviceName) => { void connectUsb(adapter === "Wi-Fi" ? wifiEndpoint : deviceName); }} wifiEndpoint={wifiEndpoint} setWifiEndpoint={setWifiEndpoint} scanning={scanningDtcs} dtcScans={dtcScans} onScan={runScan} />
      : <DashboardView telemetry={telemetry} units={units} setUnits={setUnits} gauges={gauges} setSelectedGauge={setSelectedGauge} preset={preset} setPreset={setPreset} connected={connected} live={live} onConnect={() => setScreen("setup")} logging={logging} onOpenLogs={() => setScreen("logs")} scanning={scanningDtcs} dtcScans={dtcScans} onScan={runScan} onClear={confirmClear} clearing={clearingDtcs} onHistory={() => setHistoryOpen(true)} historyCount={faultHistory.length} onFaultModule={setSelectedFaultModule} />;

  return (
    <ScreenContainer edges={["top", "left", "right"]} containerClassName="bg-[#0E1110]" safeAreaClassName="bg-[#0E1110]">
      <View style={styles.appShell}>
        {body}
        <BottomNav screen={screen} onChange={setScreen} />
        <GaugeConfigModal selectedGauge={selectedGauge} gauges={gauges} setGauges={setGauges} onClose={() => setSelectedGauge(null)} />
        <FaultDetailsModal scan={selectedFaultModule} onClose={() => setSelectedFaultModule(null)} />
        <FaultHistoryModal history={faultHistory} visible={historyOpen} onClose={() => setHistoryOpen(false)} />
        <View style={{ height: Math.max(insets.bottom, 8) }} />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  appShell: { flex: 1, backgroundColor: C.bg },
  scrollContent: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 18, gap: 16 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  overline: { color: C.muted, fontSize: 10, fontWeight: "900", letterSpacing: 1.4 },
  brand: { color: C.text, fontSize: 27, fontWeight: "900", letterSpacing: -1 },
  brandAccent: { color: C.lime },
  pageTitle: { color: C.text, fontSize: 30, fontWeight: "900", letterSpacing: -1 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  unitToggle: { flexDirection: "row", alignItems: "center", gap: 7, borderColor: C.border, borderWidth: 1, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 8, backgroundColor: C.panel },
  unitToggleText: { color: C.muted, fontSize: 11, fontWeight: "900" },
  unitSelected: { color: C.text },
  unitDivider: { width: 1, height: 13, backgroundColor: C.border },
  statusButton: { flexDirection: "row", alignItems: "center", gap: 6, borderColor: `${C.amber}45`, borderWidth: 1, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 8, backgroundColor: `${C.amber}10` },
  statusButtonConnected: { borderColor: `${C.lime}45`, backgroundColor: `${C.lime}10` },
  statusDot: { width: 6, height: 6, borderRadius: 999 },
  statusButtonText: { fontSize: 10, fontWeight: "900", letterSpacing: 0.8 },
  connectionBanner: { backgroundColor: `${C.amber}0D`, borderColor: `${C.amber}3D`, borderWidth: 1, borderRadius: 16, padding: 13, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  connectionBannerConnected: { backgroundColor: `${C.lime}0D`, borderColor: `${C.lime}40` },
  connectionMain: { flexDirection: "row", alignItems: "center", gap: 11 },
  signalIcon: { width: 32, height: 32, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 2 },
  signalBar: { width: 3, borderRadius: 2 },
  connectionTitle: { color: C.text, fontSize: 13, fontWeight: "800" },
  connectionSub: { color: C.muted, fontSize: 10, marginTop: 3 },
  connectionAction: { fontSize: 10, fontWeight: "900", letterSpacing: 0.7 },
  presetRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  presetLabel: { color: C.muted, fontSize: 9, fontWeight: "900", letterSpacing: 1.2 },
  presetScroll: { gap: 7 },
  presetChip: { borderWidth: 1, borderColor: C.border, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 7, backgroundColor: C.panel },
  presetChipActive: { borderColor: `${C.lime}75`, backgroundColor: `${C.lime}14` },
  presetChipText: { color: C.muted, fontSize: 11, fontWeight: "800" },
  presetChipTextActive: { color: C.lime },
  presetCaption: { color: "#66706A", fontSize: 8, marginTop: 2 },
  presetCaptionActive: { color: `${C.lime}AA` },
  heroRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  heroCopy: { flex: 1, gap: 8 },
  sectionEyebrow: { color: C.muted, fontSize: 9, fontWeight: "900", letterSpacing: 1.4 },
  heroTitle: { color: C.text, fontSize: 21, lineHeight: 24, fontWeight: "900", letterSpacing: -0.4 },
  heroBody: { color: C.muted, fontSize: 11, lineHeight: 16, maxWidth: 150 },
  heroFoot: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 5 },
  heroFootText: { color: C.muted, fontSize: 8, fontWeight: "900", letterSpacing: 1 },
  pill: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 5, alignSelf: "flex-start" },
  pillDot: { width: 5, height: 5, borderRadius: 999 },
  pillText: { fontSize: 8, fontWeight: "900", letterSpacing: 0.8 },
  secondaryRow: { flexDirection: "row", gap: 10 },
  sectionTitleRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 4 },
  sectionTitle: { color: C.text, fontSize: 17, fontWeight: "900", marginTop: 3 },
  sectionAction: { color: C.lime, fontSize: 10, fontWeight: "900", letterSpacing: 0.7 },
  metricsScroll: { gap: 8 },
  quickMetric: { minWidth: 86, backgroundColor: C.panel, borderColor: C.border, borderWidth: 1, borderRadius: 13, padding: 10 },
  quickLabel: { color: C.muted, fontSize: 8, fontWeight: "900", letterSpacing: 0.8 },
  quickValue: { color: C.text, fontSize: 18, fontWeight: "900", marginTop: 6, fontVariant: ["tabular-nums"] },
  quickUnit: { color: C.muted, fontSize: 9, marginTop: 1 },
  scanPanel: { backgroundColor: C.panel, borderColor: C.border, borderWidth: 1, borderRadius: 16, padding: 14, gap: 10 },
  scanPanelTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  scanActions: { flexDirection: "row", gap: 8 },
  scanTitle: { color: C.text, fontSize: 15, fontWeight: "900", marginTop: 3 },
  scanBody: { color: C.muted, fontSize: 11, lineHeight: 16 },
  scanButton: { backgroundColor: C.lime, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 9 },
  scanButtonDisabled: { opacity: 0.55 },
  scanButtonText: { color: C.bg, fontSize: 9, fontWeight: "900", letterSpacing: 0.8 },
  moduleRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  moduleChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: C.panelRaised, borderRadius: 8 },
  moduleDot: { width: 5, height: 5, borderRadius: 999 },
  moduleText: { color: C.text, fontSize: 9, fontWeight: "800" },
  footerNote: { flexDirection: "row", justifyContent: "space-between", paddingTop: 2 },
  footerNoteText: { color: "#59635D", fontSize: 9 },
  bottomNav: { flexDirection: "row", borderTopColor: C.border, borderTopWidth: 1, backgroundColor: C.bg, paddingHorizontal: 10, paddingTop: 8 },
  navItem: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 7, borderRadius: 12 },
  navItemActive: { backgroundColor: `${C.lime}0E` },
  navIcon: { fontSize: 22, lineHeight: 22, fontWeight: "300" },
  navLabel: { fontSize: 9, fontWeight: "900", letterSpacing: 0.5 },
  logHero: { backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, borderRadius: 16, padding: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  logDuration: { color: C.text, fontSize: 42, fontWeight: "900", letterSpacing: -1, marginTop: 4, fontVariant: ["tabular-nums"] },
  logMeta: { color: C.muted, fontSize: 10, marginTop: 2 },
  recordButton: { borderColor: `${C.lime}70`, borderWidth: 1, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 11, flexDirection: "row", alignItems: "center", gap: 7 },
  recordButtonActive: { borderColor: `${C.red}88`, backgroundColor: `${C.red}12` },
  recordDot: { width: 8, height: 8, borderRadius: 999, backgroundColor: C.lime },
  recordDotActive: { backgroundColor: C.red },
  recordButtonText: { color: C.lime, fontSize: 10, fontWeight: "900", letterSpacing: 0.7 },
  recordButtonTextActive: { color: C.red },
  exportRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  exportHint: { color: C.muted, fontSize: 10, lineHeight: 15, flex: 1 },
  exportButton: { borderRadius: 9, backgroundColor: C.panelRaised, borderColor: C.border, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 9 },
  exportButtonText: { color: C.text, fontSize: 9, fontWeight: "900", letterSpacing: 0.7 },
  table: { backgroundColor: C.panel, borderColor: C.border, borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  tableHeader: { flexDirection: "row", paddingHorizontal: 12, paddingVertical: 10, backgroundColor: C.panelRaised },
  tableRow: { flexDirection: "row", paddingHorizontal: 12, paddingVertical: 11, borderTopColor: C.border, borderTopWidth: 1 },
  tableRowLatest: { backgroundColor: `${C.lime}08` },
  tableCell: { color: C.text, fontSize: 11, flex: 1, fontVariant: ["tabular-nums"] },
  tableHeaderCell: { color: C.muted, fontSize: 8, fontWeight: "900", letterSpacing: 0.8 },
  logCallout: { flexDirection: "row", gap: 9, backgroundColor: `${C.blue}0B`, borderColor: `${C.blue}33`, borderWidth: 1, borderRadius: 12, padding: 12 },
  calloutMark: { color: C.blue, borderColor: C.blue, borderWidth: 1, width: 17, height: 17, textAlign: "center", borderRadius: 999, fontWeight: "900", fontSize: 11 },
  calloutText: { color: C.muted, flex: 1, fontSize: 10, lineHeight: 15 },
  setupIntro: { backgroundColor: C.panel, borderColor: C.border, borderWidth: 1, borderRadius: 16, padding: 15, gap: 7 },
  setupHeadline: { color: C.text, fontSize: 20, lineHeight: 24, fontWeight: "900" },
  setupBody: { color: C.muted, fontSize: 11, lineHeight: 16 },
  adapterList: { gap: 8 },
  wifiPanel: { backgroundColor: C.panel, borderColor: `${C.blue}55`, borderWidth: 1, borderRadius: 14, padding: 13, gap: 9 },
  wifiInput: { backgroundColor: C.panelRaised, borderColor: C.border, borderWidth: 1, borderRadius: 9, color: C.text, paddingHorizontal: 11, paddingVertical: 10, fontSize: 12 },
  adapterCard: { backgroundColor: C.panel, borderColor: C.border, borderWidth: 1, borderRadius: 14, padding: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  adapterCardActive: { borderColor: `${C.lime}65`, backgroundColor: `${C.lime}0D` },
  adapterIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: C.panelRaised },
  adapterIconActive: { backgroundColor: `${C.lime}18` },
  adapterIconText: { color: C.muted, fontSize: 10, fontWeight: "900" },
  adapterIconTextActive: { color: C.lime },
  adapterCopy: { flex: 1 },
  adapterTitle: { color: C.text, fontSize: 13, fontWeight: "800" },
  adapterCaption: { color: C.muted, fontSize: 10, marginTop: 3 },
  radio: { width: 18, height: 18, borderRadius: 999, borderColor: C.border, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioActive: { borderColor: C.lime },
  radioInner: { width: 8, height: 8, borderRadius: 999, backgroundColor: C.lime },
  primaryButton: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: C.lime, borderRadius: 12, paddingHorizontal: 15, paddingVertical: 14, marginTop: 1 },
  primaryButtonText: { color: C.bg, fontSize: 11, fontWeight: "900", letterSpacing: 0.8 },
  primaryButtonArrow: { color: C.bg, fontSize: 22, lineHeight: 18, fontWeight: "300" },
  protocolPanel: { backgroundColor: C.panel, borderColor: C.border, borderWidth: 1, borderRadius: 14, padding: 14, gap: 11 },
  protocolTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  protocolLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopColor: C.border, borderTopWidth: 1, paddingTop: 10 },
  protocolName: { color: C.text, fontSize: 11 },
  protocolState: { color: C.muted, fontSize: 9, fontWeight: "900", letterSpacing: 0.6 },
  setupScan: { backgroundColor: C.panelRaised, borderRadius: 14, padding: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  outlineButton: { borderColor: `${C.lime}65`, borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 9 },
  outlineButtonText: { color: C.lime, fontSize: 9, fontWeight: "900", letterSpacing: 0.7 },
  usbDiscoveryPanel: { backgroundColor: C.panel, borderColor: `${C.lime}42`, borderWidth: 1, borderRadius: 14, padding: 13, gap: 11 },
  usbRefresh: { borderColor: C.border, borderWidth: 1, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 8 },
  usbRefreshText: { color: C.lime, fontSize: 8, fontWeight: "900", letterSpacing: 0.7 },
  usbDeviceRow: { flexDirection: "row", alignItems: "center", gap: 9, borderTopColor: C.border, borderTopWidth: 1, paddingTop: 10 },
  usbDeviceTitle: { color: C.text, fontSize: 11, fontWeight: "800" },
  usbDeviceMeta: { color: C.muted, fontSize: 9, marginTop: 3 },
  usbConnectButton: { borderRadius: 8, backgroundColor: C.lime, paddingHorizontal: 9, paddingVertical: 8 },
  usbConnectButtonText: { color: C.bg, fontSize: 8, fontWeight: "900", letterSpacing: 0.6 },
  usbEmpty: { color: C.muted, fontSize: 10, lineHeight: 15 },
  usbError: { color: C.amber, fontSize: 10, lineHeight: 15 },
  diagnosticsPanel: { backgroundColor: C.panel, borderColor: C.border, borderWidth: 1, borderRadius: 14, padding: 13, gap: 9 },
  diagnosticsHint: { color: C.muted, fontSize: 10, lineHeight: 15 },
  diagnosticsBox: { backgroundColor: "#0A0C0B", borderColor: C.border, borderWidth: 1, borderRadius: 9, padding: 9, maxHeight: 220 },
  diagnosticsText: { color: "#B8C5BA", fontSize: 9, lineHeight: 14, fontVariant: ["tabular-nums"] },
  diagnosticsActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  clearDiagnosticsButton: { paddingHorizontal: 8, paddingVertical: 9 },
  clearDiagnosticsText: { color: C.muted, fontSize: 9, fontWeight: "900", letterSpacing: 0.7 },
  setupDisclaimer: { color: "#66706A", fontSize: 10, lineHeight: 15, paddingBottom: 2 },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "#00000088" },
  modalSheet: { backgroundColor: C.panel, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderColor: C.border, borderWidth: 1, padding: 18, gap: 13 },
  modalHandle: { width: 34, height: 4, borderRadius: 99, backgroundColor: C.border, alignSelf: "center", marginBottom: 1 },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modalTitle: { color: C.text, fontSize: 21, fontWeight: "900", marginTop: 3 },
  modalClose: { color: C.muted, fontSize: 10, fontWeight: "900", letterSpacing: 0.7 },
  modalLabel: { color: C.muted, fontSize: 9, fontWeight: "900", letterSpacing: 1.3, marginTop: 2 },
  modalChoiceRow: { flexDirection: "row", gap: 8 },
  modalChoice: { flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 12, alignItems: "center" },
  modalChoiceActive: { borderColor: `${C.lime}70`, backgroundColor: `${C.lime}12` },
  modalChoiceText: { color: C.muted, fontSize: 10, fontWeight: "900", letterSpacing: 0.8 },
  modalChoiceTextActive: { color: C.lime },
  parameterScroll: { gap: 7 },
  parameterChip: { borderColor: C.border, borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 9, backgroundColor: C.panelRaised },
  parameterChipActive: { borderColor: `${C.lime}70`, backgroundColor: `${C.lime}12` },
  parameterChipText: { color: C.muted, fontSize: 10, fontWeight: "800" },
  parameterChipTextActive: { color: C.lime },
  modalHint: { color: C.muted, fontSize: 10, marginTop: -3 },
  faultDetailCard: { backgroundColor: C.panelRaised, borderColor: C.border, borderWidth: 1, borderRadius: 10, padding: 11, gap: 7 },
  faultCodeLink: { color: C.blue, fontSize: 11, fontWeight: "900", textDecorationLine: "underline" },
  faultDetailText: { color: C.text, fontSize: 11, lineHeight: 16 },
  historyScroll: { maxHeight: 420 },
  historyCard: { backgroundColor: C.panelRaised, borderColor: C.border, borderWidth: 1, borderRadius: 10, padding: 11, gap: 5, marginBottom: 8 },
  historyDate: { color: C.text, fontSize: 12, fontWeight: "900" },
  historyMeta: { color: C.muted, fontSize: 10 },
  historyFault: { color: C.red, fontSize: 11, fontWeight: "800" },
  historyClear: { color: C.lime, fontSize: 11 },
});
