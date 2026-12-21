import { getEnv } from "../../config/env";

export function buildOpenApiSpec() {
  const env = getEnv();
  return {
    openapi: "3.1.0",
    info: {
      title: "Cardamom Market API Platform",
      version: "1.0.0",
      description:
        "Production REST API for verified Nepal & international cardamom market prices, immutable historical series, data provenance, and backtested price forecasts.",
      contact: {
        name: "Cardamom Market API Support",
        email: "support@cardamomapi.local",
      },
    },
    servers: [
      { url: env.PUBLIC_API_BASE_URL, description: "Public API v1" },
      { url: `${env.APP_BASE_URL}/v1`, description: "Current host v1" },
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "cm_live_...",
          description: "Pass your API key as `Authorization: Bearer cm_live_...`",
        },
        ApiKeyHeader: {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
          description: "Alternatively pass your API key in the `X-API-Key` header",
        },
      },
      schemas: {
        ApiError: {
          type: "object",
          properties: {
            success: { type: "boolean", example: false },
            version: { type: "string", example: "v1" },
            timestamp: { type: "string", format: "date-time" },
            error: {
              type: "object",
              properties: {
                code: { type: "string", example: "API_KEY_INVALID" },
                message: { type: "string" },
              },
            },
          },
        },
      },
    },
    security: [{ BearerAuth: [] }, { ApiKeyHeader: [] }],
    paths: {
      "/status": {
        get: {
          summary: "Service health & market freshness status",
          security: [],
          responses: {
            "200": { description: "Service status envelope" },
          },
        },
      },
      "/documentation": {
        get: {
          summary: "API documentation metadata & code examples",
          security: [],
          responses: {
            "200": { description: "Documentation guide and endpoint catalog" },
          },
        },
      },
      "/markets": {
        get: {
          summary: "List cardamom trading markets",
          parameters: [
            { name: "country", in: "query", schema: { type: "string" } },
            { name: "district", in: "query", schema: { type: "string" } },
            { name: "marketType", in: "query", schema: { type: "string" } },
            { name: "active", in: "query", schema: { type: "string", enum: ["true", "false"] } },
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            { name: "limit", in: "query", schema: { type: "integer", default: 20 } },
          ],
          responses: { "200": { description: "Paginated market list" }, "401": { description: "Unauthorized" } },
        },
      },
      "/markets/{id}": {
        get: {
          summary: "Get market by UUID or code (e.g. birtamode, ilam)",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Market details" }, "404": { description: "Not found" } },
        },
      },
      "/commodities": {
        get: {
          summary: "List cardamom varieties & grades",
          parameters: [
            { name: "variety", in: "query", schema: { type: "string" } },
            { name: "grade", in: "query", schema: { type: "string" } },
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            { name: "limit", in: "query", schema: { type: "integer", default: 20 } },
          ],
          responses: { "200": { description: "Paginated commodities" } },
        },
      },
      "/commodities/{id}": {
        get: {
          summary: "Get commodity by UUID or code",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Commodity details" } },
        },
      },
      "/prices/latest": {
        get: {
          summary: "Get latest verified market prices",
          parameters: [
            { name: "market", in: "query", schema: { type: "string" } },
            { name: "commodity", in: "query", schema: { type: "string" } },
            { name: "country", in: "query", schema: { type: "string" } },
            { name: "grade", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "Verified latest prices" } },
        },
      },
      "/prices/birtamode": {
        get: {
          summary: "Get verified prices for Birtamode Export Terminal",
          responses: { "200": { description: "Birtamode verified prices" } },
        },
      },
      "/prices/nepal": {
        get: {
          summary: "Get verified prices across all Nepal markets",
          parameters: [{ name: "grade", in: "query", schema: { type: "string" } }],
          responses: { "200": { description: "Nepal verified prices" } },
        },
      },
      "/prices/international": {
        get: {
          summary: "Get verified international cardamom benchmarks",
          parameters: [{ name: "country", in: "query", schema: { type: "string" } }],
          responses: { "200": { description: "International verified prices" } },
        },
      },
      "/prices/history": {
        get: {
          summary: "Query immutable historical price observations",
          parameters: [
            { name: "market", in: "query", schema: { type: "string" } },
            { name: "commodity", in: "query", schema: { type: "string" } },
            { name: "country", in: "query", schema: { type: "string" } },
            { name: "district", in: "query", schema: { type: "string" } },
            { name: "grade", in: "query", schema: { type: "string" } },
            { name: "startDate", in: "query", schema: { type: "string", format: "date" } },
            { name: "endDate", in: "query", schema: { type: "string", format: "date" } },
            { name: "sortBy", in: "query", schema: { type: "string", enum: ["priceDate", "avgPrice", "collectedAt"] } },
            { name: "sortOrder", in: "query", schema: { type: "string", enum: ["asc", "desc"] } },
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            { name: "limit", in: "query", schema: { type: "integer", default: 50 } },
          ],
          responses: { "200": { description: "Paginated historical prices" } },
        },
      },
      "/forecasts": {
        get: {
          summary: "List published cardamom price forecasts",
          parameters: [
            { name: "market", in: "query", schema: { type: "string" } },
            { name: "commodity", in: "query", schema: { type: "string" } },
            { name: "horizon", in: "query", schema: { type: "integer", enum: [7, 15, 30, 60, 90] } },
            { name: "forecastDate", in: "query", schema: { type: "string", format: "date" } },
            { name: "modelVersion", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "Published forecasts with confidence intervals" } },
        },
      },
      "/forecasts/{id}": {
        get: {
          summary: "Get forecast and walk-forward validation metrics by ID",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
          responses: { "200": { description: "Forecast detail" } },
        },
      },
      "/sources": {
        get: {
          summary: "List configured data sources and reliability scores",
          responses: { "200": { description: "Data sources" } },
        },
      },
    },
  };
}
