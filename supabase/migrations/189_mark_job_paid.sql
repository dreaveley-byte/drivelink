-- Pay a single drive: records one payout dated to that drive and marks only that
-- drive's approved driver-submitted receipts as reimbursed. Does not touch advances
-- or any other drive.
create or replace function mark_job_paid(
  p_job_id uuid,
  p_pay_cents int,
  p_notes text default null
)
returns driver_payouts
language plpgsql
security definer
as $$
declare
  v_job jobs;
  v_receipts int;
  v_day date;
  v_payout driver_payouts;
begin
  if my_role() <> 'platform_admin' then
    raise exception 'Only admin can record a payout.';
  end if;

  select * into v_job from jobs where id = p_job_id;
  if v_job.id is null or v_job.driver_id is null or v_job.completed_at is null then
    raise exception 'This job has no driver or is not completed.';
  end if;

  v_day := (v_job.completed_at at time zone 'UTC')::date;

  select coalesce(sum(amount_cents), 0) into v_receipts
  from job_expenses
  where job_id = p_job_id and submitted_by = v_job.driver_id
    and status = 'approved' and reimbursement_paid_at is null;

  insert into driver_payouts (
    driver_id, period_start, period_end, earnings_cents, reimbursements_cents,
    draws_deducted_cents, amount_paid_cents, notes, paid_by
  ) values (
    v_job.driver_id, v_day, v_day, p_pay_cents, v_receipts,
    0, p_pay_cents + v_receipts,
    coalesce(p_notes, 'Single drive ' || upper(left(p_job_id::text, 8))), auth.uid()
  ) returning * into v_payout;

  update job_expenses set reimbursement_paid_at = now(), payout_id = v_payout.id
  where job_id = p_job_id and submitted_by = v_job.driver_id
    and status = 'approved' and reimbursement_paid_at is null;

  return v_payout;
end;
$$;

grant execute on function mark_job_paid(uuid, int, text) to authenticated;

notify pgrst, 'reload schema';
