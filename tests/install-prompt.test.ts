import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { installHint, isInAppBrowser, isIosDevice, type InstallContext } from "../src/ui/pwa/install-prompt";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const ANDROID_WEBVIEW = "Mozilla/5.0 (Linux; Android 14; SM-A546B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const context = (overrides: Partial<InstallContext>): InstallContext => ({
  userAgent: ANDROID,
  maxTouchPoints: 5,
  standalone: false,
  installed: false,
  promptAvailable: false,
  promptWaitOver: false,
  ...overrides,
});

describe("proposition d'installation", () => {
  it("Android : bouton dès que le navigateur le permet, menu seulement après le délai", () => {
    assert.equal(installHint(context({ promptAvailable: true })), "button");
    assert.equal(installHint(context({})), null);
    assert.equal(installHint(context({ promptWaitOver: true })), "menu");
  });

  it("iPhone et iPad : instructions, car Safari n'a pas de bouton d'installation", () => {
    assert.equal(installHint(context({ userAgent: IPHONE })), "ios");
    assert.equal(installHint(context({ userAgent: MAC, maxTouchPoints: 5 })), "ios");
    assert.equal(isIosDevice(MAC, 0), false);
  });

  it("navigateurs intégrés : renvoi vers un vrai navigateur", () => {
    assert.equal(installHint(context({ userAgent: ANDROID_WEBVIEW, promptAvailable: true })), "webview");
    assert.equal(installHint(context({ userAgent: `${IPHONE} Instagram 300.0` })), "webview");
    assert.equal(isInAppBrowser(ANDROID), false);
    assert.equal(isInAppBrowser(IPHONE), false);
  });

  it("déjà installée : plus rien à proposer", () => {
    assert.equal(installHint(context({ standalone: true, promptAvailable: true })), null);
    assert.equal(installHint(context({ userAgent: IPHONE, standalone: true })), null);
    assert.equal(installHint(context({ installed: true, promptWaitOver: true })), null);
  });

  it("ordinateur sans proposition du navigateur : aucun message", () => {
    assert.equal(installHint(context({ userAgent: WINDOWS, maxTouchPoints: 0, promptWaitOver: true })), null);
  });
});
