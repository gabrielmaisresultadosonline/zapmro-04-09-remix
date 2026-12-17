/** Regra pura da senha nova; o servidor sempre repete esta validação. */
export function validateForcedNewPassword(currentPassword: unknown, newPassword: unknown): string | null {
  if (typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 128) {
    return "A nova senha precisa ter entre 8 e 128 caracteres.";
  }
  if (!/\p{L}/u.test(newPassword) || !/\p{N}/u.test(newPassword)) {
    return "A nova senha precisa ter pelo menos uma letra e um número.";
  }
  if (typeof currentPassword === "string" && currentPassword === newPassword) {
    return "A nova senha precisa ser diferente da senha atual.";
  }
  return null;
}
