// P1265: "any dates for Marcus" is about Marcus, never about somebody called Yates. Every name here is made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mentions, whoMeant } from './lib/athenaWho1224.js'
import { isPlain, plainWords } from './lib/plainWords1265.js'

const people = l => l.split(';').map((name, i) => ({ id: `x${i}`, name, step: 'studying', step_at: '2026-12-01T00:00:00Z' }))
// each of these is one letter or one sound away from words leaders type all day
const TEAM = people('Curtis Yates;Marcus Bell;Kell Cass;Tate Moor;Jon Dunn;Annie Lay;Ray Statem;Sal Corl;Owen Tess;Reid Noe;Zyrie Banks;Lena Pryor;Vic Lang;Coy Tome;Dana Whitt;Faye Hopp;Theo Thann;Gia Weck;Pia Lyst;Nell Cawl')
const LEADERS = [{ id: 'L1', name: 'Rhonda Vale' }]
const said = (t, l = TEAM) => mentions(t, l, LEADERS).list.flatMap(m => m.who.map(p => p.name))
const mean = (text, name, word, l = TEAM) => { const w = whoMeant({ text, people: l, leaders: LEADERS, history: [], asks: [] }, name, word); return w.p?.name || 'ASK' }

test('the words from the report are not a person', () => {
  for (const w of ['dates', 'rates', 'gates']) assert.deepEqual(said(w), [], w)
  assert.deepEqual(said('any dates for Marcus'), ['Marcus Bell'])
  assert.deepEqual(said('no dates near her'), [])
})
test('everyday leader sentences bring up nobody who wasn’t named', () => {
  const none = ['any exam dates this week', 'what are the rates in both states', 'how many sales did we get today', 'she made 40 calls and closed two', 'class starts monday at 9', 'which states is she licensed in',
    'the test dates are all taken', 'move the dates to friday', 'he read the script twice', 'she is almost done', 'don’t call her yet', 'she didn’t finish the class', 'any more news on the license', 'more than half the team passed',
    'can you list who is late', 'what’s the latest on the state exam', 'send me the call list', 'they hope to test next week', 'she took the long way home', 'who is ready to sell', 'he needs a new date for his prints',
    'our close rate is down', 'how long does the state take', 'the carrier wants one more form', 'is anyone stuck on the course', 'they had a bad week', 'tell them the time changed', 'who has not paid for the class', 'those leads came in late', 'she lost her pass card',
    'any calls or sales from last night', 'the bill for the class came', 'he can’t make the call', 'put them in the next class']
  assert.ok(none.length >= 30)
  for (const t of none) assert.deepEqual(said(t), [], t)
  for (const [t, who] of [['any more dates for curtis', 'Curtis Yates'], ['zyrie needs new test dates', 'Zyrie Banks'], ['marcus had 3 sales and 60 calls', 'Marcus Bell'], ['how are the rates looking for lena', 'Lena Pryor'], ['did theo pass his class', 'Theo Thann']]) assert.deepEqual(said(t), [who], t)
})
test('a real typo of a name still finds the person', () => {
  for (const [t, who] of [['yatez passed', 'Curtis Yates'], ['zyrei booked', 'Zyrie Banks'], ['curtiss is done', 'Curtis Yates'], ['markus passed', 'Marcus Bell'], ['yates passed', 'Curtis Yates'], ['yatess prints are done', 'Curtis Yates']]) assert.deepEqual(said(t), [who], t)
  assert.equal(mean('yatez passed', 'Curtis Yates', 'yatez'), 'Curtis Yates'); assert.equal(mean('zyrei booked', 'Zyrie Banks', 'zyrei'), 'Zyrie Banks')
})
test('someone whose name is a word is found when it’s spelled that way', () => {
  const l = people('Grace Hill;Will Price;May Long;Chase Young;Don Page')
  for (const [t, who] of [['grace passed', 'Grace Hill'], ['chase passed', 'Chase Young'], ['price passed', 'Will Price'], ['long booked', 'May Long'], ['don passed', 'Don Page'], ['graces prints are done', 'Grace Hill']]) assert.deepEqual(said(t, l), [who], t)
  assert.deepEqual(said('the prices went up and she chased him', l), []); assert.deepEqual(said('don’t text her', l), [], '“don’t” is not Don')
  assert.equal(mean('grace passed', 'Grace Hill', 'grace', l), 'Grace Hill'); assert.equal(mean('chase passed', 'Chase Young', 'chase', l), 'Chase Young'); assert.equal(mean('will price passed', 'Will Price', 'will price', l), 'Will Price')
  assert.equal(mean('will passed', 'Will Price', 'will', l), 'ASK', 'the same as before: “will” alone is too common')
})
test('a change is never saved on a person when the only “name” is an ordinary word', () => {
  assert.equal(mean('move the dates to friday', 'Curtis Yates', 'dates'), 'ASK')
  assert.equal(mean('read passed', 'Reid Noe', 'read'), 'ASK'); assert.equal(mean('reid passed', 'Reid Noe', 'reid'), 'Reid Noe')
  const two = people('Cale Reed;Marcus Reed'); assert.equal(mean('call reed about friday', 'Cale Reed', 'call reed', two), 'ASK'); assert.equal(said('call reed about friday', two).length, 2)
})
test('the list: ordinary words and their endings, no names', () => {
  for (const w of ['dates', 'dated', 'dating', 'classes', 'passed', 'planning', 'carries', 'carried', 'states', 'calls', 'any', 'more', 'than', 'dont']) assert.ok(isPlain(w), w)
  for (const w of ['yatez', 'zyrei', 'marcus', 'markus', 'maria', 'grace', 'rose', 'jaden', 'jared', 'terence', 'sophia', 'chris', 'james', 'curtis', 'brandon', '', 's', 'xqzs']) assert.ok(!isPlain(w), w)
  for (const w of plainWords()) assert.match(w, /^[a-z]+$/)
})
