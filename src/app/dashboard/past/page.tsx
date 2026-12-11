import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import SignOutButton from '@/components/SignOutButton'
import Logo from '@/components/Logo'
import PastMonthsList, { type PastJob } from '@/components/PastMonthsList'
import { monthStartUtc, nextMonth, parseMonthParam, prevMonth, vancouverNowYM } from '@/lib/jobMonths'

export const dynamic = 'force-dynamic'

export default async function PastMonthsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: monthParam } = await searchParams
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase.from('profiles').select('role, organization_id').eq('id', user.id).single()
  if (profile?.role === 'driver') redirect('/driver')
  if (profile?.role === 'platform_admin') redirect('/admin/past')
  if (!profile?.organization_id) redirect('/dashboard')

  const currentMonth = vancouverNowYM()
  // Default to last month; never show a future month.
  const requested = parseMonthParam(monthParam) ?? prevMonth(currentMonth)
  const month = requested.y > currentMonth.y || (requested.y === currentMonth.y && requested.m > currentMonth.m) ? currentMonth : requested
  const start = monthStartUtc(month).toISOString()
  const end = monthStartUtc(nextMonth(month)).toISOString()

  // Finished jobs only; cancelled jobs have no completed_at so fall back to updated_at.
  const { data: jobs } = await supabase
    .from('jobs')
    .select('id, status, completed_at, updated_at, pickup_address, dropoff_address, vehicle_year, vehicle_make, vehicle_model, stock_number, estimated_dealer_cost_cents, dealer_paid_at, job_types(name), organizations(name), driver:driver_id(full_name)')
    .in('status', ['completed', 'cancelled'])
    .is('archived_at', null)
    .or(`and(completed_at.gte.${start},completed_at.lt.${end}),and(completed_at.is.null,updated_at.gte.${start},updated_at.lt.${end})`)
    .order('completed_at', { ascending: false, nullsFirst: false })

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Logo height={22} />
          <span className="text-sm text-gray-400">— Past months</span>
        </div>
        <SignOutButton />
      </header>
      <main className="max-w-3xl mx-auto px-6 py-8">
        <Link href="/dashboard" className="text-sm text-gray-600 hover:text-gray-900 mb-6 inline-block">
          ← Back to dashboard
        </Link>
        <PastMonthsList basePath="/dashboard/past" month={month} currentMonth={currentMonth} jobs={(jobs ?? []) as unknown as PastJob[]} showDealer={false} />
      </main>
    </div>
  )
}
