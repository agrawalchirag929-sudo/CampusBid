import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Connection } from 'mongoose';
import { createCollegeModel } from './model.js';

export const institution = z
  .object({
    name: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(/^[^\p{Cc}]+$/u),
    domain: z
      .string()
      .trim()
      .toLowerCase()
      .max(253)
      .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/),
  })
  .strict();
export function requests(connection: Connection) {
  if (!connection.db) throw new Error('Database unavailable');
  return connection.db.collection<{
    _id: string;
    name: string;
    createdAt: Date;
  }>('institution_requests');
}
export function onboarding(connection: Connection) {
  const router = Router();
  router.post(
    '/',
    rateLimit({ limit: 10, windowMs: 900000 }),
    async (req, res) => {
      const input = institution.safeParse(req.body);
      if (!input.success) {
        res.status(400).json({
          error:
            'Enter an institution name and an email domain such as students.example.edu.',
        });
        return;
      }
      const { domain, name } = input.data;
      if (
        await createCollegeModel(connection).exists({
          active: true,
          emailDomains: domain,
        })
      ) {
        res.json({ status: 'available' });
        return;
      }
      await requests(connection).updateOne(
        { _id: domain },
        { $setOnInsert: { name, createdAt: new Date() } },
        { upsert: true },
      );
      res.status(202).json({ status: 'pending' });
    },
  );
  return router;
}
