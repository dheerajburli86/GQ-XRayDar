import test from "node:test";
import assert from "node:assert/strict";
import { readRecoveryLink, resetErrorText } from "../src/lib/authLink.js";

test("implicit recovery link in the hash", () => {
  assert.equal(readRecoveryLink({ hash: "#access_token=a&refresh_token=b&type=recovery", search: "" }).implicit, true);
  assert.equal(readRecoveryLink({ hash: "#/stocks", search: "" }).implicit, false);
  assert.equal(readRecoveryLink({ hash: "#access_token=a&type=signup", search: "" }).implicit, false);
});
test("token_hash link from a custom template", () => {
  assert.equal(readRecoveryLink({ hash: "", search: "?token_hash=abc&type=recovery" }).tokenHash, "abc");
  assert.equal(readRecoveryLink({ hash: "", search: "?token_hash=abc" }).tokenHash, "abc");
  assert.equal(readRecoveryLink({ hash: "", search: "?token_hash=abc&type=magiclink" }).tokenHash, null);
  assert.equal(readRecoveryLink({ hash: "", search: "" }).tokenHash, null);
});
test("friendly messages for send failures", () => {
  assert.match(resetErrorText({ status: 429, message: "email rate limit exceeded" }), /Too many/);
  assert.match(resetErrorText({ message: "Email address not authorized" }), /admin/);
  assert.match(resetErrorText({ message: "Error sending recovery email" }), /admin/);
  assert.equal(resetErrorText({ message: "boom" }), "boom");
});
