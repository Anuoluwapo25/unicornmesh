// Copies the Anchor-generated IDL and TS types into the SDK after `anchor build`.
import { copyFileSync } from "node:fs";
copyFileSync("target/idl/grantmesh.json", "sdk/src/idl/grantmesh.json");
copyFileSync("target/types/grantmesh.ts", "sdk/src/idl/grantmesh.ts");
console.log("IDL synced to sdk/src/idl");
