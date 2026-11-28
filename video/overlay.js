/*
 * Caption band for the demo video. The recorder adds this script to every page
 * it films, the live site included, so captions and the keys being pressed are
 * part of the picture. It is not part of the product and is never deployed.
 *
 *   window.__gh.caption(label, text)   set the caption (fades between captions)
 *   window.__gh.key(name)              flash a key cap, e.g. "Enter"
 */
(() => {
  if (window.__gh) return;

  const BAND_PX = 96;
  const STORE = '__gh_caption';
  let state = { label: '', text: '' };
  try {
    const saved = sessionStorage.getItem(STORE);
    if (saved) state = JSON.parse(saved);
  } catch {
    /* A page without storage: captions are set again after each load. */
  }

  let band = null;
  let labelEl = null;
  let textEl = null;
  let keysEl = null;

  const CSS = `
#gh-band {
  position: fixed; left: 0; right: 0; bottom: 0; height: ${BAND_PX}px; z-index: 2147483647;
  display: grid; grid-template-columns: 11rem 1fr 9.5rem; align-items: center; column-gap: 1.5rem;
  padding: 0 2rem; box-sizing: border-box;
  background: #020604; border-top: 2px solid #6cf497;
  box-shadow: 0 -12px 28px rgb(2 6 4 / 0.85);
  font-family: 'IBM Plex Mono', ui-monospace, 'DejaVu Sans Mono', monospace;
  font-variant-ligatures: none; -webkit-font-smoothing: antialiased;
}
#gh-band .gh-label {
  color: #6cf497; font-size: 0.8125rem; line-height: 1.2rem; font-weight: 600;
  letter-spacing: 0.14em; text-transform: uppercase;
}
#gh-band .gh-text {
  color: #eafff0; font-size: 1.3125rem; line-height: 1.9rem; font-weight: 400;
  transition: opacity 160ms linear; text-wrap: balance;
}
#gh-band .gh-keys { display: flex; justify-content: flex-end; gap: 0.5rem; min-height: 2.25rem; }
#gh-band .gh-key {
  color: #020604; background: #6cf497; font-size: 1rem; line-height: 2.25rem; font-weight: 600;
  padding: 0 0.8rem; border-radius: 4px; transition: opacity 260ms linear;
}
`;

  function build() {
    if (band !== null || document.body === null) return;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    band = document.createElement('div');
    band.id = 'gh-band';
    band.setAttribute('aria-hidden', 'true');
    labelEl = document.createElement('div');
    labelEl.className = 'gh-label';
    textEl = document.createElement('div');
    textEl.className = 'gh-text';
    keysEl = document.createElement('div');
    keysEl.className = 'gh-keys';
    band.append(labelEl, textEl, keysEl);
    document.body.appendChild(band);
    // Keep the page's own content clear of the band.
    document.body.style.paddingBottom = `${BAND_PX}px`;
    document.documentElement.style.scrollPaddingBottom = `${BAND_PX + 24}px`;
    labelEl.textContent = state.label;
    textEl.textContent = state.text;
  }

  let swap = 0;
  function caption(label, text) {
    state = { label, text };
    try {
      sessionStorage.setItem(STORE, JSON.stringify(state));
    } catch {
      /* see above */
    }
    build();
    if (band === null) return;
    const mine = ++swap;
    textEl.style.opacity = '0';
    setTimeout(() => {
      if (mine !== swap) return;
      labelEl.textContent = label;
      textEl.textContent = text;
      textEl.style.opacity = '1';
    }, 170);
  }

  function key(name) {
    build();
    if (band === null) return;
    const cap = document.createElement('span');
    cap.className = 'gh-key';
    cap.textContent = name;
    keysEl.replaceChildren(cap);
    setTimeout(() => {
      cap.style.opacity = '0';
    }, 520);
    setTimeout(() => {
      if (cap.parentNode === keysEl) keysEl.removeChild(cap);
    }, 800);
  }

  window.__gh = { caption, key, bandPx: BAND_PX };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
