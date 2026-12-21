import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { apiUsageLogs } from "../database/schema";
import { getDb } from "../database";
import { logger } from "../config/logger";

function resolveEndpointGroup(path: string): string {
  const clean = path.split("?")[0] ?? "/";
  const parts = clean.split("/").filter(Boolean);
  if (parts[0] === "v1" && parts[1]) return `/v1/${parts[1]}`;
  return clean;
}

export function attachRequestContext(req: Request, res: Response, next: NextFunction): void {
  const requestId = req.get("X-Request-Id") || randomUUID();
  res.locals.requestId = requestId;
  res.locals.startedAt = Date.now();
  res.setHeader("X-Request-Id", requestId);
  next();
}

export function usageLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.on("finish", () => {
    // Log authenticated or v1 public API traffic
    if (!req.originalUrl.startsWith("/v1")) return;
    const auth = res.locals.apiAuth as { keyId?: string; developerId?: string } | undefined;
    const startedAt = typeof res.locals.startedAt === "number" ? res.locals.startedAt : Date.now();
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const requestId = String(res.locals.requestId ?? randomUUID());
    const errorCode = typeof res.locals.errorCode === "string" ? res.locals.errorCode : null;

    const db = getDb();
    db.insert(apiUsageLogs)
      .values({
        requestId,
        apiKeyId: auth?.keyId ?? null,
        developerId: auth?.developerId ?? null,
        method: req.method,
        path: req.originalUrl.split("?")[0] ?? req.path,
        endpointGroup: resolveEndpointGroup(req.originalUrl),
        statusCode: res.statusCode,
        latencyMs,
        ipAddress: req.ip ?? null,
        userAgent: (req.get("User-Agent") ?? "").slice(0, 250) || null,
        errorCode,
      })
      .catch((err) => {
        logger.warn({ err: err.message }, "Failed to persist API usage log");
      });
  });
  next();
}
