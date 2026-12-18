import { redirect } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import SignOutButton from '@/components/SignOutButton'
import SettingsGearLink from '@/components/SettingsGearLink'
import Logo from '@/components/Logo'
import MarkPaidButton from '@/components/MarkPaidButton'
import AddDrawButton from '@/components/AddDrawButton'
import DateRangeFilter from '@/components/DateRangeFilter'
import DriverPayrollJobs, { type PayrollJobRow, type PayrollDrawRow } from '@/components/DriverPayrollJobs'
import DriverOutstandingDrives from '@/components/DriverOutstandingDrives'
import DriverMonthDrives, { type MonthDriveRow } from '@/components/DriverMonthDrives'
import { monthStartUtc, nextMonth, ymLabel, type YearMonth } from '@/lib/jobMonths'
import { formatCents } from '@/lib/pricing'

export const dynamic = 'force-dynamic'

function mostRecentMonday(): Date {
  const d = new Date()
  const day = d.getDay()
  const diff = day === 0 ? 6 : day - 1
  d.setDate(d.getDate() - diff)
  d.setHours(0, 0, 0, 0)
  return d
}

export default async function AdminPayrollPage({ searchParams }: { searchParams: Promise<{ week?: string; start?: string; end?: string }> }) {
  const { week, start, end } = await searchParams
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'platform_admin') redirect('/dashboard')

  let weekStart: Date
  let weekEnd: Date
  if (start && end) {
    weekStart = new Date(start + 'T00:00:00')
    weekEnd = new Date(end + 'T00:00:00')
  } else {
    weekStart = week ? new Date(week + 'T00:00:00') : mostRecentMonday()
    weekEnd = new Date(weekStart)
    weekEnd.setDate(weekEnd.getDate() + 6)
  }
  const weekStartStr = weekStart.toISOString().slice(0, 10)
  const weekEndStr = weekEnd.toISOString().slice(0, 10)

  const prevWeek = new Date(weekStart)
  prevWeek.setDate(prevWeek.getDate() - 7)

  // Which period is on screen, so every heading says so (they used to say
  // "this week" no matter which dates were picked).
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Vancouver' })
  const monthStartStr = `${todayStr.slice(0, 7)}-01`
  const monthToDateActive = !!start && start === monthStartStr && end === todayStr
  const periodUnit = monthToDateActive ? 'month to date' : start ? 'in period' : week ? 'previous week' : 'this week'
  const periodName = monthToDateActive ? 'Month to date' : start ? 'Selected period' : week ? 'Previous week' : 'This week'

  const { data: rows } = await supabase.rpc('get_driver_payroll_summary_range', { p_period_start: weekStartStr, p_period_end: weekEndStr })

  const weekTotalCents = (rows ?? []).reduce((sum: number, r: { week_earnings_cents: number }) => sum + r.week_earnings_cents, 0)
  const monthTotalCents = (rows ?? []).reduce((sum: number, r: { month_earnings_cents: number }) => sum + r.month_earnings_cents, 0)

  // Detail behind each driver's job count: the completed jobs in the period
  // (same filter the summary uses), their approved expenses, the payouts and
  // the advances (draws). A job counts as paid when a payout recorded for that
  // driver covers its completion date.
  const periodEndExclusive = new Date(weekEnd)
  periodEndExclusive.setDate(periodEndExclusive.getDate() + 1)
  const periodEndExclusiveStr = periodEndExclusive.toISOString().slice(0, 10)

  type PeriodJob = {
    id: string
    driver_id: string | null
    completed_at: string | null
    final_driver_pay_cents: number | null
    estimated_driver_pay_cents: number | null
    admin_pay_override_cents: number | null
    admin_idle_hours_driver_cents: number | null
    idle_fee_cents: number | null
    performance_bonus_cents: number | null
    performance_bonus_override_cents: number | null
    performance_bonus_eligible: boolean | null
    customer_full_name: string | null
    pickup_address: string | null
    dropoff_address: string | null
    organizations: { name: string } | { name: string }[] | null
  }
  const { data: periodJobsRaw } = await supabase
    .from('jobs')
    .select('id, driver_id, completed_at, final_driver_pay_cents, estimated_driver_pay_cents, admin_pay_override_cents, admin_idle_hours_driver_cents, idle_fee_cents, performance_bonus_cents, performance_bonus_override_cents, performance_bonus_eligible, customer_full_name, pickup_address, dropoff_address, organizations(name)')
    .eq('status', 'completed')
    .is('archived_at', null)
    .gte('completed_at', weekStartStr)
    .lt('completed_at', periodEndExclusiveStr)
    .order('completed_at', { ascending: true })
  const periodJobs = (periodJobsRaw ?? []) as unknown as PeriodJob[]
  const periodJobIds = periodJobs.map((j) => j.id)

  const { data: periodExpenses } = periodJobIds.length > 0
    ? await supabase
        .from('job_expenses')
        .select('job_id, submitted_by, amount_cents, reimbursement_paid_at')
        .in('job_id', periodJobIds)
        .eq('status', 'approved')
    : { data: [] as { job_id: string; submitted_by: string | null; amount_cents: number; reimbursement_paid_at: string | null }[] }

  // Every payout (not just ones overlapping this period) - needed to tell
  // whether a drive finished before this period was ever paid.
  const { data: payouts } = await supabase
    .from('driver_payouts')
    .select('driver_id, period_start, period_end, paid_at, amount_paid_cents')

  // Drives finished BEFORE this period that haven't been paid. The summary
  // function only counts the selected period's earnings, but it counts every
  // unpaid reimbursement and advance - so an unpaid drive from last week showed
  // its expenses and nothing else. Look back 120 days.
  const lookback = new Date(weekStart)
  lookback.setDate(lookback.getDate() - 120)
  const lookbackStr = lookback.toISOString().slice(0, 10)
  const { data: earlierJobsRaw } = await supabase
    .from('jobs')
    .select('id, driver_id, completed_at, final_driver_pay_cents, estimated_driver_pay_cents, admin_pay_override_cents, admin_idle_hours_driver_cents, idle_fee_cents, performance_bonus_cents, performance_bonus_override_cents, performance_bonus_eligible, customer_full_name, pickup_address, dropoff_address, organizations(name)')
    .eq('status', 'completed')
    .is('archived_at', null)
    .not('driver_id', 'is', null)
    .gte('completed_at', lookbackStr)
    .lt('completed_at', weekStartStr)
    .order('completed_at', { ascending: true })
  const earlierJobsAll = (earlierJobsRaw ?? []) as unknown as PeriodJob[]
  const earlierUnpaid = earlierJobsAll.filter((j) => {
    const d = (j.completed_at ?? '').slice(0, 10)
    return !(payouts ?? []).some((p) => p.driver_id === j.driver_id && p.period_start <= d && d <= p.period_end && (!j.completed_at || !p.paid_at || p.paid_at >= j.completed_at))
  })
  const earlierIds = earlierUnpaid.map((j) => j.id)
  const { data: earlierExpenses } = earlierIds.length > 0
    ? await supabase
        .from('job_expenses')
        .select('job_id, submitted_by, amount_cents, reimbursement_paid_at')
        .in('job_id', earlierIds)
        .eq('status', 'approved')
    : { data: [] as { job_id: string; submitted_by: string | null; amount_cents: number; reimbursement_paid_at: string | null }[] }

  // Every drive the drivers finished in the month on screen (the month of the
  // period's end date, never a future month), for the "Drives in <month>" list.
  const monthRefStr = weekEndStr > todayStr ? todayStr : weekEndStr
  const monthYM: YearMonth = { y: Number(monthRefStr.slice(0, 4)), m: Number(monthRefStr.slice(5, 7)) }
  const monthJobsStart = monthStartUtc(monthYM).toISOString()
  const monthJobsEnd = monthStartUtc(nextMonth(monthYM)).toISOString()
  const { data: monthJobsRaw } = await supabase
    .from('jobs')
    .select('id, driver_id, completed_at, final_driver_pay_cents, estimated_driver_pay_cents, admin_pay_override_cents, admin_idle_hours_driver_cents, idle_fee_cents, performance_bonus_cents, performance_bonus_override_cents, performance_bonus_eligible, customer_full_name, pickup_address, dropoff_address, organizations(name)')
    .eq('status', 'completed')
    .is('archived_at', null)
    .not('driver_id', 'is', null)
    .gte('completed_at', monthJobsStart)
    .lt('completed_at', monthJobsEnd)
    .order('completed_at', { ascending: true })
  const monthJobs = (monthJobsRaw ?? []) as unknown as PeriodJob[]
  const monthJobIds = monthJobs.map((j) => j.id)
  const { data: monthExpenses } = monthJobIds.length > 0
    ? await supabase
        .from('job_expenses')
        .select('job_id, submitted_by, amount_cents, reimbursement_paid_at')
        .in('job_id', monthJobIds)
        .eq('status', 'approved')
    : { data: [] as { job_id: string; submitted_by: string | null; amount_cents: number; reimbursement_paid_at: string | null }[] }

  const monthRowsByDriver = new Map<string, MonthDriveRow[]>()
  for (const j of monthJobs) {
    if (!j.driver_id) continue
    const dateStr = (j.completed_at ?? '').slice(0, 10)
    const payout = (payouts ?? []).find((p) => p.driver_id === j.driver_id && p.period_start <= dateStr && dateStr <= p.period_end && (!j.completed_at || !p.paid_at || p.paid_at >= j.completed_at))
    const receipts = (monthExpenses ?? []).filter((e) => e.job_id === j.id && e.submitted_by === j.driver_id)
    const receiptsCents = receipts.reduce((sum, e) => sum + e.amount_cents, 0)
    const receiptsPaid = receipts.filter((e) => e.reimbursement_paid_at)
    const receiptsPaidCents = receiptsPaid.reduce((sum, e) => sum + e.amount_cents, 0)
    const payCents =
      (j.admin_pay_override_cents ?? j.final_driver_pay_cents ?? j.estimated_driver_pay_cents ?? 0) +
      (j.admin_idle_hours_driver_cents ?? 0) + (j.idle_fee_cents ?? 0) +
      (j.performance_bonus_override_cents ?? (j.performance_bonus_eligible ? (j.performance_bonus_cents ?? 0) : 0))
    const lastReceiptPaidAt = receiptsPaid.map((e) => e.reimbursement_paid_at as string).sort().pop() ?? null
    const org = Array.isArray(j.organizations) ? j.organizations[0] : j.organizations
    const row: MonthDriveRow = {
      id: j.id,
      completedAt: j.completed_at,
      dealer: org?.name ?? 'Unknown dealer',
      customer: j.customer_full_name || '-',
      pickup: j.pickup_address ?? '',
      dropoff: j.dropoff_address ?? '',
      payCents,
      receiptsCents,
      paidCents: (payout ? payCents : 0) + receiptsPaidCents,
      owedCents: (payout ? 0 : payCents) + (receiptsCents - receiptsPaidCents),
      paidAt: payout?.paid_at ?? lastReceiptPaidAt,
      payOwedCents: payout ? 0 : payCents,
    }
    const list = monthRowsByDriver.get(j.driver_id) ?? []
    list.push(row)
    monthRowsByDriver.set(j.driver_id, list)
  }

  const { data: drawRows } = await supabase
    .from('driver_draws')
    .select('id, driver_id, amount_cents, note, created_at, settled_at')
    .or(`settled_at.is.null,and(created_at.gte.${weekStartStr},created_at.lt.${periodEndExclusiveStr})`)
    .order('created_at', { ascending: true })

  const jobRowsByDriver = new Map<string, PayrollJobRow[]>()
  for (const j of periodJobs) {
    if (!j.driver_id) continue
    const dateStr = (j.completed_at ?? '').slice(0, 10)
    const payout = (payouts ?? []).find((p) => p.driver_id === j.driver_id && p.period_start <= dateStr && dateStr <= p.period_end && (!j.completed_at || !p.paid_at || p.paid_at >= j.completed_at))
    const jobExpenses = (periodExpenses ?? []).filter((e) => e.job_id === j.id && e.submitted_by === j.driver_id)
    const expensesCents = jobExpenses.reduce((sum, e) => sum + e.amount_cents, 0)
    const unpaidExpensesCents = jobExpenses.filter((e) => !e.reimbursement_paid_at).reduce((sum, e) => sum + e.amount_cents, 0)
    const basePayCents = (j.admin_pay_override_cents ?? j.final_driver_pay_cents ?? j.estimated_driver_pay_cents ?? 0) + (j.admin_idle_hours_driver_cents ?? 0) + (j.idle_fee_cents ?? 0)
    const bonusCents = j.performance_bonus_override_cents ?? (j.performance_bonus_eligible ? (j.performance_bonus_cents ?? 0) : 0)
    const org = Array.isArray(j.organizations) ? j.organizations[0] : j.organizations
    const row: PayrollJobRow = {
      id: j.id,
      completedAt: j.completed_at,
      dealer: org?.name ?? 'Unknown dealer',
      customer: j.customer_full_name || '-',
      pickup: j.pickup_address ?? '',
      dropoff: j.dropoff_address ?? '',
      basePayCents,
      bonusCents,
      expensesCents,
      unpaidExpensesCents,
      paid: !!payout && unpaidExpensesCents === 0,
      paidAt: payout?.paid_at ?? null,
      outstandingCents: (payout ? 0 : basePayCents + bonusCents) + unpaidExpensesCents,
    }
    const list = jobRowsByDriver.get(j.driver_id) ?? []
    list.push(row)
    jobRowsByDriver.set(j.driver_id, list)
  }

  const earlierRowsByDriver = new Map<string, PayrollJobRow[]>()
  for (const j of earlierUnpaid) {
    if (!j.driver_id) continue
    const jobExpenses = (earlierExpenses ?? []).filter((e) => e.job_id === j.id && e.submitted_by === j.driver_id)
    const expensesCents = jobExpenses.reduce((sum, e) => sum + e.amount_cents, 0)
    const unpaidExpensesCents = jobExpenses.filter((e) => !e.reimbursement_paid_at).reduce((sum, e) => sum + e.amount_cents, 0)
    const basePayCents = (j.admin_pay_override_cents ?? j.final_driver_pay_cents ?? j.estimated_driver_pay_cents ?? 0) + (j.admin_idle_hours_driver_cents ?? 0) + (j.idle_fee_cents ?? 0)
    const bonusCents = j.performance_bonus_override_cents ?? (j.performance_bonus_eligible ? (j.performance_bonus_cents ?? 0) : 0)
    const org = Array.isArray(j.organizations) ? j.organizations[0] : j.organizations
    const row: PayrollJobRow = {
      id: j.id,
      completedAt: j.completed_at,
      dealer: org?.name ?? 'Unknown dealer',
      customer: j.customer_full_name || '-',
      pickup: j.pickup_address ?? '',
      dropoff: j.dropoff_address ?? '',
      basePayCents,
      bonusCents,
      expensesCents,
      unpaidExpensesCents,
      paid: false,
      paidAt: null,
      outstandingCents: basePayCents + bonusCents + unpaidExpensesCents,
    }
    const list = earlierRowsByDriver.get(j.driver_id) ?? []
    list.push(row)
    earlierRowsByDriver.set(j.driver_id, list)
  }

  const drawsByDriver = new Map<string, PayrollDrawRow[]>()
  for (const d of drawRows ?? []) {
    const list = drawsByDriver.get(d.driver_id) ?? []
    list.push({ id: d.id, amountCents: d.amount_cents, note: d.note, createdAt: d.created_at, settled: !!d.settled_at })
    drawsByDriver.set(d.driver_id, list)
  }

  const yearStart = new Date(new Date().getFullYear(), 0, 1).toISOString()
  const { data: ytdJobs } = await supabase
    .from('jobs')
    .select('final_driver_pay_cents, estimated_driver_pay_cents, admin_pay_override_cents, admin_idle_hours_driver_cents, idle_fee_cents')
    .eq('status', 'completed')
    .is('archived_at', null)
    .gte('completed_at', yearStart)
  const yearTotalCents = (ytdJobs ?? []).reduce((sum, j) => sum + ((j.admin_pay_override_cents ?? j.final_driver_pay_cents ?? j.estimated_driver_pay_cents ?? 0) + (j.admin_idle_hours_driver_cents ?? 0) + (j.idle_fee_cents ?? 0)), 0)

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-gray-200 px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <Logo height={22} />
          <div className="flex items-center gap-3">
            <SettingsGearLink href="/admin/settings" />
            <SignOutButton />
          </div>
        </div>
      </header>
      <div className="border-b border-gray-100 px-6 py-3">
        <div className="max-w-5xl mx-auto">
          <Link href="/admin" className="text-sm text-gray-600 hover:text-gray-900">
            ← Back to admin
          </Link>
        </div>
      </div>

      <main className="max-w-5xl mx-auto px-6 py-8">
        <div className="grid grid-cols-3 gap-3 mb-6">
          <div className="border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-400">{periodName === 'This week' ? 'This week\u2019s payroll' : `${periodName} payroll`}</p>
            <p className="text-lg font-semibold text-gray-900 mt-0.5">{formatCents(weekTotalCents)}</p>
          </div>
          <div className="border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-400">Month-to-date</p>
            <p className="text-lg font-semibold text-gray-900 mt-0.5">{formatCents(monthTotalCents)}</p>
          </div>
          <div className="border border-gray-200 rounded-xl p-4">
            <p className="text-xs text-gray-400">Year-to-date</p>
            <p className="text-lg font-semibold text-gray-900 mt-0.5">{formatCents(yearTotalCents)}</p>
          </div>
        </div>

        <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
          <div>
            <h1 className="text-lg font-semibold text-gray-900">Payroll</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              Period: {weekStart.toLocaleDateString('en-CA', { dateStyle: 'medium' })} – {weekEnd.toLocaleDateString('en-CA', { dateStyle: 'medium' })}
              {!start && <span className="text-gray-400"> (pays out the following Monday)</span>}
            </p>
          </div>
          <DateRangeFilter
            baseHref="/admin/payroll"
            isCustomActive={!!start && !monthToDateActive}
            customStart={start}
            customEnd={end}
            activeLabel={monthToDateActive ? 'Month to date' : start ? `${weekStart.toLocaleDateString('en-CA', { dateStyle: 'medium' })} – ${weekEnd.toLocaleDateString('en-CA', { dateStyle: 'medium' })}` : (week ? 'Previous week' : 'This week')}
            presets={[
              { label: 'This week', href: '/admin/payroll', isCurrent: !week && !start },
              { label: 'Previous week', href: `/admin/payroll?week=${prevWeek.toISOString().slice(0, 10)}`, isCurrent: !!week && !start },
              { label: 'Month to date', href: `/admin/payroll?start=${monthStartStr}&end=${todayStr}`, isCurrent: monthToDateActive },
            ]}
          />
        </div>

        <div className="space-y-3">
          {rows?.map((r: {
            driver_id: string
            driver_name: string | null
            driver_code: string | null
            week_earnings_cents: number
            week_job_count: number
            pending_job_count: number
            pending_amount_cents: number
            outstanding_reimbursements_cents: number
            unsettled_draws_cents: number
            net_owed_cents: number
            month_earnings_cents: number
          }) => {
            const earlierRows = earlierRowsByDriver.get(r.driver_id) ?? []
            // Base pay + bonus only: the unpaid expenses on these drives are already
            // inside outstanding_reimbursements_cents (it isn't limited to a period).
            const earlierPayCents = earlierRows.reduce((sum, j) => sum + j.basePayCents + j.bonusCents, 0)
            const earliestEarlier = earlierRows.map((j) => (j.completedAt ?? '').slice(0, 10)).filter(Boolean).sort()[0]
            const payoutStart = earliestEarlier && earliestEarlier < weekStartStr ? earliestEarlier : weekStartStr
            // Drives in this period that already have a payout recorded: the database's
            // period earnings ignore payouts, so take them back out here.
            const paidInPeriodCents = (jobRowsByDriver.get(r.driver_id) ?? [])
              .filter((j) => !!j.paidAt)
              .reduce((sum, j) => sum + j.basePayCents + j.bonusCents, 0)
            const netOwed = r.net_owed_cents + earlierPayCents - paidInPeriodCents
            const earningsToPay = r.week_earnings_cents + earlierPayCents - paidInPeriodCents
            return (
            <div key={r.driver_id} className="border border-gray-200 rounded-xl p-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <div className="flex items-center gap-3 flex-wrap">
                    <p className="text-sm font-medium text-gray-900">{r.driver_name || 'Unnamed driver'}</p>
                    {earlierRows.length > 0 && (
                      <span className="text-xs text-amber-700 bg-amber-50 border border-amber-300 rounded-full px-2 py-0.5">
                        {earlierRows.length} earlier drive{earlierRows.length === 1 ? '' : 's'} unpaid ({formatCents(earlierPayCents)})
                      </span>
                    )}
                    <span className="text-xs text-gray-500">
                      Month earnings: <span className="text-gray-900 font-medium">{formatCents(r.month_earnings_cents)}</span>
                    </span>
                  </div>
                  {r.driver_code && <p className="text-xs text-gray-400 font-mono">{r.driver_code}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <AddDrawButton driverId={r.driver_id} driverName={r.driver_name} />
                  <MarkPaidButton
                    driverId={r.driver_id}
                    driverName={r.driver_name}
                    periodStart={payoutStart}
                    periodEnd={weekEnd.toISOString().slice(0, 10)}
                    earningsCents={earningsToPay}
                    reimbursementsCents={r.outstanding_reimbursements_cents}
                    drawsCents={r.unsettled_draws_cents}
                    netOwedCents={netOwed}
                    priorPayouts={(payouts ?? [])
                      .filter((p) => p.driver_id === r.driver_id && p.period_start === payoutStart && p.period_end === weekEnd.toISOString().slice(0, 10))
                      .map((p) => ({ paidAt: p.paid_at, amountCents: p.amount_paid_cents }))}
                  />
                </div>
              </div>
              <div className={`grid grid-cols-2 ${earlierRows.length > 0 ? 'sm:grid-cols-6' : 'sm:grid-cols-5'} gap-3 text-xs mt-3 pt-3 border-t border-gray-100`}>
                <DriverPayrollJobs
                  label={`Jobs ${periodUnit}`}
                  jobs={jobRowsByDriver.get(r.driver_id) ?? []}
                  draws={drawsByDriver.get(r.driver_id) ?? []}
                  otherOutstandingReimbursementsCents={Math.max(
                    0,
                    r.outstanding_reimbursements_cents - (jobRowsByDriver.get(r.driver_id) ?? []).reduce((sum, j) => sum + j.unpaidExpensesCents, 0)
                  )}
                  netOwedCents={netOwed}
                  earlierPayCents={earlierPayCents}
                />
                {earlierRows.length > 0 && (
                  <DriverOutstandingDrives jobs={earlierRows} draws={drawsByDriver.get(r.driver_id) ?? []} periodLabel={weekStart.toLocaleDateString('en-CA', { dateStyle: 'medium' })} />
                )}
                <div>
                  <p className="text-gray-400">Earnings {periodUnit}</p>
                  <p className="text-gray-900 font-medium text-sm mt-0.5">{formatCents(r.week_earnings_cents)}</p>
                </div>
                <div>
                  <p className="text-gray-400">Outstanding reimbursements</p>
                  <p className="text-gray-900 font-medium text-sm mt-0.5">{formatCents(r.outstanding_reimbursements_cents)}</p>
                </div>
                <div>
                  <p className="text-gray-400">Advances</p>
                  <p className={`font-medium text-sm mt-0.5 ${r.unsettled_draws_cents > 0 ? 'text-red-600' : 'text-gray-900'}`}>
                    {r.unsettled_draws_cents > 0 ? `−${formatCents(r.unsettled_draws_cents)}` : formatCents(0)}
                  </p>
                </div>
                <DriverMonthDrives
                  monthLabel={ymLabel(monthYM)}
                  rows={monthRowsByDriver.get(r.driver_id) ?? []}
                  panelSpanClass={earlierRows.length > 0 ? 'sm:col-span-6' : 'sm:col-span-5'}
                />
                <div className={`col-span-2 ${earlierRows.length > 0 ? 'sm:col-span-6' : 'sm:col-span-5'} flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-gray-100`}>
                  <div>
                    {r.pending_job_count > 0 && (
                      <span className="text-amber-600">
                        {r.pending_job_count} job{r.pending_job_count === 1 ? '' : 's'} still in progress ({formatCents(r.pending_amount_cents)} pending) — not yet reflected in earnings
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-4">
                    <span>
                      <span className="text-gray-400 mr-1.5">Net owed</span>
                      <span className="text-gray-900 font-semibold text-sm">{formatCents(netOwed)}</span>
                    </span>
                    {r.pending_job_count > 0 && (
                      <span>
                        <span className="text-amber-600 mr-1.5">Total incl. pending</span>
                        <span className="text-amber-700 font-semibold text-sm">{formatCents(netOwed + r.pending_amount_cents)}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
            )
          })}
          {(!rows || rows.length === 0) && (
            <p className="text-sm text-gray-400">No drivers found.</p>
          )}
        </div>
      </main>
    </div>
  )
}
