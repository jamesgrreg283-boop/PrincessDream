import {
  applyCorsCredentials,
  getRequestOrigin,
  handleOptionsCredentials,
  isAllowedFrontendOrigin,
} from "../_lib/cors.mjs";
import {
  ADMIN_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSetSessionCookieHeader,
  createSignedSessionToken,
  getCookieValue,
  verifyAdminPassword,
  verifySignedSessionToken,
} from "../_lib/adminSession.mjs";

function parseBody(req) {
  const b = req.body;
  if (b && typeof b === "object" && !Buffer.isBuffer(b)) return b;
  if (typeof b === "string" && b.length > 0) {
    try {
      return JSON.parse(b);
    } catch {
      return null;
    }
  }
  return null;
}

function actionOf(req) {
  const q = req.query?.action;
  if (typeof q === "string") return q;
  if (Array.isArray(q) && q[0]) return String(q[0]);
  const url = String(req.url || "");
  if (url.includes("action=logout") || url.includes("/logout")) return "logout";
  if (url.includes("action=me") || url.includes("/me")) return "me";
  return "";
}

/**
 * Consolidated admin auth (Hobby plan ≤12 functions).
 * GET  /api/admin/me → session check (rewritten here)
 * POST /api/admin/login → sign in
 * POST /api/admin/logout → sign out (rewritten here)
 */
export default async function handler(req, res) {
  const origin = getRequestOrigin(req);
  if (handleOptionsCredentials(req, res)) return;

  if (!origin || !isAllowedFrontendOrigin(origin)) {
    return res.status(403).json({ error: "Origin not allowed" });
  }
  applyCorsCredentials(res, origin);

  const action = actionOf(req);

  if (action === "logout" || (req.method === "POST" && action === "logout")) {
    if (req.method !== "POST" && req.method !== "OPTIONS") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    res.setHeader("Set-Cookie", buildClearSessionCookieHeader());
    return res.status(200).json({ ok: true });
  }

  if (req.method === "GET" || action === "me") {
    if (req.method !== "GET") {
      return res.status(405).json({ error: "Method not allowed" });
    }
    const token = getCookieValue(req, ADMIN_COOKIE_NAME);
    const ok = verifySignedSessionToken(token);
    return res.status(200).json({ ok });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const body = parseBody(req);
  const password = String(body?.password ?? "");

  try {
    if (!verifyAdminPassword(password)) {
      return res.status(401).json({ error: "Invalid password" });
    }
  } catch (e) {
    return res.status(e.statusCode || 500).json({ error: e.message });
  }

  try {
    const token = createSignedSessionToken();
    res.setHeader("Set-Cookie", buildSetSessionCookieHeader(token));
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: e.message || "Login failed" });
  }
}
