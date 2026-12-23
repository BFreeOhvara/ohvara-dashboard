// P1230: Athena's To-dos and Settings stay on screen while the chat scrolls; her round button never overlaps the bar or a row.
import { chromium } from 'playwright'
const b=await chromium.launch()
await Promise.all([[360,true],[430,true],[1440,false]].map(async([w,ph])=>{
  const p=await b.newPage({viewport:{width:w,height:ph?780:900},isMobile:ph,hasTouch:ph}); p.on('pageerror',e=>console.log('ERR',e.message))
  await p.goto('http://localhost:5230/template/team?agency=house'); await p.waitForSelector('[data-athena-open]:visible',{timeout:20000}); await p.waitForTimeout(600)
  if(ph) console.log(w,'bar', await p.evaluate(()=>{const r=e=>{const x=document.querySelector(e).getBoundingClientRect();return [x.left,x.right,x.top,x.bottom].map(Math.round)};return JSON.stringify({bar:r('.ma-tabbar'),fab:r('.at-fab'),tab:r('.ma-tab')})}))
  await p.click('[data-athena-open]:visible'); await p.waitForSelector('[data-ask]'); await p.waitForTimeout(700)
  const at=()=>p.evaluate(()=>{const t=document.querySelector('.at-tools'),b=t.closest('.tp-sheet-b'),r=t.getBoundingClientRect(),s=b.getBoundingClientRect();const e=document.elementFromPoint(r.left+60,r.top+25);return JSON.stringify({scroll:Math.round(b.scrollTop),max:b.scrollHeight-b.clientHeight,top:Math.round(r.top-s.top),h:Math.round(r.height),onTop:!!e?.closest('.at-tools')})})
  console.log(w,'bottom',await at()); await p.evaluate(()=>{document.querySelector('.at-tools').closest('.tp-sheet-b').scrollTop=0}); console.log(w,'top',await at())
  await p.click('.at-tools button >> nth=1'); await p.waitForTimeout(300); console.log(w,'settings',await p.locator('.at-prefs').count(),await at()); await p.click('.at-tools button >> nth=0'); console.log(w,'todos',await p.getAttribute('[data-athena]:not([data-athena-open])','data-athena')); await p.click('.at-tools button >> nth=0'); await p.waitForTimeout(500); console.log(w,'asks back',await p.locator('[data-ask]').count())
  await p.screenshot({path:`qa/p1230/athena-${w}.png`})
}));await b.close()
