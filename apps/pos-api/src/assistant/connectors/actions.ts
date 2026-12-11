import { z } from 'zod';
import type { ConnectorId } from '../personas';

/**
 * Outbound actions a persona may PREPARE with a connector (A6, design 82). Each one is a draft card: nothing leaves
 * POS until the person taps Simpan (or Terbitkan), which calls `POST /assistant/connections/:id/actions` with their
 * own token. Each action is one or more Composio tools. Gmail only makes a draft, never sends; a post is the
 * owner's alone. No action carries a customer's name, phone number or note (`scrub`).
 *
 * UNVERIFIED: the tool slugs and argument names below follow Composio's toolkit pages (read 2026-12-11) and wait for
 * a run with a real key and auth config; they live only in this file so a correction is one place.
 */
export const ACTION_IDS = [
  'gmail_draft',
  'sheets_export',
  'calendar_event',
  'social_post',
] as const;
export type ActionId = (typeof ACTION_IDS)[number];

const PHONE_RE = /(?:\+?62|0)[\d\s.-]{7,15}\d/g;
export const scrub = (t: string) => t.replace(PHONE_RE, '[nomor]');
/** A Sheets cell is never a formula: a leading = + - @ is kept as text. */
export const asText = (t: string) => (/^[=+\-@]/.test(t) ? `'${t}` : t);

const cell = z.union([z.string().max(200), z.number()]);

export const ACTION_INPUTS = {
  gmail_draft: z
    .object({
      to: z.string().email().max(200),
      subject: z.string().min(1).max(200),
      body: z.string().min(1).max(4_000),
    })
    .strict(),
  sheets_export: z
    .object({
      title: z.string().min(1).max(100),
      rows: z.array(z.array(cell).min(1).max(12)).min(1).max(200),
    })
    .strict(),
  calendar_event: z
    .object({
      title: z.string().min(1).max(120),
      start: z
        .string()
        .regex(
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
          'YYYY-MM-DDTHH:MM, store time',
        ),
      hours: z.number().int().min(1).max(12),
      note: z.string().max(500).optional(),
    })
    .strict(),
  social_post: z
    .object({
      network: z.enum(['instagram', 'facebook']),
      caption: z.string().min(1).max(2_000),
      imageUrl: z.string().url().startsWith('https://').max(500).optional(),
    })
    .strict(),
} satisfies Record<ActionId, z.ZodTypeAny>;

export type ActionInput<A extends ActionId> = z.infer<
  (typeof ACTION_INPUTS)[A]
>;

/** The connector an action needs (social_post: the network named in it). */
export function connectorOfAction(
  a: ActionId,
  input: Record<string, unknown>,
): ConnectorId {
  switch (a) {
    case 'gmail_draft':
      return 'gmail';
    case 'sheets_export':
      return 'googlesheets';
    case 'calendar_event':
      return 'googlecalendar';
    case 'social_post':
      return input.network === 'facebook' ? 'facebook' : 'instagram';
  }
}

/** Only the owner publishes a post (design 82 screen 4e). */
export const OWNER_ONLY_ACTIONS: readonly ActionId[] = ['social_post'];

/** The log row's words: what was done, and where to (never the content). */
export function logOf(
  a: ActionId,
  input: Record<string, unknown>,
): { action: string; target: string } {
  switch (a) {
    case 'gmail_draft':
      return { action: 'Buat draf Gmail', target: String(input.to) };
    case 'sheets_export':
      return { action: 'Tulis ke Google Sheets', target: String(input.title) };
    case 'calendar_event':
      return { action: 'Buat jadwal Kalender', target: String(input.title) };
    case 'social_post':
      return {
        action: 'Terbitkan',
        target: input.network === 'facebook' ? 'Facebook' : 'Instagram',
      };
  }
}

/** One Composio call: its tool slug and arguments. */
export type ComposioStep = { slug: string; args: Record<string, unknown> };

/**
 * The Composio calls an action makes. `prev` is the data of the previous call (the new spreadsheet's id). Every
 * text is scrubbed of phone numbers again here, whatever the model wrote.
 */
export function stepsOf(
  a: ActionId,
  input: Record<string, unknown>,
): ((prev: unknown) => ComposioStep)[] {
  switch (a) {
    case 'gmail_draft': {
      const v = ACTION_INPUTS.gmail_draft.parse(input);
      return [
        () => ({
          slug: 'GMAIL_CREATE_EMAIL_DRAFT',
          args: {
            recipient_email: v.to,
            subject: scrub(v.subject),
            body: scrub(v.body),
            is_html: false,
          },
        }),
      ];
    }
    case 'sheets_export': {
      const v = ACTION_INPUTS.sheets_export.parse(input);
      const values = v.rows.map((r) =>
        r.map((c) => (typeof c === 'string' ? asText(scrub(c)) : c)),
      );
      return [
        () => ({
          slug: 'GOOGLESHEETS_CREATE_GOOGLE_SHEET1',
          args: { title: scrub(v.title) },
        }),
        (prev) => ({
          slug: 'GOOGLESHEETS_BATCH_UPDATE',
          args: {
            spreadsheet_id: spreadsheetIdOf(prev),
            sheet_name: 'Sheet1',
            first_cell_location: 'A1',
            values,
          },
        }),
      ];
    }
    case 'calendar_event': {
      const v = ACTION_INPUTS.calendar_event.parse(input);
      return [
        () => ({
          slug: 'GOOGLECALENDAR_CREATE_EVENT',
          args: {
            summary: scrub(v.title),
            start_datetime: `${v.start}:00`,
            timezone: 'Asia/Jakarta',
            event_duration_hour: v.hours,
            description: scrub(v.note ?? ''),
            send_updates: false,
          },
        }),
      ];
    }
    case 'social_post': {
      const v = ACTION_INPUTS.social_post.parse(input);
      return v.network === 'instagram'
        ? [
            () => ({
              slug: 'INSTAGRAM_CREATE_MEDIA_CONTAINER',
              args: { image_url: v.imageUrl, caption: scrub(v.caption) },
            }),
            (prev) => ({
              slug: 'INSTAGRAM_CREATE_POST',
              args: { creation_id: idOf(prev) },
            }),
          ]
        : [
            () => ({
              slug: 'FACEBOOK_CREATE_POST',
              args: {
                message: scrub(v.caption),
                ...(v.imageUrl ? { url: v.imageUrl } : {}),
              },
            }),
          ];
    }
  }
}

function idOf(prev: unknown): string {
  const d = (prev ?? {}) as Record<string, unknown>;
  const id = d.id ?? (d.data as Record<string, unknown> | undefined)?.id;
  if (typeof id !== 'string') throw new Error('missing id');
  return id;
}

function spreadsheetIdOf(prev: unknown): string {
  const d = (prev ?? {}) as Record<string, unknown>;
  const id =
    d.spreadsheetId ??
    d.spreadsheet_id ??
    (d.response_data as Record<string, unknown> | undefined)?.spreadsheetId;
  if (typeof id !== 'string') throw new Error('missing spreadsheet id');
  return id;
}
