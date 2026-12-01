# Deploy WashConnect on Railway

This repository is a pnpm monorepo. The root `Dockerfile` builds SmartWash,
WashConnect, and the API into one Railway service:

- `/` — SmartWash
- `/washconnect/` — WashConnect
- `/api/*` — API

The browser apps and API share one origin, so browser API calls stay same-origin.
The package deliberately does not contain secrets, database contents, or files
from Replit App Storage.

## Railway setup

1. Create a Railway project and add a PostgreSQL service.
2. Add this repository as one application service from the repository root.
   Railway detects the root `Dockerfile`; do not set a subdirectory as the root.
3. Add the runtime variables from `railway.env.example`. Use a Railway variable
   reference for `DATABASE_URL`, such as `${{Postgres.DATABASE_URL}}`.
4. Add `VITE_CLERK_PUBLISHABLE_KEY` as a build variable. Set it to the
   publishable key for the Clerk instance configured for the external domain.
   Set `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` as runtime variables.
5. In Railway health-check settings, use `/api/healthz`. It checks database
   connectivity and returns an error status when PostgreSQL is unavailable.
6. Generate a Railway domain, then configure the app's allowed domains and
   sign-in settings in Clerk before inviting users.

Railway's Docker build receives the two `VITE_CLERK_*` values as build
arguments. Changing either value requires a new build/deployment. Never put a
Clerk secret key in a `VITE_*` variable.

## Clerk domain options

- For a Clerk custom Frontend API domain, complete the DNS steps in Clerk and
  leave `VITE_CLERK_PROXY_URL` empty.
- If using the app's proxy route instead, set
  `VITE_CLERK_PROXY_URL=https://<your-domain>/api/__clerk` as a build variable
  and configure the same proxy URL in the Clerk production instance. The
  `CLERK_SECRET_KEY` remains a Railway runtime secret.

Use Clerk's production instance for a live domain; Replit-managed credentials
are not included in this export.

## File storage

Railway does not provide Replit's local object-storage sidecar. The API supports
Google Cloud Storage for the external deployment:

1. Create a GCS bucket and a service account restricted to the required bucket.
2. Set its JSON credentials in Railway's `GCS_SERVICE_ACCOUNT_JSON` secret.
   Do not commit the JSON file or paste it into this repository.
3. Set `PRIVATE_OBJECT_DIR` and `PUBLIC_OBJECT_SEARCH_PATHS` to bucket paths,
   for example `/bucket-name/private` and `/bucket-name/public`.
4. Configure the bucket's CORS policy to allow browser uploads from the
   production app domain. Existing Replit App Storage objects are not copied
   by this package; migrate them separately if they are needed.

The service account must be allowed to read/write the relevant objects and sign
V4 URLs. Test a private upload and download after deployment.

## Database and data safety

The export does not contain a database dump and does not copy development or
synthetic data into production. Do not point Railway at the Replit development
database for a live site.

The repository's migration tooling currently refuses production migrations.
Do not work around this by labeling a Railway database as `development` or
`test`, and do not run migrations automatically at application startup. Before
the first live deployment, provision the target database, arrange and verify a
provider-managed backup/restore path, then authorize a production-safe schema
initialization separately. The current migration guard must be deliberately
reviewed for that target before schema changes are applied.

No production migration or database import was run while preparing this bundle.

## Validate the release

After the schema is initialized and Railway variables are set:

1. Confirm the Railway deployment builds successfully from the root Dockerfile.
2. Check `/api/healthz` reports a healthy database connection.
3. Open `/` and `/washconnect/`; test sign-in, one API-backed screen, and a
   private document upload/download.
4. Configure the custom domain and TLS in Railway, then repeat the checks using
   that domain.

## Local Docker check

From the repository root, provide the Clerk publishable key as a build argument:

```sh
docker build \
  --build-arg VITE_CLERK_PUBLISHABLE_KEY=pk_... \
  -t washconnect-railway .
docker run --rm -p 3000:3000 \
  -e PORT=3000 \
  -e DATABASE_URL=postgresql://... \
  -e CLERK_SECRET_KEY=sk_... \
  -e CLERK_PUBLISHABLE_KEY=pk_... \
  -e PLATFORM_ADMIN_EMAIL=admin@example.com \
  washconnect-railway
```

For an actual deployment, keep all secret values in Railway Variables and use a
Railway PostgreSQL reference for `DATABASE_URL`.
