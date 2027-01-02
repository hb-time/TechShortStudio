import { spawnSync } from "node:child_process";
import { resolvePmNodeBinary } from "./pm-node-bin";

const pm = resolvePmNodeBinary();
const result = spawnSync(pm, ["validate", "--pack", "pm-pack", "--strict"], { encoding: "utf8" });
process.stdout.write(result.stdout ?? "");
process.stderr.write(result.stderr ?? "");
if (result.status !== 0) {
  console.error(`pm-node validate failed with exit ${result.status ?? "unknown"}`);
  process.exit(1);
}
console.log(`pm-node binary: ${pm}`);
