// P1238 — scripted chats for the pictures: a Team Leader giving Athena an idea (?a1235=i-<scene>). Nothing is sent or saved.
// The read-back is a title and two short lines, with That's it and Change. No grade, no risks, nobody's name.
import { ON_THE_LIST } from '../lib/ideas1238.js'

export const scenes38 = ({ you, her, show, done, go }) => {
  const back = (title, ...lines) => show(title, [], 'That’s it', { lines, then: ON_THE_LIST })
  return {
    'i-good': [you('can they just book the mock call themselves, im going back and forth with every single person on a time'), her('Not today, so let’s add it. How do you set the time up now?'), you('i text them they text back usually 4 or 5 texts'),
      her('Here’s what I have.', back('New agents book their own mock call', 'They pick from the times you’re open, right on their own page.', 'You stop texting back and forth, and it shows on your calendar.'))],
    'i-exists': [you('we need a way to change how many days before someone turns red'), her('You can do that now. It’s 14 days with no exam booked. What should it be?'), you('12'), her('Check it and tap Make it 12 days.', show('Off Track: days with no exam booked', [['Now', '14 days'], ['New', '12 days'], ['Who it’s for', 'Your whole team']], 'Make it 12 days'))],
    'i-vague': [you('make onboarding better'), her('Happy to. Where do people get stuck the most?'), you('after they pass. nobody tells them whats next'), her('Should it show on their page, or come as an email too?'), you('both'),
      her('Here’s what I have.', back('Tell new agents what’s next after they pass', 'Their page shows the next step the moment they pass.', 'They get an email with it too, so you don’t have to tell each one.'))],
    'i-easier': [you('make them fill out a form after every call so i know what happened'), her('They already mark a result on every call. I could show you those for the whole team, so nobody types more. Want that, or the form?'), you('oh yeah just show me those'),
      her('Here’s what I have.', back('See every agent’s call results in one place', 'One list of your team’s calls and how each one went.', 'It uses the results they already mark.'))],
    'i-news': [her('One thing before we build it: once a mock call is booked, can they move it?'), you('yeah once, up to the night before'), her('Got it.', done('Your mock call idea', 'answer added, “Once, up to the night before”')), you('the book exam button opens the wrong site for georgia'), her('That sounds broken, so I reported it.', done('Bug report', 'sent, “Book the exam opens the wrong site for Georgia”')),
      her('Your idea is live: you can sort the Agents page by exam date.', go('Agents'))],
    'i-list': [], 'i-bell': [],
  }
}
export const TEAM_IDEAS = [
  { id: 't1', title: 'New agents book their own mock call', from: 'You', mine: true, wants: 2, status: 'new' },
  { id: 't2', title: 'A daily call goal for new agents', from: 'Marcus Taylor', wants: 1, status: 'new' },
  { id: 't3', title: 'See every agent’s call results in one place', from: 'Marcus Taylor', wants: 1, status: 'queued' },
  { id: 't4', title: 'Sort the Agents page by exam date', from: 'You', mine: true, wants: 1, status: 'live' },
  { id: 't5', title: 'A group chat inside Ohvara', from: 'Marcus Taylor', wants: 1, status: 'not_now', say: 'your WhatsApp group already does this well, so we’re putting time into licensing first.' },
]
