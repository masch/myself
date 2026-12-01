/**
 * The fetch credential mode the app's HTTP client uses on this platform (S22, S26).
 *
 * `omit` is stated, not left out. The native transport inherits a runtime default for
 * `credentials`, so "this client asks for no cookie" would be an assumption about a default
 * this app does not own — and a session is the last thing to leave to a default. Native
 * presents its session as `Authorization: Bearer` (`HttpClientConfig.getAuthToken`), so there
 * is no cookie to ask for: saying `omit` explicitly is what keeps a native request from
 * sending one if the platform ever changes what it does when the mode is absent.
 *
 * The bundler resolves `request-credentials.web.ts` instead of this file on web, where the
 * session is the cookie and the mode is `include`.
 */
export const REQUEST_CREDENTIALS: RequestCredentials = "omit";
