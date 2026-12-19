import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, "..", "data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
export const DB_PATH = path.join(DATA_DIR, "clay.db");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA journal_mode = WAL;");

db.exec(`
CREATE TABLE IF NOT EXISTS shooters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  graduation_year INTEGER,
  grade TEXT,
  notes TEXT,
  badge_color TEXT NOT NULL DEFAULT '#c2410c',
  initials TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(name, city)
);

CREATE TABLE IF NOT EXISTS rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  format TEXT NOT NULL CHECK (format IN ('sporting_clays', 'five_stand', 'custom')),
  course_name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  event_name TEXT,
  notes TEXT,
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'completed')) DEFAULT 'in_progress',
  current_station INTEGER NOT NULL DEFAULT 1,
  scorecard_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS round_shooters (
  round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  shooter_id INTEGER NOT NULL REFERENCES shooters(id) ON DELETE RESTRICT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (round_id, shooter_id)
);

CREATE TABLE IF NOT EXISTS stations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  station_number INTEGER NOT NULL,
  bird_count INTEGER NOT NULL CHECK (bird_count >= 1),
  UNIQUE(round_id, station_number)
);

CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  station_id INTEGER NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  shooter_id INTEGER NOT NULL REFERENCES shooters(id) ON DELETE RESTRICT,
  hits INTEGER,
  UNIQUE(station_id, shooter_id)
);

CREATE INDEX IF NOT EXISTS idx_rounds_date ON rounds(date);
CREATE INDEX IF NOT EXISTS idx_rounds_status ON rounds(status);
CREATE INDEX IF NOT EXISTS idx_scores_round ON scores(round_id);
`);

export function nowIso() {
  return new Date().toISOString();
}

export function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

export function initialsFromName(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function rememberCourse(name, city) {
  const n = String(name || "").trim();
  const c = String(city || "").trim();
  if (!n) return;
  db.prepare(
    `INSERT INTO courses (name, city, last_used_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(name, city) DO UPDATE SET last_used_at = datetime('now')`
  ).run(n, c);
}

export function getShooter(id) {
  return db.prepare("SELECT * FROM shooters WHERE id = ?").get(id);
}

export function listShooters() {
  return db.prepare("SELECT * FROM shooters ORDER BY name COLLATE NOCASE").all();
}

export function hydrateRound(id) {
  const round = db.prepare("SELECT * FROM rounds WHERE id = ?").get(id);
  if (!round) return null;
  const shooters = db
    .prepare(
      `SELECT s.*, rs.sort_order
       FROM round_shooters rs
       JOIN shooters s ON s.id = rs.shooter_id
       WHERE rs.round_id = ?
       ORDER BY rs.sort_order, s.name`
    )
    .all(id);
  const stations = db
    .prepare(
      "SELECT * FROM stations WHERE round_id = ? ORDER BY station_number"
    )
    .all(id);
  const scores = db
    .prepare("SELECT * FROM scores WHERE round_id = ?")
    .all(id);
  const scoreMap = {};
  for (const sc of scores) {
    scoreMap[`${sc.station_id}:${sc.shooter_id}`] = sc.hits;
  }
  const stationViews = stations.map((st) => {
    const hits = {};
    for (const sh of shooters) {
      const key = `${st.id}:${sh.id}`;
      hits[sh.id] = Object.prototype.hasOwnProperty.call(scoreMap, key)
        ? scoreMap[key]
        : null;
    }
    return { ...st, hits };
  });
  const totals = shooters.map((sh) => {
    let hits = 0;
    let birds = 0;
    let scoredStations = 0;
    for (const st of stationViews) {
      birds += st.bird_count;
      if (st.hits[sh.id] != null) {
        hits += st.hits[sh.id];
        scoredStations += 1;
      }
    }
    return {
      shooter_id: sh.id,
      hits,
      birds,
      scored_stations: scoredStations,
      pct: birds ? Math.round((hits / birds) * 1000) / 10 : 0,
    };
  });
  return {
    ...round,
    shooters,
    stations: stationViews,
    totals,
    total_birds: stations.reduce((n, s) => n + s.bird_count, 0),
    station_count: stations.length,
  };
}

export function listRounds({ status } = {}) {
  let sql = "SELECT id FROM rounds";
  const params = [];
  if (status) {
    sql += " WHERE status = ?";
    params.push(status);
  }
  sql += " ORDER BY date DESC, id DESC";
  return db
    .prepare(sql)
    .all(...params)
    .map((r) => hydrateRound(r.id));
}

export function ensureScores(roundId) {
  const stations = db
    .prepare("SELECT id FROM stations WHERE round_id = ?")
    .all(roundId);
  const shooters = db
    .prepare("SELECT shooter_id FROM round_shooters WHERE round_id = ?")
    .all(roundId);
  const insert = db.prepare(
    `INSERT OR IGNORE INTO scores (round_id, station_id, shooter_id, hits)
     VALUES (?, ?, ?, NULL)`
  );
  for (const st of stations) {
    for (const sh of shooters) {
      insert.run(roundId, st.id, sh.shooter_id);
    }
  }
}

export function replaceStations(roundId, stations) {
  db.prepare("DELETE FROM scores WHERE round_id = ?").run(roundId);
  db.prepare("DELETE FROM stations WHERE round_id = ?").run(roundId);
  const insert = db.prepare(
    "INSERT INTO stations (round_id, station_number, bird_count) VALUES (?, ?, ?)"
  );
  stations.forEach((st, i) => {
    const num = Number(st.station_number || i + 1);
    const birds = Math.max(1, Math.min(25, Number(st.bird_count || 1)));
    insert.run(roundId, num, birds);
  });
  ensureScores(roundId);
}

export function setRoundShooters(roundId, shooterIds) {
  db.prepare("DELETE FROM round_shooters WHERE round_id = ?").run(roundId);
  const insert = db.prepare(
    "INSERT INTO round_shooters (round_id, shooter_id, sort_order) VALUES (?, ?, ?)"
  );
  shooterIds.forEach((id, i) => insert.run(roundId, id, i));
  ensureScores(roundId);
}

export function wipeAll() {
  db.exec(`
    DELETE FROM scores;
    DELETE FROM stations;
    DELETE FROM round_shooters;
    DELETE FROM rounds;
    DELETE FROM courses;
    DELETE FROM shooters;
  `);
  if (fs.existsSync(UPLOAD_DIR)) {
    for (const f of fs.readdirSync(UPLOAD_DIR)) {
      fs.unlinkSync(path.join(UPLOAD_DIR, f));
    }
  }
}
