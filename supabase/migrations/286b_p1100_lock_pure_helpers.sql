-- 286b (P1100): the two pure helpers from 286 kept Postgres' default EXECUTE for everyone. Lock them like 267b did,
-- so signed-out visitors can still run only the booking-link pair (book_link_view / book_link_pick).
revoke execute on function public.sms_day_start(timestamptz) from public, anon, authenticated;
revoke execute on function public.sms_run_allowance(integer, numeric, integer, integer) from public, anon, authenticated;
grant execute on function public.sms_day_start(timestamptz) to service_role;
grant execute on function public.sms_run_allowance(integer, numeric, integer, integer) to service_role;
