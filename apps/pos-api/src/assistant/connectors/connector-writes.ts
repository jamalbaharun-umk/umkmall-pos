import { z } from 'zod';
import { callRoute } from '../../agent/loopback';
import type { DraftView, WriteTool } from '../writes';
import { loadEnv } from '../../config';
import { creditsFor } from '../credits';
import { ACTION_INPUTS, type ActionId, scrub, stepsOf } from './actions';

/**
 * Connector actions as draft cards (A6, design 82 screens 4c-4e). The model prepares the card; Simpan (or Terbitkan
 * for a post) calls `POST /assistant/connections/actions/:action` with the asker's own token, and that route checks
 * the assistant used, its connector and who may (a post is the owner's alone). The assistant's id is added to the
 * stored draft by `PersonaChat`, never chosen by the model. Not idempotent: an outside service may have acted on a
 * lost answer, so the person checks the service itself.
 */
const cut = (t: unknown, n: number) => {
  const s = scrub(typeof t === 'string' ? t : '');
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

const PERSONA_KEY = 'persona';

/** What Simpan will cost: each Composio call is charged its credits (owner 2026-12-11), shown before the tap. */
export function actionCredits(
  action: ActionId,
  a: Record<string, unknown>,
): number {
  const env = loadEnv();
  const parsed = ACTION_INPUTS[action].safeParse(a);
  const calls = parsed.success ? stepsOf(action, parsed.data).length : 1;
  return (
    calls *
    creditsFor(env.COMPOSIO_CALL_COST_MICRO_USD, env.AI_CREDIT_COST_MICRO_USD)
  );
}

const connectorTool = (
  action: ActionId,
  t: {
    description: string;
    checkAt: string;
    view: (a: Record<string, unknown>) => DraftView;
  },
): WriteTool => ({
  name: action,
  description: t.description,
  permission: null,
  input: ACTION_INPUTS[action],
  idempotent: false,
  checkAt: t.checkAt,
  preview: (_get, a) => {
    const v = t.view(a);
    return Promise.resolve({
      ...v,
      rows: [
        ...v.rows,
        { label: 'Biaya', value: `${actionCredits(action, a)} kredit` },
      ],
    });
  },
  save: (ctx, a) => {
    const { [PERSONA_KEY]: persona, ...input } = a;
    return callRoute(ctx, 'POST', `/assistant/connections/actions/${action}`, {
      body: { persona, input },
    });
  },
});

export const CONNECTOR_WRITES: WriteTool[] = [
  connectorTool('gmail_draft', {
    description:
      'Prepare an email DRAFT in the store Gmail (never sent: the owner sends it from Gmail). Only to a supplier, accountant or the owner, never to a customer. No phone numbers or customer names in it.',
    checkAt: 'Gmail, folder Draf',
    view: (a) => ({
      title: 'Buat draf email ini?',
      rows: [
        { label: 'Ke', value: cut(a.to, 200) },
        { label: 'Judul', value: cut(a.subject, 120) },
        { label: 'Isi', value: cut(a.body, 300) },
      ],
    }),
  }),
  connectorTool('sheets_export', {
    description:
      'Prepare a new Google Sheets file with rows of figures you looked up (first row = column names). Products and totals only, never customer names or phone numbers.',
    checkAt: 'Google Drive',
    view: (a) => ({
      title: 'Tulis ke Google Sheets?',
      rows: [
        { label: 'Nama file', value: cut(a.title, 100) },
        {
          label: 'Isi',
          value: `${Array.isArray(a.rows) ? a.rows.length : 0} baris`,
        },
      ],
    }),
  }),
  connectorTool('calendar_event', {
    description:
      'Prepare an event in the store Google Calendar (a promo start, a supplier visit). Time in store time.',
    checkAt: 'Google Calendar',
    view: (a) => ({
      title: 'Buat jadwal ini?',
      rows: [
        { label: 'Acara', value: cut(a.title, 120) },
        {
          label: 'Mulai',
          value: (typeof a.start === 'string' ? a.start : '').replace(
            'T',
            ' pukul ',
          ),
        },
        { label: 'Lama', value: `${Number(a.hours ?? 1)} jam` },
      ],
    }),
  }),
  connectorTool('social_post', {
    description:
      'Prepare a post for the store Instagram or Facebook (Instagram needs an image URL). Only the owner can publish it. Never a customer name, photo or phone number.',
    checkAt: 'Instagram atau Facebook toko',
    view: (a) => ({
      title: 'Terbitkan posting?',
      rows: [
        {
          label: 'Ke',
          value: a.network === 'facebook' ? 'Facebook' : 'Instagram',
        },
        { label: 'Keterangan', value: cut(a.caption, 300) },
        { label: 'Gambar', value: a.imageUrl ? 'Ada' : 'Tanpa gambar' },
      ],
    }),
  }),
];

/** The stored draft input: the model's input plus the assistant that prepared it. */
export function withPersona(
  input: Record<string, unknown>,
  persona: string,
): Record<string, unknown> {
  return { ...input, [PERSONA_KEY]: persona };
}

export const WhatsAppCard = z
  .object({
    supplierId: z.string().uuid().optional(),
    text: z.string().trim().min(1).max(1_000),
  })
  .strict();
