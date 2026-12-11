type SortableJob = {
  status: string
  scheduled_for: string | null
  updated_at?: string | null
  completed_at?: string | null
}

const FINISHED_STATUSES = ['completed', 'cancelled']

// Active jobs always sort above finished ones, regardless of date — an old
// active job scheduled last week shouldn't be buried under jobs completed
// yesterday. Within each group: active jobs follow the requested date sort
// (soonest/latest first), finished jobs always show most recently finished first (completed_at, falling back
// to updated_at for cancelled jobs).
export function sortJobsActiveFirst<T extends SortableJob>(jobs: T[], ascending: boolean): T[] {
  return [...jobs].sort((a, b) => {
    const aActive = !FINISHED_STATUSES.includes(a.status)
    const bActive = !FINISHED_STATUSES.includes(b.status)
    if (aActive !== bActive) return aActive ? -1 : 1

    if (aActive) {
      const aTime = a.scheduled_for ? new Date(a.scheduled_for).getTime() : Infinity
      const bTime = b.scheduled_for ? new Date(b.scheduled_for).getTime() : Infinity
      return ascending ? aTime - bTime : bTime - aTime
    }

    const aStamp = a.completed_at ?? a.updated_at
    const bStamp = b.completed_at ?? b.updated_at
    const aTime = aStamp ? new Date(aStamp).getTime() : 0
    const bTime = bStamp ? new Date(bStamp).getTime() : 0
    return bTime - aTime
  })
}
