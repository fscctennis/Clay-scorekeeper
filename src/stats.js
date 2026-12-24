function schoolYearRange(today = new Date()) {
  const y = today.getFullYear();
  const m = today.getMonth() + 1;
  const startYear = m >= 8 ? y : y - 1;
  return {
    from: `${startYear}-08-01`,
    to: `${startYear + 1}-07-31`,
    label: `${startYear}–${String(startYear + 1).slice(2)} school year`,
  };
}

export function resolveDateRange(query) {
  const season = query.season || "all";
  const today = new Date();
  const iso = (d) => {
    const z = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
  };
  if (season === "30") {
    const d = new Date(today);
    d.setDate(d.getDate() - 30);
    return { from: iso(d), to: iso(today) };
  }
  if (season === "90") {
    const d = new Date(today);
    d.setDate(d.getDate() - 90);
    return { from: iso(d), to: iso(today) };
  }
  if (season === "school") {
    const r = schoolYearRange(today);
    return { from: r.from, to: r.to, label: r.label };
  }
  if (season === "custom") {
    return { from: query.from || null, to: query.to || null };
  }
  return { from: query.from || null, to: query.to || null };
}

function matchesFilters(round, query, range) {
  if (round.status !== "completed") return false;
  if (query.format && query.format !== "all" && round.format !== query.format) return false;
  if (query.course && query.course !== "all") {
    const key = `${round.course_name}||${round.city || ""}`;
    if (key !== query.course && round.course_name !== query.course) return false;
  }
  if (range.from && round.date < range.from) return false;
  if (range.to && round.date > range.to) return false;
  if (query.shooterId && query.shooterId !== "all") {
    const id = Number(query.shooterId);
    if (!round.shooters.some((s) => s.id === id)) return false;
  }
  return true;
}

export function filteredRounds(rounds, query = {}) {
  const range = resolveDateRange(query);
  return rounds
    .filter((round) => matchesFilters(round, query, range))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id - b.id);
}

function shooterFilterId(query) {
  if (!query.shooterId || query.shooterId === "all") return null;
  return Number(query.shooterId);
}

export function computeStats(allRounds, query = {}) {
  const rounds = filteredRounds(allRounds, query);
  const shooterId = shooterFilterId(query);
  const perShooter = new Map();

  function bucket(id, name) {
    if (!perShooter.has(id)) {
      perShooter.set(id, {
        shooter_id: id,
        name,
        rounds: 0,
        hits: 0,
        birds: 0,
        best_pct: 0,
        best_round: null,
        trend: [],
        stations: {},
        courses: {},
      });
    }
    return perShooter.get(id);
  }

  for (const round of rounds) {
    for (const sh of round.shooters) {
      if (shooterId && sh.id !== shooterId) continue;
      const tot = round.totals.find((t) => t.shooter_id === sh.id);
      if (!tot || tot.birds === 0) continue;
      const b = bucket(sh.id, sh.name);
      b.rounds += 1;
      b.hits += tot.hits;
      b.birds += tot.birds;
      const pct = tot.birds ? (tot.hits / tot.birds) * 100 : 0;
      if (pct >= b.best_pct) {
        b.best_pct = pct;
        b.best_round = {
          id: round.id,
          date: round.date,
          course_name: round.course_name,
          hits: tot.hits,
          birds: tot.birds,
          pct: Math.round(pct * 10) / 10,
        };
      }
      b.trend.push({
        date: round.date,
        round_id: round.id,
        hits: tot.hits,
        birds: tot.birds,
        pct: Math.round(pct * 10) / 10,
        course_name: round.course_name,
        format: round.format,
      });
      const courseKey = `${round.course_name}${round.city ? " · " + round.city : ""}`;
      if (!b.courses[courseKey]) b.courses[courseKey] = { hits: 0, birds: 0, rounds: 0 };
      b.courses[courseKey].hits += tot.hits;
      b.courses[courseKey].birds += tot.birds;
      b.courses[courseKey].rounds += 1;

      for (const st of round.stations) {
        const h = st.hits[sh.id];
        if (h == null) continue;
        const key = String(st.station_number);
        if (!b.stations[key]) b.stations[key] = { hits: 0, birds: 0, samples: 0 };
        b.stations[key].hits += h;
        b.stations[key].birds += st.bird_count;
        b.stations[key].samples += 1;
      }
    }
  }

  const shooters = [...perShooter.values()].map((b) => {
    const pct = b.birds ? Math.round((b.hits / b.birds) * 1000) / 10 : 0;
    const lastN = b.trend.slice(-5);
    const rollingHits = lastN.reduce((n, p) => n + p.hits, 0);
    const rollingBirds = lastN.reduce((n, p) => n + p.birds, 0);
    const rolling = rollingBirds ? Math.round((rollingHits / rollingBirds) * 1000) / 10 : 0;
    const stations = Object.entries(b.stations)
      .map(([num, s]) => ({
        station_number: Number(num),
        hits: s.hits,
        birds: s.birds,
        samples: s.samples,
        pct: s.birds ? Math.round((s.hits / s.birds) * 1000) / 10 : 0,
      }))
      .sort((a, c) => a.station_number - c.station_number);
    const courses = Object.entries(b.courses)
      .map(([name, s]) => ({
        course: name,
        hits: s.hits,
        birds: s.birds,
        rounds: s.rounds,
        pct: s.birds ? Math.round((s.hits / s.birds) * 1000) / 10 : 0,
      }))
      .sort((a, c) => c.rounds - a.rounds || c.pct - a.pct);
    return {
      shooter_id: b.shooter_id,
      name: b.name,
      rounds: b.rounds,
      hits: b.hits,
      birds: b.birds,
      pct,
      rolling_avg: rolling,
      best_pct: Math.round(b.best_pct * 10) / 10,
      best_round: b.best_round,
      trend: b.trend,
      stations,
      courses,
    };
  });

  const overallHits = shooters.reduce((n, s) => n + s.hits, 0);
  const overallBirds = shooters.reduce((n, s) => n + s.birds, 0);

  return {
    round_count: rounds.length,
    hits: overallHits,
    birds: overallBirds,
    pct: overallBirds ? Math.round((overallHits / overallBirds) * 1000) / 10 : 0,
    shooters,
    rounds,
  };
}

export function csvForRounds(allRounds, query = {}) {
  const rounds = filteredRounds(allRounds, query);
  const shooterId = shooterFilterId(query);
  const header = [
    "round_id",
    "date",
    "course",
    "city",
    "format",
    "event",
    "shooter",
    "station",
    "birds",
    "hits",
    "misses",
    "round_hits",
    "round_birds",
    "round_pct",
  ];
  const lines = [header.join(",")];
  const esc = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  for (const round of rounds) {
    for (const sh of round.shooters) {
      if (shooterId && sh.id !== shooterId) continue;
      const tot = round.totals.find((t) => t.shooter_id === sh.id) || {
        hits: 0,
        birds: 0,
        pct: 0,
      };
      for (const st of round.stations) {
        const hits = st.hits[sh.id];
        const misses = hits == null ? "" : st.bird_count - hits;
        lines.push(
          [
            round.id,
            round.date,
            round.course_name,
            round.city,
            round.format,
            round.event_name || "",
            sh.name,
            st.station_number,
            st.bird_count,
            hits == null ? "" : hits,
            misses,
            tot.hits,
            tot.birds,
            tot.pct,
          ]
            .map(esc)
            .join(",")
        );
      }
    }
  }
  return lines.join("\n") + "\n";
}
