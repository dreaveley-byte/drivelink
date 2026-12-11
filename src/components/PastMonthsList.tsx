import Link from 'next/link'
import { formatCents } from '@/lib/pricing'
import { nextMonth, prevMonth, ymLabel, ymToParam, type YearMonth } from '@/lib/jobMonths'

export type PastJob = {
  id: string
  status: string
  completed_at: string | null
  updated_at: string | null
  pickup_address: string | null
  dropoff_address: string | null
  vehicle_year: number | string | null
  vehicle_make: string | null
  vehicle_model: string | null
  stock_number: string | null
  estimated_dealer_cost_cents: number | null
  dealer_paid_at: string | null
  job_types?: { name: string } | { name: string }[] | null
  organizations?: { name: string } | { name: string }[] | null
  driver?: { full_name: string | null } | { full_name: string | null }[] | null
}

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null)

// Finished drives for one calendar month, with a month picker. Read-only;
// each row opens the job's receipt.
export default function PastMonthsList({
  basePath, month, currentMonth, jobs, showDealer,
}: { basePath: string; month: YearMonth; currentMonth: YearMonth; jobs: PastJob[]; showDealer: boolean }) {
  const prev = prevMonth(month)
  const next = nextMonth(month)
  const canGoNext = next.y < currentMonth.y || (next.y === currentMonth.y && next.m <= currentMonth.m)
  return (
    <div>
      <div className="flex items-center gap-3 flex-wrap mb-6">
        <Link href={`${basePath}?month=${ymToParam(prev)}`} className="text-sm text-gray-600 hover:text-gray-900">← {ymLabel(prev)}</Link>
        <h1 className="text-base font-semibold text-gray-900">{ymLabel(month)}</h1>
        {canGoNext && (
          <Link href={`${basePath}?month=${ymToParam(next)}`} className="text-sm text-gray-600 hover:text-gray-900">{ymLabel(next)} →</Link>
        )}
        <form method="get" className="ml-auto flex items-center gap-2">
          <input type="month" name="month" defaultValue={ymToParam(month)} max={ymToParam(currentMonth)} className="border border-gray-300 rounded px-2 py-1 text-sm" />
          <button type="submit" className="text-sm border border-gray-300 rounded px-3 py-1 hover:bg-gray-50">Go</button>
        </form>
      </div>

      <div className="space-y-3">
        {jobs.length === 0 && <p className="text-sm text-gray-400 py-8 text-center">No finished drives in {ymLabel(month)}.</p>}
        {jobs.map((job) => {
          const stamp = job.completed_at ?? job.updated_at
          const vehicle = [job.vehicle_year, job.vehicle_make, job.vehicle_model].filter(Boolean).join(' ')
          const org = one(job.organizations)
          const driver = one(job.driver)
          return (
            <Link key={job.id} href={`/dashboard/jobs/${job.id}/receipt`} className="block border border-gray-200 rounded-xl p-4 hover:bg-gray-50">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {stamp && (
                    <p className="text-xs font-semibold text-blue-700">
                      <span className="font-normal text-gray-400">{job.status === 'cancelled' ? 'Cancelled ' : 'Completed '}</span>
                      {new Date(stamp).toLocaleString('en-CA', { timeZone: 'America/Vancouver', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    </p>
                  )}
                  <p className="text-sm font-medium text-gray-900">
                    {one(job.job_types)?.name}
                    {showDealer && org && <span className="text-gray-400 font-normal"> · {org.name}</span>}
                  </p>
                  {(vehicle || job.stock_number) && (
                    <p className="text-xs text-gray-700 mt-0.5">{vehicle}{job.stock_number && ` · #${job.stock_number}`}</p>
                  )}
                  <p className="text-xs text-gray-500 mt-0.5">{job.pickup_address} → {job.dropoff_address}</p>
                  <p className="text-xs text-gray-400 mt-0.5">Driver: {driver?.full_name ?? 'Unassigned'}</p>
                </div>
                <div className="text-right shrink-0">
                  {job.estimated_dealer_cost_cents != null && <p className="text-sm text-gray-900">{formatCents(job.estimated_dealer_cost_cents)}</p>}
                  {job.status === 'completed' && (
                    <p className={`text-xs mt-0.5 ${job.dealer_paid_at ? 'text-green-700' : 'text-amber-700'}`}>{job.dealer_paid_at ? 'Paid' : 'Unpaid'}</p>
                  )}
                </div>
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
