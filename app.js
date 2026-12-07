(function () {
"use strict";
var CFG = window.GYMLOG_CONFIG || {};
var S = { tab: "today", draft: null, editDraft: null, openHist: {}, openExHist: {}, addQuery: "", swapIdx: null, swapQuery: "", swapPair: false, swapFirst: null, addPair: false, addFirst: null, histQuery: "", histLimit: 30, timer: null };
var $main = document.getElementById("main");
var $status = document.getElementById("status");

var store = new window.GymStore.Store({
  clientId: (CFG.googleClientId || "").trim(),
  onChange: function () { dirtyCache(); refreshDraftFromStore(); render(); },
  onStatus: function () { renderStatus(); if (S.tab === "sync") render(); }
});

function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function num(v) { var n = parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : null; }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function todayISO() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
function fmtDate(iso) { try { var d = new Date(iso + "T12:00:00"), o = { weekday: "short", day: "numeric", month: "short" }; if (d.getFullYear() !== new Date().getFullYear()) o.year = "numeric"; return d.toLocaleDateString("en-GB", o); } catch (e) { return iso; } }
function fmtTime(ms) { try { return new Date(ms).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function note(t, err) { $status.textContent = t || ""; $status.className = "status" + (err ? " err" : ""); }

function workouts() {
  return store.list("workouts").sort(function (a, b) { return (a.day - b.day) || ((a.order || 0) - (b.order || 0)) || String(a.name).localeCompare(String(b.name)); });
}
var listCache = null, histCache = null;
function dirtyCache() { listCache = null; histCache = null; }
function sessions() { if (!listCache) listCache = store.list("sessions").sort(function (a, b) { return (b.startedAt || 0) - (a.startedAt || 0); }); return listCache; }
function exKey(n) { return String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
function topWeight(ex) { var t = null; (ex.sets || []).forEach(function (st) { if ((st.done || st.r != null) && st.w != null && (t == null || st.w > t)) t = st.w; }); return t; }
// Every finished session's sets, grouped by exercise name, newest first.
function historyIndex() {
  if (histCache) return histCache;
  var idx = {};
  sessions().forEach(function (s) {
    if (!s.finishedAt) return;
    (s.exercises || []).forEach(function (ex) {
      var raw = setsRaw(ex); if (!raw) return;
      var k = exKey(ex.name);
      (idx[k] = idx[k] || []).push({ date: s.date, sid: s.id, name: ex.name, raw: raw, top: topWeight(ex), unit: ex.unit, note: ex.note || "",
        sets: (ex.sets || []).filter(function (st) { return st.done || st.r != null; }).map(function (st) { return { w: st.w, r: st.r }; }) });
    });
  });
  histCache = idx; return idx;
}
function knownExercises() {
  var out = {}, idx = historyIndex();
  workouts().forEach(function (w) { (w.exercises || []).forEach(function (ex) { var k = exKey(ex.name); if (!out[k]) out[k] = { name: ex.name, tpl: ex, last: null, date: "" }; }); });
  Object.keys(idx).forEach(function (k) { var e = idx[k][0]; if (!out[k]) out[k] = { name: e.name, tpl: null, last: null, date: "" }; out[k].last = e.top; out[k].date = e.date; out[k].unit = e.unit; });
  return out;
}
function exMeta(e) { return e.last != null ? 'last ' + esc(e.last) + ' kg' : (e.tpl ? 'in your plan' : ''); }
function exResults(query, action, exclude) {
  var q = exKey(query); if (!q) return '';
  var all = knownExercises(), words = q.split(" ");
  var keys = Object.keys(all).filter(function (k) { return k !== exclude && words.every(function (w) { return k.indexOf(w) >= 0; }); });
  keys.sort(function (a, b) { return String(all[b].date).localeCompare(String(all[a].date)); });
  var h = keys.slice(0, 6).map(function (k) {
    return '<button data-action="' + action + '" data-key="' + esc(k) + '"><span>' + esc(all[k].name) + '</span><span class="meta">' + exMeta(all[k]) + '</span></button>'; }).join('');
  if (!all[q]) h += '<button data-action="' + action + '" data-new="1"><span class="new">+ New exercise “' + esc(query.trim()) + '”</span></button>';
  return h;
}
function renderAddResults() { return exResults(S.addQuery, "addex", S.addFirst ? exKey(S.addFirst.name) : undefined); }
/* Alternatives for a swap: what sits in the same slot in your other variations of this day. */
function swapSuggestions(i) {
  var d = S.draft, cur = d.exercises[i], all = knownExercises(), seen = {}, out = [];
  seen[exKey(cur.name)] = 1; if (cur.swappedFrom) seen[exKey(cur.swappedFrom)] = 0;
  d.exercises.forEach(function (ex, k) { if (k !== i) seen[exKey(ex.name)] = 1; });
  if (cur.swappedFrom && all[exKey(cur.swappedFrom)]) { out.push(exKey(cur.swappedFrom)); seen[exKey(cur.swappedFrom)] = 1; }
  workouts().filter(function (w) { return w.id !== d.workoutId && w.day === d.day; }).forEach(function (w) {
    var ex = (w.exercises || [])[i], k = ex && exKey(ex.name);
    if (k && !seen[k] && all[k]) { seen[k] = 1; out.push(k); }
  });
  // Then exercises that share a movement word (row, press, fly, raise...) with this one, most recent first.
  var STOP = { single: 1, arm: 1, leg: 1, machine: 1, cable: 1, dumbbell: 1, barbell: 1, band: 1, banded: 1, seated: 1, standing: 1, with: 1, the: 1, and: 1, box: 1, "1": 1, "2": 1 };
  var sig = function (k) { return k.split(" ").filter(function (x) { return x.length > 2 && !STOP[x]; }); };
  var mine = sig(exKey(cur.swappedFrom || cur.name));
  Object.keys(all).filter(function (k) { return !seen[k] && sig(k).some(function (x) { return mine.indexOf(x) >= 0; }); })
    .sort(function (a, b) { return String(all[b].date).localeCompare(String(all[a].date)); })
    .forEach(function (k) { out.push(k); });
  return out.slice(0, 5);
}
function renderSwapResults() {
  var i = S.swapIdx, cur = S.draft.exercises[i], skip = S.swapFirst ? exKey(S.swapFirst.name) : exKey(cur.name);
  if (S.swapQuery.trim()) return exResults(S.swapQuery, "swapto", skip);
  var all = knownExercises(), sug = swapSuggestions(i).filter(function (k) { return k !== skip; });
  if (!sug.length) return '<div class="muted small">Type to search your exercises, or add a new one.</div>';
  return '<div class="group-label">Suggestions</div>' + sug.map(function (k) {
    var lbl = (cur.swappedFrom && k === exKey(cur.swappedFrom)) ? 'original' : exMeta(all[k]);
    return '<button data-action="swapto" data-key="' + esc(k) + '"><span>' + esc(all[k].name) + '</span><span class="meta">' + lbl + '</span></button>'; }).join('');
}
function newExercise(name, t, e, nSets) {
  var n = nSets || Math.max(1, parseInt(t.sets, 10) || 3), sets = [];
  for (var k = 0; k < n; k++) sets.push({ w: null, r: null, done: false });
  return { name: name, group: null, unit: t.unit || (e && e.unit) || "reps", perSide: !!t.perSide, sets: sets,
    repMin: t.repMin != null ? t.repMin : null, repMax: t.repMax != null ? t.repMax : null,
    weight: t.weight != null ? t.weight : (e && e.last != null ? e.last : null), rest: 0, cue: t.cue || "", video: t.video || "", note: "" };
}
function pickOf(key, isNew) {
  var all = knownExercises(), e = isNew ? null : all[key];
  var name = isNew ? S.swapQuery.trim() : (e && e.name); return name ? { name: name, e: e } : null;
}
function resetSwap() { S.swapIdx = null; S.swapQuery = ""; S.swapPair = false; S.swapFirst = null; }
/* Replace exercise i with one exercise, or (pair mode) with a superset of two. */
function swapExercise(i, key, isNew) {
  var p = pickOf(key, isNew); if (!p) return;
  if (S.swapPair && !S.swapFirst) { S.swapFirst = p; S.swapQuery = ""; render(); var q = document.getElementById("swap-q"); if (q) q.focus({ preventScroll: true }); return; }
  var picks = S.swapPair ? [S.swapFirst, p] : [p], old = S.draft.exercises[i];
  var go = function () {
    var orig = old.swappedFrom || old.name, group = old.group;
    if (picks.length > 1 && !group) group = nextGroup();
    var made = picks.map(function (pk) {
      var t = (pk.e && pk.e.tpl) || {}, nx = newExercise(pk.name, t, pk.e, t.sets ? null : old.sets.length);
      if (t.repMin == null && t.repMax == null && nx.unit === old.unit) { nx.repMin = old.repMin; nx.repMax = old.repMax; }
      nx.group = group;
      if (exKey(orig) !== exKey(pk.name)) nx.swappedFrom = orig;
      return nx;
    });
    Array.prototype.splice.apply(S.draft.exercises, [i, 1].concat(made));
    resetSwap(); saveDraft(true); render();
    var el = document.getElementById("ex-" + i); if (el && el.scrollIntoView) el.scrollIntoView({ block: "start" });
  };
  var label = picks.map(function (pk) { return pk.name; }).join(" + ");
  var logged = old.sets.some(function (st) { return st.done || st.r != null || st.w != null; });
  if (logged) confirmBox("Swap " + old.name + " for " + label + "? The sets you logged for " + old.name + " will be lost.", "Swap", go); else go();
}
function nextGroup() {
  var used = {}; S.draft.exercises.forEach(function (x) { if (x.group) used[x.group] = 1; });
  return "ABCDEFGHIJ".split("").filter(function (c) { return !used[c]; })[0] || "Z";
}
function addExercise(key, isNew) {
  var all = knownExercises(), e = isNew ? null : all[key];
  var name = isNew ? S.addQuery.trim() : e.name; if (!name) return;
  var p = { name: name, e: e };
  if (S.addPair && !S.addFirst) { S.addFirst = p; S.addQuery = ""; render(); var aq = document.getElementById("add-q"); if (aq) aq.focus({ preventScroll: true }); return; }
  var picks = S.addPair ? [S.addFirst, p] : [p], g = picks.length > 1 ? nextGroup() : null;
  picks.forEach(function (pk) { var nx = newExercise(pk.name, (pk.e && pk.e.tpl) || {}, pk.e); nx.group = g; S.draft.exercises.push(nx); });
  var first = S.draft.exercises.length - picks.length;
  S.addQuery = ""; S.addPair = false; S.addFirst = null; saveDraft(true); render();
  var el0 = document.getElementById("ex-" + first); if (el0 && el0.scrollIntoView) { el0.scrollIntoView({ block: "start" }); return; }
  var el = document.getElementById("ex-" + (S.draft.exercises.length - 1)); if (el && el.scrollIntoView) el.scrollIntoView({ block: "start" });
}
function bestOf(list) { var b = null; list.forEach(function (e) { if (e.top != null && (b == null || e.top > b.top)) b = e; }); return b; }

/* ---------- formatting ---------- */
function repText(ex) {
  var u = ex.unit === "secs" ? "s" : "";
  if (ex.repMin == null && ex.repMax == null) return "";
  var r = (ex.repMin != null && ex.repMax != null && ex.repMin !== ex.repMax) ? (ex.repMin + "–" + ex.repMax) : (ex.repMax != null ? ex.repMax : ex.repMin);
  return r + u + (ex.perSide ? "/side" : "");
}
function targetText(ex) {
  var n = Array.isArray(ex.sets) ? ex.sets.length : (ex.sets || 0);
  var rt = repText(ex), p = [rt ? n + " × " + rt : n + " set" + (n === 1 ? "" : "s")];
  if (ex.weight != null && ex.weight !== "") p.push(ex.weight + " kg");
  if (ex.rest) p.push("rest " + ex.rest + "s");
  return p.join(" · ");
}
function targetReps(ex) { return ex.repMax != null ? ex.repMax : ex.repMin; }
function groupsOf(list) {
  var out = [], cur = null;
  (list || []).forEach(function (ex, i) {
    if (ex.group) { if (cur && cur.group === ex.group) cur.items.push({ ex: ex, i: i }); else { cur = { group: ex.group, items: [{ ex: ex, i: i }] }; out.push(cur); } }
    else { cur = null; out.push({ group: null, items: [{ ex: ex, i: i }] }); }
  });
  return out;
}

/* ---------- session persistence ---------- */
var saveT = null;
function saveDraft(now) {
  if (saveT) { clearTimeout(saveT); saveT = null; }
  if (!S.draft) return;
  var go = function () { var d = clone(S.draft); store.put("sessions", d.id, d); S.draft.updatedAt = store.data.sessions[d.id].updatedAt; dirtyCache(); };
  if (now) go(); else saveT = setTimeout(go, 500);
}
function openSession() { return sessions().filter(function (s) { return !s.finishedAt; })[0] || null; }
function refreshDraftFromStore() {
  if (!S.draft) { var o = openSession(); if (o) S.draft = clone(o); return; }
  var r = store.data.sessions[S.draft.id];
  if (!r || r.deleted) { S.draft = null; return; }
  if ((r.updatedAt || 0) > (S.draft.updatedAt || 0) && !isTyping()) { var id = S.draft.id; S.draft = clone(r); S.draft.id = id; }
}
function isTyping() { var a = document.activeElement; return a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && $main.contains(a); }

/* ---------- status ---------- */
function renderStatus() {
  var st = store.state, map = {
    local: ["Saved on phone", ""], synced: ["Synced to Drive", "ok"], pending: ["Changes waiting to sync", ""],
    syncing: ["Syncing…", ""], offline: ["Offline · saved on phone", "warn"], signin: ["Tap Sync to sign in", "warn"], error: ["Sync problem", "warn"], idle: ["", ""]
  };
  var m = map[st] || ["", ""];
  var ts = document.getElementById("top-sync"); if (ts) ts.textContent = m[0];
  var b = document.getElementById("tab-sync");
  b.textContent = st === "synced" ? "Sync ✓" : (st === "signin" || st === "error" || st === "offline") ? "Sync !" : "Sync";
  if (st === "error") note(store.detail, true);
  else if ($status.className.indexOf("err") >= 0) note("");
  return m;
}

/* ---------- render ---------- */
function render() {
  ["today", "plan", "history", "sync"].forEach(function (t) { var b = document.getElementById("tab-" + t); if (t === S.tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  if (isTyping()) return;
  var h;
  if (S.tab === "today") h = S.draft ? renderSession() : renderPicker();
  else if (S.tab === "plan") h = S.editDraft ? renderEditor() : renderPlan();
  else if (S.tab === "history") h = renderHistory();
  else h = renderSync();
  $main.innerHTML = h;
}
function lastFinished() { return sessions().filter(function (s) { return s.finishedAt; })[0]; }
function suggestedDay() { var l = lastFinished(); return (!l || !l.day) ? 1 : ((l.day % 3) + 1); }
function dayLabel(d, list) { var sec = list && list[0] && list[0].section; return sec ? sec : (d === 0 ? 'Custom sessions' : 'Day ' + d); }
function dayList(ws) { var s = {}; ws.forEach(function (w) { s[w.day] = 1; }); return Object.keys(s).map(Number).sort(function (a, b) { return a - b; }); }

function renderPicker() {
  var ws = workouts();
  if (!ws.length) return '<div class="card"><h2>No workouts yet</h2><p class="muted">Add one under Plan, or sync with Google Drive to load your programme.</p></div>';
  var sug = suggestedDay(), l = lastFinished();
  var h = '<section><div class="card"><h2>Pick today\'s session</h2><div class="muted small">' + (l ? ('Last: ' + esc(l.workoutName) + ' on ' + esc(fmtDate(l.date)) + '. ') : '') + 'Day ' + sug + ' is next in the rotation.</div></div>';
  dayList(ws).forEach(function (day) {
    var list = ws.filter(function (w) { return w.day === day; });
    h += '<div class="sec-h"><h2>' + dayLabel(day, list) + '</h2>' + (day === sug ? '<span class="pill accent">Next up</span>' : '') + '</div>';
    list.forEach(function (w) {
      var nx = day === sug && w === list[0];
      h += '<div class="card wo' + (nx ? ' next' : '') + '"><div class="grow"><h3>' + esc(w.name) + '</h3><div class="muted small">' + esc(w.variant || "") + (w.variant ? ' · ' : '') + (w.exercises || []).length + ' exercises</div></div>' +
        '<button class="btn' + (nx || day === 0 ? ' primary' : '') + '" data-action="start" data-id="' + esc(w.id) + '">Start</button></div>';
    });
  });
  return h + '</section>';
}

function renderSession() {
  var s = S.draft, done = 0, total = 0;
  (s.exercises || []).forEach(function (ex) { (ex.sets || []).forEach(function (st) { total++; if (st.done) done++; }); });
  var h = '<section><div class="card"><div class="row"><div class="grow"><h2>' + esc(s.workoutName) + '</h2><div class="muted small">' + esc(fmtDate(s.date)) + (s.variant ? ' · ' + esc(s.variant) : '') + ' · ' + done + '/' + total + ' sets done</div></div>' +
    (s.finishedAt ? '<span class="pill done">Finished</span>' : '') + '</div>';
  if (s.warmup) h += '<div class="cue"><strong>Warm-up:</strong> ' + esc(s.warmup) + '</div>';
  h += '</div>';
  groupsOf(s.exercises).forEach(function (g) {
    if (g.group) {
      h += '<div class="ss"><div class="group-label">Superset ' + esc(g.group) + ' · do back-to-back</div>';
      g.items.forEach(function (it, k) { h += renderExCard(it.ex, it.i, g.group + (k + 1)); });
      h += '</div>';
    } else h += renderExCard(g.items[0].ex, g.items[0].i, null);
  });
  h += '<div class="card addbox"><h3>Add an exercise</h3><div class="seg" role="group" aria-label="Add">' +
    '<button class="btn small' + (!S.addPair ? ' primary' : '') + '" data-action="addmode" data-pair="0" aria-pressed="' + !S.addPair + '">One exercise</button>' +
    '<button class="btn small' + (S.addPair ? ' primary' : '') + '" data-action="addmode" data-pair="1" aria-pressed="' + S.addPair + '">Superset of two</button></div>' +
    (S.addFirst ? '<div class="picked"><span class="pill">1</span> ' + esc(S.addFirst.name) + ' <button class="btn link" data-action="addundo">Change</button></div>' : '') +
    '<label class="f" for="add-q">' + (!S.addPair ? 'Search your exercises' : (S.addFirst ? 'Second exercise of the superset' : 'First exercise of the superset')) + '<input id="add-q" type="search" autocomplete="off" placeholder="e.g. row, curl, plank" value="' + esc(S.addQuery) + '"></label><div id="add-results" class="addlist">' + renderAddResults() + '</div></div>';
  h += '<label class="f" for="sess-note">Session notes<textarea id="sess-note" data-field="sessnote" placeholder="Energy, sleep, anything that felt off">' + esc(s.note || "") + '</textarea></label>';
  h += '<div class="row">' + (s.finishedAt ? '<button class="btn primary grow" data-action="close">Done</button>' : '<button class="btn primary grow" data-action="finish">Finish workout</button>') +
    '<button class="btn danger" data-action="discard">' + (s.finishedAt ? 'Delete' : 'Discard') + '</button></div>';
  return h + '</section>';
}
function renderExCard(ex, i, tag) {
  var allDone = (ex.sets || []).length && ex.sets.every(function (st) { return st.done; });
  var unitLbl = ex.unit === "secs" ? "Secs" : "Reps";
  var h = '<div class="card ex" id="ex-' + i + '"><div class="row"><div class="grow"><h3>' + (tag ? '<span class="pill">' + esc(tag) + '</span> ' : '') + esc(ex.name) + '</h3>' +
    '<div class="target">' + esc(targetText(ex)) + '</div>' + (ex.swappedFrom ? '<div class="muted small">Swapped in for ' + esc(ex.swappedFrom) + '</div>' : '') + '</div>' + (allDone ? '<span class="pill done">Done</span>' : '') + '</div>';
  if (ex.cue || ex.video) h += '<div class="cue">' + esc(ex.cue || '') + (ex.video && /^https:\/\/www\.youtube\.com\//.test(ex.video) ? (ex.cue ? ' · ' : '') + '<a href="' + esc(ex.video) + '" target="_blank" rel="noopener">Watch demo</a>' : '') + '</div>';
  var hist = (historyIndex()[exKey(ex.name)] || []).filter(function (e) { return e.sid !== S.draft.id; });
  if (hist.length) {
    var best = bestOf(hist), hk = S.draft.id + ":" + exKey(ex.name), hOpen = !!S.openExHist[hk];
    h += '<div class="histbox"><div class="hrow"><span><strong>Last</strong> ' + esc(hist[0].raw) + '</span><span class="hdate">' + esc(fmtDate(hist[0].date)) + '</span></div>' +
      (best ? '<div class="hrow"><span><strong>Best</strong> ' + esc(best.top) + ' kg</span><span class="hdate">' + esc(fmtDate(best.date)) + '</span></div>' : '');
    if (hOpen) h += '<div class="hlist">' + hist.slice(0, 10).map(function (e) { return '<div class="hrow"><span>' + esc(e.raw) + '</span><span class="hdate">' + esc(fmtDate(e.date)) + '</span></div>' + (e.note ? '<div class="hist-note">“' + esc(e.note) + '”</div>' : ''); }).join('') + '</div>';
    h += '<button class="btn link" data-action="exhist" data-key="' + esc(hk) + '" aria-expanded="' + hOpen + '">' + (hOpen ? 'Hide history' : 'Show history (' + hist.length + ')') + '</button></div>';
  } else h += '<div class="histbox"><div class="hrow"><span class="muted">No history for ' + esc(ex.name) + ' yet</span></div></div>';
  var pfs = (ex.sets || []).map(function (st, j) { return prefill(ex, j); });
  if (!allDone && pfs.length && pfs.every(function (p) { return p.r != null; })) {
    var same = pfs.every(function (p) { return p.r === pfs[0].r && p.w === pfs[0].w; });
    var desc = same ? pfs.length + ' × ' + pfs[0].r + (ex.unit === "secs" ? 's' : '') + (pfs[0].w != null ? ' @ ' + pfs[0].w + ' kg' : '')
      : pfs.map(function (p) { return (p.w != null ? p.w + '×' : '') + p.r + (ex.unit === "secs" ? 's' : ''); }).join(', ');
    h += '<button class="btn ok full" data-action="quick" data-i="' + i + '">✓ Did it: ' + esc(desc) + '</button>';
    if (pfs[0].fromLast) h += '<div class="muted small prefill-note">Pre-filled from last time. Type over any set that was different.</div>';
  }
  h += '<div class="sets"><div class="set-head"><span>Set</span><span>kg</span><span>' + unitLbl + '</span><span></span></div>';
  (ex.sets || []).forEach(function (st, j) {
    var pf = prefill(ex, j);
    h += '<div class="set' + (st.done ? ' is-done' : '') + '"><span class="n">' + (j + 1) + '</span>' +
      '<input id="w-' + i + '-' + j + '" inputmode="decimal" aria-label="Set ' + (j + 1) + ' weight in kg" placeholder="' + esc(pf.w != null ? pf.w : "–") + '" value="' + esc(st.w != null ? st.w : "") + '" data-field="w" data-i="' + i + '" data-j="' + j + '">' +
      '<input id="r-' + i + '-' + j + '" inputmode="numeric" aria-label="Set ' + (j + 1) + ' ' + unitLbl.toLowerCase() + '" placeholder="' + esc(pf.r != null ? pf.r : "") + '" value="' + esc(st.r != null ? st.r : "") + '" data-field="r" data-i="' + i + '" data-j="' + j + '">' +
      '<button class="tick" data-action="tick" data-i="' + i + '" data-j="' + j + '" aria-pressed="' + (st.done ? 'true' : 'false') + '" aria-label="Mark set ' + (j + 1) + ' done">✓</button></div>';
  });
  h += '</div><div class="row"><button class="btn ghost small" data-action="addset" data-i="' + i + '">+ Set</button>' +
    ((ex.sets || []).length > 1 ? '<button class="btn ghost small" data-action="rmset" data-i="' + i + '">− Set</button>' : '') +
    '<button class="btn ghost small" data-action="exswap" data-i="' + i + '" aria-expanded="' + (S.swapIdx === i) + '" style="margin-left:auto">⇄ Swap</button>' +
    '<button class="btn ghost small danger" data-action="exremove" data-i="' + i + '" style="border:0">Remove</button></div>';
  if (S.swapIdx === i) {
    var lbl = !S.swapPair ? 'Swap ' + esc(ex.name) + ' for…' : (S.swapFirst ? 'Second exercise of the superset' : 'First exercise of the superset');
    h += '<div class="addbox swapbox"><div class="seg" role="group" aria-label="Swap for">' +
      '<button class="btn small' + (!S.swapPair ? ' primary' : '') + '" data-action="swapmode" data-pair="0" aria-pressed="' + !S.swapPair + '">One exercise</button>' +
      '<button class="btn small' + (S.swapPair ? ' primary' : '') + '" data-action="swapmode" data-pair="1" aria-pressed="' + S.swapPair + '">Superset of two</button></div>' +
      (S.swapFirst ? '<div class="picked"><span class="pill">1</span> ' + esc(S.swapFirst.name) + ' <button class="btn link" data-action="swapundo">Change</button></div>' : '') +
      '<label class="f" for="swap-q">' + lbl + '<input id="swap-q" type="search" autocomplete="off" placeholder="Search your exercises" value="' + esc(S.swapQuery) + '"></label>' +
      '<div id="swap-results" class="addlist">' + renderSwapResults() + '</div><button class="btn ghost small" data-action="swapcancel">Cancel</button></div>';
  }
  h += '<label class="f" for="note-' + i + '">Notes<textarea id="note-' + i + '" data-field="note" data-i="' + i + '" placeholder="How it felt, form, pain, machine settings">' + esc(ex.note || "") + '</textarea></label>';
  return h + '</div>';
}

function renderPlan() {
  var ws = workouts();
  var h = '<section><div class="card"><div class="row"><div class="grow"><h2>Programme</h2><div class="muted small">Each day has variations to pick from. Tap Edit to change one.</div></div><button class="btn" data-action="newwo">+ New</button></div></div>';
  if (!ws.length) h += '<div class="empty">No workouts yet.</div>';
  dayList(ws).forEach(function (day) {
    var list = ws.filter(function (w) { return w.day === day; });
    h += '<div class="sec-h"><h2>' + dayLabel(day, list) + '</h2><span class="sub">' + list.length + ' variation' + (list.length > 1 ? 's' : '') + '</span></div>';
    list.forEach(function (w) {
      h += '<div class="card"><div class="row"><div class="grow"><h3>' + esc(w.name) + '</h3><div class="muted small">' + esc(w.variant || "") + '</div></div><button class="btn" data-action="edit" data-id="' + esc(w.id) + '">Edit</button></div>';
      groupsOf(w.exercises).forEach(function (g) {
        g.items.forEach(function (it, k) { h += '<div class="hist-line">' + (g.group ? '<span class="pill">' + esc(g.group + (k + 1)) + '</span> ' : '') + '<strong>' + esc(it.ex.name) + '</strong> <span class="muted">' + esc(targetText(it.ex)) + '</span></div>'; });
      });
      h += '</div>';
    });
  });
  return h + '</section>';
}
function fld(k, label, v, i, mode) { return '<label class="f" for="x-' + k + '-' + i + '">' + label + '<input id="x-' + k + '-' + i + '" inputmode="' + mode + '" data-xfield="' + k + '" data-i="' + i + '" value="' + esc(v == null ? "" : v) + '"></label>'; }
function renderEditor() {
  var w = S.editDraft;
  var h = '<section><div class="card"><h2>' + (w._new ? 'New workout' : 'Edit workout') + '</h2>' +
    '<div class="grid2"><label class="f" for="e-name">Name<input id="e-name" data-efield="name" value="' + esc(w.name) + '"></label>' +
    '<label class="f" for="e-day">Day<select id="e-day" data-efield="day">' + [0, 1, 2, 3, 4, 5, 6, 7].map(function (d) { return '<option value="' + d + '"' + (w.day === d ? ' selected' : '') + '>' + (d === 0 ? 'Custom' : 'Day ' + d) + '</option>'; }).join('') + '</select></label></div>' +
    '<label class="f" for="e-variant">Variation label<input id="e-variant" data-efield="variant" value="' + esc(w.variant || "") + '" placeholder="e.g. Week 2 · Tempo"></label>' +
    '<label class="f" for="e-warmup">Warm-up<textarea id="e-warmup" data-efield="warmup">' + esc(w.warmup || "") + '</textarea></label></div>';
  (w.exercises || []).forEach(function (ex, i) {
    h += '<div class="card"><div class="row"><strong class="grow">' + (i + 1) + '. ' + esc(ex.name || "New exercise") + '</strong>' +
      '<button class="btn ghost" data-action="exup" data-i="' + i + '" aria-label="Move up">↑</button>' +
      '<button class="btn ghost" data-action="exdown" data-i="' + i + '" aria-label="Move down">↓</button>' +
      '<button class="btn ghost danger" data-action="exdel" data-i="' + i + '" aria-label="Remove exercise">✕</button></div>' +
      '<label class="f" for="x-name-' + i + '">Exercise<input id="x-name-' + i + '" data-xfield="name" data-i="' + i + '" value="' + esc(ex.name || "") + '"></label>' +
      '<div class="grid4">' + fld("sets", "Sets", ex.sets, i, "numeric") + fld("repMin", "Min", ex.repMin, i, "numeric") + fld("repMax", "Max", ex.repMax, i, "numeric") + fld("weight", "kg", ex.weight, i, "decimal") +
      fld("rest", "Rest (s)", ex.rest, i, "numeric") + fld("group", "Superset", ex.group, i, "text") +
      '<label class="f" for="x-unit-' + i + '">Counts<select id="x-unit-' + i + '" data-xfield="unit" data-i="' + i + '"><option value="reps"' + (ex.unit !== "secs" ? ' selected' : '') + '>Reps</option><option value="secs"' + (ex.unit === "secs" ? ' selected' : '') + '>Seconds</option></select></label>' +
      '<label class="check" for="x-side-' + i + '"><input type="checkbox" id="x-side-' + i + '" data-xfield="perSide" data-i="' + i + '"' + (ex.perSide ? ' checked' : '') + '> Per side</label></div>' +
      '<label class="f" for="x-cue-' + i + '">Cue<input id="x-cue-' + i + '" data-xfield="cue" data-i="' + i + '" value="' + esc(ex.cue || "") + '"></label></div>';
  });
  h += '<button class="btn full" data-action="exadd">+ Add exercise</button>';
  h += '<div class="row"><button class="btn primary grow" data-action="esave">Save</button><button class="btn" data-action="ecancel">Cancel</button></div>';
  if (!w._new) h += '<div class="row"><button class="btn grow" data-action="edup">Save as new variation</button><button class="btn danger" data-action="edel">Delete</button></div>';
  return h + '</section>';
}

function renderHistory() {
  var fin = sessions().filter(function (s) { return s.finishedAt; });
  var h = '<section><div class="card"><h2>History</h2><div class="muted small">' + fin.length + ' finished session' + (fin.length === 1 ? '' : 's') + '. Search an exercise to see every time you did it.</div>' +
    '<label class="f" for="hist-search">Find an exercise<input id="hist-search" type="search" autocomplete="off" placeholder="e.g. leg press, pull up" value="' + esc(S.histQuery) + '"></label></div>';
  return h + '<div id="hist-results" style="display:grid;gap:12px">' + renderHistResults() + '</div></section>';
}
function renderHistResults() {
  var q = exKey(S.histQuery);
  if (q.length >= 2) {
    var idx = historyIndex(), words = q.split(" ");
    var keys = Object.keys(idx).filter(function (k) { return words.every(function (w) { return k.indexOf(w) >= 0; }); });
    keys.sort(function (a, b) { return String(idx[b][0].date).localeCompare(String(idx[a][0].date)); });
    if (!keys.length) return '<div class="empty">No exercise matches “' + esc(S.histQuery) + '”.</div>';
    return keys.slice(0, 12).map(function (k) {
      var list = idx[k], best = bestOf(list);
      return '<div class="card"><div class="row"><h3 class="grow">' + esc(list[0].name) + '</h3><span class="pill">' + list.length + ' time' + (list.length === 1 ? '' : 's') + '</span></div>' +
        (best ? '<div class="target">Best: ' + esc(best.top) + ' kg (' + esc(fmtDate(best.date)) + ')</div>' : '') +
        list.slice(0, 15).map(function (e) { return '<div class="hist-line"><span class="muted">' + esc(fmtDate(e.date)) + '</span> ' + esc(e.raw) + '</div>' + (e.note ? '<div class="hist-note">' + esc(e.note) + '</div>' : ''); }).join('') +
        (list.length > 15 ? '<div class="muted small">Showing the latest 15 of ' + list.length + '.</div>' : '') + '</div>';
    }).join('');
  }
  var fin = sessions().filter(function (s) { return s.finishedAt; });
  if (!fin.length) return '<div class="empty">Nothing logged yet.</div>';
  var h = '';
  fin.slice(0, S.histLimit).forEach(function (s) {
    var open = !!S.openHist[s.id];
    h += '<div class="card"><button class="btn ghost full" style="text-align:left;border:0;padding:0;min-height:0" data-action="hist" data-id="' + esc(s.id) + '" aria-expanded="' + open + '"><div class="row"><div class="grow"><h3>' + esc(s.workoutName) + '</h3><div class="muted small">' + esc(fmtDate(s.date)) + (s.variant ? ' · ' + esc(s.variant) : '') + '</div></div><span class="muted">' + (open ? '▲' : '▼') + '</span></div></button>';
    if (open) {
      (s.exercises || []).forEach(function (ex) {
        h += '<div class="hist-line"><strong>' + esc(ex.name) + '</strong>: ' + (setsSummary(ex) || '<span class="muted">skipped</span>') + '</div>';
        if (ex.note) h += '<div class="hist-note">' + esc(ex.note) + '</div>';
      });
      if (s.note) h += '<div class="hist-note">Session: ' + esc(s.note) + '</div>';
      h += '<button class="btn" data-action="reopen" data-id="' + esc(s.id) + '">Edit this session</button>';
    }
    h += '</div>';
  });
  if (fin.length > S.histLimit) h += '<button class="btn full" data-action="histmore">Show more (' + (fin.length - S.histLimit) + ' older)</button>';
  return h;
}
function setsSummary(ex) { return esc(setsRaw(ex)); }
function setsRaw(ex) {
  return ((ex.sets || []).filter(function (st) { return st.done || st.r != null; }).map(function (st) { return (st.w != null ? st.w + '×' : '') + (st.r != null ? st.r : '?') + (ex.unit === "secs" ? 's' : ''); }).join(', '));
}

function renderSync() {
  var ready = store.driveReady(), m = store.meta;
  var h = '<section><div class="card"><h2>Google Drive</h2>';
  if (!ready) {
    h += '<p class="muted">Drive sync isn\'t set up yet, so everything is saved on this phone only. Add your Google Client ID to <code>config.js</code> in the GitHub repo to turn it on.</p>';
  } else {
    var lbl = renderStatus()[0];
    h += '<div class="row"><span class="chip ' + (store.state === "synced" ? "ok" : (["signin", "error", "offline"].indexOf(store.state) >= 0 ? "warn" : "")) + '">' + esc(lbl || "Not synced yet") + '</span></div>';
    if (store.detail) h += '<div class="muted small">' + esc(store.detail) + '</div>';
    h += '<div class="muted small">' + (m.lastSync ? 'Last synced ' + esc(fmtTime(m.lastSync)) + '. ' : '') + 'Data file: “' + esc(window.GymStore.FILE_NAME) + '” in your Drive.</div>';
    h += '<button class="btn primary full" data-action="syncnow"' + (store.state === "syncing" ? ' disabled' : '') + '>' + (store.hasToken() ? 'Sync now' : 'Sign in and sync') + '</button>';
  }
  h += '</div><div class="card"><h2>Backup</h2><div class="muted small">A copy of your programme and every session as one file.</div>' +
    '<div class="row"><button class="btn grow" data-action="export">Download backup</button><button class="btn grow" data-action="import">Import a backup</button></div></div>';
  var n = sessions().length, w = workouts().length;
  h += '<div class="muted small">On this phone: ' + w + ' workouts, ' + n + ' sessions.</div>';
  return h + '</section>';
}

/* ---------- actions ---------- */
function startWorkout(id) {
  var w = store.get("workouts", id); if (!w) return;
  var s = { id: "s-" + uid(), workoutId: id, workoutName: w.name, variant: w.variant || "", day: w.day, warmup: w.warmup || "",
    date: todayISO(), startedAt: Date.now(), finishedAt: null, note: "",
    exercises: (w.exercises || []).map(function (ex) {
      var n = Math.max(1, parseInt(ex.sets, 10) || 1), sets = [];
      for (var k = 0; k < n; k++) sets.push({ w: null, r: null, done: false });
      return { name: ex.name, group: ex.group || null, unit: ex.unit || "reps", perSide: !!ex.perSide, sets: sets, repMin: ex.repMin, repMax: ex.repMax, weight: ex.weight, rest: ex.rest || 0, cue: ex.cue || "", video: ex.video || "", note: "" };
    }) };
  S.draft = s; resetSwap(); saveDraft(true); render(); window.scrollTo(0, 0);
}
/* What to pre-fill each set with: the matching set from the most recent time you did this exercise, else the plan. */
function lastSets(ex) {
  var h = (historyIndex()[exKey(ex.name)] || []).filter(function (e) { return !S.draft || e.sid !== S.draft.id; });
  for (var k = 0; k < h.length; k++) if (h[k].sets && h[k].sets.length) return h[k].sets;
  return null;
}
function prefill(ex, j) {
  var last = lastSets(ex), p = last ? (last[j] || last[last.length - 1]) : null;
  var w = p && p.w != null ? p.w : (ex.weight != null && ex.weight !== "" ? num(ex.weight) : null);
  var r = p && p.r != null ? p.r : num(targetReps(ex));
  return { w: w, r: r, fromLast: !!p };
}
function fillSet(ex, st, j) {
  var p = prefill(ex, j);
  if (st.w == null && p.w != null) st.w = p.w;
  if (st.r == null && p.r != null) st.r = p.r;
}
function stopTimer() {}

function confirmBox(msg, okLabel, fn) {
  var root = document.getElementById("modal-root");
  root.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><div class="card"><div>' + esc(msg) + '</div><div class="row"><button class="btn danger grow" id="m-ok">' + esc(okLabel) + '</button><button class="btn grow" id="m-cancel">Cancel</button></div></div></div>';
  document.getElementById("m-cancel").onclick = function () { root.innerHTML = ""; };
  document.getElementById("m-ok").onclick = function () { root.innerHTML = ""; fn(); };
  document.getElementById("m-cancel").focus();
}

function saveWorkout(asNew) {
  var w = clone(S.editDraft), isNew = w._new || asNew; delete w._new;
  w.exercises = (w.exercises || []).filter(function (ex) { return String(ex.name || "").trim(); });
  if (!String(w.name || "").trim()) { note("Give the workout a name.", true); return; }
  var id = isNew ? ("w-" + uid()) : w.id;
  if (asNew) w.order = (w.order || 0) + 1;
  store.put("workouts", id, w);
  S.editDraft = null; note("Saved"); render();
}

function exportBackup() {
  var blob = new Blob([JSON.stringify(store.data, null, 1)], { type: "application/json" });
  var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "gym-log-backup-" + todayISO() + ".json";
  document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
document.getElementById("import-file").addEventListener("change", function (e) {
  var f = e.target.files && e.target.files[0]; if (!f) return;
  f.text().then(function (t) {
    var d = JSON.parse(t);
    if (!d || (!d.workouts && !d.sessions)) throw new Error("bad");
    store.replaceAll(d); note("Backup imported and merged.");
  }).catch(function () { note("That file isn't a Gym Log backup.", true); }).then(function () { e.target.value = ""; });
});

document.addEventListener("click", function (e) {
  var b = e.target.closest("[data-action]"); if (!b) return;
  var a = b.getAttribute("data-action"), i = parseInt(b.getAttribute("data-i"), 10), j = parseInt(b.getAttribute("data-j"), 10), id = b.getAttribute("data-id");
  if (document.activeElement && document.activeElement !== b && document.activeElement.blur) document.activeElement.blur();
  var d = S.draft;
  switch (a) {
    case "tab": S.tab = b.getAttribute("data-tab"); render(); window.scrollTo(0, 0); break;
    case "start": startWorkout(id); break;
    case "tick":
      var ex = d.exercises[i], st = ex.sets[j];
      st.done = !st.done; if (st.done) fillSet(ex, st, j);
      saveDraft(true); render(); break;
    case "quick":
      var ex2 = d.exercises[i]; ex2.sets.forEach(function (st, k) { fillSet(ex2, st, k); st.done = true; });
      saveDraft(true); render(); break;
    case "addset": d.exercises[i].sets.push({ w: null, r: null, done: false }); saveDraft(true); render(); break;
    case "rmset": if (d.exercises[i].sets.length > 1) { d.exercises[i].sets.pop(); saveDraft(true); render(); } break;
    case "finish":
      d.finishedAt = Date.now(); saveDraft(true); stopTimer(); S.openHist[d.id] = true; S.draft = null; S.tab = "history"; render(); window.scrollTo(0, 0); store.sync(false); break;
    case "close": saveDraft(true); S.draft = null; S.tab = "history"; render(); break;
    case "discard":
      confirmBox(d.finishedAt ? "Delete this logged session? This can't be undone." : "Discard this session? Anything you logged in it will be lost.", d.finishedAt ? "Delete" : "Discard", function () {
        if (saveT) { clearTimeout(saveT); saveT = null; }
        stopTimer(); store.remove("sessions", d.id); dirtyCache(); S.draft = null; render();
      }); break;
    case "hist": S.openHist[id] = !S.openHist[id]; render(); break;
    case "exswap": var reopen = S.swapIdx !== i; resetSwap(); if (reopen) S.swapIdx = i; render();
      if (S.swapIdx === i) { var sq = document.getElementById("swap-q"); if (sq) { sq.focus({ preventScroll: true }); var sb = sq.closest(".swapbox"); if (sb && sb.scrollIntoView) sb.scrollIntoView({ block: "nearest" }); } }
      break;
    case "swapcancel": resetSwap(); render(); break;
    case "addmode": S.addPair = b.getAttribute("data-pair") === "1"; S.addFirst = null; render(); break;
    case "addundo": S.addFirst = null; render(); break;
    case "swapmode": S.swapPair = b.getAttribute("data-pair") === "1"; S.swapFirst = null; render(); break;
    case "swapundo": S.swapFirst = null; render(); break;
    case "swapto": swapExercise(S.swapIdx, b.getAttribute("data-key"), b.getAttribute("data-new") === "1"); break;
    case "addex": addExercise(b.getAttribute("data-key"), b.getAttribute("data-new") === "1"); break;
    case "histmore": S.histLimit += 30; render(); break;
    case "exhist": var hk = b.getAttribute("data-key"); S.openExHist[hk] = !S.openExHist[hk]; render(); break;
    case "exremove":
      var rx = d.exercises[i], logged = rx.sets.some(function (st) { return st.done || st.r != null || st.w != null; });
      var doRemove = function () { S.draft.exercises.splice(i, 1); resetSwap(); stopTimer(); saveDraft(true); render(); };
      if (logged) confirmBox("Remove " + rx.name + " from this session? The sets you logged for it will be lost.", "Remove", doRemove); else doRemove();
      break;
    case "reopen":
      var s = store.get("sessions", id); if (!s) return;
      if (S.draft && S.draft.id !== id && !S.draft.finishedAt) { note("Finish or discard your open session first.", true); S.tab = "today"; render(); return; }
      S.draft = clone(s); S.draft.id = id; resetSwap(); S.tab = "today"; render(); window.scrollTo(0, 0); break;
    case "newwo": S.editDraft = { _new: true, name: "New workout", day: 1, variant: "", warmup: "", order: Date.now(), exercises: [] }; render(); break;
    case "edit": var w = store.get("workouts", id); if (!w) return; S.editDraft = clone(w); S.editDraft.id = id; render(); window.scrollTo(0, 0); break;
    case "exadd": S.editDraft.exercises.push({ name: "", sets: 3, repMin: 8, repMax: 12, unit: "reps", perSide: false, weight: null, rest: 60, group: null, cue: "" }); render(); break;
    case "exdel": S.editDraft.exercises.splice(i, 1); render(); break;
    case "exup": if (i > 0) { var x = S.editDraft.exercises; x.splice(i - 1, 0, x.splice(i, 1)[0]); render(); } break;
    case "exdown": var y = S.editDraft.exercises; if (i < y.length - 1) { y.splice(i + 1, 0, y.splice(i, 1)[0]); render(); } break;
    case "ecancel": S.editDraft = null; render(); break;
    case "esave": saveWorkout(false); break;
    case "edup": saveWorkout(true); break;
    case "edel": var wid = S.editDraft.id; confirmBox("Delete this workout variation? Logged sessions stay in History.", "Delete", function () { store.remove("workouts", wid); S.editDraft = null; render(); }); break;
    case "syncnow": store.sync(true); break;
    case "export": exportBackup(); break;
    case "import": document.getElementById("import-file").click(); break;
  }
});

document.addEventListener("input", function (e) {
  var t = e.target;
  if (t.id === "swap-q") { S.swapQuery = t.value; document.getElementById("swap-results").innerHTML = renderSwapResults(); return; }
  if (t.id === "add-q") { S.addQuery = t.value; document.getElementById("add-results").innerHTML = renderAddResults(); return; }
  if (t.id === "hist-search") { S.histQuery = t.value; document.getElementById("hist-results").innerHTML = renderHistResults(); return; }
  if (t.hasAttribute("data-field") && S.draft) {
    var f = t.getAttribute("data-field"), i = parseInt(t.getAttribute("data-i"), 10), j = parseInt(t.getAttribute("data-j"), 10);
    if (f === "w") S.draft.exercises[i].sets[j].w = num(t.value);
    else if (f === "r") S.draft.exercises[i].sets[j].r = num(t.value);
    else if (f === "note") S.draft.exercises[i].note = t.value;
    else if (f === "sessnote") S.draft.note = t.value;
    saveDraft(false); return;
  }
  if (S.editDraft) {
    if (t.hasAttribute("data-efield")) { var k = t.getAttribute("data-efield"); S.editDraft[k] = k === "day" ? parseInt(t.value, 10) : t.value; return; }
    if (t.hasAttribute("data-xfield")) {
      var x = S.editDraft.exercises[parseInt(t.getAttribute("data-i"), 10)], key = t.getAttribute("data-xfield");
      if (key === "perSide") x.perSide = t.checked;
      else if (["sets", "repMin", "repMax", "weight", "rest"].indexOf(key) >= 0) x[key] = t.value === "" ? null : num(t.value);
      else if (key === "group") x.group = t.value.trim() ? t.value.trim().toUpperCase() : null;
      else x[key] = t.value;
    }
  }
});
document.addEventListener("change", function (e) { if (e.target.matches("[data-efield],[data-xfield]")) e.target.dispatchEvent(new Event("input", { bubbles: true })); });
document.addEventListener("focusout", function () { setTimeout(function () { if (!isTyping()) { saveDraft(true); render(); } }, 0); });
document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") { saveDraft(true); store.sync(false); } else { checkInbox(); } });
window.addEventListener("online", function () { store.sync(false); });

/* ---------- start ---------- */
// Claude publishes programme changes to inbox.json in the repo. Newer records win, so
// an edit made in the app after Claude's change is kept.
function checkInbox() {
  return fetch("inbox.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (!d || !d.workouts) return;
    var before = JSON.stringify(store.data.workouts);
    var merged = window.GymStore.merge(store.data, { workouts: d.workouts, sessions: {} });
    if (JSON.stringify(merged.workouts) !== before) { store.replaceAll({ workouts: d.workouts, sessions: {} }); note("New workouts from Claude added to your programme."); }
  }).catch(function () {});
}
function boot() {
  var seedP = store.isEmpty() ? fetch("seed.json").then(function (r) { return r.json(); }).then(function (seed) { store.data = window.GymStore.merge(store.data, seed); store.saveLocal(); }).catch(function () {}) : Promise.resolve();
  seedP.then(function () {
    refreshDraftFromStore(); render(); renderStatus();
    return checkInbox();
  }).then(function () {
    store.sync(false);
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
}
render(); boot();
})();
