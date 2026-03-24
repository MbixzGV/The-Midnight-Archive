import bcrypt from 'bcrypt';
import crypto  from 'crypto';

const SALT_ROUNDS = 12;

/** Legacy hash — compatible con users.json existente */
function legacyHash(password: string): string {
  return crypto.createHash('sha256').update(password).digest('hex');
}

/**
 * Verifica la contraseña.
 * Si el usuario NO está migrado, compara contra SHA-256.
 * Si está migrado, usa bcrypt.
 */
export async function verifyPassword(
  password: string,
  storedHash: string,
  isMigrated: boolean
): Promise<boolean> {
  if (isMigrated) return bcrypt.compare(password, storedHash);
  return legacyHash(password) === storedHash;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

/**
 * Si el usuario tiene hash legacy, re-hashea a bcrypt y marca migrated: true.
 * Llamar después de un login exitoso con hash legacy.
 */
export async function migrateHashIfNeeded(
  password: string,
  user: { migrated?: boolean }
): Promise<string | null> {
  if (!user.migrated) return hashPassword(password);
  return null;
}
