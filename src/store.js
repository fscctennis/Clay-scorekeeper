const DB_NAME = "clay-scorekeeper";
const DB_VERSION = 1;

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("shooters")) {
        db.createObjectStore("shooters", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("courses")) {
        db.createObjectStore("courses", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("rounds")) {
        db.createObjectStore("rounds", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(name, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const store = tx.objectStore(name);
    Promise.resolve(fn(store, tx))
      .then((value) => {
        tx.oncomplete = () => resolve(value);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
      })
      .catch(reject);
  });
}

async function getAll(name) {
  return withStore(name, "readonly", (store) => reqToPromise(store.getAll()));
}

async function getOne(name, id) {
  return withStore(name, "readonly", (store) => reqToPromise(store.get(id)));
}

async function putOne(name, value) {
  return withStore(name, "readwrite", (store) => reqToPromise(store.put(value)));
}

async function deleteOne(name, id) {
  return withStore(name, "readwrite", (store) => reqToPromise(store.delete(id)));
}

async function clearStore(name) {
  return withStore(name, "readwrite", (store) => reqToPromise(store.clear()));
}

async function nextId(kind) {
  const row = (await getOne("meta", kind)) || { key: kind, value: 0 };
  row.value += 1;
  await putOne("meta", row);
  return row.value;
}

export function todayDate() {
  const d = new Date();
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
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

function nowIso() {
  return new Date().toISOString();
}

export async function listShooters() {
  const rows = await getAll("shooters");
  return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

export async function getShooter(id) {
  return (await getOne("shooters", Number(id))) || null;
}

export async function createShooter(body) {
  const name = String(body.name || "").trim();
  if (!name) throw new Error("Name is required");
  const shooter = {
    id: await nextId("shooter"),
    name,
    graduation_year: body.graduation_year ? Number(body.graduation_year) : null,
    grade: body.grade ? String(body.grade).trim() : null,
    notes: body.notes ? String(body.notes).trim() : null,
    badge_color: String(body.badge_color || "#c2410c"),
    initials: String(body.initials || "").trim() || initialsFromName(name),
    created_at: nowIso(),
    updated_at: nowIso(),
  };
  await putOne("shooters", shooter);
  return shooter;
}

export async function updateShooter(id, body) {
  const existing = await getShooter(id);
  if (!existing) throw new Error("Shooter not found");
  const name = String(body.name ?? existing.name).trim();
  if (!name) throw new Error("Name is required");
  const shooter = {
    ...existing,
    name,
    graduation_year:
      body.graduation_year === "" || body.graduation_year == null
        ? existing.graduation_year
        : Number(body.graduation_year),
    grade: body.grade ?? existing.grade,
    notes: body.notes ?? existing.notes,
    badge_color: body.badge_color ?? existing.badge_color,
    initials: String(body.initials || "").trim() || initialsFromName(name),
    updated_at: nowIso(),
  };
  await putOne("shooters", shooter);
  return shooter;
}

export async function deleteShooter(id) {
  const rounds = await getAll("rounds");
  const used = rounds.some((r) => (r.shooter_ids || []).includes(Number(id)));
  if (used) throw new Error("This shooter is on saved rounds. Remove those rounds first.");
  await deleteOne("shooters", Number(id));
}

export async function listCourses() {
  const rows = await getAll("courses");
  return rows.sort((a, b) => String(b.last_used_at).localeCompare(String(a.last_used_at)));
}

async function rememberCourse(name, city) {
  const n = String(name || "").trim();
  const c = String(city || "").trim();
  if (!n) return;
  const courses = await getAll("courses");
  const existing = courses.find((row) => row.name === n && row.city === c);
  if (existing) {
    existing.last_used_at = nowIso();
    await putOne("courses", existing);
    return;
  }
  await putOne("courses", {
    id: await nextId("course"),
    name: n,
    city: c,
    last_used_at: nowIso(),
  });
}

function parseStations(input) {
  if (!Array.isArray(input) || !input.length) return null;
  return input.map((st, i) => ({
    id: st.id || i + 1,
    station_number: Number(st.station_number || i + 1),
    bird_count: Math.max(1, Math.min(25, Number(st.bird_count || 1))),
    hits: { ...(st.hits || {}) },
  }));
}

export async function hydrateRound(raw) {
  if (!raw) return null;
  const shooters = [];
  for (const id of raw.shooter_ids || []) {
    const sh = await getShooter(id);
    if (sh) shooters.push(sh);
  }
  const stations = (raw.stations || []).map((st) => {
    const hits = {};
    for (const sh of shooters) {
      hits[sh.id] = Object.prototype.hasOwnProperty.call(st.hits || {}, sh.id)
        ? st.hits[sh.id]
        : st.hits?.[String(sh.id)] ?? null;
    }
    return { ...st, hits };
  });
  const totals = shooters.map((sh) => {
    let hits = 0;
    let birds = 0;
    let scoredStations = 0;
    for (const st of stations) {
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
    ...raw,
    shooters,
    stations,
    totals,
    total_birds: stations.reduce((n, s) => n + s.bird_count, 0),
    station_count: stations.length,
  };
}

export async function listRounds() {
  const rows = await getAll("rounds");
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id);
  const out = [];
  for (const row of rows) out.push(await hydrateRound(row));
  return out;
}

export async function getRound(id) {
  return hydrateRound(await getOne("rounds", Number(id)));
}

export async function getActiveRound() {
  const rows = await getAll("rounds");
  const active = rows
    .filter((r) => r.status === "in_progress")
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0];
  return active ? hydrateRound(active) : null;
}

function applyHits(stations, shooterIds, quickTotals) {
  if (quickTotals && typeof quickTotals === "object") {
    for (const shId of shooterIds) {
      const totalHits = Number(quickTotals[shId] ?? quickTotals[String(shId)]);
      if (!Number.isFinite(totalHits)) continue;
      let remaining = Math.max(0, Math.round(totalHits));
      for (const st of stations) {
        const give = Math.min(st.bird_count, remaining);
        st.hits[shId] = give;
        remaining -= give;
      }
    }
    return;
  }
  for (const st of stations) {
    const hits = st.hits || {};
    for (const shId of shooterIds) {
      const raw = hits[shId] ?? hits[String(shId)];
      if (raw == null || raw === "") {
        st.hits[shId] = st.hits[shId] ?? null;
        continue;
      }
      st.hits[shId] = Math.max(0, Math.min(st.bird_count, Number(raw)));
    }
  }
}

export async function createRound(body) {
  const format = ["sporting_clays", "five_stand", "custom"].includes(body.format)
    ? body.format
    : "custom";
  const course_name = String(body.course_name || "").trim();
  const city = String(body.city || "").trim();
  if (!course_name) throw new Error("Course name is required");
  const shooter_ids = (body.shooter_ids || []).map(Number).filter(Boolean);
  if (!shooter_ids.length) throw new Error("Select at least one shooter");
  for (const id of shooter_ids) {
    if (!(await getShooter(id))) throw new Error("Unknown shooter");
  }
  let stations = parseStations(body.stations);
  if (!stations) {
    if (format === "five_stand") {
      stations = Array.from({ length: 5 }, (_, i) => ({
        id: i + 1,
        station_number: i + 1,
        bird_count: 5,
        hits: {},
      }));
    } else {
      throw new Error("Add at least one station");
    }
  }
  stations = stations.map((st, i) => ({
    ...st,
    id: i + 1,
    hits: Object.fromEntries(shooter_ids.map((id) => [id, st.hits?.[id] ?? st.hits?.[String(id)] ?? null])),
  }));
  const completed = Boolean(body.completed);
  if (completed) applyHits(stations, shooter_ids, body.quick_totals);
  const round = {
    id: await nextId("round"),
    format,
    course_name,
    city,
    date: String(body.date || todayDate()).slice(0, 10),
    event_name: body.event_name ? String(body.event_name).trim() : null,
    notes: body.notes ? String(body.notes).trim() : null,
    status: completed ? "completed" : "in_progress",
    current_station: 1,
    scorecard_preview: body.scorecard_preview || body.scorecard_path || null,
    shooter_ids,
    stations,
    created_at: nowIso(),
    updated_at: nowIso(),
    completed_at: completed ? nowIso() : null,
  };
  await putOne("rounds", round);
  await rememberCourse(course_name, city);
  return hydrateRound(round);
}

export async function updateRound(id, body) {
  const existing = await getOne("rounds", Number(id));
  if (!existing) throw new Error("Round not found");
  const next = {
    ...existing,
    format: body.format || existing.format,
    course_name: String(body.course_name ?? existing.course_name).trim(),
    city: String(body.city ?? existing.city).trim(),
    date: String(body.date ?? existing.date).slice(0, 10),
    event_name: body.event_name ?? existing.event_name,
    notes: body.notes ?? existing.notes,
    current_station: body.current_station ?? existing.current_station,
    updated_at: nowIso(),
  };
  if (Array.isArray(body.shooter_ids) && body.shooter_ids.length) {
    next.shooter_ids = body.shooter_ids.map(Number);
  }
  if (Array.isArray(body.stations) && body.stations.length) {
    const prevHits = {};
    for (const st of existing.stations) prevHits[st.station_number] = st.hits || {};
    next.stations = parseStations(body.stations).map((st, i) => {
      const old = prevHits[st.station_number] || {};
      const hits = {};
      for (const shId of next.shooter_ids) {
        const prev = old[shId] ?? old[String(shId)];
        hits[shId] = prev == null ? null : Math.min(prev, st.bird_count);
      }
      return { ...st, id: i + 1, hits };
    });
  }
  await putOne("rounds", next);
  await rememberCourse(next.course_name, next.city);
  return hydrateRound(next);
}

export async function saveScore(roundId, { station_id, shooter_id, hits, current_station }) {
  const round = await getOne("rounds", Number(roundId));
  if (!round) throw new Error("Round not found");
  const station = round.stations.find((s) => s.id === Number(station_id));
  if (!station) throw new Error("Station not found");
  if (!round.shooter_ids.includes(Number(shooter_id))) throw new Error("Shooter not in round");
  let value = hits;
  if (value === null || value === "") value = null;
  else value = Math.max(0, Math.min(station.bird_count, Number(value)));
  station.hits[shooter_id] = value;
  station.hits[String(shooter_id)] = value;
  if (current_station) round.current_station = Number(current_station);
  round.updated_at = nowIso();
  await putOne("rounds", round);
  return hydrateRound(round);
}

export async function updateStation(roundId, { station_id, bird_count, current_station }) {
  const round = await getOne("rounds", Number(roundId));
  if (!round) throw new Error("Round not found");
  const station = round.stations.find((s) => s.id === Number(station_id));
  if (!station) throw new Error("Station not found");
  if (bird_count != null) {
    const birds = Math.max(1, Math.min(25, Number(bird_count)));
    station.bird_count = birds;
    for (const key of Object.keys(station.hits || {})) {
      if (station.hits[key] != null && station.hits[key] > birds) station.hits[key] = birds;
    }
  }
  if (current_station) round.current_station = Number(current_station);
  round.updated_at = nowIso();
  await putOne("rounds", round);
  return hydrateRound(round);
}

export async function completeRound(id) {
  const round = await getOne("rounds", Number(id));
  if (!round) throw new Error("Round not found");
  round.status = "completed";
  round.completed_at = nowIso();
  round.updated_at = nowIso();
  await putOne("rounds", round);
  await rememberCourse(round.course_name, round.city);
  return hydrateRound(round);
}

export async function reopenRound(id) {
  const round = await getOne("rounds", Number(id));
  if (!round) throw new Error("Round not found");
  round.status = "in_progress";
  round.completed_at = null;
  round.updated_at = nowIso();
  await putOne("rounds", round);
  return hydrateRound(round);
}

export async function deleteRound(id) {
  const round = await getOne("rounds", Number(id));
  if (!round) throw new Error("Round not found");
  await deleteOne("rounds", Number(id));
}

export async function exportBackup() {
  return {
    app: "clay-scorekeeper",
    version: 1,
    exported_at: nowIso(),
    shooters: await getAll("shooters"),
    courses: await getAll("courses"),
    rounds: await getAll("rounds"),
    meta: await getAll("meta"),
  };
}

export async function importBackup(payload) {
  if (!payload || payload.app !== "clay-scorekeeper" || !Array.isArray(payload.shooters) || !Array.isArray(payload.rounds)) {
    throw new Error("That file is not a Clay Scorekeeper backup.");
  }
  await clearStore("shooters");
  await clearStore("courses");
  await clearStore("rounds");
  await clearStore("meta");
  for (const row of payload.shooters) await putOne("shooters", row);
  for (const row of payload.courses || []) await putOne("courses", row);
  for (const row of payload.rounds) await putOne("rounds", row);
  const meta = payload.meta || [];
  if (meta.length) {
    for (const row of meta) await putOne("meta", row);
  } else {
    const max = (rows) => rows.reduce((n, r) => Math.max(n, Number(r.id) || 0), 0);
    await putOne("meta", { key: "shooter", value: max(payload.shooters) });
    await putOne("meta", { key: "course", value: max(payload.courses || []) });
    await putOne("meta", { key: "round", value: max(payload.rounds) });
  }
}

export async function wipeAll() {
  await clearStore("shooters");
  await clearStore("courses");
  await clearStore("rounds");
  await clearStore("meta");
}
