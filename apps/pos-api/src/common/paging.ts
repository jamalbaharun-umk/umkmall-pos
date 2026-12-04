import { z } from 'zod';

/**
 * List paging (owner rule 2026-12-04, design 71): a list that grows is read one page at a time. A list route that a
 * picker or UMKMall's agent still reads whole answers its old shape without `page`, and one page
 * (`{ data, total, page, perPage }`, at most 100 rows) with it. `q` narrows the rows on the server.
 */
export const ListQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
  q: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((v) => v || undefined),
});
export type ListQuery = z.infer<typeof ListQuery>;

export type Paged<T> = {
  data: T[];
  total: number;
  page: number;
  perPage: number;
};

/** `%text%` for ILIKE with the pattern characters taken literally. */
export const containing = (q: string) =>
  `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** One page of rows computed whole (a list whose figures need every row, such as recipe costs). */
export function pageOf<T>(rows: T[], page: number, perPage: number): Paged<T> {
  return {
    data: rows.slice((page - 1) * perPage, page * perPage),
    total: rows.length,
    page,
    perPage,
  };
}
