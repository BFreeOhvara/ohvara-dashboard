-- Aged-lead texts match the Twilio A2P registration (Brayden, Dec 2 2026): no agent names. Campaign texts name
-- Kinward Protection inside the sentence; booked / hot-lead texts say "a licensed agent with Kinward Protection".
-- Data only; approved stays false (texting switches are still off). {agent} is no longer used by any template.
update public.sms_templates t set body = v.body
from (values
  ('mortgage_protection', 'd0',  'Hi {first}, this is Kinward Protection. A while back you were looking into mortgage protection for your home. Is that still something you''d like to look at? Reply STOP to opt out.'),
  ('mortgage_protection', 'd1',  'Hi {first}, Kinward Protection again. Would you like a quick call from a licensed agent about protecting your mortgage? Just reply yes or a good time.'),
  ('mortgage_protection', 'd3',  'Hi {first}, it''s Kinward Protection. Mortgage protection can pay off your home if something happens to you, and seeing your price only takes a few minutes. Want a quick call?'),
  ('mortgage_protection', 'd7',  'Hi {first}, Kinward Protection here. We''re still happy to help with mortgage protection whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('mortgage_protection', 'd14', 'Hi {first}, checking in one more time from Kinward Protection. Do you still want a quote on mortgage protection? A simple yes or no is fine.'),
  ('mortgage_protection', 'd21', 'Hi {first}, this is Kinward Protection with our last text about mortgage protection. If you ever want to talk it over, just reply here. Take care.'),
  ('any', 'link',        'Thanks {first}! A licensed agent with Kinward Protection can''t call right this minute. Pick a time that suits you here: {link}'),
  ('any', 'retext',      'Hi {first}, a licensed agent with Kinward Protection tried to reach you about your quote. Pick a time that works better here: {link}'),
  ('any', 'checkin',     'Hi {first}, this is Kinward Protection checking in like you asked. Is now a better time to look at mortgage protection? Reply STOP to opt out.'),
  ('any', 'booked',      'You''re set, {first}. A licensed agent with Kinward Protection will call you {day} at {time} ({zone}). Need a different time? {link}'),
  ('any', 'remind_day',  'Hi {first}, a reminder: a licensed agent with Kinward Protection calls you tomorrow at {time} ({zone}). Need a different time? {link}'),
  ('any', 'remind_hour', 'A licensed agent with Kinward Protection calls you in about an hour, at {time} ({zone}). Need a different time? {link}')
) as v(lead_type, step, body)
where t.lead_type = v.lead_type and t.step = v.step;
