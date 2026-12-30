(function () {
  'use strict';
  document.documentElement.classList.add('has-js');

  var toggle = document.querySelector('.nav-toggle');
  var nav = document.getElementById('menu');
  var set = function (open) {
    toggle.setAttribute('aria-expanded', String(open));
    nav.setAttribute('data-collapsed', String(!open));
  };
  if (toggle && nav) {
    toggle.addEventListener('click', function () { set(toggle.getAttribute('aria-expanded') !== 'true'); });
    nav.addEventListener('click', function (e) { if (e.target.closest('a') && window.innerWidth < 1280) set(false); });
  }

  /* demo form: nothing is sent; error texts live in data- attributes of the fields */
  var form = document.getElementById('form');
  if (!form) return;
  var success = document.getElementById('form-success');
  var alertBox = document.getElementById('form-alert');
  var fields = Array.prototype.slice.call(form.querySelectorAll('[data-empty]'));

  function check(input) {
    var out = document.getElementById(input.getAttribute('aria-describedby'));
    var msg = !input.value.trim() ? input.dataset.empty : input.validity.patternMismatch ? input.dataset.bad : '';
    out.textContent = msg;
    out.hidden = !msg;
    if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    return !msg;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var bad = fields.filter(function (f) { return !check(f); });
    alertBox.hidden = !bad.length;
    if (bad.length) { bad[0].focus(); return; }
    form.reset();
    form.hidden = true;
    success.hidden = false;
    document.getElementById('form-again').focus();
  });
  fields.forEach(function (f) {
    f.addEventListener('input', function () { if (f.getAttribute('aria-invalid')) check(f); });
  });
  document.getElementById('form-again').addEventListener('click', function () {
    success.hidden = true;
    form.hidden = false;
    fields[0].focus();
  });
})();
