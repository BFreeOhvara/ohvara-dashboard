// Practice only: checks what's required, then says the same words Eterna's page says. Nothing leaves this page.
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
