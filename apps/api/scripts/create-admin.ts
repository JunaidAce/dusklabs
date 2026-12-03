import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
for (const p of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../../../.env'),
]) {
  if (fs.existsSync(p)) {
    dotenv.config({ path: p });
    break;
  }
}

const ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
};

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1) return undefined;
  const val = process.argv[idx + 1];
  if (!val || val.startsWith('--')) return undefined;
  return val;
}

async function main() {
  const username = getArg('username')?.trim();
  const email = getArg('email')?.trim().toLowerCase();
  const password = getArg('password');

  if (!username || !email || !password) {
    console.error('Usage: tsx scripts/create-admin.ts --username <name> --email <email> --password <password> [--display-name <name>]');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('Password must be at least 8 characters.');
    process.exit(1);
  }
  const displayName = getArg('display-name')?.trim() || username;

  const prisma = new PrismaClient();
  try {
    const existing = await prisma.user.findFirst({
      where: { OR: [{ username }, { email }] },
      select: { id: true, username: true, email: true },
    });
    if (existing) {
      console.error(`User already exists: ${existing.username} <${existing.email}> (${existing.id})`);
      process.exit(1);
    }

    const [sa, participant] = await Promise.all([
      prisma.role.findUnique({ where: { name: 'SUPER_ADMIN' } }),
      prisma.role.findUnique({ where: { name: 'PARTICIPANT' } }),
    ]);
    if (!sa || !participant) {
      console.error('Required roles missing. Run db seed first (npm run db:seed).');
      process.exit(1);
    }

    const passwordHash = await argon2.hash(password, ARGON2_OPTIONS);
    const user = await prisma.user.create({
      data: {
        username,
        displayName,
        email,
        passwordHash,
        accountStatus: 'ACTIVE',
        emailVerifiedAt: new Date(),
        roles: { create: [{ roleId: sa.id }, { roleId: participant.id }] },
      },
      select: { id: true, username: true, email: true },
    });

    console.log(`Created SUPER_ADMIN: ${user.username} <${user.email}> (${user.id})`);
    console.log('Change the password after first login if this was a temporary password.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
