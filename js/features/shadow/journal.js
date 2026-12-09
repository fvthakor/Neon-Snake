// Shadow Journal: torn pages you find by beating the Shadow, plus what it knows about you.
// Adds a "Shadow Journal" item to the account menu and its own panel.
//
//   const journal = createJournal(G, brain, { onComplete })
//   journal.addShard(n, x, y)   finds pages; calls onComplete once all are found
//   journal.open() · journal.close() · journal.render()

import { FORMS, PAGES, REVEAL, formAt, nextForm } from './config.js';

const EYE = '<svg viewBox="0 0 24 24"><path d="M12 5C6.5 5 2.7 9.4 1.5 12c1.2 2.6 5 7 10.5 7s9.3-4.4 10.5-7C21.3 9.4 17.5 5 12 5zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9zm0-2.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/></svg>';

export function createJournal(G, brain, { onComplete } = {}) {
  const mem = brain.mem;
  const pages = () => Math.min(PAGES.length, mem.shards);
  let unseen = 0;

  // ---------- menu item ----------
  const item = document.createElement('button');
  item.setAttribute('role', 'menuitem'); item.id = 'shadowBtn'; item.setAttribute('aria-label', 'Shadow Journal');
  item.innerHTML = EYE + '<span>Shadow Journal</span><span class="val dv" id="shadowVal"></span><b class="badge" id="shadowBadge"></b>';
  const anchor = document.getElementById('trophyBtn');
  if (anchor) anchor.after(item);
  item.addEventListener('click', () => open());

  // ---------- panel ----------
  const box = document.createElement('div'); box.id = 'shadowJournal'; box.hidden = true;
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Shadow Journal');
  document.body.appendChild(box);
  const style = document.createElement('style');
  style.textContent = `#shadowJournal{position:fixed;inset:0;z-index:60;display:grid;place-items:center;background:rgba(4,0,10,.72);backdrop-filter:blur(3px)}
    #shadowJournal[hidden]{display:none}
    #shadowJournal .sj{width:min(94vw,460px);max-height:86vh;overflow:auto;padding:18px 18px 14px;border-radius:16px;background:#0e0718;border:1px solid #5a3a8a;
      box-shadow:0 0 40px rgba(138,74,255,.3);color:#e6dcff;font:400 14px/1.45 system-ui,sans-serif}
    #shadowJournal h2{margin:0 0 2px;font:800 20px system-ui;letter-spacing:.12em;color:#c9a6ff;text-transform:uppercase}
    #shadowJournal .sub{margin:0 0 12px;color:#9a86c0;font-size:12px}
    #shadowJournal .stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px}
    #shadowJournal .stats div{padding:8px;border-radius:10px;background:#1a0f2a;text-align:center}
    #shadowJournal .stats b{display:block;font-size:18px;color:#fff}
    #shadowJournal .stats small{color:#9a86c0;font-size:11px}
    #shadowJournal h3{margin:12px 0 6px;font:700 12px system-ui;letter-spacing:.1em;text-transform:uppercase;color:#9a86c0}
    #shadowJournal .forms{display:flex;flex-direction:column;gap:5px}
    #shadowJournal .form{display:flex;gap:10px;align-items:baseline;padding:6px 10px;border-radius:9px;background:#150b22}
    #shadowJournal .form.now{outline:1px solid #ff2448}
    #shadowJournal .form b{min-width:70px;color:#fff}
    #shadowJournal .form small{color:#a99ac8}
    #shadowJournal .form.lock b,#shadowJournal .form.lock small{color:#4e3e6a}
    #shadowJournal ol{margin:0;padding-left:24px}
    #shadowJournal li{margin:3px 0;font-style:italic;color:#ddd0ff}
    #shadowJournal li.lock{font-style:normal;color:#4e3e6a;letter-spacing:.3em}
    #shadowJournal .reveal{margin-top:10px;padding:10px 12px;border-radius:10px;background:#21102e;border:1px solid #ffd23a;color:#ffe9a8}
    #shadowJournal .close{display:block;margin:14px auto 0;min-height:40px;padding:6px 26px;border-radius:10px;border:1px solid #8a5ac8;background:transparent;color:#e6dcff;font:700 14px system-ui;cursor:pointer}`;
  document.head.appendChild(style);
  box.addEventListener('click', e => { if (e.target === box || e.target.closest('.close')) close(); });
  addEventListener('keydown', e => { if (!box.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }, true);

  function render() {
    const p = pages(), cur = formAt(mem.meetings), nx = nextForm(mem.meetings);
    const known = Object.entries(mem.tricks).filter(([, n]) => n >= 2).map(([k]) => k + 's');
    box.innerHTML = `<div class="sj">
      <h2>Shadow Journal</h2><p class="sub">${p}/${PAGES.length} pages found · trick the Shadow to tear out another</p>
      <div class="stats">
        <div><b>${Math.round(brain.reads * 100)}%</b><small>reads your turns</small></div>
        <div><b>${mem.meetings}</b><small>meetings</small></div>
        <div><b>${mem.belly}</b><small>your coins inside it</small></div>
      </div>
      <h3>Forms</h3><div class="forms">${FORMS.map(F => {
        const got = mem.meetings >= F.at, isNext = nx && F.id === nx.id;
        if (got) return `<div class="form${F.id === cur.id ? ' now' : ''}"><b>${F.name}</b><small>${F.power}</small></div>`;
        return `<div class="form lock"><b>???</b><small>${isNext ? 'appears in ' + (F.at - mem.meetings) + ' more meeting' + (F.at - mem.meetings > 1 ? 's' : '') : '· · ·'}</small></div>`;
      }).join('')}</div>
      <h3>What it learned</h3><p class="sub" style="margin:0">${known.length ? 'It now avoids ' + known.join(' and ') + ' when it charges.' : 'Nothing about the board yet. Lure it into walls and saws.'}${mem.lair ? ' It rises where you last fell.' : ''}</p>
      <h3>Pages</h3><ol>${PAGES.map((t, i) => i < p ? `<li>${t}</li>` : '<li class="lock">· · · · ·</li>').join('')}</ol>
      ${p >= PAGES.length ? `<div class="reveal">${REVEAL}<br><b>Shadow skin unlocked · Mirror hunts unlocked</b></div>` : ''}
      <button class="close">Close</button></div>`;
  }
  function badge() {
    const v = document.getElementById('shadowVal'), b = document.getElementById('shadowBadge');
    if (v) v.textContent = pages() + '/' + PAGES.length;
    if (b) b.textContent = unseen ? unseen : '';
  }
  function open() { unseen = 0; badge(); render(); box.hidden = false; box.querySelector('.close').focus(); }
  function close() { box.hidden = true; }

  function addShard(n, x, y) {
    const before = pages(); mem.shards += n; const after = pages();
    if (after > before) {
      unseen += after - before; badge();
      G.toast('Journal page ' + after + '/' + PAGES.length + ' · “' + PAGES[after - 1] + '”');
      if (x != null) G.later(() => G.popup(x, y, 'TORN PAGE ' + after + '/' + PAGES.length, '#c9a6ff', 1.1), 600);
      if (after >= PAGES.length && before < PAGES.length) onComplete?.();
    }
    brain.save();
  }
  badge();
  return { addShard, open, close, render, get pages() { return pages(); }, get complete() { return pages() >= PAGES.length; } };
}
