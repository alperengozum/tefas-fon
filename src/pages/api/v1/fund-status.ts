import type { APIRoute } from "astro";
import { api, preflight, respond } from "../../../lib/apiServer";

// GET /api/v1/fund-status?status=tasfiye&codes=TLY,HKH
export const GET: APIRoute = ({ url }) => respond(async () => api.statuses({
  status: url.searchParams.get("status") || undefined,
  codes: url.searchParams.get("codes")?.split(",").filter((c) => c.trim()),
}));
export const OPTIONS: APIRoute = preflight;
