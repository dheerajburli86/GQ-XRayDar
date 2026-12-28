// Per-person dashboard preferences set on the Settings page (owner, Dec 2026). Read with usePersistent so a change on
// the Settings page shows everywhere at once.
import { usePersistent } from "./storage.js";

export const DEFAULT_FEATURES = { agentTab: true, chatButton: true, topTools: true, backBar: true, resize: true, plainWords: true, mainMenu: false };
export const DEFAULT_LAUNCH = { cc: true, ac: true, ue: true };
export function useFeatures() {
  const [f] = usePersistent("ui.features", DEFAULT_FEATURES);
  return { ...DEFAULT_FEATURES, ...(f || {}) };
}
