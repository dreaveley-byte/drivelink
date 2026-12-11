import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import SignOutButton from '@/components/SignOutButton'
import JobActions from '@/components/JobActions'
import AutoRefresh from '@/components/AutoRefresh'
import SortSelect from '@/components/SortSelect'
import Logo from '@/components/Logo'
import SettingsGearLink from '@/components/SettingsGearLink'
import ChatBadgeLink from '@/components/ChatBadgeLink'
import LiveChecklistViewer from '@/components/LiveChecklistViewer'
import JobMessageWatcher from '@/components/JobMessageWatcher'
import { getUnreadJobChatSet } from '@/lib/unreadChat'
import { formatCents } from '@/lib/pricing'
import { sortJobsActiveFirst } from '@/lib/sortJobs'
import { isOnMainList, monthStartUtc, vancouverNowYM } from '@/lib/jobMonths'
import { getOutstandingLegalDocs } from '@/lib/legalGate'
import LegalGateModal from '@/components/LegalGateModal'

export const dynamic = 'force-dynamic'

const statusLabels: Record<string, string> = {
  awaiting_driver: 'Awaiting Driver',
  assigned: 'Assigned',
  picked_up: 'Picked Up',
  in_progress: 'In Progress',
  delivered: 'Delivered',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

const statusColors: Record<string, string> = {
  awaiting_driver: 'border-gray-300 text-gray-600 bg-gray-50',
  assigned: 'border-blue-300 text-blue-700 bg-blue-50',
  picked_up: 'border-amber-300 text-amber-700 bg-amber-50',
  in_progress: 'border-purple-300 text-purple-700 bg-purple-50',
  delivered: 'border-teal-300 text-teal-700 bg-teal-50',
  completed: 'border-green-300 text-green-700 bg-green-50',
  cancelled: 'border-red-300 text-red-700 bg-red-50',
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ sort?: string }> }) {
  const { sort } = await searchParams
  const ascending = sort !== 'latest'
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single()

  if (profileError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white px-6">
        <div className="max-w-md text-center">
          <h1 className="text-lg font-semibold text-gray-900 mb-2">Something went wrong loading your profile</h1>
          <p className="text-sm text-red-600 mb-6 font-mono">{profileError.message}</p>
          <SignOutButton />
        </div>
      </div>
    )
  }

  if (profile?.role === 'driver') {
    redirect('/driver')
  }

  if (profile?.role === 'platform_admin') {
    redirect('/admin')
  }

  const isOrgAdmin = profile?.role === 'org_admin'

  if (!profile?.organization_id) {
    const intendedRole = (user.user_metadata?.intended_role as string | undefined) ?? null

    // Already submitted? Show status instead of sending them back to a blank form.
    const { data: driverApp } = await supabase
      .from('driver_applications')
      .select('status')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .maybeSingle()

    const { data: dealerApp } = await supabase
      .from('dealer_applications')
      .select('status')
      .eq('submitted_by', user.id)
      .order('created_at', { ascending: false })
      .maybeSingle()

    const existingApp = driverApp ?? dealerApp

    if (existingApp) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-white px-6">
          <div className="max-w-sm text-center">
            <h1 className="text-lg font-semibold text-gray-900 mb-2">Application received</h1>
            <p className="text-sm text-gray-500 mb-6">
              Status: <span className="font-medium text-gray-700">{existingApp.status}</span>. We&apos;ll connect your
              account once it&apos;s approved — no need to do anything else for now.
            </p>
            <SignOutButton />
          </div>
        </div>
      )
    }

    if (intendedRole === 'driver') redirect('/driver/apply')
    if (intendedRole === 'dealer') redirect('/dashboard/apply')

    return (
      <div className="min-h-screen flex items-center justify-center bg-white px-6">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-semibold text-gray-900 mb-2">Almost there</h1>
          <p className="text-sm text-gray-500 mb-6">
            Your account isn&apos;t linked to an organization yet. This gets set up once by an admin — reach out to support with your email so it can be connected.
          </p>
          <SignOutButton />
        </div>
      </div>
    )
  }

  // A newly-published/updated required document blocks posting/managing jobs
  // until the dealer re-signs. Instead of silently redirecting to
  // /dashboard/resign, stay on this page and show a blocking warning pop-up
  // with a "Click to review" action — and don't fetch or render the job list
  // or the "Post a new job" action behind it.
  const outstandingDocs = await getOutstandingLegalDocs(user.id, 'dealer')
  if (outstandingDocs.length > 0) {
    return (
      <div className="min-h-screen bg-white">
        <header className="border-b border-gray-200 px-6 py-4 flex items-center justify-between">
          <div>
            <Logo height={24} />
          </div>
          <SignOutButton />
        </header>
        <main className="max-w-3xl mx-auto px-6 py-16 text-center">
          <p className="text-sm text-gray-400">
            You&apos;ll be able to see and post jobs again once you&apos;ve reviewed the agreement below.
          </p>
        </main>
        <LegalGateModal applicationType="dealer" resignHref="/dashboard/resign" documentCount={outstandingDocs.length} />
      </div>
    )
  }

  const { data: org } = await supabase
    .from('organizations')
    .select('name')
    .eq('id', profile.organization_id)
    .single()

  // Dealer credit earned from profit-share on completed drives (migration 188).
  // Quietly empty if that migration hasn't been run yet.
  const { data: creditRows } = await supabase
    .from('dealer_credits')
    .select('id, remaining_cents, expires_at')
    .eq('organization_id', profile?.organization_id ?? '00000000-0000-0000-0000-000000000000')
    .gt('remaining_cents', 0)
    .gt('expires_at', new Date().toISOString())
    .order('expires_at', { ascending: true })
  const dealerCredits = (creditRows ?? []) as { id: string; remaining_cents: number; expires_at: string }[]

  const { data: jobsRaw } = await supabase
    .from('jobs')
    .select('id, driver_id, status, scheduled_for, updated_at, completed_at, dealer_paid_at, archived_at, pickup_address, dropoff_address, recipient_name, vehicle_year, vehicle_make, vehicle_model, stock_number, vin, mileage, package_description, package_direction, package_size, special_instructions, customer_full_name, customer_phone, customer_address, estimated_distance_km, estimated_duration_minutes, estimated_dealer_cost_cents, pickup_gps_at, idle_since, created_at, job_types(name), driver:driver_id(full_name, photo_url)')
    .is('archived_at', null)
    .order('scheduled_for', { ascending, nullsFirst: false })

  const jobs = sortJobsActiveFirst(jobsRaw ?? [], ascending)
  // The list on screen: active + this month + anything not yet paid. Older
  // finished, paid drives live under "Past months". Counts below use `jobs`.
  const listMonthStartMs = monthStartUtc(vancouverNowYM()).getTime()
  const listJobs = jobs.filter((j) => isOnMainList(j, listMonthStartMs, { checkApproval: false }))

  // Month-to-date counts for the summary cards at the top of the dashboard -
  // scheduled (still in the queue, no driver working it yet), in action
  // (actively being driven), and completed, all scoped to jobs created
  // this calendar month.
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  const jobsThisMonth = (jobs ?? []).filter((j) => j.created_at && new Date(j.created_at) >= monthStart)
  const mtdScheduled = jobsThisMonth.filter((j) => j.status === 'awaiting_driver').length
  const mtdInAction = jobsThisMonth.filter((j) => ['assigned', 'picked_up', 'in_progress', 'delivered'].includes(j.status)).length
  const mtdCompleted = jobsThisMonth.filter((j) => j.status === 'completed').length

  const trackableJobIds = (jobs ?? [])
    .filter((j) => ['assigned', 'picked_up', 'in_progress', 'delivered'].includes(j.status))
    .map((j) => j.id)
  const unreadChatJobs = await getUnreadJobChatSet(supabase, user.id, trackableJobIds)

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <div>
          <Logo height={24} />
          <p className="text-xs text-gray-500 mt-1">{org?.name}</p>
        </div>
        <div className="flex items-center gap-4">
          <SignOutButton />
          <SettingsGearLink href="/dashboard/settings" />
        </div>
      </header>

      <div className="border-b border-gray-100 px-6 py-3">
        <div className="max-w-3xl mx-auto flex items-center gap-4 flex-wrap">
          <Link href="/dashboard/past" className="text-sm text-gray-600 hover:text-gray-900">
            Past months
          </Link>
          <Link href="/dashboard/archived" className="text-sm text-gray-600 hover:text-gray-900">
            Archived
          </Link>
          {isOrgAdmin && (
            <Link href="/dashboard/org-settings" className="text-sm text-gray-600 hover:text-gray-900">
              Business Info
            </Link>
          )}
          <Link href="/dashboard/team" className="text-sm text-gray-600 hover:text-gray-900">
            Team
          </Link>
          {isOrgAdmin && (
            <Link href="/dashboard/preferred-drivers" className="text-sm text-gray-600 hover:text-gray-900">
              Preferred Drivers
            </Link>
          )}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-6 pt-4 flex items-center justify-between">
        <Link
          href="/dashboard/post-job"
          className="bg-[#378ADD] text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-[#2d6ead]"
        >
          + Post a new job
        </Link>
        <SortSelect />
      </div>

      <div className="max-w-3xl mx-auto px-6 pt-6 grid grid-cols-3 gap-4">
        <div className="border border-gray-200 rounded-xl p-4">
          <p className="text-xs text-gray-400">Scheduled (MTD)</p>
          <p className="text-2xl font-semibold text-gray-900 mt-0.5">{mtdScheduled}</p>
        </div>
        <div className="border border-gray-200 rounded-xl p-4">
          <p className="text-xs text-gray-400">In Action (MTD)</p>
          <p className="text-2xl font-semibold text-gray-900 mt-0.5">{mtdInAction}</p>
        </div>
        <div className="border border-gray-200 rounded-xl p-4">
          <p className="text-xs text-gray-400">Completed (MTD)</p>
          <p className="text-2xl font-semibold text-gray-900 mt-0.5">{mtdCompleted}</p>
        </div>
      </div>

      <main className="max-w-3xl mx-auto px-6 py-8">
        <AutoRefresh />
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-base font-medium text-gray-900">Jobs</h2>
        </div>

        {dealerCredits.length > 0 && (
          <div className="border border-green-200 bg-green-50 rounded-xl px-4 py-3 mb-4">
            <p className="text-sm font-medium text-green-800">
              You have {formatCents(dealerCredits.reduce((sum, c) => sum + c.remaining_cents, 0))} in credit toward your next drive
            </p>
            {dealerCredits.map((c) => (
              <p key={c.id} className="text-xs text-green-700">
                {formatCents(c.remaining_cents)} — use by {new Date(c.expires_at).toLocaleDateString('en-CA', { timeZone: 'America/Vancouver', dateStyle: 'medium' })}
              </p>
            ))}
          </div>
        )}

        <div className="space-y-3">
          {listJobs.length === 0 && (
            <p className="text-sm text-gray-400 py-8 text-center">No jobs yet. Post your first one above.</p>
          )}

          {listJobs.map((job) => {
            const jobTypeName = Array.isArray(job.job_types) ? job.job_types[0]?.name : (job.job_types as { name: string } | null)?.name
            const driverInfo = Array.isArray(job.driver) ? job.driver[0] : (job.driver as { full_name: string; photo_url: string | null } | null)
            const isFinished = job.status === 'completed' || job.status === 'cancelled'
            const isTrackable = ['assigned', 'picked_up', 'in_progress', 'delivered'].includes(job.status)
            const cardBody = (
              <>
                {job.scheduled_for && (
                  <p className="text-xs font-semibold text-blue-700">
                    {new Date(job.scheduled_for).toLocaleString('en-CA', { timeZone: 'America/Vancouver', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </p>
                )}
                <p className="text-sm font-medium text-gray-900">{jobTypeName}</p>
                {['Courier / Package', 'Parts Delivery', 'Parts Pickup', 'Paperwork Signing'].includes(jobTypeName ?? '') ? (
                  <>
                    {job.package_description && (
                      <p className="text-xs text-gray-700 mt-0.5">
                        📦 {job.package_direction === 'pickup' ? 'Pick up: ' : job.package_direction === 'dropoff' ? 'Drop off: ' : ''}
                        {job.package_size === 'small' ? 'Small: ' : job.package_size === 'medium' ? 'Medium: ' : job.package_size === 'large' ? 'Large: ' : ''}
                        {job.package_description}
                      </p>
                    )}
                    {job.special_instructions && (
                      <p className="text-xs text-amber-700 mt-0.5">📝 {job.special_instructions}</p>
                    )}
                  </>
                ) : (
                  (job.vehicle_year || job.vehicle_make || job.vehicle_model || job.stock_number) && (
                    <p className="text-xs text-gray-600 mt-0.5">
                      {[job.vehicle_year, job.vehicle_make, job.vehicle_model].filter(Boolean).join(' ')}
                      {job.stock_number && ` · Stock #${job.stock_number}`}
                    </p>
                  )
                )}
                <p className="text-xs text-gray-500 mt-0.5">
                  {job.pickup_address} → {job.dropoff_address}
                </p>
                {(driverInfo?.full_name || job.driver_id || job.status !== 'awaiting_driver') && (
                  <p className="text-xs text-gray-600 mt-1 flex items-center gap-1.5">
                    {driverInfo?.photo_url ? (
                      <img src={driverInfo.photo_url} alt="" className="w-5 h-5 rounded-full object-cover" />
                    ) : (
                      <span className="w-5 h-5 rounded-full bg-gray-200 inline-block" />
                    )}
                    <span className="text-gray-400">Driver:</span>
                    <span className="font-medium text-gray-900">{driverInfo?.full_name ?? (job.driver_id ? 'Assigned' : 'Not yet assigned')}</span>
                  </p>
                )}
                {job.idle_since && (
                  <p className="text-xs text-amber-700 font-medium mt-1 flex items-center gap-1">
                    ⚠ Driver has been idle since {new Date(job.idle_since).toLocaleTimeString('en-CA', { timeZone: 'America/Vancouver', hour: 'numeric', minute: '2-digit' })}
                  </p>
                )}
                {['picked_up', 'in_progress'].includes(job.status) && job.pickup_gps_at && job.estimated_duration_minutes && (() => {
                  // A time-based estimate (elapsed time since pickup vs. planned
                  // driving duration), not a true GPS-distance calculation - the
                  // target dropoff location isn't geocoded/persisted anywhere
                  // today, so this is the practical estimate available without
                  // adding a live-routing lookup on every dashboard render.
                  const elapsedMin = (Date.now() - new Date(job.pickup_gps_at).getTime()) / 60000
                  const pct = Math.max(2, Math.min(96, Math.round((elapsedMin / job.estimated_duration_minutes) * 100)))
                  return (
                    <div className="mt-1.5">
                      <div className="flex items-center justify-between text-[10px] text-gray-400 mb-0.5">
                        <span>In progress</span>
                        <span>Delivered</span>
                      </div>
                      <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full bg-[#378ADD] rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )
                })()}
                {['assigned', 'picked_up', 'in_progress'].includes(job.status) && (job.customer_full_name || job.customer_phone) && (
                  <p className="text-xs text-gray-400 mt-0.5">
                    Customer: {job.customer_full_name}
                    {job.customer_full_name && job.customer_phone && ' · '}
                    {job.customer_phone}
                  </p>
                )}
                {job.estimated_dealer_cost_cents != null && (
                  <p className="text-xs text-gray-700 font-medium mt-0.5">
                    Est. cost: {formatCents(job.estimated_dealer_cost_cents)}
                  </p>
                )}
                {isFinished && <p className="text-xs text-blue-600 mt-1">View receipt →</p>}
                {isTrackable && <p className="text-xs text-blue-600 mt-1">View details →</p>}
              </>
            )
            const linkHref = isFinished
              ? `/dashboard/jobs/${job.id}/receipt`
              : isTrackable
              ? `/dashboard/jobs/${job.id}/edit`
              : null
            return (
            <div
              key={job.id}
              className="border border-gray-200 rounded-xl px-4 py-3"
            >
              <div className={`flex items-center justify-between ${linkHref ? 'hover:bg-gray-50 -mx-1 px-1 rounded-lg' : ''}`}>
                {linkHref ? (
                  <Link href={linkHref} target="_blank" className="flex-1">
                    {cardBody}
                  </Link>
                ) : (
                  <div className="flex-1">{cardBody}</div>
                )}
                <div className="flex flex-col items-end gap-2">
                  <span className={`text-xs border rounded-full px-2.5 py-1 font-medium ${statusColors[job.status] ?? 'border-gray-300 text-gray-700'}`}>
                    {statusLabels[job.status] ?? job.status}
                  </span>
                  {job.status === 'in_progress' && job.pickup_gps_at && job.estimated_duration_minutes != null && (
                    <span className="text-[10px] text-purple-600 font-medium whitespace-nowrap">
                      ETA {new Date(new Date(job.pickup_gps_at).getTime() + job.estimated_duration_minutes * 60000).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })}
                    </span>
                  )}
                  <JobActions jobId={job.id} status={job.status} archived={!!job.archived_at} />
                  {isTrackable && <ChatBadgeLink jobId={job.id} unread={unreadChatJobs.has(job.id)} />}
                </div>
              </div>
              {['assigned', 'picked_up', 'in_progress'].includes(job.status) && job.customer_phone && (
                <div className="flex items-center gap-3 mt-2 pt-2 border-t border-gray-100">
                  {job.customer_phone && (
                    <a href={`tel:${job.customer_phone}`} className="text-xs text-[#378ADD] hover:underline">
                      📞 Call customer
                    </a>
                  )}
                </div>
              )}
              {['assigned', 'picked_up', 'in_progress', 'delivered'].includes(job.status) && (
                <LiveChecklistViewer jobId={job.id} />
              )}
            </div>
          )})}
        </div>
        <JobMessageWatcher jobIds={trackableJobIds} currentUserId={user.id} />
      </main>
    </div>
  )
}
