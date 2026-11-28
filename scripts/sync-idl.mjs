// Copies the Anchor-generated IDL and TS types into the SDK after `anchor build`.
import { copyFileSync } from "node:fs";
copyFileSync("target/idl/unicornmesh.json", "sdk/src/idl/unicornmesh.json");
copyFileSync("target/types/unicornmesh.ts", "sdk/src/idl/unicornmesh.ts");
console.log("IDL synced to sdk/src/idl");
