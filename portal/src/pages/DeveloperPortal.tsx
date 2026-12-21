import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Activity,
  BarChart3,
  BookOpen,
  Check,
  Copy,
  CreditCard,
  HelpCircle,
  KeyRound,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  ScrollText,
  Settings,
  Shield,
  Terminal,
  Trash2,
} from "lucide-react";
import { apiRequest, executePlaygroundRequest, type SessionUser } from "../lib/api";

interface ApiKeyItem {
  id: string;
  name: string;
  keyPrefix: string;
  environment: "development" | "production";
  scopes: string[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  status: "active" | "revoked" | "expired";
  totalRequests: number;
  createdAt: string;
}

interface UsageData {
  totalRequests: number;
  requestsToday: number;
  requestsThisMonth: number;
  monthlyQuota: number;
  remainingQuota: number;
  rateLimitPerMinute: number;
  avgLatencyMs: number;
  errorCount: number;
  topEndpoints: Array<{ endpointGroup: string; count: number; avgLatencyMs: number }>;
  dailySeries: Array<{ day: string; requests: number; errors: number }>;
}

interface LogItem {
  id: string;
  requestId: string;
  method: string;
  path: string;
  statusCode: number;
  latencyMs: number;
  errorCode: string | null;
  keyPrefix: string | null;
  createdAt: string;
}

interface PlanItem {
  id: string;
  code: string;
  name: string;
  description: string;
  rateLimitPerMinute: number;
  monthlyQuota: number;
  maxKeys: number;
  allowedEnvironments: string[];
  priceMonthlyUsd: number;
}

type DevTab =
  | "overview"
  | "keys"
  | "usage"
  | "playground"
  | "docs"
  | "endpoints"
  | "plans"
  | "logs"
  | "settings"
  | "support";

const PLAYGROUND_ENDPOINTS = [
  { label: "GET /v1/prices/latest", path: "/v1/prices/latest", defaultParams: "country=Nepal" },
  { label: "GET /v1/prices/birtamode", path: "/v1/prices/birtamode", defaultParams: "" },
  { label: "GET /v1/prices/nepal", path: "/v1/prices/nepal", defaultParams: "" },
  { label: "GET /v1/prices/international", path: "/v1/prices/international", defaultParams: "" },
  { label: "GET /v1/prices/history", path: "/v1/prices/history", defaultParams: "limit=20&sortOrder=desc" },
  { label: "GET /v1/markets", path: "/v1/markets", defaultParams: "active=true" },
  { label: "GET /v1/commodities", path: "/v1/commodities", defaultParams: "" },
  { label: "GET /v1/forecasts", path: "/v1/forecasts", defaultParams: "horizon=30" },
  { label: "GET /v1/sources", path: "/v1/sources", defaultParams: "" },
  { label: "GET /v1/status", path: "/v1/status", defaultParams: "" },
];

export function DeveloperPortal({
  user,
  onUserUpdated,
  onLogout,
  onNavigate,
}: {
  user: SessionUser;
  onUserUpdated: (u: SessionUser) => void;
  onLogout: () => void;
  onNavigate: (route: string) => void;
}) {
  const [tab, setTab] = useState<DevTab>("overview");
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [usage, setUsage] = useState<UsageData | null>(null);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [apiStatus, setApiStatus] = useState<string>("checking...");
  const [error, setError] = useState<string | null>(null);

  // Key creation state
  const [keyName, setKeyName] = useState("");
  const [keyEnv, setKeyEnv] = useState<"development" | "production">("development");
  const [expiresDays, setExpiresDays] = useState("90");
  const [revealedKey, setRevealedKey] = useState<{ name: string; rawKey: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Playground state
  const [pgEndpoint, setPgEndpoint] = useState(PLAYGROUND_ENDPOINTS[0].path);
  const [pgQuery, setPgQuery] = useState(PLAYGROUND_ENDPOINTS[0].defaultParams);
  const [pgApiKey, setPgApiKey] = useState("");
  const [pgLoading, setPgLoading] = useState(false);
  const [pgResult, setPgResult] = useState<{
    status: number;
    latencyMs: number;
    headers: Record<string, string>;
    body: unknown;
  } | null>(null);

  // Settings state
  const [fullName, setFullName] = useState(user.fullName);
  const [organization, setOrganization] = useState(user.organization ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [k, u, l, p, st] = await Promise.all([
        apiRequest<ApiKeyItem[]>("/portal/api/keys"),
        apiRequest<UsageData>("/portal/api/usage"),
        apiRequest<LogItem[]>("/portal/api/logs?limit=40"),
        apiRequest<PlanItem[]>("/portal/api/plans"),
        fetch("/v1/status").then((r) => r.json()).catch(() => null),
      ]);
      setKeys(k);
      setUsage(u);
      setLogs(l);
      setPlans(p);
      setApiStatus(st?.data?.status ?? "unknown");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load developer data");
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const created = await apiRequest<{ name: string; rawKey: string }>("/portal/api/keys", {
        method: "POST",
        body: JSON.stringify({
          name: keyName,
          environment: keyEnv,
          expiresInDays: expiresDays ? Number(expiresDays) : undefined,
        }),
      });
      setRevealedKey({ name: created.name, rawKey: created.rawKey });
      setPgApiKey(created.rawKey);
      setKeyName("");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create key");
    }
  }

  async function handleRotateKey(id: string) {
    setError(null);
    try {
      const rotated = await apiRequest<{ name: string; rawKey: string }>(`/portal/api/keys/${id}/rotate`, {
        method: "POST",
      });
      setRevealedKey({ name: rotated.name, rawKey: rotated.rawKey });
      setPgApiKey(rotated.rawKey);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rotate key");
    }
  }

  async function handleRevokeKey(id: string) {
    setError(null);
    try {
      await apiRequest(`/portal/api/keys/${id}/revoke`, {
        method: "POST",
        body: JSON.stringify({ reason: "Revoked from Developer Portal" }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke key");
    }
  }

  async function handleRunPlayground(e: FormEvent) {
    e.preventDefault();
    setPgLoading(true);
    try {
      const qs = pgQuery.trim() ? `?${pgQuery.trim().replace(/^\?/, "")}` : "";
      const result = await executePlaygroundRequest(`${pgEndpoint}${qs}`, pgApiKey);
      setPgResult(result);
      await loadData();
    } finally {
      setPgLoading(false);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSettingsMsg(null);
    setError(null);
    try {
      const updated = await apiRequest<SessionUser>("/portal/api/me", {
        method: "PATCH",
        body: JSON.stringify({
          fullName,
          organization: organization || null,
          ...(newPassword ? { currentPassword, newPassword } : {}),
        }),
      });
      onUserUpdated({ ...user, ...updated });
      setCurrentPassword("");
      setNewPassword("");
      setSettingsMsg("Account settings saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update account");
    }
  }

  const navItems: Array<{ id: DevTab; label: string; icon: typeof Activity }> = [
    { id: "overview", label: "Overview", icon: Activity },
    { id: "keys", label: "API Keys", icon: KeyRound },
    { id: "usage", label: "API Usage", icon: BarChart3 },
    { id: "playground", label: "API Playground", icon: Terminal },
    { id: "endpoints", label: "Endpoints", icon: ScrollText },
    { id: "docs", label: "API Docs", icon: BookOpen },
    { id: "plans", label: "Subscription Plans", icon: CreditCard },
    { id: "logs", label: "Request Logs", icon: ScrollText },
    { id: "settings", label: "Account Settings", icon: Settings },
    { id: "support", label: "Support", icon: HelpCircle },
  ];

  const baseUrl = `${window.location.origin}/v1`;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/90 px-6 py-3">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => onNavigate("/")} className="text-sm font-bold text-white hover:text-emerald-400">
              Cardamom Market API
            </button>
            <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-xs font-medium text-emerald-300">
              Developer Portal
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-slate-400 sm:inline">
              {user.email} · <strong className="text-emerald-300">{user.planName}</strong>
            </span>
            {user.role === "admin" && (
              <button
                onClick={() => onNavigate("/admin")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
              >
                <Shield className="h-3.5 w-3.5" /> Admin Dashboard
              </button>
            )}
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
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
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                    active
                      ? "bg-emerald-600/20 text-emerald-300 ring-1 ring-emerald-500/40"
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
          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          {revealedKey && (
            <div className="rounded-xl border border-emerald-500/50 bg-emerald-950/50 p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-bold text-emerald-300">
                    New API Key Created: {revealedKey.name}
                  </div>
                  <p className="mt-1 text-xs text-slate-300">
                    Copy this key now. For security, it is stored as a cryptographic hash and will never be shown again.
                  </p>
                  <code className="mt-2 block rounded bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-300">
                    {revealedKey.rawKey}
                  </code>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(revealedKey.rawKey);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <button
                    onClick={() => setRevealedKey(null)}
                    className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === "overview" && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">Developer Overview</h2>
                <button
                  onClick={() => loadData()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard label="Total API Requests" value={String(usage?.totalRequests ?? 0)} />
                <StatCard label="Requests Today" value={String(usage?.requestsToday ?? 0)} />
                <StatCard
                  label="Requests This Month"
                  value={`${usage?.requestsThisMonth ?? 0} / ${usage?.monthlyQuota ?? 0}`}
                />
                <StatCard
                  label="Remaining Quota"
                  value={String(usage?.remainingQuota ?? 0)}
                  accent="emerald"
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                  <h3 className="text-sm font-semibold text-white">API Status & Rate Limits</h3>
                  <dl className="mt-4 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-slate-400">API Service Status</dt>
                      <dd className="font-semibold uppercase text-emerald-400">{apiStatus}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-400">Current Plan</dt>
                      <dd className="font-semibold text-white">{user.planName}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-400">Rate Limit</dt>
                      <dd className="font-semibold text-white">{usage?.rateLimitPerMinute ?? user.rateLimitPerMinute} req/min</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-400">Avg Latency</dt>
                      <dd className="font-semibold text-white">{usage?.avgLatencyMs ?? 0} ms</dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                  <h3 className="text-sm font-semibold text-white">Most Used Endpoints</h3>
                  {usage?.topEndpoints.length ? (
                    <ul className="mt-3 space-y-2 text-xs">
                      {usage.topEndpoints.map((ep) => (
                        <li key={ep.endpointGroup} className="flex items-center justify-between rounded bg-slate-950 px-3 py-2">
                          <code className="text-emerald-300">{ep.endpointGroup}</code>
                          <span className="text-slate-300">
                            {ep.count} reqs ({ep.avgLatencyMs} ms)
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-4 text-xs text-slate-400">No requests recorded yet. Try the API Playground!</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "keys" && (
            <div className="space-y-6">
              <h2 className="text-xl font-bold text-white">API Key Management</h2>
              <form onSubmit={handleCreateKey} className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900 p-5 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs text-slate-400">Key Name</label>
                  <input
                    required
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    placeholder="e.g. Production Backend Server"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Environment</label>
                  <select
                    value={keyEnv}
                    onChange={(e) => setKeyEnv(e.target.value as "development" | "production")}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="development">Development (cm_test_)</option>
                    <option value="production">Production (cm_live_)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Expires (Days)</label>
                  <input
                    type="number"
                    min="1"
                    max="730"
                    value={expiresDays}
                    onChange={(e) => setExpiresDays(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div className="sm:col-span-4">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <Plus className="h-3.5 w-3.5" /> Generate API Key
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Prefix</th>
                      <th className="px-4 py-3">Env</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Requests</th>
                      <th className="px-4 py-3">Last Used</th>
                      <th className="px-4 py-3">Expires</th>
                      <th className="px-4 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {keys.map((k) => (
                      <tr key={k.id}>
                        <td className="px-4 py-3 font-medium text-white">{k.name}</td>
                        <td className="px-4 py-3 font-mono text-emerald-300">{k.keyPrefix}...</td>
                        <td className="px-4 py-3">{k.environment}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                              k.status === "active"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-red-500/20 text-red-300"
                            }`}
                          >
                            {k.status}
                          </span>
                        </td>
                        <td className="px-4 py-3">{k.totalRequests}</td>
                        <td className="px-4 py-3 text-slate-400">
                          {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never"}
                        </td>
                        <td className="px-4 py-3 text-slate-400">
                          {k.expiresAt ? new Date(k.expiresAt).toLocaleDateString() : "Never"}
                        </td>
                        <td className="px-4 py-3">
                          {k.status === "active" && (
                            <div className="flex gap-2">
                              <button
                                onClick={() => handleRotateKey(k.id)}
                                className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                              >
                                <RefreshCw className="h-3 w-3" /> Rotate
                              </button>
                              <button
                                onClick={() => handleRevokeKey(k.id)}
                                className="inline-flex items-center gap-1 rounded border border-red-500/40 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
                              >
                                <Trash2 className="h-3 w-3" /> Revoke
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {keys.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                          No API keys generated yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "usage" && (
            <div className="space-y-6">
              <h2 className="text-xl font-bold text-white">API Usage Analytics</h2>
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard label="Requests This Month" value={String(usage?.requestsThisMonth ?? 0)} />
                <StatCard label="Average Latency" value={`${usage?.avgLatencyMs ?? 0} ms`} />
                <StatCard label="4xx/5xx Responses" value={String(usage?.errorCount ?? 0)} />
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                <h3 className="text-sm font-semibold text-white">Daily Request Volume (Last 14 Days)</h3>
                {usage?.dailySeries.length ? (
                  <div className="mt-4 space-y-2">
                    {usage.dailySeries.map((d) => {
                      const max = Math.max(...usage.dailySeries.map((x) => x.requests), 1);
                      const pct = Math.max(4, Math.round((d.requests / max) * 100));
                      return (
                        <div key={d.day} className="flex items-center gap-3 text-xs">
                          <span className="w-24 font-mono text-slate-400">{d.day}</span>
                          <div className="h-4 flex-1 rounded bg-slate-950">
                            <div className="h-4 rounded bg-emerald-500/70" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="w-20 text-right text-slate-200">{d.requests} req</span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-4 text-xs text-slate-400">No API requests recorded in the past 14 days.</p>
                )}
              </div>
            </div>
          )}

          {tab === "playground" && (
            <div className="space-y-5">
              <h2 className="text-xl font-bold text-white">Live API Playground</h2>
              <p className="text-xs text-slate-400">
                Requests execute directly against the live backend <code className="text-emerald-300">/v1/*</code> endpoints using your API key.
              </p>
              <form onSubmit={handleRunPlayground} className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Endpoint</label>
                    <select
                      value={pgEndpoint}
                      onChange={(e) => {
                        const chosen = PLAYGROUND_ENDPOINTS.find((x) => x.path === e.target.value);
                        setPgEndpoint(e.target.value);
                        setPgQuery(chosen?.defaultParams ?? "");
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    >
                      {PLAYGROUND_ENDPOINTS.map((ep) => (
                        <option key={ep.path} value={ep.path}>
                          {ep.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-400">Query Parameters</label>
                    <input
                      value={pgQuery}
                      onChange={(e) => setPgQuery(e.target.value)}
                      placeholder="market=birtamode&limit=10"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">API Key (X-API-Key)</label>
                  <input
                    value={pgApiKey}
                    onChange={(e) => setPgApiKey(e.target.value)}
                    placeholder="Paste your cm_test_... or cm_live_... key"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-300"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pgLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Play className="h-3.5 w-3.5" /> {pgLoading ? "Sending..." : "Send Live Request"}
                </button>
              </form>

              {pgResult && (
                <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-5">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span
                      className={`rounded px-2 py-0.5 font-bold ${
                        pgResult.status < 300
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-red-500/20 text-red-300"
                      }`}
                    >
                      HTTP {pgResult.status}
                    </span>
                    <span className="text-slate-400">{pgResult.latencyMs} ms</span>
                    {pgResult.headers["x-ratelimit-remaining"] && (
                      <span className="text-slate-400">
                        Rate Remaining: {pgResult.headers["x-ratelimit-remaining"]}/{pgResult.headers["x-ratelimit-limit"]}
                      </span>
                    )}
                    {pgResult.headers["x-quota-remaining"] && (
                      <span className="text-slate-400">
                        Monthly Quota Remaining: {pgResult.headers["x-quota-remaining"]}
                      </span>
                    )}
                  </div>
                  <pre className="max-h-96 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs text-slate-200">
                    {JSON.stringify(pgResult.body, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}

          {tab === "endpoints" && (
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-white">Available REST Endpoints (v1)</h2>
              <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900 text-xs">
                {[
                  ["GET", "/v1/markets", "List active Nepal & international cardamom markets"],
                  ["GET", "/v1/markets/:id", "Get market metadata by UUID or code (e.g. birtamode)"],
                  ["GET", "/v1/commodities", "List supported cardamom varieties and grades"],
                  ["GET", "/v1/prices/latest", "Latest verified prices across markets"],
                  ["GET", "/v1/prices/birtamode", "Verified spot prices for Birtamode Export Terminal"],
                  ["GET", "/v1/prices/nepal", "Verified prices across Nepal trading hubs"],
                  ["GET", "/v1/prices/international", "Verified international benchmark prices"],
                  ["GET", "/v1/prices/history", "Filterable immutable historical price observations"],
                  ["GET", "/v1/forecasts", "Backtested 7–90 day price forecasts with confidence intervals"],
                  ["GET", "/v1/sources", "Data sources and reliability scores"],
                  ["GET", "/v1/status", "Public service & database health check"],
                ].map(([method, path, desc]) => (
                  <div key={path} className="flex flex-col justify-between gap-2 px-4 py-3 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-3">
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono font-bold text-emerald-300">
                        {method}
                      </span>
                      <code className="font-mono text-white">{path}</code>
                    </div>
                    <span className="text-slate-400">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "docs" && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">API Documentation</h2>
                <a
                  href="/docs"
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  Open Interactive Swagger UI
                </a>
              </div>
              <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5 text-xs">
                <div>
                  <h3 className="font-semibold text-white">cURL</h3>
                  <pre className="mt-2 overflow-x-auto rounded bg-slate-950 p-3 text-emerald-300">
{`curl -H "Authorization: Bearer YOUR_API_KEY" "${baseUrl}/prices/birtamode"`}
                  </pre>
                </div>
                <div>
                  <h3 className="font-semibold text-white">JavaScript (fetch)</h3>
                  <pre className="mt-2 overflow-x-auto rounded bg-slate-950 p-3 text-emerald-300">
{`const res = await fetch("${baseUrl}/prices/latest?country=Nepal", {
  headers: { "X-API-Key": process.env.CARDAMOM_API_KEY }
});
const { data, meta } = await res.json();`}
                  </pre>
                </div>
                <div>
                  <h3 className="font-semibold text-white">Python (requests)</h3>
                  <pre className="mt-2 overflow-x-auto rounded bg-slate-950 p-3 text-emerald-300">
{`import os, requests
res = requests.get(
    "${baseUrl}/prices/history",
    params={"market": "birtamode", "limit": 30},
    headers={"Authorization": f"Bearer {os.environ['CARDAMOM_API_KEY']}"},
    timeout=10,
)
print(res.json())`}
                  </pre>
                </div>
              </div>
            </div>
          )}

          {tab === "plans" && (
            <div className="space-y-5">
              <h2 className="text-xl font-bold text-white">Subscription Plans</h2>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                {plans.map((p) => {
                  const isCurrent = p.code === user.planCode;
                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl border p-5 ${
                        isCurrent ? "border-emerald-500 bg-emerald-950/20" : "border-slate-800 bg-slate-900"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-white">{p.name}</h3>
                        {isCurrent && (
                          <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <div className="mt-2 text-2xl font-extrabold text-white">${p.priceMonthlyUsd}/mo</div>
                      <p className="mt-2 text-xs text-slate-400">{p.description}</p>
                      <ul className="mt-4 space-y-1.5 text-xs text-slate-300">
                        <li>• {p.monthlyQuota.toLocaleString()} requests/month</li>
                        <li>• {p.rateLimitPerMinute} requests/minute</li>
                        <li>• Up to {p.maxKeys} active API keys</li>
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "logs" && (
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-white">Recent Request Logs</h2>
              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Time</th>
                      <th className="px-4 py-3">Method</th>
                      <th className="px-4 py-3">Path</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Latency</th>
                      <th className="px-4 py-3">Key</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {logs.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-2.5 text-slate-400">{new Date(l.createdAt).toLocaleString()}</td>
                        <td className="px-4 py-2.5 font-mono text-white">{l.method}</td>
                        <td className="px-4 py-2.5 font-mono text-emerald-300">{l.path}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded px-1.5 py-0.5 font-semibold ${
                              l.statusCode < 400 ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"
                            }`}
                          >
                            {l.statusCode}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">{l.latencyMs} ms</td>
                        <td className="px-4 py-2.5 font-mono text-slate-400">{l.keyPrefix ?? "—"}</td>
                      </tr>
                    ))}
                    {logs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                          No requests logged yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "settings" && (
            <div className="max-w-xl space-y-4">
              <h2 className="text-xl font-bold text-white">Account Settings</h2>
              {settingsMsg && (
                <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                  {settingsMsg}
                </div>
              )}
              <form onSubmit={handleSaveSettings} className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Email</label>
                  <input disabled value={user.email} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-500" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Full Name</label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Organization</label>
                  <input
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <hr className="border-slate-800" />
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Current Password (only to change password)</label>
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">New Password (min 12 chars)</label>
                  <input
                    type="password"
                    minLength={12}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">
                  Save Changes
                </button>
              </form>
            </div>
          )}

          {tab === "support" && (
            <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-6 text-xs text-slate-300">
              <h2 className="text-xl font-bold text-white">Developer Support & Data Policy</h2>
              <p>
                <strong>Data Authenticity Guarantee:</strong> All prices returned by <code>/v1/prices/*</code> are admin-verified observations
                from official boards, partner desks, or authorized feeds. Unverified drafts are never published as verified rates.
              </p>
              <p>
                <strong>Rate Limit & Quota Headers:</strong> Inspect <code>X-RateLimit-Remaining</code> and <code>X-Quota-Remaining</code> on
                every API response. For enterprise quotas or partner submission scopes (<code>partner:write</code>), contact{" "}
                <span className="text-emerald-300">support@cardamomapi.local</span>.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function StatCard({ label, value, accent }: { label: string; value: string; accent?: "emerald" }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
      <div className="text-xs text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${accent === "emerald" ? "text-emerald-400" : "text-white"}`}>{value}</div>
    </div>
  );
}
