import type { llmManager } from "../src/llm.js";
import React from "react";
import {
  Section,
  StatusBadge,
  MetricCard,
  EmptyState,
  DataTable,
} from "./ui.js";
import { tr, localTime } from "./utils.js";

// Mermaid position manager (Gaya Mermaid): read-only test results. A style
// only unlocks in the Trading menu when it passed; nothing here changes trading.
export type Manager = ReturnType<typeof llmManager>;

const STYLES = [
  [
    "safe",
    "Mengamankan untung kecil lebih cepat",
    "Secure small profits sooner",
  ],
  ["big", "Menahan demi untung besar", "Hold for bigger profits"],
] as const;
const MODES: Record<string, [string, string]> = {
  fixed: ["SL / TP tetap", "Fixed SL / TP"],
  breakEven: ["Break-even", "Break-even"],
  trailing: ["Trailing", "Trailing"],
  time: ["Batas waktu", "Time limit"],
  invalidation: ["Sinyal berbalik", "Signal reversal"],
};
const pip = (v: number) => (v > 0 ? "+" : "") + Math.round(v).toLocaleString();
const pf = (v: number | null) => (v === null ? "—" : v.toFixed(2));

export function ManagerPanel({ m, en }: { m: Manager; en: boolean }) {
  return (
    <Section
      title={tr(
        en,
        "Pengelola posisi (Gaya Mermaid)",
        "Position manager (Mermaid style)",
      )}
      subtitle={tr(
        en,
        "Diuji di data yang belum dilihat dengan aturan keluar demo. Gaya terbuka di menu Trading hanya bila mengalahkan SL / TP tetap dan semua mode lain setelah biaya, unggul dari SL / TP tetap di minimal 3 dari 4 periode, dan tetap lolos saat latihan diulang.",
        "Tested on unseen data with the demo exit rules. A style unlocks in the Trading menu only if it beats fixed SL / TP and every other mode after costs, beats fixed SL / TP in at least 3 of 4 periods, and still passes when training is repeated.",
      )}
    >
      {!m ? (
        <EmptyState
          title={tr(
            en,
            "Belum ada pengelola posisi",
            "No position manager yet",
          )}
          detail={tr(
            en,
            "Pengelola dilatih otomatis setelah latihan ulang Mermaid berikutnya. Sampai itu posisi memakai SL / TP tetap.",
            "The manager is trained automatically after the next Mermaid retrain. Until then positions use fixed SL / TP.",
          )}
        />
      ) : (
        <>
          <div className="metrics">
            <MetricCard
              label={tr(en, "Versi pengelola", "Manager version")}
              value={m.id}
              sub={
                (m.created ? localTime(m.created) : "—") +
                " · " +
                tr(en, "model sinyal ", "signal model ") +
                (m.entryModel ?? "—")
              }
            />
            <MetricCard
              label={tr(
                en,
                "Keadaan posisi untuk latihan",
                "Position states trained on",
              )}
              value={m.states === null ? "—" : m.states.toLocaleString()}
            />
            {STYLES.map(([k, id, enl]) => (
              <MetricCard
                key={k}
                label={tr(en, id, enl)}
                value={
                  <StatusBadge tone={m[k].eligible ? "success" : "warning"}>
                    {m[k].eligible
                      ? tr(en, "Lolos, bisa dipilih", "Passed, selectable")
                      : tr(en, "Terkunci", "Locked")}
                  </StatusBadge>
                }
                tone={m[k].eligible ? "success" : undefined}
              />
            ))}
          </div>
          {STYLES.map(([k, id, enl]) =>
            m.tests[k].map((t, i) => (
              <DataTable
                key={k + i}
                caption={
                  tr(en, id, enl) +
                  (t.entrySeed
                    ? tr(
                        en,
                        ` · titik awal ${t.entrySeed}`,
                        ` · entry seed ${t.entrySeed}`,
                      )
                    : "")
                }
                headers={[
                  tr(en, "Cara keluar", "Exit"),
                  tr(en, "Pip bersih", "Net pips"),
                  "PF",
                  tr(en, "Unggul dari SL / TP tetap", "Beats fixed SL / TP"),
                ]}
                rows={[
                  ...t.runs.map((r) => [
                    tr(
                      en,
                      `Mermaid, ulangan ${r.seed}`,
                      `Mermaid, repeat ${r.seed}`,
                    ),
                    pip(r.pips),
                    pf(r.pf),
                    `${r.winsVsFixed}/4`,
                  ]),
                  ...Object.entries(t.baselines).map(([b, v]) => [
                    MODES[b] ? tr(en, MODES[b][0], MODES[b][1]) : b,
                    pip(v),
                    "—",
                    "—",
                  ]),
                ]}
              />
            )),
          )}
        </>
      )}
    </Section>
  );
}
