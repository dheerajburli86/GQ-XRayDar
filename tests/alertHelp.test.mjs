import test from "node:test";
import assert from "node:assert/strict";
import { RULES } from "../engine/rules.js";
import { ALERT_TEMPLATES } from "../engine/alerts.js";
import { DERIV_ALERT_RULES } from "../engine/deriv/alerts.js";
import { RULE_HELP, TEMPLATE_HELP, DERIV_HELP } from "../src/lib/help/alertHelp.js";

test("every alert rule, template and derivatives rule has a plain-English explanation", () => {
  for (const k of Object.keys(RULES)) assert.ok(RULE_HELP[k]?.length > 20, `indicator rule ${k}`);
  for (const t of ALERT_TEMPLATES) assert.ok(TEMPLATE_HELP[t.id]?.length > 20, `template ${t.id}`);
  for (const k of Object.keys(DERIV_ALERT_RULES)) assert.ok(DERIV_HELP[k]?.length > 20, `derivatives rule ${k}`);
});
