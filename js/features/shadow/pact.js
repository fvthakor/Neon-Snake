// The Pact: a small banner where the Shadow offers a deal. Accept / Refuse by button or Y / N.
// It answers "refuse" by itself after a few seconds.
//
//   const pact = createPact()
//   pact.offer(text, secs, pick => {})   pick is true (accept) or false (refuse)
//   pact.close()

export function createPact() {
  const el = document.createElement('div'); el.id = 'shadowPact'; el.hidden = true; el.setAttribute('role', 'alertdialog');
  el.innerHTML = '<p></p><div><button data-p="1">Accept <kbd>Y</kbd></button><button data-p="0">Refuse <kbd>N</kbd></button></div><i></i>';
  document.body.appendChild(el);
  const style = document.createElement('style');
  style.textContent = `#shadowPact{position:fixed;left:50%;top:22%;transform:translateX(-50%);z-index:40;width:min(92vw,380px);padding:14px 16px 12px;border-radius:14px;
      background:rgba(6,20,30,.92);border:1px solid #4ad8ff;box-shadow:0 0 30px rgba(74,216,255,.35);color:#dff6ff;text-align:center;font:500 14px/1.4 system-ui,sans-serif}
    #shadowPact p{margin:0 0 10px}#shadowPact b{color:#4ad8ff}
    #shadowPact div{display:flex;gap:10px;justify-content:center}
    #shadowPact button{min-height:40px;padding:6px 16px;border-radius:10px;border:1px solid #4ad8ff;background:transparent;color:#dff6ff;font:700 14px system-ui,sans-serif;cursor:pointer}
    #shadowPact button[data-p="1"]{background:#4ad8ff;color:#04202c}
    #shadowPact kbd{font:600 11px system-ui;opacity:.7;margin-left:4px}
    #shadowPact i{display:block;height:3px;margin-top:10px;border-radius:2px;background:#4ad8ff;transform-origin:left;animation:pactT linear forwards}
    @keyframes pactT{to{transform:scaleX(0)}}`;
  document.head.appendChild(style);
  let cb = null, timer = 0;
  const done = v => { if (!cb) return; const f = cb; close(); f(v); };
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { e.stopPropagation(); done(b.dataset.p === '1'); } });
  addEventListener('keydown', e => {
    if (!cb) return; const k = e.key.toLowerCase();
    if (k === 'y' || k === 'n') { e.preventDefault(); e.stopPropagation(); done(k === 'y'); }
  }, true);
  function offer(html, secs, pick) {
    close(); cb = pick; el.querySelector('p').innerHTML = html;
    const bar = el.querySelector('i'); bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = ''; bar.style.animationDuration = secs + 's';
    el.hidden = false; timer = setTimeout(() => done(false), secs * 1000);
  }
  function close() { cb = null; clearTimeout(timer); el.hidden = true; }
  return { offer, close, get open() { return !!cb; } };
}
