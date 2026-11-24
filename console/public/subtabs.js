/* =========================================================================
   Card switcher — one compact row of buttons per page; only the selected
   card is shown. Applies to every view whose .cards holds 2+ cards.
   ========================================================================= */

function subtabLabel(card) {
  const h = card.querySelector('h3');
  if (!h) return 'Section';
  const clone = h.cloneNode(true);
  clone.querySelectorAll('.chip, .card-title-left').forEach(() => {});
  // keep the title text, drop badge text
  clone.querySelectorAll('.chip').forEach(c => c.remove());
  let t = clone.textContent.replace(/\s+/g, ' ').trim();
  t = t.replace(/^[\s·|:-]+/, '');
  if (t.length > 44) t = t.slice(0, 44) + '…';
  return t || 'Section';
}

function subtabCards(view) {
  const cards = view.querySelector('.cards');
  if (!cards) return { cards: null, items: [] };
  const items = [...cards.children].filter(el => el.classList && el.classList.contains('card'));
  return { cards, items };
}

function subtabSelect(view, cards, items, idx, bar) {
  items.forEach((c, i) => c.classList.toggle('subtab-active', i === idx));
  if (bar) [...bar.querySelectorAll('.subtab')].forEach(b => b.classList.toggle('active', Number(b.dataset.i) === idx));
  try { localStorage.setItem('subtab:' + view.id, String(idx)); } catch (e) {}
}

function buildSubtabs(view) {
  if (!view || !view.id || view.classList.contains('reorg-hidden')) return;
  const { cards, items } = subtabCards(view);
  if (!cards) return;

  const existing = view.querySelector(':scope > .subtabs');
  if (items.length < 2) {
    if (existing) existing.remove();
    cards.classList.remove('filtered');
    items.forEach(c => c.classList.remove('subtab-active'));
    return;
  }

  const signature = items.map(subtabLabel).join('|');
  if (existing && existing.dataset.sig === signature) {
    // already built for this exact set of cards; keep the saved selection
    const saved = Number(localStorage.getItem('subtab:' + view.id) || '0');
    subtabSelect(view, cards, items, (saved >= 0 && saved < items.length) ? saved : 0, existing);
    return;
  }
  if (existing) existing.remove();

  const bar = document.createElement('div');
  bar.className = 'subtabs';
  bar.dataset.sig = signature;
  bar.setAttribute('role', 'tablist');
  bar.innerHTML = items.map((c, i) =>
    '<button type="button" class="subtab" role="tab" data-i="' + i + '">' + esc(subtabLabel(c)) + '</button>'
  ).join('');

  cards.parentNode.insertBefore(bar, cards);
  cards.classList.add('filtered');

  bar.addEventListener('click', (e) => {
    const b = e.target.closest('.subtab');
    if (!b) return;
    subtabSelect(view, cards, items, Number(b.dataset.i), bar);
  });

  let idx = Number(localStorage.getItem('subtab:' + view.id) || '0');
  if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) idx = 0;
  subtabSelect(view, cards, items, idx, bar);
}

function buildAllSubtabs() {
  document.querySelectorAll('#views .view').forEach(buildSubtabs);
}

/* Rebuild when the card list changes (merge/layout changes happen after load) */
let subtabTick = null;
function scheduleSubtabs() {
  clearTimeout(subtabTick);
  subtabTick = setTimeout(buildAllSubtabs, 120);
}

document.addEventListener('DOMContentLoaded', () => {
  setTimeout(buildAllSubtabs, 2000);
  setTimeout(buildAllSubtabs, 3000);
  const views = document.getElementById('views');
  if (views) new MutationObserver(scheduleSubtabs).observe(views, { childList: true });
});

// Rebuild the page we just switched to (keeps the saved selection).
if (typeof window.switchTab === 'function' && !window.__subtabsWrapped) {
  const inner = window.switchTab;
  window.switchTab = function (name) {
    inner(name);
    const view = document.getElementById('view_' + name);
    if (view) setTimeout(() => buildSubtabs(view), 40);
    closeSidebar();
  };
  window.__subtabsWrapped = true;
}

setTimeout(buildAllSubtabs, 2600);
