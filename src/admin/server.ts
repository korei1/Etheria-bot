import "dotenv/config";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";
import { updatePersistedSpeciesDefinition } from "../modules/companions/companion-species-catalog-repository.js";
import { projectWorldMinute } from "../modules/world/world-clock.js";

type Role = "owner" | "administrator" | "technical_developer" | "gameplay_developer" | "world_developer" | "content_developer" | "observer";
interface AdminUser { username: string; role: Role; passwordHash: string; }
interface Session { username: string; role: Role; permissions: Record<string, boolean>; csrfToken: string; expiresAt: number; }
interface LoginAttempt { count: number; resetAt: number; }
const SESSION_COOKIE = "etheria_admin_session";
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 8;
const MAX_BODY_BYTES = 30_000;
const PORT = Number(process.env.PORT ?? process.env.ADMIN_PORT ?? 3001);
const HOST = process.env.HOST ?? process.env.ADMIN_HOST ?? "0.0.0.0";
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const PUBLIC_DIR = resolve(process.cwd(), "admin", "public");
const BOOTSTRAP_USERS = loadBootstrapUsers();
const sessionSecret = process.env.ADMIN_SESSION_SECRET ?? "";
if (sessionSecret.length < 32) throw new Error("ADMIN_SESSION_SECRET doit contenir au moins 32 caractères aléatoires.");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL est obligatoire pour le panneau d'administration.");
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000, application_name: "etheria-admin" });
const loginAttempts = new Map<string, LoginAttempt>();
let persistentAdminStore = false;

function loadBootstrapUsers(): AdminUser[] {
  const raw = process.env.ADMIN_USERS_JSON;
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("ADMIN_USERS_JSON doit contenir un tableau JSON valide."); }
  if (!Array.isArray(parsed)) throw new Error("ADMIN_USERS_JSON doit contenir un tableau de comptes.");
  const users = parsed.map((entry: unknown): AdminUser => {
    if (!entry || typeof entry !== "object") throw new Error("Configuration de compte administrateur invalide.");
    const item = entry as Record<string, unknown>;
    const username = typeof item.username === "string" ? item.username.trim().toLowerCase() : "";
    const role = item.role;
    const password = item.password;
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new Error("Un nom d'utilisateur administrateur est invalide.");
    if (typeof role !== "string" || !["owner","administrator","technical_developer","gameplay_developer","world_developer","content_developer","observer"].includes(role)) throw new Error("Rôle administrateur invalide.");
    if (typeof password !== "string" || password.length < 14) throw new Error("Chaque mot de passe administrateur doit contenir au moins 14 caractères.");
    return { username, role: role as Role, passwordHash: hashPassword(password) };
  });
  if (new Set(users.map((user) => user.username)).size !== users.length) throw new Error("Les noms d'utilisateur administrateur doivent être uniques.");
  return users;
}
function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return salt.toString("hex") + ":" + scryptSync(password, salt, 64).toString("hex");
}
function verifyPassword(password: string, encoded: string): boolean {
  const [saltHex, hashHex] = encoded.split(":");
  if (!saltHex || !hashHex || !/^[a-f0-9]{32}$/.test(saltHex) || !/^[a-f0-9]{128}$/.test(hashHex)) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), 64);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
async function initializeAdminStore(): Promise<void> {
  const check = await pool.query<{ exists: boolean }>("SELECT to_regclass('public.admin_users') IS NOT NULL AS exists");
  persistentAdminStore = check.rows[0]?.exists === true;
  if (!persistentAdminStore) {
    if (!BOOTSTRAP_USERS.length || !BOOTSTRAP_USERS.some((user) => user.role === "owner")) {
      throw new Error("Sans la migration 0036, ADMIN_USERS_JSON doit définir au moins un propriétaire.");
    }
    return;
  }
  for (const user of BOOTSTRAP_USERS) {
    await pool.query(
      "INSERT INTO admin_users (username, role, password_hash, created_by) VALUES ($1, $2, $3, 'bootstrap') ON CONFLICT (username) DO NOTHING",
      [user.username, user.role, user.passwordHash]
    );
  }
  const owners = await pool.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM admin_users WHERE role='owner' AND is_active=TRUE");
  if ((owners.rows[0]?.count ?? 0) < 1) throw new Error("La base doit conserver au moins un compte propriétaire actif.");
}
function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}
function securityHeaders(res: ServerResponse): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  if (IS_PRODUCTION) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
}
function getCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}
async function getSession(req: IncomingMessage): Promise<{ token: string; session: Session } | undefined> {
  const signed = getCookie(req, SESSION_COOKIE);
  if (!signed) return undefined;
  const [token, signature] = signed.split(".");
  if (!token || !signature) return undefined;
  const expected = createHmac("sha256", sessionSecret).update(token).digest("base64url");
  const supplied = Buffer.from(signature), expectedBytes = Buffer.from(expected);
  if (supplied.length !== expectedBytes.length || !timingSafeEqual(supplied, expectedBytes)) return undefined;
  const result = await pool.query<{username:string;role:Role;permission_overrides:Record<string,boolean>;csrf_token:string;expires_at:Date}>(
    "SELECT s.username,u.role,u.permission_overrides,s.csrf_token,s.expires_at FROM admin_sessions s JOIN admin_users u ON u.username=s.username WHERE s.token_hash=$1 AND s.expires_at>NOW() AND u.is_active=TRUE",
    [createHash("sha256").update(token).digest("hex")]
  );
  const row = result.rows[0];
  if (!row) return undefined;
  return { token, session: { username: row.username, role: row.role, permissions: row.permission_overrides ?? {}, csrfToken: row.csrf_token, expiresAt: new Date(row.expires_at).getTime() } };
}
async function requireSession(req: IncomingMessage, res: ServerResponse): Promise<Session | undefined> {
  const current = await getSession(req);
  if (!current) { sendJson(res, 401, { error: "Authentification requise." }); return undefined; }
  return current.session;
}
async function requireOwner(req: IncomingMessage, res: ServerResponse): Promise<Session | undefined> {
  const session = await requireSession(req, res);
  if (!session) return undefined;
  if (session.role !== "owner") { sendJson(res, 403, { error: "Cette section est réservée au propriétaire d'Etheria." }); return undefined; }
  return session;
}
const ROLE_PERMISSIONS: Record<Exclude<Role,"owner">, string[]> = {
  administrator: ["dashboard","players","technical","gameplay","world","content","settings","audit"],
  technical_developer: ["dashboard","technical"],
  gameplay_developer: ["dashboard","players","gameplay"],
  world_developer: ["dashboard","world"],
  content_developer: ["dashboard","content","gameplay"],
  observer: ["dashboard","players","audit"]
};
function hasPermission(session: Session, permission: string): boolean {
  if (session.role === "owner") return true;
  if (typeof session.permissions[permission] === "boolean") return session.permissions[permission];
  return ROLE_PERMISSIONS[session.role]?.includes(permission) ?? false;
}
async function requirePermission(req: IncomingMessage, res: ServerResponse, permission: string, mutation = false): Promise<Session | undefined> {
  const session = mutation ? await requireMutation(req,res) : await requireSession(req,res);
  if (!session) return undefined;
  if (!hasPermission(session,permission)) { sendJson(res,403,{error:"Permission insuffisante : "+permission}); return undefined; }
  if (mutation && session.role === "observer") { sendJson(res,403,{error:"Le rôle observateur ne peut effectuer aucune modification."}); return undefined; }
  return session;
}
function isSameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
async function requireMutation(req: IncomingMessage, res: ServerResponse): Promise<Session | undefined> {
  if (!isSameOrigin(req)) { sendJson(res, 403, { error: "Origine de requête refusée." }); return undefined; }
  const session = await requireSession(req, res);
  if (!session) return undefined;
  if (req.headers["x-csrf-token"] !== session.csrfToken) { sendJson(res, 403, { error: "Jeton de sécurité invalide." }); return undefined; }
  return session;
}
function setSessionCookie(res: ServerResponse, token: string): void {
  res.setHeader("Set-Cookie", SESSION_COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800" + (IS_PRODUCTION ? "; Secure" : ""));
}
function clearSessionCookie(res: ServerResponse): void {
  res.setHeader("Set-Cookie", SESSION_COOKIE + "=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0" + (IS_PRODUCTION ? "; Secure" : ""));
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
function requestIp(req: IncomingMessage): string | null { return req.socket.remoteAddress ?? null; }
async function audit(actor: string, action: string, type: string, id: string | null, before: unknown, after: unknown, req: IncomingMessage): Promise<void> {
  if (!persistentAdminStore) return;
  await pool.query(
    "INSERT INTO admin_audit_log (actor_username, action, resource_type, resource_id, before_data, after_data, request_ip) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)",
    [actor, action, type, id, before === null ? null : JSON.stringify(before), after === null ? null : JSON.stringify(after), requestIp(req)]
  );
}
async function tableExists(name: string): Promise<boolean> {
  const result = await pool.query<{ exists: boolean }>("SELECT to_regclass($1) IS NOT NULL AS exists", ["public." + name]);
  return result.rows[0]?.exists === true;
}
async function getTableCounts(): Promise<Array<{ name: string; rows: number }>> {
  const result = await pool.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name"
  );
  const counts: Array<{ name: string; rows: number }> = [];
  for (const row of result.rows) {
    const name = row.table_name;
    const count = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM public."' + name.replace(/"/g, '""') + '"');
    counts.push({ name, rows: Number(count.rows[0]?.count ?? 0) });
  }
  return counts;
}
async function getOverview(): Promise<Record<string, unknown>> {
  const started = Date.now();
  await pool.query("SELECT 1");
  const tables = await getTableCounts();
  const count = (name: string): number | null => tables.find((table) => table.name === name)?.rows ?? null;
  const metric = (label: string, value: number | null, icon: string) => ({ label, value, icon });
  return {
    service: "online", database: "connected", databaseLatencyMs: Date.now() - started,
    checkedAt: new Date().toISOString(), tables,
    metrics: [
      metric("Comptes joueurs", count("accounts"), "users"),
      metric("Joueurs actifs (7 jours)", await tableExists("accounts") ? await scalarCount("SELECT COUNT(*) FROM accounts WHERE status='active' AND last_seen_at >= NOW()-INTERVAL '7 days'") : null, "users"),
      metric("Profils créés", count("player_profiles"), "user-round"),
      metric("Personnages actifs", await tableExists("characters") ? await scalarCount("SELECT COUNT(*) FROM characters WHERE status='active'") : null, "user-round"),
      metric("Personnages décédés", await tableExists("characters") ? await scalarCount("SELECT COUNT(*) FROM characters WHERE status='deceased'") : null, "user-round"),
      metric("Compagnons", count("companion_instances"), "paw-print"),
      metric("Transactions", count("currency_transactions"), "coins"),
      metric("Teas en circulation", await tableExists("wallets") ? await scalarCount("SELECT COALESCE(SUM(balance),0) FROM wallets WHERE currency_code='TEAS'") : null, "coins")
    ]
  };
}
async function scalarCount(sql: string): Promise<number> {
  const result = await pool.query<{ count: string }>(sql);
  return Number(result.rows[0]?.count ?? 0);
}

async function getActivityStats():Promise<Record<string,unknown>>{
  const days=14,now=new Date(),start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-days+1));
  const keys=Array.from({length:days},(_,i)=>new Date(start.getTime()+i*86400000).toISOString().slice(0,10));
  const series:Record<string,number[]>={accounts:Array(days).fill(0),characters:Array(days).fill(0),transactions:Array(days).fill(0)};
  const sources=[["accounts","accounts"],["characters","characters"],["currency_transactions","transactions"]] as const;
  for(const [table,key] of sources){
    if(!(await tableExists(table)))continue;
    const result=await pool.query("SELECT created_at::date::text AS day,COUNT(*)::int AS count FROM public."+table+" WHERE created_at >= $1 GROUP BY created_at::date",[start.toISOString()]);
    for(const row of result.rows){const index=keys.indexOf(String(row.day).slice(0,10));if(index>=0)series[key][index]=Number(row.count);}
  }
  return {days:keys,series};
}

async function getPlayers(): Promise<Array<Record<string, unknown>>> {
  if (!(await tableExists("accounts"))) return [];
  const profiles = await tableExists("player_profiles");
  const query = profiles
    ? "SELECT a.id::text, p.display_name, a.status, a.created_at, a.last_seen_at FROM accounts a LEFT JOIN player_profiles p ON p.account_id=a.id ORDER BY a.created_at DESC LIMIT 100"
    : "SELECT a.id::text, NULL::text AS display_name, a.status, a.created_at, a.last_seen_at FROM accounts a ORDER BY a.created_at DESC LIMIT 100";
  const result = await pool.query(query);
  return result.rows.map((row: Record<string, unknown>) => ({
    id: String(row.id), displayName: row.display_name ?? "Profil non créé",
    status: row.status, createdAt: row.created_at, lastSeenAt: row.last_seen_at
  }));
}
async function getSchema(): Promise<Array<Record<string, unknown>>> {
  const result = await pool.query("SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name, ordinal_position");
  return result.rows;
}
async function getDiagnostics(): Promise<Record<string, unknown>> {
  const expected = ["accounts","account_identities","player_profiles","currencies","wallets","currency_transactions","characters","companion_regions","companion_species_catalog","companion_instances","world_continents","countries","world_administrative_areas","world_settlements","world_local_content","world_clock","world_time_zones","world_institutions","admin_users","admin_settings","world_laws","admin_audit_log"];
  const present: string[] = [], missing: string[] = [];
  for (const table of expected) (await tableExists(table) ? present : missing).push(table);
  const migration = await pool.query<{ exists: boolean }>("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists");
  const security = await pool.query<{ table_name:string; row_security:boolean }>("SELECT c.relname AS table_name,c.relrowsecurity AS row_security FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname=ANY($1)",[["accounts","account_identities","player_profiles","characters","companion_instances","admin_users","admin_settings","world_laws","world_institutions","world_clock","world_time_zones","admin_audit_log"]]);
  const exposed = security.rows.filter(row=>!row.row_security).map(row=>row.table_name);
  const checks: Array<{ name: string; status: string; detail: string }> = [
    { name: "Connexion PostgreSQL", status: "ok", detail: "La base répond à SELECT 1." },
    { name: "Schéma de contrôle", status: persistentAdminStore ? "ok" : "missing", detail: persistentAdminStore ? "Comptes, paramètres et journal persistants disponibles." : "Migration 0036 non appliquée : comptes et configuration restent en mode bootstrap." },
    { name: "Registre des migrations", status: migration.rows[0]?.exists ? "ok" : "missing", detail: migration.rows[0]?.exists ? "Registre détecté." : "Aucun registre schema_migrations détecté." },
    { name: "Tables attendues", status: missing.length === 0 ? "ok" : "warning", detail: present.length + " présentes, " + missing.length + " absentes : " + missing.join(", ") },
    { name: "Row Level Security", status: exposed.length === 0 ? "ok" : "warning", detail: exposed.length ? "RLS désactivé sur : " + exposed.join(", ") : "RLS activé sur les tables sensibles détectées." },
    { name: "Sauvegarde restaurable", status: "unknown", detail: "Aucune vérification de restauration automatique n'est configurée. Vérifier la sauvegarde Supabase manuellement." }
  ];
  return { checkedAt: new Date().toISOString(), checks, presentTables: present, missingTables: missing, note: "Diagnostic en lecture seule. Aucune migration, correction ou sauvegarde n'est lancée depuis cette page." };
}
async function getWorldClock(): Promise<Record<string, unknown>> {
  if (!(await tableExists("world_clock"))) return { available: false };
  const result = await pool.query(
    "SELECT world_minute::text,anchored_at,world_minutes_per_real_minute::text,is_paused,revision,updated_at FROM world_clock WHERE singleton=TRUE"
  );
  const row = result.rows[0];
  if (!row) return { available: true, configured: false };
  const worldMinute = projectWorldMinute({
    worldMinute: Number(row.world_minute),
    anchoredAt: new Date(row.anchored_at),
    worldMinutesPerRealMinute: Number(row.world_minutes_per_real_minute),
    paused: row.is_paused
  }, new Date());
  const absoluteDay = Math.floor(worldMinute / 1440) + 1;
  const dayOfYear = ((absoluteDay - 1) % 120) + 1;
  return {
    available: true, configured: true, worldMinute,
    year: Math.floor((absoluteDay - 1) / 120) + 1,
    dayOfYear, cycle: Math.floor((dayOfYear - 1) / 24) + 1,
    dayOfCycle: ((dayOfYear - 1) % 24) + 1,
    hour: Math.floor((worldMinute % 1440) / 60),
    minute: worldMinute % 60,
    speed: Number(row.world_minutes_per_real_minute),
    isPaused: row.is_paused, revision: row.revision, updatedAt: row.updated_at
  };
}
async function updateWorldClock(body: Record<string, unknown>, actor: string, req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!(await tableExists("world_clock"))) throw new Error("Appliquez la migration 0032 pour activer l'horloge mondiale.");
  if (typeof body.isPaused !== "boolean") throw new Error("L'état de pause doit être explicite.");
  const speed = Number(body.speed);
  const expectedRevision = Number(body.expectedRevision);
  if (!Number.isFinite(speed) || speed < 0 || speed > 999999.999999) throw new Error("La vitesse doit être comprise entre 0 et 999999,999999 minute Etheria par minute réelle.");
  if (!body.isPaused && speed === 0) throw new Error("Une horloge en fonctionnement doit avoir une vitesse strictement positive.");
  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) throw new Error("Révision de l'horloge invalide.");
  const before = await pool.query("SELECT * FROM world_clock WHERE singleton=TRUE");
  if (!before.rowCount) throw new Error("L'horloge mondiale n'est pas initialisée.");
  if (before.rows[0].revision !== expectedRevision) throw new Error("L'horloge a changé : rechargez-la avant de la modifier.");
  const result = await pool.query(
    "UPDATE world_clock SET world_minute=world_minute+CASE WHEN is_paused THEN 0 ELSE FLOOR(EXTRACT(EPOCH FROM (NOW()-anchored_at))/60*world_minutes_per_real_minute)::bigint END,anchored_at=NOW(),world_minutes_per_real_minute=$1,is_paused=$2,revision=revision+1,updated_at=NOW() WHERE singleton=TRUE AND revision=$3 RETURNING *",
    [speed,body.isPaused,expectedRevision]
  );
  if (!result.rowCount) throw new Error("L'horloge a changé : rechargez-la avant de la modifier.");
  await audit(actor,"update","world_clock","singleton",before.rows[0],result.rows[0],req);
  return result.rows[0];
}
async function getLaws(includeSecret: boolean): Promise<Array<Record<string, unknown>>> {
  if (!(await tableExists("world_laws"))) return [];
  const result = await pool.query(
    "SELECT l.id,l.law_key,l.title,l.scope,l.status,l.summary,l.content,l.sanctions,l.effective_at,l.revision,l.country_id,l.administrative_area_id,l.created_at,l.updated_at," +
    "CASE WHEN c.is_secret=TRUE AND $1::boolean=FALSE THEN 'Pays secret' ELSE c.display_name END AS country_name," +
    "CASE WHEN $1::boolean=FALSE AND (c.is_secret=TRUE OR a.visibility='discovery_locked') THEN 'Territoire non communiqué' ELSE a.display_name END AS area_name " +
    "FROM world_laws l LEFT JOIN countries c ON c.id=l.country_id " +
    "LEFT JOIN world_administrative_areas a ON a.id=l.administrative_area_id " +
    "WHERE ($1::boolean OR (COALESCE(c.is_secret,FALSE)=FALSE AND c.continent_key IS DISTINCT FROM 'umbrelune' AND COALESCE(a.visibility,'public')='public')) " +
    "ORDER BY l.updated_at DESC",
    [includeSecret]
  );
  return result.rows;
}
async function getLawMeta(includeSecret: boolean): Promise<Record<string, unknown>> {
  const countries = await tableExists("countries")
    ? (await pool.query("SELECT id,display_name,continent_name,is_secret FROM countries WHERE ($1::boolean OR (is_secret=FALSE AND continent_key IS DISTINCT FROM 'umbrelune')) ORDER BY continent_name,display_name", [includeSecret])).rows
    : [];
  const areas = await tableExists("world_administrative_areas")
    ? (await pool.query(
      "SELECT a.id,a.display_name,a.country_id,a.area_type FROM world_administrative_areas a " +
      "JOIN countries c ON c.id=a.country_id " +
      "WHERE a.editorial_status <> 'retired' AND ($1::boolean OR (c.is_secret=FALSE AND c.continent_key IS DISTINCT FROM 'umbrelune' AND a.visibility='public')) ORDER BY a.display_name",
      [includeSecret]
    )).rows
    : [];
  return { countries, areas, available: await tableExists("world_laws") };
}
function validateSetting(body: Record<string, unknown>): { namespace: string; key: string; value: unknown; description: string | null } {
  const namespace = typeof body.namespace === "string" ? body.namespace.trim().toLowerCase() : "";
  const key = typeof body.key === "string" ? body.key.trim().toLowerCase() : "";
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(namespace) || !/^[a-z][a-z0-9_.-]{1,79}$/.test(key)) throw new Error("Espace ou clé de configuration invalide.");
  if (!("value" in body)) throw new Error("Une valeur JSON est obligatoire.");
  const encoded = JSON.stringify(body.value);
  if (encoded === undefined || encoded.length > 20_000) throw new Error("La valeur JSON est invalide ou trop volumineuse.");
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 300) : null;
  return { namespace, key, value: body.value, description };
}
async function getSettings(): Promise<Array<Record<string, unknown>>> {
  if (!(await tableExists("admin_settings"))) return [];
  const result = await pool.query("SELECT namespace,setting_key,value,description,revision,updated_by,updated_at FROM admin_settings ORDER BY namespace,setting_key");
  return result.rows;
}
async function upsertSetting(body: Record<string, unknown>, actor: string, req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!persistentAdminStore) throw new Error("Appliquez la migration 0036 pour activer les paramètres persistants.");
  const setting = validateSetting(body);
  const before = await pool.query("SELECT * FROM admin_settings WHERE namespace=$1 AND setting_key=$2", [setting.namespace, setting.key]);
  let result;
  if(before.rowCount){
    const expected=Number(body.expectedRevision);
    if(body.expectedRevision===undefined||before.rows[0].revision!==expected)throw new Error("Ce paramètre a changé : rechargez-le avant de le modifier.");
    result=await pool.query(
      "UPDATE admin_settings SET value=$3::jsonb,description=$4,revision=revision+1,updated_by=$5,updated_at=NOW() WHERE namespace=$1 AND setting_key=$2 AND revision=$6 RETURNING namespace,setting_key,value,description,revision,updated_by,updated_at",
      [setting.namespace,setting.key,JSON.stringify(setting.value),setting.description,actor,expected]
    );
  }else{
    result=await pool.query(
      "INSERT INTO admin_settings(namespace,setting_key,value,description,updated_by) VALUES($1,$2,$3::jsonb,$4,$5) ON CONFLICT(namespace,setting_key) DO NOTHING RETURNING namespace,setting_key,value,description,revision,updated_by,updated_at",
      [setting.namespace,setting.key,JSON.stringify(setting.value),setting.description,actor]
    );
  }
  if(!result.rowCount)throw new Error("Ce paramètre a été modifié par un autre administrateur. Rechargez la liste.");
  await audit(actor,before.rowCount?"update":"create","setting",setting.namespace+"."+setting.key,before.rows[0]??null,result.rows[0],req);
  return result.rows[0];
}
function validateLaw(body: Record<string, unknown>): Record<string, unknown> {
  const lawKey = typeof body.lawKey === "string" ? body.lawKey.trim().toLowerCase() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const scope = body.scope;
  const status = body.status ?? "draft";
  const content = typeof body.content === "string" ? body.content.trim() : "";
  const summary = typeof body.summary === "string" ? body.summary.trim() : "";
  if (!/^[a-z][a-z0-9_-]{1,79}$/.test(lawKey)) throw new Error("Identifiant de loi invalide.");
  if (title.length < 3 || title.length > 160) throw new Error("Le titre doit contenir de 3 à 160 caractères.");
  if (!["international","national","local"].includes(String(scope))) throw new Error("Portée juridique invalide.");
  if (!["draft","published","archived"].includes(String(status))) throw new Error("Statut de loi invalide.");
  if (!content || content.length > 20_000) throw new Error("Le texte doit contenir de 1 à 20 000 caractères.");
  if (summary.length > 500) throw new Error("Le résumé ne peut pas dépasser 500 caractères.");
  const countryId = typeof body.countryId === "string" && body.countryId ? body.countryId : null;
  const areaId = typeof body.areaId === "string" && body.areaId ? body.areaId : null;
  if (scope === "international" && (countryId || areaId)) throw new Error("Une loi internationale ne peut pas être rattachée à un pays ou territoire.");
  if (scope === "national" && (!countryId || areaId)) throw new Error("Une loi nationale doit être rattachée à un pays, sans territoire local.");
  if (scope === "local" && (!countryId || !areaId)) throw new Error("Une loi locale doit être rattachée à un pays et un territoire.");
  let sanctions: unknown = [];
  if (Array.isArray(body.sanctions)) sanctions = body.sanctions;
  else if (typeof body.sanctions === "string" && body.sanctions.trim()) {
    try { sanctions = JSON.parse(body.sanctions); } catch { throw new Error("Les sanctions doivent être un tableau JSON valide."); }
  }
  if (!Array.isArray(sanctions) || JSON.stringify(sanctions).length > 8000) throw new Error("Les sanctions doivent être un tableau JSON de 8 Ko maximum.");
  const effectiveAt = typeof body.effectiveAt === "string" && body.effectiveAt ? body.effectiveAt : null;
  if (effectiveAt && Number.isNaN(Date.parse(effectiveAt))) throw new Error("Date d'entrée en vigueur invalide.");
  return { lawKey, title, scope, status, content, summary, countryId, areaId, sanctions, effectiveAt };
}
async function createLaw(body: Record<string, unknown>, actor: string, req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!(await tableExists("world_laws"))) throw new Error("Appliquez la migration 0036 pour activer la gestion des lois.");
  const law = validateLaw(body);
  const result = await pool.query(
    "INSERT INTO world_laws(law_key,title,scope,country_id,administrative_area_id,status,summary,content,sanctions,effective_at,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$11) RETURNING *",
    [law.lawKey,law.title,law.scope,law.countryId,law.areaId,law.status,law.summary,law.content,JSON.stringify(law.sanctions),law.effectiveAt,actor]
  );
  await audit(actor,"create","law",String(result.rows[0].id),null,result.rows[0],req);
  return result.rows[0];
}
async function updateLaw(id: string, body: Record<string, unknown>, actor: string, req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!(await tableExists("world_laws"))) throw new Error("Appliquez la migration 0036 pour activer la gestion des lois.");
  const law = validateLaw(body);
  const before = await pool.query("SELECT * FROM world_laws WHERE id=$1",[id]);
  if (!before.rowCount) throw new Error("Loi introuvable.");
  const expectedRevision=Number(body.expectedRevision);
  if(before.rows[0].revision!==expectedRevision)throw new Error("Cette loi a changé : rechargez-la avant de la modifier.");
  const result = await pool.query(
    "UPDATE world_laws SET law_key=$2,title=$3,scope=$4,country_id=$5,administrative_area_id=$6,status=$7,summary=$8,content=$9,sanctions=$10::jsonb,effective_at=$11,revision=revision+1,updated_by=$12,updated_at=NOW() WHERE id=$1 AND revision=$13 RETURNING *",
    [id,law.lawKey,law.title,law.scope,law.countryId,law.areaId,law.status,law.summary,law.content,JSON.stringify(law.sanctions),law.effectiveAt,actor,expectedRevision]
  );
  if(!result.rowCount)throw new Error("Cette loi a changé : rechargez-la avant de la modifier.");
  await audit(actor,"update","law",id,before.rows[0],result.rows[0],req);
  return result.rows[0];
}
async function changeLawStatus(id: string, status: string, expectedRevision:number, actor: string, req: IncomingMessage): Promise<void> {
  if (!["draft","published","archived"].includes(status)) throw new Error("Statut invalide.");
  const before = await pool.query("SELECT * FROM world_laws WHERE id=$1",[id]);
  if (!before.rowCount) throw new Error("Loi introuvable.");
  if(before.rows[0].revision!==expectedRevision)throw new Error("Cette loi a changé : rechargez-la avant de modifier son statut.");
  const result = await pool.query("UPDATE world_laws SET status=$2,revision=revision+1,updated_by=$3,updated_at=NOW() WHERE id=$1 AND revision=$4 RETURNING *",[id,status,actor,expectedRevision]);
  if(!result.rowCount)throw new Error("Cette loi a changé : rechargez-la avant de modifier son statut.");
  await audit(actor,"status_change","law",id,before.rows[0],result.rows[0],req);
}
async function getAudit(includeSecret:boolean): Promise<Array<Record<string, unknown>>> {
  if (!(await tableExists("admin_audit_log"))) return [];
  const result = await pool.query("SELECT id,actor_username,action,resource_type,resource_id,before_data,after_data,request_ip,created_at FROM admin_audit_log ORDER BY created_at DESC LIMIT 200");
  if(includeSecret)return result.rows;
  const hidden = new Map<string,Set<string>>();
  const addHidden = (type:string, ids:string[]) => hidden.set(type,new Set(ids));
  if(await tableExists("countries"))addHidden("country",(await pool.query("SELECT id::text FROM countries WHERE is_secret=TRUE OR continent_key='umbrelune'")).rows.map(row=>String(row.id)));
  if(await tableExists("world_laws"))addHidden("law",(await pool.query("SELECT l.id::text FROM world_laws l LEFT JOIN countries c ON c.id=l.country_id LEFT JOIN world_administrative_areas a ON a.id=l.administrative_area_id WHERE c.is_secret=TRUE OR c.continent_key='umbrelune' OR a.visibility='discovery_locked'")).rows.map(row=>String(row.id)));
  if(await tableExists("world_institutions"))addHidden("institution",(await pool.query("SELECT i.id::text FROM world_institutions i LEFT JOIN countries c ON c.id=i.country_id WHERE i.visibility<>'public' OR c.continent_key='umbrelune' OR c.is_secret=TRUE")).rows.map(row=>String(row.id)));
  if(await tableExists("companion_species_catalog")&&await tableExists("companion_regions"))addHidden("companion_species",(await pool.query("SELECT s.species_key FROM companion_species_catalog s JOIN companion_regions r ON r.region_key=s.region_key WHERE r.visibility<>'public'")).rows.map(row=>String(row.species_key)));
  return result.rows.filter(entry=>!hidden.get(String(entry.resource_type))?.has(String(entry.resource_id)));
}
async function listAdminUsers(): Promise<Array<Record<string, unknown>>> {
  if (!persistentAdminStore) return BOOTSTRAP_USERS.map(u=>({username:u.username,role:u.role,is_active:true,source:"environment"}));
  const result = await pool.query("SELECT id,username,role,is_active,permission_overrides,created_at,last_login_at FROM admin_users ORDER BY created_at");
  return result.rows;
}
async function createAdminUser(body: Record<string, unknown>, actor: string, req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!persistentAdminStore) throw new Error("Appliquez la migration 0036 pour gérer les comptes depuis le panneau.");
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const role = body.role;
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new Error("Identifiant invalide (3 à 32 caractères).");
  if (password.length < 14 || password.length > 200) throw new Error("Le mot de passe doit contenir au moins 14 caractères.");
  if (typeof role !== "string" || !["owner","administrator","technical_developer","gameplay_developer","world_developer","content_developer","observer"].includes(role)) throw new Error("Rôle invalide.");
  const overrides = body.permissionOverrides && typeof body.permissionOverrides === "object" && !Array.isArray(body.permissionOverrides) ? body.permissionOverrides : {};
  const result = await pool.query("INSERT INTO admin_users(username,role,password_hash,created_by,permission_overrides) VALUES($1,$2,$3,$4,$5::jsonb) RETURNING id,username,role,is_active,permission_overrides,created_at",[username,role,hashPassword(password),actor,JSON.stringify(overrides)]);
  await audit(actor,"create","admin_user",String(result.rows[0].id),null,{...result.rows[0],password_hash:"[masqué]"},req);
  return result.rows[0];
}
async function updateAdminUser(id: string, body: Record<string, unknown>, actor: string, req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!persistentAdminStore) throw new Error("Appliquez la migration 0036 pour gérer les comptes depuis le panneau.");
  const before = await pool.query("SELECT id,username,role,is_active FROM admin_users WHERE id=$1",[id]);
  if (!before.rowCount) throw new Error("Compte administrateur introuvable.");
  const current = before.rows[0];
  const role = body.role === undefined ? current.role : body.role;
  const active = body.isActive === undefined ? current.is_active : body.isActive;
  if (typeof role !== "string" || !["owner","administrator","technical_developer","gameplay_developer","world_developer","content_developer","observer"].includes(role)) throw new Error("Rôle invalide.");
  if (typeof active !== "boolean") throw new Error("État du compte invalide.");
  if (current.username === actor && (!active || role !== "owner")) throw new Error("Vous ne pouvez pas désactiver ou rétrograder votre propre compte.");
  if (current.role === "owner" && (role !== "owner" || !active)) {
    const owners = await pool.query("SELECT COUNT(*)::int AS count FROM admin_users WHERE role='owner' AND is_active=TRUE AND id<>$1",[id]);
    if (owners.rows[0].count < 1) throw new Error("Il doit rester au moins un propriétaire actif.");
  }
  const overrides = body.permissionOverrides && typeof body.permissionOverrides === "object" && !Array.isArray(body.permissionOverrides) ? body.permissionOverrides : undefined;
  const result = await pool.query("UPDATE admin_users SET role=$2,is_active=$3,permission_overrides=COALESCE($4::jsonb,permission_overrides),updated_at=NOW() WHERE id=$1 RETURNING id,username,role,is_active,permission_overrides,created_at,last_login_at",[id,role,active,overrides ? JSON.stringify(overrides) : null]);
  if (!active || role !== current.role) {
    await pool.query("DELETE FROM admin_sessions WHERE username=$1",[current.username]);
  }
  await audit(actor,"update","admin_user",id,current,result.rows[0],req);
  return result.rows[0];
}

async function resetAdminPassword(id:string,password:string,actor:string,req:IncomingMessage):Promise<void>{
  if(!persistentAdminStore)throw new Error("Appliquez la migration 0036 pour gérer les comptes depuis le panneau.");
  if(password.length<14||password.length>200)throw new Error("Le mot de passe doit contenir au moins 14 caractères.");
  const before=await pool.query("SELECT id,username,role,is_active FROM admin_users WHERE id=$1",[id]);if(!before.rowCount)throw new Error("Compte administrateur introuvable.");
  await pool.query("UPDATE admin_users SET password_hash=$2,updated_at=NOW() WHERE id=$1",[id,hashPassword(password)]);
  await pool.query("DELETE FROM admin_sessions WHERE username=$1",[before.rows[0].username]);
  await audit(actor,"password_reset","admin_user",id,before.rows[0],{...before.rows[0],password_hash:"[masqué]"},req);
}

async function authenticate(username: string, password: string): Promise<{username:string;role:Role}|null> {
  if (persistentAdminStore) {
    const result = await pool.query<{username:string;role:Role;password_hash:string}>("SELECT username,role,password_hash FROM admin_users WHERE username=$1 AND is_active=TRUE",[username]);
    const user = result.rows[0];
    if (!user || !verifyPassword(password,user.password_hash)) return null;
    await pool.query("UPDATE admin_users SET last_login_at=NOW() WHERE username=$1",[username]);
    return {username:user.username,role:user.role};
  }
  const user = BOOTSTRAP_USERS.find(candidate=>candidate.username===username);
  return user && verifyPassword(password,user.passwordHash) ? {username:user.username,role:user.role} : null;
}

async function getCountries(includeSecret:boolean): Promise<Array<Record<string,unknown>>> {
  if (!(await tableExists("countries"))) return [];
  const result=await pool.query(
    "SELECT id,slug,continent_name,display_name,capital_name,is_secret,is_origin_available,admin_revision " +
    "FROM countries WHERE ($1::boolean OR is_secret=FALSE) ORDER BY continent_name,display_name NULLS LAST,slug",
    [includeSecret]
  );
  return result.rows;
}
async function updateCountry(id:string,body:Record<string,unknown>,actor:Session,req:IncomingMessage):Promise<Record<string,unknown>> {
  const before=await pool.query("SELECT * FROM countries WHERE id=$1",[id]);
  if(!before.rowCount)throw new Error("Pays introuvable.");
  const current=before.rows[0];
  const expectedRevision=Number(body.expectedRevision);
  if(current.admin_revision!==expectedRevision)throw new Error("Ce pays a changé : rechargez-le avant de le modifier.");
  if(current.is_secret && actor.role!=="owner")throw new Error("Seul le propriétaire peut modifier un pays secret.");
  const rawDisplay=body.displayName===undefined?current.display_name:String(body.displayName).trim();
  const rawCapital=body.capitalName===undefined?current.capital_name:String(body.capitalName).trim();
  const displayName=current.is_secret&&!rawDisplay?current.display_name:rawDisplay;
  const capitalName=current.is_secret&&!rawCapital?current.capital_name:rawCapital;
  const origin=body.isOriginAvailable===undefined?current.is_origin_available:body.isOriginAvailable;
  if(typeof origin!=="boolean")throw new Error("Disponibilité d'origine invalide.");
  if(!current.is_secret && (!displayName || displayName.length>100 || !capitalName || capitalName.length>100))throw new Error("Le nom et la capitale doivent contenir de 1 à 100 caractères.");
  if(current.is_secret && ((displayName===null)!==(capitalName===null) || (displayName!==null&&(displayName.length<2||displayName.length>100||capitalName.length<2||capitalName.length>100))))throw new Error("Pour révéler un pays secret, renseignez un nom et une capitale valides.");
  if(current.is_secret && origin)throw new Error("Un pays secret ne peut pas être choisi comme pays d'origine.");
  if(current.is_secret && (displayName!==current.display_name || capitalName!==current.capital_name) && actor.role!=="owner")throw new Error("Modification interdite.");
  const result=await pool.query("UPDATE countries SET display_name=$2,capital_name=$3,is_origin_available=$4,admin_revision=admin_revision+1 WHERE id=$1 AND admin_revision=$5 RETURNING id,slug,continent_name,display_name,capital_name,is_secret,is_origin_available,admin_revision",[id,displayName,capitalName,origin,expectedRevision]);
  if(!result.rowCount)throw new Error("Ce pays a changé : rechargez-le avant de le modifier.");
  const after=result.rows[0];
  await audit(actor.username,"update","country",id,current,after,req);
  return {...after,display_name:after.is_secret?"Pays secret":after.display_name,capital_name:after.is_secret?"Non communiqué":after.capital_name};
}
function validateInstitution(body:Record<string,unknown>):Record<string,unknown>{
  const key=typeof body.institutionKey==="string"?body.institutionKey.trim().toLowerCase():"";
  const name=typeof body.displayName==="string"?body.displayName.trim():"";
  const type=body.institutionType,jurisdiction=body.jurisdiction;
  const countryId=typeof body.countryId==="string"&&body.countryId?body.countryId:null;
  const areaId=typeof body.areaId==="string"&&body.areaId?body.areaId:null;
  const visibility=body.visibility??"public",status=body.status??"draft";
  if(!/^[a-z][a-z0-9_-]{1,79}$/.test(key))throw new Error("Identifiant d'institution invalide.");
  if(name.length<2||name.length>160)throw new Error("Le nom doit contenir de 2 à 160 caractères.");
  if(!["government","local_administration","court","mediation","guard","border_authority","rescue","maritime_authority","scientific","guild","council","other"].includes(String(type)))throw new Error("Type d'institution invalide.");
  if(!["international","national","local"].includes(String(jurisdiction)))throw new Error("Compétence institutionnelle invalide.");
  if(jurisdiction==="international"&&(countryId||areaId))throw new Error("Une institution internationale ne dépend pas d'un pays ou territoire.");
  if(jurisdiction==="national"&&(!countryId||areaId))throw new Error("Une institution nationale doit être rattachée à un pays.");
  if(jurisdiction==="local"&&(!countryId||!areaId))throw new Error("Une institution locale doit être rattachée à un territoire.");
  if(!["public","discovery_locked"].includes(String(visibility))||!["draft","approved","retired"].includes(String(status)))throw new Error("Visibilité ou statut invalide.");
  return {key,name,type,jurisdiction,countryId,areaId,visibility,status,authorityScope:typeof body.authorityScope==="string"?body.authorityScope.slice(0,2000):"",description:typeof body.description==="string"?body.description.slice(0,8000):""};
}
async function getInstitutions(includeSecret:boolean):Promise<Array<Record<string,unknown>>>{
  if(!(await tableExists("world_institutions")))return[];
  const result=await pool.query(
    "SELECT i.*,c.display_name AS country_name,a.display_name AS area_name FROM world_institutions i " +
    "LEFT JOIN countries c ON c.id=i.country_id LEFT JOIN world_administrative_areas a ON a.id=i.administrative_area_id " +
    "WHERE ($1::boolean OR (i.visibility='public' AND c.continent_key IS DISTINCT FROM 'umbrelune')) ORDER BY i.updated_at DESC",
    [includeSecret]
  );
  return result.rows.map(row=>({...row,country_name:!includeSecret&&row.visibility==="discovery_locked"?"Territoire secret":row.country_name,area_name:!includeSecret&&row.visibility==="discovery_locked"?"Lieu non communiqué":row.area_name}));
}
async function saveInstitution(id:string|null,body:Record<string,unknown>,actor:string,req:IncomingMessage):Promise<Record<string,unknown>>{
  if(!(await tableExists("world_institutions")))throw new Error("Appliquez la migration 0036 pour activer le registre institutionnel.");
  const v=validateInstitution(body);
  if(id){
    const before=await pool.query("SELECT * FROM world_institutions WHERE id=$1",[id]);if(!before.rowCount)throw new Error("Institution introuvable.");
    const expectedRevision=Number(body.expectedRevision);if(before.rows[0].revision!==expectedRevision)throw new Error("Cette institution a changé : rechargez-la avant de la modifier.");
    const result=await pool.query("UPDATE world_institutions SET institution_key=$2,display_name=$3,institution_type=$4,jurisdiction=$5,country_id=$6,administrative_area_id=$7,visibility=$8,editorial_status=$9,authority_scope=$10,description=$11,revision=revision+1,updated_by=$12,updated_at=NOW() WHERE id=$1 AND revision=$13 RETURNING *",[id,v.key,v.name,v.type,v.jurisdiction,v.countryId,v.areaId,v.visibility,v.status,v.authorityScope,v.description,actor,expectedRevision]);
    if(!result.rowCount)throw new Error("Cette institution a changé : rechargez-la avant de la modifier.");
    await audit(actor,"update","institution",id,before.rows[0],result.rows[0],req);return result.rows[0];
  }
  const result=await pool.query("INSERT INTO world_institutions(institution_key,display_name,institution_type,jurisdiction,country_id,administrative_area_id,visibility,editorial_status,authority_scope,description,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) RETURNING *",[v.key,v.name,v.type,v.jurisdiction,v.countryId,v.areaId,v.visibility,v.status,v.authorityScope,v.description,actor]);
  await audit(actor,"create","institution",String(result.rows[0].id),null,result.rows[0],req);return result.rows[0];
}

async function createCompanionSpecies(body:Record<string,unknown>,actor:string,req:IncomingMessage):Promise<Record<string,unknown>>{
  if(!(await tableExists("companion_species_catalog")))throw new Error("Appliquez la migration 0023 pour activer le catalogue des espèces.");
  const key=typeof body.speciesKey==="string"?body.speciesKey.trim().toLowerCase():"";
  const name=typeof body.displayName==="string"?body.displayName.trim():"";
  const region=typeof body.regionKey==="string"?body.regionKey:"";
  const element=body.element,status=body.editorialStatus??"draft",availability=body.availabilityStatus??"unavailable";
  if(!/^[a-z][a-z0-9_]{1,79}$/.test(key))throw new Error("Identifiant d'espèce invalide.");
  if(name.length<2||name.length>100)throw new Error("Nom d'espèce invalide.");
  if(!["eau","feu","electrique","terre","air","magie","psy","ombre"].includes(String(element)))throw new Error("Élément invalide.");
  if(!["draft","approved"].includes(String(status))||!["unavailable","discoverable","available","retired"].includes(String(availability)))throw new Error("Statut d'espèce invalide.");
  if(status==="draft"&&availability!=="unavailable")throw new Error("Une espèce en brouillon doit rester indisponible.");
  const result=await pool.query("INSERT INTO companion_species_catalog(species_key,display_name,region_key,element,editorial_status,availability_status) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",[key,name,region,element,status,availability]);
  await pool.query("INSERT INTO companion_species_admin_events(action,entity_type,entity_key,revision,before_state,after_state) VALUES('species_created','species',$1,$2,NULL,$3::jsonb)",[key,result.rows[0].revision,JSON.stringify(result.rows[0])]);
  await audit(actor,"create","companion_species",key,null,result.rows[0],req);return result.rows[0];
}

async function getCompanionSpecies(includeSecret:boolean):Promise<Array<Record<string,unknown>>>{
  if(!(await tableExists("companion_species_catalog")))return[];
  const result=await pool.query(
    "SELECT s.species_key,s.display_name,s.region_key,r.display_name AS region_name,s.element,s.editorial_status,s.availability_status,s.revision,s.updated_at,(SELECT COUNT(*)::int FROM companion_species_forms f WHERE f.species_key=s.species_key) AS forms_count FROM companion_species_catalog s JOIN companion_regions r ON r.region_key=s.region_key WHERE ($1::boolean OR r.visibility='public') ORDER BY r.display_name,s.display_name",
    [includeSecret]
  );
  return result.rows;
}
async function isPublicCompanionRegion(regionKey:string):Promise<boolean>{
  const result=await pool.query("SELECT visibility FROM companion_regions WHERE region_key=$1",[regionKey]);
  return result.rows[0]?.visibility==="public";
}
async function isPublicLawScope(countryId:unknown,areaId:unknown):Promise<boolean>{
  if(!countryId)return !areaId;
  const result=await pool.query("SELECT c.is_secret,c.continent_key,a.visibility FROM countries c LEFT JOIN world_administrative_areas a ON a.id=$2 WHERE c.id=$1",[countryId,areaId??null]);
  const row=result.rows[0];
  return !!row&&!row.is_secret&&row.continent_key!=="umbrelune"&&(!areaId||row.visibility==="public");
}
async function isPublicInstitutionScope(countryId:unknown,visibility:unknown):Promise<boolean>{
  if(visibility!=="public")return false;
  if(!countryId)return true;
  const result=await pool.query("SELECT is_secret,continent_key FROM countries WHERE id=$1",[countryId]);
  return !!result.rows[0]&&!result.rows[0].is_secret&&result.rows[0].continent_key!=="umbrelune";
}
async function saveCompanionSpecies(key:string,body:Record<string,unknown>,actor:string,req:IncomingMessage):Promise<Record<string,unknown>>{
  if(!(await tableExists("companion_species_catalog")))throw new Error("Appliquez la migration 0023 pour activer le catalogue des espèces.");
  const name=typeof body.displayName==="string"?body.displayName.trim():"";
  const region=typeof body.regionKey==="string"?body.regionKey:"";
  const element=typeof body.element==="string"?body.element:"";
  const status=body.editorialStatus,availability=body.availabilityStatus;
  const expectedRevision=Number(body.expectedRevision);
  if(name.length<2||name.length>100)throw new Error("Nom d'espèce invalide.");
  if(!["draft","approved"].includes(String(status)))throw new Error("Statut éditorial invalide.");
  if(!["unavailable","discoverable","available","retired"].includes(String(availability)))throw new Error("Disponibilité invalide.");
  const before=await pool.query("SELECT * FROM companion_species_catalog WHERE species_key=$1",[key]);
  if(!before.rowCount)throw new Error("Espèce introuvable.");
  const result=await updatePersistedSpeciesDefinition(pool,{
    speciesKey:key,displayName:name,regionKey:region,element,
    editorialStatus:status as "draft"|"approved",
    availabilityStatus:availability as "unavailable"|"discoverable"|"available"|"retired",
    expectedRevision
  });
  const after=await pool.query("SELECT * FROM companion_species_catalog WHERE species_key=$1",[key]);
  await audit(actor,"update","companion_species",key,before.rows[0],after.rows[0],req);
  return {...after.rows[0],revision:result.revision};
}


async function rollbackAuditEntry(id:string,actor:string,req:IncomingMessage):Promise<void>{
  if(!persistentAdminStore)throw new Error("Appliquez la migration 0036 pour activer le journal.");
  const entry=await pool.query("SELECT * FROM admin_audit_log WHERE id=$1",[id]);
  if(!entry.rowCount)throw new Error("Entrée d'audit introuvable.");
  const log=entry.rows[0],before=log.before_data as Record<string,unknown>|null;
  if(!before)throw new Error("Cette action ne possède pas d'état précédent restaurable.");
  let current:unknown=null,restored:unknown=null;
  if(log.resource_type==="setting"){
    const namespace=String(before.namespace),key=String(before.setting_key);
    const now=await pool.query("SELECT * FROM admin_settings WHERE namespace=$1 AND setting_key=$2",[namespace,key]);current=now.rows[0]??null;
    const result=await pool.query("INSERT INTO admin_settings(namespace,setting_key,value,description,revision,updated_by) VALUES($1,$2,$3::jsonb,$4,1,$5) ON CONFLICT(namespace,setting_key) DO UPDATE SET value=EXCLUDED.value,description=EXCLUDED.description,revision=admin_settings.revision+1,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING *",[namespace,key,JSON.stringify(before.value),before.description??null,actor]);restored=result.rows[0];
  }else if(log.resource_type==="law"){
    const now=await pool.query("SELECT * FROM world_laws WHERE id=$1",[log.resource_id]);if(!now.rowCount)throw new Error("La loi a été supprimée et ne peut pas être restaurée ici.");current=now.rows[0];
    const result=await pool.query("UPDATE world_laws SET law_key=$2,title=$3,scope=$4,country_id=$5,administrative_area_id=$6,status=$7,summary=$8,content=$9,sanctions=$10::jsonb,effective_at=$11,revision=revision+1,updated_by=$12,updated_at=NOW() WHERE id=$1 RETURNING *",[log.resource_id,before.law_key,before.title,before.scope,before.country_id,before.administrative_area_id,before.status,before.summary,before.content,JSON.stringify(before.sanctions??[]),before.effective_at,actor]);restored=result.rows[0];
  }else if(log.resource_type==="institution"){
    const now=await pool.query("SELECT * FROM world_institutions WHERE id=$1",[log.resource_id]);if(!now.rowCount)throw new Error("L'institution a été supprimée et ne peut pas être restaurée ici.");current=now.rows[0];
    const result=await pool.query("UPDATE world_institutions SET institution_key=$2,display_name=$3,institution_type=$4,jurisdiction=$5,country_id=$6,administrative_area_id=$7,visibility=$8,editorial_status=$9,authority_scope=$10,description=$11,revision=revision+1,updated_by=$12,updated_at=NOW() WHERE id=$1 RETURNING *",[log.resource_id,before.institution_key,before.display_name,before.institution_type,before.jurisdiction,before.country_id,before.administrative_area_id,before.visibility,before.editorial_status,before.authority_scope,before.description,actor]);restored=result.rows[0];
  }else if(log.resource_type==="country"){
    const now=await pool.query("SELECT * FROM countries WHERE id=$1",[log.resource_id]);if(!now.rowCount)throw new Error("Le pays est introuvable.");current=now.rows[0];
    const result=await pool.query("UPDATE countries SET display_name=$2,capital_name=$3,is_origin_available=$4,admin_revision=admin_revision+1 WHERE id=$1 RETURNING id,slug,continent_name,display_name,capital_name,is_secret,is_origin_available,admin_revision",[log.resource_id,before.display_name,before.capital_name,before.is_origin_available]);restored=result.rows[0];
  }else if(log.resource_type==="world_clock"){
    const now=await pool.query("SELECT * FROM world_clock WHERE singleton=TRUE");if(!now.rowCount)throw new Error("L'horloge mondiale n'est pas initialisée.");current=now.rows[0];
    const result=await pool.query("UPDATE world_clock SET world_minute=world_minute+CASE WHEN is_paused THEN 0 ELSE FLOOR(EXTRACT(EPOCH FROM (NOW()-anchored_at))/60*world_minutes_per_real_minute)::bigint END,anchored_at=NOW(),world_minutes_per_real_minute=$1,is_paused=$2,revision=revision+1,updated_at=NOW() WHERE singleton=TRUE RETURNING *",[Number(before.world_minutes_per_real_minute),Boolean(before.is_paused)]);restored=result.rows[0];
  }else if(log.resource_type==="companion_species"){
    const key=String(log.resource_id);const now=await pool.query("SELECT * FROM companion_species_catalog WHERE species_key=$1",[key]);if(!now.rowCount)throw new Error("L'espèce est introuvable.");current=now.rows[0];
    const result=await pool.query("UPDATE companion_species_catalog SET display_name=$2,region_key=$3,element=$4,editorial_status=$5,availability_status=$6,revision=revision+1,updated_at=NOW() WHERE species_key=$1 RETURNING *",[key,before.display_name,before.region_key,before.element,before.editorial_status,before.availability_status]);
    const restoredSpecies=result.rows[0] as Record<string,unknown>;restored=restoredSpecies;
    await pool.query("INSERT INTO companion_species_admin_events(action,entity_type,entity_key,revision,before_state,after_state) VALUES('species_updated','species',$1,$2,$3::jsonb,$4::jsonb)",[key,restoredSpecies.revision,JSON.stringify(current),JSON.stringify(restoredSpecies)]);
  }else throw new Error("La restauration de cette catégorie n'est pas prise en charge.");
  await audit(actor,"rollback",String(log.resource_type),String(log.resource_id),current,restored,req);
}


async function deleteSetting(namespace:string,key:string,expectedRevision:number,actor:string,req:IncomingMessage):Promise<void>{
  if(!persistentAdminStore)throw new Error("Appliquez la migration 0036 pour activer les paramètres persistants.");
  const before=await pool.query("SELECT * FROM admin_settings WHERE namespace=$1 AND setting_key=$2",[namespace,key]);
  if(!before.rowCount)throw new Error("Paramètre introuvable.");
  if(before.rows[0].revision!==expectedRevision)throw new Error("Ce paramètre a changé : rechargez-le avant de le supprimer.");
  const removed=await pool.query("DELETE FROM admin_settings WHERE namespace=$1 AND setting_key=$2 AND revision=$3",[namespace,key,expectedRevision]);
  if(!removed.rowCount)throw new Error("Ce paramètre a changé : rechargez-le avant de le supprimer.");
  await audit(actor,"delete","setting",namespace+"."+key,before.rows[0],null,req);
}
async function exportAdminConfiguration():Promise<Record<string,unknown>>{
  const result:Record<string,unknown>={exportedAt:new Date().toISOString(),formatVersion:2,warning:"Export des données de configuration uniquement. Ceci n'est pas une sauvegarde complète de PostgreSQL et ne contient aucune donnée personnelle de joueur."};
  if(await tableExists("world_continents"))result.continents=(await pool.query("SELECT continent_key,display_name,visibility,revision FROM world_continents ORDER BY continent_key")).rows;
  if(await tableExists("countries"))result.countries=(await pool.query("SELECT slug,continent_key,continent_name,display_name,capital_name,is_secret,is_origin_available FROM countries ORDER BY slug")).rows;
  if(await tableExists("world_geographic_features"))result.geographicFeatures=(await pool.query("SELECT feature_key,display_name,feature_type,continent_key,parent_feature_id,visibility,editorial_status,description,revision FROM world_geographic_features ORDER BY feature_key")).rows;
  if(await tableExists("world_settlements"))result.settlements=(await pool.query("SELECT settlement_key,display_name,country_id,settlement_type,administrative_area_id,parent_settlement_id,is_capital,visibility,editorial_status,description,revision FROM world_settlements ORDER BY settlement_key")).rows;
  if(await tableExists("world_administrative_areas"))result.administrativeAreas=(await pool.query("SELECT area_key,display_name,country_id,area_type,parent_area_id,visibility,editorial_status,description,revision FROM world_administrative_areas ORDER BY area_key")).rows;
  if(await tableExists("world_local_content"))result.localContent=(await pool.query("SELECT content_key,display_name,settlement_id,content_kind,visibility,editorial_status,description,cultural_tags,cultural_rationale,payload,start_day,end_day,revision FROM world_local_content ORDER BY content_key")).rows;
  if(await tableExists("world_clock"))result.worldClock=(await pool.query("SELECT world_minute,anchored_at,world_minutes_per_real_minute,is_paused,revision,updated_at FROM world_clock WHERE singleton=TRUE")).rows;
  if(await tableExists("world_time_zones"))result.timeZones=(await pool.query("SELECT zone_key,display_name,utc_offset_minutes,longitude_degrees,seasonal_clock_change,editorial_status,revision FROM world_time_zones ORDER BY zone_key")).rows;
  if(await tableExists("admin_settings"))result.settings=(await pool.query("SELECT namespace,setting_key,value,description,revision,updated_by,updated_at FROM admin_settings ORDER BY namespace,setting_key")).rows;
  if(await tableExists("world_laws"))result.laws=(await pool.query("SELECT law_key,title,scope,country_id,administrative_area_id,status,summary,content,sanctions,effective_at,revision FROM world_laws ORDER BY law_key")).rows;
  if(await tableExists("world_institutions"))result.institutions=(await pool.query("SELECT institution_key,display_name,institution_type,jurisdiction,country_id,administrative_area_id,authority_scope,description,visibility,editorial_status,revision FROM world_institutions ORDER BY institution_key")).rows;
  if(await tableExists("companion_regions"))result.companionRegions=(await pool.query("SELECT region_key,display_name,visibility,revision FROM companion_regions ORDER BY region_key")).rows;
  if(await tableExists("companion_species_catalog"))result.companionSpecies=(await pool.query("SELECT species_key,display_name,region_key,element,editorial_status,availability_status,revision FROM companion_species_catalog ORDER BY species_key")).rows;
  if(await tableExists("companion_species_forms"))result.companionSpeciesForms=(await pool.query("SELECT species_key,form_key,display_name,form_order FROM companion_species_forms ORDER BY species_key,form_order")).rows;
  if(await tableExists("admin_audit_log"))result.audit=(await pool.query("SELECT id,actor_username,action,resource_type,resource_id,before_data,after_data,created_at FROM admin_audit_log ORDER BY created_at DESC LIMIT 1000")).rows;
  if(await tableExists("admin_users"))result.adminUsers=(await pool.query("SELECT username,role,is_active,created_at,last_login_at FROM admin_users ORDER BY username")).rows;
  return result;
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
function handleError(error: unknown, res: ServerResponse): void {
  const dbCode = typeof error === "object" && error !== null && "code" in error ? String((error as {code:unknown}).code) : "";
  const message = error instanceof Error ? error.message : "Erreur interne.";
  if (dbCode === "23505") { sendJson(res,409,{error:"Cette clé existe déjà."}); return; }
  if (message.includes("a changé")) { sendJson(res,409,{error:message}); return; }
  if (dbCode === "23503" || dbCode === "23514" || dbCode === "22P02") { sendJson(res,400,{error:"Les données ne respectent pas les contraintes de la base."}); return; }
  if (message.includes("introuvable") || message.includes("Appliquez la migration") || message.includes("invalide") || message.includes("obligatoire") || message.includes("doit contenir") || message.includes("Vous ne pouvez pas") || message.includes("Il doit rester")) { sendJson(res,400,{error:message}); return; }
  console.error("[ADMIN] Requête échouée :", message);
  sendJson(res,500,{error:"Erreur interne du panneau d'administration."});
}
const server = createServer(async (req,res)=>{
  securityHeaders(res);
  const url = new URL(req.url ?? "/", "http://localhost");
  const method = req.method ?? "GET";
  try {
    if (method === "GET" && !url.pathname.startsWith("/api/")) { await serveStatic(url.pathname,res); return; }
    if (method === "GET" && url.pathname === "/api/session") {
      const current=await getSession(req);
      sendJson(res,200,current?{authenticated:true,username:current.session.username,role:current.session.role,csrfToken:current.session.csrfToken}:{authenticated:false});
      return;
    }
    if (method === "POST" && url.pathname === "/api/login") {
      if (!isSameOrigin(req)) { sendJson(res,403,{error:"Origine de requête refusée."}); return; }
      const ip=requestIp(req)??"unknown";
      if (!checkLoginLimit(ip)) { sendJson(res,429,{error:"Trop de tentatives. Réessayez dans quelques minutes."}); return; }
      const body=await readJson(req);
      const username=typeof body.username==="string"?body.username.trim().toLowerCase():"";
      const password=typeof body.password==="string"?body.password:"";
      const user=await authenticate(username,password);
      if (!user) { recordFailedLogin(ip); sendJson(res,401,{error:"Identifiants incorrects."}); return; }
      loginAttempts.delete(ip);
      const token=randomBytes(32).toString("base64url");
      const signed=token+"."+createHmac("sha256",sessionSecret).update(token).digest("base64url");
      const session:Session={username:user.username,role:user.role,permissions:{},csrfToken:randomBytes(32).toString("base64url"),expiresAt:Date.now()+SESSION_DURATION_MS};
      await pool.query("INSERT INTO admin_sessions(token_hash,username,csrf_token,expires_at) VALUES($1,$2,$3,to_timestamp($4/1000.0))",[createHash("sha256").update(token).digest("hex"),session.username,session.csrfToken,session.expiresAt]); setSessionCookie(res,signed);
      sendJson(res,200,{authenticated:true,username:session.username,role:session.role,csrfToken:session.csrfToken}); return;
    }
    if (method === "POST" && url.pathname === "/api/logout") {
      const current=await requireMutation(req,res); if (!current) return;
      const session=await getSession(req); if(session)await pool.query("DELETE FROM admin_sessions WHERE token_hash=$1",[createHash("sha256").update(session.token).digest("hex")]);
      clearSessionCookie(res); sendJson(res,200,{authenticated:false}); return;
    }
    if (url.pathname.startsWith("/api/") && !(await getSession(req))) { sendJson(res,401,{error:"Authentification requise."}); return; }
    if (method === "GET" && url.pathname === "/api/overview") { await requirePermission(req,res,"dashboard"); if(res.headersSent)return; sendJson(res,200,await getOverview()); return; }
    if (method === "GET" && url.pathname === "/api/stats/activity") { await requirePermission(req,res,"dashboard"); if(res.headersSent)return; sendJson(res,200,await getActivityStats()); return; }
    if (method === "GET" && url.pathname === "/api/players") { await requirePermission(req,res,"players"); if(res.headersSent)return; sendJson(res,200,{players:await getPlayers()}); return; }
    if (method === "GET" && url.pathname === "/api/schema") { await requirePermission(req,res,"technical"); if(res.headersSent)return; sendJson(res,200,{columns:await getSchema()}); return; }
    if (method === "GET" && url.pathname === "/api/world-clock") { await requirePermission(req,res,"world"); if(res.headersSent)return; sendJson(res,200,await getWorldClock()); return; }
    if (method === "PATCH" && url.pathname === "/api/world-clock") {
      const actor=await requirePermission(req,res,"world",true); if(!actor)return;
      const updated=await updateWorldClock(await readJson(req),actor.username,req); sendJson(res,200,{updated:true,revision:updated.revision}); return;
    }
    if (method === "GET" && url.pathname === "/api/diagnostics") { await requirePermission(req,res,"technical"); if(res.headersSent)return; sendJson(res,200,await getDiagnostics()); return; }
    if (method === "GET" && url.pathname === "/api/laws") { const viewer=await requirePermission(req,res,"world"); if(!viewer)return; sendJson(res,200,{laws:await getLaws(viewer.role==="owner")}); return; }
    if (method === "GET" && url.pathname === "/api/laws/meta") { const viewer=await requirePermission(req,res,"world"); if(!viewer)return; sendJson(res,200,await getLawMeta(viewer.role==="owner")); return; }
    if (method === "POST" && url.pathname === "/api/laws") {
      const actor=await requirePermission(req,res,"world",true); if(!actor)return;
      const body=await readJson(req);
      if(actor.role!=="owner"&&!(await isPublicLawScope(body.countryId,body.areaId))){sendJson(res,403,{error:"Accès propriétaire requis pour les lois d'un territoire secret."});return;}
      const result=await createLaw(body,actor.username,req); sendJson(res,201,{law:result}); return;
    }
    const lawMatch=url.pathname.match(/^\/api\/laws\/([0-9a-f-]+)$/i);
    if (lawMatch && method === "PUT") {
      const actor=await requirePermission(req,res,"world",true); if(!actor)return;
      const body=await readJson(req);
      if(actor.role!=="owner"){
        const current=await pool.query("SELECT country_id,administrative_area_id FROM world_laws WHERE id=$1",[lawMatch[1]]);
        if(current.rowCount&&!(await isPublicLawScope(current.rows[0].country_id,current.rows[0].administrative_area_id))){sendJson(res,403,{error:"Accès propriétaire requis pour modifier une loi d'un territoire secret."});return;}
        if(!(await isPublicLawScope(body.countryId,body.areaId))){sendJson(res,403,{error:"Accès propriétaire requis pour rattacher une loi à un territoire secret."});return;}
      }
      const result=await updateLaw(lawMatch[1],body,actor.username,req); sendJson(res,200,{law:result}); return;
    }
    const lawStatusMatch=url.pathname.match(/^\/api\/laws\/([0-9a-f-]+)\/status$/i);
    if (lawStatusMatch && method === "PATCH") {
      const actor=await requirePermission(req,res,"world",true); if(!actor)return;
      const body=await readJson(req);
      if(actor.role!=="owner"){
        const current=await pool.query("SELECT country_id,administrative_area_id FROM world_laws WHERE id=$1",[lawStatusMatch[1]]);
        if(current.rowCount&&!(await isPublicLawScope(current.rows[0].country_id,current.rows[0].administrative_area_id))){sendJson(res,403,{error:"Accès propriétaire requis pour publier une loi d'un territoire secret."});return;}
      }
      await changeLawStatus(lawStatusMatch[1],String(body.status??""),Number(body.expectedRevision),actor.username,req); sendJson(res,200,{updated:true}); return;
    }
    if (method === "GET" && url.pathname === "/api/settings") { await requirePermission(req,res,"settings"); if(res.headersSent)return; sendJson(res,200,{settings:await getSettings(),available:persistentAdminStore}); return; }
    if (method === "POST" && url.pathname === "/api/settings") {
      const actor=await requirePermission(req,res,"settings",true); if(!actor)return;
      const setting=await upsertSetting(await readJson(req),actor.username,req); sendJson(res,200,{setting}); return;
    }

    const rollbackMatch=url.pathname.match(/^\/api\/audit\/([0-9]+)\/rollback$/);
    if(rollbackMatch&&method==="POST"){const actor=await requirePermission(req,res,"settings",true);if(!actor)return;if(actor.role!=="owner"){sendJson(res,403,{error:"Accès propriétaire requis pour restaurer une modification."});return;}await rollbackAuditEntry(rollbackMatch[1],actor.username,req);sendJson(res,200,{restored:true});return;}


    const settingDeleteMatch=url.pathname.match(/^\/api\/settings\/([a-z][a-z0-9_-]{1,39})\/([a-z][a-z0-9_.-]{1,79})$/);
    if(settingDeleteMatch&&method==="DELETE"){const actor=await requirePermission(req,res,"settings",true);if(!actor)return;const body=await readJson(req);await deleteSetting(settingDeleteMatch[1],settingDeleteMatch[2],Number(body.expectedRevision),actor.username,req);sendJson(res,200,{deleted:true});return;}
    if(method==="GET"&&url.pathname==="/api/export/configuration"){await requireOwner(req,res);if(res.headersSent)return;res.writeHead(200,{"Content-Type":"application/json; charset=utf-8","Content-Disposition":"attachment; filename=etheria-admin-configuration.json","Cache-Control":"no-store"});res.end(JSON.stringify(await exportAdminConfiguration(),null,2));return;}

    if (method === "GET" && url.pathname === "/api/audit") { const viewer=await requirePermission(req,res,"audit"); if(!viewer)return; sendJson(res,200,{entries:await getAudit(viewer.role==="owner")}); return; }
    if (method === "GET" && url.pathname === "/api/admin-users") {
      await requireOwner(req,res); if(res.headersSent)return; sendJson(res,200,{users:await listAdminUsers(),persistent:persistentAdminStore}); return;
    }
    if (method === "POST" && url.pathname === "/api/admin-users") {
      const actor=await requirePermission(req,res,"settings",true); if(!actor)return;
      if(actor.role!=="owner"){sendJson(res,403,{error:"Accès propriétaire requis."});return;}
      const user=await createAdminUser(await readJson(req),actor.username,req); sendJson(res,201,{user}); return;
    }

    const adminPasswordMatch=url.pathname.match(/^\/api\/admin-users\/([0-9a-f-]+)\/reset-password$/i);
    if(adminPasswordMatch&&method==="POST"){const actor=await requirePermission(req,res,"settings",true);if(!actor)return;if(actor.role!=="owner"){sendJson(res,403,{error:"Accès propriétaire requis."});return;}const body=await readJson(req);await resetAdminPassword(adminPasswordMatch[1],typeof body.password==="string"?body.password:"",actor.username,req);sendJson(res,200,{reset:true});return;}

    const adminMatch=url.pathname.match(/^\/api\/admin-users\/([0-9a-f-]+)$/i);
    if (adminMatch && method === "PATCH") {
      const actor=await requirePermission(req,res,"settings",true); if(!actor)return;
      if(actor.role!=="owner"){sendJson(res,403,{error:"Accès propriétaire requis."});return;}
      const user=await updateAdminUser(adminMatch[1],await readJson(req),actor.username,req); sendJson(res,200,{user}); return;
    }

    if(method==="GET"&&url.pathname==="/api/countries"){const viewer=await requirePermission(req,res,"world");if(!viewer)return;sendJson(res,200,{countries:await getCountries(viewer.role==="owner")});return;}
    const countryMatch=url.pathname.match(/^\/api\/countries\/([0-9a-f-]+)$/i);
    if(countryMatch&&method==="PATCH"){const actor=await requirePermission(req,res,"world",true);if(!actor)return;const country=await updateCountry(countryMatch[1],await readJson(req),actor,req);sendJson(res,200,{country});return;}
    if(method==="GET"&&url.pathname==="/api/institutions"){const viewer=await requirePermission(req,res,"world");if(!viewer)return;sendJson(res,200,{institutions:await getInstitutions(viewer.role==="owner")});return;}
    if(method==="POST"&&url.pathname==="/api/institutions"){
      const actor=await requirePermission(req,res,"world",true);if(!actor)return;
      const body=await readJson(req);
      if(actor.role!=="owner"&&!(await isPublicInstitutionScope(body.countryId,body.visibility))){sendJson(res,403,{error:"Accès propriétaire requis pour créer une institution secrète."});return;}
      const institution=await saveInstitution(null,body,actor.username,req);sendJson(res,201,{institution});return;
    }
    const institutionMatch=url.pathname.match(/^\/api\/institutions\/([0-9a-f-]+)$/i);
    if(institutionMatch&&method==="PUT"){
      const actor=await requirePermission(req,res,"world",true);if(!actor)return;
      const body=await readJson(req);
      if(actor.role!=="owner"){
        const current=await pool.query("SELECT i.visibility,c.is_secret,c.continent_key FROM world_institutions i LEFT JOIN countries c ON c.id=i.country_id WHERE i.id=$1",[institutionMatch[1]]);
        const row=current.rows[0];
        if(row&&(row.visibility!=="public"||row.is_secret||row.continent_key==="umbrelune")){sendJson(res,403,{error:"Accès propriétaire requis pour modifier une institution secrète."});return;}
        if(!(await isPublicInstitutionScope(body.countryId,body.visibility))){sendJson(res,403,{error:"Accès propriétaire requis pour rattacher une institution à un territoire secret."});return;}
      }
      const institution=await saveInstitution(institutionMatch[1],body,actor.username,req);sendJson(res,200,{institution});return;
    }
    if(method==="POST"&&url.pathname==="/api/companions/catalog"){
      const actor=await requirePermission(req,res,"gameplay",true);if(!actor)return;
      const body=await readJson(req);
      if(actor.role!=="owner"&&!(await isPublicCompanionRegion(String(body.regionKey??"")))){sendJson(res,403,{error:"Accès propriétaire requis pour créer une espèce dans une région secrète."});return;}
      const species=await createCompanionSpecies(body,actor.username,req);sendJson(res,201,{species});return;
    }
    if(method==="GET"&&url.pathname==="/api/companions/catalog"){const viewer=await requirePermission(req,res,"gameplay");if(!viewer)return;sendJson(res,200,{species:await getCompanionSpecies(viewer.role==="owner"),available:await tableExists("companion_species_catalog")});return;}
    const speciesMatch=url.pathname.match(/^\/api\/companions\/catalog\/([a-z0-9_]+)$/i);
    if(speciesMatch&&method==="PUT"){
      const actor=await requirePermission(req,res,"gameplay",true);if(!actor)return;
      const body=await readJson(req);
      if(actor.role!=="owner"){
        const current=await pool.query("SELECT region_key FROM companion_species_catalog WHERE species_key=$1",[speciesMatch[1]]);
        if(current.rowCount&&!(await isPublicCompanionRegion(String(current.rows[0].region_key)))){sendJson(res,403,{error:"Accès propriétaire requis pour modifier une espèce d'une région secrète."});return;}
        if(!(await isPublicCompanionRegion(String(body.regionKey??"")))){sendJson(res,403,{error:"Accès propriétaire requis pour déplacer une espèce vers une région secrète."});return;}
      }
      const species=await saveCompanionSpecies(speciesMatch[1],body,actor.username,req);sendJson(res,200,{species});return;
    }

    const chatMatch=url.pathname.match(/^\/api\/team-chat(?:\/([a-z]+))?$/);
    if(chatMatch&&(method==="GET"||method==="POST")){
      const actor=method==="GET"?await requireSession(req,res):await requireMutation(req,res); if(!actor)return;
      const channel=chatMatch[1]??"general";
      const channelRoles:Record<string,string[]>={general:[],technical:["technical_developer"],gameplay:["gameplay_developer"],world:["world_developer"],content:["content_developer"]};
      if(!Object.prototype.hasOwnProperty.call(channelRoles,channel)){sendJson(res,404,{error:"Salon inconnu."});return;}
      const allowed=channel==="general"||actor.role==="owner"||actor.role==="administrator"||channelRoles[channel].includes(actor.role);
      if(!allowed){sendJson(res,403,{error:"Ce salon est réservé à une autre catégorie de développeurs."});return;}
      if(method==="GET"){
        const result=await pool.query("SELECT id,channel,username,message,created_at FROM admin_chat_messages WHERE channel=$1 ORDER BY id DESC LIMIT 100",[channel]);
        sendJson(res,200,{messages:result.rows.reverse()});return;
      }
      const body=await readJson(req);const message=typeof body.message==="string"?body.message.trim():"";
      if(!message||message.length>2000){sendJson(res,400,{error:"Le message doit contenir entre 1 et 2 000 caractères."});return;}
      const result=await pool.query("INSERT INTO admin_chat_messages(channel,username,message) VALUES($1,$2,$3) RETURNING id,channel,username,message,created_at",[channel,actor.username,message]);
      sendJson(res,201,{message:result.rows[0]});return;
    }

    sendJson(res,404,{error:"Route inconnue."});
  } catch(error) { handleError(error,res); }
});
let initialization: Promise<void> | undefined;
async function ensureInitialized(): Promise<void> {
  initialization ??= initializeAdminStore();
  return initialization;
}

/**
 * Vercel invokes this function per request. Keep the HTTP server unbound:
 * server.listen() is only used by the standalone local admin process.
 */
export default async function adminHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    await ensureInitialized();
    server.emit("request", req, res);
  } catch (error) {
    console.error("[ADMIN] Échec de l'initialisation :", error);
    sendJson(res, 503, { error: "Le panneau d'administration n'a pas pu initialiser ses services." });
  }
}

if (!process.env.VERCEL) {
  await ensureInitialized();
  server.listen(PORT, HOST, () => console.log("[ADMIN] Panneau Etheria actif sur " + HOST + ":" + PORT));
  async function shutdown(): Promise<void> { server.close(); await pool.end(); }
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}
