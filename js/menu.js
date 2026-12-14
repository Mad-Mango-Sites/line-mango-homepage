(function () {
  document.querySelectorAll('[data-menu="other-services"]').forEach((drop) => {
    const btn = drop.querySelector('.menu-drop-btn');
    const setOpen = (on) => {
      drop.classList.toggle('open', on);
      btn.setAttribute('aria-expanded', on ? 'true' : 'false');
    };
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setOpen(!drop.classList.contains('open'));
    });
    document.addEventListener('click', (e) => {
      if (!drop.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      if (drop.contains(document.activeElement)) btn.blur();
    });
  });
})();
