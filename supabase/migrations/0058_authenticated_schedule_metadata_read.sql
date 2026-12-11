-- The reports page reads schedule month/status metadata for its date-range filter.
-- Keep row visibility governed by the existing schedules RLS policies.
grant select on table public.schedules to authenticated;