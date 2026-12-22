# ohvara-bot — Saint Imperial deal bot (P1188)

Agents post deals in the Saint Imperial WhatsApp group as they always do. This bot:

1. **Reads** the group (its own phone number; it never posts, reacts or shows "online" in WhatsApp).
2. **Reads** each deal with Claude (Haiku 5.5; `ANTHROPIC_API_KEY`), with simple rules as the backup: AP, carrier and
   draft date only. Only **approved** deals count: a post saying underwriting / UW / pending / "if approved" / submitted
   is ignored completely. A dollar amount is the AP unless the post says mo / monthly / a month (then × 12); a list of
   monthly premiums with a Total line = total × 12. Draft date = a date in the post ("1/3") or IMM (the post day). An
   approved deal with no date and no IMM goes to #🤴-leaders-chat with buttons (Drafts IMM / Set draft date / Don't
   count) and isn't counted until a Leader picks. Chatter and posts that aren't deals are never stored.
   **The post's words (P1227)**: a post read as a deal is kept word for word for 60 days in `team_win_posts` (only the
   bot can read it), so an alert can QUOTE it in #🤴-leaders-chat while it's open, and the bot can read it again when it
   learns a word. They're deleted with the post, and never put in #🎉-wins, bot state or logs.
   **Carriers (P1222)** are read like a person would (Balt / Baltyyy = Baltimore Life; list + shorthand + typos in
   `src/carriers.js`, the AI for the rest, never a guess: the word must be in the post). One it can't read still counts;
   #🤴-leaders-chat gets "Needs a carrier" (pick / type / leave blank, and Change carrier after), the #wins card is
   edited in place, and the agent's word is remembered (bot state `carrier_aliases`). No date and no carrier = one
   message. InstaBrain and Fidelity Life are one carrier, `Fidelity Life (InstaBrain)` (insta🧠, 🧠 next to an amount,
   insta WL…); F&G is another one, and "Fidelity" alone is always asked. A learned word is tried on every deal still missing a carrier, and the alerts it answers close themselves.
3. **Ohvara**: each deal becomes a team win on the Team page (matched to the agent by their verified cell; leaders link
   any other WhatsApp name once). A portal Sold for the same AP within 24 h counts once.
4. **Discord**: posts `🎉 Roos S. · Mutual of Omaha · $1,440 AP · drafts Jan 3` to #🎉-wins. **Leaderboard (P1199)**:
   posted to #🏆-leaderboard at **9:00 PM Central**: daily (today's deals; skipped on a day with none), weekly on Sunday
   (Mon–Sun, top 10, change on last week), monthly on the last day (top 10, top closer). Embeds in brand colours with
   the logo. A number with no name shows as "Unnamed (•••-1234)". The time lives in one place: `REPORTS` in
   `src/schedule.js` (or `BOARD_TIME=21:00` in env). Leaders: `/leaderboard day|week|month` (only you see it; `post:True`
   puts it in the channel).
5. **Discord `/role` and `/leader`**: Leaders can set anyone's role (Agent, New Agent, Unlicensed, Leader) and give or
   take Leader. Logged to #🤴-leaders-chat.
6. **Names (P1192)**: an agent messages the bot ("My name is John Smith"; share link
   https://wa.me/17755999847?text=My%20name%20is%20). The name is saved against the number WhatsApp says sent it, once,
   and the bot replies "Got it, John Smith ✅". After that it's locked ("Your name is already set as … Ask a leader to
   change it."). Leaders change it with Discord `/name` (or Set name on the Team page) and see who has none with
   `/names`. Past #wins posts re-word themselves. The bot only replies in a chat the agent started (never first, never
   in the group): at most 3 replies per chat per hour, the "send your name" ask once per 6 h, 20 a minute overall, and
   it stays quiet in a chat where someone answered from the bot phone in the last 12 h. Counts on /health `name_chats`.
7. **Unnamed numbers (P1199)**: a deal from a number with no name (and not an Ohvara agent) posts once in
   #🤴-leaders-chat: "New deal from an unnamed number (•••) •••-1234 — $AP Carrier. Who is this?" with an **Add name**
   button (Leaders / admins only) → First + Last name → saved like the /name page (locked; past posts re-word). If they
   get named another way the alert updates itself. The 9 PM run lists numbers still without a name. `/names` is the
   leaders' roster: name, last 4, deals this month, named by self or by which leader.
8. **Logo (P1199)**: every post goes out as "Saint Imperial" with the logo hosted at
   https://saintimperialgroup.com/brand/sig-avatar.png. On start the bot sets its own avatar and the three webhooks'
   name + picture once (version `BRAND_VERSION` in `src/leaders.js`; bump it to send a new logo) and re-posts the #wins
   posts already on Discord once (a webhook post's picture can't change after it's sent).
9. **Leader resources (P1226)**: #📎-leader-resources, read-only, seen by Leaders and Admin only. One text per message + a
   pinned index. The words live in bot state `p1226_resources` (first copy: `assets/leader-resources.json`). Leaders change
   one with `/resource` in leaders-chat; to add one, add it to `posts` in the state and it goes up within 2 minutes.

**Edits (P1227)**: WhatsApp sends edits sealed; `src/edits.js` opens them with the first message's secret (kept 2 days in
`edit-keys.json` next to the login). An edit updates AP, carrier, draft date, the #wins card and the boards; the deal stays
on the day it was POSTED. One it can't open is reported in #🤴-leaders-chat. A deleted WhatsApp post removes the deal; a
leader deleting a win on the Team page takes it off Discord within a minute.
**Boards correct themselves (P1227)**: every minute the bot compares one fingerprint per Central day (`team_board_days`) and
edits any daily / weekly / monthly board already posted that covers a changed day (62 days back). No new post, no ping.
**One-time jobs** (bot state, `go: true`): `p1227_fix` re-reads given posts; `p1227_history` asks the phone for older messages
and lists where saved deals differ from WhatsApp (it changes no deal).

 If WhatsApp logs the bot out, #🤴-leaders-chat and Ohvara admins get an alert.

## Run locally

```
npm install
npm test                       # parser, leaderboard, roles, Discord flow (no network)
npm run try -- samples.txt     # see how real posts parse (posts separated by a line of ---)
```

## Set up (Brayden)

1. **Bot phone**: a cheap prepaid SIM in any phone, with WhatsApp installed on that number. Add it to the Saint Imperial
   group. Not your number or Nate's (an unofficial WhatsApp client can get its number banned; only the bot's number
   is at risk).
2. **Host**: any always-on Node 20+ box with a persistent disk for `WA_AUTH_DIR` (the Dockerfile uses `/data`).
3. **Discord webhooks**: Server Settings → Integrations → Webhooks → New Webhook for #🎉-wins, #🏆-leaderboard and
   #🤴-leaders-chat. Paste each URL into the host's env (see `.env.example`).
4. **Discord bot** (for /role, /leader): discord.com/developers → New Application → Bot → Reset Token (paste into
   `DISCORD_BOT_TOKEN`). OAuth2 → URL Generator: scopes `bot` + `applications.commands`, permission **Manage Roles**
   only → open the link and add it to the server. Then Server Settings → Roles: drag the bot's role **just above
   Leader**. Paste the server id into `DISCORD_GUILD_ID` (right-click the server → Copy Server ID, Developer Mode on).
5. **Log WhatsApp in**: open `https://<host>/qr?key=<QR_KEY>` and scan it from the bot phone (WhatsApp → Settings →
   Linked devices → Link a device). `/health` should then say `"whatsapp":"open"` and the group name.

## If WhatsApp logs out

You get an alert in #🤴-leaders-chat and in Ohvara. Open `/qr?key=<QR_KEY>` again and scan from the bot phone. Deals
posted while it was logged out are not read (WhatsApp doesn't send them to a new login); add those as Sold in the portal.

## Health

`GET /health` → `{ ok, whatsapp, group, last_message_at, last_deal_at, last_sweep_at, reports, brand, errors, last_error }`
(503 when WhatsApp isn't open or the leaderboard hasn't refreshed in 10 minutes). Point an uptime monitor at it.
