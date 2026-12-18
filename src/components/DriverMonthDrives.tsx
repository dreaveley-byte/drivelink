'use client'

import { useState } from 'react'
import Link from 'next/link'
import { formatCents } from '@/lib/pricing'
import { shortJobId } from '@/lib/shortId'
import MarkJobPaidButton from '@/components/MarkJobPaidButton'

export type MonthDriveRow = {
  id: string
  completedAt: string | null
  dealer: string
  customer: string
  pickup: string
  dropoff: string
  /** base pay + any bonus */
  payCents: number
  /** approved receipts the driver submitted (to be reimbursed) */
  receiptsCents: number
  /** money already paid out for this drive (pay once a payout covers it, plus reimbursed receipts) */
  paidCents: number
  /** still to be paid for this drive */
  owedCents: number
  /** when it was paid (the payout date, else the latest receipt reimbursement date) */
  paidAt: string | null
  /** pay still unpaid for this drive (0 once a payout covers it) */
  payOwedCents: number
}

function shortDate(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Vancouver' })
}

// "Drives this month" cell on a driver's payroll card. The number opens a list of
// every drive the driver finished in the month, with what each earned, what has
// been paid and when, and what is still owed - so the totals can be checked
// against the card's Net owed without hunting through periods.
export default function DriverMonthDrives({
  monthLabel,
  rows,
  panelSpanClass,
}: {
  monthLabel: string
  rows: MonthDriveRow[]
  /** full-width classes for the panel inside the card's grid (kept literal for Tailwind) */
  panelSpanClass: string
}) {
  const [open, setOpen] = useState(false)
  const earned = rows.reduce((s, r) => s + r.payCents + r.receiptsCents, 0)
  const paid = rows.reduce((s, r) => s + r.paidCents, 0)
  const owed = rows.reduce((s, r) => s + r.owedCents, 0)

  return (
    <>
      <div>
        <p className="text-gray-400">Drives in {monthLabel}</p>
        {rows.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="text-[#378ADD] font-medium text-sm mt-0.5 underline decoration-dotted underline-offset-2 hover:text-[#2d6ead]"
          >
            {rows.length} · {owed > 0 ? `${formatCents(owed)} owed` : 'all paid'} {open ? '▴' : '▾'}
          </button>
        ) : (
          <p className="text-gray-900 font-medium text-sm mt-0.5">0</p>
        )}
      </div>

      {open && (
        <div className={`order-last col-span-2 ${panelSpanClass} border border-gray-200 rounded-lg bg-gray-50 p-3`}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="text-gray-400 border-b border-gray-200">
                  <th className="font-normal pb-1.5 pr-3">Drive date</th>
                  <th className="font-normal pb-1.5 pr-3">Drive</th>
                  <th className="font-normal pb-1.5 pr-3 text-right">Pay</th>
                  <th className="font-normal pb-1.5 pr-3 text-right">Receipts</th>
                  <th className="font-normal pb-1.5 pr-3 text-right">Total</th>
                  <th className="font-normal pb-1.5 pr-3 text-right">Paid</th>
                  <th className="font-normal pb-1.5 pr-3 text-right">Owed</th>
                  <th className="font-normal pb-1.5 text-right">Paid on</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-gray-100 align-top">
                    <td className="py-1.5 pr-3 whitespace-nowrap text-gray-900">{shortDate(r.completedAt)}</td>
                    <td className="py-1.5 pr-3 max-w-[240px]">
                      <Link href={`/dashboard/jobs/${r.id}/receipt`} className="font-mono text-[#378ADD] hover:underline">
                        {shortJobId(r.id)}
                      </Link>
                      <span className="text-gray-500"> · {r.dealer}</span>
                      <p className="text-gray-400 truncate" title={`${r.pickup} → ${r.dropoff}`}>{r.pickup} → {r.dropoff}</p>
                    </td>
                    <td className="py-1.5 pr-3 text-right whitespace-nowrap text-gray-900">{formatCents(r.payCents)}</td>
                    <td className="py-1.5 pr-3 text-right whitespace-nowrap text-gray-900">{formatCents(r.receiptsCents)}</td>
                    <td className="py-1.5 pr-3 text-right whitespace-nowrap text-gray-900 font-medium">{formatCents(r.payCents + r.receiptsCents)}</td>
                    <td className="py-1.5 pr-3 text-right whitespace-nowrap text-green-700">{formatCents(r.paidCents)}</td>
                    <td className={`py-1.5 pr-3 text-right whitespace-nowrap font-medium ${r.owedCents > 0 ? 'text-amber-700' : 'text-gray-400'}`}>{formatCents(r.owedCents)}</td>
                    <td className="py-1.5 text-right whitespace-nowrap text-gray-700">
                      {r.owedCents > 0 ? (
                        <div className="flex flex-col items-end gap-1">
                          {r.paidAt ? shortDate(r.paidAt) : <span className="text-amber-700">Not paid</span>}
                          <MarkJobPaidButton jobId={r.id} payCents={r.payOwedCents} owedCents={r.owedCents} />
                        </div>
                      ) : r.paidAt ? shortDate(r.paidAt) : <span className="text-amber-700">Not paid</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="text-gray-900 font-medium">
                  <td className="pt-2 pr-3" colSpan={2}>Total ({rows.length} drive{rows.length === 1 ? '' : 's'})</td>
                  <td className="pt-2 pr-3 text-right whitespace-nowrap">{formatCents(rows.reduce((s, r) => s + r.payCents, 0))}</td>
                  <td className="pt-2 pr-3 text-right whitespace-nowrap">{formatCents(rows.reduce((s, r) => s + r.receiptsCents, 0))}</td>
                  <td className="pt-2 pr-3 text-right whitespace-nowrap">{formatCents(earned)}</td>
                  <td className="pt-2 pr-3 text-right whitespace-nowrap text-green-700">{formatCents(paid)}</td>
                  <td className="pt-2 pr-3 text-right whitespace-nowrap text-amber-700">{formatCents(owed)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-gray-400 mt-2">
            A drive counts as paid once a recorded payout covers its date; receipts count as paid once their reimbursement is recorded.
            Net owed on the card also includes older unpaid drives and receipts from other months, less any advances.
          </p>
        </div>
      )}
    </>
  )
}
