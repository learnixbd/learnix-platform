import bcrypt from 'bcryptjs';
import { prisma } from './lib/prisma';
import { env } from './config/env';
import { loadDynamicR2PoolsFromDb } from './lib/r2';

/**
 * Production-safe database bootstrap.
 * Ensures core RBAC roles exist and optionally provisions the initial
 * Administrator account strictly from environment variables (never hardcoded,
 * never seeds fake courses, students, exams, or reviews).
 */
export async function bootstrapProduction(): Promise<void> {
  const roles = [
    { name: 'STUDENT', description: 'Learnix student account' },
    { name: 'INSTRUCTOR', description: 'Learnix course instructor' },
    { name: 'VIDEO_MANAGER', description: 'Learnix video uploader (own videos only)' },
    { name: 'ADMIN', description: 'Learnix platform administrator' },
  ];

  for (const r of roles) {
    await prisma.role.upsert({
      where: { name: r.name },
      update: {},
      create: r,
    });
  }

  if (env.adminEmail && env.adminPassword) {
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: 'ADMIN' } });
    const email = env.adminEmail.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (!existing) {
      const passwordHash = await bcrypt.hash(env.adminPassword, 12);
      await prisma.user.create({
        data: {
          email,
          passwordHash,
          authProvider: 'LOCAL',
          fullName: env.adminName,
          roleId: adminRole.id,
          emailVerified: true,
          isActive: true,
        },
      });
      console.log(`[Learnix Bootstrap] Initial ADMIN account provisioned for ${email}`);
    }
  }

  await loadDynamicR2PoolsFromDb();

  // Ensure published premium courses that were previously zeroed carry a valid paid price (default ৳499)
  const restored = await prisma.course.updateMany({
    where: { isPremium: true, priceCents: 0 },
    data: { priceCents: 49900 },
  });
  if (restored.count > 0) {
    console.log(`[Learnix Bootstrap] Restored paid pricing (৳499) on ${restored.count} premium course(s)`);
  }
}
