"use client";

import { useState, type ChangeEvent, type FocusEvent, type ReactNode } from "react";
import { Check, Circle } from "lucide-react";
import { passwordRules } from "@/modules/identity/domain/value-objects";
import { newPassword, passwordConfirmation, type Validator } from "./form-validation";

const INPUT_CLASS = "input aria-invalid:border-danger";

/**
 * Validation en français, sous chaque champ, à la place des bulles du navigateur
 * (dont la langue dépend du navigateur). Le serveur reste seul juge : mêmes règles, revérifiées.
 */
export function useFormValidation(validators: Record<string, Validator>) {
  const [errors, setErrors] = useState<Record<string, string>>({});

  const check = (form: HTMLFormElement, names: string[]) => {
    const data = new FormData(form);
    const read = (name: string) => String(data.get(name) ?? "");
    const next: Record<string, string> = {};
    for (const name of names) {
      const message = validators[name]?.(read(name), read);
      if (message) next[name] = message;
    }
    return next;
  };

  /** Vérifie tout le formulaire à l'envoi et place le curseur sur le premier champ à corriger. */
  const validate = (form: HTMLFormElement) => {
    const names = Object.keys(validators);
    const next = check(form, names);
    setErrors(next);
    const first = names.find((name) => next[name]);
    if (first) (form.elements.namedItem(first) as HTMLElement | null)?.focus();
    return !first;
  };

  const input = (name: string) => ({
    id: name,
    name,
    className: INPUT_CLASS,
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
    // On ne signale pas un champ vide simplement traversé au clavier.
    onBlur: (e: FocusEvent<HTMLInputElement>) => {
      const form = e.currentTarget.form;
      if (!form || !e.currentTarget.value) return;
      const found = check(form, [name]);
      setErrors(({ [name]: _previous, ...others }) => ({ ...others, ...found }));
    },
    // Une erreur affichée disparaît dès qu'elle est corrigée (y compris la confirmation quand le mot de passe change).
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const form = e.currentTarget.form;
      if (form && Object.keys(errors).length > 0) setErrors(check(form, Object.keys(errors)));
    },
  });

  return { errors, validate, input };
}

export type FormValidation = ReturnType<typeof useFormValidation>;

export function FormField({ form, name, label, hint, children }: { form: FormValidation; name: string; label: string; hint?: ReactNode; children: ReactNode }) {
  const error = form.errors[name];
  return (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      {children}
      {error && <p id={`${name}-error`} className="mt-1.5 text-xs text-danger">{error}</p>}
      {hint && <div className="mt-1.5 text-xs text-faint">{hint}</div>}
    </div>
  );
}

export const newPasswordValidators = (minLength: number) => ({ password: newPassword(minLength), confirm: passwordConfirmation });

/** Nouveau mot de passe et confirmation, avec les règles cochées au fil de la saisie. */
export function NewPasswordFields({ form, minLength, label = "Mot de passe" }: { form: FormValidation; minLength: number; label?: string }) {
  const [password, setPassword] = useState("");
  return (
    <>
      <FormField
        form={form}
        name="password"
        label={label}
        hint={
          <ul className="space-y-0.5" aria-label="Règles du mot de passe">
            {passwordRules(password, minLength).map((rule) => (
              <li key={rule.id} className={`flex items-center gap-1.5 ${rule.met ? "text-success" : ""}`}>
                {rule.met ? <Check className="size-3" /> : <Circle className="size-3" />} {rule.label}
              </li>
            ))}
          </ul>
        }
      >
        <input {...form.input("password")} type="password" required autoComplete="new-password" onInput={(e) => setPassword(e.currentTarget.value)} />
      </FormField>
      <FormField form={form} name="confirm" label="Confirmation du mot de passe">
        <input {...form.input("confirm")} type="password" required autoComplete="new-password" />
      </FormField>
    </>
  );
}
