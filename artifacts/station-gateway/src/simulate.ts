import { McuSimulator } from "./simulator";

/** Runs one simulated controller: node dist/simulate.mjs. Pair it in WashConnect with protocol WC_MCU and the same serial and key. */
const env = process.env, serial = env.SIM_SERIAL ?? "MCU-SIM-01", secret = env.SIM_SECRET;
if (!secret) { console.error("SIM_SECRET is required: the connection key entered for the device in WashConnect."); process.exit(1); }
const simulator = new McuSimulator({ serial, secret, port: Number(env.SIM_PORT ?? 4100), speed: Number(env.SIM_SPEED ?? 10), carArrivesMs: Number(env.SIM_CAR_ARRIVES_MS ?? 5000) });
const port = await simulator.start();
console.log(`SIMULATED controller ${serial} on port ${port}. Keys: v car in or out, i interlock, e emergency stop, f fault, u cut the network, q quit.`);
let car = false, closed = true, pressed = false;
process.stdin.setEncoding("utf8").on("data", (keys: string) => {
  for (const key of keys) {
    if (key === "v") simulator.vehicle(car = !car);
    if (key === "i") simulator.interlock(closed = !closed);
    if (key === "e") simulator.estop(pressed = !pressed);
    if (key === "f") simulator.fail("SIM_FAULT");
    if (key === "u") void simulator.unplug().then(() => setTimeout(() => void simulator.start(), 10_000));
    if (key === "q") process.exit(0);
  }
});
