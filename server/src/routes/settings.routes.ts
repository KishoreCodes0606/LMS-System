import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { loadSettings, saveSettings } from '../services/settings.js';

export const settingsRouter = Router();
settingsRouter.use(authenticate);

/** Any signed-in user may read the branding and academic defaults. */
settingsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ settings: await loadSettings() });
  }),
);

settingsRouter.put(
  '/',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z
        .object({
          institution_name: z.string().min(3).max(160).optional(),
          institution_short: z.string().min(2).max(80).optional(),
          institution_location: z.string().min(2).max(120).optional(),
          attendance_warning_percent: z.coerce.number().int().min(1).max(100).optional(),
          default_exam_duration: z.coerce.number().int().min(15).max(300).optional(),
          default_exam_max_marks: z.coerce.number().int().min(1).max(500).optional(),
        })
        .refine((value) => Object.keys(value).length > 0, { message: 'No setting was provided' }),
      req.body,
    );

    const before = await loadSettings();
    await saveSettings(body, req.user!.id);
    const changed = Object.keys(body);
    audit(
      req.user!.id,
      'update',
      'settings',
      null,
      changed
        .map((key) => `${key}: ${String((before as unknown as Record<string, unknown>)[key])} → ${String((body as Record<string, unknown>)[key])}`)
        .join('; ')
        .slice(0, 900),
    );
    res.json({ settings: await loadSettings() });
  }),
);
