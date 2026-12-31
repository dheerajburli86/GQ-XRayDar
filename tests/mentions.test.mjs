import test from "node:test";
import assert from "node:assert/strict";
import { splitTags, findTags, tagsMe, typingTag } from "../server/lib/mentions.mjs";
const P = [{ id: "1", name: "Alok" }, { id: "2", name: "Alok Sharma" }, { id: "3", name: "Ravi" }, { id: "4", name: "Ravi" }, { id: "5", name: "C. (Dev)" }, { id: "6", name: "अमित" }];
const ids = (t, picked) => findTags(t, P, picked).map((x) => x.id);
test("a tag is a whole name after @, the longest one, in any letters; an email address is not one", () => {
  assert.deepEqual(ids("@alok sharma, see this"), ["2"]); assert.deepEqual(ids("hi @Alok. ok @Alok Sharma"), ["1", "2"]); assert.deepEqual(ids("mail me@Alok @Alokesh"), []);
  assert.deepEqual(ids("(@C. (Dev)) and @अमित"), ["5", "6"]); assert.deepEqual(ids("@everyone look"), ["all"]); assert.deepEqual(ids("nothing"), []);
});
test("two people with one name: the one picked, else both", () => { assert.deepEqual(ids("@Ravi", ["4"]), ["4"]); assert.deepEqual(ids("@Ravi"), ["3", "4"]); });
test("the text comes back whole from its pieces", () => { const t = "a @Alok b @Ravi\nc"; assert.equal(splitTags(t, P).map((x) => (typeof x === "string" ? x : `@${x.text}`)).join(""), t); });
test("tagged by name or with everyone", () => { assert.equal(tagsMe({ mentions: [{ id: "1" }] }, "1"), true); assert.equal(tagsMe({ mentions: [{ id: "all" }] }, "9"), true); assert.equal(tagsMe({}, "1"), false); });
test("what is being typed", () => { assert.deepEqual(typingTag("hi @al", 6), { from: 3, q: "al" }); assert.deepEqual(typingTag("@", 1), { from: 0, q: "" }); assert.deepEqual(typingTag("@Alok Sh", 8), { from: 0, q: "alok sh" }); assert.equal(typingTag("me@al", 5), null); assert.equal(typingTag("@a b c d e", 10), null); });
