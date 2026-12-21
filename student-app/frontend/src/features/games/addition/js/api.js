// Thin REST client. All game logic lives on the server.
export class ApiError extends Error {
  constructor(status, detail, code = null) {
    super(detail || `Request failed (${status})`);
    this.status = status;
    this.code = code; // e.g. storage_busy, storage_corrupt, save_pending, profile_invalid
  }
}

// Student App integration: the game API is served on the Student App's own
// origin under this path (same-origin, no host, no port).
const API_BASE = "/api/cognitive-games/addition";

const ROUND_GONE = "That round has ended. Let's go back to your map and play again!";

async function request(method, path, body) {
  let res;
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "We can't reach the Dinsii server. Is it running?");
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    let detail = data && data.detail;
    if (Array.isArray(detail)) detail = "Please check what you typed.";
    // A round that expired or no longer exists: child-friendly text instead of
    // the server's technical "Attempt not found or expired." (audit M8).
    if (res.status === 404 && data && data.code === "attempt_error") detail = ROUND_GONE;
    throw new ApiError(res.status, detail, data && data.code);
  }
  return data;
}

const enc = encodeURIComponent;

export const api = {
  health: () => request("GET", "/health"),
  getStudent: (id) => request("GET", `/students/${enc(id)}`),
  createStudent: (body) => request("POST", "/students", body),
  getProgress: (id) => request("GET", `/students/${enc(id)}/progress`),
  startAttempt: (id) => request("POST", `/students/${enc(id)}/attempts`),
  getQuestion: (aid) => request("GET", `/attempts/${enc(aid)}/question`),
  getHint: (aid) => request("GET", `/attempts/${enc(aid)}/hint`),
  answer: (aid, questionNumber, answer) =>
    request("POST", `/attempts/${enc(aid)}/answer`, { question_number: questionNumber, answer }),
  getResults: (aid) => request("GET", `/attempts/${enc(aid)}/results`),
  // Saves the round if its save is still pending (idempotent) and returns results.
  finalize: (aid) => request("POST", `/attempts/${enc(aid)}/finalize`),
};
