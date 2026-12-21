import { Router } from "express";
import { maintenanceGuard } from "../middleware/ip-rate-limit";
import marketsRouter from "./markets/markets.routes";
import pricesRouter from "./prices/prices.routes";
import forecastsRouter from "./forecasts/forecasts.routes";
import docsRouter from "./documentation/docs.routes";

const v1Router = Router();

v1Router.use(maintenanceGuard);
v1Router.use(docsRouter);
v1Router.use(marketsRouter);
v1Router.use(pricesRouter);
v1Router.use(forecastsRouter);

export default v1Router;
