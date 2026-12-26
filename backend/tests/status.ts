import { test } from "node:test";
import assert from "node:assert/strict";
import { next } from "../dispatch-service/schema";

test("no skipped steps", () => assert.equal(next("ARRIVED"), "LOADING"));
test("final state", () => assert.equal(next("COMPLETED"), undefined));
