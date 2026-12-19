export interface PasswordEvaluation {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  allPassed: boolean;
  score: number; // 0..5
  label: 'Weak' | 'Fair' | 'Strong' | 'Very Strong';
}

export function evaluatePassword(password: string): PasswordEvaluation {
  const minLength = password.length >= 12;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);

  const checks = [minLength, hasUpper, hasLower, hasNumber, hasSpecial];
  const score = checks.filter(Boolean).length;
  const allPassed = score === 5;

  let label: PasswordEvaluation['label'] = 'Weak';
  if (score >= 5 && password.length >= 15) {
    label = 'Very Strong';
  } else if (score === 5) {
    label = 'Strong';
  } else if (score >= 3) {
    label = 'Fair';
  }

  return {
    minLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSpecial,
    allPassed,
    score,
    label,
  };
}
