/**
 * Migración one-shot: users.json + messages.json → PostgreSQL (Prisma)
 *
 * Uso:
 *   cd apps/server
 *   npx ts-node scripts/migrate-json-to-pg.ts
 *
 * Pre-requisitos:
 *   - DATABASE_URL configurado en .env
 *   - npx prisma migrate deploy (ejecutar antes)
 */

import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const prisma   = new PrismaClient();
const DATA_DIR = path.resolve(__dirname, '../../../archive-9');

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
}

async function main() {
  // ── Usuarios ────────────────────────────────────────────────────────────
  console.log('📦 Migrando usuarios...');
  const users = readJson<Record<string, any>>('users.json');

  for (const [, u] of Object.entries(users)) {
    await (prisma as any).user.upsert({
      where:  { username: u.username },
      update: {},
      create: {
        username:  u.username,
        hash:      u.hash,
        migrated:  false,          // SHA-256 legacy — se migra a bcrypt en próximo login
        color:     u.color     || '#5b8cff',
        role:      (u.role?.toUpperCase() || 'MEMBER') as any,
        avatar:    u.avatar    || null,
        avatarPos: u.avatarPos || { x: 50, y: 50 },
        banner:    u.banner    || null,
        bannerPos: u.bannerPos || { x: 50, y: 50 },
        bio:       u.bio       || '',
        tag:       u.tag       || null,
        tagColor:  u.tagColor  || null,
        banned:    u.banned    || false,
        createdAt: u.createdAt ? new Date(u.createdAt) : new Date(),
      },
    });
    process.stdout.write('.');
  }
  console.log(`\n✅ ${Object.keys(users).length} usuarios migrados`);

  // ── Mensajes ────────────────────────────────────────────────────────────
  console.log('📦 Migrando mensajes...');
  const msgs = readJson<any>('messages.json');
  const batch: any[] = [];

  for (const msg of (msgs.global || []))
    batch.push({ ...msg, type: 'GLOBAL', ts: BigInt(msg.ts), id: msg.id || undefined });

  for (const [room, roomMsgs] of Object.entries(msgs.rooms || {}) as any)
    for (const msg of roomMsgs)
      batch.push({ ...msg, type: 'ROOM', room, ts: BigInt(msg.ts), id: msg.id || undefined });

  for (const [key, dmMsgs] of Object.entries(msgs.dms || {}) as any)
    for (const msg of dmMsgs)
      batch.push({ ...msg, type: 'DM', dmKey: key, ts: BigInt(msg.ts), id: msg.id || undefined });

  const CHUNK = 500;
  for (let i = 0; i < batch.length; i += CHUNK) {
    await (prisma as any).message.createMany({
      data:            batch.slice(i, i + CHUNK),
      skipDuplicates:  true,
    });
    process.stdout.write(`\r  ${Math.min(i + CHUNK, batch.length)}/${batch.length}`);
  }
  console.log(`\n✅ ${batch.length} mensajes migrados`);

  console.log('\n🎉 Migración completada');
}

main().catch(console.error).finally(() => prisma.$disconnect());
