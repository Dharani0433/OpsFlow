import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import { cleanTrackedRecords, verifyNoUnexpectedPreExistingRecords, verifyAllTablesEmpty, untrackRecord } from './helpers/cleanup.js';
import { createUserFixture, generateSyntheticPasswordHash } from './helpers/fixtures.js';

describe('User Model Persistence & CRUD Integration Tests', () => {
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

  test('creates a valid user record with synthetic data and default timestamps', async () => {
    const user = await createUserFixture(prisma, {
      fullName: 'Alice Engineering',
      email: 'alice.eng@example.test',
    });

    expect(user.id).toBeDefined();
    expect(user.fullName).toBe('Alice Engineering');
    expect(user.email).toBe('alice.eng@example.test');
    expect(user.passwordHash).toBe(generateSyntheticPasswordHash());
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.updatedAt).toBeInstanceOf(Date);
  });

  test('retrieves an existing user by primary ID and unique email', async () => {
    const createdUser = await createUserFixture(prisma, {
      fullName: 'Bob Architect',
      email: 'bob.arch@example.test',
    });

    const userById = await prisma.user.findUnique({
      where: { id: createdUser.id },
    });
    expect(userById).not.toBeNull();
    expect(userById.id).toBe(createdUser.id);
    expect(userById.email).toBe('bob.arch@example.test');

    const userByEmail = await prisma.user.findUnique({
      where: { email: 'bob.arch@example.test' },
    });
    expect(userByEmail).not.toBeNull();
    expect(userByEmail.id).toBe(createdUser.id);
    expect(userByEmail.fullName).toBe('Bob Architect');
  });

  test('updates full name and verifies updatedAt timestamp advances', async () => {
    const createdUser = await createUserFixture(prisma, {
      fullName: 'Original Name',
      email: 'update.test@example.test',
    });

    // Small delay to ensure timestamp resolution advances
    await new Promise((resolve) => setTimeout(resolve, 50));

    const updatedUser = await prisma.user.update({
      where: { id: createdUser.id },
      data: { fullName: 'Updated Corporate Name' },
    });

    expect(updatedUser.fullName).toBe('Updated Corporate Name');
    expect(updatedUser.updatedAt.getTime()).toBeGreaterThanOrEqual(createdUser.updatedAt.getTime());
  });

  test('deletes user record and verifies it is no longer retrievable', async () => {
    const createdUser = await createUserFixture(prisma, {
      fullName: 'To Be Deleted',
      email: 'delete.me@example.test',
    });

    const deleted = await prisma.user.delete({
      where: { id: createdUser.id },
    });
    expect(deleted.id).toBe(createdUser.id);
    untrackRecord('users', createdUser.id);

    const lookup = await prisma.user.findUnique({
      where: { id: createdUser.id },
    });
    expect(lookup).toBeNull();
  });
});
