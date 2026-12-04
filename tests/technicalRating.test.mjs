import { test } from "node:test";
import assert from "node:assert/strict";
import { technicalRating, ratingLabel, packRating, ratingOf, RATING_LABELS } from "../engine/technicalRating.js";
import { FIELDS } from "../engine/fields.js";

const series = (n, f, vol = true) => { const c = [], h = [], l = [], v = []; for (let i = 0; i < n; i++) { const p = f(i); c.push(p); h.push(p * 1.005); l.push(p * 0.995); v.push(vol ? 1000 + (i % 7) * 50 : 0); } return { close: c, high: h, low: l, volume: v }; };

test("labels follow the agreed thresholds; no buy / sell wording", () => {
  assert.equal(ratingLabel(0.5), "Strongly Bullish"); assert.equal(ratingLabel(0.1), "Bullish"); assert.equal(ratingLabel(0.09), "Neutral");
  assert.equal(ratingLabel(-0.1), "Bearish"); assert.equal(ratingLabel(-0.5), "Strongly Bearish"); assert.equal(ratingLabel(null), null);
  for (const l of RATING_LABELS) assert.doesNotMatch(l, /buy|sell/i);
});

test("a steady rise reads bullish, a steady fall bearish, every vote carries its rule", () => {
  const up = technicalRating(series(400, (i) => 100 * 1.003 ** i + Math.sin(i / 3)));
  const dn = technicalRating(series(400, (i) => 400 * 0.997 ** i + Math.sin(i / 3)));
  assert.ok(up.score > 0.3, `up ${up.score}`); assert.match(up.label, /Bullish/);
  assert.ok(dn.score < -0.3, `down ${dn.score}`); assert.match(dn.label, /Bearish/);
  assert.equal(up.groups.ma.bull, 12);
  assert.equal(up.counted, up.votes.length);
  for (const v of up.votes) { assert.ok([1, 0, -1].includes(v.vote)); assert.ok(v.rule.length > 10); }
  assert.equal(up.bull + up.bear + up.neutral, up.counted);
});

test("no volume = no volume votes; too few candles = no rating; packed form round-trips", () => {
  const r = technicalRating(series(300, (i) => 100 + i, false));
  assert.equal(r.groups.vol.counted, 0);
  assert.equal(technicalRating(series(20, (i) => 100 + i)), null);
  const p = packRating(r);
  assert.equal(ratingOf(p), r.label); assert.equal(p.s, r.score); assert.deepEqual(p.ma, [r.groups.ma.bull, r.groups.ma.bear, r.groups.ma.counted]);
});

test("screen fields read the stored rating on D, W and M", () => {
  const p = packRating(technicalRating(series(400, (i) => 100 * 1.003 ** i)));
  const row = { snap: { tf: { D: { rating: p }, W: { rating: p }, M: { rating: p } } } };
  for (const tf of ["D", "W", "M"]) {
    const f = FIELDS.find((x) => x.key === `rating${tf}`), s = FIELDS.find((x) => x.key === `ratingScore${tf}`);
    assert.ok(f && s); assert.equal(f.get(row), ratingOf(p)); assert.equal(s.get(row), p.s);
  }
});
