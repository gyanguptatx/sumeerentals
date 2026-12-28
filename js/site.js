(() => {
  const menuButton = document.getElementById('menuButton');
  const nav = document.getElementById('mainNav');
  menuButton.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menuButton.setAttribute('aria-expanded', String(open));
  });
  nav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => nav.classList.remove('open')));

  const gallery = window.SUMEE_GALLERY || [];
  const track = document.getElementById('galleryTrack');
  const dots = document.getElementById('galleryDots');
  const dialog = document.getElementById('galleryDialog');
  const dialogImage = document.getElementById('dialogImage');
  const dialogCaption = document.getElementById('dialogCaption');

  gallery.forEach((item, i) => {
    const btn = document.createElement('button');
    btn.className = 'gallery-card';
    btn.type = 'button';
    btn.innerHTML = `<img src="${item.src}" alt="${item.alt}" loading="${i < 5 ? 'eager' : 'lazy'}">`;
    btn.addEventListener('click', () => {
      dialogImage.src = item.src;
      dialogImage.alt = item.alt;
      if (dialogCaption) dialogCaption.textContent = '';
      dialog.showModal();
    });
    track.appendChild(btn);
  });

  const visibleCount = () => window.innerWidth <= 520 ? 2 : window.innerWidth <= 820 ? 3 : 5;
  const pages = () => Math.max(1, Math.ceil(gallery.length / visibleCount()));
  let page = 0;
  function renderDots(){
    dots.innerHTML = '';
    for(let i=0;i<pages();i++){
      const d=document.createElement('span');
      if(i===page) d.classList.add('active');
      dots.appendChild(d);
    }
  }
  function go(delta){
    page = (page + delta + pages()) % pages();
    const card = track.querySelector('.gallery-card');
    if(!card) return;
    const gap = 12;
    const scroll = page * visibleCount() * (card.getBoundingClientRect().width + gap);
    track.scrollTo({left:scroll,behavior:'smooth'});
    renderDots();
  }
  document.getElementById('galleryPrev').addEventListener('click',()=>go(-1));
  document.getElementById('galleryNext').addEventListener('click',()=>go(1));
  window.addEventListener('resize',()=>{page=0;track.scrollLeft=0;renderDots()});
  renderDots();

  document.getElementById('dialogClose').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',e=>{if(e.target===dialog) dialog.close()});

  document.getElementById('quoteForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = document.getElementById('name').value.trim();
    const phone = document.getElementById('phone').value.trim();
    const type = document.getElementById('eventType').value;
    const date = document.getElementById('eventDate').value;
    const details = document.getElementById('details').value.trim();
    const parts = [
      'Hi SuMee Party Rentals, I would like a quote.',
      name ? `Name: ${name}` : '',
      phone ? `Phone: ${phone}` : '',
      type ? `Event: ${type}` : '',
      date ? `Date: ${date}` : '',
      details ? `Details: ${details}` : ''
    ].filter(Boolean);
    window.location.href = `sms:+14696667742?body=${encodeURIComponent(parts.join('\n'))}`;
  });

  document.getElementById('year').textContent = new Date().getFullYear();
})();


// Review carousel: independent of gallery and quote form.
(() => {
  const track = document.getElementById('reviewsTrack');
  if (!track) return;
  const section = document.getElementById('reviews');
  const controls = document.getElementById('reviewsControls');
  const prev = document.getElementById('reviewsPrev');
  const next = document.getElementById('reviewsNext');
  const pause = document.getElementById('reviewsPause');
  const position = document.getElementById('reviewsPosition');
  const cards = Array.from(track.querySelectorAll('.review-card'));
  if (!cards.length) return;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reduceMotion.matches;
  let hovering = false;
  let focused = false;
  let visible = false;

  const step = () => cards[0].getBoundingClientRect().width +
    (parseFloat(getComputedStyle(track).columnGap) || 0);
  const maxScroll = () => Math.max(0, track.scrollWidth - track.clientWidth);
  const current = () => Math.max(0, Math.min(cards.length - 1, Math.round(track.scrollLeft / step())));
  const shown = () => Math.max(1, Math.round((track.clientWidth + 14) / step()));
  function update() {
    position.textContent = (current() + 1) + '–' + Math.min(cards.length, current() + shown()) + ' of ' + cards.length;
  }
  function move(direction) {
    const max = maxScroll();
    const atStart = track.scrollLeft < 3;
    const atEnd = track.scrollLeft >= max - 3;
    const target = direction > 0 && atEnd ? 0 :
      direction < 0 && atStart ? max :
      Math.max(0, Math.min(max, track.scrollLeft + direction * step() * shown()));
    track.scrollTo({left: target, behavior: reduceMotion.matches ? 'auto' : 'smooth'});
  }
  function updatePause() {
    pause.textContent = paused ? 'Play' : 'Pause';
    pause.setAttribute('aria-label', paused ? 'Play automatic review rotation' : 'Pause automatic review rotation');
    pause.setAttribute('aria-pressed', String(paused));
  }
  prev.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  pause.addEventListener('click', () => { paused = !paused; updatePause(); });
  track.addEventListener('scroll', update, {passive: true});
  window.addEventListener('resize', update);
  section.addEventListener('mouseenter', () => { hovering = true; });
  section.addEventListener('mouseleave', () => { hovering = false; });
  section.addEventListener('focusin', () => { focused = true; });
  section.addEventListener('focusout', e => { if (!section.contains(e.relatedTarget)) focused = false; });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => { visible = entries.some(e => e.isIntersecting); }, {threshold: 0.25}).observe(section);
  } else { visible = true; }
  if (reduceMotion.addEventListener) reduceMotion.addEventListener('change', e => {
    if (e.matches) { paused = true; updatePause(); }
  });
  controls.hidden = false;
  updatePause();
  update();
  window.setInterval(() => {
    if (!paused && !hovering && !focused && visible && !document.hidden) move(1);
  }, 7000);
})();
