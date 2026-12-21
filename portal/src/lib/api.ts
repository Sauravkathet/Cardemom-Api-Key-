export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  organization: string | null;
  role: "developer" | "admin";
  status: string;
  emailVerified?: boolean;
  planCode: string;
  planName: string;
  rateLimitPerMinute?: number;
  monthlyQuota?: number;
  maxKeys?: number;
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("cm_portal_token");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: "include",
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new ApiClientError(
      res.status,
      json?.error?.code ?? "HTTP_ERROR",
      json?.error?.message ?? `Request failed (${res.status})`
    );
  }
  return json.data as T;
}

export async function executePlaygroundRequest(
  path: string,
  apiKey: string
): Promise<{
  status: number;
  latencyMs: number;
  headers: Record<string, string>;
  body: unknown;
}> {
  const started = performance.now();
  const headers: Record<string, string> = {};
  if (apiKey.trim()) {
    headers["X-API-Key"] = apiKey.trim();
  }
  const res = await fetch(path, { method: "GET", headers });
  const latencyMs = Math.round(performance.now() - started);
  const resHeaders: Record<string, string> = {};
  for (const h of ["x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "x-quota-limit", "x-quota-remaining", "x-request-id"]) {
    const val = res.headers.get(h);
    if (val) resHeaders[h] = val;
  }
  const body = await res.json().catch(() => ({ raw: "Non-JSON response" }));
  return { status: res.status, latencyMs, headers: resHeaders, body };
}
