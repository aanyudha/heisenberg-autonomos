import React, { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { AppState, Tone } from "./types.js";
import {
  notifications,
  translateStatus,
  duration,
  readinessChecklist,
  tr,
  localTime,
  clockTime,
} from "./utils.js";
import { Icon, StatusBadge, ConfirmationDialog } from "./ui.js";

export type Route = { section: string; sub: string };

export const NAV = [
  {
    id: "dashboard",
    idLabel: "Dashboard",
    enLabel: "Dashboard",
    icon: "dashboard" as const,
    subs: [{ id: "home", idLabel: "Dashboard", enLabel: "Dashboard" }],
  },
  {
    id: "trading",
    idLabel: "Trading",
    enLabel: "Trading",
    icon: "trading" as const,
    subs: [
      { id: "market", idLabel: "Ringkasan Pasar", enLabel: "Market Overview" },
      {
        id: "autonomous",
        idLabel: "Trading Otomatis",
        enLabel: "Autonomous Trading",
      },
      {
        id: "execution",
        idLabel: "Riwayat Eksekusi",
        enLabel: "Execution History",
      },
      { id: "risk", idLabel: "Pantau Risiko", enLabel: "Risk Monitoring" },
      {
        id: "test",
        idLabel: "Uji Eksekusi Demo",
        enLabel: "Demo Execution Test",
      },
      {
        id: "chart",
        idLabel: "Grafik & Indikator",
        enLabel: "Charts & Indicators",
      },
      { id: "analysis", idLabel: "Analisis Pasar", enLabel: "Market Analysis" },
      { id: "plan", idLabel: "Rencana Trading", enLabel: "Trading Plan" },
      { id: "positions", idLabel: "Posisi Aktif", enLabel: "Open Positions" },
      { id: "pending", idLabel: "Pending Order", enLabel: "Pending Orders" },
      { id: "paper", idLabel: "Simulasi Trading", enLabel: "Paper Trading" },
    ],
  },
  {
    id: "mermaid",
    idLabel: "Mermaid Logic",
    enLabel: "Mermaid Logic",
    icon: "mermaid" as const,
    subs: [
      { id: "overview", idLabel: "Ringkasan", enLabel: "Overview" },
      { id: "data", idLabel: "Data & Indikator", enLabel: "Data & Indicators" },
      { id: "training", idLabel: "Pelatihan", enLabel: "Training" },
      {
        id: "comparison",
        idLabel: "Perbandingan Model",
        enLabel: "Model Comparison",
      },
      {
        id: "evaluation",
        idLabel: "Prediksi & Evaluasi",
        enLabel: "Predictions & Evaluation",
      },
      { id: "history", idLabel: "Riwayat Model", enLabel: "Model History" },
      { id: "memory", idLabel: "Memori", enLabel: "Memory" },
      {
        id: "llm",
        idLabel: "Large Language Mermaid",
        enLabel: "Large Language Mermaid",
      },
    ],
  },
  {
    id: "reports",
    idLabel: "Laporan",
    enLabel: "Reports",
    icon: "reports" as const,
    subs: [
      {
        id: "performance",
        idLabel: "Ringkasan Performa",
        enLabel: "Performance Summary",
      },
      {
        id: "transactions",
        idLabel: "Riwayat Transaksi",
        enLabel: "Transaction History",
      },
      {
        id: "calendar",
        idLabel: "Kalender Profit & Loss",
        enLabel: "Profit & Loss Calendar",
      },
      {
        id: "strategies",
        idLabel: "Statistik Strategi",
        enLabel: "Strategy Statistics",
      },
      {
        id: "journal",
        idLabel: "Jurnal Keputusan",
        enLabel: "Decision Journal",
      },
      { id: "backtesting", idLabel: "Backtesting", enLabel: "Backtesting" },
      {
        id: "activity",
        idLabel: "Aktivitas Sistem",
        enLabel: "System Activity",
      },
      { id: "export", idLabel: "Export Laporan", enLabel: "Export Report" },
    ],
  },
  {
    id: "settings",
    idLabel: "Pengaturan",
    enLabel: "Settings",
    icon: "settings" as const,
    subs: [
      {
        id: "account",
        idLabel: "Akun & Keamanan",
        enLabel: "Account & Security",
      },
      {
        id: "mt5",
        idLabel: "Koneksi MetaTrader 5",
        enLabel: "MetaTrader 5 Connection",
      },
      {
        id: "costs",
        idLabel: "Broker & Biaya Transaksi",
        enLabel: "Broker & Transaction Costs",
      },
      { id: "risk", idLabel: "Risiko & Modal", enLabel: "Risk & Capital" },
      {
        id: "strategy",
        idLabel: "Parameter Strategi",
        enLabel: "Strategy Parameters",
      },
      {
        id: "mermaid",
        idLabel: "Konfigurasi Mermaid",
        enLabel: "Mermaid Configuration",
      },
      { id: "notifications", idLabel: "Notifikasi", enLabel: "Notifications" },
      {
        id: "desktop",
        idLabel: "Otomatisasi Desktop",
        enLabel: "Desktop Automation",
      },
      {
        id: "appearance",
        idLabel: "Tampilan & Bahasa",
        enLabel: "Appearance & Language",
      },
      {
        id: "backup",
        idLabel: "Backup & Restore",
        enLabel: "Backup & Restore",
      },
      {
        id: "diagnostics",
        idLabel: "Sistem & Diagnostik",
        enLabel: "System & Diagnostics",
      },
      {
        id: "advanced",
        idLabel: "Pengaturan Lanjutan",
        enLabel: "Advanced Settings",
      },
    ],
  },
];

// The account type MT5 reports: DEMO or REAL. Auto trading runs only on the
// pinned demo account, so a real account is shown as locked.
function accountLabel(state: AppState, en: boolean) {
  const k = state.autonomy?.accountKind;
  if (k === "real") return tr(en, "REAL · auto terkunci", "REAL · auto locked");
  if (k === "other")
    return tr(en, "Akun lain · terkunci", "Other account · locked");
  if (k === "demo") return "DEMO";
  return state.mode;
}

export function parseRoute(hash: string): Route {
  const clean = hash.replace(/^#\/?/, "");
  const [section, sub] = clean.split("/");
  const nav = NAV.find((n) => n.id === section) ?? NAV[0];
  const subId = nav.subs.some((s) => s.id === sub) ? sub : nav.subs[0].id;
  return { section: nav.id, sub: subId };
}

export function routeHref(section: string, sub: string) {
  return "#/" + section + "/" + sub;
}

export function navLabels(en: boolean) {
  return NAV.map((n) => ({
    id: n.id,
    label: en ? n.enLabel : n.idLabel,
    shortLabel:
      n.id === "mermaid"
        ? "Mermaid Logic"
        : n.id === "settings"
          ? en
            ? "Settings"
            : "Pengaturan"
          : n.id === "reports"
            ? en
              ? "Reports"
              : "Laporan"
            : en
              ? n.enLabel
              : n.idLabel,
    fullLabel: en ? n.enLabel : n.idLabel,
    icon: n.icon,
    subs: n.subs.map((s) => ({
      id: s.id,
      label: en ? s.enLabel : s.idLabel,
    })),
  }));
}

export function sectionTitle(route: Route, en: boolean) {
  const nav = NAV.find((n) => n.id === route.section) ?? NAV[0];
  const sub = nav.subs.find((s) => s.id === route.sub) ?? nav.subs[0];
  return {
    section: en ? nav.enLabel : nav.idLabel,
    sub: en ? sub.enLabel : sub.idLabel,
  };
}

function Brand() {
  return (
    <a
      className="brand"
      href="#/dashboard/home"
      aria-label="Heisenberg Autonomos"
    >
      <b>H</b>
      <span>Heisenberg Autonomos</span>
    </a>
  );
}

export function Sidebar({
  route,
  en,
  open,
  onNavigate,
}: {
  route: Route;
  en: boolean;
  open: boolean;
  onNavigate: (section: string, sub: string) => void;
}) {
  const labels = navLabels(en);
  const [expanded, setExpanded] = useState<string | null>(route.section);
  useEffect(() => setExpanded(route.section), [route.section]);
  return (
    <aside
      className={"sidebar" + (open ? " open" : "")}
      aria-label={tr(en, "Navigasi utama", "Primary navigation")}
    >
      <nav>
        {labels.map((n) => {
          const active = route.section === n.id;
          const isOpen = expanded === n.id;
          return (
            <div key={n.id} className={"nav-group" + (active ? " active" : "")}>
              <button
                type="button"
                className={"nav-item" + (active ? " selected" : "")}
                aria-expanded={n.id === "dashboard" ? undefined : isOpen}
                onClick={() => {
                  if (n.id === "dashboard") onNavigate("dashboard", "home");
                  else if (active) setExpanded(isOpen ? null : n.id);
                  else {
                    setExpanded(n.id);
                    onNavigate(n.id, n.subs[0].id);
                  }
                }}
              >
                <Icon name={n.icon} />
                <span>{n.label}</span>
                {n.subs.length > 1 && (
                  <span className={"chevron" + (isOpen ? " open" : "")}>
                    <Icon name="chevron" size={14} />
                  </span>
                )}
              </button>
              {active && n.subs.length > 1 && isOpen && (
                <div className="subnav">
                  {n.subs.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={route.sub === s.id ? "selected" : ""}
                      aria-current={route.sub === s.id ? "page" : undefined}
                      onClick={() => onNavigate(n.id, s.id)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      <div className="sidebar-foot">
        <span className="muted small">
          {tr(en, "Mode lokal · 127.0.0.1", "Local mode · 127.0.0.1")}
        </span>
        <span className="muted small">
          {tr(
            en,
            "Mermaid Logic · Bayangan · Tanpa order",
            "Mermaid Logic · Shadow · No orders",
          )}
        </span>
      </div>
    </aside>
  );
}

export function MobileNavigation({
  route,
  en,
  onNavigate,
}: {
  route: Route;
  en: boolean;
  onNavigate: (section: string, sub: string) => void;
}) {
  const labels = navLabels(en);
  return (
    <nav
      className="mobile-nav"
      aria-label={tr(en, "Navigasi bawah", "Bottom navigation")}
    >
      {labels.map((n) => {
        const active = route.section === n.id;
        return (
          <button
            key={n.id}
            type="button"
            className={active ? "selected" : ""}
            aria-label={n.fullLabel}
            aria-current={active ? "page" : undefined}
            onClick={() => onNavigate(n.id, n.subs[0].id)}
          >
            <Icon name={n.icon} size={20} />
            <span>{n.shortLabel}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function SafetyControls({
  state,
  en,
  act,
}: {
  state: AppState;
  en: boolean;
  act: (action: string, value?: string) => Promise<void>;
}) {
  const [confirmStop, setConfirmStop] = useState(false);
  const c = state.control;
  const effect =
    c === "stopped"
      ? tr(
          en,
          "Semua operasi berhenti. Tidak ada eksekusi otomatis.",
          "All operations stopped. No automatic execution.",
        )
      : c === "paused"
        ? tr(
            en,
            "Entri baru dijeda. Pemantauan tetap berjalan.",
            "New entries paused. Monitoring continues.",
          )
        : tr(
            en,
            "Operasi berjalan sesuai batas mode.",
            "Operations run within the mode limits.",
          );
  return (
    <div className="safety">
      <span className="sr-only" role="status">
        {state.mode} / {c}
      </span>
      <span className="safety-effect muted small">{effect}</span>
      <div className="safety-buttons">
        {c === "stopped" ? (
          <button type="button" onClick={() => void act("reset")}>
            {tr(en, "Reset → jeda", "Reset → pause")}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void act(c === "running" ? "pause" : "resume")}
          >
            <Icon name={c === "running" ? "pause" : "play"} size={15} />
            {c === "running"
              ? tr(en, "Jeda", "Pause")
              : tr(en, "Lanjut", "Resume")}
          </button>
        )}
        <button
          type="button"
          className="stop"
          onClick={() => setConfirmStop(true)}
        >
          <Icon name="stop" size={15} />
          {tr(en, "Darurat", "Emergency stop")}
        </button>
      </div>
      <ConfirmationDialog
        open={confirmStop}
        title={tr(en, "Aktifkan Emergency Stop?", "Activate Emergency Stop?")}
        confirmLabel={tr(
          en,
          "Aktifkan Emergency Stop",
          "Activate Emergency Stop",
        )}
        cancelLabel={tr(en, "Batal", "Cancel")}
        onCancel={() => setConfirmStop(false)}
        onConfirm={() => {
          setConfirmStop(false);
          void act("stop");
        }}
      >
        <p>
          {tr(
            en,
            "Semua operasi dan pekerjaan otomatis dihentikan. Sistem tidak akan melanjutkan trading secara otomatis. Pemilik harus mengatur ulang ke jeda lalu melanjutkan secara manual.",
            "All operations and automatic jobs stop. Trading never resumes automatically. The owner must reset to pause and then resume manually.",
          )}
        </p>
      </ConfirmationDialog>
    </div>
  );
}

export function NotificationCenter({
  state,
  en,
  act,
  onNavigate,
}: {
  state: AppState;
  en: boolean;
  act: (action: string, value?: string) => Promise<void>;
  onNavigate: (section: string, sub: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [filter, choose] = useState("all");
  const all = notifications(
    state.events,
    state.ack,
    en,
    state.reliability?.rows,
  );
  const list = all.filter(
    (n) =>
      filter === "all" ||
      (filter === "active"
        ? n.active
        : filter === "unread"
          ? !n.read
          : n.status === "RESOLVED"),
  );
  const unread = all.filter((n) => !n.read).length;
  const groups: { tone: Tone; label: string; items: typeof list }[] = [
    {
      tone: "danger",
      label: tr(en, "Kritis", "Critical"),
      items: list.filter((n) => n.severity === "danger"),
    },
    {
      tone: "warning",
      label: tr(en, "Peringatan", "Warning"),
      items: list.filter((n) => n.severity === "warning"),
    },
    {
      tone: "info",
      label: tr(en, "Informasi", "Information"),
      items: list.filter((n) => n.severity === "info"),
    },
    {
      tone: "success",
      label: tr(en, "Berhasil", "Success"),
      items: list.filter((n) => n.severity === "success"),
    },
  ];
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className="notif" ref={ref}>
      <button
        type="button"
        className="icon-button"
        aria-label={
          tr(en, "Pusat notifikasi", "Notification center") +
          (unread
            ? " · " + unread + " " + tr(en, "belum dibaca", "unread")
            : "")
        }
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="bell" />
        {unread > 0 && (
          <span className="notif-count">{unread > 99 ? "99+" : unread}</span>
        )}
      </button>
      {open && (
        <div
          className="notif-panel"
          role="dialog"
          aria-label={tr(en, "Pusat notifikasi", "Notification center")}
        >
          <div className="notif-head">
            <h2>{tr(en, "Notifikasi", "Notifications")}</h2>
            <button
              type="button"
              disabled={!all.some((n) => !n.read)}
              onClick={() => void act("ack")}
            >
              {tr(en, "Tandai dibaca", "Mark as read")}
            </button>
          </div>
          <p className="muted small">
            {tr(
              en,
              "Menandai notifikasi tidak menghapus kegagalan atau blokir risiko yang masih aktif.",
              "Marking notifications never clears an active failure or risk block.",
            )}
          </p>
          <div className="incident-tabs">
            {["active", "unread", "resolved", "all"].map((key, i) => (
              <button
                key={key}
                aria-pressed={key === filter}
                onClick={() => choose(key)}
              >
                {
                  (en
                    ? ["Active", "Unread", "Resolved", "All"]
                    : ["Aktif", "Belum dibaca", "Pulih", "Semua"])[i]
                }
              </button>
            ))}
          </div>
          <div className="notif-list">
            {list.length === 0 && (
              <p className="muted">
                {tr(
                  en,
                  "Tidak ada notifikasi dalam filter ini.",
                  "No notifications in this filter.",
                )}
              </p>
            )}
            {groups.map(
              (g) =>
                g.items.length > 0 && (
                  <div key={g.tone} className="notif-group">
                    <h3>
                      <StatusBadge tone={g.tone}>{g.label}</StatusBadge>
                    </h3>
                    {g.items.map((n) => (
                      <article
                        key={n.id}
                        className={
                          "notif-item" + (n.read && !n.active ? " read" : "")
                        }
                      >
                        <div className="notif-meta">
                          <span>{n.module}</span>
                          <time dateTime={new Date(n.at).toISOString()}>
                            {localTime(n.at)}
                          </time>
                        </div>
                        <strong>
                          {translateStatus(n.status, en)}
                          {!n.recoveryOnly && " · ×" + n.count} ·{" "}
                          {n.read
                            ? tr(en, "Dibaca", "Acknowledged")
                            : tr(en, "Belum dibaca", "Unread")}
                        </strong>
                        <p>{n.text}</p>
                        {n.status === "RESOLVED" && (
                          <p>
                            {tr(
                              en,
                              "Pemulihan terverifikasi.",
                              "Verified recovery.",
                            )}
                          </p>
                        )}
                        {n.impact && <p>{n.impact}</p>}
                        <small>
                          {n.recoveryOnly ? (
                            tr(
                              en,
                              "Detail kejadian tidak tersedia",
                              "Occurrence details unavailable",
                            )
                          ) : (
                            <>
                              {tr(en, "Pertama", "First")} {localTime(n.first)}{" "}
                              · {tr(en, "Terakhir", "Last")} {localTime(n.last)}
                              {(n.active || n.recovered) &&
                                " · " +
                                  duration(
                                    (n.recovered ?? Date.now()) - n.first,
                                  )}
                            </>
                          )}
                          {n.recovered &&
                            " · " +
                              tr(en, "Pulih", "Recovered") +
                              " " +
                              localTime(n.recovered)}
                        </small>
                        <p className="muted small">
                          {tr(en, "Tindakan: ", "Action: ")}
                          {n.action}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            const [, sec, sub] = n.link
                              .replace("#", "")
                              .split("/");
                            if (sec) onNavigate(sec, sub || "");
                          }}
                        >
                          {tr(en, "Buka modul", "Open module")}
                        </button>
                      </article>
                    ))}
                  </div>
                ),
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function OnboardingChecklist({
  state,
  en,
  onClose,
  onNavigate,
  compact = false,
}: {
  state: AppState;
  en: boolean;
  onClose?: () => void;
  onNavigate: (section: string, sub: string) => void;
  compact?: boolean;
}) {
  const items = readinessChecklist(state, en);
  const done = items.filter((i) => i.ok).length;
  const next = items.find((i) => !i.ok);
  const routeFor = (key: string) => {
    if (["mt5", "demo"].includes(key)) return ["settings", "mt5"];
    if (
      [
        "history",
        "sync",
        "warmup",
        "h1",
        "samples",
        "classes",
        "quality",
      ].includes(key)
    )
      return ["mermaid", "data"];
    if (["trained"].includes(key)) return ["mermaid", "training"];
    if (["validation"].includes(key)) return ["mermaid", "comparison"];
    if (["owner", "shadow"].includes(key)) return ["mermaid", "history"];
    return ["dashboard", "home"];
  };
  return (
    <section className={"panel onboarding" + (compact ? " compact" : "")}>
      <div className="panel-head">
        <div>
          <h2>{tr(en, "Panduan awal", "Getting started")}</h2>
          <p className="muted small">
            {tr(
              en,
              "Langkah selesai hanya bila ada bukti nyata. ",
              "Steps complete only with verified evidence. ",
            )}
            {done} / {items.length}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(en, "Tutup panduan", "Dismiss guide")}
          >
            {tr(en, "Tutup", "Dismiss")}
          </button>
        )}
      </div>
      <div className="progress" aria-hidden="true">
        <i
          className="progress-fill tone-success"
          style={{ width: (done / items.length) * 100 + "%" }}
        />
      </div>
      {!compact && (
        <ol className="checklist">
          {items.map((item) => (
            <li key={item.key} className={item.ok ? "ok" : ""}>
              <span className="check-mark" aria-hidden="true">
                {item.ok ? <Icon name="check" size={14} /> : "·"}
              </span>
              <span className="check-body">
                <strong>{item.label}</strong>
                <small>{item.detail}</small>
              </span>
              <StatusBadge tone={item.ok ? "success" : "warning"}>
                {item.ok
                  ? tr(en, "Selesai", "Complete")
                  : tr(en, "Belum", "Pending")}
              </StatusBadge>
            </li>
          ))}
        </ol>
      )}
      {next && (
        <div className="onboarding-next">
          <span>
            {tr(en, "Langkah berikutnya: ", "Next step: ")}
            <strong>{next.label}</strong>
          </span>
          <button
            type="button"
            onClick={() => {
              const [sec, sub] = routeFor(next.key);
              onNavigate(sec, sub);
            }}
          >
            {tr(en, "Buka langkah", "Open step")}
          </button>
        </div>
      )}
    </section>
  );
}

export function GlobalHeader({
  state,
  route,
  en,
  online,
  simple,
  onSimple,
  onLanguage,
  onMenu,
  onNavigate,
  act,
  onLogout,
  onReopenGuide,
}: {
  state: AppState;
  route: Route;
  en: boolean;
  online: boolean;
  simple: boolean;
  onSimple: (v: boolean) => void;
  onLanguage: (v: boolean) => void;
  onMenu: () => void;
  onNavigate: (section: string, sub: string) => void;
  act: (action: string, value?: string) => Promise<void>;
  onLogout: () => void;
  onReopenGuide: () => void;
}) {
  const [profile, setProfile] = useState(false);
  const { section, sub } = sectionTitle(route, en);
  const h = state.mt5Health;
  const brokerOk = h
    ? h.components.brokerAuthentication.state === "ok"
    : !!state.brokerConnected;
  const terminalOk = h
    ? h.components.terminalConnectivity.state === "ok"
    : !!state.terminalAvailable;
  const tickOk = h ? h.components.tickFreshness.state === "ok" : brokerOk;
  const clockWrong =
    h?.components.clockSynchronization.state === "failed" &&
    h.components.clockSynchronization.reason === "CLOCK_DRIFT";
  const healthy = online && brokerOk && terminalOk && tickOk && !clockWrong;
  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="icon-button menu-button"
          aria-label={tr(en, "Alihkan navigasi", "Toggle navigation")}
          onClick={onMenu}
        >
          <Icon name="menu" />
        </button>
        <span
          className="mobile-mode"
          data-account={state.autonomy?.accountKind ?? undefined}
          title={tr(en, "Mode aplikasi: ", "App mode: ") + state.mode}
        >
          {accountLabel(state, en)}
        </span>
        <div className="hide-mobile">
          <Brand />
        </div>
        <nav
          className="breadcrumb"
          aria-label={tr(en, "Lokasi halaman", "Page location")}
        >
          <a href={routeHref("dashboard", "home")}>Dashboard</a>
          {route.section !== "dashboard" && (
            <>
              <span aria-hidden="true">/</span>
              <button
                type="button"
                onClick={() => onNavigate(route.section, route.sub)}
              >
                {section}
              </button>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{sub}</span>
            </>
          )}
        </nav>
      </div>
      <div className="topbar-right">
        <div className="conn-status" aria-live="polite">
          <span
            className={"dot " + (online ? "tone-success" : "tone-danger")}
            aria-hidden="true"
          />
          <span className="hide-mobile">{online ? "● WS" : "○ WS"}</span>
          <span
            className={"dot " + (healthy ? "tone-success" : "tone-neutral")}
            aria-hidden="true"
          />
          <span className="hide-mobile">MT5 {healthy ? "●" : "○"}</span>
          <StatusBadge tone={healthy ? "success" : "warning"}>
            {healthy
              ? tr(en, "Terhubung", "Connected")
              : online
                ? clockWrong
                  ? tr(en, "Jam laptop tidak cocok", "Computer clock mismatch")
                  : !brokerOk && state.brokerConnected === false
                    ? tr(en, "Broker terputus", "Broker disconnected")
                    : brokerOk && !terminalOk
                      ? tr(
                          en,
                          "Terminal tidak tersedia",
                          "Terminal unavailable",
                        )
                      : brokerOk && !tickOk
                        ? tr(en, "Tick tidak terkini", "Tick not current")
                        : tr(en, "Menunggu MT5", "Waiting for MT5")
                : tr(en, "Layanan lokal putus", "Local service offline")}
          </StatusBadge>
        </div>
        <span className="phone-link">
          {!online
            ? tr(en, "Lokal terputus", "Local offline")
            : healthy
              ? "MT5 • " + tr(en, "Aktif", "Online")
              : clockWrong
                ? "MT5 • " + tr(en, "Cek jam", "Check clock")
                : !brokerOk && state.brokerConnected === false
                  ? "MT5 • " + tr(en, "Terputus", "Offline")
                  : brokerOk
                    ? "MT5 • " + tr(en, "Sebagian", "Partial")
                    : "MT5 • —"}
        </span>
        <SafetyControls state={state} en={en} act={act} />
        <button
          type="button"
          className="mode-toggle"
          aria-pressed={!simple}
          onClick={() => onSimple(!simple)}
          title={tr(
            en,
            "Ubah tampilan Sederhana / Lanjutan",
            "Switch Simple / Advanced view",
          )}
        >
          {simple
            ? tr(en, "Sederhana", "Simple")
            : tr(en, "Lanjutan", "Advanced")}
        </button>
        <button
          type="button"
          className="lang-button"
          onClick={() => onLanguage(!en)}
          aria-label={tr(
            en,
            "Ganti bahasa ke Inggris",
            "Switch language to Indonesian",
          )}
        >
          {en ? "ID" : "EN"}
        </button>
        <NotificationCenter
          state={state}
          en={en}
          act={act}
          onNavigate={onNavigate}
        />
        <div className="profile-menu">
          <button
            type="button"
            className="icon-button"
            aria-label={tr(en, "Menu akun pemilik", "Owner profile menu")}
            aria-expanded={profile}
            onClick={() => setProfile((v) => !v)}
          >
            <Icon name="user" />
          </button>
          {profile && (
            <div className="profile-panel" role="menu">
              <strong>{tr(en, "Pemilik lokal", "Local owner")}</strong>
              <span className="muted small">
                {tr(en, "Sesi aman · 127.0.0.1", "Secure session · 127.0.0.1")}
              </span>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfile(false);
                  onNavigate("settings", "account");
                }}
              >
                {tr(en, "Akun & Keamanan", "Account & Security")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfile(false);
                  onReopenGuide();
                  onNavigate("dashboard", "home");
                }}
              >
                {tr(en, "Buka panduan awal", "Open getting started")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfile(false);
                  onLogout();
                }}
              >
                <Icon name="logout" size={15} /> {tr(en, "Keluar", "Sign out")}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export function AppLayout({
  state,
  route,
  en,
  online,
  simple,
  sidebarOpen,
  onSidebar,
  onSimple,
  onLanguage,
  onNavigate,
  act,
  onLogout,
  onReopenGuide,
  children,
}: {
  state: AppState;
  route: Route;
  en: boolean;
  online: boolean;
  simple: boolean;
  sidebarOpen: boolean;
  onSidebar: (v: boolean) => void;
  onSimple: (v: boolean) => void;
  onLanguage: (v: boolean) => void;
  onNavigate: (section: string, sub: string) => void;
  act: (action: string, value?: string) => Promise<void>;
  onLogout: () => void;
  onReopenGuide: () => void;
  children: ReactNode;
}) {
  const [collapsed, collapse] = useState(localStorage["ha.collapsed"] === "1");
  const tabs = navLabels(en).find((n) => n.id === route.section)!.subs;
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSidebar(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onSidebar]);
  return (
    <div className={"app-shell" + (collapsed ? " collapsed" : "")}>
      <GlobalHeader
        state={state}
        route={route}
        en={en}
        online={online}
        simple={simple}
        onSimple={onSimple}
        onLanguage={onLanguage}
        onMenu={() => {
          if (matchMedia("(max-width: 900px)").matches) onSidebar(!sidebarOpen);
          else {
            localStorage["ha.collapsed"] = collapsed ? "0" : "1";
            collapse(!collapsed);
          }
        }}
        onNavigate={onNavigate}
        act={act}
        onLogout={onLogout}
        onReopenGuide={onReopenGuide}
      />
      <div className="app-body">
        <Sidebar
          route={route}
          en={en}
          open={sidebarOpen}
          onNavigate={(s, b) => {
            onSidebar(false);
            onNavigate(s, b);
          }}
        />
        {sidebarOpen && (
          <button
            type="button"
            className="sidebar-backdrop"
            aria-label={tr(en, "Tutup menu", "Close menu")}
            onClick={() => onSidebar(false)}
          />
        )}
        <main className="content" id="main-content">
          {tabs.length > 1 && (
            <nav className="section-tabs">
              {tabs.map((tab) => (
                <button
                  type="button"
                  key={tab.id}
                  aria-current={tab.id === route.sub ? "page" : undefined}
                  onClick={() => onNavigate(route.section, tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          )}
          {children}
        </main>
      </div>
      <MobileNavigation route={route} en={en} onNavigate={onNavigate} />
      <span className="sr-only" aria-live="polite">
        {clockTime(Date.now())}
      </span>
    </div>
  );
}

export function eventTone(tone: Tone) {
  return "tone-" + tone;
}
