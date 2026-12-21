import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import compression from "compression";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import pinoHttp from "pino-http";
import swaggerUi from "swagger-ui-express";
import { getEnv } from "./config/env";
import { logger } from "./config/logger";
import { attachRequestContext, usageLoggerMiddleware } from "./middleware/request-logger";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import v1Router from "./modules/v1.router";
import portalRouter from "./modules/developers/portal.routes";
import adminRouter from "./modules/admin/admin.routes";
import { buildOpenApiSpec } from "./modules/documentation/openapi";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORTAL_DIST = path.resolve(__dirname, "../portal/dist");

export function createApp(): Express {
  const env = getEnv();
  const app = express();

  app.set("trust proxy", 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  const corsOrigins = env.CORS_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: corsOrigins.includes("*") || corsOrigins.length === 0 ? "*" : corsOrigins,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-API-Key", "X-Request-Id"],
      exposedHeaders: [
        "X-Request-Id",
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "X-RateLimit-Reset",
        "X-Quota-Limit",
        "X-Quota-Remaining",
      ],
    })
  );

  app.use(compression());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));

  app.use(attachRequestContext);
  app.use(
    pinoHttp({
      logger,
      autoLogging: env.NODE_ENV !== "test",
      serializers: {
        req(req) {
          return {
            id: req.id,
            method: req.method,
            url: req.url?.split("?")[0],
          };
        },
        res(res) {
          return { statusCode: res.statusCode };
        },
      },
    })
  );
  app.use(usageLoggerMiddleware);

  // Swagger / OpenAPI Documentation UI
  app.use(
    "/docs",
    swaggerUi.serve,
    swaggerUi.setup(undefined, {
      swaggerOptions: {
        url: "/v1/openapi.json",
        persistAuthorization: true,
      },
      customSiteTitle: "Cardamom Market API v1 Docs",
    })
  );
  app.get("/openapi.json", (_req, res) => {
    res.json(buildOpenApiSpec());
  });

  // Public REST API v1
  app.use("/v1", v1Router);

  // Developer Portal API
  app.use("/portal/api", portalRouter);

  // Admin Dashboard API
  app.use("/admin/api", adminRouter);

  // Serve built Developer & Admin Portal SPA if present
  if (fs.existsSync(PORTAL_DIST)) {
    app.use(express.static(PORTAL_DIST, { index: false, maxAge: "1h" }));
    const servePortalIndex = (_req: express.Request, res: express.Response) => {
      res.sendFile(path.join(PORTAL_DIST, "index.html"));
    };
    app.get("/", servePortalIndex);
    app.get(/^\/(developer|admin|login|register|playground|docs-portal)(\/.*)?$/, servePortalIndex);
  } else {
    app.get("/", (_req, res) => {
      res.json({
        name: "Cardamom Market API Platform",
        version: "v1",
        status: "operational",
        endpoints: {
          status: "/v1/status",
          documentation: "/v1/documentation",
          swaggerUi: "/docs",
          openApiSpec: "/v1/openapi.json",
          portalApi: "/portal/api",
          adminApi: "/admin/api",
        },
      });
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
