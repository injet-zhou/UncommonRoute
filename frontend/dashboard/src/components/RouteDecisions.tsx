import { AlertCircle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchRouteDecisions, type RouteDecisionListResponse, type TraceRecord } from "../api";
import { useT } from "../i18n";

export default function RouteDecisions() {
  const t = useT();
  const [data, setData] = useState<RouteDecisionListResponse | null>(null);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const next = await fetchRouteDecisions(100, errorsOnly);
    if (next) {
      setData(next);
      setError("");
    } else {
      setError(t.routeDecisions.loadFailed);
    }
    setLoading(false);
  }, [errorsOnly, t.routeDecisions.loadFailed]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  const summary = data?.summary;
  const total = summary?.total_requests ?? 0;
  const modelRows = useMemo(() => buildModelRows(data), [data]);

  if (!data && !error) {
    return <div className="flex items-center justify-center py-20 font-mono text-[14px] text-n-disabled">{t.common.loading}</div>;
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-[36px] text-n-display tracking-tight">{t.routeDecisions.title}</h1>
          <p className="mt-1 text-[13px] text-n-secondary">
            {t.routeDecisions.subtitle(total.toLocaleString())}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setErrorsOnly((value) => !value)}
            className={`inline-flex h-9 items-center rounded-compact border px-3 font-mono text-[11px] uppercase transition-colors ${
              errorsOnly
                ? "border-n-accent bg-n-accent text-n-black"
                : "border-n-border bg-n-surface text-n-secondary hover:border-n-border-vis hover:text-n-primary"
            }`}
          >
            {errorsOnly ? t.routeDecisions.errorOnly : t.routeDecisions.allCalls}
          </button>
          <button
            type="button"
            onClick={() => void load()}
            title={t.routeDecisions.refresh}
            aria-label={t.routeDecisions.refresh}
            className="inline-flex h-9 w-9 items-center justify-center rounded-compact border border-n-border bg-n-surface text-n-secondary transition-colors hover:border-n-border-vis hover:text-n-primary"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-card border border-n-accent/40 bg-n-surface px-4 py-3 font-mono text-[12px] text-n-accent">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {total === 0 ? (
        <div className="flex items-center justify-center py-20 font-mono text-[14px] text-n-disabled">
          {t.routeDecisions.noActivity}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-12 gap-3">
            <Metric label={t.routeDecisions.apiCalls} value={total.toLocaleString()} />
            <Metric label={t.routeDecisions.success} value={(summary?.success_count ?? 0).toLocaleString()} />
            <Metric label={t.routeDecisions.errors} value={(summary?.error_count ?? 0).toLocaleString()} />
            <Metric label={t.routeDecisions.distinctModels} value={Object.keys(summary?.by_model ?? {}).length.toLocaleString()} />
            <Metric label={t.routeDecisions.avgLatency} value={`${(summary?.avg_route_latency_ms ?? 0).toFixed(1)}ms`} />
          </div>

          <div className="grid grid-cols-12 gap-5">
            <div className="col-span-5">
              <div className="rounded-card border border-n-border bg-n-surface overflow-hidden">
                <div className="border-b border-n-border px-5 py-4">
                  <div className="label">{t.routeDecisions.modelUsage}</div>
                </div>
                <div className="divide-y divide-n-border">
                  {modelRows.map((row) => (
                    <div key={row.model} className="px-5 py-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="truncate font-mono text-[13px] text-n-primary">{shortModel(row.model)}</div>
                          <div className="mt-1 flex flex-wrap gap-2 font-mono text-[11px] text-n-secondary">
                            <span>{t.common.tierLabel(row.tier)}</span>
                            <span>{row.quality || "—"}</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono text-[20px] font-semibold text-n-display">{row.count.toLocaleString()}</div>
                          <div className="font-mono text-[11px] text-n-secondary">{row.share.toFixed(1)}%</div>
                        </div>
                      </div>
                      <div className="mt-3 flex gap-[1px]" style={{ height: "4px" }}>
                        {Array.from({ length: 10 }).map((_, i) => (
                          <div key={i} className={`flex-1 ${i < Math.max(1, Math.round(row.share / 10)) ? "bg-n-display" : "bg-n-border"}`} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="col-span-7">
              <div className="rounded-card border border-n-border bg-n-surface overflow-hidden">
                <div className="border-b border-n-border px-5 py-4">
                  <div className="label">{t.routeDecisions.recentLog}</div>
                </div>
                <table className="w-full table-fixed">
                  <thead>
                    <tr className="border-b border-n-border">
                      <Head className="w-[116px]">{t.routeDecisions.time}</Head>
                      <Head>{t.routeDecisions.selected}</Head>
                      <Head className="w-[88px] text-right">{t.routeDecisions.tier}</Head>
                      <Head className="w-[88px] text-right">{t.routeDecisions.complexity}</Head>
                      <Head className="w-[80px] text-right">{t.routeDecisions.status}</Head>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.items ?? []).map((item) => (
                      <DecisionRow key={item.request_id} item={item} />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="col-span-12 md:col-span-2 rounded-card border border-n-border bg-n-surface px-5 py-4">
      <div className="label">{label}</div>
      <div className="mt-3 font-mono text-[24px] font-semibold text-n-display">{value}</div>
    </div>
  );
}

function Head({ children, className = "" }: { children: string; className?: string }) {
  return <th className={`label px-4 py-3 text-left ${className}`}>{children}</th>;
}

function DecisionRow({ item }: { item: TraceRecord }) {
  const t = useT();
  const failed = Boolean(item.error_code || item.status_code >= 400);
  return (
    <tr className="border-b border-n-border last:border-0 row-hover hover:bg-n-raised">
      <td className="px-4 py-3 align-top font-mono text-[11px] text-n-secondary">{formatTime(item.timestamp)}</td>
      <td className="px-4 py-3 align-top">
        <div className="min-w-0">
          <div className="truncate font-mono text-[13px] text-n-primary">{shortModel(item.model) || "—"}</div>
          <div className="mt-1 truncate font-mono text-[11px] text-n-secondary">
            {t.routeDecisions.requestId}: {item.request_id}
          </div>
          <div className="mt-1 truncate font-mono text-[11px] text-n-secondary">
            {t.routeDecisions.requested}: {shortModel(item.requested_model) || "—"}
          </div>
        </div>
      </td>
      <td className="px-4 py-3 align-top text-right font-mono text-[12px] text-n-secondary">
        {t.common.tierLabel(item.decision_tier || item.tier)}
      </td>
      <td className="px-4 py-3 align-top text-right font-mono text-[12px] text-n-secondary">
        {Number(item.complexity ?? 0).toFixed(2)}
      </td>
      <td className={`px-4 py-3 align-top text-right font-mono text-[12px] ${failed ? "text-n-accent" : "text-n-success"}`}>
        {item.status_code || "—"}
      </td>
    </tr>
  );
}

function buildModelRows(data: RouteDecisionListResponse | null) {
  if (!data) return [];
  const total = data.summary.total_requests || 1;
  return Object.entries(data.summary.by_model)
    .map(([model, count]) => {
      const sample = data.items.find((item) => item.model === model);
      return {
        model,
        count,
        share: (count / total) * 100,
        tier: sample?.decision_tier || sample?.tier || "",
        quality: sample?.served_quality || "",
      };
    })
    .sort((a, b) => b.count - a.count);
}

function shortModel(model?: string) {
  return (model || "").split("/").pop() || model || "";
}

function formatTime(ts: number) {
  if (!ts) return "—";
  return new Date(ts * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
