import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import { cleanTrackedRecords, verifyNoUnexpectedPreExistingRecords, verifyAllTablesEmpty, untrackRecord } from './helpers/cleanup.js';
import { createUserFixture, createSessionFixture, generateTokenHash } from './helpers/fixtures.js';

describe('Session Model Persistence & CRUD Integration Tests', () => {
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

  test('creates a valid session record associated with a user', async () => {
    const user = await createUserFixture(prisma);
    const tokenHash = generateTokenHash();
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000); // 12h

    const session = await createSessionFixture(prisma, {
      userId: user.id,
      tokenHash,
      expiresAt,
    });

    expect(session.id).toBeDefined();
    expect(session.userId).toBe(user.id);
    expect(session.tokenHash).toBe(tokenHash);
    expect(session.createdAt).toBeInstanceOf(Date);
    expect(session.expiresAt).toBeInstanceOf(Date);
    expect(session.lastUsedAt).toBeInstanceOf(Date);
    expect(session.revokedAt).toBeNull();
  });

  test('retrieves an existing session by ID and unique token hash', async () => {
    const user = await createUserFixture(prisma);
    const tokenHash = generateTokenHash();

    const session = await createSessionFixture(prisma, {
      userId: user.id,
      tokenHash,
    });

    const byId = await prisma.session.findUnique({
      where: { id: session.id },
      include: { user: true },
    });
    expect(byId).not.toBeNull();
    expect(byId.id).toBe(session.id);
    expect(byId.user.id).toBe(user.id);

    const byHash = await prisma.session.findUnique({
      where: { tokenHash },
    });
    expect(byHash).not.toBeNull();
    expect(byHash.id).toBe(session.id);
  });

  test('updates lastUsedAt and revokedAt timestamps', async () => {
    const session = await createSessionFixture(prisma);
    const newLastUsedAt = new Date(Date.now() + 1000);
    const revokedAtTimestamp = new Date(Date.now() + 2000);

    const updated = await prisma.session.update({
      where: { id: session.id },
      data: {
        lastUsedAt: newLastUsedAt,
        revokedAt: revokedAtTimestamp,
      },
    });

    expect(updated.lastUsedAt.getTime()).toBe(newLastUsedAt.getTime());
    expect(updated.revokedAt).not.toBeNull();
    expect(updated.revokedAt.getTime()).toBe(revokedAtTimestamp.getTime());
  });

  test('deletes a session and verifies it is no longer retrievable', async () => {
    const session = await createSessionFixture(prisma);

    const deleted = await prisma.session.delete({
      where: { id: session.id },
    });
    expect(deleted.id).toBe(session.id);
    untrackRecord('sessions', session.id);

    const lookup = await prisma.session.findUnique({
      where: { id: session.id },
    });
    expect(lookup).toBeNull();
  });
});
