import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@unicornmesh/sdk", "@unicornmesh/patchbond"],
  turbopack: {
    root: path.join(__dirname, ".."),
    // @anchor-lang/core's NodeWallet requires "fs"; it is never used in the browser.
    resolveAlias: { fs: { browser: "./src/lib/empty.js" } },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
