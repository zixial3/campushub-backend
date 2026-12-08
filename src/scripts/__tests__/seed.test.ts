import { ResourceModel } from '../../models/Resource.model';
import { SEED_RESOURCES, seedResourcesIfEmpty } from '../seed';

// SEED_IF_EMPTY runs this on every production start, so it must fill an empty
// database once and never touch one that already has resources.

describe('seedResourcesIfEmpty', () => {
  it('inserts the seed resources into an empty database', async (): Promise<void> => {
    await expect(seedResourcesIfEmpty()).resolves.toBe(SEED_RESOURCES.length);
    expect(await ResourceModel.countDocuments()).toBe(SEED_RESOURCES.length);
  });

  it('is a no-op on the next start', async (): Promise<void> => {
    await seedResourcesIfEmpty();
    await expect(seedResourcesIfEmpty()).resolves.toBe(0);
    expect(await ResourceModel.countDocuments()).toBe(SEED_RESOURCES.length);
  });

  it('never overwrites or adds to resources an operator created', async (): Promise<void> => {
    await ResourceModel.create({
      name: 'Makerspace Bench',
      type: 'EQUIPMENT',
      location: 'EXP',
      isAvailable: false,
    });
    await expect(seedResourcesIfEmpty()).resolves.toBe(0);
    expect(await ResourceModel.find().lean()).toMatchObject([
      { name: 'Makerspace Bench' },
    ]);
  });

  it('lets two instances starting at once seed exactly one copy', async (): Promise<void> => {
    const results: number[] = await Promise.all([
      seedResourcesIfEmpty(),
      seedResourcesIfEmpty(),
    ]);
    expect(results.reduce((sum: number, n: number): number => sum + n, 0)).toBe(
      SEED_RESOURCES.length,
    );
    expect(await ResourceModel.countDocuments()).toBe(SEED_RESOURCES.length);
  });
});
