import { label } from "../src/messages.js";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { MermaidLogo } from "./MermaidLogo.js";
import type { AppState, MemoryRow } from "./types.js";
import { AppLayout, parseRoute, routeHref, type Route } from "./layout.js";
import { DashboardPage } from "./pages/Dashboard.js";
import { TradingPage } from "./pages/Trading.js";
import { MermaidLogicPage } from "./pages/MermaidLogic.js";
import { ReportsPage } from "./pages/Reports.js";
import { SettingsPage } from "./pages/Settings.js";
import { streamTransition, savedStream } from "./stream.js";
import { friendlyError, tr, localTime, describeEvent } from "./utils.js";
import { useSymbol } from "./status.js";
import { MermaidCard } from "./Mermaid.js";
import { TechnicalDetails } from "./ui.js";

async function api(path: string, body?: unknown) {
  const r = await fetch(
    "/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

function Login({
  en,
  setup,
  error,
  onLanguage,
  onLogin,
}: {
  en: boolean;
  setup: boolean;
  error: string;
  onLanguage: (v: boolean) => void;
  onLogin: (password: string, code: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <main className="login">
      <div className="login-brand">
        <b>H</b>
        <span>Heisenberg Autonomos</span>
      </div>
      <p className="login-tagline">
        {tr(
          en,
          "Pikirkan, analisis, jalankan, lindungi, pelajari.",
          "Think, Analyze, Execute, Protect, Learn.",
        )}
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setBusy(true);
          await onLogin(
            String(f.get("password") ?? ""),
            String(f.get("code") ?? "").trim(),
          );
          setBusy(false);
        }}
      >
        <h1>
          {setup
            ? tr(en, "Buat akun pemilik", "Create owner account")
            : tr(en, "Masuk", "Sign in")}
        </h1>
        <p className="muted small">
          {tr(
            en,
            "Dasbor lokal. Tidak terbuka ke internet publik.",
            "Local dashboard. Never exposed to the public internet.",
          )}
        </p>
        {setup && (
          <label>
            data/setup.token
            <input name="code" autoComplete="off" required />
          </label>
        )}
        <label>
          {tr(
            en,
            "Kata sandi · minimal 14 karakter",
            "Password · minimum 14 characters",
          )}
          <input
            type="password"
            minLength={14}
            maxLength={160}
            required
            name="password"
            autoComplete="current-password"
          />
        </label>
        {error && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {tr(en, "Lanjutkan", "Continue")}
        </button>
      </form>
      <div className="login-mermaid">
        <MermaidLogo size={44} />
        <span>
          Supported by <b>Mermaid</b> · Created by Heisenberg
        </span>
      </div>
      <button
        type="button"
        className="lang-button login-lang"
        onClick={() => onLanguage(!en)}
      >
        {en ? "ID" : "EN"}
      </button>
    </main>
  );
}

export default function App() {
  const [en, setEn] = useState(
    typeof localStorage !== "undefined" && localStorage.lang === "en",
  );
  const [simple, setSimpleState] = useState(
    typeof localStorage === "undefined" || localStorage["ha.simple"] !== "0",
  );
  const [guideDismissed, setGuideDismissed] = useState(
    typeof localStorage !== "undefined" &&
      localStorage["ha.guide"] === "dismissed",
  );
  const [snapshot, setState] = useState<AppState | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [setup, setSetup] = useState(false);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(false);
  const [stream, setStream] = useState(savedStream);
  useEffect(() => {
    if (stream) sessionStorage.setItem("ha.stream", JSON.stringify(stream));
  }, [stream]);
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [memory, setMemory] = useState<MemoryRow[]>([]);
  const [shot, setShot] = useState<{ image: string; at: number }>();
  useEffect(() => {
    setShot(undefined);
    window.scrollTo(0, 0);
  }, [route]);
  const routeRef = useRef(route);
  routeRef.current = route;

  const t = (id: string, eng: string) => tr(en, id, eng);

  const setLanguage = useCallback((value: boolean) => {
    localStorage.lang = value ? "en" : "id";
    setEn(value);
  }, []);
  const setSimple = useCallback((value: boolean) => {
    localStorage["ha.simple"] = value ? "1" : "0";
    setSimpleState(value);
  }, []);

  const streamMs = useRef<number | undefined>(undefined);
  const issued = useRef(0),
    applied = useRef(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!snapshot?.feed?.last) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [!!snapshot?.feed?.last]);
  const load = useCallback(async () => {
    const id = ++issued.current,
      start = performance.now();
    try {
      const next = (await api("api/state")) as AppState;
      if (id <= applied.current) return false;
      applied.current = id;
      useSymbol(next.symbol);
      setState({
        ...next,
        streamMs: streamMs.current,
        stateMs: performance.now() - start,
      });
      setError("");
      return true;
    } catch (err) {
      if (id <= applied.current) return false;
      applied.current = id;
      if (err instanceof Error && err.message === "401") {
        setState(undefined);
        try {
          setSetup(((await api("setup")) as { needed: boolean }).needed);
        } catch {
          setSetup(false);
        }
      } else {
        setError("STATE_DELAY");
      }
    }
    return false;
  }, []);

  useEffect(() => {
    void load().finally(() => setLoading(false));
  }, [load]);
  useEffect(() => {
    document.documentElement.lang = en ? "en" : "id";
  }, [en]);

  useEffect(() => {
    const onHash = () => setRoute(parseRoute(location.hash));
    window.addEventListener("hashchange", onHash);
    if (!location.hash) location.hash = routeHref("dashboard", "home");
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const auth = !!snapshot;
  const sample = snapshot?.feed?.last;
  const timestamp = Math.max(now, Date.now());
  const recent =
    online &&
    sample &&
    timestamp >= sample.at &&
    timestamp - sample.at <= 10000 &&
    snapshot?.control !== "stopped";
  const expired =
    sample &&
    (!recent ||
      (sample.tickAt !== undefined && timestamp - sample.tickAt > 10000) ||
      (sample.heartbeatAt !== undefined &&
        timestamp - sample.heartbeatAt > 12000));
  const health = snapshot?.mt5Health;
  const brokerState = health?.components.brokerAuthentication.state;
  const terminalState = health?.components.terminalConnectivity.state;
  const state = snapshot && {
    brokerConnected:
      brokerState && brokerState !== "unknown"
        ? brokerState === "ok"
        : recent
          ? sample.broker
          : null,
    terminalAvailable:
      terminalState && terminalState !== "unknown"
        ? terminalState === "ok"
        : recent
          ? sample.terminal
          : null,
    ...snapshot,
    offline: !online,
    ...(!online || expired ? { connected: false, demo: null } : {}),
    reliability: {
      attempts: undefined,
      ...snapshot.reliability,
      rows: [
        ...(snapshot.reliability?.rows ?? []),
        ...(stream ? [stream] : []),
      ],
    },
  };
  useEffect(() => {
    if (!auth) return;
    let done = false;
    let ws: WebSocket | undefined;
    let timer = 0;
    let pending: number | undefined;
    function connect() {
      ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/api/ws",
      );
      const current = ws;
      ws.onmessage = (event) => {
        if (done || ws !== current) return;
        const sent = Number(String(event.data).split(" ")[1]);
        streamMs.current =
          Number.isSafeInteger(sent) && Date.now() >= sent
            ? Date.now() - sent
            : undefined;
        if (pending === undefined)
          pending = window.setTimeout(() => {
            pending = undefined;
            void load().then((ok) => {
              if (
                !done &&
                ws === current &&
                current.readyState === WebSocket.OPEN &&
                ok
              ) {
                setOnline(true);
                setStream((prior) => streamTransition(prior, true, Date.now()));
              }
            });
          }, 250);
      };
      ws.onerror = () => setOnline(false);
      ws.onclose = (event) => {
        if (done || ws !== current) return;
        applied.current = issued.current;
        setOnline(false);
        clearTimeout(pending);
        pending = undefined;
        if (event.code === 1008) {
          setState(undefined);
          return;
        }
        setStream((prior) => streamTransition(prior, false, Date.now()));
        void load();
        if (!done) timer = window.setTimeout(connect, 3000);
      };
    }
    connect();
    return () => {
      done = true;
      clearTimeout(timer);
      clearTimeout(pending);
      ws?.close();
    };
  }, [auth, load]);

  const search = useCallback(
    async (q = "") => {
      try {
        const r = await fetch("api/memory?q=" + encodeURIComponent(q));
        if (!r.ok) throw Error();
        setMemory((await r.json()) as MemoryRow[]);
      } catch {
        setMemory([]);
        setError("MEMORY_LOAD");
      }
    },
    [en],
  );

  useEffect(() => {
    if (auth && route.section === "mermaid" && route.sub === "memory")
      void search();
  }, [auth, route.section, route.sub, search]);

  const navigate = useCallback((section: string, sub: string) => {
    const target = routeHref(section, sub || "home");
    if (location.hash !== target) location.hash = target;
    else setRoute(parseRoute(target));
    setError("");
    window.scrollTo({ top: 0 });
  }, []);

  const act = useCallback(
    async (action: string, value = "") => {
      setError("");
      try {
        const result = await api("api/action", { action, value });
        if (action === "ack")
          setStream((prior) =>
            prior ? { ...prior, acknowledged: Date.now() } : prior,
          );
        if (result.image) setShot(result);
        if (
          ["history", "manual", "disable", "delete", "preference"].includes(
            action,
          )
        ) {
          if (
            routeRef.current.section === "mermaid" &&
            routeRef.current.sub === "memory"
          )
            await search();
        }
        await load();
      } catch {
        setError("REQUEST_FAILED");
      }
    },
    [load, search, en],
  );

  const logout = useCallback(async () => {
    try {
      await api("api/logout", {});
    } catch {
      setError("SIGN_OUT");
      return;
    }
    sessionStorage.removeItem("ha.stream");
    location.reload();
  }, [en]);

  const login = useCallback(
    async (password: string, code: string) => {
      try {
        await api("login", { password, code });
        setError("");
        await load();
      } catch {
        setError("SIGN_IN");
      }
    },
    [load, en],
  );

  const displayError = error ? label(error, en) : "";
  if (loading) return <main role="status">{t("Memuat…", "Loading…")}</main>;
  if (!state)
    return (
      <Login
        en={en}
        setup={setup}
        error={displayError}
        onLanguage={setLanguage}
        onLogin={login}
      />
    );

  const reopenGuide = () => {
    localStorage.removeItem("ha.guide");
    setGuideDismissed(false);
  };

  return (
    <AppLayout
      state={state}
      route={route}
      en={en}
      online={online}
      simple={simple}
      sidebarOpen={sidebarOpen}
      onSidebar={setSidebarOpen}
      onSimple={setSimple}
      onLanguage={setLanguage}
      onNavigate={navigate}
      act={act}
      onLogout={logout}
      onReopenGuide={reopenGuide}
    >
      {error && (
        <div className="banner banner-danger" role="alert">
          <div>
            <strong>{displayError}</strong>
          </div>
          <button type="button" onClick={() => setError("")}>
            {t("Tutup", "Dismiss")}
          </button>
        </div>
      )}
      {!online && (
        <div role="status" className="banner banner-warning">
          {t(
            "Koneksi lokal terputus. Menampilkan data tersimpan.",
            "Local stream disconnected. Showing saved data.",
          )}
        </div>
      )}
      {state.workspace.failure && state.control !== "stopped" && (
        <div className="banner banner-danger" role="alert">
          <div>
            <strong>
              {friendlyError(state.workspace.failure.reason, en).what}
            </strong>
            <p>
              {friendlyError(state.workspace.failure.reason, en).impact}{" "}
              {friendlyError(state.workspace.failure.reason, en).next}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("settings", "diagnostics")}
          >
            {t("Diagnostik", "Diagnostics")}
          </button>
        </div>
      )}
      {route.section === "dashboard" && (
        <DashboardPage
          act={act}
          state={state}
          en={en}
          simple={simple}
          onNavigate={navigate}
          guideOpen={!guideDismissed}
          onCloseGuide={() => {
            localStorage["ha.guide"] = "dismissed";
            setGuideDismissed(true);
          }}
          onOpenGuide={reopenGuide}
        />
      )}
      {route.section === "trading" && route.sub === "chart" && (
        <>
          <MermaidCard
            s={state.mermaid}
            en={en}
            observed={state.observedMermaid}
            open={async () => {
              try {
                if (state.mermaid.source !== "observed") {
                  await api("api/mermaid/control", {
                    action: "source",
                    source: "observed",
                    request: crypto.randomUUID(),
                  });
                  await load();
                }
                navigate("mermaid", "evaluation");
              } catch {
                setError("OBSERVED_UNAVAILABLE");
              }
            }}
          />
          {!simple && state.demo && (
            <TechnicalDetails en={en} label="MT5 · Demo" data={state.demo} />
          )}
        </>
      )}
      {route.section === "trading" && (
        <TradingPage
          state={state}
          sub={route.sub}
          en={en}
          simple={simple}
          act={act}
        />
      )}
      {route.section === "mermaid" && (
        <MermaidLogicPage
          state={state}
          sub={route.sub}
          en={en}
          simple={simple}
          reload={async () => {
            await load();
          }}
          memory={memory}
          search={search}
          act={act}
          onSearch={() => void search("")}
        />
      )}
      {route.section === "reports" && (
        <ReportsPage
          state={state}
          sub={route.sub}
          en={en}
          simple={simple}
          act={act}
        />
      )}
      {route.section === "trading" && route.sub === "analysis" && (
        <section className="panel">
          <h2>
            {t("Analisis & percakapan", "Analysis & chat")} ·{" "}
            {state.ai ? state.mermaid.provider : "—"}
          </h2>
          {state.chat && (
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget;
                void act("chat", String(new FormData(f).get("message")));
                f.reset();
              }}
            >
              <input
                name="message"
                aria-label={t("Pesan", "Message")}
                maxLength={4000}
                required
              />
              <button>{t("Kirim", "Send")}</button>
            </form>
          )}
          {state.events
            .filter((e) =>
              ["chat", "alert", "ai", "market-analysis", "visual"].includes(
                e.kind,
              ),
            )
            .map((e) => (
              <details key={e.id}>
                <summary>
                  {describeEvent(e, en).text} · {localTime(e.at)}
                </summary>
                <pre>{JSON.stringify(e.body, null, 2)}</pre>
              </details>
            ))}
        </section>
      )}
      {route.section === "settings" && route.sub === "desktop" && (
        <section className="panel">
          <div className="inline-actions">
            {["capture", "focus"].map((a) => (
              <button
                key={a}
                disabled={!state.connected}
                onClick={() => void act(a)}
              >
                {a === "capture"
                  ? t("Tangkap layar MT5", "Capture MT5")
                  : t("Fokus MT5", "Focus MT5")}
              </button>
            ))}
          </div>
          {shot && (
            <>
              <time>{localTime(shot.at)}</time>
              <img alt="MT5" src={"data:image/png;base64," + shot.image} />
            </>
          )}
        </section>
      )}
      {route.section === "settings" && (
        <SettingsPage
          state={state}
          sub={route.sub}
          en={en}
          simple={simple}
          onLanguage={setLanguage}
          onSimple={setSimple}
          onReopenGuide={() => {
            reopenGuide();
            navigate("dashboard", "home");
          }}
          act={act}
        />
      )}
    </AppLayout>
  );
}
