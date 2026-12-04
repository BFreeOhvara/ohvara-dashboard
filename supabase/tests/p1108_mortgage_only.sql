-- p1108_mortgage_only — pgTAP checks for 289_p1108_mortgage_only.sql (Prompt 1108): mortgage protection is the only
-- lead type left in the database's eyes.
-- RUN: node scripts/run-sql-tests.mjs supabase/tests/p1108_mortgage_only.sql
-- Local PGlite only; one transaction, rolled back. Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select is((select column_default from information_schema.columns where table_schema = 'public' and table_name = 'leads' and column_name = 'coverage_type'),
          '''mortgage_protection''::text', 'a1 leads.coverage_type defaults to mortgage protection');
select is((select column_default from information_schema.columns where table_schema = 'public' and table_name = 'lead_intake' and column_name = 'coverage_type'),
          '''mortgage_protection''::text', 'a2 lead_intake.coverage_type defaults to mortgage protection');
select is((select array_agg(key) from public.coverage_types where not hidden), array['mortgage_protection'], 'b1 only mortgage protection is visible');
select is(public.coverage_popular(), 'mortgage_protection', 'b2 mortgage protection is Most popular');
-- P1123 (300): agents' own lists can be any type again, each with its own texts; only mortgage protection's are on.
-- Fresh leads (coverage_types above) stay mortgage protection only.
select is((select array_agg(key order by key) from public.upload_lead_types where texts_live), array['mortgage_protection'],
          'c1 only the mortgage protection texts are switched on (P1123: other types wait)');
select ok((select count(*) from public.sms_templates where lead_type = 'mortgage_protection' and step = 'd0') = 1, 'c2 the first text is still there');
select ok(not exists (select 1 from public.sms_templates where approved and lead_type not in ('mortgage_protection', 'any')),
          'c3 no other type''s text is approved (P1123: drafts until Brayden''s OK)');

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'f1108000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated',
        'p1108_tess@example.invalid', '{"provider":"email","providers":["email"],"role":"agent"}', '{"full_name":"Tess Rowan"}', now(), now());
select set_config('request.jwt.claims', '{"sub":"f1108000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
select throws_ok($$select public.coverage_type_set(array['final_expense'])$$, '22023', null, 'd1 an agent can''t pick another type');

select * from finish();
rollback;
