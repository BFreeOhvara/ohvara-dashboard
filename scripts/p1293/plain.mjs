// The same thing about somebody else is the same thing: "Call Maria Lopez" and "Call Ann Lee" are one line on the list.
const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*', DAY = '(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*'
// The sample's people (all made up).
const FIRST = 'Abel|Alana|Ana|Andre|Ann|Ben|Benny|Beverly|Bianca|Bree|Caleb|Cara|Carla|Caroline|Casey|Cody|Curtis|Dana|Dara|Delores|Denise|Derek|Dev|Eli|Elena|Ellen|Emil|Fay|Faye|Frank|Gerald|Glen|Gloria|Grace|Grant|Gus|Hana|Harold|Harper|Hector|Helen|Hope|Imani|Irene|Isa|Ivan|Ivy|Janice|Jasmine|Joel|Jon|Joy|June|Keisha|Kurt|Lena|Linda|Lorraine|Luis|Malik|Marcus|Marcuss|Maria|Mark|Mary|Mike|Miles|Nadia|Nate|Nina|Nora|Otis|Owen|Paige|Patricia|Patrick|Peter|Priya|Quinn|Ray|Raymond|Renee|Robert|Rosa|Rosalind|Ruth|Sadie|Sam|Sarah|Selena|Seth|Sharon|Sofia|Tasha|Terrence|Tess|Thomas|Tom|Tomas|Tyler|Uriel|Vanesa|Vanessa|Vera|Victor|Vincent|Wade|Walter|Wes|Xena|Yvonne'
export const plain = s => String(s || '')
  .replace(/\s+/g, ' ')
  .replace(new RegExp(`\\b(?:${FIRST})\\b(?:’s)?(?: (?!Leads|Dialer|Pay|Call|Text|Open|AP|In |Not|Joined|Started|Said|Asked|Booked|Sold)[A-Z][\\w’'.-]*)?(?:’s)?`, 'g'), '{name}')
  .replace(/\$[\d,.]+[kKM]?(?:\+|–\$?[\d,.]+[kKM]?)?/g, '$#')
  .replace(new RegExp(`(?:${DAY},? )?${MONTH} \\d+(?:, \\d{4})?`, 'g'), '{day}')
  .replace(/\d{1,2}(?::\d{2})? ?[AP]M\b(?: ?[CEMP][SD]?T)?/g, '{time}')
  .replace(/\(\d{3}\) \d{3}-\d{4}/g, '{phone}')
  .replace(/\d[\d,.]*/g, '#')
  .trim()
