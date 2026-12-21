import { Router, type Request, type Response } from "express";
import { and, asc, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  apiDevelopers,
  apiKeys,
  apiPlans,
  apiUsageLogs,
  developerSessions,
} from "../../database/schema";
import { getDb } from "../../database";
import {
  generateApiKey,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from "../../utils/crypto";
import { badRequest, conflict, forbidden, notFound, unauthorized } from "../../utils/errors";
import { sendSuccess } from "../../utils/response";
import { extractSessionToken, requireSession, type SessionUser } from "../../middleware/session-auth";
import { ipRateLimit } from "../../middleware/ip-rate-limit";

const router = Router();

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12, "Password must be at least 12 characters").max(128),
  fullName: z.string().trim().min(2).max(120),
  organization: z.string().trim().max(160).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

function setSessionCookie(res: Response, token: string): void {
  res.cookie("cm_session", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 86400_000,
    path: "/",
  });
}

router.post("/auth/register", ipRateLimit("portal_auth", 15, 60), async (req: Request, res: Response) => {
  const input = registerSchema.parse(req.body);
  const db = getDb();
  const email = input.email.toLowerCase();

  const [freePlan] = await db.select().from(apiPlans).where(eq(apiPlans.code, "free"));
  const passwordHash = await hashPassword(input.password);
  const rawToken = generateSessionToken();
  const tokenDigest = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 86400_000);

  const created = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: apiDevelopers.id })
      .from(apiDevelopers)
      .where(eq(apiDevelopers.email, email));
    if (existing) return null;

    const [dev] = await tx
      .insert(apiDevelopers)
      .values({
        email,
        passwordHash,
        fullName: input.fullName,
        organization: input.organization ?? null,
        role: "developer",
        status: "active",
        emailVerified: false,
        planId: freePlan?.id ?? null,
      })
      .returning();

    await tx.insert(developerSessions).values({
      tokenDigest,
      developerId: dev.id,
      expiresAt,
      ipAddress: req.ip ?? null,
      userAgent: (req.get("User-Agent") ?? "").slice(0, 250) || null,
    });

    return dev;
  });

  if (!created) {
    throw conflict("An account with this email already exists.", "EMAIL_EXISTS");
  }

  setSessionCookie(res, rawToken);
  sendSuccess(
    res,
    {
      token: rawToken,
      user: {
        id: created.id,
        email: created.email,
        fullName: created.fullName,
        organization: created.organization,
        role: created.role,
        status: created.status,
        planCode: freePlan?.code ?? "free",
        planName: freePlan?.name ?? "Developer Free",
      },
    },
    { statusCode: 201 }
  );
});

router.post("/auth/login", ipRateLimit("portal_auth", 15, 60), async (req: Request, res: Response) => {
  const input = loginSchema.parse(req.body);
  const db = getDb();
  const email = input.email.toLowerCase();

  const [row] = await db
    .select({
      dev: apiDevelopers,
      planCode: apiPlans.code,
      planName: apiPlans.name,
    })
    .from(apiDevelopers)
    .leftJoin(apiPlans, eq(apiDevelopers.planId, apiPlans.id))
    .where(eq(apiDevelopers.email, email));

  const dummyHash = `${"0".repeat(32)}:${"0".repeat(128)}`;
  const valid = await verifyPassword(input.password, row?.dev.passwordHash ?? dummyHash);
  if (!row || !valid) {
    throw unauthorized("Invalid email or password.", "INVALID_CREDENTIALS");
  }
  if (row.dev.status !== "active") {
    throw forbidden("This account is currently suspended.", "ACCOUNT_SUSPENDED");
  }

  const rawToken = generateSessionToken();
  await db.insert(developerSessions).values({
    tokenDigest: hashSessionToken(rawToken),
    developerId: row.dev.id,
    expiresAt: new Date(Date.now() + 7 * 86400_000),
    ipAddress: req.ip ?? null,
    userAgent: (req.get("User-Agent") ?? "").slice(0, 250) || null,
  });

  setSessionCookie(res, rawToken);
  sendSuccess(res, {
    token: rawToken,
    user: {
      id: row.dev.id,
      email: row.dev.email,
      fullName: row.dev.fullName,
      organization: row.dev.organization,
      role: row.dev.role,
      status: row.dev.status,
      planCode: row.planCode ?? "free",
      planName: row.planName ?? "Developer Free",
    },
  });
});

router.post("/auth/logout", async (req: Request, res: Response) => {
  const token = extractSessionToken(req);
  if (token) {
    const db = getDb();
    await db.delete(developerSessions).where(eq(developerSessions.tokenDigest, hashSessionToken(token)));
  }
  res.clearCookie("cm_session", { path: "/" });
  sendSuccess(res, { loggedOut: true });
});

router.get("/plans", async (_req: Request, res: Response) => {
  const db = getDb();
  const rows = await db
    .select({
      id: apiPlans.id,
      code: apiPlans.code,
      name: apiPlans.name,
      description: apiPlans.description,
      rateLimitPerMinute: apiPlans.rateLimitPerMinute,
      monthlyQuota: apiPlans.monthlyQuota,
      maxKeys: apiPlans.maxKeys,
      allowedEnvironments: apiPlans.allowedEnvironments,
      priceMonthlyUsd: apiPlans.priceMonthlyUsd,
    })
    .from(apiPlans)
    .where(and(eq(apiPlans.isActive, true), sql`${apiPlans.code} <> 'internal'`))
    .orderBy(asc(apiPlans.monthlyQuota));

  sendSuccess(res, rows.map((r) => ({ ...r, priceMonthlyUsd: Number(r.priceMonthlyUsd) })));
});

router.get("/me", requireSession, async (_req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  sendSuccess(res, user);
});

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  organization: z.string().trim().max(160).nullable().optional(),
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: z.string().min(12).max(128).optional(),
});

router.patch("/me", requireSession, async (req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const input = updateProfileSchema.parse(req.body);
  const db = getDb();

  const updates: Partial<typeof apiDevelopers.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.fullName !== undefined) updates.fullName = input.fullName;
  if (input.organization !== undefined) updates.organization = input.organization;

  if (input.newPassword) {
    if (!input.currentPassword) {
      throw badRequest("currentPassword is required to change password.", "CURRENT_PASSWORD_REQUIRED");
    }
    const [row] = await db.select().from(apiDevelopers).where(eq(apiDevelopers.id, user.id));
    if (!row || !(await verifyPassword(input.currentPassword, row.passwordHash))) {
      throw forbidden("Current password is incorrect.", "INVALID_PASSWORD");
    }
    updates.passwordHash = await hashPassword(input.newPassword);
  }

  const [updated] = await db
    .update(apiDevelopers)
    .set(updates)
    .where(eq(apiDevelopers.id, user.id))
    .returning({
      id: apiDevelopers.id,
      email: apiDevelopers.email,
      fullName: apiDevelopers.fullName,
      organization: apiDevelopers.organization,
      role: apiDevelopers.role,
      status: apiDevelopers.status,
    });

  sendSuccess(res, updated);
});

router.get("/keys", requireSession, async (_req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const db = getDb();

  const rows = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      environment: apiKeys.environment,
      scopes: apiKeys.scopes,
      rateLimitPerMinOverride: apiKeys.rateLimitPerMinOverride,
      expiresAt: apiKeys.expiresAt,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
      revokeReason: apiKeys.revokeReason,
      createdAt: apiKeys.createdAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.developerId, user.id))
    .orderBy(desc(apiKeys.createdAt));

  // Per-key request count
  const keyCounts = await db
    .select({
      apiKeyId: apiUsageLogs.apiKeyId,
      totalRequests: sql<number>`count(*)::int`,
    })
    .from(apiUsageLogs)
    .where(eq(apiUsageLogs.developerId, user.id))
    .groupBy(apiUsageLogs.apiKeyId);

  const countMap = new Map(keyCounts.map((k) => [k.apiKeyId, k.totalRequests]));

  sendSuccess(
    res,
    rows.map((k) => ({
      ...k,
      status: k.revokedAt
        ? "revoked"
        : k.expiresAt && k.expiresAt.getTime() <= Date.now()
        ? "expired"
        : "active",
      totalRequests: countMap.get(k.id) ?? 0,
    }))
  );
});

const createKeySchema = z.object({
  name: z.string().trim().min(2).max(80),
  environment: z.enum(["development", "production"]).default("development"),
  scopes: z
    .array(z.enum(["market:read", "prices:read", "forecasts:read", "partner:write"]))
    .min(1)
    .default(["market:read", "prices:read", "forecasts:read"]),
  expiresInDays: z.coerce.number().int().min(1).max(730).optional(),
});

router.post("/keys", requireSession, async (req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const input = createKeySchema.parse(req.body);
  const db = getDb();

  const [plan] = user.planId
    ? await db.select().from(apiPlans).where(eq(apiPlans.id, user.planId))
    : [];
  const allowedEnvs = plan?.allowedEnvironments ?? ["development", "production"];
  if (!allowedEnvs.includes(input.environment)) {
    throw forbidden(`Your plan does not allow '${input.environment}' keys.`, "ENV_NOT_ALLOWED");
  }

  if (input.scopes.includes("partner:write") && user.role !== "admin" && user.planCode !== "enterprise" && user.planCode !== "internal") {
    throw forbidden("partner:write scope requires Enterprise plan or Admin role.", "SCOPE_NOT_ALLOWED");
  }

  const [activeCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(apiKeys)
    .where(and(eq(apiKeys.developerId, user.id), isNull(apiKeys.revokedAt)));

  if ((activeCountRow?.count ?? 0) >= (plan?.maxKeys ?? user.maxKeys)) {
    throw conflict(
      `Active API key limit (${plan?.maxKeys ?? user.maxKeys}) reached for your current plan. Revoke an unused key first.`,
      "KEY_LIMIT_REACHED"
    );
  }

  const { rawKey, keyPrefix, keyHash } = generateApiKey(input.environment);
  const expiresAt = input.expiresInDays
    ? new Date(Date.now() + input.expiresInDays * 86400_000)
    : null;

  const [created] = await db
    .insert(apiKeys)
    .values({
      developerId: user.id,
      name: input.name,
      keyPrefix,
      keyHash,
      environment: input.environment,
      scopes: input.scopes,
      expiresAt,
    })
    .returning({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      environment: apiKeys.environment,
      scopes: apiKeys.scopes,
      expiresAt: apiKeys.expiresAt,
      createdAt: apiKeys.createdAt,
    });

  sendSuccess(
    res,
    {
      ...created,
      rawKey, // Shown once only!
      warning: "Copy and store this API key securely now. It will never be displayed again.",
    },
    { statusCode: 201 }
  );
});

router.post("/keys/:id/rotate", requireSession, async (req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const keyId = String(req.params.id);
  const db = getDb();

  const [existing] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.developerId, user.id)));

  if (!existing) throw notFound("API key not found", "KEY_NOT_FOUND");
  if (existing.revokedAt) throw conflict("Cannot rotate an already revoked key", "KEY_REVOKED");

  const envType = existing.environment === "production" ? "production" : "development";
  const { rawKey, keyPrefix, keyHash } = generateApiKey(envType);

  const created = await db.transaction(async (tx) => {
    await tx
      .update(apiKeys)
      .set({ revokedAt: new Date(), revokeReason: "Rotated by developer" })
      .where(eq(apiKeys.id, existing.id));

    const [nextKey] = await tx
      .insert(apiKeys)
      .values({
        developerId: user.id,
        name: existing.name,
        keyPrefix,
        keyHash,
        environment: existing.environment,
        scopes: existing.scopes,
        rateLimitPerMinOverride: existing.rateLimitPerMinOverride,
        expiresAt: existing.expiresAt,
      })
      .returning({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        environment: apiKeys.environment,
        scopes: apiKeys.scopes,
        expiresAt: apiKeys.expiresAt,
        createdAt: apiKeys.createdAt,
      });

    return nextKey;
  });

  sendSuccess(res, {
    ...created,
    rawKey,
    rotatedFromId: existing.id,
    warning: "Store the new API key securely now. The previous key has been revoked immediately.",
  });
});

router.post("/keys/:id/revoke", requireSession, async (req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const keyId = String(req.params.id);
  const reason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 200) : "Revoked by developer";
  const db = getDb();

  const [existing] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.developerId, user.id)));

  if (!existing) throw notFound("API key not found", "KEY_NOT_FOUND");
  if (existing.revokedAt) {
    sendSuccess(res, { id: existing.id, status: "revoked", revokedAt: existing.revokedAt });
    return;
  }

  const [updated] = await db
    .update(apiKeys)
    .set({ revokedAt: new Date(), revokeReason: reason })
    .where(eq(apiKeys.id, existing.id))
    .returning({ id: apiKeys.id, revokedAt: apiKeys.revokedAt, revokeReason: apiKeys.revokeReason });

  sendSuccess(res, { ...updated, status: "revoked" });
});

router.get("/usage", requireSession, async (_req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const db = getDb();

  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const last14Days = new Date(Date.now() - 14 * 86400_000);

  const [totals] = await db
    .select({
      totalRequests: sql<number>`count(*)::int`,
      errorCount: sql<number>`count(*) filter (where ${apiUsageLogs.statusCode} >= 400)::int`,
      avgLatencyMs: sql<number>`coalesce(round(avg(${apiUsageLogs.latencyMs}))::int, 0)`,
    })
    .from(apiUsageLogs)
    .where(eq(apiUsageLogs.developerId, user.id));

  const [todayRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(apiUsageLogs)
    .where(and(eq(apiUsageLogs.developerId, user.id), gte(apiUsageLogs.createdAt, todayStart)));

  const [monthRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(apiUsageLogs)
    .where(and(eq(apiUsageLogs.developerId, user.id), gte(apiUsageLogs.createdAt, monthStart)));

  const topEndpoints = await db
    .select({
      endpointGroup: apiUsageLogs.endpointGroup,
      count: sql<number>`count(*)::int`,
      avgLatencyMs: sql<number>`coalesce(round(avg(${apiUsageLogs.latencyMs}))::int, 0)`,
    })
    .from(apiUsageLogs)
    .where(eq(apiUsageLogs.developerId, user.id))
    .groupBy(apiUsageLogs.endpointGroup)
    .orderBy(desc(sql`count(*)`))
    .limit(8);

  const dailySeries = await db
    .select({
      day: sql<string>`to_char(${apiUsageLogs.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
      requests: sql<number>`count(*)::int`,
      errors: sql<number>`count(*) filter (where ${apiUsageLogs.statusCode} >= 400)::int`,
    })
    .from(apiUsageLogs)
    .where(and(eq(apiUsageLogs.developerId, user.id), gte(apiUsageLogs.createdAt, last14Days)))
    .groupBy(sql`to_char(${apiUsageLogs.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`)
    .orderBy(sql`to_char(${apiUsageLogs.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`);

  const requestsThisMonth = monthRow?.count ?? 0;
  const remainingQuota = Math.max(0, user.monthlyQuota - requestsThisMonth);

  sendSuccess(res, {
    totalRequests: totals?.totalRequests ?? 0,
    requestsToday: todayRow?.count ?? 0,
    requestsThisMonth,
    monthlyQuota: user.monthlyQuota,
    remainingQuota,
    rateLimitPerMinute: user.rateLimitPerMinute,
    avgLatencyMs: totals?.avgLatencyMs ?? 0,
    errorCount: totals?.errorCount ?? 0,
    topEndpoints,
    dailySeries,
  });
});

router.get("/logs", requireSession, async (req: Request, res: Response) => {
  const user = res.locals.sessionUser as SessionUser;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30)));
  const db = getDb();

  const rows = await db
    .select({
      id: apiUsageLogs.id,
      requestId: apiUsageLogs.requestId,
      method: apiUsageLogs.method,
      path: apiUsageLogs.path,
      statusCode: apiUsageLogs.statusCode,
      latencyMs: apiUsageLogs.latencyMs,
      errorCode: apiUsageLogs.errorCode,
      keyPrefix: apiKeys.keyPrefix,
      createdAt: apiUsageLogs.createdAt,
    })
    .from(apiUsageLogs)
    .leftJoin(apiKeys, eq(apiUsageLogs.apiKeyId, apiKeys.id))
    .where(eq(apiUsageLogs.developerId, user.id))
    .orderBy(desc(apiUsageLogs.createdAt))
    .limit(limit);

  sendSuccess(res, rows);
});

export default router;
