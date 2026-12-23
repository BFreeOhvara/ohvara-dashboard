-- 368_p1233_saint_imperial_on — the Tracker's own notifications (366) for Saint Imperial too (Brayden, Dec 23: "Yes, turn it on").
-- Athena stops asking in their chat; the open questions move to the bell by themselves. Off again: set it to false.
update public.team_ai set cfg = cfg || '{"tracker_notes": true}'::jsonb
 where team_id = (select id from public.agent_teams where name = 'Saint Imperial' and id = 'e1e4d9ad-856c-44db-861f-f107a68ea0c9');
