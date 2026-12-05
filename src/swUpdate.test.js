import fs from 'fs';
import path from 'path';
import {
  APPLY_TIMEOUT_MS,
  BUILD_QUERY_TIMEOUT_MS,
  CHECK_INTERVAL_MS,
  INTENT_WINDOW_MS,
  RELOAD_GUARD_KEY,
  RELOAD_GUARD_MS,
  SW_UPDATE_STATUS as S,
  createUpdateController,
} from './swUpdate';

// Pure tests with fake service-worker objects: no browser worker, no network, no Firebase.

const makeWorker = (state = 'installed') => {
  const w = new EventTarget();
  w.state = state;
  w.postMessage = jest.fn();
  w.setState = (next) => { w.state = next; w.dispatchEvent(new Event('statechange')); };
  return w;
};
const makeRegistration = ({ waiting = null, installing = null } = {}) => {
  const r = new EventTarget();
  r.waiting = waiting;
  r.installing = installing;
  r.update = jest.fn(() => Promise.resolve());
  r.startInstall = (worker) => { r.installing = worker; r.dispatchEvent(new Event('updatefound')); };
  return r;
};
const makeContainer = (controller = {}) => {
  const c = new EventTarget();
  c.controller = controller;
  c.changeController = () => { c.controller = {}; c.dispatchEvent(new Event('controllerchange')); };
  return c;
};
const makeDoc = (visibilityState = 'hidden') => {
  const d = new EventTarget();
  d.visibilityState = visibilityState;
  d.show = () => { d.visibilityState = 'visible'; d.dispatchEvent(new Event('visibilitychange')); };
  d.hide = () => { d.visibilityState = 'hidden'; d.dispatchEvent(new Event('visibilitychange')); };
  return d;
};
const makeStorage = (initial = {}) => {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
};

const MIN = 60 * 1000;

function setup(over = {}) {
  const clock = { t: 1_000_000_000 };
  const online = { value: true };
  const reload = jest.fn();
  const container = 'container' in over ? over.container : makeContainer();
  const doc = makeDoc();
  const storage = 'storage' in over ? over.storage : makeStorage();
  const logger = { debug: jest.fn() };
  const controller = createUpdateController({ serviceWorker: container, document: doc, storage, reload, now: () => clock.t, isOnline: () => online.value, logger, ...(over.opts || {}) });
  return { clock, online, reload, container, doc, storage, logger, controller };
}
const waitingSetup = (over) => {
  const ctx = setup(over);
  const waiting = makeWorker('installed');
  const registration = makeRegistration({ waiting });
  ctx.controller.attach(registration);
  return { ...ctx, waiting, registration };
};

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

describe('waiting-worker detection', () => {
  test('a worker already waiting at registration (with an existing controller) makes an update available — and activates nothing', () => {
    const { controller, waiting } = waitingSetup();
    expect(controller.getState().status).toBe(S.AVAILABLE);
    expect(waiting.postMessage).not.toHaveBeenCalled();
  });

  test('a new worker that finishes installing later (updatefound -> installed) makes an update available', () => {
    const { controller } = setup();
    const registration = makeRegistration();
    controller.attach(registration);
    expect(controller.getState().status).toBe(S.IDLE);
    const worker = makeWorker('installing');
    registration.startInstall(worker);
    expect(controller.getState().status).toBe(S.IDLE); // still installing
    worker.setState('installed');
    expect(controller.getState().status).toBe(S.AVAILABLE);
  });

  test('the very first install (no controller yet) is NOT an update: no prompt, and the clientsClaim controllerchange neither prompts nor reloads', () => {
    const { controller, container, reload } = setup({ container: makeContainer(null) });
    const registration = makeRegistration();
    controller.attach(registration);
    const worker = makeWorker('installing');
    registration.startInstall(worker);
    worker.setState('installed');
    expect(controller.getState().status).toBe(S.IDLE);
    container.changeController(); // the first worker claiming the page
    expect(controller.getState().status).toBe(S.IDLE);
    expect(reload).not.toHaveBeenCalled();
    // later updates are still detected once the page is controlled
    const next = makeWorker('installing');
    registration.startInstall(next);
    next.setState('installed');
    expect(controller.getState().status).toBe(S.AVAILABLE);
  });

  test('a waiting worker that becomes redundant withdraws the prompt', () => {
    const { controller, waiting } = waitingSetup();
    waiting.setState('redundant');
    expect(controller.getState().status).toBe(S.IDLE);
  });

  test('NO waiting worker: idle, and refresh() does nothing (no message, no reload)', () => {
    const { controller, reload } = setup();
    controller.attach(makeRegistration());
    expect(controller.getState().status).toBe(S.IDLE);
    controller.refresh();
    expect(controller.getState().status).toBe(S.IDLE);
    expect(reload).not.toHaveBeenCalled();
  });

  test('a dismissed prompt reappears for a NEWER waiting worker, not for the same one', () => {
    const { controller, registration, waiting } = waitingSetup();
    controller.dismiss();
    expect(controller.getState().dismissed).toBe(true);
    waiting.setState('installed'); // the same worker reporting again
    expect(controller.getState().dismissed).toBe(true);
    const newer = makeWorker('installing');
    registration.startInstall(newer);
    newer.setState('installed');
    expect(controller.getState().dismissed).toBe(false);
    expect(controller.getState().status).toBe(S.AVAILABLE);
  });

  test('an environment without service workers is inert and never throws', () => {
    const c = createUpdateController({ serviceWorker: null, document: null, storage: null, reload: jest.fn() });
    expect(c.getState().status).toBe(S.IDLE);
    expect(() => { c.attach(undefined); c.refresh(); c.dismiss(); c.destroy(); }).not.toThrow();
  });
});

describe('user-triggered activation', () => {
  test('nothing is activated on load, on visibility, or with the passage of time — only the visitor\'s click sends SKIP_WAITING', () => {
    const { controller, waiting, doc, clock } = waitingSetup();
    clock.t += 10 * 60 * MIN;
    doc.show(); doc.hide(); doc.show();
    jest.advanceTimersByTime(24 * 60 * MIN);
    expect(waiting.postMessage).not.toHaveBeenCalled();
    controller.refresh();
    expect(waiting.postMessage).toHaveBeenCalledTimes(1);
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(controller.getState().status).toBe(S.APPLYING);
  });

  test('clicking twice sends only one message', () => {
    const { controller, waiting } = waitingSetup();
    controller.refresh();
    controller.refresh();
    expect(waiting.postMessage).toHaveBeenCalledTimes(1);
  });

  test('the click activates the CURRENT waiting worker (a newer update may have replaced the one first reported)', () => {
    const { controller, registration, waiting } = waitingSetup();
    const newer = makeWorker('installed');
    registration.waiting = newer;
    controller.refresh();
    expect(newer.postMessage).toHaveBeenCalledTimes(1);
    expect(waiting.postMessage).not.toHaveBeenCalled();
  });

  test('if the waiting worker vanished before the click, an error is shown and nothing reloads', () => {
    const { controller, registration, reload } = waitingSetup();
    registration.waiting = null;
    // the candidate reference is the only remaining one: make it fail like a dead worker
    const dead = makeWorker('installed');
    dead.postMessage = jest.fn(() => { throw new Error('InvalidStateError'); });
    registration.waiting = dead;
    controller.refresh();
    expect(controller.getState().status).toBe(S.ERROR);
    expect(controller.getState().message).toMatch(/no longer available/i);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('controller changes', () => {
  test('after the visitor\'s click, the controller change reloads the page exactly once and records the reload guard', () => {
    const { controller, container, reload, storage, clock } = waitingSetup();
    controller.refresh();
    expect(reload).not.toHaveBeenCalled(); // not before the controller actually changes
    container.changeController();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.map.get(RELOAD_GUARD_KEY)).toBe(String(clock.t));
  });

  test('repeated controllerchange events still reload once', () => {
    const { controller, container, reload } = waitingSetup();
    controller.refresh();
    container.changeController();
    container.changeController();
    container.changeController();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test('a controller change this tab did NOT ask for (another tab updated) never reloads by itself: it shows the prompt, and reloads only on click', () => {
    const { controller, container, reload } = waitingSetup();
    container.changeController();
    expect(controller.getState().status).toBe(S.STALE);
    expect(reload).not.toHaveBeenCalled();
    controller.refresh();
    expect(reload).toHaveBeenCalledTimes(1);
    controller.refresh();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('reload-loop prevention', () => {
  test('a reload recorded moments ago blocks another one: manual-reload message, no reload; allowed again after the guard window', () => {
    const { controller, container, reload, clock } = waitingSetup({ storage: makeStorage({ [RELOAD_GUARD_KEY]: String(1_000_000_000 - 1000) }) });
    controller.refresh();
    container.changeController();
    expect(reload).not.toHaveBeenCalled();
    expect(controller.getState().status).toBe(S.ERROR);
    expect(controller.getState().message).toMatch(/reload this page manually/i);
    clock.t += RELOAD_GUARD_MS + 1000;
    controller.refresh(); // retry from the error state
    container.changeController();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test('a guard timestamp in the FUTURE (the clock was moved back) does not block a legitimate update (found in a real-browser run)', () => {
    const { controller, container, reload } = waitingSetup({ storage: makeStorage({ [RELOAD_GUARD_KEY]: String(1_000_000_000 + 60 * MIN) }) });
    controller.refresh();
    container.changeController();
    expect(controller.getState().status).toBe(S.APPLYING);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test('with sessionStorage unavailable (throws) the page still reloads at most once', () => {
    const storage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    const { controller, container, reload } = waitingSetup({ storage });
    controller.refresh();
    expect(() => { container.changeController(); container.changeController(); }).not.toThrow();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test('a stale tab whose Refresh is clicked repeatedly reloads once, even when sessionStorage is blocked or missing', () => {
    for (const storage of [null, { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } }]) {
      const { controller, container, reload } = waitingSetup({ storage });
      container.changeController(); // another tab updated
      expect(controller.getState().status).toBe(S.STALE);
      controller.refresh();
      controller.refresh();
      controller.refresh();
      expect(reload).toHaveBeenCalledTimes(1);
    }
  });

  test('with no storage at all the page still reloads at most once', () => {
    const { controller, container, reload } = waitingSetup({ storage: null });
    controller.refresh();
    container.changeController();
    container.changeController();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test('if the controller never changes the apply times out with an accurate "taking longer" notice, nothing reloads, and the visitor can retry', () => {
    const { controller, container, waiting, reload } = waitingSetup();
    controller.refresh();
    jest.advanceTimersByTime(APPLY_TIMEOUT_MS + 1);
    expect(controller.getState().status).toBe(S.ERROR);
    expect(controller.getState().message).toMatch(/taking longer than expected/i);
    expect(controller.getState().message).not.toMatch(/close other tabs/i);
    expect(reload).not.toHaveBeenCalled();
    controller.refresh(); // retry
    expect(waiting.postMessage).toHaveBeenCalledTimes(2);
    container.changeController();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test('a successful apply cancels the timeout (no late error after the reload was requested)', () => {
    const { controller, container } = waitingSetup();
    controller.refresh();
    container.changeController();
    jest.advanceTimersByTime(APPLY_TIMEOUT_MS * 5);
    expect(controller.getState().status).toBe(S.APPLYING);
    expect(controller.getState().message).toBeNull();
  });
});

describe('multiple tabs', () => {
  test('tab A applies: A reloads once; tab B (sharing the worker) is told to refresh but does NOT reload until its visitor clicks', () => {
    const container = makeContainer();
    const mk = () => {
      const ctx = setup({ container });
      const waiting = makeWorker('installed');
      ctx.controller.attach(makeRegistration({ waiting }));
      return { ...ctx, waiting };
    };
    const A = mk();
    const B = mk();
    expect(A.controller.getState().status).toBe(S.AVAILABLE);
    expect(B.controller.getState().status).toBe(S.AVAILABLE);
    A.controller.refresh();
    container.changeController(); // the shared worker took over: every tab sees it
    expect(A.reload).toHaveBeenCalledTimes(1);
    expect(B.reload).not.toHaveBeenCalled();
    expect(B.controller.getState().status).toBe(S.STALE);
    B.controller.refresh();
    expect(B.reload).toHaveBeenCalledTimes(1);
    expect(B.waiting.postMessage).not.toHaveBeenCalled(); // B never needed to message the worker
  });
});

// ---- the click is remembered for 60 s, in the clicked tab only (regression for the real-Chrome failure where the browser
// activated the worker after the 8 s notice: the page stayed on the old build with the prompt still showing) ----------
describe('Refresh intent window (late activation)', () => {
  const SEC = 1000;
  // move the injected clock AND the fake timers together (the controller consults both)
  const advance = (ctx, ms) => { ctx.clock.t += ms; jest.advanceTimersByTime(ms); };
  // what the browser does when the waiting worker takes over: it leaves "waiting", becomes active, the page's controller changes
  const activate = ({ registration, waiting, container }) => {
    registration.waiting = null;
    registration.active = waiting;
    waiting.setState('activating');
    container.changeController();
  };
  // the same takeover, but the page never receives the controllerchange event (a missed event)
  const activateSilently = ({ registration, waiting, container }) => {
    registration.waiting = null;
    registration.active = waiting;
    waiting.setState('activated');
    container.controller = {};
  };

  test('activation at 11 s (after the 8 s notice, inside the 60 s window): the clicked tab reloads exactly once', () => {
    const ctx = waitingSetup();
    const { controller, reload } = ctx;
    controller.refresh();
    advance(ctx, APPLY_TIMEOUT_MS + 1);
    expect(controller.getState().status).toBe(S.ERROR);
    expect(controller.getState().message).toMatch(/taking longer than expected/i);
    expect(controller.getState().message).not.toMatch(/close other tabs/i);
    expect(reload).not.toHaveBeenCalled();
    advance(ctx, 11 * SEC - (APPLY_TIMEOUT_MS + 1)); // t = 11 s
    activate(ctx);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(controller.getState().status).toBe(S.APPLYING); // reload requested: no stale error left behind
    expect(controller.getState().message).toBeNull();
    expect(jest.getTimerCount()).toBe(0); // the click is satisfied: the window timer is cancelled at once, not left to expire
    advance(ctx, 5 * INTENT_WINDOW_MS);
    ctx.container.changeController(); // a second event must not reload again
    expect(reload).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('the worker activated but its event was missed: at the 8 s notice the real state is reconciled and the tab reloads once', () => {
    const ctx = waitingSetup();
    ctx.controller.refresh();
    activateSilently(ctx); // no controllerchange delivered
    advance(ctx, APPLY_TIMEOUT_MS + 1);
    expect(ctx.reload).toHaveBeenCalledTimes(1);
    ctx.container.changeController(); // the event finally arrives: still one reload
    expect(ctx.reload).toHaveBeenCalledTimes(1);
  });

  test('no activation at all: "taking longer" at 8 s, a plain manual-reload instruction when the 60 s window ends, never an automatic reload, no network', () => {
    const ctx = waitingSetup();
    ctx.controller.refresh();
    advance(ctx, APPLY_TIMEOUT_MS + 1);
    expect(ctx.controller.getState().message).toMatch(/taking longer than expected/i);
    advance(ctx, INTENT_WINDOW_MS - APPLY_TIMEOUT_MS); // t = 60 s + 1 ms
    expect(ctx.controller.getState().status).toBe(S.ERROR);
    expect(ctx.controller.getState().message).toMatch(/reload this page/i);
    expect(ctx.controller.getState().message).not.toMatch(/close other tabs/i);
    expect(ctx.reload).not.toHaveBeenCalled();
    expect(ctx.registration.update).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
    ctx.controller.refresh(); // the visitor may still retry: a fresh click, a fresh window
    expect(ctx.waiting.postMessage).toHaveBeenCalledTimes(2);
    advance(ctx, 10 * SEC);
    activate(ctx);
    expect(ctx.reload).toHaveBeenCalledTimes(1);
  });

  test('activation AFTER the window expired: no automatic reload; the visitor gets the manual-reload instruction and one click reloads once', () => {
    const ctx = waitingSetup();
    ctx.controller.refresh();
    advance(ctx, INTENT_WINDOW_MS + 1);
    activate(ctx);
    expect(ctx.reload).not.toHaveBeenCalled();
    expect(ctx.controller.getState().status).toBe(S.STALE);
    expect(ctx.controller.getState().message).toMatch(/reload this page/i);
    ctx.controller.refresh();
    expect(ctx.reload).toHaveBeenCalledTimes(1);
    ctx.controller.refresh();
    expect(ctx.reload).toHaveBeenCalledTimes(1);
  });

  test('activated without any event and the window ends: stale "update available" becomes the manual-reload instruction, Refresh reloads once', () => {
    const ctx = waitingSetup();
    ctx.controller.refresh();
    advance(ctx, APPLY_TIMEOUT_MS + 1); // still waiting at this moment
    activateSilently(ctx);
    expect(ctx.reload).not.toHaveBeenCalled();
    advance(ctx, INTENT_WINDOW_MS);
    expect(ctx.controller.getState().status).toBe(S.STALE);
    expect(ctx.controller.getState().message).toMatch(/installed.*reload this page/i);
    ctx.controller.refresh();
    expect(ctx.reload).toHaveBeenCalledTimes(1);
  });

  test('the worker disappears: "no longer available" at the notice; when the window ends the stale update state is removed', () => {
    const a = waitingSetup();
    a.controller.refresh();
    a.registration.waiting = null;
    a.waiting.setState('redundant');
    advance(a, APPLY_TIMEOUT_MS + 1);
    expect(a.controller.getState().status).toBe(S.ERROR);
    expect(a.controller.getState().message).toMatch(/no longer available/i);
    expect(a.reload).not.toHaveBeenCalled();

    const b = waitingSetup();
    b.controller.refresh();
    advance(b, APPLY_TIMEOUT_MS + 1); // pending at the notice
    b.registration.waiting = null;
    b.waiting.setState('redundant'); // then discarded
    advance(b, INTENT_WINDOW_MS);
    expect(b.controller.getState().status).toBe(S.IDLE); // no stale prompt left on screen
    expect(b.controller.getState().message).toBeNull();
    expect(b.reload).not.toHaveBeenCalled();
  });

  test('multi-tab isolation: only the tab that was clicked reloads, even when the browser is slow; other tabs never reload by themselves', () => {
    const container = makeContainer();
    const mk = () => {
      const ctx = setup({ container });
      const waiting = makeWorker('installed');
      const registration = makeRegistration({ waiting });
      ctx.controller.attach(registration);
      return { ...ctx, waiting, registration, container };
    };
    const A = mk();
    const B = mk();
    A.controller.refresh();
    advance(A, APPLY_TIMEOUT_MS + 1); // A's notice; B has no click and no timers of its own
    B.clock.t = A.clock.t;
    expect(B.controller.getState().status).toBe(S.AVAILABLE);
    expect(B.controller.getState().message).toBeNull();
    activate(A); // the shared worker takes over at ~8 s: every tab gets the event
    expect(A.reload).toHaveBeenCalledTimes(1);
    expect(B.reload).not.toHaveBeenCalled();
    expect(B.controller.getState().status).toBe(S.STALE);
    expect(B.controller.getState().message).toBeNull(); // B's visitor never clicked: the ordinary "New version available" prompt
    advance(B, 5 * INTENT_WINDOW_MS);
    expect(B.reload).not.toHaveBeenCalled();
    expect(B.waiting.postMessage).not.toHaveBeenCalled(); // B never messaged the worker
    B.controller.refresh();
    expect(B.reload).toHaveBeenCalledTimes(1);
  });

  test('a tab whose own click window already ended does not reload by itself either, and a tab never inherits another tab\'s click', () => {
    const container = makeContainer();
    const mk = () => {
      const ctx = setup({ container });
      const waiting = makeWorker('installed');
      ctx.controller.attach(makeRegistration({ waiting }));
      return { ...ctx, waiting };
    };
    const A = mk();
    const B = mk();
    A.controller.refresh();
    advance(A, INTENT_WINDOW_MS + 1); // A's window is over
    B.clock.t = A.clock.t;
    container.changeController();
    expect(A.reload).not.toHaveBeenCalled();
    expect(B.reload).not.toHaveBeenCalled();
    expect(A.controller.getState().status).toBe(S.STALE);
    expect(B.controller.getState().status).toBe(S.STALE);
  });

  test('reload-loop protection still applies to a late reload (a recent guard timestamp blocks it), and a late reload is never repeated', () => {
    const guarded = waitingSetup({ storage: makeStorage({ [RELOAD_GUARD_KEY]: String(1_000_000_000 - 1000) }) });
    guarded.controller.refresh();
    advance(guarded, APPLY_TIMEOUT_MS + 1);
    activate(guarded);
    expect(guarded.reload).not.toHaveBeenCalled();
    expect(guarded.controller.getState().status).toBe(S.ERROR);
    expect(guarded.controller.getState().message).toMatch(/reload this page manually/i);

    const open = waitingSetup();
    open.controller.refresh();
    advance(open, 20 * SEC);
    activate(open);
    open.container.changeController();
    open.container.changeController();
    expect(open.reload).toHaveBeenCalledTimes(1);
    expect(open.storage.getItem(RELOAD_GUARD_KEY)).not.toBeNull();
  });

  test('dismissing the notice does not cancel the click: a late activation still reloads once, and the later notice is shown again', () => {
    const ctx = waitingSetup();
    ctx.controller.refresh();
    ctx.controller.dismiss();
    expect(ctx.controller.getState().dismissed).toBe(true);
    advance(ctx, APPLY_TIMEOUT_MS + 1);
    expect(ctx.controller.getState().dismissed).toBe(false); // a problem notice must be visible
    advance(ctx, 5 * SEC);
    activate(ctx);
    expect(ctx.reload).toHaveBeenCalledTimes(1);
  });

  test('no timer exists before the click; exactly the notice and the window while pending; none after a reload or destroy()', () => {
    const ctx = waitingSetup();
    expect(jest.getTimerCount()).toBe(0);
    ctx.controller.refresh();
    expect(jest.getTimerCount()).toBe(2);
    ctx.controller.destroy();
    expect(jest.getTimerCount()).toBe(0);
    advance(ctx, 5 * INTENT_WINDOW_MS);
    expect(ctx.reload).not.toHaveBeenCalled();
    expect(ctx.controller.getState().status).toBe(S.APPLYING); // nothing moved after destroy
  });

  test('offline/visibility checks stay quiet while a click is pending, and resume once the window has ended', async () => {
    const ctx = waitingSetup({ opts: { intervalMs: 3 * SEC } }); // a check is "due" after 3 s
    ctx.controller.refresh();
    advance(ctx, 9 * SEC); // past the 8 s notice (so no "applying" flag), still inside the 60 s window
    ctx.doc.show();
    expect(ctx.registration.update).not.toHaveBeenCalled(); // the click is still pending: no check
    advance(ctx, INTENT_WINDOW_MS); // window over
    ctx.doc.hide(); ctx.doc.show();
    expect(ctx.registration.update).toHaveBeenCalledTimes(1);
    await Promise.resolve();
  });
});

describe('update checks (on return to the tab, throttled, no polling)', () => {
  test('a tab becoming visible checks for an update at most once per interval; hidden tabs and early returns do not', async () => {
    const { registration, doc, clock } = waitingSetup();
    doc.show();
    expect(registration.update).not.toHaveBeenCalled(); // registering just checked; wait one interval
    clock.t += CHECK_INTERVAL_MS - MIN;
    doc.hide(); doc.show();
    expect(registration.update).not.toHaveBeenCalled();
    clock.t += 2 * MIN;
    doc.hide();
    expect(registration.update).not.toHaveBeenCalled(); // hiding never checks
    doc.show();
    expect(registration.update).toHaveBeenCalledTimes(1);
    clock.t += CHECK_INTERVAL_MS - MIN;
    doc.hide(); doc.show();
    expect(registration.update).toHaveBeenCalledTimes(1);
    clock.t += CHECK_INTERVAL_MS;
    doc.hide(); doc.show();
    expect(registration.update).toHaveBeenCalledTimes(2);
    await Promise.resolve();
  });

  test('no timer or interval is ever created for polling', () => {
    const { doc, clock } = waitingSetup();
    for (let i = 0; i < 20; i += 1) { clock.t += 3 * 60 * MIN; doc.hide(); doc.show(); }
    expect(jest.getTimerCount()).toBe(0);
    const src = fs.readFileSync(path.join(__dirname, 'swUpdate.js'), 'utf8');
    expect(/setInterval/.test(src.split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n'))).toBe(false);
  });

  test('offline: no check is attempted (and offline use stays quiet); back online, the next visibility check runs', () => {
    const { registration, doc, clock, online } = waitingSetup();
    clock.t += 2 * CHECK_INTERVAL_MS;
    online.value = false;
    doc.show();
    expect(registration.update).not.toHaveBeenCalled();
    online.value = true;
    doc.hide(); doc.show();
    expect(registration.update).toHaveBeenCalledTimes(1);
  });

  test('a failing update check is swallowed, logged quietly, leaves the state alone, and backs off exponentially', async () => {
    const { controller, registration, clock, logger } = waitingSetup();
    registration.update.mockRejectedValueOnce(new Error('network down'));
    clock.t += CHECK_INTERVAL_MS + 1;
    const first = await controller.checkForUpdate();
    expect(first).toBe(false);
    expect(logger.debug).toHaveBeenCalled();
    expect(controller.getState().status).toBe(S.AVAILABLE); // an unrelated available update is unaffected
    clock.t += CHECK_INTERVAL_MS + 1; // one normal interval is no longer enough after a failure
    expect(await controller.checkForUpdate()).toBe(false);
    expect(registration.update).toHaveBeenCalledTimes(1);
    clock.t += CHECK_INTERVAL_MS; // two intervals since the failure
    expect(await controller.checkForUpdate()).toBe(true);
    expect(registration.update).toHaveBeenCalledTimes(2);
    clock.t += CHECK_INTERVAL_MS + 1; // success reset the back-off
    expect(await controller.checkForUpdate()).toBe(true);
    expect(registration.update).toHaveBeenCalledTimes(3);
  });

  test('update() throwing synchronously is handled too', async () => {
    const { controller, registration, clock } = waitingSetup();
    registration.update.mockImplementationOnce(() => { throw new Error('boom'); });
    clock.t += CHECK_INTERVAL_MS + 1;
    await expect(controller.checkForUpdate()).resolves.toBe(false);
  });

  test('no check while an update is being applied, or after another tab already updated', async () => {
    const a = waitingSetup();
    a.controller.refresh();
    a.clock.t += 5 * CHECK_INTERVAL_MS;
    await a.controller.checkForUpdate();
    expect(a.registration.update).not.toHaveBeenCalled();
    const b = waitingSetup();
    b.container.changeController();
    b.clock.t += 5 * CHECK_INTERVAL_MS;
    await b.controller.checkForUpdate();
    expect(b.registration.update).not.toHaveBeenCalled();
  });

  test('destroy() removes every listener: later visibility or controller events do nothing', () => {
    const { controller, registration, doc, container, clock, reload } = waitingSetup();
    controller.destroy();
    clock.t += 3 * CHECK_INTERVAL_MS;
    doc.show();
    container.changeController();
    expect(registration.update).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('returning to the tab', () => {
  const makeWin = () => {
    const w = new EventTarget();
    w.fire = (type, props = {}) => { const e = new Event(type); Object.assign(e, props); w.dispatchEvent(e); };
    return w;
  };

  test('focus, coming back online and a back/forward-cache restore each check for an update (throttled); a normal pageshow does not', () => {
    const win = makeWin();
    const { controller, clock } = setup({ opts: { window: win } });
    const registration = makeRegistration();
    controller.attach(registration);
    clock.t += CHECK_INTERVAL_MS + 1;
    win.fire('focus');
    expect(registration.update).toHaveBeenCalledTimes(1);
    win.fire('online');
    expect(registration.update).toHaveBeenCalledTimes(1); // throttled
    clock.t += CHECK_INTERVAL_MS + 1;
    win.fire('pageshow', { persisted: false });
    expect(registration.update).toHaveBeenCalledTimes(1);
    win.fire('pageshow', { persisted: true });
    expect(registration.update).toHaveBeenCalledTimes(2);
    clock.t += CHECK_INTERVAL_MS + 1;
    win.fire('online');
    expect(registration.update).toHaveBeenCalledTimes(3);
  });

  test('a dismissed notice is shown again when the visitor returns to the tab, and returning activates nothing', () => {
    const { controller, doc, waiting, reload } = waitingSetup();
    controller.dismiss();
    expect(controller.getState().dismissed).toBe(true);
    doc.hide(); doc.show();
    expect(controller.getState()).toMatchObject({ status: S.AVAILABLE, dismissed: false });
    expect(waiting.postMessage).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('build query (no notice when the page already runs the new build)', () => {
  const flush = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };
  // a MessageChannel stand-in: what is posted on port2 (the worker's end) arrives at port1 (the page's end)
  const createChannel = () => {
    const port1 = { onmessage: null, close: jest.fn() };
    const port2 = { postMessage: (data) => { if (port1.onmessage) port1.onmessage({ data }); } };
    return { port1, port2 };
  };
  // a worker that answers GET_BUILD_ID with `buildId`; undefined = never answers (a worker from an older build)
  const buildWorker = (buildId) => {
    const w = makeWorker('installed');
    w.postMessage = jest.fn((msg, ports) => {
      if (msg && msg.type === 'GET_BUILD_ID' && buildId !== undefined) ports[0].postMessage({ buildId });
    });
    return w;
  };
  const run = (waiting) => {
    const ctx = setup({ opts: { currentBuildId: 'main.bbbb.js', createChannel } });
    const registration = makeRegistration({ waiting });
    ctx.controller.attach(registration);
    return { ...ctx, registration };
  };

  test('the waiting worker holds the build this page already runs: no notice, and nothing is activated', async () => {
    const worker = buildWorker('main.bbbb.js');
    const { controller } = run(worker);
    await flush();
    expect(controller.getState().status).toBe(S.IDLE);
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    expect(worker.postMessage.mock.calls[0][0]).toEqual({ type: 'GET_BUILD_ID' }); // never SKIP_WAITING
  });

  test('the waiting worker holds a NEWER build: the notice is shown', async () => {
    const { controller } = run(buildWorker('main.cccc.js'));
    await flush();
    expect(controller.getState().status).toBe(S.AVAILABLE);
  });

  test('a worker that never answers (an older build) is treated as a real update after the query timeout', async () => {
    const { controller } = run(buildWorker(undefined));
    await flush();
    expect(controller.getState().status).toBe(S.IDLE); // still asking
    jest.advanceTimersByTime(BUILD_QUERY_TIMEOUT_MS + 1);
    await flush();
    expect(controller.getState().status).toBe(S.AVAILABLE);
    expect(jest.getTimerCount()).toBe(0);
  });

  test('another tab activated a worker with this page\'s build: no "refresh" notice; a different build still asks this visitor; never a reload', async () => {
    const same = run(null);
    same.container.controller = buildWorker('main.bbbb.js');
    same.container.dispatchEvent(new Event('controllerchange'));
    await flush();
    expect(same.controller.getState().status).toBe(S.IDLE);

    const other = run(null);
    other.container.controller = buildWorker('main.dddd.js');
    other.container.dispatchEvent(new Event('controllerchange'));
    await flush();
    expect(other.controller.getState().status).toBe(S.STALE);
    expect(same.reload).not.toHaveBeenCalled();
    expect(other.reload).not.toHaveBeenCalled();
  });
});

describe('wiring and safety (static)', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, rel), 'utf8').replace(/\r\n/g, '\n');
  const code = (rel) => read(rel).split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');

  test('the page registers with the update controller and never calls skipWaiting itself', () => {
    const index = code('index.js');
    expect(index.includes('serviceWorkerRegistration.register({ onRegistration: swUpdate.attach });')).toBe(true);
    expect(/skipWaiting|SKIP_WAITING/.test(index)).toBe(false);
    expect(read('serviceWorkerRegistration.js').includes('config.onRegistration(registration)')).toBe(true);
  });

  test('SKIP_WAITING is posted from exactly ONE place in the app (the visitor-click path), and the worker only skips waiting on that message', () => {
    const files = fs.readdirSync(__dirname).filter((f) => /\.(js|jsx)$/.test(f) && !/\.test\./.test(f));
    const posters = files.filter((f) => /postMessage\(\s*\{\s*type:\s*'SKIP_WAITING'/.test(code(f)));
    expect(posters).toEqual(['swUpdate.js']);
    const sw = code('service-worker.js');
    expect((sw.match(/skipWaiting\(\)/g) || []).length).toBe(1);
    expect(/addEventListener\('message',[\s\S]*SKIP_WAITING[\s\S]*self\.skipWaiting\(\)/.test(sw)).toBe(true);
  });

  test('page loads are network-first with the precached shell as fallback, registered BEFORE the precache route; precache and image cache kept', () => {
    const sw = code('service-worker.js');
    expect(sw.includes('const PRECACHE_MANIFEST = self.__WB_MANIFEST;')).toBe(true);
    expect(sw.includes('precacheAndRoute(PRECACHE_MANIFEST);')).toBe(true);
    expect(sw.includes('matchShell: () => matchPrecache(SHELL_URL)')).toBe(true);
    expect(sw.includes('createHandlerBoundToURL')).toBe(false); // the precache-first page handler is gone
    const navRoute = sw.indexOf("request.mode !== 'navigate'");
    expect(navRoute).toBeGreaterThan(-1);
    expect(navRoute).toBeLessThan(sw.indexOf('precacheAndRoute(PRECACHE_MANIFEST);'));
    expect(sw.includes("cacheName: 'civic-voice-images'")).toBe(true);
    expect(/update\(\)|swUpdate|firestore|googleapis/i.test(sw)).toBe(false); // no data requests are routed or cached
  });

  test('the worker answers GET_BUILD_ID only on the port the page supplied, with the build from its precache manifest', () => {
    const sw = code('service-worker.js');
    expect(sw.includes('const BUILD_ID = buildIdFromManifest(PRECACHE_MANIFEST);')).toBe(true);
    expect(/GET_BUILD_ID' && event\.ports && event\.ports\[0\]\)\s*\{\s*event\.ports\[0\]\.postMessage\(\{ buildId: BUILD_ID \}\);/.test(sw)).toBe(true);
  });

  test('the push-notification worker and registration code are not touched by this change', () => {
    const swUpdateSrc = code('swUpdate.js') + code('UpdatePrompt.js');
    expect(/firebase|fcm|getToken|Notification|firebase-messaging-sw/i.test(swUpdateSrc)).toBe(false);
  });
});
