import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertPasswordPolicy, isCommonPassword, passwordRules } from "../src/modules/identity/domain/value-objects";
import { isDevtoolsShortcut } from "../src/ui/lib/devtools-shortcuts";

const keys = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("Raccourcis des outils de développement", () => {
  it("bloque Ctrl+I, F12 et les variantes", () => {
    for (const event of [
      keys("i", { ctrlKey: true }),
      keys("I", { ctrlKey: true, shiftKey: true }),
      keys("J", { ctrlKey: true, shiftKey: true }),
      keys("C", { ctrlKey: true, shiftKey: true }),
      keys("F12"),
      keys("u", { ctrlKey: true }),
      keys("i", { metaKey: true, altKey: true }),
    ]) {
      assert.equal(isDevtoolsShortcut(event), true, JSON.stringify(event));
    }
  });

  it("laisse passer la saisie et les raccourcis utiles", () => {
    for (const event of [
      keys("i"),
      keys("I", { shiftKey: true }),
      keys("c", { ctrlKey: true }),
      keys("v", { ctrlKey: true }),
      keys("x", { ctrlKey: true }),
      keys("a", { ctrlKey: true }),
      keys("z", { ctrlKey: true }),
      keys("Enter"),
    ]) {
      assert.equal(isDevtoolsShortcut(event), false, JSON.stringify(event));
    }
  });
});

describe("Mots de passe courants", () => {
  it("refuse les mots de passe faciles à deviner, même avec des chiffres", () => {
    for (const password of ["Password12345", "motdepasse2026", "Azerty123456", "CisConnect2026", "Admin12345678", "aaaaaaaaaa1", "1234567890a"]) {
      assert.equal(isCommonPassword(password), true, password);
      assert.throws(() => assertPasswordPolicy(password, 10));
    }
  });

  it("accepte un mot de passe robuste", () => {
    assert.equal(isCommonPassword("Valide2026ok"), false);
    assert.doesNotThrow(() => assertPasswordPolicy("Riviere-Bleue-48", 10));
  });

  it("l'interface et le serveur appliquent la même règle", () => {
    assert.equal(passwordRules("Password12345", 10).every((r) => r.met), false);
    assert.equal(passwordRules("Riviere-Bleue-48", 10).every((r) => r.met), true);
  });
});
