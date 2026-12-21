import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Activity,
  CheckCircle2,
  CreditCard,
  Database,
  DollarSign,
  KeyRound,
  LogOut,
  MapPin,
  Play,
  RefreshCw,
  Settings,
  ShieldAlert,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { apiRequest, type SessionUser } from "../lib/api";

type AdminTab = "overview" | "markets" | "prices" | "sources" | "api" | "plans" | "forecasts" | "settings";

interface OverviewData {
  markets: { total: number; active: number };
  prices: {
    totalHistoryRecords: number;
    latestPriceDate: string | null;
    submissions: { pending: number; verified: number; rejected: number };
  };
  developers: { total: number; active: number };
  apiKeys: { active: number; revoked: number };
  apiUsage: { total: number; today: number; errorsToday: number };
  forecasts: { active: number; published: number };
  sources: Array<{ code: string; name: string; isEnabled: boolean; lastStatus: string; lastRunAt: string | null; reliabilityScore: number }>;
  latestPrices: Array<{ marketCode: string; marketName: string; commodityName: string; avgPrice: number; currency: string; priceDate: string }>;
}

export function AdminPortal({
  user,
  onLogout,
  onNavigate,
}: {
  user: SessionUser;
  onLogout: () => void;
  onNavigate: (route: string) => void;
}) {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [marketsList, setMarketsList] = useState<any[]>([]);
  const [commoditiesList, setCommoditiesList] = useState<any[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [historyRows, setHistoryRows] = useState<any[]>([]);
  const [sources, setSources] = useState<any[]>([]);
  const [sourceRuns, setSourceRuns] = useState<any[]>([]);
  const [developers, setDevelopers] = useState<any[]>([]);
  const [allKeys, setAllKeys] = useState<any[]>([]);
  const [traffic, setTraffic] = useState<{ recentLogs: any[]; suspiciousIps: any[] }>({ recentLogs: [], suspiciousIps: [] });
  const [plans, setPlans] = useState<any[]>([]);
  const [forecastData, setForecastData] = useState<{ forecasts: any[]; evaluations: any[] }>({ forecasts: [], evaluations: [] });
  const [settingsRows, setSettingsRows] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Forms
  const [newMarket, setNewMarket] = useState({ code: "", name: "", district: "", province: "", country: "Nepal", currency: "NPR", marketType: "wholesale" });
  const [manualPrice, setManualPrice] = useState({
    marketCode: "birtamode",
    commodityCode: "large-cardamom-ramsey-grade-a",
    minPrice: "2580",
    maxPrice: "2650",
    avgPrice: "2615",
    currency: "NPR",
    unit: "kg",
    priceDate: new Date().toISOString().slice(0, 10),
    remarks: "",
    autoVerify: true,
  });

  const loadAll = useCallback(async () => {
    try {
      setError(null);
      const [ov, mk, cm, sub, hist, src, runs, devs, keys, traf, pl, fc, st, aud] = await Promise.all([
        apiRequest<OverviewData>("/admin/api/overview"),
        apiRequest<any[]>("/admin/api/markets"),
        apiRequest<any[]>("/admin/api/commodities"),
        apiRequest<any[]>("/admin/api/prices/submissions"),
        apiRequest<any[]>("/admin/api/prices/history"),
        apiRequest<any[]>("/admin/api/sources"),
        apiRequest<any[]>("/admin/api/sources/runs"),
        apiRequest<any[]>("/admin/api/developers"),
        apiRequest<any[]>("/admin/api/keys"),
        apiRequest<{ recentLogs: any[]; suspiciousIps: any[] }>("/admin/api/traffic"),
        apiRequest<any[]>("/admin/api/plans"),
        apiRequest<{ forecasts: any[]; evaluations: any[] }>("/admin/api/forecasts"),
        apiRequest<any[]>("/admin/api/settings"),
        apiRequest<any[]>("/admin/api/audit-logs"),
      ]);
      setOverview(ov);
      setMarketsList(mk);
      setCommoditiesList(cm);
      setSubmissions(sub);
      setHistoryRows(hist);
      setSources(src);
      setSourceRuns(runs);
      setDevelopers(devs);
      setAllKeys(keys);
      setTraffic(traf);
      setPlans(pl);
      setForecastData(fc);
      setSettingsRows(st);
      setAuditLogs(aud);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin console");
    }
  }, []);

  useEffect(() => {
    if (user.role === "admin") {
      void loadAll();
    }
  }, [user.role, loadAll]);

  if (user.role !== "admin") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center">
        <ShieldAlert className="h-12 w-12 text-amber-400" />
        <h1 className="mt-3 text-xl font-bold text-white">Administrator Access Required</h1>
        <p className="mt-2 max-w-md text-xs text-slate-400">
          Your account ({user.email}) has role <code>{user.role}</code>. Only administrators can access market verification and platform controls.
        </p>
        <button onClick={() => onNavigate("/developer")} className="mt-5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">
          Go to Developer Portal
        </button>
      </div>
    );
  }

  async function runAction(fn: () => Promise<void>, successMessage: string) {
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(successMessage);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operation failed");
    }
  }

  async function handleCreateMarket(e: FormEvent) {
    e.preventDefault();
    await runAction(
      () =>
        apiRequest("/admin/api/markets", {
          method: "POST",
          body: JSON.stringify(newMarket),
        }),
      `Market '${newMarket.code}' created.`
    );
    setNewMarket({ code: "", name: "", district: "", province: "", country: "Nepal", currency: "NPR", marketType: "wholesale" });
  }

  async function handleManualPrice(e: FormEvent) {
    e.preventDefault();
    await runAction(
      () =>
        apiRequest("/admin/api/prices/manual", {
          method: "POST",
          body: JSON.stringify({
            ...manualPrice,
            minPrice: Number(manualPrice.minPrice),
            maxPrice: Number(manualPrice.maxPrice),
            avgPrice: Number(manualPrice.avgPrice),
          }),
        }),
      `Price recorded (${manualPrice.autoVerify ? "verified & published" : "pending verification"}).`
    );
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof Activity }> = [
    { id: "overview", label: "Overview", icon: Activity },
    { id: "markets", label: "Markets & Commodities", icon: MapPin },
    { id: "prices", label: "Prices & Verification", icon: DollarSign },
    { id: "sources", label: "Data Sources", icon: Database },
    { id: "api", label: "Developers & Keys", icon: KeyRound },
    { id: "plans", label: "Subscription Plans", icon: CreditCard },
    { id: "forecasts", label: "Forecasts", icon: TrendingUp },
    { id: "settings", label: "Settings & Audit", icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/90 px-6 py-3">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => onNavigate("/")} className="text-sm font-bold text-white hover:text-emerald-400">
              Cardamom Market API
            </button>
            <span className="rounded bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-300">Admin Console</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => onNavigate("/developer")}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Developer Portal
            </button>
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 px-6 py-6 md:grid-cols-12">
        <aside className="md:col-span-3 lg:col-span-2">
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium ${
                    tab === item.id
                      ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40"
                      : "text-slate-400 hover:bg-slate-900 hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </aside>

        <main className="space-y-6 md:col-span-9 lg:col-span-10">
          {error && <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-300">{error}</div>}
          {notice && <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-300">{notice}</div>}

          {tab === "overview" && overview && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">Platform Administration Overview</h2>
                <button onClick={() => loadAll()} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300">
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card label="Active Markets" value={`${overview.markets.active} / ${overview.markets.total}`} />
                <Card label="History Records" value={String(overview.prices.totalHistoryRecords)} />
                <Card label="Pending / Verified Subs" value={`${overview.prices.submissions.pending} / ${overview.prices.submissions.verified}`} />
                <Card label="Active Devs / Keys" value={`${overview.developers.active} / ${overview.apiKeys.active}`} />
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                  <h3 className="text-sm font-semibold text-white">Latest Verified Market Prices</h3>
                  <div className="mt-3 space-y-2 text-xs">
                    {overview.latestPrices.map((p, idx) => (
                      <div key={idx} className="flex items-center justify-between rounded bg-slate-950 px-3 py-2">
                        <div>
                          <div className="font-semibold text-white">{p.marketName}</div>
                          <div className="text-slate-400">{p.commodityName} · {p.priceDate}</div>
                        </div>
                        <div className="font-bold text-emerald-400">
                          {p.currency} {p.avgPrice}
                        </div>
                      </div>
                    ))}
                    {overview.latestPrices.length === 0 && <p className="text-slate-400">No verified prices published yet.</p>}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                  <h3 className="text-sm font-semibold text-white">Collector & Forecast Health</h3>
                  <div className="mt-3 space-y-2 text-xs">
                    {overview.sources.map((s) => (
                      <div key={s.code} className="flex items-center justify-between rounded bg-slate-950 px-3 py-2">
                        <span className="text-white">{s.name}</span>
                        <span className="text-slate-400">
                          {s.lastStatus} · Rel: {s.reliabilityScore}%
                        </span>
                      </div>
                    ))}
                    <div className="mt-3 rounded bg-slate-950 px-3 py-2 text-slate-300">
                      Published Forecasts: <strong>{overview.forecasts.published}</strong> / {overview.forecasts.active} active
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "markets" && (
            <div className="space-y-6">
              <h2 className="text-xl font-bold text-white">Market & Commodity Management</h2>
              <form onSubmit={handleCreateMarket} className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900 p-5 sm:grid-cols-3">
                <input required placeholder="code (e.g. dhankuta)" value={newMarket.code} onChange={(e) => setNewMarket({ ...newMarket, code: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <input required placeholder="Market Name" value={newMarket.name} onChange={(e) => setNewMarket({ ...newMarket, name: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <input required placeholder="District" value={newMarket.district} onChange={(e) => setNewMarket({ ...newMarket, district: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <input required placeholder="Province" value={newMarket.province} onChange={(e) => setNewMarket({ ...newMarket, province: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <input required placeholder="Country" value={newMarket.country} onChange={(e) => setNewMarket({ ...newMarket, country: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <input required placeholder="Currency (NPR/INR/USD)" value={newMarket.currency} onChange={(e) => setNewMarket({ ...newMarket, currency: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white sm:col-span-3 sm:w-fit">
                  Add Market
                </button>
              </form>

              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Code</th>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Location</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {marketsList.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5 font-mono text-emerald-300">{m.code}</td>
                        <td className="px-4 py-2.5 font-medium text-white">{m.name}</td>
                        <td className="px-4 py-2.5 text-slate-400">{m.district}, {m.country}</td>
                        <td className="px-4 py-2.5">{m.marketType}</td>
                        <td className="px-4 py-2.5">{m.isActive ? "Active" : "Inactive"}</td>
                        <td className="px-4 py-2.5">
                          <button
                            onClick={() =>
                              runAction(
                                () =>
                                  apiRequest(`/admin/api/markets/${m.id}`, {
                                    method: "PATCH",
                                    body: JSON.stringify({ isActive: !m.isActive }),
                                  }),
                                `Market '${m.code}' updated.`
                              )
                            }
                            className="rounded border border-slate-700 px-2 py-1 text-[11px] hover:bg-slate-800"
                          >
                            {m.isActive ? "Deactivate" : "Activate"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "prices" && (
            <div className="space-y-6">
              <h2 className="text-xl font-bold text-white">Price Management & Verification</h2>
              <form onSubmit={handleManualPrice} className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900 p-5 sm:grid-cols-4">
                <select value={manualPrice.marketCode} onChange={(e) => setManualPrice({ ...manualPrice, marketCode: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white">
                  {marketsList.map((m) => (
                    <option key={m.code} value={m.code}>{m.name} ({m.code})</option>
                  ))}
                </select>
                <select value={manualPrice.commodityCode} onChange={(e) => setManualPrice({ ...manualPrice, commodityCode: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white">
                  {commoditiesList.map((c) => (
                    <option key={c.code} value={c.code}>{c.name}</option>
                  ))}
                </select>
                <input type="date" required value={manualPrice.priceDate} onChange={(e) => setManualPrice({ ...manualPrice, priceDate: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <input placeholder="Currency" value={manualPrice.currency} onChange={(e) => setManualPrice({ ...manualPrice, currency: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <input type="number" step="0.01" required placeholder="Min Price" value={manualPrice.minPrice} onChange={(e) => setManualPrice({ ...manualPrice, minPrice: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <input type="number" step="0.01" required placeholder="Avg Price" value={manualPrice.avgPrice} onChange={(e) => setManualPrice({ ...manualPrice, avgPrice: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <input type="number" step="0.01" required placeholder="Max Price" value={manualPrice.maxPrice} onChange={(e) => setManualPrice({ ...manualPrice, maxPrice: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <input placeholder="Remarks" value={manualPrice.remarks} onChange={(e) => setManualPrice({ ...manualPrice, remarks: e.target.value })} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
                <label className="flex items-center gap-2 text-xs text-slate-300 sm:col-span-2">
                  <input type="checkbox" checked={manualPrice.autoVerify} onChange={(e) => setManualPrice({ ...manualPrice, autoVerify: e.target.checked })} />
                  Verify & publish immediately to /v1/prices
                </label>
                <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white sm:col-span-2">
                  Submit Market Price
                </button>
              </form>

              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-white">Verification Queue & Submissions</div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Market</th>
                      <th className="px-4 py-2.5">Commodity</th>
                      <th className="px-4 py-2.5">Price (Min/Avg/Max)</th>
                      <th className="px-4 py-2.5">Source</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {submissions.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5">{s.priceDate}</td>
                        <td className="px-4 py-2.5 text-white">{s.marketName}</td>
                        <td className="px-4 py-2.5">{s.commodityName}</td>
                        <td className="px-4 py-2.5 font-mono">{s.currency} {s.minPrice} / {s.avgPrice} / {s.maxPrice}</td>
                        <td className="px-4 py-2.5 text-slate-400">{s.sourceCode}</td>
                        <td className="px-4 py-2.5">
                          <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            s.verificationStatus === "verified" ? "bg-emerald-500/20 text-emerald-300" : s.verificationStatus === "pending" ? "bg-amber-500/20 text-amber-300" : "bg-red-500/20 text-red-300"
                          }`}>
                            {s.verificationStatus}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          {s.verificationStatus === "pending" && (
                            <div className="flex gap-1.5">
                              <button
                                onClick={() => runAction(() => apiRequest(`/admin/api/prices/submissions/${s.id}/verify`, { method: "POST", body: JSON.stringify({}) }), "Price verified and published.")}
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] text-white"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Verify
                              </button>
                              <button
                                onClick={() => runAction(() => apiRequest(`/admin/api/prices/submissions/${s.id}/reject`, { method: "POST", body: JSON.stringify({ reason: "Rejected during admin review" }) }), "Submission rejected.")}
                                className="inline-flex items-center gap-1 rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300"
                              >
                                <XCircle className="h-3 w-3" /> Reject
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-white">Immutable Verified History (Latest 200)</div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Market</th>
                      <th className="px-4 py-2.5">Commodity</th>
                      <th className="px-4 py-2.5">Avg Price</th>
                      <th className="px-4 py-2.5">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {historyRows.slice(0, 25).map((h) => (
                      <tr key={h.id}>
                        <td className="px-4 py-2">{h.priceDate}</td>
                        <td className="px-4 py-2 text-white">{h.marketName}</td>
                        <td className="px-4 py-2">{h.commodityName}</td>
                        <td className="px-4 py-2 font-mono text-emerald-300">{h.currency} {h.avgPrice}</td>
                        <td className="px-4 py-2 text-slate-400">{h.sourceCode}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "sources" && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">Data Sources & Collection Runs</h2>
                <button
                  onClick={() => runAction(() => apiRequest("/admin/api/sources/all/run", { method: "POST" }), "All enabled collectors executed.")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  <Play className="h-3.5 w-3.5" /> Run All Collectors Now
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Reliability</th>
                      <th className="px-4 py-3">Last Status</th>
                      <th className="px-4 py-3">Enabled</th>
                      <th className="px-4 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {sources.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5 font-medium text-white">{s.name}</td>
                        <td className="px-4 py-2.5">{s.sourceType}</td>
                        <td className="px-4 py-2.5">{s.reliabilityScore}%</td>
                        <td className="px-4 py-2.5 text-slate-400">{s.lastStatus}</td>
                        <td className="px-4 py-2.5">{s.isEnabled ? "Yes" : "No"}</td>
                        <td className="px-4 py-2.5 flex gap-2">
                          <button
                            onClick={() => runAction(() => apiRequest(`/admin/api/sources/${s.id}`, { method: "PATCH", body: JSON.stringify({ isEnabled: !s.isEnabled }) }), "Source updated.")}
                            className="rounded border border-slate-700 px-2 py-1 text-[11px]"
                          >
                            {s.isEnabled ? "Disable" : "Enable"}
                          </button>
                          <button
                            onClick={() => runAction(() => apiRequest(`/admin/api/sources/${s.code}/run`, { method: "POST" }), `Collector '${s.code}' completed.`)}
                            className="rounded bg-slate-800 px-2 py-1 text-[11px] text-emerald-300"
                          >
                            Run
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-white">Recent Collection Runs</div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Source</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Fetched / Inserted / Dup</th>
                      <th className="px-4 py-2.5">Note / Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {sourceRuns.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2 text-white">{r.sourceCode}</td>
                        <td className="px-4 py-2">{r.status}</td>
                        <td className="px-4 py-2">{r.recordsFetched} / {r.recordsInserted} / {r.duplicatesSkipped}</td>
                        <td className="px-4 py-2 text-slate-400">{r.errorMessage ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "api" && (
            <div className="space-y-6">
              <h2 className="text-xl font-bold text-white">Developers, Keys & Traffic Monitoring</h2>
              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-white">Developers</div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Email</th>
                      <th className="px-4 py-2.5">Role</th>
                      <th className="px-4 py-2.5">Plan</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {developers.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-2 text-white">{d.email}</td>
                        <td className="px-4 py-2">{d.role}</td>
                        <td className="px-4 py-2">
                          <select
                            value={d.planId ?? ""}
                            onChange={(e) => runAction(() => apiRequest(`/admin/api/developers/${d.id}`, { method: "PATCH", body: JSON.stringify({ planId: e.target.value }) }), "Plan updated.")}
                            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                          >
                            {plans.map((p) => (
                              <option key={p.id} value={p.id}>{p.name}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-2">{d.status}</td>
                        <td className="px-4 py-2">
                          <button
                            onClick={() => runAction(() => apiRequest(`/admin/api/developers/${d.id}`, { method: "PATCH", body: JSON.stringify({ status: d.status === "active" ? "suspended" : "active" }) }), "Developer status updated.")}
                            className="rounded border border-slate-700 px-2 py-1 text-[11px]"
                          >
                            {d.status === "active" ? "Suspend" : "Activate"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-white">Issued API Keys</div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Developer</th>
                      <th className="px-4 py-2.5">Prefix</th>
                      <th className="px-4 py-2.5">Env</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {allKeys.map((k) => (
                      <tr key={k.id}>
                        <td className="px-4 py-2 text-white">{k.developerEmail}</td>
                        <td className="px-4 py-2 font-mono text-emerald-300">{k.keyPrefix}...</td>
                        <td className="px-4 py-2">{k.environment}</td>
                        <td className="px-4 py-2">{k.revokedAt ? "Revoked" : "Active"}</td>
                        <td className="px-4 py-2">
                          {!k.revokedAt && (
                            <button
                              onClick={() => runAction(() => apiRequest(`/admin/api/keys/${k.id}/revoke`, { method: "POST", body: JSON.stringify({ reason: "Admin revocation" }) }), "Key revoked.")}
                              className="rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-xs">
                <h3 className="font-semibold text-white">Suspicious Activity Monitor (24h &ge; 3 Auth/Rate Failures)</h3>
                {traffic.suspiciousIps.length ? (
                  <ul className="mt-3 space-y-1.5">
                    {traffic.suspiciousIps.map((ip, i) => (
                      <li key={i} className="flex justify-between rounded bg-slate-950 px-3 py-2 text-red-300">
                        <span>{ip.ipAddress ?? "unknown"}</span>
                        <span>{ip.failedRequests} failed / {ip.totalRequests} total</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-slate-400">No suspicious traffic spikes detected in the past 24 hours.</p>
                )}
              </div>
            </div>
          )}

          {tab === "plans" && (
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-white">Subscription Plans</h2>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {plans.map((p) => (
                  <div key={p.id} className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-xs">
                    <div className="flex justify-between">
                      <span className="font-bold text-white">{p.name}</span>
                      <span className="font-mono text-emerald-300">{p.code}</span>
                    </div>
                    <div className="mt-2 text-lg font-bold text-white">${p.priceMonthlyUsd}/mo</div>
                    <div className="mt-2 text-slate-400">
                      Quota: {p.monthlyQuota.toLocaleString()}/mo · Rate: {p.rateLimitPerMinute}/min · Max Keys: {p.maxKeys}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "forecasts" && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">Forecast Engine & Evaluations</h2>
                <button
                  onClick={() => runAction(() => apiRequest("/admin/api/forecasts/run", { method: "POST" }), "Python forecasting job completed.")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  <Play className="h-3.5 w-3.5" /> Run Forecasting Engine
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Market</th>
                      <th className="px-4 py-2.5">Horizon</th>
                      <th className="px-4 py-2.5">Target Date</th>
                      <th className="px-4 py-2.5">Predicted (95% CI)</th>
                      <th className="px-4 py-2.5">Model</th>
                      <th className="px-4 py-2.5">Published</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {forecastData.forecasts.map((f) => (
                      <tr key={f.id}>
                        <td className="px-4 py-2 text-white">{f.marketName}</td>
                        <td className="px-4 py-2">{f.horizonDays}d</td>
                        <td className="px-4 py-2">{f.targetDate}</td>
                        <td className="px-4 py-2 font-mono text-emerald-300">
                          {f.predictedPrice} ({f.lowerBound} – {f.upperBound})
                        </td>
                        <td className="px-4 py-2">{f.modelName} v{f.modelVersion}</td>
                        <td className="px-4 py-2">
                          <button
                            onClick={() => runAction(() => apiRequest(`/admin/api/forecasts/${f.id}/publish`, { method: "PATCH", body: JSON.stringify({ isPublished: !f.isPublished }) }), "Forecast visibility updated.")}
                            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${f.isPublished ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"}`}
                          >
                            {f.isPublished ? "Published" : "Hidden"}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {forecastData.forecasts.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                          No active forecasts generated yet. Requires sufficient historical price observations.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "settings" && (
            <div className="space-y-6">
              <h2 className="text-xl font-bold text-white">System Settings & Audit Logs</h2>
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-5 text-xs">
                {settingsRows.map((s) => (
                  <div key={s.key} className="flex flex-col justify-between gap-2 rounded bg-slate-950 p-3 sm:flex-row sm:items-center">
                    <div>
                      <div className="font-mono font-bold text-emerald-300">{s.key}</div>
                      <div className="text-slate-400">{s.description}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <code className="rounded bg-slate-900 px-2 py-1 text-slate-200">{JSON.stringify(s.valueJson)}</code>
                      {s.key === "maintenance_mode" && (
                        <button
                          onClick={() =>
                            runAction(
                              () =>
                                apiRequest("/admin/api/settings/maintenance_mode", {
                                  method: "PUT",
                                  body: JSON.stringify({
                                    valueJson: {
                                      enabled: !s.valueJson?.enabled,
                                      message: "Scheduled API maintenance in progress.",
                                    },
                                  }),
                                }),
                              "Maintenance mode toggled."
                            )
                          }
                          className="rounded border border-amber-500/40 px-2.5 py-1 text-amber-300"
                        >
                          Toggle
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold text-white">Admin Audit Logs</div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-2">Time</th>
                      <th className="px-4 py-2">Actor</th>
                      <th className="px-4 py-2">Action</th>
                      <th className="px-4 py-2">Entity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {auditLogs.slice(0, 20).map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2 text-slate-400">{new Date(a.createdAt).toLocaleString()}</td>
                        <td className="px-4 py-2 text-white">{a.actorEmail ?? "system"}</td>
                        <td className="px-4 py-2 font-mono text-amber-300">{a.action}</td>
                        <td className="px-4 py-2">{a.entityType}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
      <div className="text-xs text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-bold text-white">{value}</div>
    </div>
  );
}
