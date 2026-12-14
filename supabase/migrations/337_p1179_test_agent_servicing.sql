-- P1179 — one data fix: Test Agent's has_servicing was only the column default (187: true), never turned on by
-- anyone. The portal now reads Servicing for a comped account as "an admin turned it on", so set it off; Admin ›
-- Agents › Test Agent › Servicing turns it back on. Avery Demo (the App Review login) keeps it on.
update public.profiles set has_servicing = false
 where id = '3f2b2df7-40b1-4921-80e2-09981c819642' and billing_exempt and has_servicing;
