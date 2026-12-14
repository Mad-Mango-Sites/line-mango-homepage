// Preview only: the form stays on this page and does not send anything.
document.querySelector('.lead').addEventListener('submit', function (e) {
  e.preventDefault();
  var btn = e.target.querySelector('button');
  btn.textContent = 'Noted — not sent';
});
document.querySelectorAll('.hero-art svg, .ico').forEach(function (svg) {
  svg.querySelectorAll('.ln').forEach(function (p) {
    if (p.getTotalLength) p.setAttribute('pathLength', '1');
  });
  svg.classList.add('draw');
});
