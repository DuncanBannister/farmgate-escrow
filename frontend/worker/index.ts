// The deployed site: the built app is served as static assets, and requests
// under /chain go to the proxy (wrangler.jsonc runs this Worker first for them).
import { type ChainEnv, handleChain } from "./proxy";

interface Env extends ChainEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/chain" || pathname.startsWith("/chain/")) {
      try {
        return await handleChain(request, env);
      } catch {
        return new Response(JSON.stringify({ status_code: 502, message: "The chain could not be reached" }), {
          status: 502,
          headers: { "content-type": "application/json" },
        });
      }
    }
    return env.ASSETS.fetch(request);
  },
};
