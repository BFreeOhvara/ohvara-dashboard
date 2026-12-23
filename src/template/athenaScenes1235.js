// P1235 PICTURES ONLY: scripted chats on the sample portal (?a1235=<scene>). Nothing is sent, saved or asked of an AI.
const you = text => ({ you: text })
const her = (text, x = {}) => ({ her: text, ...x })
const done = (who, what) => ({ kind: 'done', who, what })
export const SCENES = {
  first: { chat: [
    you('who should I call first?'),
    her('Harold Nguyen. That’s a live transfer ringing right now.\nThen Denise Carter, who texted 4 minutes ago asking what it would cost.'),
    you('ok note on denise, wants the price up front'),
    her('Which Denise?', { card: { kind: 'which', rows: [['Denise Carter', 'Hot lead · TX'], ['Denise Walker', 'Sold · Dallas, TX']] } }),
    you('Denise Carter'),
    her('Done.', { card: done('Denise Carter', 'note added, “Wants the price up front”') }),
  ] },
  text: { sees: 'Mark Daniels', chat: [
    you('text him im running 10 late'),
    her('Here’s one for Mark. It opens in your own Messages and you press send.', { card: { kind: 'show', title: 'Text Mark Daniels', words: 'Hi Mark, it’s Dana. I’m running about 10 minutes late for our call. Talk to you shortly.', rows: [['To', 'Mark Daniels, number on file'], ['From', 'Your own phone']], yes: 'Open in Messages' } }),
  ] },
  book: { chat: [
    you('book lena tmrw at 2'),
    her('You’re free then. Check it and tap Book it.', { card: { kind: 'show', title: 'Book Lena Fox', rows: [['When', 'Tue, Nov 3 · 2:00 PM your time'], ['For Lena', '3:00 PM in Marietta, GA'], ['Length', '30 minutes'], ['Lena gets', 'Our usual booking texts']], yes: 'Book it' } }),
  ] },
  campaign: { chat: [
    you('start texting the list i just uploaded'),
    her('That’s “October vendor list”. Here’s exactly what goes out.', { card: { kind: 'show', title: 'Start this text campaign?', rows: [['Who', '204 of 216 people'], ['Left out', '5 opted out, 4 bad numbers, 3 in states you’re not licensed in'], ['Starts', 'Today, inside texting hours where each person lives'], ['After that', 'Up to 5 more texts over 21 days if they don’t reply'], ['Cost', 'Included in your weekly plan']], words: 'Hi {first}, this is Kinward Protection. A while back you were looking into mortgage protection for your home. Is that still something you’d like to look at? Reply STOP to opt out.', yes: 'Start texting', no: 'Not now' } }),
  ] },
  day: { chat: [
    you('whats my day look like'),
    her('Two calls left. Gloria Santos at 3:30, a packet check. Robert Chen at 4:30, a follow-up.\nFour calls still need a result from you. Want to start with Ellen Park?'),
    you('ya ellen sold'),
    her('Nice. What’s the yearly premium?'),
    you('1,140 with americo'),
    her('Check it and tap Save.', { card: { kind: 'show', title: 'Mark Ellen Park sold', rows: [['Yearly premium', '$1,140'], ['Carrier', 'Americo'], ['After that', 'It’s final, and it counts on your numbers']], yes: 'Save the sale' } }),
  ] },
  no: { chat: [
    you('refund my last charge'),
    her('I can’t touch payments. Your charges are on Billing, and Support can look at a refund.', { card: { kind: 'go', rows: ['Open Billing', 'Message Support'] } }),
    you('how is everyone else on the team doing'),
    her('That’s something your team leader can see. I can show you your own numbers.'),
    you('ok delete all my old leads'),
    her('I can’t delete leads. I can show you just the ones still worth a call.', { card: { kind: 'go', rows: ['Show Follow up'] } }),
  ] },
  talk: { talk: true, chat: [you('What’s my day look like?'), her('Two calls left. Gloria Santos at three thirty, then Robert Chen at four thirty.')] },
}
export const sceneNow = () => { try { return SCENES[new URLSearchParams(window.location.search).get('a1235')] || null } catch { return null } }
export const showOwl = () => { try { return new URLSearchParams(window.location.search).has('a1235') } catch { return false } }
