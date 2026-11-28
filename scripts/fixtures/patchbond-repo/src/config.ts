import { readFileSync } from "node:fs";
import { clamp } from "./util";

export interface Config {
  port: number;
  host: string;
}

export function parseConfig(path: string): Config {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  const port = clamp(Number(raw.port ?? 8080), 1, 65535);
  return { port, host: raw.host ?? "0.0.0.0" };
}
