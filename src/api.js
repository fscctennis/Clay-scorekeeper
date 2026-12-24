import * as store from "./store.js";
import { computeStats, csvForRounds } from "./stats.js";
import { recognizeScorecard } from "./ocr.js";

function parseQuery(queryString = "") {
  const q = new URLSearchParams(queryString.startsWith("?") ? queryString.slice(1) : queryString);
  return Object.fromEntries(q.entries());
}

export async function api(path, opts = {}) {
  const method = (opts.method || "GET").toUpperCase();
  const [rawPath, queryString] = String(path).split("?");
  const query = parseQuery(queryString || "");
  const body =
    opts.body && typeof opts.body === "string" ? JSON.parse(opts.body) : opts.body || {};

  if (rawPath === "/api/shooters" && method === "GET") return store.listShooters();
  if (rawPath === "/api/shooters" && method === "POST") return store.createShooter(body);
  const shooterMatch = rawPath.match(/^\/api\/shooters\/(\d+)$/);
  if (shooterMatch && method === "PUT") return store.updateShooter(shooterMatch[1], body);
  if (shooterMatch && method === "DELETE") {
    await store.deleteShooter(shooterMatch[1]);
    return { ok: true };
  }

  if (rawPath === "/api/courses" && method === "GET") return store.listCourses();
  if (rawPath === "/api/rounds" && method === "GET") return store.listRounds();
  if (rawPath === "/api/rounds/active" && method === "GET") return store.getActiveRound();
  if (rawPath === "/api/rounds" && method === "POST") return store.createRound(body);

  const roundMatch = rawPath.match(/^\/api\/rounds\/(\d+)$/);
  if (roundMatch && method === "GET") {
    const round = await store.getRound(roundMatch[1]);
    if (!round) throw new Error("Round not found");
    return round;
  }
  if (roundMatch && method === "PUT") return store.updateRound(roundMatch[1], body);
  if (roundMatch && method === "DELETE") {
    await store.deleteRound(roundMatch[1]);
    return { ok: true };
  }

  const scoreMatch = rawPath.match(/^\/api\/rounds\/(\d+)\/score$/);
  if (scoreMatch && method === "PATCH") return store.saveScore(scoreMatch[1], body);

  const stationMatch = rawPath.match(/^\/api\/rounds\/(\d+)\/station$/);
  if (stationMatch && method === "PATCH") return store.updateStation(stationMatch[1], body);

  const completeMatch = rawPath.match(/^\/api\/rounds\/(\d+)\/complete$/);
  if (completeMatch && method === "POST") return store.completeRound(completeMatch[1]);

  const reopenMatch = rawPath.match(/^\/api\/rounds\/(\d+)\/reopen$/);
  if (reopenMatch && method === "POST") return store.reopenRound(reopenMatch[1]);

  if (rawPath === "/api/stats" && method === "GET") {
    return computeStats(await store.listRounds(), query);
  }
  if (rawPath === "/api/export.csv" && method === "GET") {
    return csvForRounds(await store.listRounds(), query);
  }
  if (rawPath === "/api/ocr" && method === "POST") {
    const file = opts.file;
    if (!file) throw new Error("Upload a scorecard photo");
    return recognizeScorecard(file, { completed: Boolean(opts.completed) });
  }
  if (rawPath === "/api/backup" && method === "GET") return store.exportBackup();
  if (rawPath === "/api/backup" && method === "POST") {
    await store.importBackup(body);
    return { ok: true };
  }

  throw new Error(`Unknown request: ${method} ${rawPath}`);
}

export function downloadFile(filename, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
