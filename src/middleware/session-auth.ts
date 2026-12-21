import type { NextFunction, Request, Response } from "express";
import { and, eq, gt } from "drizzle-orm";
import { apiDevelopers, apiPlans, developerSessions } from "../database/schema";
import { getDb } from "../database";
import { hashSessionToken } from "../utils/crypto";
import { forbidden, unauthorized } from "../utils/errors";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  organization: string | null;
  role: "developer" | "admin";
  status: string;
  emailVerified: boolean;
  planId: string | null;
  planCode: string | null;
  planName: string | null;
  rateLimitPerMinute: number;
  monthlyQuota: number;
  maxKeys: number;
}

export function extractSessionToken(req: Request): string | null {
  const auth = req.get("Authorization")?.trim();
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    if (/^[a-f0-9]{64}$/i.test(token)) {
      return token;
    }
  }
  const cookieHeader = req.get("Cookie");
  if (cookieHeader) {
    const match = /(?:^|;\s*)cm_session=([a-f0-9]{64})/i.exec(cookieHeader);
    if (match?.[1]) return match[1];
  }
  return null;
}

export async function resolveSessionUser(req: Request): Promise<SessionUser | null> {
  const token = extractSessionToken(req);
  if (!token) return null;
  const digest = hashSessionToken(token);
  const db = getDb();

  const [row] = await db
    .select({
      id: apiDevelopers.id,
      email: apiDevelopers.email,
      fullName: apiDevelopers.fullName,
      organization: apiDevelopers.organization,
      role: apiDevelopers.role,
      status: apiDevelopers.status,
      emailVerified: apiDevelopers.emailVerified,
      planId: apiDevelopers.planId,
      planCode: apiPlans.code,
      planName: apiPlans.name,
      rateLimitPerMinute: apiPlans.rateLimitPerMinute,
      monthlyQuota: apiPlans.monthlyQuota,
      maxKeys: apiPlans.maxKeys,
    })
    .from(developerSessions)
    .innerJoin(apiDevelopers, eq(developerSessions.developerId, apiDevelopers.id))
    .leftJoin(apiPlans, eq(apiDevelopers.planId, apiPlans.id))
    .where(and(eq(developerSessions.tokenDigest, digest), gt(developerSessions.expiresAt, new Date())));

  if (!row) return null;

  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    organization: row.organization,
    role: row.role === "admin" ? "admin" : "developer",
    status: row.status,
    emailVerified: row.emailVerified,
    planId: row.planId,
    planCode: row.planCode ?? "free",
    planName: row.planName ?? "Developer Free",
    rateLimitPerMinute: row.rateLimitPerMinute ?? 30,
    monthlyQuota: row.monthlyQuota ?? 5000,
    maxKeys: row.maxKeys ?? 2,
  };
}

export async function requireSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await resolveSessionUser(req);
    if (!user) {
      throw unauthorized("Valid developer or admin session required.", "SESSION_REQUIRED");
    }
    if (user.status !== "active") {
      throw forbidden("Account is suspended or inactive.", "ACCOUNT_SUSPENDED");
    }
    res.locals.sessionUser = user;
    next();
  } catch (err) {
    next(err);
  }
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await resolveSessionUser(req);
    if (!user) {
      throw unauthorized("Admin authentication required.", "ADMIN_AUTH_REQUIRED");
    }
    if (user.status !== "active") {
      throw forbidden("Admin account is inactive.", "ACCOUNT_SUSPENDED");
    }
    if (user.role !== "admin") {
      throw forbidden("Administrator privileges required.", "ADMIN_ONLY");
    }
    res.locals.sessionUser = user;
    next();
  } catch (err) {
    next(err);
  }
}
