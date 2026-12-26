-- Undo of 386 (P1257): the two accounts it changed, back to 'infinity' (the account list stops loading again).
update auth.users set banned_until = 'infinity'
 where id in ('4e17f063-fb15-4183-a3e7-01afaa96ff58', '8059facc-eabf-4195-b6c9-aa1b94732e00') and banned_until = '2999-12-31 00:00:00+00';
