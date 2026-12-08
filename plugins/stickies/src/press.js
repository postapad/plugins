// Tap and long-press recognizer for one element. Timers are injected so it can be tested.
export function createPress({ onLong, setTimer, clearTimer, onBusy = () => {}, delay = 500, slop = 10 }) {
  let timer = null;
  let start = null;
  let fired = false;

  const end = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (start) onBusy(false);
    start = null;
  };
  const fire = () => {
    timer = null;
    if (!fired) {
      fired = true;
      onLong();
    }
  };
  return {
    down(x, y) {
      end();
      fired = false;
      start = { x, y };
      onBusy(true);
      timer = setTimer(fire, delay);
    },
    move(x, y) {
      if (start && Math.hypot(x - start.x, y - start.y) > slop) end();
    },
    up: end,
    cancel: end,
    /** The context-menu gesture (also what Android sends for a long press). Returns true when handled. */
    contextMenu() {
      end();
      if (!fired) {
        fired = true;
        onLong();
      }
      return true;
    },
    /** A click or keyboard activation; false means "swallow it, a long press just happened". */
    click() {
      if (fired) {
        fired = false;
        return false;
      }
      return true;
    },
  };
}
