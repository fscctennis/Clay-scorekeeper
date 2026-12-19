import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  db,
  DATA_DIR,
  UPLOAD_DIR,
  hydrateRound,
  listRounds,
  listShooters,
  getShooter,
  initialsFromName,
  rememberCourse,
  ensureScores,
  replaceStations,
  setRoundShooters,
  todayDate,
} from "./db.js";
import { recognizeScorecard } from "./ocr.js";
import { computeStats, csvForRounds } from "./stats.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const PORT = Number(process.env.PORT || 3000);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: 12 * 1024 * 1024 },
});

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use("/uploads", express.static(UPLOAD_DIR));
app.use(express.static(PUBLIC_DIR));

function bad(res, message, code = 400) {
  return res.status(code).json({ error: message });
}

function parseStations(input) {
  if (!Array.isArray(input) || !input.length) return null;
  return input.map((st, i) => ({
    station_number: Number(st.station_number || i + 1),
    bird_count: Math.max(1, Math.min(25, Number(st.bird_count || 1))),
    hits: st.hits || {},
  }));
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, name: "Clay Scorekeeper" });
});

app.get("/api/shooters", (_req, res) => {
  res.json(listShooters());
});

app.post("/api/shooters", (req, res) => {
  const name = String(req.body.name || "").trim();
  if (!name) return bad(res, "Name is required");
  const initials = String(req.body.initials || "").trim() || initialsFromName(name);
  const badge_color = String(req.body.badge_color || "#c2410c");
  const graduation_year = req.body.graduation_year
    ? Number(req.body.graduation_year)
    : null;
  const grade = req.body.grade ? String(req.body.grade).trim() : null;
  const notes = req.body.notes ? String(req.body.notes).trim() : null;
  const info = db
    .prepare(
      `INSERT INTO shooters (name, graduation_year, grade, notes, badge_color, initials)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(name, graduation_year, grade, notes, badge_color, initials);
  res.status(201).json(getShooter(info.lastInsertRowid));
});

app.put("/api/shooters/:id", (req, res) => {
  const id = Number(req.params.id);
  const existing = getShooter(id);
  if (!existing) return bad(res, "Shooter not found", 404);
  const name = String(req.body.name ?? existing.name).trim();
  if (!name) return bad(res, "Name is required");
  db.prepare(
    `UPDATE shooters SET name=?, graduation_year=?, grade=?, notes=?, badge_color=?, initials=?, updated_at=datetime('now')
     WHERE id=?`
  ).run(
    name,
    req.body.graduation_year === "" || req.body.graduation_year == null
      ? existing.graduation_year
      : Number(req.body.graduation_year),
    req.body.grade ?? existing.grade,
    req.body.notes ?? existing.notes,
    req.body.badge_color ?? existing.badge_color,
    String(req.body.initials || "").trim() || initialsFromName(name),
    id
  );
  res.json(getShooter(id));
});

app.delete("/api/shooters/:id", (req, res) => {
  const id = Number(req.params.id);
  const used = db
    .prepare("SELECT COUNT(*) AS n FROM round_shooters WHERE shooter_id = ?")
    .get(id);
  if (used.n > 0) {
    return bad(res, "This shooter is on saved rounds. Remove those rounds first.");
  }
  db.prepare("DELETE FROM shooters WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.get("/api/courses", (_req, res) => {
  const rows = db
    .prepare("SELECT * FROM courses ORDER BY last_used_at DESC, name COLLATE NOCASE")
    .all();
  res.json(rows);
});

app.get("/api/rounds", (req, res) => {
  const status = req.query.status;
  res.json(listRounds(status ? { status } : {}));
});

app.get("/api/rounds/active", (_req, res) => {
  const row = db
    .prepare(
      "SELECT id FROM rounds WHERE status = 'in_progress' ORDER BY updated_at DESC LIMIT 1"
    )
    .get();
  res.json(row ? hydrateRound(row.id) : null);
});

app.get("/api/rounds/:id", (req, res) => {
  const round = hydrateRound(Number(req.params.id));
  if (!round) return bad(res, "Round not found", 404);
  res.json(round);
});

function createRoundFromBody(body, { completed = false } = {}) {
  const format = ["sporting_clays", "five_stand", "custom"].includes(body.format)
    ? body.format
    : "custom";
  const course_name = String(body.course_name || "").trim();
  const city = String(body.city || "").trim();
  if (!course_name) throw new Error("Course name is required");
  const date = String(body.date || todayDate()).slice(0, 10);
  const shooterIds = (body.shooter_ids || []).map(Number).filter(Boolean);
  if (!shooterIds.length) throw new Error("Select at least one shooter");
  for (const id of shooterIds) {
    if (!getShooter(id)) throw new Error("Unknown shooter");
  }
  let stations = parseStations(body.stations);
  if (!stations) {
    if (format === "five_stand") {
      stations = Array.from({ length: 5 }, (_, i) => ({
        station_number: i + 1,
        bird_count: 5,
        hits: {},
      }));
    } else {
      throw new Error("Add at least one station");
    }
  }
  const info = db
    .prepare(
      `INSERT INTO rounds (format, course_name, city, date, event_name, notes, status, current_station, scorecard_path, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(
      format,
      course_name,
      city,
      date,
      body.event_name ? String(body.event_name).trim() : null,
      body.notes ? String(body.notes).trim() : null,
      completed ? "completed" : "in_progress",
      body.scorecard_path || null,
      completed ? new Date().toISOString() : null
    );
  const roundId = Number(info.lastInsertRowid);
  setRoundShooters(roundId, shooterIds);
  replaceStations(roundId, stations);
  rememberCourse(course_name, city);

  if (completed) {
    applyHits(roundId, stations, shooterIds, body.quick_totals);
  }
  return hydrateRound(roundId);
}

function applyHits(roundId, stations, shooterIds, quickTotals) {
  const round = hydrateRound(roundId);
  const update = db.prepare(
    "UPDATE scores SET hits = ? WHERE station_id = ? AND shooter_id = ?"
  );
  if (quickTotals && typeof quickTotals === "object") {
    for (const shId of shooterIds) {
      const totalHits = Number(quickTotals[shId]);
      if (!Number.isFinite(totalHits)) continue;
      let remaining = Math.max(0, Math.round(totalHits));
      for (const st of round.stations) {
        const give = Math.min(st.bird_count, remaining);
        update.run(give, st.id, shId);
        remaining -= give;
      }
    }
    return;
  }
  for (const stIn of stations) {
    const st = round.stations.find((s) => s.station_number === stIn.station_number);
    if (!st) continue;
    const hits = stIn.hits || {};
    for (const shId of shooterIds) {
      if (hits[shId] == null || hits[shId] === "") continue;
      const h = Math.max(0, Math.min(st.bird_count, Number(hits[shId])));
      update.run(h, st.id, shId);
    }
  }
}

app.post("/api/rounds", (req, res) => {
  try {
    const completed = Boolean(req.body.completed);
    const round = createRoundFromBody(req.body, { completed });
    res.status(201).json(round);
  } catch (err) {
    bad(res, err.message);
  }
});

app.put("/api/rounds/:id", (req, res) => {
  const id = Number(req.params.id);
  const existing = hydrateRound(id);
  if (!existing) return bad(res, "Round not found", 404);
  try {
    const format = req.body.format || existing.format;
    const course_name = String(req.body.course_name ?? existing.course_name).trim();
    const city = String(req.body.city ?? existing.city).trim();
    const date = String(req.body.date ?? existing.date).slice(0, 10);
    db.prepare(
      `UPDATE rounds SET format=?, course_name=?, city=?, date=?, event_name=?, notes=?, current_station=?, updated_at=datetime('now')
       WHERE id=?`
    ).run(
      format,
      course_name,
      city,
      date,
      req.body.event_name ?? existing.event_name,
      req.body.notes ?? existing.notes,
      req.body.current_station ?? existing.current_station,
      id
    );
    if (Array.isArray(req.body.shooter_ids) && req.body.shooter_ids.length) {
      setRoundShooters(id, req.body.shooter_ids.map(Number));
    }
    if (Array.isArray(req.body.stations) && req.body.stations.length) {
      const prevHits = {};
      for (const st of existing.stations) {
        prevHits[st.station_number] = st.hits;
      }
      replaceStations(id, req.body.stations);
      const next = hydrateRound(id);
      const update = db.prepare(
        "UPDATE scores SET hits = ? WHERE station_id = ? AND shooter_id = ?"
      );
      for (const st of next.stations) {
        const old = prevHits[st.station_number] || {};
        for (const sh of next.shooters) {
          if (old[sh.id] != null) {
            update.run(Math.min(old[sh.id], st.bird_count), st.id, sh.id);
          }
        }
      }
    }
    rememberCourse(course_name, city);
    res.json(hydrateRound(id));
  } catch (err) {
    bad(res, err.message);
  }
});

app.patch("/api/rounds/:id/score", (req, res) => {
  const id = Number(req.params.id);
  const round = hydrateRound(id);
  if (!round) return bad(res, "Round not found", 404);
  const stationId = Number(req.body.station_id);
  const shooterId = Number(req.body.shooter_id);
  const station = round.stations.find((s) => s.id === stationId);
  if (!station) return bad(res, "Station not found");
  if (!round.shooters.some((s) => s.id === shooterId)) return bad(res, "Shooter not in round");
  let hits = req.body.hits;
  if (hits === null || hits === "") hits = null;
  else {
    hits = Math.max(0, Math.min(station.bird_count, Number(hits)));
  }
  db.prepare(
    `INSERT INTO scores (round_id, station_id, shooter_id, hits)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(station_id, shooter_id) DO UPDATE SET hits = excluded.hits`
  ).run(id, stationId, shooterId, hits);
  if (req.body.current_station) {
    db.prepare(
      "UPDATE rounds SET current_station = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(Number(req.body.current_station), id);
  } else {
    db.prepare("UPDATE rounds SET updated_at = datetime('now') WHERE id = ?").run(id);
  }
  res.json(hydrateRound(id));
});

app.patch("/api/rounds/:id/station", (req, res) => {
  const id = Number(req.params.id);
  const round = hydrateRound(id);
  if (!round) return bad(res, "Round not found", 404);
  const stationId = Number(req.body.station_id);
  const station = round.stations.find((s) => s.id === stationId);
  if (!station) return bad(res, "Station not found");
  if (req.body.bird_count != null) {
    const birds = Math.max(1, Math.min(25, Number(req.body.bird_count)));
    db.prepare("UPDATE stations SET bird_count = ? WHERE id = ?").run(birds, stationId);
    db.prepare(
      "UPDATE scores SET hits = CASE WHEN hits > ? THEN ? ELSE hits END WHERE station_id = ?"
    ).run(birds, birds, stationId);
  }
  if (req.body.current_station) {
    db.prepare(
      "UPDATE rounds SET current_station = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(Number(req.body.current_station), id);
  } else {
    db.prepare("UPDATE rounds SET updated_at = datetime('now') WHERE id = ?").run(id);
  }
  res.json(hydrateRound(id));
});

app.post("/api/rounds/:id/stations", (req, res) => {
  const id = Number(req.params.id);
  const round = hydrateRound(id);
  if (!round) return bad(res, "Round not found", 404);
  const nextNum =
    req.body.station_number ||
    (round.stations.reduce((m, s) => Math.max(m, s.station_number), 0) + 1);
  const birds = Math.max(1, Math.min(25, Number(req.body.bird_count || 4)));
  db.prepare(
    "INSERT INTO stations (round_id, station_number, bird_count) VALUES (?, ?, ?)"
  ).run(id, nextNum, birds);
  ensureScores(id);
  db.prepare("UPDATE rounds SET updated_at = datetime('now') WHERE id = ?").run(id);
  res.json(hydrateRound(id));
});

app.delete("/api/rounds/:id/stations/:stationId", (req, res) => {
  const id = Number(req.params.id);
  const stationId = Number(req.params.stationId);
  db.prepare("DELETE FROM scores WHERE station_id = ?").run(stationId);
  db.prepare("DELETE FROM stations WHERE id = ? AND round_id = ?").run(stationId, id);
  const remaining = db
    .prepare("SELECT id, station_number FROM stations WHERE round_id = ? ORDER BY station_number")
    .all(id);
  remaining.forEach((st, i) => {
    db.prepare("UPDATE stations SET station_number = ? WHERE id = ?").run(i + 1, st.id);
  });
  db.prepare("UPDATE rounds SET updated_at = datetime('now') WHERE id = ?").run(id);
  res.json(hydrateRound(id));
});

app.post("/api/rounds/:id/complete", (req, res) => {
  const id = Number(req.params.id);
  const round = hydrateRound(id);
  if (!round) return bad(res, "Round not found", 404);
  db.prepare(
    `UPDATE rounds SET status='completed', completed_at=datetime('now'), updated_at=datetime('now') WHERE id=?`
  ).run(id);
  rememberCourse(round.course_name, round.city);
  res.json(hydrateRound(id));
});

app.post("/api/rounds/:id/reopen", (req, res) => {
  const id = Number(req.params.id);
  const round = hydrateRound(id);
  if (!round) return bad(res, "Round not found", 404);
  db.prepare(
    `UPDATE rounds SET status='in_progress', completed_at=NULL, updated_at=datetime('now') WHERE id=?`
  ).run(id);
  res.json(hydrateRound(id));
});

app.delete("/api/rounds/:id", (req, res) => {
  const id = Number(req.params.id);
  const round = db.prepare("SELECT * FROM rounds WHERE id = ?").get(id);
  if (!round) return bad(res, "Round not found", 404);
  db.prepare("DELETE FROM scores WHERE round_id = ?").run(id);
  db.prepare("DELETE FROM stations WHERE round_id = ?").run(id);
  db.prepare("DELETE FROM round_shooters WHERE round_id = ?").run(id);
  db.prepare("DELETE FROM rounds WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.get("/api/stats", (req, res) => {
  res.json(computeStats(req.query));
});

app.get("/api/export.csv", (req, res) => {
  const csv = csvForRounds(req.query);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=clay-scorekeeper.csv");
  res.send(csv);
});

app.post("/api/ocr", upload.single("sheet"), async (req, res) => {
  if (!req.file) return bad(res, "Upload a scorecard photo");
  const completed = String(req.body.completed || "") === "1" || req.body.completed === true;
  const ext = path.extname(req.file.originalname || "").toLowerCase() || ".jpg";
  const stored = `${Date.now()}-${Math.random().toString(16).slice(2)}${ext}`;
  const dest = path.join(UPLOAD_DIR, stored);
  fs.renameSync(req.file.path, dest);
  try {
    const result = await recognizeScorecard(dest, { completed });
    res.json({
      scorecard_path: `/uploads/${stored}`,
      engine: result.engine,
      text: result.text,
      parsed: result.parsed,
    });
  } catch (err) {
    res.status(500).json({
      error: "Could not read that photo. You can still set stations by hand.",
      detail: err.message,
      scorecard_path: `/uploads/${stored}`,
    });
  }
});

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Clay Scorekeeper running on http://127.0.0.1:${PORT}`);
  console.log(`Database: ${path.join(DATA_DIR, "clay.db")}`);
});
