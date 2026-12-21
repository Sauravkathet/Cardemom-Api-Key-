import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/errors";
import { API_VERSION } from "../utils/response";
import { logger } from "../config/logger";

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    version: API_VERSION,
    timestamp: new Date().toISOString(),
    error: {
      code: "ENDPOINT_NOT_FOUND",
      message: `Route ${req.method} ${req.originalUrl.split("?")[0]} not found`,
    },
  });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      version: API_VERSION,
      timestamp: new Date().toISOString(),
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
    });
    return;
  }

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ err, path: req.path }, err.message);
    }
    res.status(err.statusCode).json({
      success: false,
      version: API_VERSION,
      timestamp: new Date().toISOString(),
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  const anyErr = err as { statusCode?: number; status?: number; type?: string; message?: string };
  if (anyErr?.type === "entity.parse.failed") {
    res.status(400).json({
      success: false,
      version: API_VERSION,
      timestamp: new Date().toISOString(),
      error: {
        code: "INVALID_JSON",
        message: "Malformed JSON request body",
      },
    });
    return;
  }

  if (anyErr?.type === "entity.too.large") {
    res.status(413).json({
      success: false,
      version: API_VERSION,
      timestamp: new Date().toISOString(),
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request payload exceeds allowed size limit",
      },
    });
    return;
  }

  logger.error({ err, path: req.path, method: req.method }, "Unhandled server error");

  res.status(500).json({
    success: false,
    version: API_VERSION,
    timestamp: new Date().toISOString(),
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected internal error occurred",
    },
  });
}
