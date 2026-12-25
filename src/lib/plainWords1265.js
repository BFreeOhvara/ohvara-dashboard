// P1265 — ordinary English words, so "any dates for Marcus" never turns "dates" into somebody called Yates.
// Read by mentions() and whoMeant() in athenaWho1224.js: one of these is a name only when it's spelled exactly like one.
// Words that are a first name before anything else (grace, rose, joy) are left out on purpose: they work as names do.
// Only base words are listed; isPlain() knows the endings (date: dates, dated, dating). Never add a real person's name here.
const WORDS = `
the and for are but not you all any can had her was one our out day get has him his how man new now old see two way who
boy did its let put say she too use that with have this from they know want been good much some time very when come here
just like long make many more most only over such take than them then well were what where which while whose whom why
about above across after again against ago ahead almost alone along already also although always among amount another
answer anybody anyone anything anyway anywhere apart around aside away back bad bare barely base basic bass bat bath batch be
bear beat became because become bed before began begin begun behind being believe bell belong below belt bench bend beneath
beside best bet better between beyond big bigger biggest bit bite bitter black blame blank blast bleed bless blind block
blood blow blue board boat body bold bond bone bonus book boost boot border bore born borrow boss both bother bottom bought
bounce bound bowl box brain brake branch brand brave bread break breath breathe brief bright bring broad broke broken broker
brother brought brown brush buck bucket buddy budget build built bulk bull bump bunch bundle burn burst bury bus business
busy button buy buyer cab cabin cable cake calendar call caller calm came camera camp campaign cancel cancer candle candy
cane cap capital car card care career careful carrier carry cart case cash cast casual cat catch caught cause cell cent center
central certain certainly chain chair chalk challenge chance change channel charge charity chart chat cheap cheat check
cheer cheese chest chew chicken chief child children chill chin choice choose chose chosen church circle city claim class
classic classroom clean clear clearly clerk clever click client climb clinic clip clock close closer cloth clothes cloud
clown club clue coach coal coast coat code coffee coin cold collar collect college color column come comfort comic command
comment commission common company compare compete complain complete compute computer concern condition confirm confuse
connect consent consider contact contest contract control cook cool copy core corn corner correct cost couch cough could
council count counter country county couple courage course court cousin cover coverage cow crack craft crash crazy cream
create credit creek crew crime crisp cross crowd crown cruise cry cup cure curious current currently curve custom customer
cut cute cycle dad daily damage damn dance danger dare dark dash data date daughter dead deadline deaf deal dealer dear
death debt decide deck declare decline deduct deep deeper deeply delay delete deliver demand demo denial deny depend deposit
depth describe desert deserve design desk despite detail develop device dial dialer dialogue diary diet differ different
difficult dig digit digital dime dinner dip direct direction director dirt dirty discuss dish disk distance divide dizzy
do dock doctor document does dog dollar done door dose dot double doubt down dozen draft drag drain dram drama drank draw
drawer drawn dream dress dried drill drink drive driven driver drop drove drown drug drunk dry due dug dull dumb dump dust
duty each eager ear earlier early earn earth ease easier easily east easy eat edge edit effect effort eight either elect
else email emergency empty end enemy energy engage engine enjoy enough enroll enter entire entry envelope equal error escape
even evening event ever every everybody everyone everything everywhere exact exactly exam example excellent except exchange
excite excuse exercise exist exit expand expect expense expensive expert expire explain explore express extend extra extreme
eye face fact factor fade fail failure faint fair fairly fake fall false family famous fan fancy far fare farm farmer fast
faster fat father fault favor favorite fear feature fed fee feed feedback feel feet fell fellow felt female fence fever few
field fierce fifteen fifth fifty fight figure file fill film final finally finance financial find fine finger finish fire
firm first fish fist fit five fix flag flame flash flat flaw fleet flesh flew flight flip float flood floor flow flower fly
focus fold folder folks follow food fool foot force foreign forest forever forget forgive forgot forgotten fork form formal
format former fort forth fortune forty forward found four fourth frame fraud free freedom freeze fresh friday friend
friendly front frost froze frozen fruit frustrate fuel full fully fun fund funeral funny funnel furniture further future gain game gap
garage garden gas gate gather gave gear general generate gentle genuine germ gesture ghost giant gift girl give given glad glance
glass global glove glow glue goal goat god gold golden gone goodbye goods goose got government grab grade gradual grain gram grand grandma
grandmother grandpa grandfather grass grateful grave gravy gray graze great green greet grew grey grid grief grill grin grip
ground group grow grown growth guarantee guard guess guest guide guilty guitar gum gun gut guy gym habit hail hair half hall halt
hammer hand handle handy hang happen happy harbor hard harder hardly harm harmful harsh haste hat hate haul haunt hay head
headache health healthy heap hear heard heart heat heavy heel height held hell hello helmet help helpful hence herd hero hers
herself hesitate hey hidden hide high higher highly highway hike hill himself hint hip hire history hit hobby hold hole
holiday hollow holy home homework honest honestly honey honor hood hook hop hope hopefully horn horse hose hospital host hot
hotel hour house household housing however hug huge hum human humble humor hundred hung hunger hungry hunt hurry hurt husband
ice icon idea ideal identify idle ignore ill image imagine impact import important impossible improve inch incident include
income increase indeed index indoor industry info inform initial injury inner input inquiry inside insist install instance
instant instead insurance insure intend intense interest interview into intro invest invite involve iron island issue item
itself jacket jail jam jeans jelly jet jewel job join joint joke journal journey judge juice jump junior junk jury just
keen keep kept key keyboard kick kid kill kind kindly king kiss kit kitchen knee knew knife knock knot known lab label labor
lack ladder lady laid lake lamb lamp land landlord language lap large larger last late lately later latest latter laugh
launch laundry law lawn lawyer lay layer layout lazy lead leader leaf leak lean leap learn lease least leather leave lecture
led left leg legacy legal lemon lend length lens less lesson letter level liar license licensing lick lid lie life lift light
lighter likely limb limit line linen link lion lip liquid list listen lit literally little live lively liver living load loan
lobby local locate lock lodge log logic lone lonely longer look loop loose lord lose loss lost lot loud louder love lovely
lover low lower loyal luck lucky luggage lump lunch lung machine mad made magazine magic mail mailbox main mainly maintain
major maker male mall manage manager manner manual map march margin mark marker market marriage married marry mask mass
massive master mat match mate material matter mature maximum maybe meal mean meant meanwhile measure meat media medical
medicaid medicare medicine medium meet meeting melt member memory men mental mention menu mercy mere merely merge mess message
messy met metal method middle midnight might mild mile military milk mill million mind mine miner minimum minor mint minus
minute mirror miss missed mistake mix mixture mobile mock mode model modern modest mom moment monday money monitor month
monthly mood moon moral morning mortgage mosquito mostly mother motion motor mountain mouse mouth move movement movie mud
multiple muscle music must mute mutual myself mystery nail naked name narrow nasty nation national nature near nearby nearly neat
neatly necessary neck need needle negative neighbor neither nerve nervous nest net network never news next nice nicely niece
night nine no nobody nod noise noisy none nonsense noon nope nor normal normally north nose note nothing notice notify notion
number nurse nut oath obey object obtain obvious occur ocean o'clock odd off offer office officer often oil okay older oldest
once one's ones oneself ongoing onion online onto open opinion oppose option orange order ordinary organ origin original other
otherwise ought ours ourselves outcome outside outstanding oven overall owe own owner pace pack package pad paid pain paint
pair pale palm pan panel panic pants paper parade parent park parking part partial partly partner party pass passport password
past paste patch path patience patient pattern pause pay payment payroll peace peak pen penalty pencil pending penny people
pepper per percent perfect perform perhaps period permit person personal pet phase phone photo phrase physical pick picture
pie piece pile pill pillow pin pink pipe pitch pity place plain plan plane plant plastic plate platform play player pleasant
please pleasure plenty plot plug plus pocket poem poet point poison pole police policy polish polite pool poor pop popular
porch port portal portion pose position positive possible possibly post postpone pot potential pound pour powder power practice
praise pray prayer precious prefer premium prepare presence present press pressure presume pretend pretty prevent previous
price pride primary prime print printer prior private prize probably problem proceed process produce product profile profit
program progress project promise promote prompt proof proper property protect proud prove provide public pull pump punch
pupil purchase pure purple purpose purse push puzzle quarter queen quest question quick quicker quickly quiet quit quite
quote race rack radio rag rage rail rain raise ram ran ranch random rang range rank rapid rare rarely rate rather ratio raw reach
react read reader ready real realize really rear reason recall receipt receive recent recently recipe record recover
recruit recruiter red reduce refer referral refuse regard region register regret regular reject relate relax release relief rely
remain remark remember remind remote remove rent repair repeat replace reply report request require rescue research reserve
reset resident resource respect respond response rest restart restore result resume retail retire return reveal revenue
reverse review reward rice rich rid ride ridge right ring rinse rip ripe rise risk rival river road roast robot rock rocket
rode role roll romance roof room root rope rough round route routine row royal rub rubber rude rug ruin rule ruler rumor run
runner rung rural rush rust sack sacred sad saddle safe safely safer safety said sail sailor salad salary sale salesman salt
same sample sand sang sat satisfy saturday sauce save saw scale scan scare scared scene schedule scheme school science score
scout scrap scratch scream screen screw script scroll sea seal search season seat second secret section secure security seed
seek seem seen seldom select self sell seller send senior sense sent sentence separate series serious seriously serve server
service session set settle setup seven several severe shade shadow shake shall shallow shame shape share shark sharp shave
sheep sheet shelf shell shift shine ship shirt shock shoe shook shoot shop shopping shore short shorter shortly shot should
shoulder shout show shower shown shut shy sick side sigh sight sign signal signature silence silent silk silly silver similar
simple simply since sing singer single sink sir sister sit site situation six sixth sixty size skill skin skip skirt sky
slave sleep sleepy sleeve slept slice slide slight slightly slip slot slow slower slowly small smaller smart smell smile
smoke smoker smooth snake snap sneak snow soap sober social society sock soft software soil sold soldier sole solid solo solution
solve somebody someday somehow someone something sometime sometimes somewhere son song soon sooner sore sorry sort soul
sound soup sour source south space spare spark speak speaker special specific speech speed spell spend spent spill spin
spirit split spoke spoken spoon sport spot spouse spray spread spring square stable stack staff stage stain stair stake
stale stall stamp stand standard star stare start starter state statement station status stay steady steak steal steam steel
steep steer stem step stick sticky still sting stir stock stolen stomach stone stood stool stop storage store storm story
stove straight strange stranger strap straw stream street strength stress stretch strict strike string strip stroke strong
stronger struck struggle stuck student studio study stuff stupid style subject submit succeed success sudden suddenly suffer
sugar suggest suit summary sun sunday sunny super supervisor supper supply support suppose sure surely surface surgery
surprise survey survive suspect suspend swallow swear sweat sweep sweet swell swept swift swim swing switch sword swore sworn
symbol system tab table tag tail tale talent talk tall tank tap tape target task taste taught tax taxi tea teach teacher team
tear tease tech teenager teeth tell temper temple temporary ten tenant tend tender tennis tent tenth term terrible terrify test
text thank thanks thanksgiving theft their theirs themselves theory there therefore these thick thief thin thing think third
thirteen thirty those though thought thousand thread threat threaten three threw throat through throughout throw thrown
thumb thunder thursday thus ticket tide tie tight tile till timer tin tiny tip tire tired title toast tobacco today toe
together toilet told tomorrow ton tone tongue tonight took tool tooth top topic torn toss total totally touch tough tour
toward towards towel tower town toy trace track tracker trade tradition traffic trail train trainer training transfer trap
trash travel tray treat tree trend trial tribe trick trip trouble truck true truly trunk trust truth try tube tuesday tune
turn twelve twenty twice twin twist type ugly unable uncle under underneath understand understood unfair unhappy unit unless
unlike unlikely unlock until unusual update upgrade upon upper upset upstairs urge urgent used useful useless user usual
usually vacation valid valley valuable value van various vast vendor verify version versus vest video view village visa visit
visitor visual vital vocal voice voicemail void volume vote voucher wage wagon wait waiter wake walk wall wander warm warn
warning wash waste watch water wave wax weak weaker weakness wealth weapon wear weather web website wedding wednesday week
weekday weekend weekly weigh weight weird welcome welfare went west western wet whatever wheel whenever wherever whether
whichever whisper white whoever whole widow wide wife wild win wind window wine wing winner winter wipe wire wise wish
within without witness woke woman women won wonder wonderful wood wooden wool word wore work worker workout world worry worse
worst worth would wound wow wrap wreck wrist write writer writing written wrong wrote yard yeah year yell yellow yep yes
yesterday yet yield young younger your yours yourself youth zero zone
ain't aren't can't couldn't didn't doesn't don't hadn't hasn't haven't isn't wasn't weren't won't wouldn't shouldn't
page poster meter feather darker cooler sharper gross dual filler newly vary tidy peer sum poll math relay reuse redo die dying lying tying bakery dense
curly flake sake ticker trio broadly thicker sender charter taller via during go goes going gone knowing beta mailer tucked cone fraction function perform
performance confirmation connection conversation conversion description instruction information protection cancellation discovery delivery difference
recommend scope trigger filter toggle output domain database preview refresh cleanup upkeep backup backlog fallback logo ad ads editor builder helper
opener closest nearest soonest fewer fewest sooner busier happier greater greatest highest lowest longest shortest fastest strongest weakest
newest duplicate identical distinct specify elsewhere regardless associated component resolve natural contain attribute swap accent parallel
grader grading greeter hustle grind grinding chill vibe vibes crushing slack slacking ghosted ghosting flaky noshow voicemails callback callbacks followups
kids folks daytime nighttime midweek dude bro sis
pro pros payer payers loom vector lieu slang bill anon
nineteen eighteen seventeen sixteen fourteen eighty seventy sixty
im ive ill id youre youve youll theyre theyve theyll weve wont cant dont didnt doesnt isnt wasnt arent havent hasnt hadnt
couldnt shouldnt wouldnt werent aint thats whats lets theres heres hows wheres gonna gotta wanna kinda sorta lemme gimme cuz
tho thru yall nah yup ok lol omg btw asap idk fyi
january february march april june july august september october november december jan feb mar apr jun jul aug sept sep oct nov dec
mon tue tues wed thu thur thurs fri sat
agency agent aged annual annuity applicant application apply appoint appointment approve approval attach attempt attend
attention average aware background badge balance bank beneficiary benefit bilingual birthday booking burial cadence
carrier cert certificate certify checklist cleared clearly closing cohort combine comp complaint conference configure
consult contracting convert course debit debt decent deliver demo department device direct disability dispute draft
eligible email enroll errors ethics exam expired explain fact fax fingerprint fiscal followup form funding goal graduate
handbook hangup headset holder hourly inbox insure intake invoice issued lapse launch ledger licensed
login logout manual meetup mentor milestone module mortgage motivate newbie notary note onboard onboarding onsite orientation
outbound outreach override overdue paperwork passing payout paystub pipeline pitch placement portal premium prelicensing
presentation prospect provider quiz quota rating rebuttal recap recert reference refund reinstate reminder remote renew renewal
rep reschedule residency resubmit retake retention roster rookie sales salesperson screenshot script scorecard seminar senior
session shadow signup slide spreadsheet standup starting state strategy submission syllabus tier timeline timezone tracking
tutor underwrite underwriter upline downline upload username vendor verification veteran voided waive waiver warmup webinar
whiteboard workbook workshop zoom absent accept access accident account accurate ache achieve acquire act action active actual
actually add addition address adjust admin admit adopt adult advance advantage advice advise affair affect afford afraid
afternoon age aid aim air airport alarm album alert alike alive allow alright alter amazing anger angle angry animal announce
annoy anxious apartment apologize app appeal appear apple approach arch area argue arise arm army arrange arrest arrive arrow
article artist ash ashamed ask asleep assign assist assume assure athlete attack aunt author auto autumn avoid awake award
awful awkward baby bag bail bake bald ball ban band bang bar barber bargain bark barn barrel barrier baseball basement
basket basketball battery battle bay beach bean beard beast beautiful beauty beef beer beg behave belly berry
bid bike bind bird birth biscuit bishop blade blanket blend blink blog blouse bomb boring bowel brace brag breakfast breast
breeze brick bride bridge broom bruise bubble bug bullet bully burden burger butter cage canal candidate canvas
capable captain capture carbon cargo carpet carrot cartoon carve castle cattle cave ceiling celebrate cement chamber
champion chapter character chase cherry chip chocolate chop chore cigarette cinema citizen civil clap clay cliff
climate clothing cluster comedy commit community companion conclude concrete conduct conflict congrats congratulations
constant content context continue convince cookie cope copper cord cottage cotton crawl creature creep cricket crop cruel
crush crystal culture cupboard curl curtain cushion dairy dam damp dawdle debate decade decision decrease deer defeat defend
define degree deliberate delight dentist deserve desire destroy detect determine devil diamond diaper dine disagree disappear
disappoint disaster discount discover disease dislike dismiss display distract disturb dive divorce dollhouse donate donkey
donut doom drift drum duck dumpster eagle earring eleven embarrass employ employee employer encourage enormous
ensure entertain equipment era essay establish estate eventually evidence evil exam exceed exclude exhaust expose
fabric factory fairy fashion festival fetch fiber fiction flavor flu foam fog fox fragile frequent frown fry gadget gallon gamble
gang garbage garlic gate gender genius geography glory gossip gown grammar grape graph grocery guideline guilt gulf hack hallway
harvest hatch hawk hazard heaven hedge herb hobby hockey honeymoon hoop horror hush hut hygiene idiot illegal illness
immediate immediately impress incorrect individual infant inherit innocent insect inspect inspire insult intent internal internet
invent jealous jog kettle kidney kitten lace lane laptop laser lawsuit league legend liberty library lightning lime liquor loaf
lobster lounge lousy mansion maple marble marine marathon mattress mayor mean medal melon mercy merit microphone midday mineral
miracle misery missile monkey monster moose motel mug muffin museum mushroom nap napkin native navy nephew nickel nightmare
ninety nickname oak obstacle occasion offend olive opera opposite orphan outfit owl pajamas palace parcel pardon
parrot pasta pastor patio patrol paw peach peanut pear peel perfume pig pigeon pilot pine pint pirate pistol pizza planet
plumber plunge poke pond pony pork portrait potato poverty powerful pregnant prison professor protest psychic pudding
puppy quarrel quilt rabbit raccoon rally rat rebel reckon recycle relative religion rhythm ribbon rifle riot ritual roar rod
salon sandwich satin sausage scar scarf scent scholar scissors scooter sculpture seafood sew shed shield shiver shove shrimp shrink
sibling siren sketch skull slap slim slippery slope smash sneeze sniff soccer soda sofa solar sorrow spice spider spine spoil
squad squeeze stadium statue steward stitch strawberry strain strand stubborn stumble substitute subway sunset sunshine surf swamp
swan sweater symptom tailor tan tango tasty tattoo theater therapy thirsty thrill throne tiger timber tissue tomato torch
tornado tough toxic tractor tragedy trailer transit translate transport treasure treaty trim triple tropical trophy trousers
tuna tunnel turkey turtle tuxedo twilight umbrella uniform union unique universe urban vacant vaccine vacuum vague vanish vault
vegetable vehicle velvet venue vibrate victim victory villa vine vinegar violet violin virus vitamin volcano volunteer vowel
voyage waffle waist wallet walnut warehouse warrior weed weep whale wheat whip whistle wicked wig witch wolf worm worship yacht
yarn yawn yoga zebra zip`

let set
const known = w => { set ||= new Set(WORDS.split(/\s+/).map(x => x.replace("'", '')).filter(Boolean)); return set.has(w) }
// date: dates, dated, dating · carry: carries, carried · plan: planned, planning · pass: passes
export const plainWords = () => { known(''); return [...set] }
export function isPlain(word) {
  const w = String(word || '').toLowerCase(); if (known(w)) return true
  const m = /^([a-z]{2,}?)(ies|ied|es|s|ed|d|ing)$/.exec(w); if (!m) return false
  for (const end of ['ies', 'ied', 'es', 's', 'ed', 'd', 'ing']) {
    if (!w.endsWith(end)) continue
    const b = w.slice(0, -end.length); if (b.length < 2) continue
    if (end === 'ies' || end === 'ied') { if (known(`${b}y`)) return true; continue }
    if (end === 'd') { if (b.endsWith('e') && known(b)) return true; continue }
    if (end === 'es' && !/(s|x|z|ch|sh|o)$/.test(b)) continue
    if (known(b) || (end === 'ing' && known(`${b}e`)) || ((end === 'ing' || end === 'ed') && /([b-df-hj-np-tvz])\1$/.test(b) && known(b.slice(0, -1)))) return true
  }
  return false
}
