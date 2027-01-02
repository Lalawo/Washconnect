import { StationGateway } from "./gateway";

const need = (name: string) => { const value = process.env[name]?.trim(); if (!value) { console.error(`${name} is required.`); process.exit(1); } return value; };
const gateway = new StationGateway({ url: need("WASHCONNECT_URL"), key: need("WASHCONNECT_GATEWAY_KEY"), dataDir: process.env.GATEWAY_DATA_DIR ?? "./data", listenPort: Number(process.env.GATEWAY_LISTEN_PORT ?? 4180) });
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void gateway.stop().then(() => process.exit(0)));
gateway.start().catch((error: unknown) => { console.error(error); process.exit(1); });
