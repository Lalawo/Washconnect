import { existsSync } from "node:fs";
import path from "node:path";
import express, { type Express } from "express";

export function mountStaticFrontends(app: Express) {
  const artifactsRoot = path.resolve(
    process.env.STATIC_ARTIFACTS_ROOT || path.join(process.cwd(), "artifacts"),
  );
  const smartWashRoot = path.join(artifactsRoot, "smartwash", "dist", "public");
  const washConnectRoot = path.join(artifactsRoot, "washconnect", "dist", "public");
  const smartWashIndex = path.join(smartWashRoot, "index.html");
  const washConnectIndex = path.join(washConnectRoot, "index.html");

  for (const [label, indexPath] of [
    ["SmartWash", smartWashIndex],
    ["WashConnect", washConnectIndex],
  ]) {
    if (!existsSync(indexPath)) {
      throw new Error(`${label} production files are missing: ${indexPath}`);
    }
  }

  app.use(
    "/washconnect",
    express.static(washConnectRoot, { fallthrough: true, index: false }),
  );
  app.use(express.static(smartWashRoot, { fallthrough: true, index: false }));

  app.use((req, res, next) => {
    if (
      req.method !== "GET" ||
      req.path === "/api" ||
      req.path.startsWith("/api/") ||
      path.extname(req.path)
    ) {
      next();
      return;
    }

    const indexPath =
      req.path === "/washconnect" || req.path.startsWith("/washconnect/")
        ? washConnectIndex
        : smartWashIndex;
    res.sendFile(indexPath, (error) => {
      if (error) next(error);
    });
  });
}
