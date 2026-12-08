import test from "node:test";
import assert from "node:assert/strict";
import { cleanUsername, cleanPhone, cleanAvatar, searchKind } from "../server/lib/profile.mjs";
test("profile fields are validated and normalised", () => {
  assert.equal(cleanUsername("@Dheeraj_86"), "dheeraj_86");
  assert.equal(cleanUsername(""), null);
  assert.throws(() => cleanUsername("ab"));
  assert.throws(() => cleanUsername("9lives"));
  assert.equal(cleanPhone("98765 43210"), "+919876543210");
  assert.equal(cleanPhone("+1 (415) 555-0100"), "+14155550100");
  assert.throws(() => cleanPhone("12"));
  assert.equal(cleanAvatar(""), null);
  assert.throws(() => cleanAvatar("data:text/html;base64,AAAA"));
  assert.equal(cleanAvatar("data:image/jpeg;base64,AAAA"), "data:image/jpeg;base64,AAAA");
  assert.deepEqual(searchKind("@Ravi"), { kind: "username", value: "ravi" });
  assert.deepEqual(searchKind("+91 98765 43210"), { kind: "phone", value: "+919876543210" });
  assert.equal(searchKind("ravi@x.com").kind, "email");
  assert.equal(searchKind("Ravi Kumar").kind, "name");
});
