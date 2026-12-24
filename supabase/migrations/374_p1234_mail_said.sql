-- P1234: a leader's screen said "Sent" for a page whose email never went out (sent_at fell back to when the link was made).
-- One more word in the answer: mailed. Nothing else changes; create or replace keeps who may run it.
create or replace function public.team_paths_json(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(w.person_id, jsonb_build_object('course', w.course, 'said', team_path_said(w.said, p), 'agreed_at', w.agreed_at, 'info', case when w.agreed_at is not null then w.info end,
      'path_link', jsonb_build_object('sent_at', coalesce(w.sent_at, w.made_at), 'mailed', w.sent_at is not null, 'opened_at', w.opened_at, 'email', w.email, 'token', case when w.expires_at > now() then w.token end, 'reminders', w.reminders),
      'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'at', f.at) order by f.at desc) from team_path_files f where f.person_id = w.person_id and f.ready), '[]'::jsonb))), '{}'::jsonb)
    from team_path w join team_people p on p.id = w.person_id where w.team_id = p_team
$$;
