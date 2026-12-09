import { Router } from "express";
import data from "../package.json";
import { GeoEventController } from "./controllers/GeoEventController";
import { IngestionStatusService } from "./services/IngestionStatusService";

export function createRouter(
  controller: GeoEventController,
  status: IngestionStatusService,
): Router {
  const router = Router();

  router.get("/health", (_req, res) => {
    // Each type's document count is already in `ingestion` — computed once
    // per ingestion cycle by StartupService/SchedulerService, not here. An
    // exact countDocuments() per type on every single health check (polled
    // every 30s by every client) was the same COUNT_SCAN cost already
    // fixed for search — see IngestionStatusService.
    const ingestion = status.getAll();
    const degraded = Object.values(ingestion).some((s) => s.state === "failed");

    // 200 even when degraded: the process itself is up and can still serve
    // whatever's already loaded — reserve a non-2xx for "can't respond at
    // all", so a Docker healthcheck doesn't restart a server that's merely
    // missing one data source.
    res.status(200).json({
      status: degraded ? "degraded" : "ok",
      uptime: process.uptime(),
      version: data.version,
      ingestion,
    });
  });

  //router.post("/");
  router.get("/events/search", controller.getSearchEvents.bind(controller));
  router.get("/events/:id", controller.getEventById.bind(controller));
  router.get("/brew_coffee", (_req, res) =>
    res.status(418).json({ error: "I'm a teapot" }),
  );
  //router.patch("/");
  //router.delete("/");

  return router;
}
