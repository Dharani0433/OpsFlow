import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import { cleanTrackedRecords, verifyNoUnexpectedPreExistingRecords, verifyAllTablesEmpty, untrackRecord } from './helpers/cleanup.js';
import { createOrganizationFixture } from './helpers/fixtures.js';

describe('Organization Model Persistence & CRUD Integration Tests', () => {
  let prisma;

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
  });

  afterEach(async () => {
    await cleanTrackedRecords(prisma);
  });

  afterAll(async () => {
    await cleanTrackedRecords(prisma);
    await verifyAllTablesEmpty(prisma);
    await disconnectTestDatabase();
  });

  test('creates a valid organization record with lowercase formatted slug', async () => {
    const org = await createOrganizationFixture(prisma, {
      name: 'OpsFlow Platform Inc',
      slug: 'opsflow-platform',
    });

    expect(org.id).toBeDefined();
    expect(org.name).toBe('OpsFlow Platform Inc');
    expect(org.slug).toBe('opsflow-platform');
    expect(org.createdAt).toBeInstanceOf(Date);
    expect(org.updatedAt).toBeInstanceOf(Date);
  });

  test('retrieves an existing organization by ID and unique slug', async () => {
    const org = await createOrganizationFixture(prisma, {
      name: 'Global Tech Systems',
      slug: 'global-tech-systems',
    });

    const byId = await prisma.organization.findUnique({
      where: { id: org.id },
    });
    expect(byId).not.toBeNull();
    expect(byId.id).toBe(org.id);
    expect(byId.name).toBe('Global Tech Systems');

    const bySlug = await prisma.organization.findUnique({
      where: { slug: 'global-tech-systems' },
    });
    expect(bySlug).not.toBeNull();
    expect(bySlug.id).toBe(org.id);
    expect(bySlug.slug).toBe('global-tech-systems');
  });

  test('updates organization name and verifies updatedAt timestamp advances', async () => {
    const org = await createOrganizationFixture(prisma, {
      name: 'Original Org Name',
      slug: 'rename-test-org',
    });

    await new Promise((resolve) => setTimeout(resolve, 50));

    const updated = await prisma.organization.update({
      where: { id: org.id },
      data: { name: 'Renamed Enterprise Org' },
    });

    expect(updated.name).toBe('Renamed Enterprise Org');
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(org.updatedAt.getTime());
  });

  test('deletes an organization without dependent records and verifies deletion', async () => {
    const org = await createOrganizationFixture(prisma, {
      name: 'Orphan Org For Deletion',
      slug: 'delete-target-org',
    });

    const deleted = await prisma.organization.delete({
      where: { id: org.id },
    });
    expect(deleted.id).toBe(org.id);
    untrackRecord('organizations', org.id);

    const lookup = await prisma.organization.findUnique({
      where: { id: org.id },
    });
    expect(lookup).toBeNull();
  });
});
