import "dotenv/config";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";

type Role = "owner" | "developer";
interface AdminUser { username: string; role: Role; passwordHash: Buffer; salt: Buffer; }
interface Session { username: string; role: Role; csrfToken: string; expiresAt: number; }
interface LoginAttempt { count: number; resetAt: number; }

const SESSION_COOKIE = "etheria_admin_session";
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 8;
const MAX_BODY_BYTES = 10_000;
const PORT = Number(process.env.ADMIN_PORT ?? process.env.PORT ?? 3001);
const HOST = process.env.ADMIN_HOST ?? "0.0.0.0";
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const PUBLIC_DIR = resolve(process.cwd(), "admin", "public");
const TABLES = ["accounts","account_identities","player_profiles","characters","companion_instances","companions","countries","regions","world_regions","territories","settlements","world_events","npc_instances","currency_transactions","wallets"] as const;

function loadUsers(): AdminUser[] {
  const raw = process.env.ADMIN_USERS_JSON;
  if (!raw) throw new Error("ADMIN_USERS_JSON est obligatoire pour activer le panneau.");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("ADMIN_USERS_JSON doit contenir un tableau JSON valide."); }
  if (!Array.isArray(parsed) || parsed.length === 0) throw new Error("ADMIN_USERS_JSON doit contenir au moins un compte.");
  const users: AdminUser[] = parsed.map((entry: unknown) => {
    if (!entry || typeof entry !== "object") throw new Error("Configuration de compte administrateur invalide.");
    const item = entry as Record<string, unknown>;
    const username = typeof item.username === "string" ? item.username.trim().toLowerCase() : "";
    const role = item.role;
    const password = item.password;
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new Error("Un nom d'utilisateur administrateur est invalide.");
    if (role !== "owner" && role !== "developer") throw new Error("Le rôle doit être owner ou developer.");
    if (typeof password !== "string" || password.length < 14) throw new Error("Chaque mot de passe administrateur doit contenir au moins 14 caractères.");
    const salt = randomBytes(16);
    return { username, role, salt, passwordHash: scryptSync(password, salt, 64) };
  });
  if (new Set(users.map((user) => user.username)).size !== users.length) throw new Error("Les noms d'utilisateur administrateur doivent être uniques.");
  if (!users.some((user) => user.role === "owner")) throw new Error("Au moins un compte propriétaire est obligatoire.");
  return users;
}

const users = loadUsers();
const sessionSecret = process.env.ADMIN_SESSION_SECRET;
if (!sessionSecret || sessionSecret.length < 32) throw new Error("ADMIN_SESSION_SECRET doit contenir au moins 32 caractères aléatoires.");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL est obligatoire pour le panneau d'administration.");
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000, application_name: "etheria-admin" });
const sessions = new Map<string, Session>();
const loginAttempts = new Map<string, LoginAttempt>();

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}
function securityHeaders(res: ServerResponse): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  if (IS_PRODUCTION) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
}
function getCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}
function getSession(req: IncomingMessage): { token: string; session: Session } | undefined {
  const signed = getCookie(req, SESSION_COOKIE);
  if (!signed) return undefined;
  const [token, signature] = signed.split(".");
  if (!token || !signature) return undefined;
  const expected = createHmac("sha256", sessionSecret).update(token).digest("base64url");
  const suppliedBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (suppliedBytes.length !== expectedBytes.length || !timingSafeEqual(suppliedBytes, expectedBytes)) return undefined;
  const session = sessions.get(token);
  if (!session) return undefined;
  if (session.expiresAt <= Date.now()) { sessions.delete(token); return undefined; }
  return { token, session };
}
function requireSession(req: IncomingMessage, res: ServerResponse): Session | undefined {
  const current = getSession(req);
  if (!current) { sendJson(res, 401, { error: "Authentification requise." }); return undefined; }
  return current.session;
}
function requireOwner(req: IncomingMessage, res: ServerResponse): Session | undefined {
  const session = requireSession(req, res);
  if (!session) return undefined;
  if (session.role !== "owner") { sendJson(res, 403, { error: "Cette section est réservée au propriétaire d'Etheria." }); return undefined; }
  return session;
}
function verifyPassword(password: string, user: AdminUser): boolean {
  return timingSafeEqual(scryptSync(password, user.salt, 64), user.passwordHash);
}
async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let body = "";
  for await (const chunk of req) {
    body += chunk.toString();
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) throw new Error("Requête trop volumineuse.");
  }
  const parsed: unknown = JSON.parse(body || "{}");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Format JSON invalide.");
  return parsed as Record<string, unknown>;
}
function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
function setSessionCookie(res: ServerResponse, token: string): void {
  res.setHeader("Set-Cookie", SESSION_COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800" + (IS_PRODUCTION ? "; Secure" : ""));
}
function clearSessionCookie(res: ServerResponse): void {
  res.setHeader("Set-Cookie", SESSION_COOKIE + "=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0" + (IS_PRODUCTION ? "; Secure" : ""));
}
function checkLoginLimit(ip: string): boolean {
  const now = Date.now(), attempt = loginAttempts.get(ip);
  if (!attempt || attempt.resetAt <= now) { loginAttempts.set(ip, { count: 0, resetAt: now + LOGIN_WINDOW_MS }); return true; }
  return attempt.count < MAX_LOGIN_ATTEMPTS;
}
function recordFailedLogin(ip: string): void {
  const attempt = loginAttempts.get(ip);
  if (attempt) attempt.count += 1;
  else loginAttempts.set(ip, { count: 1, resetAt: Date.now() + LOGIN_WINDOW_MS });
}
async function getTableCounts(): Promise<Array<{ name: string; exists: boolean; rows: number | null }>> {
  const result: Array<{ name: string; exists: boolean; rows: number | null }> = [];
  for (const name of TABLES) {
    const check = await pool.query<{ exists: boolean }>("SELECT to_regclass($1) IS NOT NULL AS exists", ["public." + name]);
    const exists = check.rows[0]?.exists ?? false;
    let rows: number | null = null;
    if (exists) {
      const count = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM public."' + name + '"');
      rows = Number(count.rows[0]?.count ?? 0);
    }
    result.push({ name, exists, rows });
  }
  return result;
}
async function getOverview(): Promise<Record<string, unknown>> {
  const started = Date.now();
  await pool.query("SELECT 1");
  const tables = await getTableCounts();
  const count = (name: string): number | null => tables.find((table) => table.name === name)?.rows ?? null;
  return { service: "online", database: "connected", databaseLatencyMs: Date.now() - started, checkedAt: new Date().toISOString(),
    metrics: [
      { label: "Comptes", value: count("accounts"), icon: "users" },
      { label: "Personnages", value: count("characters"), icon: "user-round" },
      { label: "Compagnons", value: count("companion_instances") ?? count("companions"), icon: "paw-print" },
      { label: "Transactions", value: count("currency_transactions"), icon: "coins" }
    ], tables };
}
async function getPlayers(): Promise<Array<Record<string, unknown>>> {
  const available = await pool.query<{ accounts: boolean; profiles: boolean }>("SELECT to_regclass('public.accounts') IS NOT NULL AS accounts, to_regclass('public.player_profiles') IS NOT NULL AS profiles");
  if (!available.rows[0]?.accounts) return [];
  const query = available.rows[0].profiles
    ? "SELECT a.id::text, p.display_name, a.status, a.created_at, a.last_seen_at FROM accounts a LEFT JOIN player_profiles p ON p.account_id = a.id ORDER BY a.created_at DESC LIMIT 50"
    : "SELECT a.id::text, NULL::text AS display_name, a.status, a.created_at, a.last_seen_at FROM accounts a ORDER BY a.created_at DESC LIMIT 50";
  const result = await pool.query(query);
  return result.rows.map((row: Record<string, unknown>) => ({ id: String(row.id).slice(0, 8), displayName: row.display_name ?? "Profil non créé", status: row.status, createdAt: row.created_at, lastSeenAt: row.last_seen_at }));
}
async function getSchema(): Promise<Array<Record<string, unknown>>> {
  const result = await pool.query("SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position");
  return result.rows;
}
async function serveStatic(pathname: string, res: ServerResponse): Promise<void> {
  const files: Record<string, { file: string; type: string }> = {
    "/": { file: "index.html", type: "text/html; charset=utf-8" },
    "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
    "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" }
  };
  const entry = files[pathname];
  if (!entry) { res.writeHead(404); res.end("Not found"); return; }
  try {
    const content = await readFile(resolve(PUBLIC_DIR, entry.file));
    res.writeHead(200, { "Content-Type": entry.type, "Cache-Control": "no-cache" });
    res.end(content);
  } catch { res.writeHead(500); res.end("Interface indisponible."); }
}

const server = createServer(async (req, res) => {
  securityHeaders(res);
  const url = new URL(req.url ?? "/", "http://localhost");
  const method = req.method ?? "GET";
  try {
    if (method === "GET" && !url.pathname.startsWith("/api/")) { await serveStatic(url.pathname, res); return; }
    if (method === "GET" && url.pathname === "/api/session") {
      const current = getSession(req);
      sendJson(res, 200, current ? { authenticated: true, username: current.session.username, role: current.session.role, csrfToken: current.session.csrfToken } : { authenticated: false });
      return;
    }
    if (method === "POST" && url.pathname === "/api/login") {
      if (!isSameOrigin(req)) { sendJson(res, 403, { error: "Origine de requête refusée." }); return; }
      const ip = req.socket.remoteAddress ?? "unknown";
      if (!checkLoginLimit(ip)) { sendJson(res, 429, { error: "Trop de tentatives. Réessayez dans quelques minutes." }); return; }
      const body = await readJson(req);
      const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const user = users.find((candidate) => candidate.username === username);
      if (!user || !verifyPassword(password, user)) { recordFailedLogin(ip); sendJson(res, 401, { error: "Identifiants incorrects." }); return; }
      loginAttempts.delete(ip);
      const token = randomBytes(32).toString("base64url");
      const signedToken = token + "." + createHmac("sha256", sessionSecret).update(token).digest("base64url");
      const session: Session = { username: user.username, role: user.role, csrfToken: randomBytes(32).toString("base64url"), expiresAt: Date.now() + SESSION_DURATION_MS };
      sessions.set(token, session);
      setSessionCookie(res, signedToken);
      sendJson(res, 200, { authenticated: true, username: session.username, role: session.role, csrfToken: session.csrfToken });
      return;
    }
    if (method === "POST" && url.pathname === "/api/logout") {
      if (!isSameOrigin(req)) { sendJson(res, 403, { error: "Origine de requête refusée." }); return; }
      const current = getSession(req);
      if (current && req.headers["x-csrf-token"] !== current.session.csrfToken) { sendJson(res, 403, { error: "Jeton de sécurité invalide." }); return; }
      if (current) sessions.delete(current.token);
      clearSessionCookie(res);
      sendJson(res, 200, { authenticated: false });
      return;
    }
    if (url.pathname.startsWith("/api/") && !getSession(req)) { sendJson(res, 401, { error: "Authentification requise." }); return; }
    if (method === "GET" && url.pathname === "/api/overview") {
      const session = requireSession(req, res); if (!session) return;
      sendJson(res, 200, { ...await getOverview(), role: session.role }); return;
    }
    if (method === "GET" && url.pathname === "/api/players") {
      const session = requireSession(req, res); if (!session) return;
      sendJson(res, 200, { players: await getPlayers() }); return;
    }
    if (method === "GET" && url.pathname === "/api/schema") {
      const session = requireSession(req, res); if (!session) return;
      sendJson(res, 200, { columns: await getSchema() }); return;
    }
    if (method === "GET" && url.pathname === "/api/owner/summary") {
      const session = requireOwner(req, res); if (!session) return;
      sendJson(res, 200, { owner: session.username, adminAccounts: users.map((user) => ({ username: user.username, role: user.role })), sessionExpiresAt: new Date(session.expiresAt).toISOString(), note: "Les secrets et mots de passe ne sont jamais renvoyés au navigateur." }); return;
    }
    sendJson(res, 404, { error: "Route inconnue." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur interne.";
    console.error("[ADMIN] Requête échouée :", message);
    if (!res.headersSent) sendJson(res, 500, { error: "Erreur interne du panneau d'administration." });
    else res.end();
  }
});
server.listen(PORT, HOST, () => console.log("[ADMIN] Panneau Etheria actif sur " + HOST + ":" + PORT));
async function shutdown(): Promise<void> { server.close(); await pool.end(); }
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
