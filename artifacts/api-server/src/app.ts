import express, { type Express } from "express";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import router from "./routes";
import deviceApiRouter from "./routes/deviceApi";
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
app.use(express.json({
  limit: bodyLimit,
  // Payment gateways sign the exact bytes they send; keep them for verification.
  verify: (req, _res, buf) => {
    if ((req as { url?: string }).url?.startsWith("/api/payment-")) {
      (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buf);
    }
  },
}));
app.use(express.urlencoded({ extended: true, limit: bodyLimit }));
app.use("/api", apiRateLimit());
// Kiosk devices and payment gateways authenticate with their own credentials,
// not Clerk sessions, so they are served before the Clerk middleware.
app.use("/api", deviceApiRouter);

app.use(
  clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  })),
);

// Diagnostics for sign-in problems: when an API call is rejected as
// unauthenticated, log why Clerk did not accept the session (never the token).
app.use("/api", (req, res, next) => {
  res.on("finish", () => {
    if (res.statusCode !== 401) return;
    const cookies = req.headers.cookie ?? "";
    req.log?.warn(
      {
        clerkAuthStatus: res.getHeader("x-clerk-auth-status"),
        clerkAuthReason: res.getHeader("x-clerk-auth-reason"),
        clerkAuthMessage: res.getHeader("x-clerk-auth-message"),
        hasSessionCookie: /(?:^|;\s*)__session(?:_[^=]+)?=/.test(cookies),
        hasClientUatCookie: /(?:^|;\s*)__client_uat(?:_[^=]+)?=/.test(cookies),
        hasAuthorizationHeader: Boolean(req.headers.authorization),
      },
      "Unauthenticated API request",
    );
  });
  next();
});

app.use("/api", router);
app.use("/api", schemaReadinessErrorHandler);
app.use("/api", apiNotFound);

if (process.env.SERVE_FRONTENDS === "true") {
  mountStaticFrontends(app);
}

app.use(finalErrorHandler);

export default app;
