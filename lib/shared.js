// dsh-keys-setting — shared constants and pure helpers.
//
// Deliberately free of `schemastery` (and of every other dependency): the settings
// schema lives in ./index.js, while this module is what the unit tests import, so
// the pure logic stays testable with no install step at all.

/** The two actions any gesture can be assigned. */
export const ACTIONS = ['send', 'newline']

/**
 * Per-gesture defaults. These mirror the engine's own keymap exactly, so a user
 * who never opens the settings row gets byte-identical behaviour:
 *   - Enter          -> send
 *   - Shift+Enter    -> newline
 *   - Ctrl/Cmd+Enter -> send
 *
 * `Ctrl+Shift+Enter` is folded into the Shift gesture, which is what the engine
 * keymap does (its Shift rule is matched before the plain one).
 */
export const DEFAULTS = {
  enter: 'send',
  shiftEnter: 'newline',
  ctrlEnter: 'send',
}

/**
 * Coerce one raw patch into the stored shape: unknown keys are dropped and
 * unknown values are dropped (never persisted), so a stale or hostile client
 * cannot poison the document.
 * @returns a partial patch containing only valid fields.
 */
export function sanitizePatch(raw) {
  const out = {}
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const key of Object.keys(DEFAULTS)) {
    const value = raw[key]
    if (ACTIONS.includes(value)) out[key] = value
  }
  return out
}

/** Normalize a full stored value against the defaults (missing/invalid -> default). */
export function normalizePrefs(raw) {
  const out = { ...DEFAULTS }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const key of Object.keys(DEFAULTS)) {
    if (ACTIONS.includes(raw[key])) out[key] = raw[key]
  }
  return out
}

/**
 * Read the three preferences out of this plugin's own config.
 *
 * Engine 0.2.0 delivers a `.volatile()` Config field as a **Volatile reference** —
 * an object with `get()` — rather than the plain value, because that is how the
 * engine hot-applies a change without restarting the plugin (see
 * `@deepseek-ai/cosmokit`'s volatile protocol, used the same way by the engine's own
 * `dsh-agent-default-model`). The plugin therefore must call `.get()` on every read;
 * caching it at activation would freeze the preference at its startup value.
 *
 * Plain values are accepted too: an older engine, a hand-written row with a literal
 * `config:` value, or a test all pass a plain string, and that must keep working.
 *
 * @param config - the row config as `apply(ctx, config)` received it.
 * @returns the normalized preference (always all three keys).
 */
export function readPrefs(config) {
  const raw = {}
  if (config !== null && typeof config === 'object' && !Array.isArray(config)) {
    for (const key of Object.keys(DEFAULTS)) {
      const field = config[key]
      raw[key] = field !== null && typeof field === 'object' && typeof field.get === 'function' ? field.get() : field
    }
  }
  return normalizePrefs(raw)
}

/**
 * The engine's admission fence for a browser-facing route.
 *
 * Engine 0.2.2 moved route admission INTO `webServer`: a `register()`ed route
 * declares `auth` (`'anonymous' | 'required' | 'deny'`, default `'required'`) and
 * the admitted Peer arrives as the handler's third argument. Connection dropped
 * `requestRejection` in the same release (see the installed upgrade guide
 * `docs/upgrade-guide/v0.2.2-rc.2/connection-page-peer`), so the fence this file
 * used to call no longer exists on engine 0.3.
 *
 * Therefore the handler trusts a `peer` the engine already admitted and does NOT
 * re-run admission: `connection.admit()` would mint a second PeerScope that
 * nothing disposes, and the Host/Origin + credential checks have already passed.
 *
 * Engines 0.2.0–0.2.1 have neither `auth` nor a Peer argument, so the removed
 * `requestRejection` fence is still consulted when it is present. That is the only
 * path on which this plugin can support both engines with one bundle.
 *
 * Fails CLOSED: a route that cannot name its admitted caller must not answer —
 * this one both reads and writes the stored preference.
 *
 * Lives here (not in ./index.js) so the repo's unit tests can cover it: ./index.js
 * pulls in schemastery, which the GUI checkout does not install.
 *
 * @param ctx - the plugin context (reads the optional `connection` service).
 * @param req - the Node request.
 * @param res - the Node response.
 * @param peer - the admitted Peer the engine passes to the route handler (0.2.2+).
 * @returns true when the request was rejected (the response is already ended).
 */
export function admitRequest(ctx, req, res, peer) {
  // 0.2.2+: webServer admitted the request against this route's `auth` policy.
  if (peer !== undefined) return false

  // 0.2.0–0.2.1: the engine passed no Peer; consult the fence that existed then.
  const connection = ctx?.get?.('connection')
  if (typeof connection?.requestRejection !== 'function') {
    res.statusCode = 403
    res.end('forbidden')
    return true
  }
  const rejection = connection.requestRejection(req)
  if (rejection === undefined) return false
  res.statusCode = rejection
  res.end(rejection === 401 ? 'unauthorized' : 'forbidden')
  return true
}
