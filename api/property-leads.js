// Secure server-side guest property enquiry endpoint.
// Secrets are read only on the server. Public writes to property_leads are intentionally blocked.
const crypto = require("node:crypto");
const WINDOW_LIMIT = 5;
const WINDOW_SECONDS = 60;

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}
function str(v, max) { return typeof v === "string" ? v.trim().slice(0, max) : ""; }
function isUuid(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v); }

async function consumeLimit(ip, supabaseUrl, serviceKey) {
  // Store only an HMAC of the client IP; never persist the raw address.
  const keyHash = crypto.createHmac("sha256", serviceKey).update(ip).digest("hex");
  const response = await fetch(supabaseUrl + "/rest/v1/rpc/consume_property_lead_rate_limit", {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      p_key_hash: keyHash,
      p_limit: WINDOW_LIMIT,
      p_window_seconds: WINDOW_SECONDS
    })
  });
  if (!response.ok) throw new Error("Rate limiter unavailable");
  const allowed = await response.json();
  if (typeof allowed !== "boolean") throw new Error("Invalid rate-limit response");
  return allowed;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return reply(res, 405, { error: "Method not allowed" });
  }
  const origin = req.headers.origin;
  const allowedOrigin = process.env.APP_ORIGIN;
  if (!allowedOrigin || !origin || origin !== allowedOrigin) {
    return reply(res, 403, { error: "Request origin not allowed" });
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  if (str(body.website, 200)) return reply(res, 202, { ok: true }); // honeypot

  const propertyId = str(body.property_id, 36);
  const fullName = str(body.full_name, 100);
  const email = str(body.email, 254).toLowerCase();
  const phone = str(body.phone, 30);
  const message = str(body.message, 2000);
  if (!isUuid(propertyId)) return reply(res, 400, { error: "A valid property is required" });
  if (fullName.length < 2 || phone.length < 5 || (email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))) {
    return reply(res, 400, { error: "Please provide your name, phone and a valid email address" });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return reply(res, 503, { error: "Enquiry service is not configured" });

  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  try {
    if (!(await consumeLimit(ip, supabaseUrl, serviceKey))) {
      return reply(res, 429, { error: "Too many enquiries. Please try again later." });
    }
  } catch {
    // Fail closed: enquiries are not accepted when rate limiting cannot be enforced.
    return reply(res, 503, { error: "Enquiry service temporarily unavailable" });
  }

  const headers = {
    apikey: serviceKey,
    Authorization: "Bearer " + serviceKey,
    "Content-Type": "application/json"
  };
  try {
    const lookup = await fetch(supabaseUrl + "/rest/v1/properties?id=eq." + encodeURIComponent(propertyId) + "&status=eq.published&select=id,user_id", { headers });
    if (!lookup.ok) throw new Error("Property lookup failed");
    const properties = await lookup.json();
    if (!Array.isArray(properties) || properties.length !== 1) {
      return reply(res, 404, { error: "This property is not available for enquiries" });
    }
    const property = properties[0];
    const insert = await fetch(supabaseUrl + "/rest/v1/property_leads", {
      method: "POST",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({
        property_id: property.id,
        property_owner_id: property.user_id,
        full_name: fullName,
        email: email || null,
        phone,
        message: message || null,
        status: "new",
        source: "property_listing"
      })
    });
    if (!insert.ok) throw new Error("Lead insert failed");
    return reply(res, 201, { ok: true, message: "Your enquiry has been sent." });
  } catch {
    return reply(res, 500, { error: "Could not submit your enquiry. Please try again." });
  }
};
