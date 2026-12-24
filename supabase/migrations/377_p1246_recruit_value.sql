-- P1246: a fifth role, 'recruit' = someone who isn't licensed yet. Alone in this file: a new enum value can't be used in the
-- transaction that adds it. Nobody has it until 378 and a leader sends a portal.
alter type public.user_role add value if not exists 'recruit';
