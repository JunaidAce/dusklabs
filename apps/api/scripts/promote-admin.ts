import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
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

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1) return undefined;
  const val = process.argv[idx + 1];
  if (!val || val.startsWith('--')) return undefined;
  return val;
}

async function main() {
  const email = getArg('email')?.trim().toLowerCase();
  const username = getArg('username')?.trim();
  if (!email && !username) {
    console.error('Usage: tsx scripts/promote-admin.ts --email <email> OR --username <username>');
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findFirst({
      where: email ? { email } : { username: username! },
      select: { id: true, username: true, email: true },
    });
    if (!user) {
      console.error('User not found.');
      process.exit(1);
    }

    const sa = await prisma.role.findUnique({ where: { name: 'SUPER_ADMIN' } });
    if (!sa) {
      console.error('SUPER_ADMIN role missing. Run db seed first.');
      process.exit(1);
    }

    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: sa.id } },
      update: {},
      create: { userId: user.id, roleId: sa.id },
    });

    console.log(`Promoted to SUPER_ADMIN: ${user.username} <${user.email}> (${user.id})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
