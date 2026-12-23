// P1230: sample page only. ?crowd=N shows the Team page and Tracker with exactly N people (0, 12, 80…), some with very
// long names; &only=new keeps everyone in Getting licensed. The real page never reads this.
const LONG = ['Maximiliana Alexandrovna Featherstonehaugh-Cholmondeley', 'Christopher Bartholomew Montgomery-Wolfeschlegelstein', 'Bo Li']
const FIRST = 'Ada Ben Cleo Dex Eli Fay Gus Hal Ivy Jude'.split(' '), LAST = 'Moss Reyes Stone Tran Usher Vega West Young'.split(' ')
const ask = () => new URLSearchParams(typeof window === 'undefined' ? '' : window.location?.search || '')
export const crowdSize = () => (ask().has('crowd') ? Math.max(0, Number(ask().get('crowd')) || 0) : null)
export function crowd(list, n = crowdSize(), id = 'agent_id') {
  if (n == null || !list.length) return list
  return Array.from({ length: n }, (_, i) => (i < list.length ? list[i] : { ...list[i % list.length], [id]: `crowd${i}`, you: false, name: LONG[i % 17] || `${FIRST[i % 10]} ${LAST[(i * 3 + Math.floor(i / 10)) % 8]}` }))
}
export const onlyNew = () => ask().get('only') === 'new'
