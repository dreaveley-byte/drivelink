// Month-based visibility for the main job lists (admin + dealer). Display
// only: nothing here archives or changes a job, so payroll, dealer spend and
// profit totals are untouched. Months are Vancouver calendar months.

const TZ = 'America/Vancouver'

// Milliseconds Vancouver is offset from UTC at the given instant (negative).
function tzOffsetMs(at: Date): number {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at)
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return asUtc - Math.floor(at.getTime() / 1000) * 1000
}

export type YearMonth = { y: number; m: number } // m = 1..12

export function vancouverNowYM(now = new Date()): YearMonth {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).formatToParts(now)
  return { y: Number(p.find((x) => x.type === 'year')?.value), m: Number(p.find((x) => x.type === 'month')?.value) }
}

// The UTC instant at which a Vancouver month begins (handles PST/PDT).
export function monthStartUtc({ y, m }: YearMonth): Date {
  const naive = Date.UTC(y, m - 1, 1)
  let t = naive - tzOffsetMs(new Date(naive))
  t = naive - tzOffsetMs(new Date(t))
  return new Date(t)
}

export function nextMonth({ y, m }: YearMonth): YearMonth {
  return m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 }
}
export function prevMonth({ y, m }: YearMonth): YearMonth {
  return m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 }
}
export function ymToParam({ y, m }: YearMonth): string {
  return `${y}-${String(m).padStart(2, '0')}`
}
export function parseMonthParam(s: string | undefined): YearMonth | null {
  const mt = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(s ?? '')
  return mt ? { y: Number(mt[1]), m: Number(mt[2]) } : null
}
export function ymLabel({ y, m }: YearMonth): string {
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-CA', { timeZone: 'UTC', month: 'long', year: 'numeric' })
}

type ListJob = {
  status: string
  completed_at?: string | null
  updated_at?: string | null
  dealer_paid_at?: string | null
  final_bill_approved_at?: string | null
}

// Main list: every active job, plus finished jobs from this month, plus any
// completed job that still needs attention (dealer hasn't paid, or - for
// admin - the final bill hasn't been approved), whatever month it finished.
export function isOnMainList(job: ListJob, monthStartMs: number, opts: { checkApproval: boolean }): boolean {
  if (job.status !== 'completed' && job.status !== 'cancelled') return true
  const stamp = job.completed_at ?? job.updated_at
  if (stamp && new Date(stamp).getTime() >= monthStartMs) return true
  if (job.status === 'completed') {
    if (!job.dealer_paid_at) return true
    if (opts.checkApproval && !job.final_bill_approved_at) return true
  }
  return false
}
