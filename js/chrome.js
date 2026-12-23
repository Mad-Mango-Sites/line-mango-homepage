/* Single source for the top info line and the fixed bottom bar. */
(function () {
  var base = document.currentScript.getAttribute('data-base') || '';
  var path = location.pathname.replace(/\/index\.html$/, '');
  if (path.slice(-1) !== '/') path += '/';
  var svc = (path.match(/\/services\/([^/]+)\/$/) || [])[1] || '';
  var onSeo = /\/seo\/$/.test(path);
  var onAbout = /\/about-us\/$/.test(path);
  var onContact = /\/contact\/$/.test(path);
  var onBlog = /\/blog\//.test(path);
  var onLocation = /\/locations\/[^/]+\/$/.test(path);
  var onHome = !onSeo && !svc && !onAbout && !onContact && !onBlog && !onLocation;
  var home = onHome ? '#top' : base;
  var about = onAbout ? './' : base + 'about-us/';
  var contact = onContact ? './' : base + 'contact/';
  var seo = onSeo ? './' : base + 'seo/';
  var blog = base + 'blog/';

  function item(href, label, on) {
    return '<a href="' + href + '"' + (on ? ' class="on" aria-current="page"' : '') + '>' + label + '</a>';
  }
  function svcLink(slug, label) {
    var on = svc === slug;
    return '<li><a href="' + base + 'services/' + slug + '/"' + (on ? ' aria-current="page"' : '') + '>' + label + '</a></li>';
  }

  var info = document.createElement('div');
  info.className = 'infobar';
  info.id = 'info';
  info.innerHTML =
    '<a href="tel:+12036717499">203-671-7499</a><i></i>' +
    '<a href="mailto:contact@madmangomarketing.com">contact@madmangomarketing.com</a><i></i>' +
    '<span>235 3rd Ave N, St. Petersburg, FL 33701</span><i></i>' +
    '<span>Copyright © 2026 Mad Mango Marketing. All Rights Reserved.</span>';

  var nav = document.createElement('header');
  nav.className = 'nav';
  nav.id = 'nav';
  nav.innerHTML =
    '<a class="brand" href="' + home + '">' +
      '<img class="brand-full" src="' + base + 'assets/brand/mad-mango-seo-lens.svg" alt="Mad Mango SEO">' +
      '<img class="brand-icon" src="' + base + 'assets/brand/mad-mango-seo-lens-icon.svg" alt="Mad Mango SEO">' +
    '</a>' +
    '<nav>' +
      item(home, 'Home', onHome) +
      item(about, 'About Us', onAbout) +
      item(seo, 'SEO', onSeo) +
      '<div class="menu-drop" data-menu="other-services">' +
        '<button type="button" class="menu-drop-btn" aria-expanded="false" aria-haspopup="true" aria-controls="other-services">Other Services</button>' +
        '<ul class="menu-pop" id="other-services">' +
          svcLink('content-creation', 'SEO Content Creation') +
          svcLink('backlink-building', 'SEO Backlink Building') +
          svcLink('ai-seo-agents', 'AI SEO Agent Team') +
        '</ul>' +
      '</div>' +
      item(blog, 'Blog', onBlog) +
      '<a class="pill" href="' + contact + '"' + (onContact ? ' aria-current="page"' : '') + '>Contact Us</a>' +
    '</nav>' +
    '<button type="button" class="nav-burger" aria-expanded="false" aria-controls="nav-overlay" aria-label="Open menu">' +
      '<span></span><span></span><span></span>' +
    '</button>';

  var overlay = document.createElement('div');
  overlay.className = 'nav-overlay';
  overlay.id = 'nav-overlay';
  overlay.hidden = true;
  overlay.innerHTML =
    '<button type="button" class="nav-overlay-close" aria-label="Close menu">&times;</button>' +
    '<nav aria-label="Mobile">' +
      item(home, 'Home', onHome) +
      item(about, 'About Us', onAbout) +
      item(seo, 'SEO', onSeo) +
      '<button type="button" class="nav-overlay-services" aria-expanded="false" aria-controls="nav-services">Other Services</button>' +
      '<ul class="nav-overlay-sub" id="nav-services" hidden>' +
        svcLink('content-creation', 'SEO Content Creation') +
        svcLink('backlink-building', 'SEO Backlink Building') +
        svcLink('ai-seo-agents', 'AI SEO Agent Team') +
      '</ul>' +
      item(blog, 'Blog', onBlog) +
      item(contact, 'Contact Us', onContact) +
    '</nav>';

  document.querySelectorAll('#info, header.nav, footer.foot, #nav-overlay').forEach(function (el) { el.remove(); });
  document.body.insertBefore(info, document.body.firstChild);
  document.body.appendChild(nav);
  document.body.appendChild(overlay);

  var foot = document.createElement('footer');
  foot.className = 'foot';
  foot.innerHTML =
    '<a href="tel:+12036717499">Call Us</a>' +
    '<a href="mailto:contact@madmangomarketing.com">Email Us</a>' +
    '<a href="https://www.google.com/maps/dir/?api=1&amp;destination=235%203rd%20Ave%20N%2C%20St.%20Petersburg%2C%20FL%2033701">Get to Us</a>' +
    '<span>© 2027</span>';
  document.body.appendChild(foot);

  var burger = nav.querySelector('.nav-burger');
  var servicesBtn = overlay.querySelector('.nav-overlay-services');
  var servicesList = overlay.querySelector('#nav-services');

  function setMenu(open) {
    overlay.hidden = !open;
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    document.documentElement.classList.toggle('nav-lock', open);
    if (!open) {
      servicesBtn.setAttribute('aria-expanded', 'false');
      servicesList.hidden = true;
    }
  }

  burger.addEventListener('click', function () { setMenu(overlay.hidden); });
  overlay.querySelector('.nav-overlay-close').addEventListener('click', function () { setMenu(false); });
  servicesBtn.addEventListener('click', function () {
    var open = servicesList.hidden;
    servicesList.hidden = !open;
    servicesBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  overlay.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () { setMenu(false); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !overlay.hidden) setMenu(false);
  });
})();
