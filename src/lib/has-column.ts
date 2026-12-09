// Semak sama ada lajur wujud (PostgREST tolak select lajur yang tiada) — supaya kod boleh deploy
// SEBELUM atau SELEPAS migration tanpa pecah. Umum daripada lib/lp-staff-col.ts (corak sama):
// keputusan dicache 5 minit setiap instance; selepas migration, cache tamat sendiri.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SB = any

const cache = new Map<string, { ok: boolean; at: number }>()
const TTL_MS = 5 * 60 * 1000

export async function hasColumn(sb: SB, table: string, column: string): Promise<boolean> {
  const key = `${table}.${column}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.ok
  const { error } = await sb.from(table).select(column).limit(0)
  const ok = !error
  cache.set(key, { ok, at: Date.now() })
  return ok
}
