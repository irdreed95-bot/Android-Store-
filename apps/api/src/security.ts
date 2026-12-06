import { createHash, randomBytes } from 'node:crypto';

export function hashActivationCode(value: string): string {
  const normalized = value.replace(/[^a-z0-9]/gi, '').toUpperCase();
  return createHash('sha256').update(normalized).digest('hex');
}

export function generateActivationCode(): string {
  const raw = randomBytes(12).toString('hex').toUpperCase();
  return `AST-${raw.match(/.{1,4}/g)!.join('-')}`;
}
