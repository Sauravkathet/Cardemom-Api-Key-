import type { Response } from "express";

export const API_VERSION = "v1";

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  version: string;
  timestamp: string;
  data: T;
  meta?: Record<string, unknown>;
  pagination?: PaginationMeta;
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  options?: {
    statusCode?: number;
    meta?: Record<string, unknown>;
    pagination?: PaginationMeta;
  }
): void {
  const payload: ApiSuccessEnvelope<T> = {
    success: true,
    version: API_VERSION,
    timestamp: new Date().toISOString(),
    data,
    ...(options?.meta ? { meta: options.meta } : {}),
    ...(options?.pagination ? { pagination: options.pagination } : {}),
  };
  res.status(options?.statusCode ?? 200).json(payload);
}

export function buildPagination(page: number, limit: number, total: number): PaginationMeta {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}
