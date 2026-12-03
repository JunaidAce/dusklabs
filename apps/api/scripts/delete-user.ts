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
  const confirm = getArg('confirm')?.trim();
  if ((!email && !username) || !confirm) {
    console.error('Usage: tsx scripts/delete-user.ts (--email <email> | --username <username>) --confirm <username>');
    console.error('Safety: --confirm must exactly match the target username.');
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findFirst({
      where: email ? { email } : { username: username! },
      select: { id: true, username: true, email: true, roles: { select: { role: { select: { name: true } } } } },
    });
    if (!user) {
      console.error('User not found.');
      process.exit(1);
    }
    if (confirm !== user.username) {
      console.error(`Confirm mismatch. Expected --confirm ${user.username}`);
      process.exit(1);
    }

    const roles = user.roles.map((r) => r.role.name).join(',');
    console.log(`Deleting user: ${user.username} <${user.email}> (${user.id}) roles=[${roles}]`);
    await prisma.user.delete({ where: { id: user.id } });
    console.log('Deleted.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
