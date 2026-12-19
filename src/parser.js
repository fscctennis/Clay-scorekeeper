const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
  apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};

function pad(n) {
  return String(n).padStart(2, "0");
}

function isoDate(y, m, d) {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function extractDate(text) {
  const t = String(text || "");
  let m = t.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  m = t.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})\b/);
  if (m) return isoDate(+m[3], +m[1], +m[2]);
  m = t.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/i
  );
  if (m) return isoDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  m = t.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?),?\s+(20\d{2})\b/i
  );
  if (m) return isoDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  return null;
}

export function extractCourse(text) {
  const t = String(text || "");
  const labeled = t.match(
    /(?:course|range|club|location|venue)\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9 .,'&-]{2,40})/i
  );
  if (labeled) return labeled[1].replace(/\s+/g, " ").trim();
  return null;
}

export function extractCity(text) {
  const t = String(text || "");
  const labeled = t.match(
    /(?:city|town)\s*[:\-]\s*([A-Za-z][A-Za-z .'-]{1,30})/i
  );
  if (labeled) return labeled[1].replace(/\s+/g, " ").trim();
  const cityState = t.match(
    /\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)?),\s*([A-Z]{2})\b/
  );
  if (cityState) return `${cityState[1]}, ${cityState[2]}`;
  return null;
}

export function detectFormat(text, stationCount) {
  const t = String(text || "").toLowerCase();
  if (/\b5[\s-]*stand\b|\bfive[\s-]*stand\b|\b5stand\b/.test(t)) return "five_stand";
  if (/\bsporting\b|\bsporties\b|\bsporting clays\b/.test(t)) return "sporting_clays";
  if (stationCount === 5) return "five_stand";
  if (stationCount >= 10) return "sporting_clays";
  return "custom";
}

function clampBirds(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  if (v < 1 || v > 25) return null;
  return Math.round(v);
}

function clampHits(n, birds) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  if (v < 0) return 0;
  if (birds != null && v > birds) return birds;
  if (v > 25) return null;
  return Math.round(v);
}

function normalizeOcr(text) {
  return String(text || "")
    .replace(/[|]/g, " ")
    .replace(/[“”]/g, '"')
    .replace(/[’]/g, "'")
    .replace(/\u00a0/g, " ");
}

function parseStationBirdPairs(text) {
  const stations = [];
  const seen = new Set();
  const patterns = [
    /(?:station|sta\.?|stn\.?|stand)\s*#?\s*(\d{1,2})\s*[:.\-–]?\s*(?:birds?|targets?|clays?)?\s*[:.\-–]?\s*(\d{1,2})/gi,
    /(?:^|\n)\s*(\d{1,2})\s*[:.\-–]\s*(\d{1,2})\s*(?:birds?|targets?)?/gim,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text))) {
      const num = Number(m[1]);
      const birds = clampBirds(m[2]);
      if (num >= 1 && num <= 30 && birds && !seen.has(num)) {
        seen.add(num);
        stations.push({ station_number: num, bird_count: birds, hits: [] });
      }
    }
  }
  return stations.sort((a, b) => a.station_number - b.station_number);
}

function parseTableRows(text) {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const rows = [];
  for (const line of lines) {
    if (/total|score|percent|name|shooter|date|course/i.test(line) && !/station|stand/i.test(line)) {
      continue;
    }
    const nums = [...line.matchAll(/\b(\d{1,3})\b/g)].map((m) => Number(m[1]));
    if (nums.length < 2) continue;
    const station = nums[0];
    if (station < 1 || station > 30) continue;
    const rest = nums.slice(1);
    rows.push({ station, rest, line });
  }
  if (rows.length < 3) return [];

  const uniqueStations = new Set(rows.map((r) => r.station));
  if (uniqueStations.size < 3) return [];

  const stations = [];
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.station)) continue;
    seen.add(row.station);
    let birds = null;
    let hits = [];
    if (row.rest.length === 1) {
      const only = row.rest[0];
      if (only >= 1 && only <= 25) birds = only;
      else hits = [only];
    } else {
      const first = row.rest[0];
      if (first >= 1 && first <= 25) {
        birds = first;
        hits = row.rest.slice(1).map((h) => clampHits(h, birds)).filter((h) => h != null);
      } else {
        hits = row.rest.map((h) => clampHits(h, null)).filter((h) => h != null);
      }
    }
    stations.push({
      station_number: row.station,
      bird_count: birds,
      hits,
    });
  }
  return stations.sort((a, b) => a.station_number - b.station_number);
}

function parseBirdList(text) {
  const labeled = text.match(
    /(?:birds?(?:\s*per\s*station)?|targets?)\s*[:\-]\s*([0-9 ,x×-]{3,80})/i
  );
  if (!labeled) return [];
  return [...labeled[1].matchAll(/\b(\d{1,2})\b/g)]
    .map((m) => clampBirds(m[1]))
    .filter(Boolean);
}

function fillStationGaps(stations, formatHint) {
  if (stations.length < 3) return stations;
  const max = Math.max(...stations.map((s) => s.station_number));
  if (max > 30) return stations;
  const map = new Map(stations.map((s) => [s.station_number, s]));
  const known = stations.map((s) => s.bird_count).filter(Boolean);
  const fallback =
    known.length > 0
      ? Math.round(known.reduce((a, b) => a + b, 0) / known.length)
      : formatHint === "five_stand"
        ? 5
        : 4;
  const filled = [];
  for (let n = 1; n <= max; n++) {
    filled.push(
      map.get(n) || { station_number: n, bird_count: fallback, hits: [] }
    );
  }
  return filled;
}

function fillDefaults(stations, formatHint) {
  if (!stations.length) {
    if (formatHint === "five_stand") {
      return Array.from({ length: 5 }, (_, i) => ({
        station_number: i + 1,
        bird_count: 5,
        hits: [],
      }));
    }
    return [];
  }
  const known = stations.map((s) => s.bird_count).filter(Boolean);
  const fallback =
    known.length > 0
      ? Math.round(known.reduce((a, b) => a + b, 0) / known.length)
      : formatHint === "five_stand"
        ? 5
        : 4;
  return stations.map((s) => ({
    ...s,
    bird_count: s.bird_count || fallback,
    hits: (s.hits || []).map((h) => clampHits(h, s.bird_count || fallback)),
  }));
}

function mergeStations(primary, secondary) {
  if (!primary.length) return secondary;
  if (!secondary.length) return primary;
  const map = new Map(primary.map((s) => [s.station_number, { ...s }]));
  for (const s of secondary) {
    const cur = map.get(s.station_number);
    if (!cur) {
      map.set(s.station_number, { ...s });
    } else {
      if (!cur.bird_count && s.bird_count) cur.bird_count = s.bird_count;
      if ((!cur.hits || !cur.hits.length) && s.hits && s.hits.length) cur.hits = s.hits;
    }
  }
  return [...map.values()].sort((a, b) => a.station_number - b.station_number);
}

export function parseScorecardText(rawText, { completed = false } = {}) {
  const text = normalizeOcr(rawText);
  const date = extractDate(text);
  const course_name = extractCourse(text);
  const city = extractCity(text);

  const pairs = parseStationBirdPairs(text);
  const table = parseTableRows(text);
  let stations = mergeStations(table, pairs);

  if (!stations.length) {
    const birds = parseBirdList(text);
    if (birds.length) {
      stations = birds.map((b, i) => ({
        station_number: i + 1,
        bird_count: b,
        hits: [],
      }));
    }
  }

  const format = detectFormat(text, stations.length);
  stations = fillStationGaps(stations, format);
  stations = fillDefaults(stations, format);

  if (!stations.length && format === "five_stand") {
    stations = fillDefaults([], "five_stand");
  }

  const totalBirds = stations.reduce((n, s) => n + (s.bird_count || 0), 0);
  const shooterHits = [];
  if (completed && stations.length) {
    const maxShooters = Math.max(0, ...stations.map((s) => (s.hits || []).length));
    for (let i = 0; i < maxShooters; i++) {
      shooterHits.push(stations.map((s) => (s.hits && s.hits[i] != null ? s.hits[i] : null)));
    }
  }

  const totalMatch = text.match(/\btotal\b[^\n]{0,40}?(\d{1,3})\s*(?:\/|of|out of)?\s*(\d{1,3})?/i);
  let extractedTotal = null;
  if (totalMatch) extractedTotal = Number(totalMatch[1]);

  return {
    raw_text: text,
    date,
    course_name,
    city,
    format,
    stations: stations.map((s) => ({
      station_number: s.station_number,
      bird_count: s.bird_count,
      hits: s.hits || [],
    })),
    station_count: stations.length,
    total_birds: totalBirds,
    shooter_hits: shooterHits,
    extracted_total: extractedTotal,
    confidence: stations.length >= 5 ? "high" : stations.length ? "medium" : "low",
  };
}
