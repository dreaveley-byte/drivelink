'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { formatCents } from '@/lib/pricing'

// Pays one drive: its pay (if not already paid) plus that drive's unpaid receipts.
export default function MarkJobPaidButton({
  jobId,
  payCents,
  owedCents,
}: {
  jobId: string
  payCents: number
  owedCents: number
}) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    setSaving(true)
    setError('')
    const supabase = createClient()
    const { error: rpcError } = await supabase.rpc('mark_job_paid', { p_job_id: jobId, p_pay_cents: payCents })
    setSaving(false)
    if (rpcError) {
      setError(rpcError.message)
      return
    }
    setConfirming(false)
    router.refresh()
  }

  if (!confirming) {
    return (
      <button onClick={() => setConfirming(true)} className="text-[11px] bg-green-600 text-white px-2 py-1 rounded-md hover:bg-green-700">
        Mark paid
      </button>
    )
  }
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <span className="inline-flex gap-1">
        <button onClick={submit} disabled={saving} className="text-[11px] bg-green-600 text-white px-2 py-1 rounded-md hover:bg-green-700 disabled:opacity-50">
          {saving ? 'Saving…' : `Confirm ${formatCents(owedCents)} sent`}
        </button>
        <button onClick={() => setConfirming(false)} disabled={saving} className="text-[11px] border border-gray-300 text-gray-600 px-2 py-1 rounded-md">
          Cancel
        </button>
      </span>
      {error && <span className="text-red-600 text-[11px]">{error}</span>}
    </span>
  )
}
