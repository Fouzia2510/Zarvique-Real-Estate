const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("./property-leads");

function response() {
  return {
    headers: {}, statusCode: 200, body: "",
    setHeader(k, v) { this.headers[k] = v; },
    end(v) { this.body = v; },
    status(n) { this.statusCode = n; return this; }
  };
}
function request(method, body = {}) {
  return { method, body, headers: {}, socket: { remoteAddress: "127.0.0.1" } };
}

test("rejects non-POST requests", async () => {
  const res = response();
  await handler(request("GET"), res);
  assert.equal(res.statusCode, 405);
});
test("rejects invalid property ids", async () => {
  const res = response();
  await handler(request("POST", { property_id: "not-a-uuid", sender_name: "A", sender_email: "a@b.com", message: "Hello" }), res);
  assert.equal(res.statusCode, 400);
});
test("requires at least one contact method", async () => {
  const res = response();
  await handler(request("POST", { property_id: "123e4567-e89b-42d3-a456-426614174000", sender_name: "A", message: "Hello" }), res);
  assert.equal(res.statusCode, 400);
});
test("honeypot accepts bot submissions without database access", async () => {
  const res = response();
  await handler(request("POST", { website: "spam" }), res);
  assert.equal(res.statusCode, 202);
  assert.equal(JSON.parse(res.body).ok, true);
});