import { prisma } from '../src/lib/prisma';
import { bootstrapProduction } from '../src/bootstrap';

async function main() {
  await bootstrapProduction();
  console.log('[Learnix] Production roles & admin bootstrap complete. Zero mock data inserted.');
}

main()
  .catch((err) => {
    console.error('[Learnix] Bootstrap failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
