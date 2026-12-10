import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import { campusIpAllowed, parseCampusCidrs, requireCampusNetwork } from "../src/middleware/campusNetwork.js";

test("campus CIDRs match IPv4, IPv6, and mapped IPv4 precisely", () => {
  const ranges = parseCampusCidrs("203.0.113.0/24,2001:db8:1234::/48");
  assert.equal(campusIpAllowed("203.0.113.41", ranges), true);
  assert.equal(campusIpAllowed("::ffff:203.0.113.41", ranges), true);
  assert.equal(campusIpAllowed("203.0.114.1", ranges), false);
  assert.equal(campusIpAllowed("2001:db8:1234::5", ranges), true);
  assert.equal(campusIpAllowed("2001:db8:1235::5", ranges), false);
  assert.equal(campusIpAllowed("not-an-ip", ranges), false);
});

test("invalid or absent campus policy fails closed", () => {
  assert.deepEqual(parseCampusCidrs(""), []);
  for (const value of ["203.0.113.0/33", "2001:db8::/129", "example.com", "203.0.113.0/-1"]) {
    assert.throws(() => parseCampusCidrs(value));
  }
});

test("spoofed forwarding header cannot bypass the campus gate", async (t) => {
  const previous = process.env.CAMPUS_EGRESS_CIDRS;
  process.env.CAMPUS_EGRESS_CIDRS = "203.0.113.0/24";
  const app = express();
  app.get("/exam", requireCampusNetwork, (_req, res) => res.json({ admitted: true }));
  const server = app.listen(0);
  t.after(() => {
    server.close();
    if (previous === undefined) delete process.env.CAMPUS_EGRESS_CIDRS;
    else process.env.CAMPUS_EGRESS_CIDRS = previous;
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/exam`, { headers: { "X-Forwarded-For": "203.0.113.8" } });
  assert.equal(response.status, 403);
});
