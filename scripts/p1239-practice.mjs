// P1239 — writes the practice pages (public/practice-forms/*.html): the same questions, words, order and buttons as Eterna's own forms, read on
// Dec 27, 2026, with nothing behind them. They send nothing anywhere. The questions are typed here from Eterna's pages, not taken from
// forms1239.js, so a wrong word there shows up as a field the bot can't find.   node scripts/p1239-practice.mjs
import { writeFileSync } from 'node:fs'
const YN = ['Yes', 'No'], P4 = ['Legacy', 'Ignite', 'Spark', 'Limitless']
const id = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)
const text = (l, type = 'text', req = true) => `<label for="${id(l)}">${l}</label><input id="${id(l)}" type="${type}"${req ? ' required' : ''} autocomplete="off">`
const pick = (l, o) => `<label for="${id(l)}">${l}</label><select id="${id(l)}" required><option value="">Select</option>${o.map(x => `<option>${x}</option>`).join('')}</select>`
const file = (l, req) => `<label for="${id(l)}">${l}</label><input id="${id(l)}" type="file" accept="image/*,application/pdf"${req ? ' required' : ''}>`
const notes = l => `<label for="${id(l)}">${l}</label><textarea id="${id(l)}" rows="3"></textarea>`
const form = (key, button, done, more, body, hidden = false) => `<form id="${key}" data-done="${done}" data-more="${more}"${hidden ? ' hidden' : ''}>${body}<p class="err" role="alert" hidden></p><button type="submit">${button}</button></form>`
const page = (title, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Practice: ${title}</title>
<link rel="stylesheet" href="./practice.css"></head><body><main><p class="practice"><b>Practice page.</b> Nothing here is sent to anyone. Made-up people only.</p><h1>${title}</h1>${body}</main><script src="./practice.js"></script></body></html>
`
const out = (n, s) => writeFileSync(new URL(`../public/practice-forms/${n}`, import.meta.url), s)
const STATES = ['Alabama', 'Arizona', 'California', 'Colorado', 'Florida', 'Georgia', 'Maryland', 'Michigan', 'Mississippi', 'Nevada', 'New Mexico', 'North Carolina', 'Ohio', 'Pennsylvania', 'South Carolina', 'Tennessee', 'Texas', 'Virginia']

out('upline.html', page('New Inbound Agent Submission', form('upline', 'Submit agent', 'Received', 'This is only practice, so nobody got it.', [
  text('New agent full name'), text('Agent email (the one they use in the Eterna portal)', 'email'), text('Upline name'), text('Upline email', 'email'), text('Date', 'date'), pick('Program', P4),
  pick('Does the agent have the required states needed for the inbound program?', YN), pick('Has the agent completed the Virtual Inbound Orientation in Eterna Academy?', YN), pick('Does the agent have the approved carriers for Tier 1-3?', YN),
  pick('Has the agent self-termed all outside carriers?', [...YN, 'No outside carriers']), pick('Has the agent attended an Eterna orientation?', YN), pick('Has a mentor gone through the script and Spark expectations with the agent?', YN),
  pick('Does the agent have access to the Portal and Discord?', YN), pick('Have you added this agent to your CRM?', YN), notes('Additional notes or requests (optional)'), file('Proof of outside carrier terminations, if you have it (optional)', false)].join('\n'))))

out('orientation.html', page('Sign offs and orientation', `<div role="tablist">${['Spark Agent Sign Off', 'New Leader Orientation', 'New Agent Orientation'].map((t, i) => `<button type="button" role="tab" aria-selected="${i === 0}" data-tab="${['sao', 'nlo', 'nao'][i]}">${t}</button>`).join('')}</div>
${form('sao', 'Register for the sign off', 'You are registered', 'Practice.', [text('First name'), text('Last name'), text('Email', 'email'), text('Upline name'), file('1. Full script run-through', true)].join('\n').replace(/(id|for)="/g, '$1="sao-'))}
${form('nlo', 'Register for orientation', 'You are registered', 'Practice.', [text('First name'), text('Last name'), text('Email', 'email'), text('Upline name'), pick('Program', ['Spark', 'Limitless', 'Other'])].join('\n').replace(/(id|for)="/g, '$1="nlo-'), true)}
${form('nao', 'Register for the full class', 'You are registered', 'This is only practice, so nobody got it.', [
    text('First name'), text('Last name'), text('Email', 'email'), text('Phone (optional)', 'tel', false), text('State (optional)', 'text', false), text('Upline name'), pick('Program you signed up for', P4), text('NPN'), text('Eterna portal email, if different (optional)', 'email', false),
    pick('Have you finished Eterna Academy (Inbound Orientation)?', YN), pick('Have you requested Dialpad in the portal?', YN), pick('Have you signed all of your carrier contracts?', YN), file('Eterna Academy certificate', false), notes('Anything else we should know? (optional)')].join('\n'), true)}`))

out('state-proof.html', page('State proof', form('states', 'Submit proof', 'Received', 'This is only practice, so nobody got it.', [
  text('Your full name'), text('Your email (the one you use in the Eterna portal)', 'email'), text('NPN'), text('Upline name'),
  `<fieldset data-need="1"><legend>Which required states have you purchased? Check every one.</legend>${STATES.map(s => `<label class="tick"><input type="checkbox" value="${s}"> ${s}</label>`).join('')}<p class="count">0 of 15 required selected</p></fieldset>`,
  notes('Anything else we should know? (optional)'), file('Proof of purchase (NIPR receipt, license printout or screenshot)', true), file('More proof (optional)', false)].join('\n'))))

out('practice.css', `:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;background:Canvas;color:CanvasText;font:16px/1.5 system-ui,sans-serif}main{max-width:640px;margin:0 auto;padding:20px 16px 60px}
.practice{border:2px dashed currentColor;border-radius:12px;padding:12px 14px;margin:0 0 20px}h1{font-size:24px;line-height:1.25}label,legend{display:block;font-weight:600;margin:18px 0 6px}input,select,textarea{width:100%;min-height:44px;padding:9px 11px;border:1px solid GrayText;border-radius:8px;background:Field;color:FieldText;font:inherit}
fieldset{border:1px solid GrayText;border-radius:8px;margin:18px 0 0}legend{margin:0;padding:0 6px}.tick{display:flex;gap:10px;align-items:center;font-weight:400;margin:0;padding:6px 0}.tick input{width:18px;min-height:18px}button{min-height:44px;margin:22px 0 0;padding:10px 18px;border:1px solid ButtonBorder;border-radius:8px;background:ButtonFace;color:ButtonText;font:inherit;font-weight:600;cursor:pointer}
[role=tablist]{display:flex;flex-wrap:wrap;gap:8px}[role=tab]{margin:0}[role=tab][aria-selected=true]{outline:3px solid Highlight}.err{font-weight:600}
`)
out('practice.js', `// Practice only: checks what's required, then says the same words Eterna's page says. Nothing leaves this page.
document.querySelectorAll('[role=tab]').forEach(function (t) { t.addEventListener('click', function () {
  document.querySelectorAll('[role=tab]').forEach(function (x) { x.setAttribute('aria-selected', String(x === t)) })
  document.querySelectorAll('form').forEach(function (f) { f.hidden = f.id !== t.dataset.tab })
}) })
document.querySelectorAll('fieldset').forEach(function (s) { s.addEventListener('change', function () { s.querySelector('.count').textContent = s.querySelectorAll('input:checked').length + ' of 15 required selected' }) })
document.querySelectorAll('form').forEach(function (f) { f.noValidate = true; f.addEventListener('submit', function (e) {
  e.preventDefault()
  var err = f.querySelector('.err'), box = f.querySelector('fieldset'), bad = [].find.call(f.elements, function (x) { return x.willValidate && !x.checkValidity() })
  if (bad || (box && !box.querySelector('input:checked'))) { err.hidden = false; err.textContent = 'Fill in: ' + (bad ? document.querySelector('label[for="' + bad.id + '"]').textContent : box.querySelector('legend').textContent); return }
  window.practiceSent = (window.practiceSent || 0) + 1
  document.querySelector('main').innerHTML = '<p class="practice"><b>Practice page.</b> Nothing was sent to anyone.</p><h1>' + f.dataset.done + '</h1><p>' + f.dataset.more + '</p>'
}) })
`)
