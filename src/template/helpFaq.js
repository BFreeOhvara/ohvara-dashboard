// Help: the short answers people look for (P1002, all of it rewritten in P1255). One list for the desktop Help window
// (TemplateFrame.jsx), the phone Help screen (m/AHelp.jsx), search on both (findIndex.js) and Athena (faqFor, packed by
// `npm run sync:athena`), so they always say the same thing.
//
// Each answer shows only to people who have the thing it's about: `when(c)`. Something new that a team has to be switched on
// for gets its own `when`, and `a` is written for that person: c.phone = the phone portal, whose buttons sit elsewhere.
// c: { phone, native (the phone app), leads (Fresh leads), serve (Servicing), serveOpen (Servicing can be bought),
//   known (we know their team), leader, house (leads our own team), member, news, sheets, athena ('all' | 'team' | null),
//   eterna (she has their agency's notes, P1229), ideas, saving, retention ('team' | 'own' | null), old (old-policy cards), pay (the Pay page, P1243), own (agents update themselves), way (licensed, on a team, no sale yet: P1300), packet (Eterna's onboarding is on their page: P1301), portal (recruit portal), alone (Submit a deal, with no team: P1288) } — useHelp1255.js reads them.
// `words`: what people type in search. `her`: Athena is told this one too. No React here: it runs under node --test.
export const HELP_GROUPS = [['day', 'Every day'], ['clients', 'Clients'], ['team', 'Your team'], ['recruit', 'Recruiting'], ['athena', 'Athena'], ['money', 'Billing'], ['account', 'Your account']]

const say = (...parts) => parts.filter(Boolean).join(' ')
const homeName = c => (c.phone ? 'Home' : 'Overview')
const hot = c => (c.leads ? 'Hot leads & live transfers' : 'Hot leads')

export const HELP = [
  // ── Every day ──
  { id: 'result', group: 'day', her: true, q: 'How do I tell you how a call went?', words: 'mark result outcome sold no show not interested follow up log call went appointment',
    a: c => say(`Open the lead in Leads and tap ${c.phone ? 'How did it go?' : 'Mark result'}. For an appointment, that opens once its time comes. After you talk to a lead from here, we ask you by ourselves.`,
      c.serve ? 'After a sale, our team takes over the policy.' : '') },
  { id: 'hot', group: 'day', her: true, q: 'What is a hot lead?', words: 'hot leads reply replied texted back waiting who to call first',
    a: c => `Someone who wants to talk now, like a person who texted back. They wait in Leads, under ${hot(c)}. Call them first.` },
  { id: 'live', group: 'day', her: true, when: c => c.leads, q: 'How do I turn live transfers on or off?', words: 'live transfers off on pause stop calls coming in break lunch duty',
    a: c => say(c.phone ? 'Use the Taking live transfers switch on Home.' : 'Tap the Live transfers button on the left side of the page.', 'While it’s off, callers are booked on your calendar instead.') },
  { id: 'import', group: 'day', q: 'How do I bring in my own leads?', words: 'import upload csv spreadsheet file list my own leads old aged leads',
    a: c => say(`Open Leads and tap ${c.phone ? 'Import' : 'Import leads'}. Upload a CSV file or paste from a sheet, and say what kind of leads they are.`,
      c.native ? 'A brand-new list is started on the Ohvara website.' : 'Set your licensed states in Settings first.') },
  { id: 'dialer', group: 'day', q: 'What is the Dialer + Text campaign?', words: 'dialer dialing power dialer auto dial text campaign texting sms outreach weekly',
    a: c => say('It works through your own list. You tap Start dialing and it calls two people at a time, and it can text them too. It’s in Leads, under Outreach.',
      c.native ? 'You start it on the Ohvara website.' : 'You see the price before you start, and you can cancel any time.') },
  { id: 'call', group: 'day', q: 'Why does my own phone ring when I tap Call?', words: 'call button rings my cell phone press 1 number they see caller id kinward',
    a: 'That’s us connecting you. Answer, press 1, and we ring the other person. They see your Kinward number, not your cell.' },
  { id: 'book', group: 'day', her: true, q: 'How do I book a call?', words: 'book a call schedule appointment set meeting calendar nobody to book empty list',
    a: c => say(c.phone ? 'Open Calendar, scroll down and tap Book a call.' : 'Tap Book a call, the phone icon on the left side of the page.',
      'Pick who, the day and the time. You can pick your clients and the leads you marked Follow up, so if someone’s missing, mark them Follow up first.',
      c.serve ? 'You can also book a service call for our team to make.' : '') },
  { id: 'hours', group: 'day', her: true, q: 'Can I change the hours I take calls?', words: 'booking hours availability working hours days off block a day schedule time',
    a: c => say(`Yes. Open Settings, then ${c.phone ? 'Calls and calendar, then ' : ''}Booking hours. We only book appointments inside those hours.`,
      c.leads ? 'Live transfers don’t follow them: they ring whenever live transfers are on.' : '') },
  { id: 'sheet', group: 'day', when: c => c.sheets, q: 'What is a call sheet?', words: 'call sheet intake form new call notes application fact finder health questions fill in',
    a: 'A page you fill in while you’re on the phone. It saves as you type and shows what the application still needs. Open Leads and tap New call. Everyone you’ve filled one in for is under Call sheets.' },
  { id: 'quick', group: 'day', when: c => c.sheets, q: 'What is Quick log?', words: 'quick log short call went nowhere wrong number reason for the call close rate',
    a: 'For a call that went nowhere. In Leads, tap Quick log, pick the reason for the call and how it ended, then Save. If it turns into more, tap Use the full sheet.' },
  { id: 'health', group: 'day', when: c => c.sheets, q: 'Who sees the health answers on a call sheet?', words: 'health answers private privacy medical who can see erase delete call sheet',
    a: 'You, or whoever takes over that lead. We erase them later by ourselves, and Delete health answers on the sheet does it right away. Never type a Social Security, license, bank or card number on a sheet.' },
  // P1300: somebody licensed who's on a team and hasn't sold yet has the way on top instead of that one card
  { id: 'way', group: 'day', her: true, when: c => c.way && !c.leader, q: 'What is “Your way to the first sale”?', words: 'way to the first sale steps whats next start new agent licensed contracts training first call stuck',
    a: c => `Everything between joining and your first sale, on ${homeName(c)}: your info, contracts, training, first call, first sale. The card on top says what’s next, or that your Team Leader has it. Tap I’m stuck and they hear it right away. It goes away by itself after your first sale.` },
  { id: 'carriers', group: 'day', her: true, when: c => c.way && !c.leader, q: 'Where are my contracts?', words: 'contracts contracting carriers carrier sign signature signed ready to sell approved appointed email spam social security bank details',
    a: c => `On ${homeName(c)}, under Your carriers, one line each. Ready to sell: you can sell it. Sign it: the carrier sent you an email, so sign it there and then tap I signed it. Can’t find that email? Check your spam folder, then tap I’m stuck. Your Social Security number and bank details only go on the carriers’ own pages, never in Ohvara.` },
  // P1301: what Eterna sent back, and the next door
  { id: 'fix', group: 'day', her: true, when: c => c.packet, q: 'Eterna needs something from me. What do I do?', words: 'eterna needs something from you fix fixed it correction sent back my form application what is wrong blurry voided check onboarding',
    a: c => `Eterna sent your form back. What they want is on top of ${homeName(c)}, in their own words. Change it on Eterna’s page, from the link in their email (look in spam too), then tap I fixed it. Only you and your leaders see it. It goes away once Eterna takes it.` },
  { id: 'left', group: 'day', her: true, when: c => c.packet && c.way && !c.leader, q: 'What does “Before orientation” mean?', words: 'before orientation before your first call ready for orientation ready for calls whats left missing what do i still need',
    a: 'It’s the next door on your way, and what you still need for it. Orientation comes first, then your first call. It turns green when nothing’s missing. Your Team Leader sees the same list, and is still the one who clears you for calls.' },
  { id: 'step', group: 'day', when: c => c.own && !c.leader && !c.way, q: 'What is the card at the top asking me?', words: 'next step quick question card exam test passed license licensing did you pass update my step',
    a: c => `Your next step, or one quick question about getting licensed. It’s on ${homeName(c)}, and a question is in the bell too. Tap an answer and your Team Leader sees it. Wrong tap? Tap Undo right away. No card means there’s nothing to do.` },

  // ── Clients ──
  { id: 'clients', group: 'clients', her: true, when: c => c.serve, q: 'Who works my clients?', words: 'who works clients servicing service policy retention our team',
    a: 'Our team does: the review call, the carrier and every change after. You see where each one stands under Clients.' },
  { id: 'sales', group: 'clients', her: true, when: c => !c.serve, q: 'Where are the people I sold?', words: 'sold clients my sales policies where did my client go servicing service',
    a: c => say(c.phone ? 'In Leads, under All leads, then Sold.' : 'In Leads, under All leads, in Sold.', 'You look after them yourself.',
      c.serveOpen ? 'With Servicing, our team does it for you.' : 'Servicing, where our team does it for you, is coming soon.') },
  { id: 'emails', group: 'clients', when: c => c.serve, q: 'How do I connect my carrier emails?', words: 'carrier emails forward forwarding gmail outlook missed payment lapse notices connect inbox',
    a: c => `Open Settings, then ${c.phone ? 'Calls and calendar, then ' : ''}Carrier emails. Add your carriers, follow the steps for Gmail or Outlook, then send a test. After that we catch missed payments for you. We only get the emails you forward, and we never ask for your email password.` },
  { id: 'deal', group: 'day', her: true, when: c => c.deals, q: 'How do I submit a deal?', words: 'submit deal sale sold post whatsapp discord leaderboard ap annual premium win approved waiting carrier',
    a: c => say(`Tap Submit a deal on ${homeName(c)} or Leads. Start typing the name and tap the right person, or just type somebody new. Add the AP, the carrier and the first draft date, then Submit.`,
      typeof c.deals === 'string' ? `It counts right away and we post it to ${c.deals} for you, without the client’s name.` : c.alone ? 'It’s with your sales right away, and under Your deals.' : 'It counts on your team’s leaderboard right away.') },
  { id: 'dealwait', group: 'day', her: true, when: c => c.deals, q: 'What if the carrier hasn’t approved it yet?', words: 'deal waiting approval approved carrier pending counts leaderboard change wrong take back delete undo deal',
    a: c => `Submit it and pick Waiting on the carrier. It sits under Waiting for approval on ${homeName(c)}, and counts nowhere until you tap It’s approved. To change a deal or take it back, tap Your deals.` },
  { id: 'submit', group: 'clients', when: c => c.serve, q: 'How do I submit a policy?', words: 'submit policy application app sale sold send in',
    a: c => c.deals ? `Submit the deal first, then tap Add the servicing details. Or tap Submit a policy ${c.phone ? 'on Account' : 'on Clients'}.` : `Mark the lead Sold and we ask for the policy. Or tap Submit a policy ${c.phone ? 'on Account' : 'on Clients'}.` },
  { id: 'saving', group: 'clients', when: c => c.saving && !c.leader, q: 'What does Needs saving mean?', words: 'needs saving policy pending declined missed payment lapsed lapse save retention eterna',
    a: c => say('The policy is pending, declined, missed a payment or lapsed. They’re on Clients. Call the client, then tap Fixed, Working on it or Can’t reach.', 'It leaves the list by itself once it’s fixed. If you can’t get to it, your Team Leader may offer it to a teammate.', c.serve ? 'Our team makes some of these calls for you.' : '') },
  { id: 'oldpolicy', group: 'clients', when: c => c.old, q: 'When can my client cancel their old policy?', words: 'old policy replace replacing replacement cancel dont cancel yet ok to cancel existing coverage',
    a: c => say('When the card on Clients says OK to cancel now. Until the new policy is issued and its first payment clears, it says don’t cancel, so they’re never left without cover.', !c.serve && c.old === 'call' && 'Say Yes to “Do they have an old policy to cancel?” when you submit the deal and the call goes on your calendar by itself, three working days after the first payment.', c.serve ? 'Then our team makes the call for you.' : 'Then call the old carrier with your client on the line and tap It’s cancelled.') },

  // ── Your team ──
  { id: 'team', group: 'team', her: true, when: c => c.known && !c.member && !c.leader, q: 'What is the team?', words: 'join team join our team coaching training contracted apply saint imperial',
    a: 'Agents on our team pay team prices and get live coaching from their Team Leader on calls. To join, open Billing, tap Apply on Join our team, then pick a time for a 15-minute call. Once you’re in, tap Join the team there. Or join from a Team Leader’s invite.' },
  { id: 'build', group: 'team', her: true, when: c => c.known && !c.member && !c.leader, q: 'How do I start my own team?', words: 'start build own team agency owner my agents',
    a: c => say(c.native ? 'You start one on the Ohvara website, in Billing.' : 'Open Billing and tap Start your team on Build your own team.', 'It’s a separate thing from joining ours: you run your own agents and pay a monthly team fee.') },
  { id: 'member', group: 'team', when: c => c.member && !c.leader, q: 'What’s on the Team page?', words: 'team page leaderboard rank wins teammates',
    a: c => say(c.phone ? 'Open Account, then Team.' : 'Open Team at the top.', 'It has your rank, the leaderboard, the team’s latest wins and who’s on a call now.') },
  { id: 'news', group: 'team', when: c => c.news && !c.leader, q: 'Where do I see team announcements and contests?', words: 'announcement announcements contest contests news prize standings competition past',
    a: c => `At the top of ${homeName(c)}, and in the bell. Tap Got it once you’ve read one. A contest stays there as one line until it ends, and your sales count by themselves. Older ones are under Past announcements.` },
  { id: 'agents', group: 'team', when: c => c.leader, q: 'Where do I see my agents?', words: 'agents list tracker roster off track watch on track my people who needs help getting licensed',
    a: c => say(c.phone ? 'Open Account, then Team, then Agents.' : 'Open Team, then Agents.',
      c.house ? 'It’s one list with two parts, Getting licensed and Licensed, and people move over by themselves. Off Track and Watch show who needs you first.' : '',
      `Tap anyone to open their page: sales, calls${c.house ? ', what they need next and notes' : ' and notes'}.`) },
  { id: 'steps', group: 'team', when: c => c.leader && c.house, q: 'How do I update someone’s exam or license?', words: 'exam passed failed license npn fingerprints contracting step move course percent tracker update undo',
    a: c => say('Open them from the Agents list. Under what they need next, tap Booked, Passed or Done. Wrong tap? Open Done and tap the arrow to undo it.',
      c.own ? 'Most of the time they’ve told us themselves already.' : '') },
  { id: 'quiet', group: 'team', when: c => c.leader && c.own, q: 'Who keeps everyone’s steps up to date?', words: 'gone quiet nudge not in anymore agents update themselves reminders daily message quiet stopped answering',
    a: 'They do. We ask each person one thing a day, and you get one message a day, only when there’s something new or someone still waits for you. Anyone who stops answering, or never opens their page, turns to Watch and shows in your bell under Gone quiet, where you can tap Nudge, Call or Not in anymore.' },
  // P1300: whose turn it is, and the answers every new person asks for
  { id: 'turns', group: 'team', her: true, when: c => c.leader && c.house && c.portal, q: 'How do I know when someone new needs me?', words: 'needs you my turn waiting for me stuck help form contracts start carrier said no new person who is waiting',
    a: c => `It’s in your bell and on top of Agents, under Needs you, as soon as it’s your turn: a form to fill in, contracts to start, someone who’s stuck, ${c.saving ? 'a carrier that said no, or something Eterna wants fixed' : 'or a carrier that said no'}. One line for each person, with the button that does it. You hear about each thing once. What’s still open the next day is in your one message a day.` },
  { id: 'ready', group: 'team', her: true, when: c => c.leader && c.house && c.portal && c.saving, q: 'When is someone ready for orientation or for calls?', words: 'ready for orientation ready for calls left for orientation left for calls whats missing clear for calls sign off who can start',
    a: 'Their line on Agents says what’s left, and Ready once nothing is. Orientation takes your upline form, Eterna’s OK, their contracts, the Academy exam and Dialpad. Calls take the orientation, roleplay, practice calls and the sign-off on top of that. It only tells you. You’re still the one who clears them for calls.' },
  { id: 'need', group: 'team', her: true, when: c => c.leader && c.house && c.portal, q: 'Where do I put our course link, Discord and training times?', words: 'course link course login discord whatsapp vtr group daily training time zoom practice calls headshot states settings what new people need',
    a: 'On the Team page, tap the gear, then What new people need. Each answer shows up on the step where someone needs it. Leave one empty and they get a button that asks you instead. Never type a password there, only who gives it to them.' },
  { id: 'add', group: 'team', when: c => c.leader, q: 'How do I add someone to my team?', words: 'add invite agent person recruit sign up link qr code join email text by hand licensed unlicensed not licensed',
    a: c => say('On the Team page, tap Add. Invite by email or text is for someone ready for their own Ohvara account. They tell us if they’re licensed, and get the right portal.',
      c.house ? 'My sign-up link has two. My link is for people you’ve met: one short form, and their own page opens right there. Team link is for anyone ready for their own account, and asks the same. Both put them on your Agents list. Add by hand is for typing them in yourself.'
        : 'Anyone licensed who signs up from your Sign-up link is on your team right away. If someone isn’t licensed yet, we help them get it and tell you.') },
  { id: 'listen', group: 'team', when: c => c.leader, q: 'How do I listen in on a call?', words: 'listen whisper join coach coaching live call barge monitor',
    a: 'On the Team page, tap the gear. Calls happening now show there with Listen, Whisper and Join. Listen joins you muted, and your agent sees that you’re listening.' },
  { id: 'post', group: 'team', when: c => c.leader && c.news, q: 'How do I post an announcement or start a contest?', words: 'announcement announcements contest contests post news prize competition most sales most ap picture everyone tell the team',
    a: c => `On ${homeName(c)}, tap New on the announcements line at the top. For a contest, pick Most sales or Most AP and the day it ends. It keeps score and ends by itself. Your whole team sees it, and you see how many have read it.` },
  { id: 'savingteam', group: 'team', when: c => c.leader && c.saving, q: 'What are policies that need saving?', words: 'needs saving policies pending declined missed payment lapsed lapse save retention at risk eterna',
    a: 'Policies your agents wrote that are pending, declined, missed a payment or lapsed. They’re one line at the top of the Agents list. The agent tries first. After a few days without a fix you pick: they keep trying, or a teammate licensed in that state takes it.' },
  { id: 'eternapeople', group: 'team', when: c => c.leader && c.saving, q: 'Who are the people from Eterna on my list?', words: 'eterna people came in more from eterna who are these follow them put on the list quiet gone from eterna everybody downline contracting not on the team leader invited them',
    a: 'Everyone under you in Eterna, with their contracts and policies. Nobody got a message about it, and they don’t count on your team. They’re under Licensed, below your own people, and Find looks at all of them. Tap one, then Put on the list, to see if they’re on track and when a policy needs saving. Somebody whose start in Eterna moved in the last 30 days goes on the list by themselves, with the leader who invited them in Eterna. Two leaders with that name? We ask you once. If they sign up with their Eterna email or license number, they get that same row.' },
  { id: 'submitted', group: 'team', when: c => c.leader && c.saving, q: 'What is Submitted in Eterna?', words: 'submitted eterna policies ap this month last month all time production different number leaderboard doesn’t match',
    a: 'Every policy Eterna has for your people, by the day it was sent in, whatever happened to it since. Tap By person to see whose they are. The Leaderboard is a different number: it counts deals from Ohvara and WhatsApp.' },
  { id: 'retention', group: 'team', when: c => c.leader && c.retention === 'team', q: 'How do I see who’s keeping their policies?', words: 'retention persistency persist chargeback chargebacks rcb lapse lapsed fell off falling off losing policies keeping saved goals carrier 30 day 3 month',
    a: 'On the Team page, tap Retention. It shows what’s about to fall off, what fell off this month and what got saved, with whoever needs help first at the top. Tap someone to see their policies. Under 10 policies you see how many there are, because a percent would mean nothing yet. Tap Goals to change your goals or turn one off.' },
  { id: 'myretention', group: 'team', when: c => !c.leader && c.retention === 'own', q: 'Where do I see how many of my policies stay on?', words: 'retention persistency persist chargeback rcb lapse lapsed fell off my policies stay active saved 30 day 3 month',
    a: 'Open Team and look under Your policies. It’s updated each morning: what’s about to fall off, what fell off, what you saved, and how many are still active after 30 days and 3 months. Only you and your Team Leaders see it.' },

  // ── Recruiting ──
  { id: 'recruitcalls', group: 'recruit', when: c => c.leader && c.house, q: 'How do recruiting calls work?', words: 'recruiting call interview applicant applied application accept claim request hours calendar',
    a: 'Someone applies and picks a 15-minute time. Every Team Leader is told, and the first to tap Accept has it. It’s on your Calendar and on the Team page under Recruiting. After the call, tap how it went. To change when people can book you, tap Your call hours under Recruiting.' },
  { id: 'questions', group: 'recruit', when: c => c.leader && c.house && c.news, q: 'What do I ask on a recruiting call?', words: 'questions to ask interview script recruiting call what to say answers edit list',
    a: 'Open the call and scroll down to Questions to ask. Type what they say and it saves by itself. Only Team Leaders see it. Edit list changes the questions for every Team Leader.' },
  { id: 'letin', group: 'recruit', when: c => c.leader && c.house, q: 'How do I bring in someone I said yes to?', words: 'let them in accept approve invite to the team joined hire recruit yes onboard',
    a: 'Open them on the Team page under Recruiting. If they already have an Ohvara account, tap Let them in and they say yes in Billing. If they don’t, move them to Joined and send the invite.' },
  { id: 'portal', group: 'recruit', her: true, when: c => c.leader && c.house && c.portal, q: 'What is a recruit’s portal?', words: 'recruit portal my path link send email again replace link file upload steps getting licensed page',
    a: 'A recruit’s own page: what’s next, one step at a time, from getting set up to taking calls. Anyone who signs up with your link or your invite gets it right away. For people from before, tap Send everybody their page on Agents, or send it from one person’s page. You can open it too, see where they are and add a file for them. When a step is yours, their page says you have it. Only they can sign or share. Someone who’s licensed has the same steps on top of their Overview.' },
  { id: 'makeagent', group: 'recruit', when: c => c.leader && c.house && c.portal, q: 'How do I turn a recruit into an agent?', words: 'make an agent recruit into agent account youre in link password finished onboarding ready calls',
    a: 'When all seven steps are done, tap Clear for calls on their page, and we ask you right away. Later works too: the button stays there. You see the cost first. They get an email that signs them in and asks them to pick a password.' },
  // P1278: "Are you licensed?" on Create account and the invites
  { id: 'wrongpick', group: 'recruit', her: true, when: c => c.leader && c.house && c.portal, q: 'What if someone said they’re licensed and they’re not?', words: 'picked wrong said licensed not licensed yet mistake move to recruit portal make a recruit already licensed unlicensed change',
    a: 'Open them from the Agents list and tap Not licensed yet. Their agent portal closes and the recruit portal opens, with the same sign-in. It works until they have leads, sales or a plan. The other way around, tap Already licensed: no course, straight to contracts.' },

  // ── Athena ──
  { id: 'athena', group: 'athena', when: c => c.athena === 'all', q: 'What can Athena do?', words: 'athena ai assistant owl chat bot help me ask',
    a: c => `Tap the owl ${c.phone ? 'at the bottom of the screen' : 'at the top right'}. Ask about your leads, clients or day, or tell her what to do, like add a note, remind you, book a call or mark a result. Anything that reaches someone else waits for your tap. She never takes payments or deletes anything.` },
  { id: 'athenaeterna', group: 'athena', when: c => c.athena === 'all' && c.eterna, q: 'Can I ask Athena about Eterna?', words: 'athena eterna question how does it work carrier form comp grid rate product level office academy',
    a: c => `Yes. Ask her how something at Eterna works, or what a product pays at ${c.leader ? 'any' : 'your'} level. If she has to check with Eterna first, the answer comes a little later in the same chat, and in the bell.` },
  { id: 'athenaundo', group: 'athena', when: c => c.athena === 'all', q: 'Can I undo what Athena did?', words: 'athena undo mistake wrong change back what she did activity',
    a: 'Yes, for most things. Tap Undo on the card in your chat with her, within a day. Everything she did is in your Activity. She writes texts and emails for you, but you’re the one who sends them.' },
  { id: 'athenateam', group: 'athena', when: c => c.athena === 'team', q: 'What can Athena do?', words: 'athena ai assistant owl chat bot tracker agents list recruit',
    a: 'She keeps your Agents list up to date. Tap her button and tell her what happened, like who passed or who moved their exam, or ask who needs help. She doesn’t text or call your people.' },
  { id: 'ideas', group: 'athena', when: c => c.ideas, q: 'How do I ask for something new in Ohvara?', words: 'idea ideas suggestion feature request wish something new build athena light bulb',
    a: 'Tell Athena what you wish Ohvara did. She says it back to you, and it’s sent when you tap That’s it. Tap the light bulb in her window to see your team’s ideas and which ones are being built.' },

  // ── Billing ──
  { id: 'pay', group: 'money', when: c => c.pay, q: 'When do my deals pay, and how much?', words: 'pay commission commissions get paid payday when how much estimate estimated money calendar slip advance reserve comp level',
    a: c => `Open Pay${c.phone ? ' on Account' : ' at the top'}. Each day has one number: what you submitted, first drafts, estimated pay, or what was paid. Tap a day for its policies. It needs your comp level and each deal’s product. If your team connects Eterna, both come in by themselves, and so do your payments. You can change your level or turn the payments off on Pay. Anything not paid yet is an estimate. Eterna and the carriers pay you, not Ohvara.` },
  { id: 'payno', group: 'money', when: c => c.pay, q: 'Why is there no number on one of my deals?', words: 'cant estimate no number question mark carrier pay commission missing wrong not checked yet comp grid',
    a: 'The numbers come from Eterna’s comp grid. A deal has none when we don’t know the product yet, when the grid doesn’t have it, or when Eterna has paid less than its own grid with that carrier. “Not checked yet” means real payments from that carrier haven’t confirmed it yet. Tap How this works on Pay to see each one.' },
  { id: 'payteam', group: 'money', when: c => c.pay && c.leader && c.house, q: 'How do I see what my agents make?', words: 'team pay agent agents comp level product submitted expected paid commission downline how much do they make see their pay',
    a: 'Open Pay and tap Team. You see each agent’s comp level, what they submitted, what’s expected and what was paid. Tap one for every deal and the math. Agents in Eterna without an Ohvara account are there too. Or tap See pay on somebody’s page in the Agents list. You don’t see another Team Leader’s pay, or anybody’s balance, reserve or what they owe.' },
  { id: 'paywho', group: 'money', when: c => c.pay, q: 'Who can see my pay?', words: 'who can see pay private privacy comp level leader team commission',
    a: c => `${c.leader ? 'Only you. Nobody on your team, and no other Team Leader.' : c.member ? 'You, your Team Leaders and Ohvara’s owner. They see your comp level, deals, products and payments, not your balance or reserve.' : 'Only you.'} If somebody at Ohvara opens your whole page to help you, they have to say why, and you see that on Pay, under How this works.` },
  { id: 'charged', group: 'money', her: true, q: 'When am I charged?', words: 'charged charge bill billing payment when pay cost price card weekly monthly failed',
    a: c => say('The Dialer + Text campaign is charged the day you start it, then every week on that day.',
      c.leads ? 'For Fresh leads, your first payment covers your first 4 days of leads. Your leads start once that payment reaches us, usually 2 to 3 business days later, and Billing shows the day. Then each night we charge one more day, so you’re always paid 4 days ahead and your leads never stop. If a payment fails, your leads keep running through the days already paid while you fix it.' : '',
      c.leads || c.serve ? 'Monthly products go on one bill, on the date Billing shows.' : '',
      'You only pay for what you turn on. Your products, card and charges are in Billing.') },
  { id: 'cancel', group: 'money', q: 'How do I cancel?', words: 'cancel pause stop subscription end quit refund dialer',
    a: c => (c.native ? 'You do that on the Ohvara website, or message Ohvara Support.' : say('The Dialer + Text campaign: open Leads, then Outreach, then Calls. Cancel is at the bottom.',
      c.leads || c.serve ? `${[c.leads && 'Fresh leads', c.serve && 'Servicing'].filter(Boolean).join(' and ')}: open Billing${c.phone ? ', tap Products, card and charges,' : ''} and go to the bottom.` : '')) },

  // ── Your account ──
  { id: 'person', group: 'account', her: true, q: 'How do I reach a person?', words: 'contact support human person talk to someone phone number message ohvara stuck',
    a: 'Open Messages. Ohvara Support is at the top.' },
  { id: 'notyet', group: 'account', her: true, when: c => !c.leader, q: 'What if I’m not licensed yet?', words: 'not licensed yet unlicensed no license picked wrong said licensed by mistake get my license course exam test',
    a: 'Settings has Not licensed yet in your first week, while you have no leads or sales. Tap it and we move you to the portal that helps you get your license, with the same sign-in. After that, ask your Team Leader or Ohvara Support.' },
  { id: 'password', group: 'account', q: 'How do I change my password?', words: 'password forgot reset change login sign in passcode',
    a: c => `Open Settings, then ${c.phone ? 'Privacy and security, then Password' : 'Profile, then Change password'}.` },
  { id: 'alerts', group: 'account', q: 'How do I change which alerts I get?', words: 'alerts notifications push too many turn off mute sound bell',
    a: 'Open Settings, then Notifications. The switches are for alerts on your phone and by email. Everything still shows in the bell.' },
  { id: 'app', group: 'account', when: c => !c.phone && !c.native, q: 'How do I get the phone app?', words: 'phone app iphone android download install mobile qr',
    a: 'Tap Get the phone app on the left side of the page and scan the code with your phone.' },
]

// This person's answers, in order: [{ id, group, q, a, words }].
export const helpFor = (c = {}) => HELP.filter(h => !h.when || h.when(c)).map(h => ({ id: h.id, group: h.group, q: h.q, a: typeof h.a === 'function' ? h.a(c) : h.a, words: h.words }))

// Search rows (findIndex.js, both sizes). A page or an action that fits as well goes first: they do it, Help explains it.
export const helpEntries = list => list.map(h => ({ id: `h-${h.id}`, kind: 'help', title: h.q, sub: 'Help', words: h.words, act: 'help', ask: h.id, boost: -0.12 }))

// What Athena is told, from her facts (athena_facts): the everyday ones, right for what this person has.
export const faqFor = f => {
  // athena_facts only names a team for a leader of our own one. f.portal: that team has the recruit portal (athena/core.js).
  const c = { known: true, leads: !!f?.products?.leads, serve: !!f?.products?.servicing, leader: !!f?.team, house: !!f?.team, portal: !!f?.portal, way: !!f?.way, packet: !!f?.packet, saving: !!f?.door, member: !!f?.on_team, deals: !!f?.deals, alone: !!f?.alone }
  const mine = new Set(HELP.filter(h => h.her).map(h => h.id))
  return helpFor(c).filter(h => mine.has(h.id)).map(h => [h.q, h.a])
}
