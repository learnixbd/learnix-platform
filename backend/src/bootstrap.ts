import bcrypt from 'bcryptjs';
import { prisma } from './lib/prisma';
import { env } from './config/env';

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

  // Keep all published courses at ৳0 (instant free purchase) unless paid pricing is explicitly enabled
  if (process.env.ENABLE_PAID_PRICING !== 'true') {
    const updated = await prisma.course.updateMany({
      where: { priceCents: { gt: 0 } },
      data: { priceCents: 0 },
    });
    if (updated.count > 0) {
      console.log(`[Learnix Bootstrap] Set ${updated.count} course(s) to ৳0 for instant auto-purchase`);
    }
  }
}
