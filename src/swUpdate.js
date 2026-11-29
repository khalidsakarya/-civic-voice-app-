/**
 * User-controlled application updates for the Workbox service worker.
 *
 * Problem: the app is precached by Workbox, and a new worker only takes over after every tab is closed, so returning
 * visitors keep seeing old labels. `register()` was called without any update handling and nothing ever sent the
 * worker its SKIP_WAITING message.
 *
 * Behaviour (each point is covered by src/swUpdate.test.js):
 *   - A waiting worker is detected, both when one already exists at registration and when a new one finishes
 *     installing later. The very first install (no controller yet) is NOT an update and never shows a prompt.
 *   - Nothing is activated automatically. The waiting worker is told to skip waiting ONLY after the visitor clicks
 *     "Refresh" (refresh()). There is no skipWaiting on page load, on a timer, or on visibility.
 *   - After the visitor's click the page reloads once, when the controller actually changes. A reload guard
 *     (sessionStorage timestamp + an in-memory flag) makes a reload loop impossible.
 *   - The click is remembered for INTENT_WINDOW_MS (60 s) in the tab that was clicked, and ONLY in that tab. If the
 *     browser activates the worker late (after the 8 s APPLY_TIMEOUT_MS notice, still inside that window) this tab still
 *     reloads once. The timeout is only a notice: it reconciles the real state (still waiting / already active / gone)
 *     before deciding what to say. When the window ends the visitor gets a plain manual-reload instruction, and a stale
 *     "update available" state is removed when the worker no longer exists.
 *   - Another tab that sees the controller change it did not ask for does not reload (it could hold unsaved input);
 *     it shows the same prompt and reloads only when its own visitor clicks.
 *   - Update checks happen only when a tab becomes visible, at most once per interval (default 30 minutes), never on
 *     a timer, never while offline, and never while an update is being applied. A failing check is swallowed and backs
 *     off, so offline use and flaky networks stay quiet.
 *
 * Nothing here touches the Workbox caching, the push-notification worker, Firebase or any data.
 */

export const SW_UPDATE_STATUS = Object.freeze({
  IDLE: 'idle',
  AVAILABLE: 'available',
  APPLYING: 'applying',
  STALE: 'stale', // another tab already activated the new version; this tab only needs a reload
  ERROR: 'error',
});

export const CHECK_INTERVAL_MS = 30 * 60 * 1000;
export const MAX_BACKOFF_MS = 4 * 60 * 60 * 1000;
export const APPLY_TIMEOUT_MS = 8000;
export const INTENT_WINDOW_MS = 60 * 1000;
export const RELOAD_GUARD_MS = 15000;
export const RELOAD_GUARD_KEY = 'cv_sw_reload_at';

// Other open tabs do NOT hold an update back (skipWaiting ignores them), so no message tells the visitor to close tabs.
const MSG_APPLY_PENDING = 'The update is taking longer than expected. Keep this tab open: the page reloads automatically when it is ready.';
const MSG_STILL_PENDING = 'The update has not finished installing. Reload this page (Ctrl+R, Cmd+R or the reload button) to try again.';
const MSG_RELOAD_MANUAL = 'The update is installed. Reload this page (Ctrl+R, Cmd+R or the reload button) to finish.';
const MSG_NO_WAITING = 'The update is no longer available. Reload the page to check again.';
const MSG_RELOAD_BLOCKED = 'The update is installed. Please reload this page manually.';

const safeStorage = () => {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

/**
 * @param {object} [deps] every browser dependency is injectable for tests
 * @param {ServiceWorkerContainer|null} [deps.serviceWorker]
 * @param {Document|null} [deps.document]
 * @param {{ getItem: Function, setItem: Function }|null} [deps.storage]
 * @param {() => void} [deps.reload]
 * @param {() => number} [deps.now]
 * @param {() => boolean} [deps.isOnline]
 * @param {number} [deps.intervalMs]
 * @param {number} [deps.applyTimeoutMs]
 * @param {number} [deps.intentMs]
 * @param {number} [deps.guardMs]
 * @param {{ debug: Function }} [deps.logger]
 */
export function createUpdateController({
  serviceWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null,
  document: doc = typeof document !== 'undefined' ? document : null,
  storage = safeStorage(),
  reload = () => window.location.reload(),
  now = () => Date.now(),
  isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  intervalMs = CHECK_INTERVAL_MS,
  applyTimeoutMs = APPLY_TIMEOUT_MS,
  intentMs = INTENT_WINDOW_MS,
  guardMs = RELOAD_GUARD_MS,
  logger = console,
} = {}) {
  /** @type {{ status: string, message: string|null, dismissed: boolean }} */
  let state = { status: SW_UPDATE_STATUS.IDLE, message: null, dismissed: false };
  const listeners = new Set();
  let registration = null;
  let candidate = null; // the worker we reported as waiting
  let hadController = Boolean(serviceWorker && serviceWorker.controller);
  let applying = false;
  let reloading = false;
  let applyTimer = null;
  // The visitor's click in THIS tab (never shared with other tabs): which worker we asked, what controlled the page
  // then, until when the click still counts, and whether that window already ran out.
  let applyTarget = null;
  let controllerAtClick = null;
  let intentUntil = null;
  let intentTimer = null;
  let intentExpired = false;
  let lastAttemptAt = null;
  let failures = 0;
  let destroyed = false;
  const cleanups = [];

  const set = (patch) => {
    state = { ...state, ...patch };
    listeners.forEach((fn) => fn());
  };
  const getState = () => state;
  const subscribe = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  };

  const listen = (target, type, handler) => {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler);
    cleanups.push(() => target.removeEventListener(type, handler));
  };

  const markAvailable = (worker) => {
    if (destroyed || !hadController) return; // the first install is not an update
    const isNew = candidate !== worker;
    candidate = worker;
    if (state.status === SW_UPDATE_STATUS.APPLYING || state.status === SW_UPDATE_STATUS.STALE) return;
    set({ status: SW_UPDATE_STATUS.AVAILABLE, message: null, dismissed: isNew ? false : state.dismissed });
  };

  const watchInstalling = (worker) => {
    if (!worker) return;
    const onState = () => {
      if (worker.state === 'installed') markAvailable(worker);
      else if (worker.state === 'redundant' && candidate === worker && !applying) {
        candidate = null;
        if (state.status === SW_UPDATE_STATUS.AVAILABLE) set({ status: SW_UPDATE_STATUS.IDLE, message: null });
      }
    };
    listen(worker, 'statechange', onState);
    onState();
  };

  /** Call with the registration returned by navigator.serviceWorker.register(). */
  const attach = (reg) => {
    if (destroyed || !reg) return;
    registration = reg;
    lastAttemptAt = now(); // registering already checks for updates; the first visibility check waits one interval
    watchInstalling(reg.waiting); // reports it as available now, and withdraws the prompt if it later becomes redundant
    watchInstalling(reg.installing);
    listen(reg, 'updatefound', () => watchInstalling(reg.installing));
  };

  const reloadOnce = () => {
    if (reloading) return;
    let last = null;
    try {
      last = storage ? Number(storage.getItem(RELOAD_GUARD_KEY)) : null;
    } catch {
      last = null;
    }
    const age = now() - last;
    // A timestamp in the FUTURE (the clock was moved back) says nothing about how recent the last reload was, and
    // would otherwise block updates until the clock catches up; a real reload loop needs a consistent clock.
    if (last && Number.isFinite(last) && age >= 0 && age < guardMs) {
      // an update-triggered reload just happened: never reload again, whatever the browser reports
      set({ status: SW_UPDATE_STATUS.ERROR, message: MSG_RELOAD_BLOCKED, dismissed: false });
      return;
    }
    reloading = true; // in-memory guard, valid even when sessionStorage is unavailable
    try {
      if (storage) storage.setItem(RELOAD_GUARD_KEY, String(now()));
    } catch {
      /* storage may be blocked; the in-memory flag still prevents a second reload in this page */
    }
    reload();
  };

  const clearApplyTimer = () => {
    if (applyTimer !== null) {
      clearTimeout(applyTimer);
      applyTimer = null;
    }
  };

  const clearIntentTimer = () => {
    if (intentTimer !== null) {
      clearTimeout(intentTimer);
      intentTimer = null;
    }
  };
  const endIntent = () => {
    clearIntentTimer();
    intentUntil = null;
  };
  /** Does the visitor's click in THIS tab still count? (the clock is checked as well as the timer: timers can run late) */
  const intentOpen = () => intentUntil !== null && now() < intentUntil;

  /**
   * What became of the worker we asked to take over, judged from the browser's own state, not from a missed event?
   *   'activated' - it is activating/active (or the page's controller already changed): the new version is installed
   *   'pending'   - a worker is still waiting
   *   'gone'      - nothing is waiting any more (the worker was discarded)
   */
  const reconcile = () => {
    const state = applyTarget && applyTarget.state;
    const controllerNow = serviceWorker ? serviceWorker.controller : null;
    const controllerMoved = Boolean(controllerNow && controllerAtClick && controllerNow !== controllerAtClick);
    const isActive = Boolean(registration && applyTarget && registration.active === applyTarget);
    if (state === 'activating' || state === 'activated' || isActive || controllerMoved) return 'activated';
    if ((registration && registration.waiting) || state === 'installed') return 'pending';
    return 'gone';
  };

  /** The visitor's own click is satisfied: reload THIS tab, once (the reload guard still applies). */
  const reloadForIntent = () => {
    applying = false;
    clearApplyTimer();
    endIntent();
    candidate = null;
    set({ status: SW_UPDATE_STATUS.APPLYING, message: null, dismissed: false });
    reloadOnce();
  };

  /** 60 s after the click: no more waiting for an automatic reload. Say what is true, in plain words. */
  const onIntentExpired = () => {
    intentTimer = null;
    intentUntil = null;
    if (destroyed || reloading) return;
    intentExpired = true;
    if (applying) {
      applying = false;
      clearApplyTimer();
    }
    const verdict = reconcile();
    if (verdict === 'activated') {
      candidate = null; // installed, but this tab still shows the old page: one manual reload finishes it
      set({ status: SW_UPDATE_STATUS.STALE, message: MSG_RELOAD_MANUAL, dismissed: false });
    } else if (verdict === 'pending') {
      set({ status: SW_UPDATE_STATUS.ERROR, message: MSG_STILL_PENDING, dismissed: false });
    } else {
      candidate = null; // the update no longer exists: remove the stale "update available" state
      set({ status: SW_UPDATE_STATUS.IDLE, message: null, dismissed: false });
    }
  };

  /** The visitor clicked "Refresh" while an update is available (or retrying after an error). */
  const applyUpdate = () => {
    if (destroyed || applying) return false;
    const waiting = (registration && registration.waiting) || candidate;
    if (!waiting) {
      set({ status: SW_UPDATE_STATUS.ERROR, message: MSG_NO_WAITING, dismissed: false });
      return false;
    }
    applying = true;
    applyTarget = waiting;
    controllerAtClick = serviceWorker ? serviceWorker.controller : null;
    intentExpired = false;
    clearIntentTimer();
    intentUntil = now() + intentMs; // the click stays valid for this long, in this tab only
    intentTimer = setTimeout(onIntentExpired, intentMs);
    set({ status: SW_UPDATE_STATUS.APPLYING, message: null, dismissed: false });
    clearApplyTimer();
    applyTimer = setTimeout(() => {
      applyTimer = null;
      if (!applying) return;
      applying = false; // lets the visitor retry; the click's intent stays open, so a late activation still reloads
      const verdict = reconcile();
      if (verdict === 'activated') {
        reloadForIntent(); // it did activate (an event was late or missed): reload once now
      } else if (verdict === 'pending') {
        set({ status: SW_UPDATE_STATUS.ERROR, message: MSG_APPLY_PENDING, dismissed: false });
      } else {
        endIntent();
        candidate = null;
        set({ status: SW_UPDATE_STATUS.ERROR, message: MSG_NO_WAITING, dismissed: false });
      }
    }, applyTimeoutMs);
    try {
      waiting.postMessage({ type: 'SKIP_WAITING' });
    } catch (e) {
      clearApplyTimer();
      endIntent();
      applying = false;
      set({ status: SW_UPDATE_STATUS.ERROR, message: MSG_NO_WAITING, dismissed: false });
      logger.debug('[sw-update] postMessage failed', e && e.message);
      return false;
    }
    return true;
  };

  /** The single entry point for the prompt's button. */
  const refresh = () => {
    if (state.status === SW_UPDATE_STATUS.STALE) {
      reloadOnce();
      return;
    }
    if (state.status === SW_UPDATE_STATUS.AVAILABLE || state.status === SW_UPDATE_STATUS.ERROR) applyUpdate();
  };

  const dismiss = () => {
    if (state.status !== SW_UPDATE_STATUS.IDLE) set({ dismissed: true });
  };

  const onControllerChange = () => {
    if (destroyed) return;
    if (!hadController) {
      hadController = true; // first install claiming the page (clientsClaim): not an update, no prompt, no reload
      return;
    }
    if (applying || intentOpen()) {
      reloadForIntent(); // this tab's own click (even if the browser was slow): reload once
      return;
    }
    // not this tab's click (another tab's, or its window is over): reloading here could drop unsaved input, so never
    // reload by itself; ask this tab's visitor (with a plain instruction if this tab's own click had already timed out)
    candidate = null;
    set({ status: SW_UPDATE_STATUS.STALE, message: intentExpired ? MSG_RELOAD_MANUAL : null, dismissed: false });
  };

  /** Update check when the tab becomes visible: throttled, offline-aware, failure-tolerant. Never throws. */
  const checkForUpdate = () => {
    if (destroyed || !registration || applying || intentOpen()) return Promise.resolve(false);
    if (state.status === SW_UPDATE_STATUS.STALE) return Promise.resolve(false);
    if (!isOnline()) return Promise.resolve(false);
    const wait = Math.min(intervalMs * 2 ** failures, MAX_BACKOFF_MS);
    if (lastAttemptAt !== null && now() - lastAttemptAt < wait) return Promise.resolve(false);
    lastAttemptAt = now();
    let pending;
    try {
      pending = Promise.resolve(registration.update());
    } catch (e) {
      pending = Promise.reject(e);
    }
    return pending.then(
      () => {
        failures = 0;
        return true;
      },
      (e) => {
        failures += 1; // back off: the next attempt waits twice as long (capped)
        logger.debug('[sw-update] update check failed', e && e.message);
        return false;
      },
    );
  };

  listen(serviceWorker, 'controllerchange', onControllerChange);
  listen(doc, 'visibilitychange', () => {
    if (doc && doc.visibilityState === 'visible') checkForUpdate();
  });

  const destroy = () => {
    destroyed = true;
    clearApplyTimer();
    endIntent();
    cleanups.splice(0).forEach((fn) => fn());
    listeners.clear();
  };

  return { getState, subscribe, attach, refresh, dismiss, checkForUpdate, destroy };
}
