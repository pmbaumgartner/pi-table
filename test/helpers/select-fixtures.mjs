import { getKeybindings, KeybindingsManager, setKeybindings } from "@earendil-works/pi-tui";

const identity = text => text;

export function makePlainSelectTheme(overrides = {}) {
  return {
    selectedPrefix: identity,
    selectedText: identity,
    description: identity,
    scrollInfo: identity,
    noMatch: identity,
    ...overrides,
  };
}

export function installTestKeybindings(t, definitions, overrides = {}) {
  const previous = getKeybindings();
  const manager = new KeybindingsManager(definitions, overrides);
  t.after(() => setKeybindings(previous));
  setKeybindings(manager);
}
