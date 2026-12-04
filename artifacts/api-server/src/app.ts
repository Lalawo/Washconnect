import express, { type Express } from "express";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import router from "./routes";
import { logger } from "./lib/logger";
import { schemaReadinessErrorHandler } from "./lib/schemaReadiness";
import { mountStaticFrontends } from "./lib/staticFrontends";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import {
  apiNotFound,
  apiRateLimit,
  finalErrorHandler,
  securityHeaders,
} from "./middlewares/security";

const app: Express = express();

app.disable("x-powered-by");
// Railway/Replit terminate TLS at one proxy hop. TRUST_PROXY accepts a hop
// count or an Express trust-proxy expression.
{
  const trustProxy = process.env.TRUST_PROXY ?? (process.env.NODE_ENV === "production" ? "1" : "loopback");
  app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
}
app.use(securityHeaders);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
// Replit routes the frontends and API through the same origin. Keep browser
// API access same-origin instead of reflecting arbitrary credentialed origins.
const bodyLimit = process.env.JSON_BODY_LIMIT || "2mb";
app.use(express.json({ limit: bodyLimit }));
app.use(express.urlencoded({ extended: true, limit: bodyLimit }));
app.use("/api", apiRateLimit());

app.use(
  clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  })),
);

app.use("/api", router);
app.use("/api", schemaReadinessErrorHandler);
app.use("/api", apiNotFound);

if (process.env.SERVE_FRONTENDS === "true") {
  mountStaticFrontends(app);
}

app.use(finalErrorHandler);

export default app;
