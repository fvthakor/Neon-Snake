// Tiny event bus. The core game emits lifecycle events; features listen and stay out of the core.
//
//   bus.on('step', h => ...)          -> returns an "off" function
//   bus.emit('step', head)            -> calls every listener
//   bus.collect('hudTags')            -> calls every listener, returns their non-empty results as an array
//
// Core events (see index.html):
//   newGame                 a single-player round starts
//   step (head)             the player moved one cell (single player, state 'play')
//   tick (dt)               every frame while state is 'play' (seconds)
//   frame (dt, now, t, on)  every frame, for drawing; t = 0..1 between steps, on = a round is showing
//   minimap (M)             the minimap is drawing; M has helpers to draw on it
//   hudTags                 collect: short strings for the status line under the score
export function createBus() {
  const map = new Map();
  const list = e => map.get(e) || (map.set(e, []), map.get(e));
  return {
    on(e, fn) { list(e).push(fn); return () => { const l = list(e), i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }; },
    emit(e, ...a) { for (const fn of list(e)) fn(...a); },
    collect(e, ...a) { const out = []; for (const fn of list(e)) { const v = fn(...a); if (v) out.push(v); } return out; },
  };
}
