// Server-only property lead creation endpoint.
// Requires SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and optionally UPSTASH_REDIS_REST_URL/TOKEN.
// Never expose the service role key to browser code.
const { createClient } = require("@supabase/supabase-js");

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 5;
const buckets = new Map();

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
function clean(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function validEmail(value) {
  return !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
async function rateLimit(ip) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    const key = "zarvique:property-lead:" + ip;
    const response = await fetch(url + "/pipeline", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify([["INCR", key], ["EXPIRE", key, 60, "NX"]])
    });
    if (!response.ok) throw new Error("Rate-limit service unavailable");
    const data = await response.json();
    const count = Number(data?.[0]?.result);
    if (!Number.isFinite(count)) throw new Error("Invalid rate-limit response");
    return count <= MAX_PER_WINDOW;
  }
  // Safe fallback: per-instance only. Configure Upstash for distributed limits.
  const now = Date.now();
  const old = buckets.get(ip);
  if (!old || now - old.start >= WINDOW_MS) {
    buckets.set(ip, { start: now, count: 1 });
    return true;
  }
  old.count += 1;
  return old.count <= MAX_PER_WINDOW;
}
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "Method not allowed" });
  }
  const origin = req.headers.origin;
  const allowedOrigin = process.env.APP_ORIGIN;
  if (allowedOrigin && origin && origin !== allowedOrigin) {
    return json(res, 403, { error: "Origin not allowed" });
  }
  const body = req.body && typeof req.body === "object" ? req.body : {};
  // Honeypot: silently accept bots without storing anything.
  if (clean(body.website, 200)) return json(res, 202, { ok: true });
  const propertyId = clean(body.property_id, 36);
  const name = clean(body.sender_name, 100);
  const email = clean(body.sender_email, 254).toLowerCase();
  const phone = clean(body.sender_phone, 30);
  const message = clean(body.message, 2000);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(propertyId)) {
    return json(res, 400, { error: "A valid property is required" });
  }
  if (!name || (!email && !phone) || !validEmail(email) || !message) {
    return json(res, 400, { error: "Please provide your name, a valid email or phone, and a message" });
  }
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  try {
    if (!(await rateLimit(ip))) return json(res, 429, { error: "Too many enquiries. Please try again later." });
  } catch {
    return json(res, 503, { error: "Enquiry service temporarily unavailable" });
  }
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return json(res, 503, { error: "Enquiry service is not configured" });
  try {
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: property, error: propertyError } = await db.from("properties")
      .select("id,user_id,status").eq("id", propertyId).eq("status", "published").maybeSingle();
    if (propertyError) throw propertyError;
    if (!property) return json(res, 404, { error: "This property is not available for enquiries" });
    const { error } = await db.from("property_leads").insert({
      property_id: property.id,
      owner_id: property.user_id,
      sender_name: name,
      sender_email: email || null,
      sender_phone: phone || null,
      message,
      status: "new"
    });
    if (error) throw error;
    return json(res, 201, { ok: true, message: "Your enquiry has been sent." });
  } catch (error) {
    // Avoid returning database details to anonymous callers.
    return json(res, 500, { error: "Could not submit your enquiry. Please try again." });
  }
};