import { test } from "node:test";
import assert from "node:assert/strict";
import { outcome } from "../dispatch-service/saga";

test("transient retry", () =>
  assert.deepEqual(
    [1, 2, 3].map((n) => outcome("RETRY", n)),
    ["temporary", "temporary", "reserved"],
  ));
test("permanent rejection", () =>
  assert.equal(outcome("REJECT", 1), "rejected"));
test("out of retries", () => assert.equal(outcome("EXHAUST", 3), "temporary"));
