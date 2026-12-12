const test = require("node:test");
const assert = require("node:assert/strict");
process.env.APP_ORIGIN = "https://preview.example";
const handler = require("./property-leads");

function response() {
  return {
    headers: {}, statusCode: 200, body: "",
    setHeader(k, v) { this.headers[k] = v; },
    end(v) { this.body = v; }
  };
}
function request(method, body = {}) {
  return { method, body, headers: { origin: "https://preview.example" }, socket: { remoteAddress: "127.0.0.1" } };
}

test("rejects non-POST requests", async () => {
  const res = response();
  await handler(request("GET"), res);
  assert.equal(res.statusCode, 405);
});
test("rejects requests from an unapproved origin", async () => {
  const res = response();
  const req = request("POST", {});
  req.headers.origin = "https://attacker.example";
  await handler(req, res);
  assert.equal(res.statusCode, 403);
});
test("rejects invalid property ids before contacting external services", async () => {
  const res = response();
  await handler(request("POST", { property_id: "not-a-uuid", full_name: "Test User", phone: "+923001234567" }), res);
  assert.equal(res.statusCode, 400);
});
test("requires a valid name and phone", async () => {
  const res = response();
  await handler(request("POST", { property_id: "123e4567-e89b-42d3-a456-426614174000", full_name: "A", phone: "1" }), res);
  assert.equal(res.statusCode, 400);
});
test("honeypot accepts bot submissions without database access", async () => {
  const res = response();
  await handler(request("POST", { website: "spam" }), res);
  assert.equal(res.statusCode, 202);
  assert.equal(JSON.parse(res.body).ok, true);
});
test("rejects malformed email addresses", async () => {
  const res = response();
  await handler(request("POST", { property_id: "123e4567-e89b-42d3-a456-426614174000", full_name: "Test User", phone: "+923001234567", email: "not-an-email" }), res);
  assert.equal(res.statusCode, 400);
});