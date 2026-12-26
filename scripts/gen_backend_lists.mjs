// Lists the Python backend shares with the engine. Run after a screen field is added: node scripts/gen_backend_lists.mjs (a test fails on drift)
import fs from "node:fs";
import { SCREEN_KEYS } from "../engine/screenRow.js";
import { isGlocomField } from "../engine/audienceFilter.js";
export const lists = () => JSON.stringify({ screenKeys: SCREEN_KEYS.length, glocomPositions: SCREEN_KEYS.map((k, i) => (isGlocomField(k) ? i : -1)).filter((i) => i >= 0) }) + "\n";
if (import.meta.url === `file://${process.argv[1]}`) fs.writeFileSync(new URL("../backend/app/glocom_positions.json", import.meta.url), lists());
