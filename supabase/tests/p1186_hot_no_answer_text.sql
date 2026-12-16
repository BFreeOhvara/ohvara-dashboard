-- p1186_hot_no_answer_text — pgTAP checks for 341_p1186_hot_no_answer_text.sql: Hot leads "No answer" queues exactly one
-- "Is now a bad time?" text (now in the window, else at the next allowed time), pushes the next follow-up a day past it,
-- sends nothing to a do-not-text contact, sends no booking link after the last follow-up, Undo puts the lead back in Hot
-- leads and cancels a text that hasn't gone, a reply cancels a queued one, and only the lead's own agent can do it.
--
-- RUN: `npm run test:sql -- supabase/tests/p1186_hot_no_answer_text.sql` (PGlite, in memory). Never against live.

begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', 'agent'), jsonb_build_object('full_name', u.name), now(), now()
  from (values ('a1186000-0000-4000-8000-00000000000a'::uuid, 'p1186_a@example.invalid', 'Ana Agent'),
               ('a1186000-0000-4000-8000-00000000000b'::uuid, 'p1186_b@example.invalid', 'Bo Other')) u(id, email, name);
update public.profiles set role = 'agent', is_active = true, is_demo = false where id::text like 'a1186000-%';

create function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_owner() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
-- A hot lead on Ana's list: contact cN + lead lN (k = 1..9), phone +1214555710k.
create function pg_temp.hot(k int, st text, step int, txt text default 'replied') returns uuid language plpgsql as $$
declare c uuid := ('a1186000-0000-4000-8000-0000000000c' || k)::uuid; l uuid := ('a1186000-0000-4000-8000-0000000000f' || k)::uuid;
        ph text := '+121455571' || lpad(k::text, 2, '0');
begin
  insert into public.reactivation_contacts (id, list_id, agent_id, phone, state, first_name, status, txt_state, txt_step, txt_started_at,
                                            hot_at, replied_at, link_due_at)
  values (c, 'a1186000-0000-4000-8000-0000000000e1', 'a1186000-0000-4000-8000-00000000000a', ph, st, 'Sam', 'hot', txt, step,
          now() - interval '3 days', now() - interval '5 minutes', now() - interval '5 minutes', now() + interval '10 minutes');
  insert into public.leads (id, business_name, contact_name, phone, state, lead_type, lead_source, assigned_rep_id, created_at, reactivation_id, reactivated_at)
  values (l, 'Sam Hot', 'Sam Hot', ph, st, 'mortgage_protection', 'google', 'a1186000-0000-4000-8000-00000000000a', now(), c, now());
  update public.reactivation_contacts set lead_id = l where id = c;
  return l;
end $$;
create function pg_temp.texts(k int) returns int language sql as $$
  select count(*)::int from public.sms_outbox where contact_id = ('a1186000-0000-4000-8000-0000000000c' || k)::uuid and purpose = 'rx_missed' $$;
create function pg_temp.c(k int) returns public.reactivation_contacts language sql as $$
  select * from public.reactivation_contacts where id = ('a1186000-0000-4000-8000-0000000000c' || k)::uuid $$;

select pg_temp.as_owner();
update public.sms_engine_settings set daily_cap = 1000, send_start = '00:00', send_end = '23:59:59';
-- TX: always open. AK: closed right now (a one-hour window on the other half of the Anchorage day).
insert into public.state_call_rules (state, tz, call_start, call_end) values ('TX', array['America/Chicago'], '00:00', '23:59:59')
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = null, sun_end = null;
insert into public.state_call_rules (state, tz, call_start, call_end)
select 'AK', array['America/Anchorage'], w, w + interval '1 hour'
  from (select case when extract(hour from now() at time zone 'America/Anchorage') < 12 then '15:00'::time else '03:00'::time end w) x
on conflict (state) do update set tz = excluded.tz, call_start = excluded.call_start, call_end = excluded.call_end, sun_start = '00:00', sun_end = '23:59:59';
update public.state_call_rules set sun_start = call_start, sun_end = call_end where state = 'AK';
insert into public.reactivation_lists (id, agent_id, name, price_cents_each, attest_text, attest_version, attested_at, status) values
  ('a1186000-0000-4000-8000-0000000000e1', 'a1186000-0000-4000-8000-00000000000a', 'Ana list', 100, 'ok to text', 'v1', now(), 'working');

select pg_temp.hot(1, 'TX', 2);
select pg_temp.hot(2, 'TX', 2, 'dnc');
select pg_temp.hot(3, 'AK', 2);
select pg_temp.hot(4, 'TX', 6);
select pg_temp.hot(5, 'TX', 1);
select pg_temp.hot(6, 'TX', 2);
select pg_temp.hot(7, 'TX', 2);
-- 6: the "hot, not called" booking link went a minute ago (Brayden's Dec 15 test). 7: the link is queued, not sent.
insert into public.sms_outbox (to_phone, state, agent_id, contact_id, priority, purpose, body, status, claimed_at, sent_at, dedupe) values
  ('+12145557106', 'TX', 'a1186000-0000-4000-8000-00000000000a', 'a1186000-0000-4000-8000-0000000000c6', 1, 'rx_link', 'link', 'sent',
   now() - interval '90 seconds', now() - interval '60 seconds', 'p1186:l6');
insert into public.sms_outbox (to_phone, state, agent_id, contact_id, priority, purpose, body, dedupe) values
  ('+12145557107', 'TX', 'a1186000-0000-4000-8000-00000000000a', 'a1186000-0000-4000-8000-0000000000c7', 1, 'rx_link', 'link', 'p1186:l7');

-- ── a. the wording ─────────────────────────────────────────────────────────────────────────────────────────────────
select is((select body from public.sms_templates where lead_type = 'mortgage_protection' and step = 'missed'),
  'Hey {first}, it''s Kinward Protection. Just tried calling about your mortgage protection quote. Is now a bad time? Reply with a better time or "call me" and we''ll call right back.',
  'a1 the mortgage protection wording, as Brayden wrote it');
select is((select count(*)::int from public.sms_templates where step = 'missed' and approved and body !~ '[“”’]'), 8, 'a2 one approved, plain-quote text per lead type (and "any")');

-- ── b. No answer in the window: one text now, follow-ups a day later ───────────────────────────────────────────────
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000a');
create temp table r1 as select public.reactivation_hot_no_answer('a1186000-0000-4000-8000-0000000000f1') j;
select pg_temp.as_owner();
select ok((select (j ->> 'texted')::boolean from r1), 'b1 it says it texted them');
select is((select j ->> 'first' from r1), 'Sam', 'b2 it gives the first name for the toast');
select is(pg_temp.texts(1), 1, 'b3 exactly one "missed you" text is queued');
select ok((select not_before <= now() from public.sms_outbox where contact_id = 'a1186000-0000-4000-8000-0000000000c1'), 'b4 it goes now (window open)');
select is((select body from public.sms_outbox where contact_id = 'a1186000-0000-4000-8000-0000000000c1'),
  'Hey Sam, it''s Kinward Protection. Just tried calling about your mortgage protection quote. Is now a bad time? Reply with a better time or "call me" and we''ll call right back.',
  'b5 the text, with their first name');
select is((pg_temp.c(1)).status, 'texting', 'b6 they are off Hot leads, back on the follow-up texts');
select ok((pg_temp.c(1)).txt_next_at between now() + interval '23 hours 59 minutes' and now() + interval '1 day 1 minute', 'b7 the next follow-up is a day after this text');
select is((select count(*)::int from public.reactivation_contacts where id = 'a1186000-0000-4000-8000-0000000000c1' and link_due_at is null and hot_called_at is null), 1,
  'b8 no booking link waiting');
select is((select label from public.inbound_events where lead_id = 'a1186000-0000-4000-8000-0000000000f1' and (detail ->> 'hot_no_answer')::boolean),
  'No answer. We texted them: "Is now a bad time?"', 'b9 the timeline says what happened');
-- the text campaign doesn't double-text while it's queued
select is((select count(*)::int from public.sms_outbox where contact_id = 'a1186000-0000-4000-8000-0000000000c1'), 1, 'b10 nothing else queued for them');

-- ── c. Undo before it sends ────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000a');
create temp table u1 as select public.reactivation_hot_no_answer_undo('a1186000-0000-4000-8000-0000000000f1') j;
select pg_temp.as_owner();
select ok(not (select (j ->> 'text_went')::boolean from u1), 'c1 the text had not gone');
select is((select status from public.sms_outbox where contact_id = 'a1186000-0000-4000-8000-0000000000c1'), 'cancelled', 'c2 the text is cancelled');
select is((pg_temp.c(1)).status, 'hot', 'c3 they are back in Hot leads');
select ok((pg_temp.c(1)).link_due_at > now() and (pg_temp.c(1)).txt_next_at is null, 'c4 as they were (link timer back, no follow-up scheduled)');
select ok((pg_temp.c(1)).hot_called_at is not null, 'c4b undo counts as called: no "hot, not called" booking link fires on them');
select is((select count(*)::int from public.inbound_events where lead_id = 'a1186000-0000-4000-8000-0000000000f1' and (detail ->> 'hot_no_answer')::boolean), 0,
  'c5 the "No answer" note is gone');

-- ── d. do not text: no text ────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000a');
create temp table r2 as select public.reactivation_hot_no_answer('a1186000-0000-4000-8000-0000000000f2') j;
select pg_temp.as_owner();
select ok(not (select (j ->> 'texted')::boolean from r2), 'd1 a do-not-text lead is not texted');
select is((select count(*)::int from public.sms_outbox where contact_id = 'a1186000-0000-4000-8000-0000000000c2'), 0, 'd2 nothing queued');
select is((pg_temp.c(2)).status, 'stop', 'd3 they leave Hot leads and the texts stay stopped');

-- ── e. after hours: queued for the next allowed time ───────────────────────────────────────────────────────────────
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000a');
create temp table r3 as select public.reactivation_hot_no_answer('a1186000-0000-4000-8000-0000000000f3') j;
select pg_temp.as_owner();
select ok((select (j ->> 'text_at')::timestamptz > now() from r3), 'e1 after hours: the toast gets a later send time');
select is((select not_before from public.sms_outbox where contact_id = 'a1186000-0000-4000-8000-0000000000c3'), (select (j ->> 'text_at')::timestamptz from r3),
  'e2 the text waits for that time');
select ok(public.sms_window_ok('AK', (select (j ->> 'text_at')::timestamptz from r3)), 'e3 that time is inside their texting window');
select is((pg_temp.c(3)).txt_next_at, (select (j ->> 'text_at')::timestamptz + interval '1 day' from r3), 'e4 the next follow-up is a day after it');
-- they reply before it goes: the queued "missed you" text is cancelled
select public.reactivation_text_reply('+12145557103', 'SMp1186e5', 'call me tomorrow', 'question', null, 'keyword', null, null);
select is((select status from public.sms_outbox where contact_id = 'a1186000-0000-4000-8000-0000000000c3' and purpose = 'rx_missed'), 'cancelled',
  'e5 a reply cancels the queued text');

-- ── f. after the last follow-up: the one text, no booking link ─────────────────────────────────────────────────────
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000a');
select public.reactivation_hot_no_answer('a1186000-0000-4000-8000-0000000000f4');
select pg_temp.as_owner();
select is((select count(*)::int from public.sms_outbox where contact_id = 'a1186000-0000-4000-8000-0000000000c4'), 1, 'f1 one text, no booking link on top');
select is((pg_temp.c(4)).status, 'no_answer', 'f2 the follow-up texts are done');

-- ── g. undo after it went; twice; someone else; too late ───────────────────────────────────────────────────────────
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000a');
select public.reactivation_hot_no_answer('a1186000-0000-4000-8000-0000000000f5');
select throws_ok($$select public.reactivation_hot_no_answer('a1186000-0000-4000-8000-0000000000f5')$$, '55000', null, 'g1 a second click is refused');
select pg_temp.as_owner();
update public.sms_outbox set status = 'sent', sent_at = now() where contact_id = 'a1186000-0000-4000-8000-0000000000c5';
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000b');
select throws_ok($$select public.reactivation_hot_no_answer_undo('a1186000-0000-4000-8000-0000000000f5')$$, '42501', null, 'g2 another agent can''t undo it');
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000a');
select ok((public.reactivation_hot_no_answer_undo('a1186000-0000-4000-8000-0000000000f5') ->> 'text_went')::boolean, 'g3 undo after the text went says so');
select pg_temp.as_owner();
select is((pg_temp.c(5)).status, 'hot', 'g4 still back in Hot leads');
update public.inbound_events set created_at = now() - interval '10 minutes' where lead_id = 'a1186000-0000-4000-8000-0000000000f4';
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000a');
select throws_ok($$select public.reactivation_hot_no_answer_undo('a1186000-0000-4000-8000-0000000000f4')$$, '55000', null, 'g5 too late to undo after 5 minutes');
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000b');
select throws_ok($$select public.reactivation_hot_no_answer('a1186000-0000-4000-8000-0000000000f5')$$, '42501', null, 'g6 another agent can''t mark it');
-- ── h. no double text with the booking link ────────────────────────────────────────────────────────────────────────
select pg_temp.as_user('a1186000-0000-4000-8000-00000000000a');
create temp table r6 as select public.reactivation_hot_no_answer('a1186000-0000-4000-8000-0000000000f6') j;
create temp table r7 as select public.reactivation_hot_no_answer('a1186000-0000-4000-8000-0000000000f7') j;
select pg_temp.as_owner();
select ok(not (select (j ->> 'texted')::boolean from r6), 'h1 the link went a minute ago: no second text');
select ok((select (j ->> 'recent_at') is not null from r6), 'h2 the toast gets when that text went');
select is(pg_temp.texts(6), 0, 'h3 nothing queued');
select is((pg_temp.c(6)).status, 'texting', 'h4 still off Hot leads and back on the follow-up texts');
select is((select status from public.sms_outbox where dedupe = 'p1186:l7'), 'cancelled', 'h5 a queued link is cancelled');
select is(pg_temp.texts(7), 1, 'h6 and the "missed you" text goes instead');
select is((select count(*)::int from public.sms_outbox where contact_id = 'a1186000-0000-4000-8000-0000000000c7' and status in ('queued', 'sending', 'sent')), 1,
  'h7 one text in all');

select pg_temp.as_owner();
select ok(not has_function_privilege('anon', 'public.reactivation_hot_no_answer_undo(uuid)', 'execute'), 'g7 anon can''t run undo');

select * from finish();
rollback;
