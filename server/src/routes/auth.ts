import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { clearSession, requireAuth, setSession } from '../auth.js';
import { prisma } from '../db.js';
import { clearLoginFailures, loginBlockedFor, recordLoginFailure } from '../loginLimit.js';
import { hashPassword, newPassword, publicUser } from '../users.js';

const loginBody = z.object({
  email: z.string().trim().toLowerCase().max(320),
  password: z.string().max(1000),
});

const changePasswordBody = z.object({
  currentPassword: z.string(),
  newPassword,
});

/** A bcrypt hash (cost 12, like real ones) of a random password no one knows. */
const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString('hex'), 12);

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Email and password required' });

    const { email, password } = parsed.data;

    const wait = loginBlockedFor(request.ip, email);
    if (wait !== null) {
      const minutes = Math.ceil(wait / 60);
      return reply
        .code(429)
        .header('Retry-After', String(wait))
        .send({ error: `Too many wrong tries. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    // Check a password even when there's no such account, so the response takes as long
    // either way and can't be used to find out which emails have accounts.
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) {
      recordLoginFailure(request.ip, email);
      return reply.code(401).send({ error: 'Wrong email or password' });
    }

    clearLoginFailures(request.ip, email);
    setSession(reply, user.id);
    return publicUser(user);
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    clearSession(reply);
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (request, reply) => {
    const user = await prisma.user.findUnique({ where: { id: request.userId! } });
    if (!user) {
      clearSession(reply);
      return reply.code(401).send({ error: 'Not logged in' });
    }
    return publicUser(user);
  });

  app.post('/api/auth/password', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = changePasswordBody.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid password' });
    }
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.userId! } });
    if (!(await bcrypt.compare(parsed.data.currentPassword, user.passwordHash))) {
      return reply.code(400).send({ error: 'Your current password is wrong' });
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(parsed.data.newPassword) },
    });
    return { ok: true };
  });
}
