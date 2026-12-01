import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import { cleanTrackedRecords, verifyNoUnexpectedPreExistingRecords, verifyAllTablesEmpty, untrackRecord } from './helpers/cleanup.js';
import { createUserFixture, createAuthTokenFixture, generateTokenHash } from './helpers/fixtures.js';

describe('AuthToken Model Persistence & CRUD Integration Tests', () => {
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

  test('creates email verification and password reset token records', async () => {
    const user = await createUserFixture(prisma);

    const emailToken = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'EMAIL_VERIFICATION',
    });

    const resetToken = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'PASSWORD_RESET',
    });

    expect(emailToken.id).toBeDefined();
    expect(emailToken.userId).toBe(user.id);
    expect(emailToken.type).toBe('EMAIL_VERIFICATION');
    expect(emailToken.usedAt).toBeNull();
    expect(emailToken.revokedAt).toBeNull();

    expect(resetToken.id).toBeDefined();
    expect(resetToken.userId).toBe(user.id);
    expect(resetToken.type).toBe('PASSWORD_RESET');
    expect(resetToken.usedAt).toBeNull();
    expect(resetToken.revokedAt).toBeNull();
  });

  test('retrieves tokens using primary ID and unique token hash', async () => {
    const user = await createUserFixture(prisma);
    const tokenHash = generateTokenHash();

    const createdToken = await createAuthTokenFixture(prisma, {
      userId: user.id,
      tokenHash,
      type: 'PASSWORD_RESET',
    });

    const byId = await prisma.authToken.findUnique({
      where: { id: createdToken.id },
      include: { user: true },
    });
    expect(byId).not.toBeNull();
    expect(byId.id).toBe(createdToken.id);
    expect(byId.user.id).toBe(user.id);

    const byHash = await prisma.authToken.findUnique({
      where: { tokenHash },
    });
    expect(byHash).not.toBeNull();
    expect(byHash.id).toBe(createdToken.id);
    expect(byHash.type).toBe('PASSWORD_RESET');
  });

  test('updates usedAt on an email verification token fixture', async () => {
    const token = await createAuthTokenFixture(prisma, {
      type: 'EMAIL_VERIFICATION',
    });

    const usedTimestamp = new Date();
    const updated = await prisma.authToken.update({
      where: { id: token.id },
      data: { usedAt: usedTimestamp },
    });

    expect(updated.usedAt).not.toBeNull();
    expect(updated.usedAt.getTime()).toBe(usedTimestamp.getTime());
    expect(updated.revokedAt).toBeNull();
  });

  test('updates revokedAt on a separate password reset token fixture', async () => {
    const token = await createAuthTokenFixture(prisma, {
      type: 'PASSWORD_RESET',
    });

    const revokedTimestamp = new Date();
    const updated = await prisma.authToken.update({
      where: { id: token.id },
      data: { revokedAt: revokedTimestamp },
    });

    expect(updated.revokedAt).not.toBeNull();
    expect(updated.revokedAt.getTime()).toBe(revokedTimestamp.getTime());
    expect(updated.usedAt).toBeNull();
  });

  test('deletes token records and verifies deletion', async () => {
    const token = await createAuthTokenFixture(prisma);

    const deleted = await prisma.authToken.delete({
      where: { id: token.id },
    });
    expect(deleted.id).toBe(token.id);
    untrackRecord('authTokens', token.id);

    const lookup = await prisma.authToken.findUnique({
      where: { id: token.id },
    });
    expect(lookup).toBeNull();
  });
});
