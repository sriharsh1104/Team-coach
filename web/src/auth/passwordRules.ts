/**
 * Must stay in sync with backend `auth/password.util.ts` (PASSWORD_REGEX).
 * Compulsory: ≥8 chars, 1 uppercase, 1 lowercase, 1 number, 1 special.
 */
export const PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

export const PASSWORD_RULES_HINT =
  'At least 8 characters, with an uppercase letter, a lowercase letter, a number, and a special character.';

export const PASSWORD_RULES_ERROR =
  'Password needs at least 8 characters, with an uppercase letter, a lowercase letter, a number, and a special character.';

export function isStrongPassword(password: string): boolean {
  return PASSWORD_REGEX.test(password);
}
