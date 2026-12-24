import { api, downloadFile } from "./api.js";

const COLORS = ["#c2410c", "#1d4e89", "#157a3a", "#7c3aed", "#b45309", "#0f766e", "#be123c", "#334155"];
const FORMAT_LABEL = {
  sporting_clays: "Sporting Clays",
  five_stand: "5-Stand",
  custom: "Custom",
};

const state = {
  tab: "home",
  view: "home",
  shooters: [],
  courses: [],
  rounds: [],
  active: null,
  currentRound: null,
  stats: null,
  lastView: null,
  historyMode: "rounds",
  filters: {
    shooterId: "all",
    course: "all",
    format: "all",
    season: "all",
    from: "",
    to: "",
  },
  draft: emptyDraft(),
  backfill: emptyBackfill(),
  editingShooter: null,
};

function emptyDraft() {
  return {
    format: "five_stand",
    course_name: "",
    city: "",
    date: today(),
    event_name: "",
    notes: "",
    shooter_ids: [],
    stations: fiveStandStations(),
    scorecard_path: "",
    scorecard_preview: "",
    preview: "",
    ocrBusy: false,
    ocrNote: "",
  };
}

function emptyBackfill() {
  return {
    mode: "choose",
    format: "sporting_clays",
    course_name: "",
    city: "",
    date: today(),
    event_name: "",
    notes: "",
    shooter_ids: [],
    stations: sportingPreset(),
    scorecard_path: "",
    scorecard_preview: "",
    preview: "",
    ocrBusy: false,
    ocrNote: "",
    entry: "stations",
    quick_totals: {},
    raw_text: "",
  };
}

function fiveStandStations() {
  return Array.from({ length: 5 }, (_, i) => ({ station_number: i + 1, bird_count: 5, hits: {} }));
}

function sportingPreset() {
  const birds = [4, 6, 5, 8, 4, 7, 6, 5, 8, 7, 6, 8, 5, 6, 15];
  return birds.map((bird_count, i) => ({ station_number: i + 1, bird_count, hits: {} }));
}

function today() {
  const d = new Date();
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

function $(sel, root = document) {
  return root.querySelector(sel);
}

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    el.hidden = true;
  }, 2400);
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatLabel(f) {
  return FORMAT_LABEL[f] || f;
}

function totalBirds(stations) {
  return (stations || []).reduce((n, s) => n + Number(s.bird_count || 0), 0);
}

function shooterById(id) {
  return state.shooters.find((s) => s.id === Number(id));
}

function badge(sh) {
  if (!sh) return "";
  return `<span class="badge" style="background:${escapeHtml(sh.badge_color)}">${escapeHtml(sh.initials || "?")}</span>`;
}

async function refreshCore() {
  const [shooters, courses, rounds, active] = await Promise.all([
    api("/api/shooters"),
    api("/api/courses"),
    api("/api/rounds"),
    api("/api/rounds/active"),
  ]);
  state.shooters = shooters;
  state.courses = courses;
  state.rounds = rounds;
  state.active = active;
}

function setTitle(title) {
  $("#screen-title").textContent = title;
}

function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
}

function go(view, tab = state.tab) {
  state.view = view;
  setTab(tab);
  render();
}

function courseChips(target) {
  if (!state.courses.length) return "";
  return `<div class="chips">${state.courses
    .slice(0, 8)
    .map(
      (c) =>
        `<button type="button" class="chip" data-course="${escapeHtml(c.name)}" data-city="${escapeHtml(c.city)}" data-target="${target}">${escapeHtml(c.name)}${c.city ? " · " + escapeHtml(c.city) : ""}</button>`
    )
    .join("")}</div>`;
}

function shooterPicker(selectedIds, actionPrefix) {
  const selected = new Set(selectedIds.map(Number));
  const chips = state.shooters
    .map(
      (sh) =>
        `<button type="button" class="chip ${selected.has(sh.id) ? "active" : ""}" data-toggle-shooter="${sh.id}" data-prefix="${actionPrefix}">${escapeHtml(sh.name)}</button>`
    )
    .join("");
  return `
    <div class="stack">
      <div class="chips">${chips || `<p class="muted">No shooters yet.</p>`}</div>
      <button type="button" class="btn-ghost" data-add-shooter="${actionPrefix}">+ Add shooter</button>
    </div>`;
}

function stationBuilder(stations, prefix) {
  const total = totalBirds(stations);
  return `
    <div class="spread">
      <strong>${stations.length} stations · ${total} birds</strong>
      <button type="button" class="btn-ghost" data-add-station="${prefix}">+ Station</button>
    </div>
    <div class="stack" style="margin-top:10px">
      ${stations
        .map(
          (st, i) => `
        <div class="card" style="margin:0;padding:12px">
          <div class="spread">
            <strong>Station ${st.station_number}</strong>
            <button type="button" class="btn-ghost" data-remove-station="${prefix}" data-index="${i}">Remove</button>
          </div>
          <div class="stepper" style="margin-top:8px">
            <button type="button" data-birds-delta="${prefix}" data-index="${i}" data-delta="-1">−</button>
            <button type="button" class="count" data-birds-edit="${prefix}" data-index="${i}">${st.bird_count}</button>
            <button type="button" data-birds-delta="${prefix}" data-index="${i}" data-delta="1">+</button>
            <span class="muted">birds</span>
          </div>
        </div>`
        )
        .join("")}
    </div>`;
}

function renderHome() {
  setTitle("Home");
  const completed = state.rounds.filter((r) => r.status === "completed");
  const empty = !state.shooters.length && !completed.length && !state.active;
  if (empty) {
    $("#screen").innerHTML = `
      <div class="card empty">
        <h2>Ready for the range</h2>
        <p class="muted">Add your shooters, start a round, or backfill past scorecards. Nothing is preloaded.</p>
        <div class="stack">
          <button class="btn-primary btn-block" data-go="shooters">Add a shooter</button>
          <button class="btn-dark btn-block" data-go="new">Start a round</button>
          <button class="btn-ghost btn-block" data-go="backfill">Add a past round</button>
        </div>
      </div>`;
    return;
  }
  const recent = completed.slice(0, 3);
  $("#screen").innerHTML = `
    ${
      state.active
        ? `<div class="card">
            <p class="muted">Round in progress</p>
            <h2>${escapeHtml(state.active.course_name)}</h2>
            <p>${formatLabel(state.active.format)} · ${escapeHtml(state.active.city || "No city")} · ${state.active.station_count} stations</p>
            <button class="btn-primary btn-block" data-resume="${state.active.id}">Resume scoring</button>
          </div>`
        : ""
    }
    <div class="grid-2">
      <div class="stat"><span class="muted">Shooters</span><b>${state.shooters.length}</b></div>
      <div class="stat"><span class="muted">Rounds</span><b>${completed.length}</b></div>
    </div>
    <div class="card">
      <h2>Quick actions</h2>
      <div class="stack">
        <button class="btn-primary btn-block" data-go="new">New round</button>
        <button class="btn-ghost btn-block" data-go="backfill">Add past round / backfill</button>
        <button class="btn-ghost btn-block" data-go="history">History & trends</button>
      </div>
    </div>
    <div class="card">
      <h2>Recent rounds</h2>
      ${
        recent.length
          ? recent.map(roundListItem).join("")
          : `<p class="muted">No completed rounds yet.</p>`
      }
    </div>`;
}

function roundListItem(r) {
  const tops = r.totals
    .map((t) => {
      const sh = r.shooters.find((s) => s.id === t.shooter_id);
      return `${escapeHtml(sh?.name || "Shooter")} ${t.hits}/${t.birds}`;
    })
    .join(" · ");
  return `<button class="list-btn" data-open-round="${r.id}">
    <div class="spread"><strong>${escapeHtml(r.course_name)}</strong><span>${r.date}</span></div>
    <div class="muted small">${formatLabel(r.format)}${r.city ? " · " + escapeHtml(r.city) : ""} · ${r.status === "in_progress" ? "In progress" : "Completed"}</div>
    <div class="small">${tops}</div>
  </button>`;
}

function renderNew() {
  setTitle("New Round");
  const d = state.draft;
  $("#screen").innerHTML = `
    <div class="card stack">
      <h2>Format</h2>
      <div class="chips">
        <button class="chip ${d.format === "sporting_clays" ? "active" : ""}" data-format="sporting_clays">Sporting Clays</button>
        <button class="chip ${d.format === "five_stand" ? "active" : ""}" data-format="five_stand">5-Stand</button>
        <button class="chip ${d.format === "custom" ? "active" : ""}" data-format="custom">Custom</button>
      </div>
      <div class="chips">
        <button class="chip ${d.format === "five_stand" && d.stations.length === 5 ? "active" : ""}" data-preset="five">5-Stand 5×5</button>
        <button class="chip ${d.format === "sporting_clays" && d.stations.length === 15 ? "active" : ""}" data-preset="sporting">15 stations · 100 birds</button>
      </div>
    </div>
    <div class="card stack">
      <h2>Scan match sheet</h2>
      <p class="muted">Photograph the paper card. OCR runs on this phone — no account or API key.</p>
      <label class="btn-dark btn-block" style="display:grid;place-items:center">Take photo
        <input class="hidden" type="file" accept="image/*" capture="environment" data-ocr="draft" />
      </label>
      <label class="btn-ghost btn-block" style="display:grid;place-items:center">Upload photo
        <input class="hidden" type="file" accept="image/*" data-ocr="draft" />
      </label>
      ${d.ocrBusy ? `<p>Reading scorecard…</p>` : ""}
      ${d.ocrNote ? `<p class="muted">${escapeHtml(d.ocrNote)}</p>` : ""}
      ${d.preview ? `<img class="preview" src="${d.preview}" alt="Scorecard preview" />` : ""}
    </div>
    <div class="card stack">
      <h2>Course</h2>
      ${courseChips("draft")}
      <label class="field">Course name<input id="draft-course" value="${escapeHtml(d.course_name)}" placeholder="Range or course" /></label>
      <label class="field">City<input id="draft-city" value="${escapeHtml(d.city)}" placeholder="City" /></label>
      <label class="field">Date<input id="draft-date" type="date" value="${escapeHtml(d.date)}" /></label>
      <label class="field">Event / match (optional)<input id="draft-event" value="${escapeHtml(d.event_name)}" /></label>
      <label class="field">Notes<textarea id="draft-notes">${escapeHtml(d.notes)}</textarea></label>
    </div>
    <div class="card stack">
      <h2>Shooters</h2>
      ${shooterPicker(d.shooter_ids, "draft")}
    </div>
    <div class="card stack">
      <h2>Stations</h2>
      <p class="muted">Tap a bird count to type a new number, or use − / +.</p>
      ${stationBuilder(d.stations, "draft")}
    </div>
    <button class="btn-primary btn-block" id="start-round">Start scoring</button>
  `;
}

function renderScore() {
  const r = state.currentRound;
  if (!r) {
    go("home", "home");
    return;
  }
  setTitle("Scoring");
  const station = r.stations.find((s) => s.station_number === r.current_station) || r.stations[0];
  $("#screen").innerHTML = `
    <div class="card">
      <div class="station-head">
        <div>
          <p class="muted">${escapeHtml(r.course_name)} · ${formatLabel(r.format)}</p>
          <h2>Station ${station.station_number} · ${station.bird_count} birds</h2>
        </div>
        <div class="stepper">
          <button type="button" data-live-birds="-1">−</button>
          <span class="count">${station.bird_count}</span>
          <button type="button" data-live-birds="1">+</button>
          <span class="muted">birds at this station</span>
        </div>
      </div>
      <div class="station-strip">
        ${r.stations
          .map((st) => {
            const done = r.shooters.every((sh) => st.hits[sh.id] != null);
            const cls = st.station_number === station.station_number ? "current" : done ? "done" : "";
            return `<button class="station-dot ${cls}" data-jump="${st.station_number}">${st.station_number}</button>`;
          })
          .join("")}
      </div>
      <p class="muted small">Enter hits after the station, not bird by bird.</p>
    </div>
    ${r.shooters
      .map((sh) => {
        const hits = station.hits[sh.id];
        const tot = liveTotals(r, sh.id);
        const pills = Array.from({ length: station.bird_count + 1 }, (_, n) => {
          const active = hits === n ? "active" : n === 0 ? "zero" : "hit";
          return `<button class="pill ${hits === n ? "active" : active}" data-hit="${n}" data-shooter="${sh.id}">${n}</button>`;
        }).join("");
        return `<div class="card">
          <div class="shooter-head">
            <div class="row">${badge(sh)}<div><strong>${escapeHtml(sh.name)}</strong><div class="muted small">${tot.hits}/${tot.birds || 0} so far · ${tot.pct}%</div></div></div>
            <div class="stepper">
              <button type="button" data-hit-delta="-1" data-shooter="${sh.id}">−</button>
              <span class="count">${hits == null ? "–" : hits}</span>
              <button type="button" data-hit-delta="1" data-shooter="${sh.id}">+</button>
            </div>
          </div>
          <p class="small muted" style="margin:8px 0">Misses: ${hits == null ? "–" : station.bird_count - hits}</p>
          <div class="score-pills">${pills}</div>
        </div>`;
      })
      .join("")}
    <div class="grid-2">
      <button class="btn-ghost" id="prev-station">Previous</button>
      <button class="btn-dark" id="next-station">Next station</button>
    </div>
    <button class="btn-primary btn-block" id="finish-round" style="margin-top:10px">Complete round</button>
  `;
}

function renderSummary() {
  const r = state.currentRound;
  if (!r) return go("home", "home");
  setTitle("Round Summary");
  $("#screen").innerHTML = `
    <div class="card">
      <p class="muted">${r.date} · ${formatLabel(r.format)}</p>
      <h2>${escapeHtml(r.course_name)}</h2>
      <p>${escapeHtml(r.city || "")}${r.event_name ? " · " + escapeHtml(r.event_name) : ""}</p>
      <p class="muted">${r.station_count} stations · ${r.total_birds} birds</p>
    </div>
    ${r.shooters
      .map((sh) => {
        const tot = r.totals.find((t) => t.shooter_id === sh.id);
        return `<div class="card">
          <div class="row">${badge(sh)}<div><strong>${escapeHtml(sh.name)}</strong><div>${tot.hits}/${tot.birds} · ${tot.pct}%</div></div></div>
          <div class="small muted" style="margin-top:8px">${r.stations
            .map((st) => `S${st.station_number}: ${st.hits[sh.id] ?? "–"}/${st.bird_count}`)
            .join(" · ")}</div>
        </div>`;
      })
      .join("")}
    <div class="stack">
      <button class="btn-dark btn-block" data-resume="${r.id}">Edit scores</button>
      <button class="btn-primary btn-block" data-go="history">Back to history</button>
    </div>
  `;
}

function filterQuery() {
  const f = state.filters;
  const q = new URLSearchParams();
  if (f.shooterId) q.set("shooterId", f.shooterId);
  if (f.course) q.set("course", f.course);
  if (f.format) q.set("format", f.format);
  if (f.season) q.set("season", f.season);
  if (f.from) q.set("from", f.from);
  if (f.to) q.set("to", f.to);
  return q.toString();
}

function renderHistory() {
  setTitle("History");
  const f = state.filters;
  const courses = [...new Set(state.rounds.map((r) => `${r.course_name}||${r.city || ""}`))];
  $("#screen").innerHTML = `
    <div class="chips" style="margin-bottom:12px">
      <button class="chip ${state.historyMode === "rounds" ? "active" : ""}" data-history-mode="rounds">Rounds</button>
      <button class="chip ${state.historyMode === "trends" ? "active" : ""}" data-history-mode="trends">Trends</button>
    </div>
    <div class="card stack">
      <label class="field">Shooter
        <select id="filter-shooter">
          <option value="all">All shooters</option>
          ${state.shooters.map((s) => `<option value="${s.id}" ${String(f.shooterId) === String(s.id) ? "selected" : ""}>${escapeHtml(s.name)}</option>`).join("")}
        </select>
      </label>
      <label class="field">Course
        <select id="filter-course">
          <option value="all">All courses</option>
          ${courses
            .map((c) => {
              const [name, city] = c.split("||");
              return `<option value="${escapeHtml(c)}" ${f.course === c ? "selected" : ""}>${escapeHtml(name)}${city ? " · " + escapeHtml(city) : ""}</option>`;
            })
            .join("")}
        </select>
      </label>
      <label class="field">Format
        <select id="filter-format">
          <option value="all">All</option>
          <option value="sporting_clays" ${f.format === "sporting_clays" ? "selected" : ""}>Sporting Clays</option>
          <option value="five_stand" ${f.format === "five_stand" ? "selected" : ""}>5-Stand</option>
        </select>
      </label>
      <label class="field">Season
        <select id="filter-season">
          <option value="all" ${f.season === "all" ? "selected" : ""}>All Time</option>
          <option value="30" ${f.season === "30" ? "selected" : ""}>Last 30 Days</option>
          <option value="90" ${f.season === "90" ? "selected" : ""}>Last 90 Days</option>
          <option value="school" ${f.season === "school" ? "selected" : ""}>Current School Year / Season</option>
          <option value="custom" ${f.season === "custom" ? "selected" : ""}>Custom Date Range</option>
        </select>
      </label>
      ${
        f.season === "custom"
          ? `<div class="grid-2">
              <label class="field">From<input id="filter-from" type="date" value="${escapeHtml(f.from)}" /></label>
              <label class="field">To<input id="filter-to" type="date" value="${escapeHtml(f.to)}" /></label>
            </div>`
          : ""
      }
      <button type="button" id="export-csv" class="btn-ghost btn-block">Export CSV</button>
      <button type="button" id="export-backup" class="btn-ghost btn-block">Export Backup (JSON)</button>
      <label class="btn-ghost btn-block" style="display:flex">Import / Restore Backup
        <input class="hidden" id="import-backup" type="file" accept="application/json,.json" />
      </label>
      <button class="btn-primary btn-block" data-go="backfill">Add past round / backfill</button>
    </div>
    <div id="history-body"></div>
  `;
  loadHistoryBody();
}

async function loadHistoryBody() {
  const body = $("#history-body");
  if (!body) return;
  const stats = await api(`/api/stats?${filterQuery()}`);
  state.stats = stats;
  if (state.historyMode === "trends") {
    body.innerHTML = renderTrends(stats);
    drawCharts(stats);
    return;
  }
  const rounds = stats.rounds.slice().reverse();
  body.innerHTML = rounds.length
    ? rounds.map(roundListItem).join("")
    : `<div class="card empty"><h2>No rounds yet</h2><p class="muted">Completed and backfilled rounds will show up here.</p></div>`;
}

function renderTrends(stats) {
  if (!stats.shooters.length) {
    return `<div class="card empty"><h2>No trend data yet</h2><p class="muted">Finish or backfill a round to see percentages.</p></div>`;
  }
  return stats.shooters
    .map((sh) => {
      return `<div class="card">
        <h2>${escapeHtml(sh.name)}</h2>
        <div class="grid-2">
          <div class="stat"><span class="muted">Hit %</span><b>${sh.pct}%</b></div>
          <div class="stat"><span class="muted">Birds</span><b>${sh.hits}/${sh.birds}</b></div>
          <div class="stat"><span class="muted">Best round</span><b>${sh.best_pct}%</b></div>
          <div class="stat"><span class="muted">Rolling avg</span><b>${sh.rolling_avg}%</b></div>
        </div>
        <h3 style="margin-top:14px">Trend</h3>
        <canvas class="chart" data-chart="${sh.shooter_id}"></canvas>
        <h3 style="margin-top:14px">Per-station %</h3>
        ${
          sh.stations.length
            ? sh.stations
                .map(
                  (st) =>
                    `<div class="spread small"><span>Station ${st.station_number}</span><strong>${st.pct}% · ${st.hits}/${st.birds}</strong></div>`
                )
                .join("")
            : `<p class="muted">No station scores yet.</p>`
        }
        <h3 style="margin-top:14px">Course comparison</h3>
        ${
          sh.courses.length
            ? sh.courses
                .map(
                  (c) =>
                    `<div class="spread small"><span>${escapeHtml(c.course)}</span><strong>${c.pct}% · ${c.rounds} rds</strong></div>`
                )
                .join("")
            : `<p class="muted">No courses yet.</p>`
        }
      </div>`;
    })
    .join("");
}

function drawCharts(stats) {
  document.querySelectorAll("canvas[data-chart]").forEach((canvas) => {
    const sh = stats.shooters.find((s) => String(s.shooter_id) === canvas.dataset.chart);
    if (!sh) return;
    const ctx = canvas.getContext("2d");
    const w = (canvas.width = canvas.clientWidth * 2);
    const h = (canvas.height = canvas.clientHeight * 2);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "#d7d0c2";
    ctx.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      const y = 16 + ((h - 32) * i) / 4;
      ctx.beginPath();
      ctx.moveTo(24, y);
      ctx.lineTo(w - 12, y);
      ctx.stroke();
    }
    const pts = sh.trend;
    if (!pts.length) return;
    ctx.strokeStyle = "#e85d04";
    ctx.fillStyle = "#e85d04";
    ctx.lineWidth = 4;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = 24 + ((w - 48) * i) / Math.max(1, pts.length - 1);
      const y = 16 + (h - 32) * (1 - p.pct / 100);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    pts.forEach((p, i) => {
      const x = 24 + ((w - 48) * i) / Math.max(1, pts.length - 1);
      const y = 16 + (h - 32) * (1 - p.pct / 100);
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
    });
  });
}

function renderRoundDetail() {
  const r = state.currentRound;
  if (!r) return go("history", "history");
  setTitle("Round");
  $("#screen").innerHTML = `
    <div class="card">
      <p class="muted">${r.date} · ${formatLabel(r.format)} · ${r.status}</p>
      <h2>${escapeHtml(r.course_name)}</h2>
      <p>${escapeHtml(r.city || "")}</p>
    </div>
    ${r.shooters
      .map((sh) => {
        const tot = r.totals.find((t) => t.shooter_id === sh.id);
        return `<div class="card"><div class="row">${badge(sh)}<div><strong>${escapeHtml(sh.name)}</strong><div>${tot.hits}/${tot.birds} · ${tot.pct}%</div></div></div></div>`;
      })
      .join("")}
    <div class="stack">
      <button class="btn-dark btn-block" data-resume="${r.id}">Edit / continue</button>
      <button class="btn-danger btn-block" id="delete-round">Delete round</button>
      <button class="btn-ghost btn-block" data-go="history">Back</button>
    </div>
  `;
}

function renderShooters() {
  setTitle("Shooters");
  $("#screen").innerHTML = `
    <div class="card stack">
      <button class="btn-primary btn-block" id="new-shooter">Add shooter</button>
      <button type="button" id="export-backup" class="btn-ghost btn-block">Export Backup (JSON)</button>
      <label class="btn-ghost btn-block" style="display:flex">Import / Restore Backup
        <input class="hidden" id="import-backup" type="file" accept="application/json,.json" />
      </label>
      <p class="muted small">Scores stay on this phone. Export a backup to Files or iCloud before switching devices.</p>
    </div>
    ${
      state.shooters.length
        ? state.shooters
            .map(
              (sh) => `<button class="list-btn" data-edit-shooter="${sh.id}">
                <div class="row">${badge(sh)}<div><strong>${escapeHtml(sh.name)}</strong>
                <div class="muted small">${sh.grade ? escapeHtml(sh.grade) : "Grade optional"}${sh.graduation_year ? " · Class of " + sh.graduation_year : ""}</div></div></div>
              </button>`
            )
            .join("")
        : `<div class="card empty"><h2>No shooters yet</h2><p class="muted">Add family, teammates, and friends. Profiles stay on this phone.</p></div>`
    }
  `;
}

function renderBackfill() {
  setTitle("Backfill");
  const b = state.backfill;
  if (b.mode === "choose") {
    $("#screen").innerHTML = `
      <div class="card empty">
        <h2>Add a past round</h2>
        <p class="muted">Scan an old scorecard or type the round in. Saved rounds feed history, station %, and trends.</p>
        <div class="stack">
          <button class="btn-primary btn-block" data-backfill-mode="scan">Scan old scorecard photo</button>
          <button class="btn-dark btn-block" data-backfill-mode="manual">Manual past round entry</button>
          <button class="btn-ghost btn-block" data-go="history">Cancel</button>
        </div>
      </div>`;
    return;
  }
  $("#screen").innerHTML = `
    <div class="card stack">
      <h2>${b.mode === "scan" ? "Scan old scorecard" : "Manual past round"}</h2>
      ${
        b.mode === "scan"
          ? `<label class="btn-dark btn-block" style="display:grid;place-items:center">Take photo
              <input class="hidden" type="file" accept="image/*" capture="environment" data-ocr="backfill" />
            </label>
            <label class="btn-ghost btn-block" style="display:grid;place-items:center">Upload photo
              <input class="hidden" type="file" accept="image/*" data-ocr="backfill" />
            </label>
            ${b.ocrBusy ? `<p>Reading completed scorecard…</p>` : ""}
            ${b.ocrNote ? `<p class="muted">${escapeHtml(b.ocrNote)}</p>` : ""}
            ${b.preview ? `<img class="preview" src="${b.preview}" alt="Old scorecard preview" />` : ""}`
          : ""
      }
    </div>
    <div class="card stack">
      ${courseChips("backfill")}
      <label class="field">Date<input id="bf-date" type="date" value="${escapeHtml(b.date)}" /></label>
      <label class="field">Course name<input id="bf-course" value="${escapeHtml(b.course_name)}" /></label>
      <label class="field">City<input id="bf-city" value="${escapeHtml(b.city)}" /></label>
      <label class="field">Format
        <select id="bf-format">
          <option value="sporting_clays" ${b.format === "sporting_clays" ? "selected" : ""}>Sporting Clays</option>
          <option value="five_stand" ${b.format === "five_stand" ? "selected" : ""}>5-Stand</option>
          <option value="custom" ${b.format === "custom" ? "selected" : ""}>Custom</option>
        </select>
      </label>
      <label class="field">Event (optional)<input id="bf-event" value="${escapeHtml(b.event_name)}" /></label>
    </div>
    <div class="card stack">
      <h2>Shooters</h2>
      ${shooterPicker(b.shooter_ids, "backfill")}
    </div>
    <div class="card stack">
      <div class="chips">
        <button class="chip ${b.entry === "stations" ? "active" : ""}" data-entry="stations">Station by station</button>
        <button class="chip ${b.entry === "total" ? "active" : ""}" data-entry="total">Quick total</button>
      </div>
      ${
        b.entry === "total"
          ? b.shooter_ids
              .map((id) => {
                const sh = shooterById(id);
                return `<label class="field">${escapeHtml(sh?.name || "Shooter")} total hits
                  <input type="number" min="0" data-quick-total="${id}" value="${b.quick_totals[id] ?? ""}" /></label>`;
              })
              .join("") || `<p class="muted">Select shooters first.</p>`
          : stationBuilder(b.stations, "backfill") +
            b.shooter_ids
              .map((id) => {
                const sh = shooterById(id);
                return `<div class="card" style="margin:0">
                  <strong>${escapeHtml(sh?.name || "Shooter")} hits</strong>
                  ${b.stations
                    .map(
                      (st, i) => `<div class="spread" style="margin-top:8px">
                        <span>Station ${st.station_number} · ${st.bird_count} birds</span>
                        <div class="stepper">
                          <button type="button" data-bf-hit="${id}" data-index="${i}" data-delta="-1">−</button>
                          <button type="button" class="count" data-bf-hit-edit="${id}" data-index="${i}">${st.hits?.[id] ?? 0}</button>
                          <button type="button" data-bf-hit="${id}" data-index="${i}" data-delta="1">+</button>
                        </div>
                      </div>`
                    )
                    .join("")}
                </div>`;
              })
              .join("")
      }
    </div>
    <button class="btn-primary btn-block" id="save-backfill">Save to history</button>
  `;
}

function liveTotals(round, shooterId) {
  let hits = 0;
  let birds = 0;
  for (const st of round.stations) {
    const h = st.hits[shooterId];
    if (h == null) continue;
    hits += h;
    birds += st.bird_count;
  }
  return {
    hits,
    birds,
    pct: birds ? Math.round((hits / birds) * 1000) / 10 : 0,
  };
}

function render() {
  const map = {
    home: renderHome,
    new: renderNew,
    score: renderScore,
    summary: renderSummary,
    history: renderHistory,
    round: renderRoundDetail,
    shooters: renderShooters,
    backfill: renderBackfill,
  };
  (map[state.view] || renderHome)();
  if (state.lastView !== state.view) {
    window.scrollTo(0, 0);
    state.lastView = state.view;
  }
}

function openModal(html) {
  $("#modal-root").innerHTML = `<div class="modal-backdrop" id="modal-backdrop"><div class="modal">${html}</div></div>`;
}

function closeModal() {
  $("#modal-root").innerHTML = "";
}

function shooterForm(sh = null, prefix = "shooters") {
  const color = sh?.badge_color || COLORS[state.shooters.length % COLORS.length];
  openModal(`
    <h2>${sh ? "Edit shooter" : "Add shooter"}</h2>
    <div class="stack">
      <label class="field">Name<input id="sh-name" value="${escapeHtml(sh?.name || "")}" /></label>
      <label class="field">Graduation year<input id="sh-year" type="number" value="${escapeHtml(sh?.graduation_year || "")}" placeholder="2028" /></label>
      <label class="field">Grade<input id="sh-grade" value="${escapeHtml(sh?.grade || "")}" placeholder="Junior" /></label>
      <label class="field">Notes<textarea id="sh-notes">${escapeHtml(sh?.notes || "")}</textarea></label>
      <label class="field">Initials<input id="sh-initials" value="${escapeHtml(sh?.initials || "")}" maxlength="3" /></label>
      <div class="chips">${COLORS.map((c) => `<button type="button" class="chip ${c === color ? "active" : ""}" data-color="${c}" style="background:${c};color:#fff">${c === color ? "✓" : ""}</button>`).join("")}</div>
      <button class="btn-primary btn-block" id="save-shooter" data-id="${sh?.id || ""}" data-prefix="${prefix}">Save shooter</button>
      ${sh ? `<button class="btn-danger btn-block" id="delete-shooter" data-id="${sh.id}">Delete shooter</button>` : ""}
      <button class="btn-ghost btn-block" id="close-modal">Cancel</button>
    </div>
  `);
  state.editingShooter = { color, prefix };
}

async function saveShooterFromModal() {
  const name = $("#sh-name").value.trim();
  if (!name) return toast("Name is required");
  const payload = {
    name,
    graduation_year: $("#sh-year").value,
    grade: $("#sh-grade").value,
    notes: $("#sh-notes").value,
    initials: $("#sh-initials").value,
    badge_color: state.editingShooter?.color || COLORS[0],
  };
  const id = $("#save-shooter").dataset.id;
  const saved = id
    ? await api(`/api/shooters/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
    : await api("/api/shooters", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  await refreshCore();
  const prefix = $("#save-shooter").dataset.prefix;
  if (prefix === "draft" && !state.draft.shooter_ids.includes(saved.id)) state.draft.shooter_ids.push(saved.id);
  if (prefix === "backfill" && !state.backfill.shooter_ids.includes(saved.id)) state.backfill.shooter_ids.push(saved.id);
  closeModal();
  render();
}

function collectDraftFields() {
  const d = state.draft;
  if ($("#draft-course")) d.course_name = $("#draft-course").value;
  if ($("#draft-city")) d.city = $("#draft-city").value;
  if ($("#draft-date")) d.date = $("#draft-date").value;
  if ($("#draft-event")) d.event_name = $("#draft-event").value;
  if ($("#draft-notes")) d.notes = $("#draft-notes").value;
}

function collectBackfillFields() {
  const b = state.backfill;
  if ($("#bf-course")) b.course_name = $("#bf-course").value;
  if ($("#bf-city")) b.city = $("#bf-city").value;
  if ($("#bf-date")) b.date = $("#bf-date").value;
  if ($("#bf-event")) b.event_name = $("#bf-event").value;
  if ($("#bf-format")) b.format = $("#bf-format").value;
  document.querySelectorAll("[data-quick-total]").forEach((inp) => {
    b.quick_totals[inp.dataset.quickTotal] = inp.value;
  });
}

function stationsFor(prefix) {
  return prefix === "backfill" ? state.backfill.stations : state.draft.stations;
}

async function runOcr(file, target) {
  const bucket = target === "backfill" ? state.backfill : state.draft;
  bucket.ocrBusy = true;
  bucket.preview = URL.createObjectURL(file);
  render();
  try {
    const result = await api("/api/ocr", { method: "POST", file, completed: target === "backfill" });
    bucket.scorecard_path = result.preview;
    bucket.preview = result.preview;
    bucket.scorecard_preview = result.preview;
    const parsed = result.parsed || {};
    if (parsed.course_name) bucket.course_name = parsed.course_name;
    if (parsed.city) bucket.city = parsed.city;
    if (parsed.date) bucket.date = parsed.date;
    if (parsed.format) bucket.format = parsed.format;
    if (parsed.stations?.length) {
      bucket.stations = parsed.stations.map((st) => ({
        station_number: st.station_number,
        bird_count: st.bird_count,
        hits: {},
      }));
      if (target === "backfill" && parsed.shooter_hits?.length && bucket.shooter_ids.length) {
        parsed.shooter_hits.forEach((hits, idx) => {
          const shooterId = bucket.shooter_ids[idx];
          if (!shooterId) return;
          hits.forEach((h, sIdx) => {
            if (bucket.stations[sIdx] && h != null) bucket.stations[sIdx].hits[shooterId] = h;
          });
        });
      } else if (target === "backfill" && parsed.stations.some((s) => s.hits?.length) && bucket.shooter_ids[0]) {
        parsed.stations.forEach((st, sIdx) => {
          if (st.hits?.[0] != null && bucket.stations[sIdx]) {
            bucket.stations[sIdx].hits[bucket.shooter_ids[0]] = st.hits[0];
          }
        });
      }
    }
    bucket.ocrNote = parsed.stations?.length
      ? `Read ${parsed.station_count} stations · ${parsed.total_birds} birds. Tap any number to fix it.`
      : "Could not read stations clearly. Set bird counts by hand.";
    bucket.raw_text = result.text || "";
  } catch (err) {
    bucket.ocrNote = err.message;
  } finally {
    bucket.ocrBusy = false;
    render();
  }
}

async function persistScore(shooterId, hits) {
  const r = state.currentRound;
  const station = r.stations.find((s) => s.station_number === r.current_station) || r.stations[0];
  state.currentRound = await api(`/api/rounds/${r.id}/score`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      station_id: station.id,
      shooter_id: shooterId,
      hits,
      current_station: station.station_number,
    }),
  });
  render();
}

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const tab = btn.dataset.tab;
    if (tab === "new") state.draft = state.draft.course_name ? state.draft : emptyDraft();
    await refreshCore();
    go(tab, tab);
  });
});

document.body.addEventListener("click", async (e) => {
  const t = e.target.closest("button, a, label");
  if (!t) return;
  try {

    if (t.id === "export-csv") {
      const csv = await api(`/api/export.csv?${filterQuery()}`);
      downloadFile("clay-scorekeeper.csv", csv, "text/csv;charset=utf-8");
      toast("CSV exported");
      return;
    }
    if (t.id === "export-backup") {
      const backup = await api("/api/backup");
      downloadFile("clay-scorekeeper-backup.json", JSON.stringify(backup, null, 2), "application/json");
      toast("Backup exported");
      return;
    }
    if (t.dataset.go) {
      if (t.dataset.go === "backfill") state.backfill = emptyBackfill();
      if (t.dataset.go === "new") state.draft = emptyDraft();
      await refreshCore();
      const tab = ["home", "new", "history", "shooters"].includes(t.dataset.go) ? t.dataset.go : state.tab;
      return go(t.dataset.go, tab === "backfill" ? "history" : tab);
    }
    if (t.dataset.resume) {
      state.currentRound = await api(`/api/rounds/${t.dataset.resume}`);
      if (state.currentRound.status === "completed") {
        state.currentRound = await api(`/api/rounds/${t.dataset.resume}/reopen`, { method: "POST" });
      }
      return go("score", "new");
    }
    if (t.dataset.openRound) {
      state.currentRound = await api(`/api/rounds/${t.dataset.openRound}`);
      return go(state.currentRound.status === "completed" ? "summary" : "score", "history");
    }
    if (t.dataset.format) {
      collectDraftFields();
      state.draft.format = t.dataset.format;
      if (t.dataset.format === "five_stand") state.draft.stations = fiveStandStations();
      if (t.dataset.format === "sporting_clays" && state.draft.stations.length < 10) {
        state.draft.stations = sportingPreset();
      }
      return render();
    }
    if (t.dataset.preset === "five") {
      collectDraftFields();
      state.draft.format = "five_stand";
      state.draft.stations = fiveStandStations();
      return render();
    }
    if (t.dataset.preset === "sporting") {
      collectDraftFields();
      state.draft.format = "sporting_clays";
      state.draft.stations = sportingPreset();
      return render();
    }
    if (t.dataset.course) {
      const target = t.dataset.target === "backfill" ? state.backfill : state.draft;
      target.course_name = t.dataset.course;
      target.city = t.dataset.city;
      return render();
    }
    if (t.dataset.toggleShooter) {
      const id = Number(t.dataset.toggleShooter);
      const bucket = t.dataset.prefix === "backfill" ? state.backfill : state.draft;
      if (t.dataset.prefix === "draft") collectDraftFields();
      else collectBackfillFields();
      bucket.shooter_ids = bucket.shooter_ids.includes(id)
        ? bucket.shooter_ids.filter((x) => x !== id)
        : [...bucket.shooter_ids, id];
      return render();
    }
    if (t.dataset.addShooter) {
      if (t.dataset.addShooter === "draft") collectDraftFields();
      else collectBackfillFields();
      return shooterForm(null, t.dataset.addShooter);
    }
    if (t.dataset.addStation) {
      const prefix = t.dataset.addStation;
      if (prefix === "draft") collectDraftFields();
      else collectBackfillFields();
      const stations = stationsFor(prefix);
      stations.push({ station_number: stations.length + 1, bird_count: 4, hits: {} });
      return render();
    }
    if (t.dataset.removeStation) {
      const prefix = t.dataset.removeStation;
      const stations = stationsFor(prefix);
      stations.splice(Number(t.dataset.index), 1);
      stations.forEach((st, i) => (st.station_number = i + 1));
      return render();
    }
    if (t.dataset.birdsDelta) {
      const stations = stationsFor(t.dataset.birdsDelta);
      const st = stations[Number(t.dataset.index)];
      st.bird_count = Math.max(1, Math.min(25, st.bird_count + Number(t.dataset.delta)));
      return render();
    }
    if (t.dataset.birdsEdit) {
      const stations = stationsFor(t.dataset.birdsEdit);
      const st = stations[Number(t.dataset.index)];
      const next = prompt("Birds at this station", st.bird_count);
      if (next != null) st.bird_count = Math.max(1, Math.min(25, Number(next) || st.bird_count));
      return render();
    }
    if (t.id === "start-round") {
      collectDraftFields();
      const d = state.draft;
      const round = await api("/api/rounds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(d),
      });
      state.currentRound = round;
      state.draft = emptyDraft();
      await refreshCore();
      return go("score", "new");
    }
    if (t.dataset.jump) {
      const r = state.currentRound;
      state.currentRound = await api(`/api/rounds/${r.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_station: Number(t.dataset.jump) }),
      });
      return render();
    }
    if (t.dataset.hit != null && t.dataset.shooter) {
      return persistScore(Number(t.dataset.shooter), Number(t.dataset.hit));
    }
    if (t.dataset.hitDelta) {
      const r = state.currentRound;
      const station = r.stations.find((s) => s.station_number === r.current_station);
      const current = station.hits[t.dataset.shooter];
      const next = Math.max(0, Math.min(station.bird_count, (current == null ? 0 : current) + Number(t.dataset.hitDelta)));
      return persistScore(Number(t.dataset.shooter), next);
    }
    if (t.dataset.liveBirds) {
      const r = state.currentRound;
      const station = r.stations.find((s) => s.station_number === r.current_station);
      state.currentRound = await api(`/api/rounds/${r.id}/station`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          station_id: station.id,
          bird_count: station.bird_count + Number(t.dataset.liveBirds),
        }),
      });
      return render();
    }
    if (t.id === "prev-station" || t.id === "next-station") {
      const r = state.currentRound;
      const delta = t.id === "next-station" ? 1 : -1;
      const next = Math.max(1, Math.min(r.stations.length, r.current_station + delta));
      state.currentRound = await api(`/api/rounds/${r.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_station: next }),
      });
      return render();
    }
    if (t.id === "finish-round") {
      const r = state.currentRound;
      const missing = r.stations.some((st) => r.shooters.some((sh) => st.hits[sh.id] == null));
      if (missing && !confirm("Some stations still have no hits entered. Complete this round anyway?")) return;
      state.currentRound = await api(`/api/rounds/${r.id}/complete`, { method: "POST" });
      await refreshCore();
      return go("summary", "history");
    }
    if (t.dataset.historyMode) {
      state.historyMode = t.dataset.historyMode;
      return render();
    }
    if (t.id === "new-shooter") return shooterForm();
    if (t.dataset.editShooter) return shooterForm(shooterById(t.dataset.editShooter));
    if (t.id === "close-modal" || t.id === "modal-backdrop") return closeModal();
    if (t.dataset.color) {
      state.editingShooter.color = t.dataset.color;
      document.querySelectorAll("[data-color]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.color === t.dataset.color);
        btn.textContent = btn.dataset.color === t.dataset.color ? "✓" : "";
      });
      return;
    }
    if (t.id === "save-shooter") return saveShooterFromModal();
    if (t.id === "delete-shooter") {
      if (!confirm("Delete this shooter?")) return;
      await api(`/api/shooters/${t.dataset.id}`, { method: "DELETE" });
      await refreshCore();
      closeModal();
      return render();
    }
    if (t.id === "delete-round") {
      if (!confirm("Delete this round? This cannot be undone.")) return;
      await api(`/api/rounds/${state.currentRound.id}`, { method: "DELETE" });
      state.currentRound = null;
      await refreshCore();
      return go("history", "history");
    }
    if (t.dataset.backfillMode) {
      state.backfill.mode = t.dataset.backfillMode;
      if (t.dataset.backfillMode === "manual") state.backfill.stations = sportingPreset();
      return render();
    }
    if (t.dataset.entry) {
      collectBackfillFields();
      state.backfill.entry = t.dataset.entry;
      return render();
    }
    if (t.dataset.bfHit) {
      collectBackfillFields();
      const st = state.backfill.stations[Number(t.dataset.index)];
      const id = t.dataset.bfHit;
      const cur = Number(st.hits[id] || 0);
      st.hits[id] = Math.max(0, Math.min(st.bird_count, cur + Number(t.dataset.delta)));
      return render();
    }
    if (t.dataset.bfHitEdit) {
      const st = state.backfill.stations[Number(t.dataset.index)];
      const id = t.dataset.bfHitEdit;
      const next = prompt("Hits at this station", st.hits[id] ?? 0);
      if (next != null) st.hits[id] = Math.max(0, Math.min(st.bird_count, Number(next) || 0));
      return render();
    }
    if (t.id === "save-backfill") {
      collectBackfillFields();
      const b = state.backfill;
      const payload = {
        ...b,
        completed: true,
        shooter_ids: b.shooter_ids,
        stations: b.stations.map((st) => ({
          station_number: st.station_number,
          bird_count: st.bird_count,
          hits: st.hits,
        })),
        quick_totals: b.entry === "total" ? b.quick_totals : null,
      };
      const round = await api("/api/rounds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      state.currentRound = round;
      state.backfill = emptyBackfill();
      await refreshCore();
      toast("Past round saved");
      return go("summary", "history");
    }
  } catch (err) {
    toast(err.message);
  }
});

document.body.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.id === "import-backup" && t.files?.[0]) {
    try {
      const text = await t.files[0].text();
      const payload = JSON.parse(text);
      if (!confirm("Restore this backup? Current scores on this phone will be replaced.")) return;
      await api("/api/backup", { method: "POST", body: payload });
      await refreshCore();
      toast("Backup restored");
      render();
    } catch (err) {
      toast(err.message || "Could not restore that backup");
    }
    return;
  }
  if (t.dataset.ocr && t.files?.[0]) {
    if (t.dataset.ocr === "draft") collectDraftFields();
    else collectBackfillFields();
    await runOcr(t.files[0], t.dataset.ocr);
  }
  if (t.id === "filter-shooter") {
    state.filters.shooterId = t.value;
    loadHistoryBody();
  }
  if (t.id === "filter-course") {
    state.filters.course = t.value;
    loadHistoryBody();
  }
  if (t.id === "filter-format") {
    state.filters.format = t.value;
    loadHistoryBody();
  }
  if (t.id === "filter-season") {
    state.filters.season = t.value;
    render();
  }
  if (t.id === "filter-from") {
    state.filters.from = t.value;
    loadHistoryBody();
  }
  if (t.id === "filter-to") {
    state.filters.to = t.value;
    loadHistoryBody();
  }
  if (t.id === "bf-format") {
    collectBackfillFields();
    if (t.value === "five_stand") state.backfill.stations = fiveStandStations();
    if (t.value === "sporting_clays") state.backfill.stations = sportingPreset();
    render();
  }
});

refreshCore()
  .then(() => render())
  .catch((err) => {
    $("#screen").innerHTML = `<div class="card"><h2>Could not load</h2><p>${escapeHtml(err.message)}</p></div>`;
  });
