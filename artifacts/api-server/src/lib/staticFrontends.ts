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

  // Vite emits content-hashed files under /assets: cache them for a year.
  // Everything else (index.html, favicon, manifest) must revalidate so a new
  // deploy is picked up immediately.
  const staticOptions = {
    fallthrough: true,
    index: false as const,
    setHeaders(res: express.Response, filePath: string) {
      res.setHeader(
        "Cache-Control",
        filePath.includes(`${path.sep}assets${path.sep}`)
          ? "public, max-age=31536000, immutable"
          : "no-cache",
      );
    },
  };

  // Short address for station screens; the kiosk web app ships with the WashConnect files.
  app.get("/kiosk", (_req, res) => {
    res.redirect(302, "/washconnect/kiosk/index.html");
  });
  app.get("/kiosk/bang-goi", (_req, res) => {
    res.redirect(302, "/washconnect/kiosk/bang-goi.html");
  });
  app.get("/kiosk/dau-khoang", (req, res) => {
    const bay = typeof req.query.bay === "string" ? `?bay=${encodeURIComponent(req.query.bay)}` : "";
    res.redirect(302, `/washconnect/kiosk/dau-khoang.html${bay}`);
  });
  app.use("/washconnect", express.static(washConnectRoot, staticOptions));
  app.use(express.static(smartWashRoot, staticOptions));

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
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(indexPath, (error) => {
      if (error) next(error);
    });
  });
}
