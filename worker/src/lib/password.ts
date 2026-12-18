import { invalid } from './errors';

/** Same rule as the frontend form (src/schemas passwordSchema): ≥ 8 chars, a letter and a digit. */
export function assertStrongPassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < 8 || value.length > 200 || !/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    throw invalid('Mật khẩu tối thiểu 8 ký tự, gồm cả chữ cái và chữ số.');
  }
  return value;
}

export const normalizeEmail = (value: unknown): string => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw invalid('Email không hợp lệ.');
  return email;
};
