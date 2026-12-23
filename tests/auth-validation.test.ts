import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertPasswordPolicy, normalizeEmail, passwordRules } from "../src/modules/identity/domain/value-objects";
import { loginEmail, loginPassword, newPassword, passwordConfirmation, personName, registrationEmail } from "../src/ui/auth/form-validation";

const read = (values: Record<string, string>) => (name: string) => values[name] ?? "";
const none = read({});

describe("Validation des formulaires d'accès", () => {
  it("connexion : champs obligatoires et format de l'adresse", () => {
    assert.equal(loginEmail("", none), "Saisissez votre adresse e-mail.");
    assert.match(loginEmail("pasunmail", none)!, /^Adresse e-mail invalide/);
    assert.equal(loginEmail("  a@cis-congo.cg ", none), null);
    assert.equal(loginPassword("", none), "Saisissez votre mot de passe.");
  });

  it("inscription : refuse les domaines non autorisés, sans tenir compte de la casse", () => {
    const email = registrationEmail(["cis-congo.cg"]);
    assert.match(email("a@gmail.com", none)!, /@cis-congo\.cg/);
    assert.equal(email("A@CIS-Congo.cg", none), null);
    assert.equal(registrationEmail([])("a@gmail.com", none), null);
  });

  it("noms : obligatoires, espaces seuls refusés, 80 caractères au plus", () => {
    assert.equal(personName("prénom")("   ", none), "Saisissez votre prénom.");
    assert.match(personName("nom")("x".repeat(81), none)!, /80 caractères/);
    assert.equal(personName("nom")("Ibara", none), null);
  });

  it("mot de passe : signale la première règle non respectée", () => {
    const rule = newPassword(10);
    assert.equal(rule("", none), "Choisissez un mot de passe.");
    assert.equal(rule("abc1", none), "Le mot de passe doit contenir au moins 10 caractères.");
    assert.equal(rule("abcdefghijkl", none), "Le mot de passe doit contenir au moins un chiffre.");
    assert.equal(rule("123456789012", none), "Le mot de passe doit contenir au moins une lettre.");
    assert.match(rule("Password12345", none)!, /« password » avec des chiffres ou des symboles ne suffit pas/);
    assert.equal(rule("mangue-verte7", none), null);
  });

  it("mot de passe facile à deviner : la raison affichée et celle du serveur sont les mêmes", () => {
    const cases: [string, RegExp][] = [
      ["Admin@2026", /« admin »/],
      ["aaaaaaaaaa1", /5 caractères différents/],
      ["1234567890a", /suite comme 123456/],
    ];
    for (const [password, reason] of cases) {
      const shown = passwordRules(password, 10).find((r) => r.id === "common")!;
      assert.equal(shown.met, false, password);
      assert.match(shown.label, reason);
      assert.throws(() => assertPasswordPolicy(password, 10), { message: shown.error });
    }
  });

  it("champ vide : la règle s'annonce sans reproche, mais n'est pas validée", () => {
    const empty = passwordRules("", 10).find((r) => r.id === "common")!;
    assert.equal(empty.label, "Pas facile à deviner");
    assert.equal(empty.met, false);
  });

  it("confirmation : doit être identique au mot de passe", () => {
    assert.equal(passwordConfirmation("", read({ password: "a" })), "Confirmez votre mot de passe.");
    assert.equal(passwordConfirmation("b", read({ password: "a" })), "Les deux mots de passe ne correspondent pas.");
    assert.equal(passwordConfirmation("a", read({ password: "a" })), null);
  });

  it("les règles affichées et la vérification du serveur donnent le même verdict", () => {
    for (const password of ["", "abc", "abcdefghijkl", "123456789012", "abcdefghij1"]) {
      const accepted = passwordRules(password, 10).every((r) => r.met);
      let serverAccepted = true;
      try {
        assertPasswordPolicy(password, 10);
      } catch {
        serverAccepted = false;
      }
      assert.equal(accepted, serverAccepted, password);
    }
  });

  it("l'adresse reste normalisée côté serveur", () => {
    assert.equal(normalizeEmail("  A@CIS-Congo.cg "), "a@cis-congo.cg");
  });
});
