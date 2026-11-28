import test from "node:test";
import assert from "node:assert/strict";

// The legacy browser path (ADR-024) stays disabled, so no other test loads camoufox-js or
// playwright-core, and an update that broke them would pass unnoticed. Loading them needs no
// browser, no network and no install script.
test("the legacy browser libraries load", async () => {
  const { Camoufox } = await import("camoufox-js");
  const { firefox } = await import("playwright-core");

  assert.equal(typeof Camoufox, "function");
  assert.equal(typeof firefox.launch, "function");
});
