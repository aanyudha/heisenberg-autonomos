import React, { useState } from "react";
import type { ReactNode } from "react";
import type { Tone } from "./types.js";
import { tr } from "./utils.js";

export function Icon({
  name,
  size = 18,
}: {
  name:
    | "dashboard"
    | "trading"
    | "mermaid"
    | "reports"
    | "settings"
    | "bell"
    | "pause"
    | "play"
    | "stop"
    | "user"
    | "logout"
    | "info"
    | "chevron"
    | "menu"
    | "search"
    | "warning"
    | "check"
    | "download"
    | "refresh";
  size?: number;
}) {
  const paths: Record<string, ReactNode> = {
    dashboard: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </>
    ),
    trading: (
      <>
        <path d="M3 17l5-5 4 3 6-8" />
        <path d="M15 7h5v5" />
      </>
    ),
    mermaid: (
      <>
        <path d="M12 3l2.2 5.3L20 9l-4 3.7L17.2 19 12 15.8 6.8 19 8 12.7 4 9l5.8-.7z" />
      </>
    ),
    reports: (
      <>
        <path d="M5 20V10M12 20V4M19 20v-7" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
      </>
    ),
    bell: (
      <>
        <path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15z" />
        <path d="M10 21h4" />
      </>
    ),
    pause: (
      <>
        <rect x="6" y="5" width="4" height="14" rx="1" />
        <rect x="14" y="5" width="4" height="14" rx="1" />
      </>
    ),
    play: <path d="M7 5l12 7-12 7z" />,
    stop: <rect x="6" y="6" width="12" height="12" rx="1" />,
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c1-4 4-6 8-6s7 2 8 6" />
      </>
    ),
    logout: (
      <>
        <path d="M10 4H5v16h5" />
        <path d="M14 8l4 4-4 4M18 12H9" />
      </>
    ),
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </>
    ),
    chevron: <path d="M9 6l6 6-6 6" />,
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    search: (
      <>
        <circle cx="11" cy="11" r="6" />
        <path d="M16 16l4 4" />
      </>
    ),
    warning: (
      <>
        <path d="M12 3l10 18H2z" />
        <path d="M12 9v5M12 17h.01" />
      </>
    ),
    check: <path d="M5 12l4 4 10-10" />,
    download: (
      <>
        <path d="M12 3v12M7 10l5 5 5-5" />
        <path d="M4 20h16" />
      </>
    ),
    refresh: (
      <>
        <path d="M20 11a8 8 0 10-2 6" />
        <path d="M20 5v6h-6" />
      </>
    ),
  };
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}

export function StatusBadge({
  tone,
  children,
}: {
  tone: Tone;
  children: ReactNode;
}) {
  return <span className={"badge badge-" + tone}>{children}</span>;
}

export function MetricCard({
  label,
  value,
  sub,
  tone,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className={"metric" + (tone ? " metric-" + tone : "")}>
      <span className="metric-label">{label}</span>
      <strong className="metric-value">{value}</strong>
      {sub !== undefined && <span className="metric-sub">{sub}</span>}
    </div>
  );
}

export function ProgressCard({
  label,
  value,
  max,
  text,
  tone = "info",
}: {
  label: string;
  value: number | undefined;
  max: number;
  text?: string;
  tone?: Tone;
}) {
  if (value === undefined)
    return (
      <div className="progress-head">
        <span>{label}</span>
        <strong>{text ?? "—"}</strong>
      </div>
    );
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="progress-row">
      <div className="progress-head">
        <span>{label}</span>
        <strong>{text ?? value + " / " + max}</strong>
      </div>
      <div
        className="progress"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(value, max)}
      >
        <i
          className={"progress-fill tone-" + tone}
          style={{ width: pct + "%" }}
        />
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  detail,
}: {
  title: string;
  detail?: string;
}) {
  return (
    <div className="state empty">
      <strong>{title}</strong>
      {detail && <span>{detail}</span>}
    </div>
  );
}

export function LoadingState({ text }: { text: string }) {
  return (
    <div className="state loading" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

export function ErrorState({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="state error" role="alert">
      <strong>{title}</strong>
      {detail && <span>{detail}</span>}
      {action}
    </div>
  );
}

export function InfoTip({
  label,
  text,
  en,
}: {
  label: string;
  text: string;
  en: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span className="tip">
      <button
        type="button"
        className="tip-button"
        aria-label={tr(en, "Penjelasan ", "Explanation for ") + label}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setOpen(false)}
      >
        <Icon name="info" size={14} />
      </button>
      {open && (
        <span className="tip-pop" role="tooltip">
          {text}
        </span>
      )}
    </span>
  );
}

export function TechnicalDetails({
  label,
  data,
  en,
  defaultOpen = false,
}: {
  label?: string;
  data: unknown;
  en: boolean;
  defaultOpen?: boolean;
}) {
  return (
    <details className="tech" open={defaultOpen}>
      <summary>
        {label ?? tr(en, "Lihat detail teknis", "View technical details")}
      </summary>
      {data === null || data === undefined ? (
        <p className="muted">
          {tr(en, "Belum ada detail teknis", "No technical details yet")}
        </p>
      ) : (
        <pre>{JSON.stringify(data, null, 2)}</pre>
      )}
    </details>
  );
}

export function DataTable({
  headers,
  rows,
  caption,
}: {
  headers: string[];
  rows: ReactNode[][];
  caption?: string;
}) {
  return (
    <div className="table-wrap">
      <table>
        {caption && <caption>{caption}</caption>}
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={headers.length} className="muted">
                —
              </td>
            </tr>
          ) : (
            rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Section({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={"panel " + className}>
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="muted small">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ConfirmationDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      onCancel={onCancel}
      className="dialog"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <h2>{title}</h2>
      <div className="dialog-body">{children}</div>
      <div className="dialog-actions">
        <button type="button" onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className="danger" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
