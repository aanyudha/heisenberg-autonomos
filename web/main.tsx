import { MermaidPanel, MermaidCard, EngineHealth } from "./Mermaid.js";
import type { MermaidStatus, Decision } from "../src/mermaid.js";
import { Workspace, type WorkspaceState } from "./Workspace.js";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
type EventRow = {
  id: number;
  at: number;
  kind: string;
  body: { message?: string; action?: string };
};
type Memory = {
  id: string;
  category: string;
  source: string;
  status: string;
  content: string;
};
type State = {
  mermaid: MermaidStatus;
  observedMermaid: Decision | null;
  workspace: WorkspaceState;
  ack: number;
  armed: boolean;
  control: string;
  mode: string;
  symbol: string;
  connected: boolean;
  ai: boolean;
  chat: boolean;
  events: EventRow[];
  market?: { at: number; bid: number; ask: number; closes: number[] };
  paper?: { balance: number; equity: number; position?: unknown };
  health: { ram: number; diskGB: number; cpu: number };
  risk: unknown;
  stats: unknown;
  demo: unknown;
  usage: unknown;
};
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
  if (!r.ok) throw Error(String(r.status));
  return r.json();
}
function Details({ data }: { data: unknown }) {
  return <pre>{JSON.stringify(data ?? "—", null, 2)}</pre>;
}
function App() {
  const [en, language] = useState(localStorage.lang === "en"),
    [state, set] = useState<State>(),
    [setup, first] = useState(false),
    [page, go] = useState(0),
    [mlTab, openTab] = useState(0),
    [error, fail] = useState(""),
    [online, net] = useState(false),
    [memory, show] = useState<Memory[]>([]),
    [shot, image] = useState(""),
    [diagnostic, diagnose] = useState<unknown>(null),
    [captured, stamp] = useState(0);
  const t = (id: string, eng: string) => (en ? eng : id);
  const tabs = en
    ? [
        "Home",
        "Market analysis",
        "Paper terminal",
        "Risk & capital",
        state?.chat ? "AI chat" : "Notifications",
        "Memory",
        "Journal",
        "Experiments",
        "Desktop",
        "System",
        "Mermaid",
      ]
    : [
        "Beranda",
        "Analisis pasar",
        "Terminal kertas",
        "Risiko & modal",
        state?.chat ? "Percakapan AI" : "Pemberitahuan",
        "Memori",
        "Jurnal",
        "Eksperimen",
        "Desktop",
        "Sistem",
        "Mermaid",
      ];
  async function load() {
    try {
      set(await api("api/state"));
    } catch (err) {
      if (err instanceof Error && err.message === "401") {
        set(undefined);
        first((await api("setup")).needed);
      } else {
        fail(
          t(
            "Pembaruan tertunda. Periksa koneksi lokal.",
            "Update delayed. Check local connectivity.",
          ),
        );
      }
    }
  }
  const auth = !!state;
  const [, refreshClock] = useState(0);
  useEffect(() => {
    if (!auth || page !== 0) return;
    const timer = window.setInterval(() => refreshClock((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [auth, page]);
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!auth) return;
    let done = false,
      ws: WebSocket,
      timer: number,
      pending: number | undefined;
    function connect() {
      ws = new WebSocket("ws://" + location.host + "/api/ws");
      ws.onmessage = () => {
        net(true);
        if (pending === undefined)
          pending = window.setTimeout(() => {
            pending = undefined;
            void load();
          }, 250);
      };
      ws.onclose = () => {
        net(false);
        if (!done) timer = window.setTimeout(connect, 3000);
      };
    }
    connect();
    return () => {
      done = true;
      clearTimeout(timer);
      clearTimeout(pending);
      ws.close();
    };
  }, [auth]);
  async function search(q = "") {
    show(await api("api/memory?q=" + encodeURIComponent(q)));
  }
  async function act(action: string, value = "") {
    fail("");
    try {
      const result = await api("api/action", { action, value });
      if (result.image) {
        image(result.image);
        stamp(result.at);
      }
      if (page === 5) await search();
      await load();
    } catch {
      fail(
        t(
          "Permintaan gagal. Periksa konfigurasi dan status.",
          "Request failed. Check configuration and status.",
        ),
      );
    }
  }
  const lang = (
    <button
      onClick={() => {
        localStorage.lang = en ? "id" : "en";
        language(!en);
      }}
    >
      {en ? "ID" : "EN"}
    </button>
  );
  const brand = (
    <h2>
      <b>H</b> Heisenberg Autonomos
    </h2>
  );
  if (!state)
    return (
      <main className="login">
        {brand}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            try {
              await api("login", {
                password: f.get("password"),
                code: String(f.get("code") ?? "").trim(),
              });
              fail("");
              await load();
            } catch {
              fail(
                t("Periksa kata sandi dan kode.", "Check password and code."),
              );
            }
          }}
        >
          <h1>
            {setup
              ? t("Buat akun pemilik", "Create owner account")
              : t("Masuk", "Sign in")}
          </h1>
          {setup && (
            <label>
              data/setup.token
              <input name="code" autoComplete="off" required />
            </label>
          )}
          <label>
            {t(
              "Kata sandi · minimal 14 karakter",
              "Password · minimum 14 characters",
            )}
            <input
              type="password"
              minLength={14}
              maxLength={160}
              required
              name="password"
            />
          </label>
          <button className="primary">{t("Lanjutkan", "Continue")}</button>
          <p>{error}</p>
        </form>
        {lang}
      </main>
    );
  const { market: m, paper: p, control: c } = state;
  const points = m?.closes ?? [],
    min = Math.min(...points),
    max = Math.max(...points);
  const chart = (
    <article>
      <small>
        {state.symbol} / M5 · {m ? new Date(m.at).toLocaleString() : "—"}
        {m &&
          (online &&
          state.connected &&
          Date.now() >= m.at &&
          Date.now() - m.at <= 10000
            ? t(" · Terkini", " · Current")
            : t(" · Historis", " · Historical"))}
      </small>
      <h1>
        {m?.bid ?? "—"} <small>ASK {m?.ask ?? "—"}</small>
      </h1>
      {points.length ? (
        <svg viewBox="0 0 600 156">
          <polyline
            fill="none"
            stroke="#41dbb4"
            strokeWidth="2"
            points={points
              .map((v, i) =>
                [
                  (i * 600) / (points.length - 1),
                  150 - (140 * (v - min)) / (max - min || 1),
                ].join(","),
              )
              .join(" ")}
          />
        </svg>
      ) : (
        <section>
          {t(
            "Belum ada harga. Hubungkan akun demo MT5 untuk melihat grafik.",
            "No quotes yet. Connect an MT5 demo account to view the chart.",
          )}
        </section>
      )}
    </article>
  );
  function timeline(kinds?: string[]) {
    const events = state!.events.filter(
      (e) => !kinds || kinds.includes(e.kind),
    );
    return (
      <article>
        <small>{t("Aktivitas terbaru", "Recent activity")}</small>
        {!events.length && <p>—</p>}
        {events.map((e) => (
          <details key={e.id}>
            <summary>
              <time>{new Date(e.at).toLocaleTimeString()}</time> {e.kind}{" "}
              <strong>{e.body.message ?? e.body.action}</strong>
            </summary>
            <Details data={e.body} />
          </details>
        ))}
      </article>
    );
  }
  function entry(action: string, label: string) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget;
          const value = String(new FormData(f).get("value"));
          if (action === "search") void search(value);
          else void act(action, value);
          f.reset();
        }}
      >
        <input
          aria-label={label}
          name="value"
          maxLength={action === "search" ? 80 : 4000}
        />
        <button>{label}</button>
      </form>
    );
  }
  return (
    <>
      <header>
        {brand}
        <span>
          {online ? "● WS" : "○ WS"} · MT5 {state.connected ? "●" : "○"} · AI{" "}
          {state.ai ? state.mermaid.provider : "○"}
        </span>
        {lang}
        <button
          onClick={async () => {
            await api("api/logout", {});
            location.reload();
          }}
        >
          {t("Keluar", "Sign out")}
        </button>
      </header>
      <div className="wrap">
        <nav>
          {tabs.map((v, i) => (
            <button
              key={i}
              className={page === i ? "selected" : ""}
              onClick={() => {
                go(i);
                fail("");
                if (i === 5) void search();
              }}
            >
              {v}
            </button>
          ))}
        </nav>
        <main>
          <div className="bar">
            <h1>{tabs[page]}</h1>
            <small>
              {state.mode} / {c}
            </small>
            {c === "stopped" ? (
              <button onClick={() => act("reset")}>Reset → pause</button>
            ) : (
              <button onClick={() => act(c === "running" ? "pause" : "resume")}>
                {c === "running" ? t("Jeda", "Pause") : t("Lanjut", "Resume")}
              </button>
            )}
            <button className="stop" onClick={() => act("stop")}>
              ■ {t("Darurat", "Emergency stop")}
            </button>
          </div>
          {state.mode === "demo" && (
            <button
              disabled={state.armed || !state.connected}
              onClick={() =>
                confirm(
                  "Authorize one demo order on the next eligible trend signal within five minutes with fixed SL/TP?",
                ) && act("arm-demo")
              }
            >
              {state.armed ? "Demo armed" : "Arm one demo order"}
            </button>
          )}
          {error && <p>{error}</p>}
          {state.workspace.failure && (
            <article role="alert">
              <strong>
                {t("Aktif", "Active")} · {state.workspace.failure.reason}
              </strong>
              <p>
                {state.workspace.failure.message} {state.workspace.failure.hint}
              </p>
            </article>
          )}
          {state.events.some((e) => e.kind === "alert" && e.at > state.ack) && (
            <article>
              <strong>
                {t("Riwayat", "History")} ·{" "}
                {state.events.find((e) => e.kind === "alert")?.body.message}
              </strong>{" "}
              <button onClick={() => act("ack")}>
                {t("Tandai dibaca", "Mark read")}
              </button>
            </article>
          )}
          {page === 0 && (
            <>
              <MermaidCard
                s={state.mermaid}
                en={en}
                open={() => {
                  openTab(0);
                  go(10);
                }}
              />
              <div className="grid">
                {[
                  [t("Saldo kertas", "Paper balance"), p?.balance],
                  [t("Ekuitas kertas", "Paper equity"), p?.equity],
                  ["RAM", state.health.ram + "%"],
                  ["Disk", state.health.diskGB + " GB"],
                ].map(([k, v]) => (
                  <article key={k}>
                    <small>{k}</small>
                    <h2>{v ?? "—"}</h2>
                  </article>
                ))}
              </div>
              {chart}
              {timeline(["decision", "alert", "close", "control", "ai"])}
            </>
          )}
          {page === 1 && (
            <>
              <MermaidCard
                s={state.mermaid}
                observed={state.observedMermaid}
                en={en}
                open={async () => {
                  if (state.mermaid.source !== "observed") {
                    await api("api/mermaid/control", {
                      action: "source",
                      source: "observed",
                      request: crypto.randomUUID(),
                    });
                    await load();
                  }
                  openTab(4);
                  go(10);
                }}
              />
              <Workspace
                w={state.workspace}
                en={en}
                connected={online && state.connected}
              />
              {state.demo != null && (
                <article>
                  <h2>MT5 · Demo · USD</h2>
                  <Details data={state.demo} />
                </article>
              )}
            </>
          )}
          {page === 2 && (
            <>
              <Details data={p} />
              <button onClick={() => act("close")}>
                {t("Tutup posisi kertas", "Close paper position")}
              </button>
              {timeline(["open", "close", "decision"])}
            </>
          )}
          {page === 3 && (
            <>
              <Details data={state.risk} />
              <Details data={p} />
              {timeline(["capital", "alert"])}
            </>
          )}
          {page === 4 && (
            <>
              {state.chat && entry("chat", t("Kirim", "Send"))}
              {state.workspace.analysis && (
                <pre>{state.workspace.analysis.analysis.message}</pre>
              )}
              {timeline(["chat", "alert", "ai", "market-analysis", "visual"])}
            </>
          )}
          {page === 5 && (
            <>
              <button
                disabled={!state.connected}
                onClick={() =>
                  confirm("Import 30 days of demo history?") && act("history")
                }
              >
                Import MT5
              </button>
              {entry("search", t("Cari", "Search"))}
              {entry("manual", t("Impor catatan", "Import note"))}
              {entry("preference", t("Simpan preferensi", "Save preference"))}
              {memory.map((r) => (
                <article key={r.id}>
                  <small>
                    {r.category} / {r.source} / {r.status}
                  </small>
                  <pre>{r.content}</pre>
                  <button onClick={() => act("disable", r.id)}>
                    {t("Nonaktifkan", "Disable")}
                  </button>
                  <button
                    onClick={() =>
                      confirm(t("Hapus permanen?", "Delete permanently?")) &&
                      act("delete", r.id)
                    }
                  >
                    {t("Hapus", "Delete")}
                  </button>
                </article>
              ))}
            </>
          )}
          {page === 6 && (
            <>
              {state.workspace.analysis && (
                <pre>{state.workspace.analysis.analysis.message}</pre>
              )}
              {timeline()}
            </>
          )}
          {page === 7 && (
            <>
              <button onClick={() => act("backtest")}>Backtest M5</button>
              <button onClick={() => act("synthetic")}>
                {t("Simulasi sintetis", "Synthetic replay")}
              </button>
              <Details data={state.stats} />
              {timeline(["experiment", "evaluation", "performance"])}
            </>
          )}
          {page === 8 && (
            <>
              <button onClick={() => act("capture")}>
                {t("Tangkap grafik MT5", "Capture MT5 chart")}
              </button>
              <button onClick={() => act("focus")}>Focus MT5</button>
              {captured > 0 && (
                <time>{new Date(captured).toLocaleString()}</time>
              )}
              {shot && <img alt="MT5" src={"data:image/png;base64," + shot} />}
            </>
          )}
          {page === 10 && (
            <MermaidPanel
              s={state.mermaid}
              en={en}
              tab={mlTab}
              show={openTab}
              reload={load}
            />
          )}
          {page === 9 && (
            <>
              <EngineHealth
                s={state.mermaid}
                en={en}
                clock={
                  state.connected
                    ? state.workspace.inspection?.clock?.status
                    : undefined
                }
              />
              <Details data={{ ...state.health, usage: state.usage }} />
              <button
                onClick={() =>
                  api("api/diagnostics")
                    .then((x) => {
                      diagnose(x);
                      void load();
                    })
                    .catch(() => fail("Diagnostics unavailable"))
                }
              >
                {t("Diagnostik", "Diagnostics")}
              </button>
              {diagnostic != null && <Details data={diagnostic} />}
              <Details data={state.workspace.inspection} />
              <button onClick={() => act("backup")}>Backup</button>
              <button onClick={() => act("reports")}>
                {t("Buat laporan", "Generate reports")}
              </button>
              {timeline([
                "audit",
                "auth",
                "alert",
                "failure",
                "failure-recovered",
              ])}
            </>
          )}
        </main>
      </div>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
