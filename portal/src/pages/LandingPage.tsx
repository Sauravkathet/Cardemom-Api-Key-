import { useEffect, useState } from "react";
import { Activity, ArrowRight, BookOpen, Database, KeyRound, ShieldCheck, TrendingUp } from "lucide-react";

interface ServiceStatus {
  service: string;
  status: string;
  database: string;
  cacheBackend: string;
  metrics: {
    activeMarkets: number;
    verifiedLatestPrices: number;
    historicalObservations: number;
    latestVerifiedPriceDate: string | null;
  };
  uptimeSeconds: number;
}

export function LandingPage({
  onNavigate,
  userRole,
}: {
  onNavigate: (route: string) => void;
  userRole: "developer" | "admin" | null;
}) {
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/v1/status")
      .then((r) => r.json())
      .then((j) => {
        if (j?.success) setStatus(j.data);
        else setStatusError("Status check unavailable");
      })
      .catch(() => setStatusError("Unable to reach /v1/status"));
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">Cardamom Market API</div>
              <div className="text-xs text-slate-400">Nepal & International Market Intelligence</div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <a
              href="/docs"
              target="_blank"
              rel="noreferrer"
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              OpenAPI Docs
            </a>
            {userRole ? (
              <>
                <button
                  onClick={() => onNavigate("/developer")}
                  className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Developer Console
                </button>
                {userRole === "admin" && (
                  <button
                    onClick={() => onNavigate("/admin")}
                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
                  >
                    Admin Panel
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  onClick={() => onNavigate("/login")}
                  className="rounded-lg border border-slate-700 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                >
                  Sign In
                </button>
                <button
                  onClick={() => onNavigate("/register")}
                  className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Get API Key
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-14">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <Activity className="h-3.5 w-3.5" />
              {status
                ? `API v1 ${status.status.toUpperCase()} · ${status.metrics.activeMarkets} Active Markets`
                : statusError ?? "Checking live status..."}
            </div>
            <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
              Verified Cardamom Market Data & Forecasting API
            </h1>
            <p className="text-base leading-relaxed text-slate-300">
              Production-grade REST infrastructure for Nepal mandi prices (Birtamode, Ilam, Taplejung, Kathmandu),
              international trade benchmarks, immutable historical observations, and walk-forward validated forecasts.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => onNavigate(userRole ? "/developer" : "/register")}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500"
              >
                {userRole ? "Open Developer Dashboard" : "Create Developer Account"}
                <ArrowRight className="h-4 w-4" />
              </button>
              <a
                href="/docs"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800"
              >
                <BookOpen className="h-4 w-4" />
                Explore Swagger UI
              </a>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 shadow-2xl">
              <div className="mb-3 flex items-center justify-between text-xs text-slate-400">
                <span>Live Platform Telemetry (/v1/status)</span>
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">REAL DB</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="text-xs text-slate-400">Active Markets</div>
                  <div className="mt-1 text-2xl font-bold text-white">{status?.metrics.activeMarkets ?? "—"}</div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="text-xs text-slate-400">Verified Latest</div>
                  <div className="mt-1 text-2xl font-bold text-emerald-400">{status?.metrics.verifiedLatestPrices ?? "—"}</div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="text-xs text-slate-400">Historical Series</div>
                  <div className="mt-1 text-2xl font-bold text-white">{status?.metrics.historicalObservations ?? "—"}</div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="text-xs text-slate-400">Latest Price Date</div>
                  <div className="mt-1 text-sm font-semibold text-slate-200">
                    {status?.metrics.latestVerifiedPriceDate ?? "No verified prices yet"}
                  </div>
                </div>
              </div>
              <pre className="mt-4 overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs text-emerald-300">
{`curl -H "X-API-Key: cm_live_..." \\
  "${window.location.origin}/v1/prices/birtamode"`}
              </pre>
            </div>
          </div>
        </div>

        <div className="mt-16 grid gap-6 md:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <KeyRound className="h-6 w-6 text-emerald-400" />
            <h3 className="mt-3 text-base font-semibold text-white">Scoped API Keys & Quotas</h3>
            <p className="mt-2 text-sm text-slate-400">
              Separate development (<code className="text-emerald-300">cm_test_</code>) and production (
              <code className="text-emerald-300">cm_live_</code>) keys with HMAC-SHA256 storage, rotation, and instant revocation.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <ShieldCheck className="h-6 w-6 text-emerald-400" />
            <h3 className="mt-3 text-base font-semibold text-white">Verified Provenance</h3>
            <p className="mt-2 text-sm text-slate-400">
              Every observation carries source attribution, collection timestamp, and admin verification status. Unverified collector drafts never leak into verified endpoints.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <Database className="h-6 w-6 text-emerald-400" />
            <h3 className="mt-3 text-base font-semibold text-white">Backtested Forecasts</h3>
            <p className="mt-2 text-sm text-slate-400">
              7–90 day horizons evaluated via expanding-window walk-forward validation (MAE, RMSE, MAPE) with zero future data leakage.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
