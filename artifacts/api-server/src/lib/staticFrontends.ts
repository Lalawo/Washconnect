import { existsSync, readdirSync, readFileSync } from "node:fs";
import { logger } from "./logger";
import path from "node:path";
import express, { type Express } from "express";

// The browser bundles carry the Clerk publishable key chosen at build time
// (GitHub secret). It must be the same Clerk application as the server's
// CLERK_PUBLISHABLE_KEY, otherwise every signed-in API call returns 401.
function checkBundledClerkKey(label: string, root: string) {
  const serverKey = process.env.CLERK_PUBLISHABLE_KEY?.trim();
  const assetsDir = path.join(root, "assets");
  if (!serverKey || !existsSync(assetsDir)) return;
  const bundledKeys = new Set<string>();
  for (const file of readdirSync(assetsDir)) {
    if (!file.endsWith(".js")) continue;
    for (const match of readFileSync(path.join(assetsDir, file), "utf8").matchAll(/pk_(?:test|live)_[A-Za-z0-9]{10,}/g)) {
      bundledKeys.add(match[0]);
    }
  }
  if (!bundledKeys.size) return;
  if (bundledKeys.has(serverKey)) {
    logger.info({ portal: label }, "Clerk publishable key matches the web portal build");
  } else {
    logger.error(
      { portal: label, serverKeyType: serverKey.slice(0, 8), bundledKeyTypes: [...bundledKeys].map((key) => key.slice(0, 8)) },
      "Clerk key mismatch: CLERK_PUBLISHABLE_KEY on the server differs from VITE_CLERK_PUBLISHABLE_KEY used to build the website. Sign-in will fail with 401. Use the same Clerk application (and the matching secret key) in both places.",
    );
  }
}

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

  checkBundledClerkKey("SmartWash", smartWashRoot);
  checkBundledClerkKey("WashConnect", washConnectRoot);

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
