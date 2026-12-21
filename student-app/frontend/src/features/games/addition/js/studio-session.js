// Student App session adapter for the Addition Game (Dinsii Studio integration).
//
// The game no longer has its own login. The player is the student who is
// already signed in to the Student App, read ONLY through the Student App's
// own session module (services/auth/mock-session.js). The student ID is never
// taken from the URL, a form field, the game's own localStorage, or any other
// game-side source.
//
// SECURITY: the Student App session is currently a browser-side MOCK
// (sessionStorage; see mock-session.js). It is NOT authentication, and the
// game API does not verify who is calling. This is for local development with
// fictional students only. Before real students use the game, the server must
// derive the student from a verified Supabase token (see
// student-app/backend/addition-game/README.md).
import { mockSession } from "../../../../services/auth/mock-session.js";

/** Student ID formats the Student App's mock session can hold today:
 *  a student's verified 10-digit mobile number, or the separate account a
 *  parent creates for their child (`parent-<parent mobile>-child`). */
export const MOCK_ACCOUNT_ID = /^(?:[6-9]\d{9}|parent-[6-9]\d{9}-child)$/;
/** Canonical UUID, the ID format of the real (future) Dinsii backend. */
export const UUID_ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Separate namespaces: a mock ID and a UUID can never map to the same game ID. */
const NAMESPACES = Object.freeze({
  mock: Object.freeze({ prefix: "m", tag: "dinsii-addition:mock-v1:" }),
  uuid: Object.freeze({ prefix: "u", tag: "dinsii-addition:uuid-v1:" }),
});

export const NAME_MAX = 40; // the game API's student_name limit
export const CLASS_MAX = 20; // the game API's class_level limit

/** Student App pages, resolved from this file's location (same origin). */
export const COGNITIVE_URL = new URL("../../../../../index.html#/student/cognitive", import.meta.url).href;
export const ADDITION_ROUTE_URL = new URL("../../../../../index.html#/student/cognitive/addition", import.meta.url).href;
export const STUDENT_LOGIN_URL = new URL("../../../auth/login-ui.html#student-login", import.meta.url).href;

export class StudioSessionError extends Error {}

/**
 * The game's progress ID for a Student App account ID: a namespace letter plus
 * the first 31 hex characters of SHA-256(tag + id). Always 32 characters from
 * [a-z0-9], so it fits the game's unchanged ID rule. Deterministic: the same
 * account always gets the same game ID (every login, reload and device), and
 * the raw mobile number is never sent to or stored by the game.
 * Not anonymous: an unkeyed hash of a mobile number can be reversed by trying
 * every number. Production must derive the ID on the server with a secret key.
 */
export async function gameStudentId(accountId, { subtle = globalThis.crypto?.subtle } = {}) {
  let space;
  let canonical;
  if (typeof accountId === "string" && MOCK_ACCOUNT_ID.test(accountId)) {
    space = NAMESPACES.mock;
    canonical = accountId;
  } else if (typeof accountId === "string" && UUID_ACCOUNT_ID.test(accountId)) {
    space = NAMESPACES.uuid;
    canonical = accountId.toLowerCase();
  } else {
    throw new StudioSessionError("Unsupported Student App account ID.");
  }
  // crypto.subtle exists only on secure origins (https, localhost, 127.0.0.1).
  // Fail closed: never fall back to the raw ID.
  if (!subtle?.digest) throw new StudioSessionError("Secure hashing is not available on this connection.");
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(space.tag + canonical));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return space.prefix + hex.slice(0, 31);
}

function clean(value, max) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max).trim() : "";
}

/**
 * The signed-in student, or null when nobody suitable is signed in (no
 * session, a parent session, onboarding not finished, or an ID that is not
 * one of the Student App's formats, e.g. a session edited by hand).
 * Today only the mock-session formats are accepted: the UUID namespace above
 * is for the future server-side derivation, not for browser input.
 */
export async function readStudioStudent({ session = mockSession, subtle } = {}) {
  const current = session.get();
  if (!current || current.role !== "student" || current.setupComplete !== true) return null;
  const accountId = current.accountId;
  if (typeof accountId !== "string" || !MOCK_ACCOUNT_ID.test(accountId)) return null;

  const account = session.studentAccount();
  const profile = account?.profile ?? null;
  const studentName = clean(profile?.displayName, NAME_MAX) || clean(account?.name, NAME_MAX) || "Friend";
  const classLevel = profile?.classLevel != null && profile.classLevel !== ""
    ? clean(String(profile.classLevel), CLASS_MAX)
    : clean(profile?.classLabel, CLASS_MAX);
  const studentId = await gameStudentId(accountId, subtle ? { subtle } : undefined);
  return { studentId, studentName, classLevel };
}

/** True when this page is shown inside the Student App (same-origin parent). */
export function isInsideStudentApp(win = globalThis) {
  try {
    return win.top !== win.self && Boolean(win.top.document);
  } catch {
    return false;
  }
}

function topWindow(win = globalThis) {
  return isInsideStudentApp(win) ? win.top : win;
}

/** Leave the game for the Student App's student login. */
export function goToStudentLogin(win = globalThis) {
  topWindow(win).location.href = STUDENT_LOGIN_URL;
}

/** Leave the game for Cognitive Games (in-app hash navigation). */
export function goToCognitiveGames(win = globalThis) {
  topWindow(win).location.href = COGNITIVE_URL;
}

/** Opened outside the Student App: reopen it inside the app frame, behind the app's route guard. */
export function openInsideStudentApp(win = globalThis) {
  win.location.replace(ADDITION_ROUTE_URL);
}
