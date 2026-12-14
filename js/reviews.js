(function () {
  const root = document.getElementById('reviews');
  if (!root) return;
  const viewport = root.querySelector('.reviews-viewport');
  const track = document.getElementById('reviews-track');
  const slides = Array.from(track.children);
  const prev = document.getElementById('rev-prev');
  const next = document.getElementById('rev-next');
  let index = 0;
  let startX = null;
  let startY = null;
  let dragging = false;

  function show(n) {
    index = (n + slides.length) % slides.length;
    track.style.transform = 'translateX(' + (-index * 100) + '%)';
    slides.forEach((slide, i) => {
      slide.setAttribute('aria-hidden', i === index ? 'false' : 'true');
    });
  }

  function step(dir) { show(index + dir); }

  prev.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  viewport.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  });

  viewport.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    startX = e.clientX;
    startY = e.clientY;
    dragging = true;
  });
  window.addEventListener('pointerup', (e) => {
    if (!dragging || startX === null) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    dragging = false;
    startX = null;
    if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy)) return;
    step(dx < 0 ? 1 : -1);
  });
  window.addEventListener('pointercancel', () => { dragging = false; startX = null; });

  root.querySelectorAll('.featured-logo').forEach((img) => {
    const file = img.getAttribute('data-file');
    if (!file) return;
    img.dataset.src = 'assets/featured/' + file + '.png';
  });

  show(0);
})();
