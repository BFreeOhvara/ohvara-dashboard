# ohvara-bot — Saint Imperial deal bot (P1188)

Agents post deals in the Saint Imperial WhatsApp group as they always do. This bot:

1. **Reads** the group (its own phone number; it never posts, reacts or shows "online" in WhatsApp).
2. **Reads** each deal with Claude (Haiku 5.5; `ANTHROPIC_API_KEY`), with simple rules as the backup: AP, carrier and
   draft date only. Only **approved** deals count: a post saying underwriting / UW / pending / "if approved" / submitted
   is ignored completely. A dollar amount is the AP unless the post says mo / monthly / a month (then × 12); a list of
   monthly premiums with a Total line = total × 12. Draft date = a date in the post ("1/3") or IMM (the post day). An
   approved deal with no date and no IMM goes to #🤴-leaders-chat with buttons (Drafts IMM / Set draft date / Don't
   count) and isn't counted until a Leader picks. Client names and notes are never stored or forwarded.
3. **Ohvara**: each deal becomes a team win on the Team page (matched to the agent by their verified cell; leaders link
   any other WhatsApp name once). A portal Sold for the same AP within 24 h counts once.
4. **Discord**: posts `🎉 Roos S. · Mutual of Omaha · $1,440 AP · drafts Jan 3` to #🎉-wins and keeps one
   #🏆-leaderboard message (today / this week / this month, top 10 by AP) edited in place.
5. **Discord `/role` and `/leader`**: Leaders can set anyone's role (Agent, New Agent, Unlicensed, Leader) and give or
   take Leader. Logged to #🤴-leaders-chat.
6. **Names (P1192)**: an agent messages the bot ("My name is John Smith"; share link
   https://wa.me/17755999847?text=My%20name%20is%20). The name is saved against the number WhatsApp says sent it, once,
   and the bot replies "Got it, John Smith ✅". After that it's locked ("Your name is already set as … Ask a leader to
   change it."). Leaders change it with Discord `/name` (or Set name on the Team page) and see who has none with
   `/names`. Past #wins posts re-word themselves. The bot only replies in a chat the agent started (never first, never
   in the group): at most 3 replies per chat per hour, the "send your name" ask once per 6 h, 20 a minute overall, and
   it stays quiet in a chat where someone answered from the bot phone in the last 12 h. Counts on /health `name_chats`.

Edits in WhatsApp edit the Discord post; a deleted WhatsApp post deletes it; a leader deleting a win on the Team page
takes it off Discord within a minute. If WhatsApp logs the bot out, #🤴-leaders-chat and Ohvara admins get an alert.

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
6. The first leaderboard message is posted on start; its link goes to #🤴-leaders-chat. **Pin it** in #🏆-leaderboard
   once (the bot edits that same message from then on).

## If WhatsApp logs out

You get an alert in #🤴-leaders-chat and in Ohvara. Open `/qr?key=<QR_KEY>` again and scan from the bot phone. Deals
posted while it was logged out are not read (WhatsApp doesn't send them to a new login); add those as Sold in the portal.

## Health

`GET /health` → `{ ok, whatsapp, group, last_message_at, last_deal_at, last_board_at, errors, last_error }`
(503 when WhatsApp isn't open or the leaderboard hasn't refreshed in 10 minutes). Point an uptime monitor at it.
