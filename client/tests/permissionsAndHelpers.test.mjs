import test from "node:test";
import assert from "node:assert/strict";
import { hasStaffPermission, ALL_STAFF_PERMISSIONS } from "../src/utils/permissions.js";
import { INDIA_STATES } from "../src/utils/constants.js";

test("hasStaffPermission mirrors backend RBAC role defaults and explicit overrides", () => {
  assert.equal(hasStaffPermission({ role: "owner", permissions: [] }, "staff:manage"), true);
  assert.equal(hasStaffPermission({ role: "owner", permissions: [] }, "settings:manage"), true);

  assert.equal(hasStaffPermission({ role: "admin", permissions: [] }, "catalog:write"), true);
  assert.equal(hasStaffPermission({ role: "admin", permissions: [] }, "reports:view"), true);
  assert.equal(hasStaffPermission({ role: "admin", permissions: [] }, "staff:manage"), false);
  assert.equal(hasStaffPermission({ role: "admin", permissions: ["staff:manage"] }, "staff:manage"), true);

  assert.equal(hasStaffPermission({ role: "manager", permissions: [] }, "orders:manage"), true);
  assert.equal(hasStaffPermission({ role: "manager", permissions: [] }, "inventory:adjust"), false);

  assert.equal(hasStaffPermission({ role: "staff", permissions: [] }, "orders:read"), false);
  assert.equal(hasStaffPermission({ role: "staff", permissions: ["orders:read"] }, "orders:read"), true);
  assert.equal(hasStaffPermission(null, "catalog:read"), false);

  assert.equal(ALL_STAFF_PERMISSIONS.length, 9);
});

test("INDIA_STATES provides non-empty state options without duplicates", () => {
  assert.ok(INDIA_STATES.length >= 28);
  assert.equal(new Set(INDIA_STATES).size, INDIA_STATES.length);
  assert.ok(INDIA_STATES.includes("Maharashtra"));
});
