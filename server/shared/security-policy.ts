export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

export const validatePassword = (password: string) => {
  const checks = {
    minimumLength: password.length >= MIN_PASSWORD_LENGTH,
    maximumLength: password.length <= MAX_PASSWORD_LENGTH,
    lowercase: /\p{Ll}/u.test(password),
    uppercase: /\p{Lu}/u.test(password),
    number: /\p{Nd}/u.test(password),
    nonWhitespace: /\S/u.test(password),
  };
  const issues: string[] = [];
  if (!checks.minimumLength) issues.push(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (!checks.maximumLength) issues.push(`Use no more than ${MAX_PASSWORD_LENGTH} characters.`);
  if (!checks.lowercase) issues.push('Add a lowercase letter.');
  if (!checks.uppercase) issues.push('Add an uppercase letter.');
  if (!checks.number) issues.push('Add a number.');
  if (!checks.nonWhitespace) issues.push('Password cannot consist only of whitespace.');
  return { valid: issues.length === 0, issues, checks };
};
