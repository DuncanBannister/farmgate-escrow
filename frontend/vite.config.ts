import { existsSync, readFileSync } from "node:fs";

import react from "@vitejs/plugin-react";
import { parse } from "dotenv";
import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import wasm from "vite-plugin-wasm";

// The browser reaches the chain through this local server: requests to
// /chain are forwarded to Demeter's Blockfrost-compatible API for the network
// in ../.env, with the API key added here. The key never reaches the browser.
// DEMETER_ENDPOINT, when set, is the endpoint Demeter's console shows; without
// it, the endpoint is derived from the key and the network.
//
// The key is read from the git-ignored .env at the project root (a .env.local
// there or in frontend/, if present, takes precedence).
function readEnv(path: string): Record<string, string> {
  return existsSync(path) ? parse(readFileSync(path)) : {};
}

const shared = readEnv("../.env");
const secrets = { ...readEnv("../.env"), ...readEnv("../.env.local"), ...readEnv(".env.local") };
const network = (process.env.CARDANO_NETWORK || shared.CARDANO_NETWORK || "preprod").trim();
const apiKey = (process.env.DEMETER_API_KEY || secrets.DEMETER_API_KEY || "").trim();
const endpoint = (process.env.DEMETER_ENDPOINT || secrets.DEMETER_ENDPOINT || "").trim().replace(/\/+$/, "");
// A deployed build sets CHAIN_PROXY=1: there the /chain route is served by the
// Worker in worker/, which holds the key, so none is needed at build time.
const chainProxy = process.env.CHAIN_PROXY === "1";
// Farmgate's own address for the 1% platform fee. Public, so it is built into
// the app; every order pays its fee here.
const feeAddress = (process.env.FEE_ADDRESS || shared.FEE_ADDRESS || "").trim();

export default defineConfig({
  plugins: [react(), wasm(), nodePolyfills({ include: ["buffer", "crypto", "stream", "util"] })],
  define: {
    __CARDANO_NETWORK__: JSON.stringify(network),
    __CHAIN_READY__: JSON.stringify(apiKey !== "" || chainProxy),
    __FEE_ADDRESS__: JSON.stringify(feeAddress),
  },
  server: {
    proxy: apiKey
      ? {
          "/chain": {
            target: endpoint || `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run`,
            changeOrigin: true,
            headers: { "dmtr-api-key": apiKey },
            rewrite: (path) => path.replace(/^\/chain/, "/api/v0"),
          },
        }
      : undefined,
  },
  build: { target: "es2022" },
});
