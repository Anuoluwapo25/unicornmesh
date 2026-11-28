import { parseConfig } from "./config";

export function start(path: string, log: (msg: string) => void) {
  const cfg = parseConfig(path);
  log(`listening on ${cfg.host}:${cfg.port}`);
}
