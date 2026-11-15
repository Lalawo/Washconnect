import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { authenticateRequest } from "./lib/auth-session";

const app: Express = express();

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
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const publicApiPaths = new Set(["/healthz", "/auth/login", "/auth/preview", "/auth/register", "/auth/logout"]);
app.use("/api", (req, res, next): void => {
  if (publicApiPaths.has(req.path)) {
    next();
    return;
  }
  void authenticateRequest(req).then((user) => {
    if (!user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    res.locals.authUser = user;
    next();
  }).catch(next);
});

app.use("/api", router);

export default app;
