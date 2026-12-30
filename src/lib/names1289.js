// P1289 — can two names be one person's? Never more than a question or half of a proof: the Eterna door (doorPeople1289.js) and the Agents page (eterna1289.js) ask it.
// Short names, and the names they're short for. Two full names never fit each other ("Anthony" and "Antonio"), and neither do "Juan" and "Juana": only what's written here.
const SHORT = /* @__PURE__ */ [
  'abby|abigail', 'al|albert alan alfred alvin alfonso', 'bert|albert robert gilbert', 'beto|alberto roberto humberto', 'alex|alexander alejandro',
  'sandy|alexandra sandra', 'lexi lexie|alexis alexandra', 'ali|alison allison alicia', 'mandy|amanda', 'andy drew|andrew andres', 'angie|angela angelica',
  'annie nan|ann anne anna ana', 'tony|anthony antonio', 'tono|antonio', 'art|arthur arturo', 'barb|barbara', 'ben benny|benjamin', 'brad|bradley', 'cal|calvin',
  'cam|cameron', 'charly|carlos', 'caro|carolina caroline', 'cata|catalina', 'chuck charlie|charles carlos', 'tina|christina cristina',
  'chris|christopher christian cristian', 'clint|clinton', 'chelo|consuelo', 'curt|curtis', 'cindy|cynthia', 'dan danny|daniel', 'dani danny|danielle daniela',
  'dave davy|david', 'deb debbie|deborah debra', 'don donnie|donald', 'dot dottie|dorothy', 'doug|douglas', 'ed eddie|edgar edwin edmund', 'ed eddie lalo|eduardo',
  'ed eddie ned ted teddy|edward', 'ellie nell nellie|eleanor ellen elena', 'eli|elijah elias', 'betty beth liz lizzy eliza|elizabeth', 'kike quique|enrique',
  'zeke|ezekiel', 'fran frannie|frances francesca', 'paco pancho frank frankie|francisco francis franklin', 'fred freddy|frederick alfredo', 'gabe|gabriel',
  'gabby|gabriela gabrielle', 'jerry gerry|gerald gerardo jerome', 'gerry|geraldine', 'trudy|gertrude', 'greg|gregory gregorio', 'lupe lupita|guadalupe',
  'memo|guillermo', 'gus|gustavo august', 'hal|harold', 'hank harry|henry', 'herb|herbert', 'nacho|ignacio', 'ike|isaac', 'izzy bella|isabel isabella', 'jake|jacob',
  'jackie|jacqueline', 'jim jimmy jimmie|james', 'jay|jason james', 'jeff|jeffrey', 'jen jenny jenna|jennifer', 'jerry|jeremiah jeremy', 'jess jessie|jessica',
  'chuy|jesus', 'jack johnny jonny jon|john jonathan', 'jorgito|jorge', 'joe joey pepe|joseph jose', 'josie jo|josephine joanna', 'josh|joshua',
  'kathy cathy kate katie|katherine catherine kathryn kathleen', 'ken kenny|kenneth', 'kim|kimberly', 'larry|lawrence lorenzo', 'lenny len|leonard',
  'leo|leonardo leonard', 'lily|lillian', 'lou louie|louis luis', 'lucho|luis', 'maddie|madison madeline', 'manny|manuel emmanuel',
  'peggy meg maggie|margaret margarita', 'marge|margaret marjorie', 'mari|maria marisol', 'matt|matthew mateo', 'max|maxwell maximilian maximo', 'missy|melissa',
  'mel|melissa melanie melvin', 'mike mikey mickey|michael miguel', 'millie|mildred', 'mitch|mitchell', 'nate|nathan nathaniel', 'nick nicky|nicholas nicolas',
  'nikki nicki|nicole', 'norm|norman', 'ollie|oliver', 'pam|pamela', 'patty trish tricia|patricia', 'pat|patricia patrick', 'penny|penelope', 'pete|peter pedro',
  'phil|philip phillip', 'rafa|rafael', 'randy|randall randolph', 'ray|raymond ramon', 'becky becca|rebecca', 'gina|regina georgina', 'reggie|reginald',
  'dick rick ricky rich richie|richard ricardo', 'bob bobby rob robbie|robert roberto', 'bobbie|roberta', 'ron ronnie|ronald', 'russ|russell',
  'sal|salvador salvatore', 'sammy|samantha', 'sam sammy|samuel', 'sherry|sheryl', 'stan|stanley', 'steph|stephanie', 'steve|steven stephen esteban',
  'stu|stuart stewart', 'sue susie|susan susana', 'tammy|tamara', 'tere|teresa', 'terry|terrence terence', 'ted teddy theo|theodore', 'tom tommy|thomas tomas',
  'tim timmy|timothy', 'toby|tobias', 'ty|tyler tyrone', 'val|valerie valeria valentina', 'vicky vicki tori|victoria', 'vince vinny|vincent vicente',
  'ginny|virginia', 'walt wally|walter wallace', 'wes|wesley', 'bill billy will willie|william', 'winnie|winifred', 'zach zack zac|zachary'].map(l => l.split('|').map(v => v.split(' ')))
const nick = (f, g) => SHORT.some(([s, l]) => (s.includes(f) && (l.includes(g) || s.includes(g))) || (s.includes(g) && l.includes(f)))
const plain = n => String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const parts = n => { const w = plain(n).split(' ').filter(Boolean), tail = w.length > 2 && /^(jr|sr|ii|iii|iv)$/.test(w[w.length - 1]) ? w.pop() : ''; return { w, tail } }
// Alike enough for a question: the same last name, and first names that can be one ("Mike" and "Michael", "Bob" and "Robert"), never only the same first letter
// ("Maria" and "Miguel"). Eterna often has the middle name too, and people sign up with their short name.
export function looksLike(a, b) {
  const x = parts(a).w, y = parts(b).w; if (x.length < 2 || y.length < 2) return false
  const [f, g] = [x[0], y[0]], [l, m] = [x[x.length - 1], y[y.length - 1]]
  if (l !== m) return f === g && (x.slice(1).includes(m) || y.slice(1).includes(l))   // "Ana Lopez" and "Ana Lopez-Garcia"
  const [p, q] = [x.slice(1, -1), y.slice(1, -1)]; if (p.length && q.length && !p.some(v => q.some(w => v.startsWith(w) || w.startsWith(v)))) return false   // "Ana B Lopez" and "Ana C Lopez" are two people
  return f === g || (f.length < 2 || g.length < 2 ? f[0] === g[0] : f.slice(0, 2) === g.slice(0, 2)) || (Math.min(f.length, g.length) > 2 && (f.includes(g) || g.includes(f))) || nick(f, g)
}
// The same first name, or the short one for it. A Jr and a man without one are two people, and an initial can be anybody.
export function sameFirst(a, b) { const x = parts(a), y = parts(b), f = x.w[0] || '', g = y.w[0] || ''; return x.tail === y.tail && f.length > 1 && g.length > 1 && (f === g || nick(f, g)) }
export const wordsIn = n => parts(n).w.length
