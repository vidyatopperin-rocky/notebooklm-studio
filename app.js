// VidyaTopper Studio Dashboard - Dynamic CRUD & Auto-Batch Controller

const DASHBOARD_VERSION = "7.10.8";
const DASHBOARD_VERSION_NOTE = "En-dash (–) Short parser fix & dashboard version update indicator";

let allShorts = [];
let completedPoints = new Set();
let downloadedPoints = new Set();
let currentFilter = "all";
let searchTerm = "";

// ================= v4.6.0: RESUME STATE (saved in chrome.storage.local via the extension) =================
// status: idle | running | limit | stopped | error | unknown | done
// ---------- v4.6.0: per-prompt Studio outputs, presets, run log ----------
const OUTPUT_DEFS = [
  { id: "video", label: "🎬 Video" },
  { id: "audio", label: "🎧 Audio" },
  { id: "mindmap", label: "🧠 Mind map" },
  { id: "study_guide", label: "📘 Study guide" },
  { id: "briefing", label: "📄 Briefing doc" },
  { id: "faq", label: "❓ FAQ" },
  { id: "blog", label: "✍️ Blog post" },
  { id: "timeline", label: "🕒 Timeline (custom)" },
  { id: "flashcards", label: "🃏 Flashcards" },
  { id: "quiz", label: "📝 Quiz" },
  { id: "slides", label: "🖼️ Slide deck" },
  { id: "infographic", label: "📊 Infographic" },
  { id: "datatable", label: "🔢 Data table" },
  // v5.2.0 - real options inside each output (labels read on the live NotebookLM page, 6 Nov 2026)
  { id: "audio_deep", label: "🎧 Audio · Deep dive" },
  { id: "audio_brief", label: "🎧 Audio · Brief" },
  { id: "audio_critique", label: "🎧 Audio · Critique" },
  { id: "audio_debate", label: "🎧 Audio · Debate" },
  { id: "video_cinematic", label: "🎬 Video · Cinematic" },
  { id: "video_explainer", label: "🎬 Video · Explainer" },
  { id: "report_interactive", label: "📘 Report · Interactive" },
  { id: "slides_detailed", label: "🖼️ Slides · Detailed deck" },
  { id: "slides_presenter", label: "🖼️ Slides · Presenter slides" },
  { id: "flashcards_easy", label: "🃏 Flashcards · Fewer + Easy" },
  { id: "flashcards_hard", label: "🃏 Flashcards · More + Hard" },
  { id: "quiz_easy", label: "📝 Quiz · Easy" },
  { id: "quiz_hard", label: "📝 Quiz · Hard" },
  { id: "infographic_portrait", label: "📊 Infographic · Portrait" },
  { id: "infographic_sketch", label: "📊 Infographic · Sketch note" },
  { id: "infographic_scientific", label: "📊 Infographic · Scientific" },
  { id: "infographic_instructional", label: "📊 Infographic · Instructional" },
  { id: "infographic_bento", label: "📊 Infographic · Bento grid" },
  { id: "notes", label: "🗒️ Note (chat answer)" }
];

// v5.3.1 - outputs grouped by category (flat list of 33 chips looked mixed up). Sub-options (format/length/difficulty/style) live in the Output options panel.
const OUT_CATS = [
  { title: "🎬 Video & Audio", ids: ["video", "audio"] },
  { title: "📚 Notes & Reports", ids: ["study_guide", "briefing", "faq", "blog", "timeline", "report_interactive", "notes"] },
  { title: "🖼️ Visual", ids: ["mindmap", "infographic", "slides", "datatable"] },
  { title: "🃏 Practice", ids: ["flashcards", "quiz"] }
];

// v5.4.0 - Studio-style picker on every card: type tabs on top -> click one -> its own categories/options below -> include it.
const PICK_TYPES = [
  { id: "video", label: "🎬 Video" }, { id: "audio", label: "🎧 Audio" }, { id: "mindmap", label: "🧠 Mind map" },
  { id: "reports", label: "📘 Reports" }, { id: "slides", label: "🖼️ Slides" }, { id: "infographic", label: "📊 Infographic" },
  { id: "datatable", label: "🔢 Data table" }, { id: "flashcards", label: "🃏 Flashcards" }, { id: "quiz", label: "📝 Quiz" }, { id: "notes", label: "🗒️ Note" }
];
const REPORT_IDS = [["study_guide", "Study guide"], ["briefing", "Briefing doc"], ["faq", "FAQ"], ["blog", "Blog post"], ["timeline", "Timeline"], ["report_interactive", "Interactive"]];

// v6.0.0 - SECTIONS: every prompt belongs to ONE type (Video / Audio / Reports / ...). Paste a mixed pile -> auto-sorted -> open a section to see only its prompts.
let currentSection = (function () { try { return localStorage.getItem("nlm_section") || "all"; } catch (e) { return "all"; } })();
const TYPE_RULES = [
  ["audio", /audio overview|podcast|deep dive|debate|critique|\baudio\b|ऑडियो|पॉडकास्ट/i],
  ["mindmap", /mind ?map|माइंड ?मैप/i],
  ["infographic", /infographic|इन्फोग्राफिक/i],
  ["slides", /slide|presentation|\bppt\b|स्लाइड/i],
  ["flashcards", /flash ?card|फ्लैश/i],
  ["quiz", /\bquiz\b|\bmcq\b|क्विज़|क्विज/i],
  ["datatable", /data ?table|\btable\b|टेबल/i],
  ["reports", /study guide|briefing|\bfaq\b|blog|\breport\b|timeline|रिपोर्ट/i],
  ["notes", /\bnote\b|\bnotes\b|summary|सारांश/i],
  ["video", /video|short|reel|वीडियो|शॉर्ट/i]
];
function classifyPrompt(text) {
  const t = String(text || "");
  for (const r of TYPE_RULES) if (r[1].test(t)) return r[0];
  return "video";
}
function typeOf(item) {
  if (!item) return "video";
  if (!item.type || !PICK_TYPES.some((p) => p.id === item.type)) item.type = classifyPrompt((item.title || "") + " " + (item.prompt || "")) ;
  return item.type;
}
function reportIdOf(item) {
  const o = loadOutOpts(); const r = (item && item.report) || (o.reports && o.reports.Type) || "study_guide";
  return REPORT_IDS.some((x) => x[0] === r) ? r : "study_guide";
}
function loadOutOpts() { try { return JSON.parse(localStorage.getItem("nlm_out_opts") || "{}"); } catch (e) { return {}; } }
function saveOutOpts(o) { try { localStorage.setItem("nlm_out_opts", JSON.stringify(o)); } catch (e) {} }
function sectionCounts() {
  const c = { all: allShorts.length }; PICK_TYPES.forEach((t) => (c[t.id] = 0));
  allShorts.forEach((s) => { c[typeOf(s)] = (c[typeOf(s)] || 0) + 1; });
  return c;
}
function renderGlobalPicker() {
  const box = document.getElementById("global-picker"); if (!box) return;
  document.body.dataset.sec = currentSection;
  const c = sectionCounts();
  let tabs = `<button type="button" class="pk-tab ${currentSection === "all" ? "active" : ""}" onclick="gSection('all')">📚 Sab <b>${c.all}</b></button>`;
  tabs += PICK_TYPES.map((t) => `<button type="button" class="pk-tab ${currentSection === t.id ? "active" : ""} ${c[t.id] ? "on" : "empty"}" onclick="gSection('${t.id}')">${t.label} <b>${c[t.id] || 0}</b></button>`).join("");
  let body = "";
  if (currentSection === "all") {
    body = `<div class="pk-hint">Saare prompts yahan hain, type ke hisaab se alag sections upar hain. Kisi section par click karo to sirf usi ke prompts dikhenge aur uske options milenge.</div>`;
  } else {
    const t = PICK_TYPES.find((x) => x.id === currentSection); const opts = loadOutOpts(); const sv = opts[currentSection] || {};
    body = `<div class="pk-sec-title">${t.label} ke options <small>(sirf is section ke ${c[currentSection] || 0} prompts par lagenge)</small></div>`;
    if (currentSection === "reports") {
      const cur = reportIdOf({});
      body += `<div class="pk-group"><span class="pk-gname">Type</span>${REPORT_IDS.map((r) => `<button type="button" class="pk-opt ${cur === r[0] ? "sel" : ""}" onclick="gReport('${r[0]}')">${r[1]}</button>`).join("")}</div>`;
    } else if (OUT_OPT_GROUPS[currentSection]) {
      body += OUT_OPT_GROUPS[currentSection].groups.map((g, gi) => `<div class="pk-group"><span class="pk-gname">${g[0]}</span>${g[1].map((o, oi) => `<button type="button" class="pk-opt ${sv[g[0]] === o ? "sel" : ""}" onclick="gOpt('${currentSection}', ${gi}, ${oi})">${o}</button>`).join("")}</div>`).join("");
      body += `<div class="pk-hint">Kuch na chuno to NotebookLM ka default. Dobara dabane par hat jaata hai.</div>`;
    } else body += `<div class="pk-hint">Iske alag options nahi hote.</div>`;
  }
  box.innerHTML = `<div class="pk-tabs">${tabs}</div><div class="pk-body">${body}</div>`;
}
window.gSection = function (t) { currentSection = t; try { localStorage.setItem("nlm_section", t); } catch (e) {} renderGlobalPicker(); renderAllShortsCards(); };
window.gReport = function (id) {
  const o = loadOutOpts();
  o.reports = Object.assign({}, o.reports || {}, { Type: id });
  saveOutOpts(o);
  allShorts.forEach((s) => { if (typeOf(s) === "reports") s.report = id; });
  saveShortsData();
  renderGlobalPicker();
  renderAllShortsCards();
};
window.gOpt = function (mode, gi, oi) {
  const g = OUT_OPT_GROUPS[mode].groups[gi]; const val = g[1][oi]; const o = loadOutOpts(); o[mode] = o[mode] || {};
  if (mode === "audio" && g[0].indexOf("Length") === 0 && !longOk(o.audio || {}, val)) return;
  const clear = o[mode][g[0]] === val; if (clear) delete o[mode][g[0]]; else o[mode][g[0]] = val; saveOutOpts(o);
  allShorts.forEach((s) => { if (typeOf(s) === mode) { s.opts = s.opts || {}; if (clear) delete s.opts[g[0]]; else s.opts[g[0]] = val; } });
  saveShortsData(); renderGlobalPicker(); renderAllShortsCards();
};
window.setItemType = function (num, t) {
  const it = allShorts.find((s) => s.number === num);
  if (!it) return;
  it.type = t;
  delete it.outputs;
  if (todoOutputs(it).length > 0) completedPoints.delete(num);
  saveShortsData(); saveCompletedState(); renderGlobalPicker(); renderAllShortsCards();
};

// output id -> which Studio flow to run + the exact option labels to click inside its dialog
const OUTPUT_VARIANTS = {
  audio_deep:      { mode: "audio", choices: ["Deep dive"] },
  audio_brief:     { mode: "audio", choices: ["Brief"] },
  audio_critique:  { mode: "audio", choices: ["Critique"] },
  audio_debate:    { mode: "audio", choices: ["Debate"] },
  video_cinematic: { mode: "video", choices: ["Cinematic"] },
  video_explainer: { mode: "video", choices: ["Explainer"] },
  report_interactive: { mode: "report_interactive" },
  slides_detailed:  { mode: "slides", choices: ["Detailed deck"] },
  slides_presenter: { mode: "slides", choices: ["Presenter slides"] },
  flashcards_easy:  { mode: "flashcards", choices: ["Fewer", "Easy"] },
  flashcards_hard:  { mode: "flashcards", choices: ["More", "Hard"] },
  quiz_easy:        { mode: "quiz", choices: ["Easy"] },
  quiz_hard:        { mode: "quiz", choices: ["Hard"] },
  infographic_portrait:     { mode: "infographic", choices: ["Portrait"] },
  infographic_sketch:       { mode: "infographic", choices: ["Sketch note"] },
  infographic_scientific:   { mode: "infographic", choices: ["Scientific"] },
  infographic_instructional:{ mode: "infographic", choices: ["Instructional"] },
  infographic_bento:        { mode: "infographic", choices: ["Bento grid"] }
};
const OUTPUT_LABEL = Object.fromEntries(OUTPUT_DEFS.map((o) => [o.id, o.label]));
const OUTPUT_PRESETS = {
  video_only: { label: "Video only (v4.5 jaisa)", outputs: ["video"] },
  audio_only: { label: "Audio only", outputs: ["audio"] },
  everything_v5: { label: "Sab kuch (v5: sab outputs)", outputs: ["audio", "video", "mindmap", "study_guide", "briefing", "faq", "timeline", "flashcards", "quiz", "slides", "infographic", "datatable", "notes"] },
  full_study_pack: { label: "Full study pack", outputs: ["audio", "video", "mindmap", "study_guide", "faq", "timeline", "notes"] }
};
// Honor explicit item.outputs (from presets or per-card toggles), falling back to item type
function outputsOf(item) {
  if (item && Array.isArray(item.outputs) && item.outputs.length > 0) {
    const valid = item.outputs.filter((o) => OUTPUT_LABEL[o]);
    if (valid.length > 0) return valid;
  }
  const t = typeOf(item);
  return [t === "reports" ? reportIdOf(item) : t].filter((o) => OUTPUT_LABEL[o]);
}
function doneOutputsOf(item) { return item && Array.isArray(item.doneOutputs) ? item.doneOutputs : []; }
function todoOutputs(item) {
  const done = doneOutputsOf(item);
  return outputsOf(item).filter((o) => !done.includes(o));
}
function isAudioOutput(outId) {
  if (!outId) return false;
  const s = String(outId).toLowerCase();
  return s === "audio" || s.startsWith("audio_") || s.includes("audio");
}
function isAudioItem(item) {
  if (!item) return false;
  if (typeOf(item) === "audio") return true;
  const todos = todoOutputs(item);
  if (todos.some(isAudioOutput)) return true;
  const outs = outputsOf(item);
  if (outs.some(isAudioOutput)) return true;
  return false;
}
function markOutputDone(num, outId) {
  const item = allShorts.find((s) => s.number === num);
  if (!item) return;
  item.doneOutputs = Array.from(new Set([...doneOutputsOf(item), outId]));
  saveShortsData();
  const el = document.getElementById(`out-status-${num}`);
  if (el) el.textContent = `✓ sent: ${doneOutputsOf(item).map((o) => OUTPUT_LABEL[o] || o).join(", ")}`;
  if (todoOutputs(item).length === 0) markCardCompleted(num, true);
}
window.toggleOutput = function (num, outId, checked) {
  const item = allShorts.find((s) => s.number === num);
  if (!item) return;
  const set = new Set(outputsOf(item));
  if (checked) set.add(outId); else set.delete(outId);
  item.outputs = Array.from(set);
  if (todoOutputs(item).length > 0 && completedPoints.has(num)) completedPoints.delete(num);
  saveShortsData();
  saveCompletedState();
  renderAllShortsCards();
};
window.applyOutputPreset = function (name) {
  const p = OUTPUT_PRESETS[name];
  if (!p) return;
  allShorts.forEach((s) => {
    s.outputs = [...p.outputs];
    if (todoOutputs(s).length > 0) completedPoints.delete(s.number);
  });
  saveShortsData();
  saveCompletedState();
  renderAllShortsCards();
  addLog(`🧩 Preset "${p.label}" sab prompts par laga: ${p.outputs.map((o) => OUTPUT_LABEL[o]).join(", ")}`, "ready");
};
function downloadRunLog() {
  const header = [
    "NotebookLM Studio Hub v4.6.0 - run log",
    `exported: ${new Date().toISOString()}`,
    `settings: ${JSON.stringify(nlmState.settings || {})}`,
    `resume from: ${nlmState.resumeFromPoint ?? "none"}   status: ${nlmState.status || "idle"}`,
    ""
  ];
  const lines = (nlmState.log || []).map((e) => `${e.t}\t${(e.level || "").padEnd(7)}\t${e.text}`);
  const blob = new Blob([header.concat(lines).join("\n") + "\n"], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `nlm-studio-run-log-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
}

let nlmState = {
  status: "idle",
  resumeFromPoint: null,   // the prompt number to continue from ("Resume from prompt N")
  lastDonePoint: null,
  inFlightPoint: null,     // prompt currently being sent (so a reload mid-send is never silently re-sent)
  limitHitAt: null,
  resetText: "",
  resumeAtMs: null,
  lastMessage: "",
  aiAuto: null,   // v7.10.0: AI Auto batch record {enabled, batchStart, batchEnd, sentNumbers, sentAt, status, counts, items, nextResumeAt, quotaError}
  aiExisting: null,   // v7.10.1: bane hue items ka record {enabled, mode:"existing", status, counts, items, startedAt}
  recheck: null,   // Re-check existing items record {enabled, mode:"recheck_existing", filterTypes, download, status, counts, items, startedAt}
  settings: { allowLater: false, focusTab: true, autoResume: false, waitFinish: false, autoRenameDownload: false },
  log: [],
  updatedAt: 0
};
let freshInstall = false;
let logQueue = [];
let logFlushTimer = null;
let backupTimer = null;
let autoResumeTimer = null;
let commandInFlight = false;

document.addEventListener("DOMContentLoaded", () => {
  const safeInit = (name, fn) => { try { fn(); } catch (e) { console.error("[init]", name, e); } };
  safeInit("initDashboardVersionIndicator", initDashboardVersionIndicator);
  safeInit("initBrowserDetection", initBrowserDetection);
  freshInstall = localStorage.getItem("vt_user_shorts") === null;
  safeInit("loadShortsData", loadShortsData);
  safeInit("loadCompletedState", loadCompletedState);
  safeInit("loadDownloadedState", loadDownloadedState);
  safeInit("renderAllShortsCards", renderAllShortsCards);
  safeInit("setupFilterAndSearch", setupFilterAndSearch);
  safeInit("setupCardManagement", setupCardManagement);
  safeInit("setupAutoSplit", setupAutoSplit);
  safeInit("setupAutoBatchControls", setupAutoBatchControls);
  safeInit("setupRenameDownloadControls", setupRenameDownloadControls);
  safeInit("setupAiAutoControls", setupAiAutoControls);
  safeInit("btn-open-notebooklm", () => {
    document.getElementById("btn-open-notebooklm")?.addEventListener("click", () => {
      window.open("https://notebooklm.google.com", "_blank");
    });
  });
  safeInit("renderGlobalPicker", renderGlobalPicker);
  safeInit("initBridgeHeartbeat", initBridgeHeartbeat);
  safeInit("initResumeState", initResumeState);
});

function initDashboardVersionIndicator() {
  const badge = document.getElementById("dashboard-version-badge");
  const verText = document.getElementById("dashboard-version-text");
  const banner = document.getElementById("version-update-banner");
  const bannerText = document.getElementById("version-update-text");
  const dismissBtn = document.getElementById("btn-dismiss-version-banner");

  if (verText) verText.textContent = "Dashboard v" + DASHBOARD_VERSION;
  if (badge) badge.title = "Dashboard v" + DASHBOARD_VERSION + " — " + DASHBOARD_VERSION_NOTE;

  let prevVer = null;
  try { prevVer = localStorage.getItem("nlm_last_seen_version"); } catch (e) {}

  if (prevVer !== DASHBOARD_VERSION) {
    if (badge) badge.classList.add("version-updated");
    if (verText) verText.textContent = "Dashboard v" + DASHBOARD_VERSION + " · NEW";
    const msg = prevVer
      ? `🆕 Dashboard update hua hai: v${prevVer} → v${DASHBOARD_VERSION} (${DASHBOARD_VERSION_NOTE})`
      : `🆕 Dashboard v${DASHBOARD_VERSION} active (${DASHBOARD_VERSION_NOTE})`;
    if (banner && bannerText) {
      bannerText.textContent = msg;
      banner.style.display = "flex";
    }
    if (typeof addLog === "function") addLog(msg, "ready");
    if (dismissBtn) {
      dismissBtn.addEventListener("click", () => {
        try { localStorage.setItem("nlm_last_seen_version", DASHBOARD_VERSION); } catch (e) {}
        if (banner) banner.style.display = "none";
        if (badge) badge.classList.remove("version-updated");
        if (verText) verText.textContent = "Dashboard v" + DASHBOARD_VERSION;
      });
    }
  }
}

function loadShortsData() {
  try {
    const saved = localStorage.getItem("vt_user_shorts");
    if (saved !== null) {
      allShorts = dedupeShortNumbers(JSON.parse(saved));
      return;
    }
  } catch (e) {}

  allShorts = dedupeShortNumbers(Array.isArray(window.DEFAULT_SHORTS) ? [...window.DEFAULT_SHORTS] : []);
  saveShortsData();
}

function saveShortsData() {
  try { allShorts.forEach((s) => typeOf(s)); } catch (e) {}
  try {
    localStorage.setItem("vt_user_shorts", JSON.stringify(allShorts));
  } catch (e) {}
  try { renderGlobalPicker(); renderBatchStrip(); } catch (e) {}
  scheduleBackup();
}

function loadCompletedState() {
  try {
    const saved = localStorage.getItem("vt_completed_points");
    if (saved) {
      completedPoints = new Set(JSON.parse(saved));
    }
  } catch (e) {
    completedPoints = new Set();
  }
}

function saveCompletedState() {
  try {
    localStorage.setItem("vt_completed_points", JSON.stringify(Array.from(completedPoints)));
  } catch (e) {}
  scheduleBackup();
}

function loadDownloadedState() {
  try {
    const saved = localStorage.getItem("vt_downloaded_points");
    if (saved) downloadedPoints = new Set(JSON.parse(saved));
  } catch (e) {
    downloadedPoints = new Set();
  }
}

function saveDownloadedState() {
  try {
    localStorage.setItem("vt_downloaded_points", JSON.stringify(Array.from(downloadedPoints)));
  } catch (e) {}
  scheduleBackup();
}

window.toggleCardDownloaded = function (num) {
  markCardDownloaded(num, !downloadedPoints.has(num));
};

function clearDownloadFlagInAiItems(num) {
  let stateChanged = false;
  [nlmState.aiAuto, nlmState.aiExisting, nlmState.recheck].forEach((rec) => {
    if (!rec || !Array.isArray(rec.items)) return;
    rec.items.forEach((it) => {
      if (it && Number(it.number) === num && (it.download || it.downloadLocation)) {
        it.download = false;
        delete it.downloadLocation;
        stateChanged = true;
      }
    });
  });
  return stateChanged;
}

function markCardDownloaded(num, isDownloaded) {
  if (num === null || num === undefined || isNaN(Number(num))) return;
  const n = Number(num);
  if (isDownloaded) downloadedPoints.add(n);
  else downloadedPoints.delete(n);

  const card = document.getElementById(`short-card-${n}`);
  if (card) {
    card.classList.toggle("downloaded", isDownloaded);
    const cb = card.querySelector(".dl-checkbox");
    const lbl = card.querySelector(".dl-label");
    if (cb) cb.checked = isDownloaded;
    if (lbl) lbl.textContent = isDownloaded ? "⬇ Downloaded" : "Downloaded";
  }
  saveDownloadedState();
  const patch = { downloadedPoints: Array.from(downloadedPoints) };
  if (!isDownloaded && clearDownloadFlagInAiItems(n)) {
    patch.aiAuto = nlmState.aiAuto;
    patch.aiExisting = nlmState.aiExisting;
  }
  persistState(patch);
  updateProgressDisplay();
  applyFilterAndSearch();
}

function resetAllProgressState(opts = {}) {
  completedPoints.clear();
  downloadedPoints.clear();
  allShorts.forEach((s) => { s.doneOutputs = []; });
  saveCompletedState();
  saveDownloadedState();
  const patch = { downloadedPoints: [], resumeFromPoint: null, inFlightPoint: null };
  if (!aiAutoRunning) {
    nlmState.aiAuto = null;
    patch.aiAuto = null;
  }
  if (!aiExistingRunning) {
    nlmState.aiExisting = null;
    patch.aiExisting = null;
  }
  if (!recheckRunning) {
    nlmState.recheck = null;
    patch.recheck = null;
  }
  if (opts.clearResume) {
    nlmState.status = "idle";
    nlmState.resumeFromPoint = null;
    nlmState.inFlightPoint = null;
    patch.status = "idle";
  }
  persistState(patch);
  renderAiAutoPanel();
  renderAiExistingPanel();
  renderDownloadOnlyPanel();
  renderRecheckPanel();
  if (typeof renderResumeBanner === "function") renderResumeBanner();
}

function clearProgressForRemovedCards(removedCards) {
  const removedNums = new Set((removedCards || []).map((s) => Number(s.number)).filter((n) => !isNaN(n)));
  if (!removedNums.size) return;
  let aiDirty = false;
  removedNums.forEach((n) => {
    completedPoints.delete(n);
    downloadedPoints.delete(n);
    if (clearDownloadFlagInAiItems(n)) aiDirty = true;
  });
  saveCompletedState();
  saveDownloadedState();
  const patch = { downloadedPoints: Array.from(downloadedPoints) };
  if (aiDirty) {
    patch.aiAuto = nlmState.aiAuto;
    patch.aiExisting = nlmState.aiExisting;
    patch.recheck = nlmState.recheck;
  }
  persistState(patch);
}

function syncDownloadedFromAiItems(items) {
  if (!Array.isArray(items) || !items.length) return;
  let changed = false;
  for (const e of items) {
    if (!e || e.number === null || e.number === undefined) continue;
    const didDownload = e.download === true ||
      (typeof e.download === "string" && e.download.trim().length > 0) ||
      (typeof e.downloadLocation === "string" && e.downloadLocation.trim().length > 0);
    if (didDownload) {
      const n = Number(e.number);
      const itemType = e.type && e.type !== "unknown" ? String(e.type).toLowerCase() : "";
      const matchedCard = !isNaN(n)
        ? allShorts.find((s) => (s.number === n || Number(s.label) === n) && (!itemType || typeOf(s) === itemType))
        : null;
      if (matchedCard && !downloadedPoints.has(matchedCard.number)) {
        downloadedPoints.add(matchedCard.number);
        changed = true;
        const card = document.getElementById(`short-card-${matchedCard.number}`);
        if (card) {
          card.classList.add("downloaded");
          const cb = card.querySelector(".dl-checkbox");
          const lbl = card.querySelector(".dl-label");
          if (cb) cb.checked = true;
          if (lbl) lbl.textContent = "⬇ Downloaded";
        }
      }
    }
  }
  if (changed) {
    saveDownloadedState();
    updateProgressDisplay();
    applyFilterAndSearch();
  }
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderAllShortsCards() {
  const container = document.getElementById("shorts-cards-container");
  if (!container) return;
  container.innerHTML = "";

  if (!allShorts || allShorts.length === 0) {
    container.innerHTML = `
      <div class="empty-state-box">
        <span class="empty-icon">📭</span>
        <h3>Koi Prompt Nahi Hai</h3>
        <p>Aapki prompts grid bilkul khali hai. Naya prompt add karne ke liye upar <b>"+ Add Prompt"</b> dabayein ya <b>Smart Prompt Splitter</b> box mein apne prompts paste karein.</p>
        <div style="display:flex; gap:10px; margin-top:12px;">
          <button class="btn-action-green" onclick="openAddModal()">➕ Add Prompt</button>
        </div>
      </div>
    `;
    updateProgressDisplay();
    return;
  }

  allShorts.forEach((item) => {
    if (currentSection !== "all" && typeOf(item) !== currentSection) return;
    const isDone = completedPoints.has(item.number);
    const isDl = downloadedPoints.has(item.number);

    const card = document.createElement("div");
    card.className = `short-card ${isDone ? "completed" : ""} ${isDl ? "downloaded" : ""}`;
    card.id = `short-card-${item.number}`;
    card.dataset.num = item.number;
    card.dataset.title = (item.title || "").toLowerCase();

    card.innerHTML = `
      <div class="short-card-header">
        <div class="short-card-header-left">
          <span class="short-badge-num">${item.label || item.number}</span>
          <span class="short-card-title">${escapeHtml(item.title || "Prompt " + (item.label || item.number))}</span>
          <span class="type-badge t-${typeOf(item)}">${(PICK_TYPES.find((p) => p.id === typeOf(item)) || {}).label || ""}</span>
        </div>
        <div class="short-card-header-actions">
          <button class="btn-card-action" onclick="moveItem(${item.number}, -1)" title="Upar le jao">▲</button>
          <button class="btn-card-action" onclick="moveItem(${item.number}, 1)" title="Neeche le jao">▼</button>
          <button class="btn-card-action btn-edit-card" onclick="openEditModal(${item.number})" title="Edit Number, Title or Prompt">✏️</button>
          <button class="btn-card-action btn-del-card" onclick="deleteSingleCard(${item.number})" title="Delete this card">🗑️</button>
          <label class="short-status-indicator" title="Prompt bheja gaya">
            <input type="checkbox" class="tick-checkbox" ${isDone ? "checked" : ""} onchange="toggleCardCheck(${item.number})" />
            <span class="tick-label">${isDone ? "✓ Done" : "Done"}</span>
          </label>
          <label class="short-status-indicator dl-indicator" title="Rename + Download ho gaya">
            <input type="checkbox" class="dl-checkbox" ${isDl ? "checked" : ""} onchange="toggleCardDownloaded(${item.number})" />
            <span class="dl-label">${isDl ? "⬇ Downloaded" : "Downloaded"}</span>
          </label>
        </div>
      </div>

      <textarea id="prompt-text-${item.number}" class="short-prompt-box" oninput="autoSavePrompt(${item.number}, this.value)" placeholder="Enter prompt text here...">${escapeHtml(item.prompt || "")}</textarea>

      
      <div class="will-make"><div class="wm-line">Banega: <b>${escapeHtml(optsSummary(item))}</b></div>
        <div class="wm-ctl">Type: <select onchange="setItemType(${item.number}, this.value)">${PICK_TYPES.map((p) => `<option value="${p.id}" ${p.id === typeOf(item) ? "selected" : ""}>${p.label}</option>`).join("")}</select>
        ${(OUT_OPT_GROUPS[typeOf(item)] ? OUT_OPT_GROUPS[typeOf(item)].groups : []).map((g) => `<span class="wm-g">${escapeHtml(g[0].split(" (")[0])}: <select onchange="setItemOpt(${item.number}, '${g[0].replace(/'/g, "")}', this.value)"><option value="">default</option>${g[1].map((o) => `<option value="${o}" ${((item.opts || {})[g[0]] === o) ? "selected" : ""}>${o}</option>`).join("")}</select></span>`).join("")}</div></div>
      <div class="out-status" id="out-status-${item.number}">${doneOutputsOf(item).length ? "✓ sent: " + doneOutputsOf(item).map((o) => OUTPUT_LABEL[o] || o).join(", ") : ""}</div>

      <div class="short-card-footer">
        <button class="btn-send-single" onclick="sendSingleShort(${item.number})">
          <span>${isDone ? "✓ Sent (Send Again)" : "🚀 Send to NotebookLM"}</span>
        </button>
        <button class="btn-resume-here" onclick="setResumePoint(${item.number})" title="Auto-Batch isi prompt se shuru hoga">⏭ Resume yahan se</button>
      </div>
    `;

    container.appendChild(card);
  });

  if (container && currentSection !== "all" && !container.children.length) container.innerHTML = `<div class="empty-section">Is section mein abhi koi prompt nahi hai. Upar "Sab" mein dekho ya prompt paste karo.</div>`;
  updateProgressDisplay();
  applyFilterAndSearch();
}

window.autoSavePrompt = function (num, val) {
  const item = allShorts.find((s) => s.number === num);
  if (item) {
    item.prompt = val;
    saveShortsData();
  }
};

window.deleteSingleCard = function (num) {
  const item = allShorts.find((s) => s.number === num);
  const title = item ? `"${item.title}"` : `Point ${num}`;

  if (confirm(`Kya aap Point ${num} (${title}) ko delete karna chahte hain?`)) {
    const removed = allShorts.filter((s) => s.number === num);
    allShorts = allShorts.filter((s) => s.number !== num);
    clearProgressForRemovedCards(removed);
    saveShortsData();
    renderAllShortsCards();
    updateGlobalStatus(`Point ${num} delete kar diya gaya hai.`, "ready");
  }
};

window.clearAllCards = function () {
  if (allShorts.length === 0) {
    alert("List pehle se hi khali hai!");
    return;
  }
  if (confirm("⚠️ KYA AAP SACH MEIN SAARI CARDS DELETE KARNA CHAHTE HAIN?\n\nSabhi prompts hat jayenge aur grid bilkul khali ho jayegi.")) {
    allShorts = [];
    saveShortsData();
    resetAllProgressState({ clearResume: true });
    renderAllShortsCards();
    updateGlobalStatus("🗑️ Saari cards delete kar di gayi hain. Grid khali hai.", "ready");
  }
};

window.openAddModal = function () {
  const maxNum = allShorts.reduce((max, s) => Math.max(max, parseInt(s.number, 10) || 0), 0);
  document.getElementById("modal-editor-title").textContent = "➕ Add New Prompt";
  document.getElementById("modal-edit-id").value = "";
  document.getElementById("modal-card-num").value = maxNum > 0 ? maxNum + 1 : 1;
  document.getElementById("modal-card-title").value = "";
  document.getElementById("modal-card-prompt").value = "";
  document.getElementById("modal-card-editor").style.display = "flex";
};

window.openEditModal = function (num) {
  const item = allShorts.find((s) => s.number === num);
  if (!item) return;

  document.getElementById("modal-editor-title").textContent = `✏️ Edit Point ${num}`;
  document.getElementById("modal-edit-id").value = num;
  document.getElementById("modal-card-num").value = item.number;
  document.getElementById("modal-card-title").value = item.title || "";
  document.getElementById("modal-card-prompt").value = item.prompt || "";
  document.getElementById("modal-card-editor").style.display = "flex";
};

window.closeEditorModal = function () {
  document.getElementById("modal-card-editor").style.display = "none";
};

window.saveEditorModalCard = function () {
  const editId = document.getElementById("modal-edit-id").value;
  const numVal = parseInt(document.getElementById("modal-card-num").value, 10);
  const titleVal = document.getElementById("modal-card-title").value.trim();
  const promptVal = document.getElementById("modal-card-prompt").value.trim();

  if (isNaN(numVal) || numVal <= 0) {
    alert("Kripya ek valid Point Number daalein (e.g. 1, 2, 65).");
    return;
  }
  if (!titleVal) {
    alert("Kripya Topic / Title daalein.");
    return;
  }
  if (!promptVal) {
    alert("Kripya Prompt Text daalein.");
    return;
  }

  if (editId) {
    const oldNum = parseInt(editId, 10);
    const existing = allShorts.find((s) => s.number === oldNum);
    if (existing) {
      if (numVal !== oldNum && allShorts.some((s) => s.number === numVal)) {
        alert(`Point ${numVal} pehle se exist karta hai! Kripya doosra number chunein.`);
        return;
      }

      existing.number = numVal;
      existing.title = titleVal;
      existing.prompt = promptVal;

      if (numVal !== oldNum && completedPoints.has(oldNum)) {
        completedPoints.delete(oldNum);
        completedPoints.add(numVal);
        saveCompletedState();
      }
      if (numVal !== oldNum && downloadedPoints.has(oldNum)) {
        downloadedPoints.delete(oldNum);
        downloadedPoints.add(numVal);
        saveDownloadedState();
      }
    }
  } else {
    if (allShorts.some((s) => s.number === numVal)) {
      alert(`Point ${numVal} pehle se exist karta hai! Kripya doosra number chunein.`);
      return;
    }

    allShorts.push({
      number: numVal,
      title: titleVal,
      prompt: promptVal
    });
  }

  allShorts.sort((a, b) => a.number - b.number);
  saveShortsData();
  renderAllShortsCards();
  closeEditorModal();

  const newCard = document.getElementById(`short-card-${numVal}`);
  if (newCard) {
    newCard.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  updateGlobalStatus(`✓ Point ${numVal} save ho gaya!`, "success");
};

function setupCardManagement() {
  document.getElementById("btn-open-add-card")?.addEventListener("click", openAddModal);
  document.getElementById("btn-clear-all-cards")?.addEventListener("click", clearAllCards);

  document.getElementById("btn-export-json")?.addEventListener("click", exportPromptsToJson);
  document.getElementById("btn-export-section")?.addEventListener("click", exportSection);
  document.getElementById("btn-import-section-trigger")?.addEventListener("click", () => document.getElementById("input-import-section")?.click());
  document.getElementById("input-import-section")?.addEventListener("change", (e) => { const f = e.target.files?.[0]; if (f) { importSectionFile(f); e.target.value = ""; } });
  document.getElementById("btn-import-json-trigger")?.addEventListener("click", () => {
    document.getElementById("input-import-json")?.click();
  });
  document.getElementById("input-import-json")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) {
      importPromptsFromJson(file);
      e.target.value = "";
    }
  });
}

function initBrowserDetection() {
  const ua = navigator.userAgent;
  let browserName = "Browser";
  let icon = "🌐";

  if (ua.includes("Firefox/")) {
    browserName = "Mozilla Firefox";
    icon = "🦊";
  } else if (ua.includes("Edg/")) {
    browserName = "Microsoft Edge";
    icon = "🌊";
  } else if (ua.includes("OPR/") || ua.includes("Opera/")) {
    browserName = "Opera Browser";
    icon = "⭕";
  } else if (navigator.brave && typeof navigator.brave.isBrave === "function") {
    browserName = "Brave Browser";
    icon = "🦁";
  } else if (ua.includes("Chrome/")) {
    browserName = "Google Chrome";
    icon = "🧭";
  }

  const nameEl = document.getElementById("browser-name");
  const iconEl = document.getElementById("browser-icon");
  if (nameEl) nameEl.textContent = `Profile: ${browserName}`;
  if (iconEl) iconEl.textContent = icon;
}

function exportPromptsToJson() {
  const browserLabel = document.getElementById("browser-name")?.textContent || "Browser";
  const data = {
    exportDate: new Date().toISOString(),
    browser: browserLabel,
    totalPrompts: allShorts.length,
    completedPoints: Array.from(completedPoints),
    downloadedPoints: Array.from(downloadedPoints),
    shorts: allShorts
  };
  const jsonStr = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `notebooklm_prompts_backup_${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  updateGlobalStatus("✓ Prompts backup JSON successfully download ho gaya!", "success");
}

function importPromptsFromJson(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (Array.isArray(data)) {
        allShorts = data;
        resetAllProgressState({ clearResume: true });
      } else if (data && Array.isArray(data.shorts)) {
        allShorts = data.shorts;
        resetAllProgressState({ clearResume: true });
        if (Array.isArray(data.completedPoints)) {
          completedPoints = new Set(data.completedPoints);
          saveCompletedState();
        }
        if (Array.isArray(data.downloadedPoints)) {
          downloadedPoints = new Set(data.downloadedPoints);
          saveDownloadedState();
          persistState({ downloadedPoints: Array.from(downloadedPoints) });
        }
      } else {
        alert("⚠️ Invalid backup JSON file! Isme prompts nahi mile.");
        return;
      }
      allShorts = dedupeShortNumbers(allShorts);
      saveShortsData();
      renderAllShortsCards();
      updateGlobalStatus(`✓ ${allShorts.length} prompts JSON file se successfully load ho gaye!`, "success");
    } catch (err) {
      alert("⚠️ JSON file parse karne mein error aaya: " + err.message);
    }
  };
  reader.readAsText(file);
}

function checkBridgeHeartbeat() {
  if (batchRunning || commandInFlight) return;

  const statusEl = document.getElementById("sidebar-bridge-status");
  const dotEl = document.getElementById("sidebar-bridge-dot");
  if (!statusEl || !dotEl) return;

  const isBridgeInjected = document.documentElement.getAttribute("data-nlm-bridge") === "active";

  sendToBridge({ type: "NLM_CHECK_STATUS" }, 3500)
    .then((res) => {
      if (res && res.success) {
        dotEl.className = "pulse-dot active-green";
        statusEl.textContent = "Live Extension • Ready • v" + (res.version || "?");
      } else if (res && res.error && (res.error.toLowerCase().includes("not open") || res.error.toLowerCase().includes("notebooklm tab"))) {
        dotEl.className = "pulse-dot active-yellow";
        statusEl.textContent = "Open NotebookLM Tab";
      } else if (isBridgeInjected) {
        dotEl.className = "pulse-dot active-yellow";
        statusEl.textContent = "Open NotebookLM Tab";
      } else {
        dotEl.className = "pulse-dot active-red";
        statusEl.textContent = "Extension Inactive";
      }
    })
    .catch(() => {
      if (isBridgeInjected) {
        dotEl.className = "pulse-dot active-yellow";
        statusEl.textContent = "Open NotebookLM Tab";
      } else {
        dotEl.className = "pulse-dot active-red";
        statusEl.textContent = "Extension Inactive";
      }
    });
}

function initBridgeHeartbeat() {
  setTimeout(checkBridgeHeartbeat, 600);
  setInterval(checkBridgeHeartbeat, 5000);
}

let lastSingleClickTime = 0;

window.sendSingleShort = async function (num) {
  if (batchRunning || aiAutoRunning || aiExistingRunning || commandInFlight) {
    updateGlobalStatus("⏳ Abhi ek batch / command chal raha hai — pehle usse khatam hone dein ya Stop karein.", "ready");
    return;
  }
  const item = allShorts.find((s) => s.number === num);
  if (!item) return;

  const requiredGapMs = 30000;
  const requiredGapSec = 30;
  const now = Date.now();
  if (now - lastSingleClickTime < requiredGapMs) {
    const waitSec = Math.ceil((requiredGapMs - (now - lastSingleClickTime)) / 1000);
    updateGlobalStatus(`⏳ Kripya ${waitSec}s intezar karein... NotebookLM ko process hone mein ${requiredGapSec}s ka gap chahiye.`, "ready");
    return;
  }
  if (!confirm(`Prompt ${item.label || num} bhejna hai?\n\nBanega: ${optsSummary(item)}\n\nSahi hai to OK dabao.`)) return;
  lastSingleClickTime = now;

  const promptText = document.getElementById(`prompt-text-${num}`)?.value.trim() || item.prompt;
  const card = document.getElementById(`short-card-${num}`);
  if (card) card.classList.add("running");

  updateGlobalStatus(`Point ${num}: NotebookLM mein bhej rahe hain...`, "ready");

  const outId = todoOutputs(item)[0] || outputsOf(item)[0] || "video";
  commandInFlight = true;
  persistState({ inFlightPoint: num, inFlightOutput: outId });
  const res = await sendToBridge(buildCommand(promptText, num, outId), COMMAND_TIMEOUT_MS);
  commandInFlight = false;
  persistState({ inFlightPoint: null, inFlightOutput: null });

  if (card) card.classList.remove("running");

  if (isVerifiedGenerationSuccess(res)) {
    markOutputDone(num, outId);
    persistState({ lastDonePoint: num, lastMessage: `P${num} sent` });
    if (res.action === "later") {
      updateGlobalStatus(`⏳ Limit reached: Point ${num} ke liye 'Generate later' daba kar queue kiya!`, "success");
    } else {
      updateGlobalStatus(`✓ Point ${num}: Successfully Generate ho gaya!`, "success");
    }
  } else {
    const errStr = (res && res.success && res.confirmed === false)
      ? (res.error || "Generation start confirm nahi hua — Studio mein check karein (card tick nahi kiya gaya).")
      : (res?.error || "Could not generate on NotebookLM");
    updateGlobalStatus(`⚠️ Point ${num} Error: ${errStr}`, "error");
    if (isQuotaError(res, errStr)) {
      handleLimitHit(num, errStr, false);
      alert(`🛑 NotebookLM AI Usage Limit Reached!\n\n${errStr}\n\nResume point saved: Prompt P${num}.`);
    }
  }
};

window.toggleCardCheck = function (num) {
  const isDone = completedPoints.has(num);
  markCardCompleted(num, !isDone);
};

function markCardCompleted(num, isCompleted) {
  const card = document.getElementById(`short-card-${num}`);
  if (!card) return;

  const checkbox = card.querySelector(".tick-checkbox");
  const tickLabel = card.querySelector(".tick-label");
  const btn = card.querySelector(".btn-send-single span");

  if (isCompleted) {
    completedPoints.add(num);
    card.classList.add("completed");
    if (checkbox) checkbox.checked = true;
    if (tickLabel) tickLabel.textContent = "✓ Done";
    if (btn) btn.textContent = "✓ Sent (Send Again)";
  } else {
    completedPoints.delete(num);
    card.classList.remove("completed");
    if (checkbox) checkbox.checked = false;
    if (tickLabel) tickLabel.textContent = "Done";
    if (btn) btn.textContent = "🚀 Send to NotebookLM";
  }

  saveCompletedState();
  updateProgressDisplay();
  applyFilterAndSearch();
}

function updateProgressDisplay() {
  const total = allShorts.length;
  const completed = completedPoints.size;
  const pct = total > 0 ? (completed / total) * 100 : 0;

  const countText = document.getElementById("progress-text");
  const fill = document.getElementById("progress-fill");

  if (countText) countText.textContent = `${completed} / ${total} Completed (${Math.round(pct)}%)`;
  if (fill) fill.style.width = `${pct}%`;

  const countAll = document.getElementById("count-all");
  const countPending = document.getElementById("count-pending");
  const countComp = document.getElementById("count-completed");
  const countDl = document.getElementById("count-downloaded");

  if (countAll) countAll.textContent = total;
  if (countPending) countPending.textContent = Math.max(0, total - completed);
  if (countComp) countComp.textContent = completed;
  if (countDl) countDl.textContent = downloadedPoints.size;
}

function setupFilterAndSearch() {
  const filterBtns = document.querySelectorAll(".filter-btn");
  filterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      filterBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentFilter = btn.dataset.filter;
      applyFilterAndSearch();
    });
  });

  const searchInp = document.getElementById("shorts-search-input");
  if (searchInp) {
    searchInp.addEventListener("input", (e) => {
      searchTerm = e.target.value.toLowerCase().trim();
      applyFilterAndSearch();
    });
  }

  document.getElementById("btn-reset-progress")?.addEventListener("click", () => {
    if (confirm("Kya aap saare completed aur downloaded ticks reset karna chahte hain?")) {
      saveShortsData();
      resetAllProgressState();
      renderAllShortsCards();
    }
  });
}

let pasteType = null; let pasteOpts = {};
function renderPasteChooser() {
  const box = document.getElementById("paste-type-box"); if (!box) return;
  let h = `<div class="pc-title">1️⃣ Ye prompts kis cheez ke liye hain? <small>(ek chuno)</small></div><div class="pc-types">` +
    PICK_TYPES.map((p) => `<button type="button" class="pc-btn ${pasteType === p.id ? "sel" : ""}" onclick="pasteSetType('${p.id}')">${p.label}</button>`).join("") +
    `<button type="button" class="pc-btn ${pasteType === "auto" ? "sel" : ""}" onclick="pasteSetType('auto')">🔎 Mixed (khud pehchano)</button></div>`;
  let need = [];
  if (pasteType && pasteType !== "auto") {
    if (pasteType === "reports") {
      h += `<div class="pc-title">2️⃣ Konsa Report? <small>(zaroori)</small></div><div class="pc-opts">` + REPORT_IDS.map((r) => `<button type="button" class="pc-opt ${pasteOpts.Type === r[0] ? "sel" : ""}" onclick="pasteSetOpt('Type','${r[0]}')">${r[1]}</button>`).join("") + `</div>`;
      if (!pasteOpts.Type) need.push("Report ka type");
    } else if (OUT_OPT_GROUPS[pasteType]) {
      h += `<div class="pc-title">2️⃣ ${OUT_OPT_GROUPS[pasteType].label} ke options</div>`;
      OUT_OPT_GROUPS[pasteType].groups.forEach((g, gi) => {
        const req = gi === 0;
        h += `<div class="pc-group"><span class="pc-gname">${escapeHtml(g[0])}${req ? " <em>(zaroori)</em>" : ""}</span>` + g[1].map((o, oi) => `<button type="button" class="pc-opt ${pasteOpts[g[0]] === o ? "sel" : ""}" onclick="pasteSetOptI('${pasteType}',${gi},${oi})">${o}</button>`).join("") + `</div>`;
        if (req && !pasteOpts[g[0]]) need.push(g[0].split(" (")[0]);
      });
    } else h += `<div class="pc-hint">Iske alag options nahi hote.</div>`;
  } else if (!pasteType) need.push("type");
  const lab = pasteType === "auto" ? "Mixed: har prompt apne shabdon se type mein jayega" : pasteType ? ((PICK_TYPES.find((p) => p.id === pasteType) || {}).label + " → " + (Object.values(pasteOpts).map((v) => (REPORT_IDS.find((r) => r[0] === v) || [0, v])[1]).join(" · ") || "default")) : "abhi kuch nahi chuna";
  h += `<div class="pc-summary ${need.length ? "bad" : "ok"}">${need.length ? "⚠️ Pehle chuno: " + need.join(", ") : "✅ Sab prompts banenge: <b>" + lab + "</b>"}</div>`;
  box.innerHTML = h;
  const btn = document.getElementById("btn-auto-split");
  const btnAi = document.getElementById("btn-ai-split");
  if (btn) { btn.disabled = need.length > 0; btn.style.opacity = need.length ? ".45" : "1"; }
  if (btnAi) { btnAi.disabled = need.length > 0; btnAi.style.opacity = need.length ? ".45" : "1"; }
}
window.pasteSetType = function (t) { pasteType = t; pasteOpts = {}; renderPasteChooser(); };

function longOk(opts, val) {
  if (val !== "Long") return true;
  const f = opts && (opts.Format);
  if (f && f !== "Deep dive") { alert("Long length sirf 'Deep dive' format mein milta hai (asli NotebookLM par check kiya). Pehle Format mein Deep dive chuno, ya Short/Default lo."); return false; }
  return true;
}
window.pasteSetOpt = function (g, v) {
  if (g.indexOf("Length") === 0 && !longOk(pasteOpts, v)) return; pasteOpts[g] = pasteOpts[g] === v ? undefined : v; if (pasteOpts[g] === undefined) delete pasteOpts[g]; renderPasteChooser(); };
window.pasteSetOptI = function (mode, gi, oi) { const g = OUT_OPT_GROUPS[mode].groups[gi]; window.pasteSetOpt(g[0], g[1][oi]); };

function isPreambleLine(str) {
  if (!str || !str.trim()) return false;
  const trimmed = str.trim();
  if (/^[ \t]*[-*•\d+.]/m.test(trimmed)) return false;
  if (/MCQ|Option|Question|Ans|Answer|Trick|Solution/i.test(trimmed)) return false;
  return /(?:Podcast|Series|Chapter|VidyaTopper|Course)\s*[:\-]/i.test(trimmed) || /^#+\s+/m.test(trimmed);
}

function _normHeadingForMatch(str) {
  return String(str || "")
    .replace(/^[\s#>*`"'\-\u2013\u2014]+/, "")
    .replace(/[\*_`]+/g, "")
    .replace(/[^\p{L}\p{N}\s:.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function sliceEpisodesFromMarkers(rawText, items) {
  if (!items || !items.length) return [];
  const text = String(rawText || "").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const lineOffsets = [];
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    lineOffsets.push({
      start: offset,
      raw: lines[i],
      norm: _normHeadingForMatch(lines[i])
    });
    offset += lines[i].length + 1;
  }

  const located = [];
  let searchFrom = 0;

  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {};
    let hIdx = -1;
    const hText = String(it.unique_heading || "").trim();
    const titleText = String(it.title || "").trim();

    if (hText) {
      hIdx = text.indexOf(hText, searchFrom);
      if (hIdx === -1 && hText.length > 12) {
        hIdx = text.indexOf(hText.slice(0, 28), searchFrom);
      }
      if (hIdx === -1) {
        const normH = _normHeadingForMatch(hText);
        if (normH.length >= 4) {
          const matchLine = lineOffsets.find((ln) => ln.start >= searchFrom && ln.norm && (ln.norm === normH || ln.norm.includes(normH) || normH.includes(ln.norm)));
          if (matchLine) hIdx = matchLine.start;
        }
      }
    }

    if (hIdx === -1 && titleText) {
      hIdx = text.indexOf(titleText, searchFrom);
      if (hIdx === -1) {
        const normT = _normHeadingForMatch(titleText);
        if (normT.length >= 4) {
          const matchLine = lineOffsets.find((ln) => ln.start >= searchFrom && ln.norm && (ln.norm === normT || ln.norm.includes(normT)));
          if (matchLine) hIdx = matchLine.start;
        }
      }
    }

    if (hIdx === -1) {
      if (located.length === 0) {
        hIdx = 0;
      } else {
        continue;
      }
    }

    if (located.length > 0 && hIdx <= located[located.length - 1].hIdx) {
      continue;
    }

    // Include leading emoji/marker immediately before "Short N:" / "Episode N:" if inline
    if (hIdx > 0 && hIdx < text.length) {
      const prefixSlice = text.slice(Math.max(0, hIdx - 6), hIdx);
      const emojiMatch = prefixSlice.match(/([^\w\s\n"'.:;!?()\[\]]+[ \t]*)$/);
      if (emojiMatch && emojiMatch[1]) {
        hIdx -= emojiMatch[1].length;
      }
    }

    located.push({ item: it, hIdx });
    searchFrom = hIdx + Math.max(hText.length, 1);
  }

  // Preambles: only rewind if immediately preceding text is a genuine series/podcast header
  for (let i = 0; i < located.length; i++) {
    const cur = located[i];
    const prevBoundary = i > 0 ? (located[i - 1].hIdx + 1) : 0;
    let startIdx = cur.hIdx;

    if (cur.hIdx > prevBoundary) {
      const inBetween = text.substring(prevBoundary, cur.hIdx);
      const parts = inBetween.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
      if (parts.length > 0) {
        const lastPart = parts[parts.length - 1];
        if (isPreambleLine(lastPart)) {
          const lastIdx = inBetween.lastIndexOf(lastPart);
          startIdx = prevBoundary + lastIdx;
        }
      }
    }
    cur.startIdx = startIdx;
  }

  const results = [];
  for (let i = 0; i < located.length; i++) {
    const cur = located[i];
    const nextStart = (i + 1 < located.length) ? located[i + 1].startIdx : text.length;
    const prompt = text.substring(cur.startIdx, nextStart).trim();
    if (!prompt) continue;
    const headingStr = String(cur.item.unique_heading || cur.item.title || "");
    const headingNumMatch = headingStr.match(/\b(?:Episode|Short|Point|Prompt|Topic)[ \t]*#?[ \t]*(\d+)\b/i);
    const parsedNum = parseInt(cur.item.number, 10);
    const resolvedNum = headingNumMatch ? parseInt(headingNumMatch[1], 10) : (!isNaN(parsedNum) && parsedNum > 0 ? parsedNum : (results.length + 1));
    results.push({
      number: resolvedNum,
      title: cur.item.title || cur.item.unique_heading || `Item ${resolvedNum}`,
      prompt: prompt
    });
  }

  if (items.length > 1 && results.length <= 1 && typeof parseRawShortsText === "function") {
    const fallback = parseRawShortsText(text);
    if (fallback.length > results.length) return fallback;
  }
  return results;
}

function _parseAIJsonItems(rawContent) {
  let txt = String(rawContent || "").trim();
  if (txt.startsWith("```")) {
    txt = txt.replace(/^```[a-zA-Z0-9_-]*\s*/, "").replace(/\s*```$/, "").trim();
  }
  const parsed = JSON.parse(txt);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    for (const k of ["items", "prompts", "episodes", "shorts", "data", "result"]) {
      if (Array.isArray(parsed[k])) return parsed[k];
    }
  }
  throw new Error("AI response valid array nahi tha.");
}

function _splitTextChunksBrowser(rawText, maxChars = 22000) {
  const text = String(rawText || "").replace(/\r\n/g, "\n");
  if (text.length <= maxChars) return [text];
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxChars, text.length);
    if (end < text.length) {
      let cut = text.lastIndexOf("\n\n", end);
      if (cut < start + Math.floor(maxChars / 2)) cut = text.lastIndexOf("\n", end);
      if (cut > start) end = cut;
    }
    const chunk = text.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    start = end;
  }
  return chunks.length ? chunks : [text];
}

async function _directGroqSplitChunk(chunkText, groqKeys) {
  const models = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"];
  let lastErr = "Groq API error";
  for (const model of models) {
    for (const key of groqKeys) {
      try {
        const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${key}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model,
            temperature: 0.1,
            max_tokens: 8192,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: 'You are a precise text segmentation assistant. Return ONLY valid JSON with key "items".' },
              {
                role: "user",
                content: `Identify EVERY single short, episode, or prompt block in the text. Do NOT merge multiple prompts together and do NOT skip any block. Return JSON object {"items": [{"number": 1, "title": "Short X: ...", "unique_heading": "exact verbatim first line where this block begins"}]}.\n\nText:\n${chunkText}`
              }
            ]
          })
        });
        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          lastErr = errData?.error?.message || `HTTP ${resp.status}`;
          continue;
        }
        const data = await resp.json();
        const content = data?.choices?.[0]?.message?.content || "";
        const items = _parseAIJsonItems(content);
        if (items.length > 0) return items;
      } catch (e) {
        lastErr = e.message || String(e);
      }
    }
  }
  throw new Error(`Groq API Error: ${lastErr}`);
}

async function _directGroqSplit(rawText, groqKeys) {
  const chunks = _splitTextChunksBrowser(rawText);
  const allItems = [];
  for (const chunk of chunks) {
    const items = await _directGroqSplitChunk(chunk, groqKeys);
    allItems.push(...items);
  }
  return allItems;
}

function _isLocalDashboardServer() {
  return typeof location !== "undefined" && /^https?:$/i.test(location.protocol) && /^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
}

async function parseWithGemini(rawText, apiKey) {
  if (_isLocalDashboardServer()) {
    try {
      const resp = await fetch("/api/ai-split", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText, apiKey: apiKey || "" })
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data && data.ok && Array.isArray(data.items) && data.items.length > 0) {
        return sliceEpisodesFromMarkers(rawText, data.items);
      }
      if (resp.status !== 404 && resp.status !== 405) {
        throw new Error(data?.error || `AI Server HTTP ${resp.status}`);
      }
    } catch (err) {
      if (!apiKey) throw err;
      if (!/404|405|Failed to fetch|NetworkError/i.test(String(err.message || ""))) {
        throw err;
      }
    }
  }

  const keys = String(apiKey || "").split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
  if (!keys.length) {
    throw new Error("Koi API key nahi mili. Dashboard server chalayein ya API Key enter karein.");
  }

  const groqKeys = keys.filter((k) => k.startsWith("gsk_"));
  if (groqKeys.length > 0) {
    const items = await _directGroqSplit(rawText, groqKeys);
    return sliceEpisodesFromMarkers(rawText, items);
  }

  const prompt = `Identify every single short/episode/prompt block in the text.
Return strictly a valid JSON array of objects:
[
  {
    "number": integer (1..N),
    "title": "Short X: ... or Episode X: ...",
    "unique_heading": "the exact text line where this short/episode begins in the text (e.g. '### 📱 Short 1: Chapter का परिचय' or 'Episode 01: ...')"
  }
]`;

  const body = {
    contents: [
      {
        role: "user",
        parts: [
          { text: `${prompt}\n\nHere is the raw text to analyze:\n${rawText}` }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
      thinkingConfig: { thinkingBudget: 0 },
      maxOutputTokens: 8192
    }
  };

  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${keys[0]}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!resp.ok) {
    const errData = await resp.json().catch(() => ({}));
    const msg = errData?.error?.message || `HTTP ${resp.status} ${resp.statusText}`;
    throw new Error(`Gemini API Error: ${msg}`);
  }

  const data = await resp.json();
  const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawJson) throw new Error("Gemini API se koi response nahi mila.");

  const items = _parseAIJsonItems(rawJson);
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("Gemini response valid array nahi tha.");
  }

  return sliceEpisodesFromMarkers(rawText, items);
}

async function performAISplit() {
  const raw = document.getElementById("raw-shorts-paste-area")?.value || "";
  if (!pasteType) {
    alert("Pehle upar chuno ki ye prompts kis cheez ke hain (Video / Audio ...).");
    return;
  }
  if (!raw.trim()) {
    alert("Kripya pehle text box mein apne prompts paste kijiye!");
    return;
  }

  let apiKey = (localStorage.getItem("nlm_gemini_api_key") || "").trim();
  const inputKey = (document.getElementById("gemini-api-key-input")?.value || "").trim();
  if (!apiKey && inputKey) {
    apiKey = inputKey;
    try { localStorage.setItem("nlm_gemini_api_key", apiKey); } catch (e) {}
  }

  let serverGroqReady = false;
  if (!apiKey && _isLocalDashboardServer()) {
    try {
      const st = await fetch("/api/ai-status").then((r) => r.json());
      serverGroqReady = Boolean(st && st.ok && st.groqConfigured);
    } catch (e) {}
  }

  if (!apiKey && !serverGroqReady) {
    const keyBar = document.getElementById("gemini-key-bar");
    if (keyBar) keyBar.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById("gemini-api-key-input")?.focus();
    alert("⚠️ Kripya pehle apna Groq (gsk_...) ya Gemini API Key enter kijiye aur 'Save Key' dabaiye!");
    return;
  }

  const btnAi = document.getElementById("btn-ai-split");
  const origBtnHtml = btnAi ? btnAi.innerHTML : "";
  if (btnAi) {
    btnAi.disabled = true;
    btnAi.innerHTML = '<span>⏳</span><span>AI alag kar raha hai...</span>';
  }
  updateGlobalStatus("🤖 AI prompts ko bina kisi katauti ke analyze kar raha hai...", "info");

  try {
    const parsed = await parseWithGemini(raw, apiKey);
    if (!parsed || parsed.length === 0) {
      throw new Error("AI koi valid prompts identify nahi kar paya.");
    }

    const chosen = pasteType;
    const lab = chosen === "auto" ? "Mixed (auto)" : (PICK_TYPES.find((p) => p.id === chosen) || {}).label + " → " + (Object.values(pasteOpts).map((v) => (REPORT_IDS.find((r) => r[0] === v) || [0, v])[1]).join(" · ") || "default");
    const modeInput = document.querySelector('input[name="import-mode"]:checked');
    const importMode = modeInput ? modeInput.value : "replace";
    const modeLabel = importMode === "replace"
      ? "Purane saare hatakar ye naye aayenge"
      : (importMode === "replace-type" ? "Is type ke purane hatenge" : "Purane ke saath judenge");

    if (!confirm(`🤖 AI ne ${parsed.length} prompts bilkul shuru se ant tak bina kate identify kiye!\n\nSab banenge: ${lab}\nMode: ${modeLabel}\n\nSahi hai? OK dabao.`)) {
      return;
    }

    parsed.forEach((p) => {
      p.label = p.number;
      p.type = chosen === "auto" ? classifyPrompt((p.title || "") + " " + (p.prompt || "")) : chosen;
      if (chosen !== "auto") {
        p.opts = Object.assign({}, pasteOpts);
        if (chosen === "reports") { delete p.opts.Type; p.report = pasteOpts.Type; }
      }
    });

    if (importMode === "replace-type" && chosen !== "auto") {
      const removed = allShorts.filter((s) => typeOf(s) === chosen);
      allShorts = allShorts.filter((s) => typeOf(s) !== chosen);
      clearProgressForRemovedCards(removed);
    } else if (importMode === "replace") {
      allShorts = [];
      resetAllProgressState({ clearResume: true });
    }

    assignSplitNumbers(parsed);
    allShorts = allShorts.concat(parsed);

    const types = Array.from(new Set(parsed.map((p) => p.type)));
    currentSection = types.length === 1 ? types[0] : "all";
    try { localStorage.setItem("nlm_section", currentSection); } catch (e) {}

    saveShortsData();
    renderAllShortsCards();

    const summary = types.map((t) => `${(PICK_TYPES.find((x) => x.id === t) || {}).label}: ${parsed.filter((p) => p.type === t).length}`).join("  ·  ");
    updateGlobalStatus(`🎉 AI ne ${parsed.length} prompts bina kisi katauti ke boxes mein daal diye: ${summary}`, "success");
    alert(`🎉 AI Smart Split Kamyab!\n\n${parsed.length} prompts bina kisi katauti ke har box mein shuru se ant tak daal diye gaye hain!\n${summary}`);
  } catch (err) {
    console.error("AI Split Error:", err);
    updateGlobalStatus(`⚠️ AI Split error: ${err.message}`, "error");
    const fallback = confirm(`⚠️ AI Smart Split mein dikkat aayi: ${err.message}\n\nKya aap Local Splitter (Fast Regex) se try karna chahte hain?`);
    if (fallback) {
      document.getElementById("btn-auto-split")?.click();
    }
  } finally {
    if (btnAi) {
      btnAi.disabled = false;
      btnAi.innerHTML = origBtnHtml;
    }
  }
}

function setupAutoSplit() {
  const btn = document.getElementById("btn-auto-split");
  if (!btn) return;
  renderPasteChooser();
  const op = document.getElementById("btn-open-paste"); if (op) op.addEventListener("click", () => { const pd = document.getElementById("paste-details"); if (pd) { pd.open = true; pd.scrollIntoView({ behavior: "smooth", block: "start" }); } });
  try { const pd = document.getElementById("paste-details"); if (pd && allShorts.length === 0) pd.open = true; } catch (e) {}

  // Gemini API Key controls
  const keyInput = document.getElementById("gemini-api-key-input");
  const keyStatus = document.getElementById("gemini-key-status");
  const btnSaveKey = document.getElementById("btn-save-gemini-key");
  const btnToggleKey = document.getElementById("btn-toggle-key-visibility");

  const existingKey = (localStorage.getItem("nlm_gemini_api_key") || "").trim();
  const keyBarEl = document.getElementById("gemini-key-bar");
  if (existingKey && keyInput) {
    keyInput.value = existingKey;
    if (keyStatus) keyStatus.textContent = "✅ Custom Key Saved (Ready)";
  } else if (keyStatus && _isLocalDashboardServer()) {
    fetch("/api/ai-status")
      .then((r) => r.json())
      .then((st) => {
        if (st && st.ok && st.groqConfigured && !keyInput?.value?.trim()) {
          keyStatus.textContent = `✅ Groq AI Ready (${st.groqKeyCount} keys in .env)`;
          if (keyBarEl) keyBarEl.style.display = "none";
        }
      })
      .catch(() => {});
  }

  if (btnSaveKey) {
    btnSaveKey.addEventListener("click", () => {
      const val = (keyInput ? keyInput.value : "").trim();
      if (!val) {
        try { localStorage.removeItem("nlm_gemini_api_key"); } catch (e) {}
        if (keyStatus) keyStatus.textContent = "ℹ️ Using .env Groq keys (if configured)";
        alert("Custom API Key remove kar di gayi hai (ab .env Groq keys use hongi).");
      } else {
        try { localStorage.setItem("nlm_gemini_api_key", val); } catch (e) {}
        if (keyStatus) keyStatus.textContent = "✅ Key Saved!";
        alert("✅ API Key browser mein safely save ho gayi!");
      }
    });
  }

  if (btnToggleKey && keyInput) {
    btnToggleKey.addEventListener("click", () => {
      keyInput.type = keyInput.type === "password" ? "text" : "password";
      btnToggleKey.textContent = keyInput.type === "password" ? "👁️" : "🙈";
    });
  }

  const btnAi = document.getElementById("btn-ai-split");
  if (btnAi) {
    btnAi.addEventListener("click", performAISplit);
  }

  btn.addEventListener("click", () => {
    const raw = document.getElementById("raw-shorts-paste-area")?.value || "";
    if (!pasteType) { alert("Pehle upar chuno ki ye prompts kis cheez ke hain (Video / Audio ...)."); return; }
    if (!raw.trim()) { alert("Kripya pehle text box mein apne prompts paste kijiye!"); return; }
    const parsed = parseRawShortsText(raw);
    if (parsed.length === 0) { alert("⚠️ Koi valid prompt detect nahi ho paya! Har prompt 'Episode 1:' / 'Short 1:' / '---' se alag hona chahiye."); return; }
    const chosen = pasteType;
    const lab = chosen === "auto" ? "Mixed (auto)" : (PICK_TYPES.find((p) => p.id === chosen) || {}).label + " → " + (Object.values(pasteOpts).map((v) => (REPORT_IDS.find((r) => r[0] === v) || [0, v])[1]).join(" · ") || "default");
    const modeInput = document.querySelector('input[name="import-mode"]:checked');
    const importMode = modeInput ? modeInput.value : "replace";
    const modeLabel = importMode === "replace"
      ? "Purane saare hatakar ye naye aayenge"
      : (importMode === "replace-type" ? "Is type ke purane hatenge" : "Purane ke saath judenge");
    if (!confirm(`${parsed.length} prompts mile.\n\nSab ban jayenge: ${lab}\n\nMode: ${modeLabel}\n\nSahi hai? OK dabao.`)) return;
    parsed.forEach((p) => {
      p.label = p.number;
      p.type = chosen === "auto" ? classifyPrompt((p.title || "") + " " + (p.prompt || "")) : chosen;
      if (chosen !== "auto") { p.opts = Object.assign({}, pasteOpts); if (chosen === "reports") { delete p.opts.Type; p.report = pasteOpts.Type; } }
    });
    if (importMode === "replace-type" && chosen !== "auto") {
      const removed = allShorts.filter((s) => typeOf(s) === chosen);
      allShorts = allShorts.filter((s) => typeOf(s) !== chosen);
      clearProgressForRemovedCards(removed);
    } else if (importMode === "replace") {
      allShorts = [];
      resetAllProgressState({ clearResume: true });
    }
    assignSplitNumbers(parsed);
    allShorts = allShorts.concat(parsed);
    const types = Array.from(new Set(parsed.map((p) => p.type)));
    currentSection = types.length === 1 ? types[0] : "all";
    try { localStorage.setItem("nlm_section", currentSection); } catch (e) {}
    saveShortsData(); renderAllShortsCards();
    const summary = types.map((t) => `${(PICK_TYPES.find((x) => x.id === t) || {}).label}: ${parsed.filter((p) => p.type === t).length}`).join("  ·  ");
    updateGlobalStatus(`🎉 ${parsed.length} prompts alag-alag boxes mein: ${summary}`, "success");
    alert(`🎉 ${parsed.length} prompts alag-alag boxes mein bant gaye!\n${summary}`);
  });
}

function applyFilterAndSearch() {
  const cards = document.querySelectorAll(".short-card");
  cards.forEach((card) => {
    const num = parseInt(card.dataset.num, 10);
    const title = card.dataset.title || "";
    const isDone = completedPoints.has(num);
    const isDl = downloadedPoints.has(num);

    let matchesFilter = true;
    if (currentFilter === "pending" && isDone) matchesFilter = false;
    if (currentFilter === "completed" && !isDone) matchesFilter = false;
    if (currentFilter === "downloaded" && !isDl) matchesFilter = false;

    let matchesSearch = true;
    if (searchTerm) {
      const it = allShorts.find((s) => s.number === num) || {};
      const matchNum = num.toString().includes(searchTerm) || String(it.label || "").includes(searchTerm);
      const matchTitle = title.includes(searchTerm);
      const matchText = String(it.prompt || "").toLowerCase().includes(searchTerm);
      matchesSearch = matchNum || matchTitle || matchText;
    }

    card.style.display = matchesFilter && matchesSearch ? "flex" : "none";
  });
}

// Clean Smart Dynamic Parser without hardcoding - handles Episodes, Shorts, Points, Prompts, Markdown and code blocks
function parseRawShortsText(text) {
  if (!text || !text.trim()) return [];

  // Normalize inline emoji/heading markers like ."📱 Short 5: onto their own line
  text = String(text)
    .replace(/\r\n/g, "\n")
    .replace(/([^\n])[ \t]*(📱[ \t]*(?:Short|Episode)[ \t]*#?[ \t]*\d+[ \t]*(?::|[\-\u2013\u2014](?!\d)))/gi, "$1\n$2");

  const results = [];

  function extractPromptFromBlock(block) {
    const codeMatch = block.match(/```(?:[a-zA-Z0-9_-]+)?\r?\n([\s\S]*?)\r?\n```/);
    if (codeMatch && codeMatch[1].trim().length > 0) {
      return codeMatch[1].trim();
    }
    const cm = /Customi[sz]ed?[ \t]+(?:Prompt|Topic)[ \t]*:?[ \t]*\**[ \t]*\r?\n?/i.exec(block);
    if (cm) {
      return block.substring(cm.index + cm[0].length).replace(/^\s*\*+\s*/, '').trim();
    }
    return block.trim();
  }

  let mainText = text, tailText = "";
  const finalMark = /\n[ \t]*#+[ \t]*FINAL[ \t]+QUALITY[^\n]*\n/i.exec(text);
  if (finalMark) {
    mainText = text.substring(0, finalMark.index);
    tailText = text.substring(finalMark.index + finalMark[0].length);
  }

  const epRegex = /(?:^|\n)[ \t]*(?:#+[ \t]*)?(?:[^\w\s]{1,3}[ \t]*)?Episode[ \t]*#?[ \t]*(\d+)[ \t]*(?::|[\-\u2013\u2014](?!\d))[ \t]*([^\r\n]*)/gi;
  const shortRegex = /(?:^|\n)[ \t]*(?:#+[ \t]*)?(?:[^\w\s]{1,3}[ \t]*)?Short[ \t]*#?[ \t]*(\d+)[ \t]*(?::|[\-\u2013\u2014](?!\d))[ \t]*([^\r\n]*)/gi;

  let epCount = 0; while (epRegex.exec(mainText) !== null) epCount++;
  let shortCount = 0; while (shortRegex.exec(mainText) !== null) shortCount++;

  let sectionRegex;
  if (epCount >= 2 && shortCount >= 2) {
    sectionRegex = /(?:^|\n)[ \t]*(?:#+[ \t]*)?(?:[^\w\s]{1,3}[ \t]*)?(Episode|Short)[ \t]*#?[ \t]*(\d+)[ \t]*(?::|[\-\u2013\u2014](?!\d))[ \t]*([^\r\n]*)/gi;
  } else if (epCount >= 2) {
    sectionRegex = /(?:^|\n)[ \t]*(?:#+[ \t]*)?(?:[^\w\s]{1,3}[ \t]*)?(Episode)[ \t]*#?[ \t]*(\d+)[ \t]*(?::|[\-\u2013\u2014](?!\d))[ \t]*([^\r\n]*)/gi;
  } else if (shortCount >= 2) {
    sectionRegex = /(?:^|\n)[ \t]*(?:#+[ \t]*)?(?:[^\w\s]{1,3}[ \t]*)?(Short)[ \t]*#?[ \t]*(\d+)[ \t]*(?::|[\-\u2013\u2014](?!\d))[ \t]*([^\r\n]*)/gi;
  } else {
    sectionRegex = /(?:^|\n)[ \t]*(?:#+[ \t]*)?(?:[^\w\s]{1,3}[ \t]*)?(Episode|Short|Point|Prompt|Topic)[ \t]*#?[ \t]*(\d+)[ \t]*(?::|[\-\u2013\u2014](?!\d))[ \t]*([^\r\n]*)/gi;
  }

  const matches = [];
  let m;
  while ((m = sectionRegex.exec(mainText)) !== null) {
    const beforeCandidate = mainText.substring(0, m.index);
    const fenceCount = (beforeCandidate.match(/```/g) || []).length;
    if (fenceCount % 2 === 1) {
      // Inside a fenced code block — ignore inner headings
      continue;
    }
    const candidate = {
      matchStart: m.index,
      matchEnd: m.index + m[0].length,
      kind: m[1] || 'Ep',
      num: parseInt(m[2], 10),
      rawTitle: m[3] ? m[3].trim() : ''
    };
    const prev = matches.length > 0 ? matches[matches.length - 1] : null;
    if (
      prev &&
      candidate.num === prev.num &&
      candidate.kind.toLowerCase() === prev.kind.toLowerCase()
    ) {
      const between = mainText.substring(prev.matchEnd, candidate.matchStart);
      if (/Customi[sz]ed?[ \t]+(?:Prompt|Topic)/i.test(between)) {
        // Skip duplicate inner header (e.g. "Episode 1: ..." repeated inside "Customise Prompt:")
        continue;
      }
      // Previous match was likely an inline teaser/cross-reference before the real header
      matches[matches.length - 1] = candidate;
      continue;
    }
    matches.push(candidate);
  }

  if (matches.length > 0) {
    matches.forEach((cur, idx) => {
      const next = idx + 1 < matches.length ? matches[idx + 1] : null;

      let blockStart = cur.matchStart;
      if (idx === 0) {
        blockStart = 0;
      } else {
        const prevEnd = matches[idx - 1].matchEnd;
        const inBetween = mainText.substring(prevEnd, cur.matchStart);
        const parts = inBetween.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
        if (parts.length > 0) {
          const lastPart = parts[parts.length - 1];
          if (isPreambleLine(lastPart)) {
            const lastIdx = inBetween.lastIndexOf(lastPart);
            blockStart = prevEnd + lastIdx;
          }
        }
      }

      let blockEnd = mainText.length;
      if (next) {
        const inBetween = mainText.substring(cur.matchEnd, next.matchStart);
        const parts = inBetween.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
        if (parts.length > 0) {
          const lastPart = parts[parts.length - 1];
          if (isPreambleLine(lastPart)) {
            const lastIdx = inBetween.lastIndexOf(lastPart);
            blockEnd = cur.matchEnd + lastIdx;
          } else {
            blockEnd = next.matchStart;
          }
        } else {
          blockEnd = next.matchStart;
        }
      }

      let block = mainText.substring(blockStart, blockEnd).trim();
      if (idx === matches.length - 1) {
        const footerMatch = block.match(/\n\s*#+\s*(?:Final\s+)?Quality[\s-]+Check/i);
        if (footerMatch) block = block.substring(0, footerMatch.index).trim();
      }

      let rawT = cur.rawTitle;
      if (!rawT || !rawT.replace(/[\s*:\-\u2013\u2014]/g, '')) {
        const nl = block.split(/\r?\n/).slice(1).map((x) => x.trim()).find((x) => x && !/^(?:Customi[sz]ed?\s+(?:Prompt|Topic)|Type|Category)\s*:/i.test(x));
        rawT = nl || '';
      }
      let title = rawT.replace(/^[:\-\u2013\u2014\s*]+|[:\-\u2013\u2014\s*]+$/g, '').replace(/\s*\[.*?\]\(.*?\)/g, '').trim();
      const promptText = extractPromptFromBlock(block);

      const kindLabel = cur.kind.replace(/^episode$/i, 'Episode').replace(/^short$/i, 'Short');
      const numStr = String(cur.num).padStart(2, '0');
      if (promptText.length > 0) {
        results.push({
          number: cur.num,
          title: `${kindLabel} ${numStr}${title ? ' - ' + title : ''}`,
          prompt: promptText
        });
      }
    });

    if (tailText.trim()) {
      const t = extractPromptFromBlock(tailText) || tailText.trim();
      const last = results.reduce((a, r) => Math.max(a, r.number), 0);
      if (t) results.push({ number: last + 1, title: "Final Quality Check", prompt: t });
    }

    if (results.length > 0) {
      results.sort((a, b) => a.number - b.number);
      return results;
    }
  }

  // Fallback 1: Numbered items (1. Title / 1: Title)
  const numberedRegex = /(?:^|\n)\s*(?:#+\s*)?(\d+)[\.\)]\s+([^\r\n]+)/g;
  const numMatches = [];
  while ((m = numberedRegex.exec(text)) !== null) {
    numMatches.push({ index: m.index, num: parseInt(m[1], 10), rawTitle: m[2].trim() });
  }

  if (numMatches.length > 1) {
    numMatches.forEach((item, idx) => {
      const start = item.index;
      const end = idx + 1 < numMatches.length ? numMatches[idx + 1].index : text.length;
      const block = text.substring(start, end).trim();
      const promptText = extractPromptFromBlock(block);
      if (promptText.length > 0) {
        results.push({
          number: item.num,
          title: item.rawTitle.length < 70 ? item.rawTitle : `Prompt ${item.num}`,
          prompt: promptText
        });
      }
    });
    if (results.length > 0) {
      results.sort((a, b) => a.number - b.number);
      return results;
    }
  }

  // Fallback 2: Separated by horizontal rules '---'
  if (text.includes('---')) {
    const parts = text.split(/\r?\n\s*---\s*\r?\n/);
    parts.forEach((part, idx) => {
      const trimmed = part.trim();
      if (trimmed.length > 10) {
        const lines = trimmed.split(/\r?\n/);
        const title = lines[0].replace(/^#+\s*/, '').trim();
        results.push({
          number: idx + 1,
          title: title.length < 60 ? title : `Prompt ${idx + 1}`,
          prompt: trimmed
        });
      }
    });
    if (results.length > 0) return results;
  }

  return results;
}

function dedupeShortNumbers(list) {
  if (!Array.isArray(list)) return [];
  const used = new Set();
  let maxN = list.reduce((a, s) => Math.max(a, Number(s && s.number) || 0), 0);
  list.forEach((p) => {
    if (!p || typeof p !== "object") return;
    const orig = parseInt(p.number, 10);
    if (!isNaN(orig) && orig > 0 && !used.has(orig)) {
      p.number = orig;
      if (p.label === undefined || p.label === null || p.label === "") p.label = orig;
      used.add(orig);
      if (orig > maxN) maxN = orig;
    } else {
      if (p.label === undefined || p.label === null || p.label === "") {
        p.label = (!isNaN(orig) && orig > 0) ? orig : (maxN + 1);
      }
      maxN += 1;
      p.number = maxN;
      used.add(maxN);
    }
  });
  return list;
}

function assignSplitNumbers(parsed) {
  const used = new Set(allShorts.map((s) => s.number));
  let maxN = allShorts.reduce((a, s) => Math.max(a, Number(s.number) || 0), 0);
  parsed.forEach((p) => {
    const orig = parseInt(p.number, 10);
    p.label = !isNaN(orig) && orig > 0 ? orig : (p.label || orig);
    if (!isNaN(orig) && orig > 0 && !used.has(orig)) {
      p.number = orig;
      used.add(orig);
      if (orig > maxN) maxN = orig;
    } else {
      maxN += 1;
      p.number = maxN;
      used.add(maxN);
    }
  });
}

function updateGlobalStatus(text, statusClass = "ready", noLog = false) {
  if (!noLog) addLog(text, statusClass);
  const box = document.getElementById("control-status-box");
  const txt = document.getElementById("status-text");
  const icon = document.getElementById("status-icon");

  if (box && txt) {
    box.className = `status-box ${statusClass}`;
    txt.textContent = text;
    if (statusClass === "success") icon.textContent = "🎉";
    else if (statusClass === "error") icon.textContent = "⚠️";
    else icon.textContent = "💡";
  }
}

// ================= AUTO-BATCH GENERATION ENGINE =================

let batchRunning = false;
let batchStopRequested = false;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function sendToBridge(payload, timeoutMs = 35000) {
  return new Promise((resolve) => {
    const reqId = "req_" + Date.now() + "_" + Math.random().toString(36).substring(2, 8);
    payload.reqId = reqId;
    const jsonStr = JSON.stringify(payload);

    let resolved = false;
    const cleanup = () => {
      window.removeEventListener("message", postMessageHandler);
      document.removeEventListener("NLM_BRIDGE_RESPONSE", customEventHandler);
      clearTimeout(timer);
    };

    const handleResult = (respData) => {
      if (resolved) return;
      resolved = true;
      cleanup();
      resolve(respData);
    };

    const postMessageHandler = (evt) => {
      try {
        let d = evt.data;
        if (typeof d === "string") {
          try { d = JSON.parse(d); } catch (e) {}
        }
        if (d && (d.type === "NLM_COMMAND_RESPONSE" || d.type === "NLM_CHECK_STATUS_RESPONSE")) {
          if (d.reqId === reqId) {
            handleResult(d.response);
          }
        }
      } catch (e) {}
    };

    const customEventHandler = (evt) => {
      try {
        const d = typeof evt.detail === "string" ? JSON.parse(evt.detail) : evt.detail;
        if (d && (d.type === "NLM_COMMAND_RESPONSE" || d.type === "NLM_CHECK_STATUS_RESPONSE")) {
          if (d.reqId === reqId) {
            handleResult(d.response);
          }
        }
      } catch (e) {}
    };

    window.addEventListener("message", postMessageHandler);
    document.addEventListener("NLM_BRIDGE_RESPONSE", customEventHandler);

    const timer = setTimeout(() => {
      if (resolved) return;
      resolved = true;
      cleanup();

      const isBridgeInjected = document.documentElement.getAttribute("data-nlm-bridge") === "active";
      if (payload.type === "NLM_COMMAND") {
        // The command may or may not have reached NotebookLM - never claim "tab not open" here.
        resolve({
          success: false,
          timedOut: true,
          error: `No answer from NotebookLM within ${Math.round(timeoutMs / 1000)}s - the prompt MAY have started. Check NotebookLM Studio before retrying.`
        });
      } else if (isBridgeInjected) {
        resolve({
          success: false,
          error: "NotebookLM tab is not open! Please open your notebook in another tab."
        });
      } else {
        resolve({
          success: false,
          error: "Bridge response timed out (Extension not responding)"
        });
      }
    }, timeoutMs);

    try {
      document.dispatchEvent(new CustomEvent("NLM_BRIDGE_REQUEST", { detail: jsonStr }));
    } catch (e) {}

    try {
      window.postMessage(payload, "*");
    } catch (e) {}
  });
}


let dlFolderSyncTimer = null;
function getDownloadFolderName() {
  const inp = document.getElementById("dl-folder-name");
  const savedSetting = (nlmState && nlmState.settings && typeof nlmState.settings.downloadFolder === "string") ? nlmState.settings.downloadFolder : "";
  const raw = ((inp ? inp.value : (localStorage.getItem("nlm_download_folder") ?? savedSetting)) || "").trim();
  if (!raw) return "NotebookLM_Outputs";
  if (/^[a-zA-Z]:[\\/]/.test(raw)) {
    return raw.length > 3 ? raw.replace(/[\\/]+$/, "") : raw;
  }
  const clean = raw.split(/[/\\]+/)
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== "." && seg !== "..")
    .map((seg) => seg.replace(/[<>:"|?*\x00-\x1F]/g, "_").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "").trim())
    .filter(Boolean)
    .join("/");
  return clean || "NotebookLM_Outputs";
}
function syncDownloadFolderNow(rawVal) {
  const val = String(rawVal == null ? "" : rawVal).trim();
  try { localStorage.setItem("nlm_download_folder", val); } catch (e) {}
  if (nlmState && nlmState.settings) {
    nlmState.settings = Object.assign({}, nlmState.settings, { downloadFolder: val });
    persistState({ settings: nlmState.settings });
  }
  sendToBridge({ type: "NLM_DOWNLOAD_SET_FOLDER", folder: getDownloadFolderName() }, 3000).catch(() => {});
}
function scheduleDownloadFolderSync(rawVal) {
  try { localStorage.setItem("nlm_download_folder", String(rawVal == null ? "" : rawVal)); } catch (e) {}
  if (dlFolderSyncTimer) clearTimeout(dlFolderSyncTimer);
  dlFolderSyncTimer = setTimeout(() => {
    dlFolderSyncTimer = null;
    syncDownloadFolderNow(rawVal);
  }, 150);
}
function flushDownloadFolderSync() {
  if (dlFolderSyncTimer) {
    clearTimeout(dlFolderSyncTimer);
    dlFolderSyncTimer = null;
    const inp = document.getElementById("dl-folder-name");
    syncDownloadFolderNow(inp ? inp.value : (localStorage.getItem("nlm_download_folder") || ""));
  }
}
function updateDownloadFolderPreview() {
  const prev = document.getElementById("dl-folder-preview");
  if (!prev) return;
  const f = getDownloadFolderName();
  prev.textContent = /^[a-zA-Z]:[\\/]/.test(f) ? `→ ${f} (server.py on hona chahiye)` : `→ Downloads/${f}/`;
}

// v7.9.0: Rename + Download — khula hua Short: View prompt padho, dashboard prompts se match karo,
// Artifact title mein matched title likho, phir Download dabao (header, nahi to 3-dot menu).
let renameDownloadRunning = false;
function setManualRenameStatus(msg, cls = "ready") {
  const el = document.getElementById("manual-rename-status");
  if (el) el.textContent = msg;
  updateGlobalStatus(msg, cls);
}
function getPromptArtifactNumber(s) {
  const lbl = Number(s && s.label);
  if (s && s.label !== undefined && s.label !== null && !isNaN(lbl) && lbl > 0) return lbl;
  return s ? s.number : undefined;
}
function buildPromptPayloadItem(s) {
  return {
    number: getPromptArtifactNumber(s),
    cardNumber: s.number,
    title: s.title,
    prompt: String(s.prompt || ""),
    types: outputsOf(s)
  };
}

window.renameDownloadCurrentShort = async function (download) {
  if (renameDownloadRunning) { setManualRenameStatus("⏳ Rename + Download abhi chal raha hai...", "ready"); return; }
  if (batchRunning || aiAutoRunning || aiExistingRunning || downloadOnlyRunning || recheckRunning || commandInFlight) {
    setManualRenameStatus("⏳ Pehle se ek batch / command chal raha hai — uske khatam hone ke baad try karein.", "error");
    return;
  }
  if (!allShorts || !allShorts.length) { setManualRenameStatus("⚠️ Dashboard mein koi prompt nahi hai — pehle prompts paste/load karo.", "error"); return; }
  const prompts = allShorts.filter((s) => s && s.prompt && String(s.prompt).trim()).map(buildPromptPayloadItem);
  if (!prompts.length) { setManualRenameStatus("⚠️ Kisi bhi card mein prompt text nahi hai.", "error"); return; }
  const modeLabel = download === false ? "Sirf Rename" : "Rename + Download";
  renameDownloadRunning = true;
  const btnDl = document.getElementById("btn-rename-download");
  const btnRo = document.getElementById("btn-rename-only");
  if (btnDl) btnDl.disabled = true;
  if (btnRo) btnRo.disabled = true;
  setManualRenameStatus(`🏷️ Khule item ka prompt padh rahe hain (${prompts.length} prompts se match)...`, "ready");
  try {
    flushDownloadFolderSync();
    const res = await sendToBridge({ type: "NLM_COMMAND", mode: download === false ? "rename_only" : "rename_download", prompts: prompts, downloadFolder: getDownloadFolderName(), focusTab: true }, COMMAND_TIMEOUT_MS);
    if (res && (res.success || res.ok)) {
      const d = res.data || {};
      const didDownload = !!(d.downloaded === true || (typeof d.downloadLocation === "string" && d.downloadLocation.trim().length > 0));
      if (d.matchedNumber !== undefined && d.matchedNumber !== null && download !== false && didDownload) {
        markCardDownloaded(Number(d.matchedNumber), true);
      }
      setManualRenameStatus(`✓ Rename${didDownload ? " + Download" : ""} ho gaya: "${d.oldTitle || ""}" → "${d.newTitle || ""}"${d.downloadLocation ? ` (Download: ${d.downloadLocation})` : ""}`, "success");
    } else {
      setManualRenameStatus(`⚠️ ${modeLabel} nahi hua: ${res?.error || "NotebookLM se response nahi mila."}`, "error");
    }
  } finally {
    renameDownloadRunning = false;
    if (btnDl) btnDl.disabled = false;
    if (btnRo) btnRo.disabled = false;
  }
};
function setupRenameDownloadControls() {
  document.getElementById("btn-rename-download")?.addEventListener("click", () => window.renameDownloadCurrentShort(true));
  document.getElementById("btn-rename-only")?.addEventListener("click", () => window.renameDownloadCurrentShort(false));
}

// ================= v7.10.0: AI Auto — khud rename + download (Rocky, 27 Nov 2026) =================
// Flow: RUN -> prompts ek-ek karke bhejo (Auto-Batch) -> ~30 min wait (generation) -> Studio ke naye
// items ka prompt padh ke match karo -> mila to title + download, nahi mila to skip. Limit par agla
// batch apne aap resume hota hai (NotebookLM ke "available after" time par, existing auto-resume).
// Batch record nlmState.aiAuto mein hai — persistState se localStorage + extension storage dono mein
// bachta hai, to dashboard reload / browser restart se bhi nahi khota. Content script mein pass
// ghanton chal sakta hai, isliye dashboard 30s mein ek baar auto_ai_status poll karta hai; lamba
// command timeout (2h15m) sirf backup hai.
const AI_AUTO_COMMAND_TIMEOUT_MS = 2 * 60 * 60 * 1000 + 15 * 60 * 1000;
let aiAutoRunning = false;
let aiAutoPollTimer = null;
let aiAutoRunId = 0;
let aiAutoSettled = false;
let aiAutoRunAuto = false;
let aiAutoStopPending = false;   // bhejte waqt Stop daba diya — pass shuru hi mat karo
let aiExistingRunning = false;   // v7.10.1: bane hue items wala pass chal raha hai
let aiExistingSettled = false;
let aiExistingPollTimer = null;
let aiExistingRunId = 0;
let aiExistingStopPending = false;

let downloadOnlyRunning = false;
let downloadOnlySettled = false;
let downloadOnlyPollTimer = null;
let downloadOnlyRunId = 0;
let downloadOnlyStopPending = false;

let recheckRunning = false;
let recheckSettled = false;
let recheckPollTimer = null;
let recheckRunId = 0;
let recheckStopPending = false;

function setupAiAutoControls() {
  document.getElementById("btn-ai-auto-start")?.addEventListener("click", () => window.startAiAutoFlow());
  document.getElementById("btn-ai-auto-stop")?.addEventListener("click", () => window.stopAiAutoFlow());
  document.getElementById("btn-ai-existing-start")?.addEventListener("click", () => window.startAiExistingFlow());
  document.getElementById("btn-download-only-all")?.addEventListener("click", () => window.startDownloadOnlyAllFlow());
  document.getElementById("btn-recheck-start")?.addEventListener("click", () => window.startRecheckFlow());
  document.getElementById("btn-recheck-stop")?.addEventListener("click", () => window.stopAiAutoFlow());
  const dlInp = document.getElementById("dl-folder-name");
  if (dlInp) {
    const storedFolder = localStorage.getItem("nlm_download_folder");
    dlInp.value = storedFolder !== null ? storedFolder : ((nlmState.settings && nlmState.settings.downloadFolder) || "");
    updateDownloadFolderPreview();
    dlInp.addEventListener("input", () => {
      scheduleDownloadFolderSync(dlInp.value);
      updateDownloadFolderPreview();
    });
    dlInp.addEventListener("change", () => {
      if (dlFolderSyncTimer) { clearTimeout(dlFolderSyncTimer); dlFolderSyncTimer = null; }
      syncDownloadFolderNow(dlInp.value);
      updateDownloadFolderPreview();
    });
  }
  document.getElementById("btn-pick-dl-folder")?.addEventListener("click", async () => {
    const btn = document.getElementById("btn-pick-dl-folder");
    if (btn) btn.disabled = true;
    try {
      const res = await sendToBridge({ type: "NLM_DOWNLOAD_PICK_FOLDER" }, 130000);
      if (res && res.success) {
        if (res.path && dlInp) {
          dlInp.value = res.path;
          if (dlFolderSyncTimer) { clearTimeout(dlFolderSyncTimer); dlFolderSyncTimer = null; }
          syncDownloadFolderNow(res.path);
          updateDownloadFolderPreview();
          updateGlobalStatus(`📁 Download Folder chuna gaya: ${res.path}`, "success");
        }
      } else {
        alert(`⚠️ ${res?.error || "Folder picker nahi khul saka. launch_dashboard.bat (server.py) on karein ya folder path seedha likhein."}`);
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

function syncBatchActionButtons() {
  const a = nlmState.aiAuto;
  const ex = nlmState.aiExisting;
  const dlOnly = nlmState.downloadOnly;
  const rc = nlmState.recheck;
  const active = !!(batchRunning || aiAutoRunning || aiExistingRunning || downloadOnlyRunning || recheckRunning || (a && ["waiting", "renaming", "sending"].indexOf(a.status) >= 0) || (ex && ex.status === "renaming") || (dlOnly && dlOnly.status === "downloading") || (rc && rc.status === "renaming"));
  const startBtn = document.getElementById("btn-start-batch");
  const stopBtn = document.getElementById("btn-stop-batch");
  const exBtn = document.getElementById("btn-ai-existing-start");
  const dlOnlyBtn = document.getElementById("btn-download-only-all");
  const aiStartBtn = document.getElementById("btn-ai-auto-start");
  const aiStopBtn = document.getElementById("btn-ai-auto-stop");
  const recheckStartBtn = document.getElementById("btn-recheck-start");
  const recheckStopBtn = document.getElementById("btn-recheck-stop");
  if (startBtn) startBtn.disabled = active;
  if (exBtn) exBtn.disabled = active;
  if (dlOnlyBtn) dlOnlyBtn.disabled = active;
  if (aiStartBtn) aiStartBtn.disabled = active;
  if (recheckStartBtn) recheckStartBtn.disabled = active;
  if (stopBtn) stopBtn.disabled = !active;
  if (aiStopBtn) aiStopBtn.disabled = !active;
  if (recheckStopBtn) recheckStopBtn.disabled = !active;
}

function renderAiAutoPanel() {
  syncBatchActionButtons();
  const box = document.getElementById("ai-auto-status");
  if (!box) return;
  const a = nlmState.aiAuto;
  const ex = nlmState.aiExisting;
  if (!a) {
    if (aiExistingRunning || (ex && ex.status === "renaming")) {
      box.textContent = "⏳ Abhi 'Bane hue Rename + Download' chal raha hai — khatam hone par Auto-Batch chalega.";
    } else if (nlmState.settings && nlmState.settings.autoRenameDownload) {
      box.textContent = (nlmState.resumeAtMs && nlmState.resumeAtMs > Date.now())
        ? ("☑️ Auto Rename + Download ON hai · ⏰ Agla auto-resume: " + fmtTime(nlmState.resumeAtMs))
        : "☑️ Auto Rename + Download ON hai — Start Auto-Batch dabane par banne ke ~30 min baad khud rename + download hoga.";
    } else {
      box.textContent = "";
    }
    return;
  }
  const c = a.counts || {};
  const range = (a.batchStart !== null && a.batchStart !== undefined) ? ("Batch P" + a.batchStart + ((a.batchEnd !== null && a.batchEnd !== undefined) ? "–P" + a.batchEnd : "")) : "Batch —";
  const labels = { sending: "📤 Bhej raha hai…", waiting: "⏳ Generation ka wait (~30 min)…", renaming: "🏷️ Rename + Download kar raha hai…", done: "✅ Poora ho gaya", stopped: "⏹ Roka gaya", quota: "🛑 Limit khatam — agle batch ka wait", timeout: "⌛ Wait timeout (2 ghante)", "no-send": "⚠️ Kuch bheja nahi gaya", unknown: "❓ Status nahi mila" };
  let line = (labels[a.status] || a.status || "") + " · " + range + " · bheje: " + (c.sent || 0) + " · check: " + (c.checked || 0) + " · rename: " + (c.renamed || 0) + " · download: " + (c.downloaded || 0) + " · pehle se done: " + (c.done || 0) + " · skip: " + (c.skipped || 0) + " · fail: " + (c.failed || 0);
  const nextAt = a.nextResumeAt || (a.status === "quota" ? nlmState.resumeAtMs : null);
  if (nextAt) line += " · agla batch: " + fmtTime(nextAt);
  box.textContent = line;
}

function stopAiAutoPolling() {
  aiAutoRunId += 1;
  if (aiAutoPollTimer) { clearTimeout(aiAutoPollTimer); aiAutoPollTimer = null; }
}
function startAiAutoPolling() {
  stopAiAutoPolling();
  const myRunId = aiAutoRunId;
  const tick = async () => {
    if (!aiAutoRunning || myRunId !== aiAutoRunId) return;
    const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_status", focusTab: false }, 15000);
    if (!aiAutoRunning || myRunId !== aiAutoRunId) return;
    const d = res && res.data;
    if (d && d.status) {
      const a = nlmState.aiAuto || {};
      if (d.counts) a.counts = d.counts;
      if (Array.isArray(d.items)) { a.items = d.items; syncDownloadedFromAiItems(d.items); }
      a.status = d.status;
      nlmState.aiAuto = a;
      persistState({ aiAuto: a });
      renderAiAutoPanel();
      const isTerminal = ["done", "stopped", "quota", "timeout", "no-send"].indexOf(d.status) >= 0 || d.running === false || d.autoAiRunning === false;
      if (isTerminal) {
        finalizeAiAuto({ success: d.status === "done", quotaExhausted: d.status === "quota", error: d.quotaError || d.error || "", data: d }, "poll");
        return;
      }
    }
    if (!aiAutoRunning || myRunId !== aiAutoRunId) return;
    aiAutoPollTimer = setTimeout(tick, 15000);
  };
  aiAutoPollTimer = setTimeout(tick, 5000);
}

function finalizeAiAuto(res, source) {
  if (aiAutoSettled) return;
  if (source === "command" && res && res.error && /message port closed|channel closed/i.test(res.error)) {
    addLog("⏳ Extension port band hua, lekin NotebookLM mein kaam jaari hai — status poll chal raha hai...", "ready");
    return;
  }
  aiAutoSettled = true;
  aiAutoRunning = false;
  aiAutoStopPending = false;
  stopAiAutoPolling();
  const d = (res && res.data) || {};
  const a = nlmState.aiAuto || {};
  if (d.counts) a.counts = d.counts;
  if (Array.isArray(d.items)) { a.items = d.items; syncDownloadedFromAiItems(d.items); }
  if (d.status) a.status = d.status;
  if (d.quotaError) a.quotaError = d.quotaError;
  if (d.nextResumeAt) a.nextResumeAt = d.nextResumeAt;
  nlmState.aiAuto = a;
  persistState({ aiAuto: a });
  renderAiAutoPanel();
  renderAiExistingPanel();
  const c = a.counts || {};
  if (res && res.success) {
    const msg = "🤖 AI Auto poora: " + (c.checked || 0) + " check, " + (c.renamed || 0) + " rename + " + (c.downloaded || 0) + " download, " + (c.done || 0) + " pehle se done, " + (c.skipped || 0) + " skip, " + (c.failed || 0) + " fail.";
    addLog(msg, "success");
    updateGlobalStatus("✅ " + msg, "success");
    return;
  }
  if (d.status === "quota" || (res && res.quotaExhausted)) {
    const errText = (res && res.error) || d.quotaError || "AI usage limit reached.";
    const next = getPendingList()[0];
    addLog("🛑 AI Auto: limit aayi (" + errText + "). Rename pass ruka — agla batch reset par chalega.", "error");
    if (next) {
      handleLimitHit(next.number, errText, aiAutoRunAuto);
      a.nextResumeAt = nlmState.resumeAtMs || null;
      persistState({ aiAuto: a });
      renderAiAutoPanel();
    } else {
      updateGlobalStatus("🛑 AI Auto: limit aayi, par koi pending prompt nahi bacha.", "error");
    }
    return;
  }
  if (d.status === "timeout") {
    addLog("⌛ AI Auto: 2 ghante wait ke baad bhi generation khatam nahi hui — dobara chalao, wahi batch ka rename pass chalega (dobara bheja nahi jayega).", "error");
    updateGlobalStatus("⌛ AI Auto: wait timeout (2 ghante) — dobara chalane par wahi batch ka rename pass chalega.", "error");
    return;
  }
  if (d.status === "stopped") {
    addLog("⏹ AI Auto rok diya gaya.", "ready");
    updateGlobalStatus("⏹ AI Auto rok diya gaya.", "ready");
    return;
  }
  if (res && res.timedOut) {
    addLog("⌛ AI Auto: NotebookLM se jawab nahi aaya — pass abhi bhi wahan chal raha ho sakta hai. Status poll karo ya dobara chalao.", "error");
    updateGlobalStatus("⌛ AI Auto: jawab nahi aaya (timeout) — progress extension mein save hai.", "error");
    return;
  }
  const msg = "⚠️ AI Auto poora nahi hua: " + ((res && res.error) || "unknown error");
  addLog(msg + " (status: " + (d.status || "?") + ")", "error");
  updateGlobalStatus(msg, "error");
}

// ================= v7.10.1: AI Auto — BANE HUE items (Rocky, 27 Nov 2026) =================
// Pehle se bane hue Video/Audio items ka rename + download — kuch bheja nahi jata, ~30 min wait
// bhi nahi hota. Poori dashboard prompt list se match hota hai. Ek hi prompt ka Audio aur Video
// dono ko wahi title milta hai — ye normal hai. Stop dabane par wahi rukega; dobara chalane par
// content script pichle run ki state se sirf bache hue items karega (rename ho chuke / skip ho
// chuke dobara nahi khulenge).
function renderAiExistingPanel() {
  syncBatchActionButtons();
  const box = document.getElementById("ai-existing-status");
  if (!box) return;
  const cur = nlmState.aiExisting;
  if (!cur) { box.textContent = ""; return; }
  const c = cur.counts || {};
  const labels = { renaming: "🏷️ Bane hue items check kar raha hai…", done: "✅ Poora ho gaya", stopped: "⏹ Roka gaya", quota: "🛑 Limit khatam — pass ruka", "no-prompts": "⚠️ Dashboard mein koi prompt nahi", unknown: "❓ Status nahi mila" };
  box.textContent = (labels[cur.status] || cur.status || "") + " · prompts: " + (c.sent || 0) + " · check: " + (c.checked || 0) + " · rename: " + (c.renamed || 0) + " · download: " + (c.downloaded || 0) + " · pehle se done: " + (c.done || 0) + " · skip: " + (c.skipped || 0) + " · fail: " + (c.failed || 0);
}

function stopAiExistingPolling() {
  aiExistingRunId += 1;
  if (aiExistingPollTimer) { clearTimeout(aiExistingPollTimer); aiExistingPollTimer = null; }
}
function startAiExistingPolling() {
  stopAiExistingPolling();
  const myRunId = aiExistingRunId;
  const tick = async () => {
    if (!aiExistingRunning || myRunId !== aiExistingRunId) return;
    const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_status", focusTab: false }, 15000);
    if (!aiExistingRunning || myRunId !== aiExistingRunId) return;
    const d = res && res.data;
    if (d && d.status && (!d.mode || d.mode === "existing")) {
      const a = nlmState.aiExisting || {};
      if (d.counts) a.counts = d.counts;
      if (Array.isArray(d.items)) { a.items = d.items; syncDownloadedFromAiItems(d.items); }
      a.status = d.status;
      nlmState.aiExisting = a;
      persistState({ aiExisting: a });
      renderAiExistingPanel();
      const isTerminal = ["done", "stopped", "quota", "no-prompts"].indexOf(d.status) >= 0 || d.running === false || d.autoAiRunning === false;
      if (isTerminal) {
        finalizeAiExisting({ success: d.status === "done", quotaExhausted: d.status === "quota", error: d.quotaError || d.error || "", data: d }, "poll");
        return;
      }
    } else if (d && d.running === false && d.autoAiRunning === false) {
      finalizeAiExisting({ success: d.status === "done", quotaExhausted: d.status === "quota", error: d.quotaError || d.error || "", data: d }, "poll");
      return;
    }
    if (!aiExistingRunning || myRunId !== aiExistingRunId) return;
    aiExistingPollTimer = setTimeout(tick, 15000);
  };
  aiExistingPollTimer = setTimeout(tick, 5000);
}

function finalizeAiExisting(res, source) {
  if (aiExistingSettled) return;
  if (source === "command" && res && res.error && /message port closed|channel closed/i.test(res.error)) {
    addLog("⏳ Extension port band hua, lekin NotebookLM mein kaam jaari hai — status poll chal raha hai...", "ready");
    return;
  }
  aiExistingSettled = true;
  aiExistingRunning = false;
  aiExistingStopPending = false;
  stopAiExistingPolling();
  const d = (res && res.data) || {};
  const a = nlmState.aiExisting || {};
  if (d.counts) a.counts = d.counts;
  if (Array.isArray(d.items)) { a.items = d.items; syncDownloadedFromAiItems(d.items); }
  if (d.status) a.status = d.status;
  if (d.quotaError) a.quotaError = d.quotaError;
  nlmState.aiExisting = a;
  persistState({ aiExisting: a });
  renderAiExistingPanel();
  renderAiAutoPanel();
  const c = a.counts || {};
  if (res && res.success) {
    const msg = "🤖 Bane hue items poora: " + (c.checked || 0) + " check, " + (c.renamed || 0) + " rename + " + (c.downloaded || 0) + " download, " + (c.done || 0) + " pehle se done, " + (c.skipped || 0) + " skip, " + (c.failed || 0) + " fail.";
    addLog(msg, "success");
    updateGlobalStatus("✅ " + msg, "success");
    return;
  }
  if (d.status === "quota" || (res && res.quotaExhausted)) {
    addLog("🛑 Bane hue items: limit aayi (" + ((res && res.error) || d.quotaError || "AI usage limit reached.") + ") — pass ruka. Dobara chalane par bache hue items honge.", "error");
    updateGlobalStatus("🛑 Bane hue items: limit aayi — pass ruka.", "error");
    return;
  }
  if (d.status === "stopped") {
    addLog("⏹ Bane hue items wala pass rok diya gaya.", "ready");
    updateGlobalStatus("⏹ Bane hue items wala pass rok diya gaya.", "ready");
    return;
  }
  if (res && res.timedOut) {
    addLog("⌛ Bane hue items: NotebookLM se jawab nahi aaya — pass abhi bhi wahan chal raha ho sakta hai. Dobara chalao, sirf bache hue items honge.", "error");
    updateGlobalStatus("⌛ Bane hue items: jawab nahi aaya (timeout) — progress extension mein save hai.", "error");
    return;
  }
  const msg = "⚠️ Bane hue items poora nahi hua: " + ((res && res.error) || "unknown error");
  addLog(msg + " (status: " + (d.status || "?") + ")", "error");
  updateGlobalStatus(msg, "error");
}

function renderDownloadOnlyPanel() {
  syncBatchActionButtons();
  const box = document.getElementById("download-only-status");
  if (!box) return;
  const cur = nlmState.downloadOnly;
  if (!cur) { box.textContent = ""; return; }
  const c = cur.counts || {};
  const labels = {
    downloading: "⬇️ Sirf Sab Download chal raha hai…",
    done: "✅ Sirf Sab Download poora ho gaya",
    stopped: "⏹ Sirf Sab Download roka gaya",
    interrupted: "⚠️ Sirf Sab Download beech mein ruka",
    error: "⚠️ Sirf Sab Download mein error aaya",
    unknown: "❓ Status nahi mila"
  };
  box.textContent = (labels[cur.status] || cur.status || "") + " · kul: " + (c.total || 0) + " · check: " + (c.checked || 0) + " · download: " + (c.downloaded || 0) + " · fail: " + (c.failed || 0);
}

function stopDownloadOnlyPolling() {
  downloadOnlyRunId += 1;
  if (downloadOnlyPollTimer) { clearTimeout(downloadOnlyPollTimer); downloadOnlyPollTimer = null; }
}

function startDownloadOnlyPolling() {
  stopDownloadOnlyPolling();
  const myRunId = downloadOnlyRunId;
  const tick = async () => {
    if (!downloadOnlyRunning || myRunId !== downloadOnlyRunId) return;
    const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_status", focusTab: false }, 15000);
    if (!downloadOnlyRunning || myRunId !== downloadOnlyRunId) return;
    const d = res && res.data;
    if (d && d.status && d.mode === "download_only") {
      const dl = nlmState.downloadOnly || {};
      if (d.counts) dl.counts = d.counts;
      if (Array.isArray(d.items)) dl.items = d.items;
      dl.status = d.status;
      nlmState.downloadOnly = dl;
      persistState({ downloadOnly: dl });
      renderDownloadOnlyPanel();
      const isTerminal = ["done", "stopped", "error", "interrupted"].indexOf(d.status) >= 0 || (d.running === false && d.autoAiRunning === false);
      if (isTerminal) {
        finalizeDownloadOnly({ success: d.status === "done", error: d.error || "", data: d }, "poll");
        return;
      }
    } else if (d && d.running === false && d.autoAiRunning === false) {
      finalizeDownloadOnly({ success: d.status === "done", error: d.error || "", data: d }, "poll");
      return;
    }
    if (!downloadOnlyRunning || myRunId !== downloadOnlyRunId) return;
    downloadOnlyPollTimer = setTimeout(tick, 5000);
  };
  downloadOnlyPollTimer = setTimeout(tick, 3000);
}

function finalizeDownloadOnly(res, source) {
  if (downloadOnlySettled) return;
  if (source === "command" && res && res.error && /message port closed|channel closed/i.test(res.error)) {
    addLog("⏳ Extension port band hua, lekin NotebookLM mein download jaari hai — status poll chal raha hai...", "ready");
    return;
  }
  downloadOnlySettled = true;
  downloadOnlyRunning = false;
  downloadOnlyStopPending = false;
  stopDownloadOnlyPolling();
  const d = (res && res.data) || {};
  const dl = nlmState.downloadOnly || {};
  if (d.counts) dl.counts = d.counts;
  if (Array.isArray(d.items)) dl.items = d.items;
  if (d.status) dl.status = d.status;
  nlmState.downloadOnly = dl;
  persistState({ downloadOnly: dl });
  renderDownloadOnlyPanel();
  renderAiAutoPanel();
  const c = dl.counts || {};
  if (res && res.success) {
    const msg = "⬇️ Sirf Sab Download poora: " + (c.downloaded || 0) + "/" + (c.total || 0) + " download, " + (c.failed || 0) + " fail.";
    addLog(msg, "success");
    updateGlobalStatus("✅ " + msg, "success");
    return;
  }
  if (d.status === "stopped") {
    addLog("⏹ Sirf Sab Download rok diya gaya.", "ready");
    updateGlobalStatus("⏹ Sirf Sab Download rok diya gaya.", "ready");
    return;
  }
  const msg = "⚠️ Sirf Sab Download poora nahi hua: " + ((res && res.error) || "unknown error");
  addLog(msg + " (status: " + (d.status || "?") + ")", "error");
  updateGlobalStatus(msg, "error");
}

window.startDownloadOnlyAllFlow = async function () {
  if (aiAutoRunning || aiExistingRunning || downloadOnlyRunning || batchRunning) {
    updateGlobalStatus("⏳ Pehle se ek kaam chal raha hai — khatam hone do ya Stop dabao.", "ready");
    return;
  }
  const ok = confirm("⬇️ Studio ke saare bane hue items SIRF download karein?\n\n• Na rename hoga, na prompt match hoga, na kuch generate hoga.\n• NotebookLM Studio mein jitne bhi items bane hue hain, sab ek-ek karke download honge.\n• Stop dabane par beech mein ruk jayega.");
  if (!ok) return;
  nlmState.downloadOnly = {
    enabled: true,
    mode: "download_only",
    status: "downloading",
    counts: { total: 0, checked: 0, downloaded: 0, skipped: 0, failed: 0 },
    items: [],
    startedAt: Date.now()
  };
  downloadOnlyRunning = true;
  downloadOnlySettled = false;
  downloadOnlyStopPending = false;
  persistState({ downloadOnly: nlmState.downloadOnly });
  renderDownloadOnlyPanel();
  renderAiAutoPanel();
  updateGlobalStatus("⬇️ Sirf Sab Download chal raha hai...", "ready");
  addLog("⬇️ Sirf Sab Download shuru: Studio ke saare items download ho rahe hain...", "ready");
  startDownloadOnlyPolling();
  flushDownloadFolderSync();
  const res = await sendToBridge({ type: "NLM_COMMAND", mode: "download_only_all", downloadFolder: getDownloadFolderName(), focusTab: true }, COMMAND_TIMEOUT_MS);
  const okStart = !!(res && (res.success || res.ok));
  if (!okStart) {
    finalizeDownloadOnly(res, "command");
  } else if (!res.started && !res.running && res.data && ["done", "stopped", "error"].indexOf(res.data.status) >= 0) {
    finalizeDownloadOnly(res, "command");
  }
};

async function resumeDownloadOnlyAfterReload() {
  const dl = nlmState.downloadOnly;
  if (!dl || dl.status !== "downloading") return;
  addLog("♻️ Dashboard reload hua — Sirf Sab Download ka status dobara check kar rahe hain...", "ready");
  const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_status", focusTab: false }, 15000);
  const d = res && res.data;
  if (d && d.status && d.mode === "download_only") {
    if (d.counts) dl.counts = d.counts;
    if (Array.isArray(d.items)) dl.items = d.items;
    const stillRunning = !!(d.running !== false && d.autoAiRunning !== false && (d.status === "downloading" || d.autoAiRunning === true));
    if (stillRunning) {
      dl.status = d.status;
      persistState({ downloadOnly: dl });
      renderDownloadOnlyPanel();
      renderAiAutoPanel();
      downloadOnlyRunning = true;
      downloadOnlySettled = false;
      downloadOnlyStopPending = false;
      startDownloadOnlyPolling();
    } else {
      dl.enabled = false;
      dl.status = (d.status === "downloading") ? "stopped" : d.status;
      downloadOnlyRunning = false;
      downloadOnlySettled = true;
      downloadOnlyStopPending = false;
      stopDownloadOnlyPolling();
      persistState({ downloadOnly: dl });
      renderDownloadOnlyPanel();
      renderAiAutoPanel();
      addLog("⬇️ Sirf Sab Download ka aakhri status: " + dl.status + ".", "ready");
    }
  } else {
    dl.enabled = false;
    dl.status = "unknown";
    downloadOnlyRunning = false;
    downloadOnlySettled = true;
    stopDownloadOnlyPolling();
    persistState({ downloadOnly: dl });
    renderDownloadOnlyPanel();
    renderAiAutoPanel();
  }
}

window.startAiExistingFlow = async function () {
  if (aiAutoRunning || aiExistingRunning || downloadOnlyRunning || recheckRunning || batchRunning) { updateGlobalStatus("⏳ Pehle se ek batch / AI Auto chal raha hai — khatam hone do ya Stop dabao.", "ready"); return; }
  const items = allShorts.filter((s) => s && s.prompt && String(s.prompt).trim()).map(buildPromptPayloadItem);
  if (!items.length) {
    alert("⚠️ Dashboard mein koi prompt nahi hai.\n\nPehle prompts paste karo, phir dobara chalao.");
    return;
  }
  const ok = confirm("🤖 Bane hue items ka rename + download karein?\n\n• Kuch bheja NAHI jayega, aur ~30 min wait bhi NAHI hoga — NotebookLM mein pehle se bane hue Video/Audio items hi check honge.\n• Har item ka prompt padh ke dashboard ke " + items.length + " prompts se milayega — mila to sahi title + download, nahi mila to skip.\n• Ek hi prompt se bana Audio aur Video dono ko wahi title mil sakta hai — ye normal hai.\n• Stop dabane par wahi rukega, aur dobara chalane par sirf bache hue items honge.");
  if (!ok) return;
  nlmState.aiExisting = {
    enabled: true, mode: "existing", status: "renaming",
    counts: { sent: items.length, checked: 0, renamed: 0, downloaded: 0, done: 0, skipped: 0, failed: 0 },
    items: [], startedAt: Date.now()
  };
  aiExistingRunning = true; aiExistingSettled = false; aiExistingStopPending = false;
  persistState({ aiExisting: nlmState.aiExisting });
  renderAiExistingPanel();
  renderAiAutoPanel();
  updateGlobalStatus("🤖 Bane hue items ka rename + download chal raha hai...", "ready");
  addLog("🤖 Bane hue items: " + items.length + " prompts se match kar rahe hain — kuch bheja nahi jayega.", "ready");
  startAiExistingPolling();
  flushDownloadFolderSync();
  const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_existing", prompts: items, download: true, downloadFolder: getDownloadFolderName(), focusTab: true }, COMMAND_TIMEOUT_MS);
  const okStart = !!(res && (res.success || res.ok));
  if (!okStart) {
    finalizeAiExisting(res, "command");
  } else if (!res.started && !res.running && res.data && ["done", "stopped", "quota", "no-prompts"].indexOf(res.data.status) >= 0) {
    finalizeAiExisting(res, "command");
  }
};

// Dashboard reload hua jab bane hue items wala pass chal raha tha: content script se status
// dobara lo, chal raha ho to polling wapas shuru karo (dobara shuru mat karo).
async function resumeAiExistingAfterReload() {
  const a = nlmState.aiExisting;
  if (!a || a.status !== "renaming") return;
  addLog("♻️ Dashboard reload hua — bane hue items wale pass ka status dobara check kar rahe hain...", "ready");
  const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_status", focusTab: false }, 15000);
  const d = res && res.data;
  if (d && d.status && (!d.mode || d.mode === "existing")) {
    if (d.counts) a.counts = d.counts;
    if (Array.isArray(d.items)) { a.items = d.items; syncDownloadedFromAiItems(d.items); }
    const stillRunning = !!(d.running !== false && d.autoAiRunning !== false && (d.status === "renaming" || d.autoAiRunning === true));
    if (stillRunning) {
      a.status = d.status;
      persistState({ aiExisting: a });
      renderAiExistingPanel();
      renderAiAutoPanel();
      aiExistingRunning = true; aiExistingSettled = false; aiExistingStopPending = false;
      startAiExistingPolling();
    } else {
      a.enabled = false;
      a.status = (d.status === "renaming") ? "stopped" : d.status;
      aiExistingRunning = false; aiExistingSettled = true; aiExistingStopPending = false;
      stopAiExistingPolling();
      persistState({ aiExisting: a });
      renderAiExistingPanel();
      renderAiAutoPanel();
      addLog("🤖 Bane hue items ka aakhri status: " + a.status + ".", "ready");
    }
  } else {
    a.enabled = false;
    a.status = "unknown";
    aiExistingRunning = false; aiExistingSettled = true; aiExistingStopPending = false;
    stopAiExistingPolling();
    persistState({ aiExisting: a });
    renderAiExistingPanel();
    renderAiAutoPanel();
    addLog("⚠️ Bane hue items ka status NotebookLM se nahi mila (browser/extension band hua hoga) — dubara chala sakte hain.", "error");
  }
}

// ================= Re-check Existing Items (Title Verification & Fix) =================
function getRecheckSelectedTypes() {
  const checked = document.querySelector('input[name="recheck-type"]:checked');
  const val = checked ? checked.value : "both";
  if (val === "audio") return ["audio"];
  if (val === "video") return ["video"];
  return ["audio", "video"];
}

function getRecheckTypeLabel(filterTypes) {
  if (!Array.isArray(filterTypes) || filterTypes.length === 2) return "Both (Audio + Shorts)";
  return filterTypes[0] === "audio" ? "Audio (Episode) only" : "Shorts (Video) only";
}

function renderRecheckPanel() {
  syncBatchActionButtons();
  const box = document.getElementById("recheck-status");
  const grid = document.getElementById("recheck-results-grid");
  const cur = nlmState.recheck;
  if (!cur) {
    if (box) box.textContent = "";
    if (grid) grid.style.display = "none";
    return;
  }
  const c = cur.counts || {};
  const labels = {
    renaming: "🔍 Re-check chal raha hai…",
    done: "✅ Re-check poora ho gaya",
    stopped: "⏹ Re-check roka gaya",
    quota: "🛑 Limit khatam — Re-check ruka",
    "no-prompts": "⚠️ Dashboard mein koi matching prompt nahi",
    unknown: "❓ Status nahi mila"
  };
  const typeLbl = getRecheckTypeLabel(cur.filterTypes);
  const dlLbl = cur.download ? "Rename + Download" : "Sirf Rename";
  if (box) {
    box.textContent = (labels[cur.status] || cur.status || "") + " · " + typeLbl + " · " + dlLbl + " · prompts: " + (c.sent || 0);
  }
  if (grid) {
    grid.style.display = "flex";
    const setStat = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val || 0); };
    setStat("recheck-stat-checked", c.checked);
    setStat("recheck-stat-renamed", c.renamed);
    setStat("recheck-stat-done", c.done);
    setStat("recheck-stat-downloaded", c.downloaded);
    setStat("recheck-stat-skipped", c.skipped);
    setStat("recheck-stat-failed", c.failed);
  }
}

function stopRecheckPolling() {
  recheckRunId += 1;
  if (recheckPollTimer) { clearTimeout(recheckPollTimer); recheckPollTimer = null; }
}

function startRecheckPolling() {
  stopRecheckPolling();
  const myRunId = recheckRunId;
  const tick = async () => {
    if (!recheckRunning || myRunId !== recheckRunId) return;
    const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_status", focusTab: false }, 15000);
    if (!recheckRunning || myRunId !== recheckRunId) return;
    const d = res && res.data;
    if (d && d.status && (!d.mode || d.mode === "recheck_existing")) {
      const rc = nlmState.recheck || {};
      if (d.counts) rc.counts = d.counts;
      if (Array.isArray(d.items)) { rc.items = d.items; syncDownloadedFromAiItems(d.items); }
      rc.status = d.status;
      nlmState.recheck = rc;
      persistState({ recheck: rc });
      renderRecheckPanel();
      const isTerminal = ["done", "stopped", "quota", "no-prompts"].indexOf(d.status) >= 0 || (d.running === false && d.autoAiRunning === false);
      if (isTerminal) {
        finalizeRecheck({ success: d.status === "done", quotaExhausted: d.status === "quota", error: d.quotaError || d.error || "", data: d }, "poll");
        return;
      }
    } else if (d && d.running === false && d.autoAiRunning === false) {
      finalizeRecheck({ success: d.status === "done", quotaExhausted: d.status === "quota", error: d.quotaError || d.error || "", data: d }, "poll");
      return;
    }
    if (!recheckRunning || myRunId !== recheckRunId) return;
    recheckPollTimer = setTimeout(tick, 10000);
  };
  recheckPollTimer = setTimeout(tick, 4000);
}

function finalizeRecheck(res, source) {
  if (recheckSettled) return;
  if (source === "command" && res && res.error && /message port closed|channel closed/i.test(res.error)) {
    addLog("⏳ Extension port band hua, lekin NotebookLM mein Re-check jaari hai — status poll chal raha hai...", "ready");
    return;
  }
  recheckSettled = true;
  recheckRunning = false;
  recheckStopPending = false;
  stopRecheckPolling();
  const d = (res && res.data) || {};
  const rc = nlmState.recheck || {};
  if (d.counts) rc.counts = d.counts;
  if (Array.isArray(d.items)) { rc.items = d.items; syncDownloadedFromAiItems(d.items); }
  if (d.status) rc.status = d.status;
  if (d.quotaError) rc.quotaError = d.quotaError;
  nlmState.recheck = rc;
  persistState({ recheck: rc });
  renderRecheckPanel();
  renderAiAutoPanel();
  const c = rc.counts || {};
  if (res && res.success) {
    const msg = "🔍 Re-check poora: " + (c.checked || 0) + " check, " + (c.renamed || 0) + " fixed/renamed, " + (c.done || 0) + " already ok, " + (c.downloaded || 0) + " download, " + (c.skipped || 0) + " skip, " + (c.failed || 0) + " fail.";
    addLog(msg, "success");
    updateGlobalStatus("✅ " + msg, "success");
    return;
  }
  if (d.status === "quota" || (res && res.quotaExhausted)) {
    addLog("🛑 Re-check: limit aayi (" + ((res && res.error) || d.quotaError || "AI usage limit reached.") + ") — pass ruka.", "error");
    updateGlobalStatus("🛑 Re-check: limit aayi — pass ruka.", "error");
    return;
  }
  if (d.status === "stopped") {
    addLog("⏹ Re-check rok diya gaya.", "ready");
    updateGlobalStatus("⏹ Re-check rok diya gaya.", "ready");
    return;
  }
  if (res && res.timedOut) {
    addLog("⌛ Re-check: NotebookLM se jawab nahi aaya (timeout) — progress extension mein save hai.", "error");
    updateGlobalStatus("⌛ Re-check: jawab nahi aaya (timeout).", "error");
    return;
  }
  const msg = "⚠️ Re-check poora nahi hua: " + ((res && res.error) || "unknown error");
  addLog(msg + " (status: " + (d.status || "?") + ")", "error");
  updateGlobalStatus(msg, "error");
}

window.startRecheckFlow = async function () {
  if (aiAutoRunning || aiExistingRunning || downloadOnlyRunning || recheckRunning || batchRunning) {
    updateGlobalStatus("⏳ Pehle se ek batch / command chal raha hai — khatam hone do ya Stop dabao.", "ready");
    return;
  }
  const items = allShorts.filter((s) => s && s.prompt && String(s.prompt).trim()).map(buildPromptPayloadItem);
  if (!items.length) {
    alert("⚠️ Dashboard mein koi prompt nahi hai.\n\nPehle prompts paste karo, phir Re-check chalao.");
    return;
  }
  const filterTypes = getRecheckSelectedTypes();
  const download = !!document.getElementById("opt-recheck-download")?.checked;
  const typeLbl = getRecheckTypeLabel(filterTypes);
  const modeLbl = download ? "Rename + Download" : "Sirf Rename (bina download)";
  const ok = confirm(
    `🔍 Re-check & Fix Titles chalayein?\n\n` +
    `• Type: ${typeLbl}\n` +
    `• Action: ${modeLbl}\n` +
    `• Prompts: ${items.length}\n\n` +
    `Ye pehle se Shorts-N / Episode-N naam wale items ko bhi dubara khol kar unka prompt check karega, aur agar galat title mila (jaise 48 par 49) to sahi title se rename${download ? " + download" : ""} karega.`
  );
  if (!ok) return;
  nlmState.recheck = {
    enabled: true,
    mode: "recheck_existing",
    filterTypes,
    download,
    status: "renaming",
    counts: { sent: items.length, checked: 0, renamed: 0, downloaded: 0, done: 0, skipped: 0, failed: 0 },
    items: [],
    startedAt: Date.now()
  };
  recheckRunning = true;
  recheckSettled = false;
  recheckStopPending = false;
  persistState({ recheck: nlmState.recheck });
  renderRecheckPanel();
  renderAiAutoPanel();
  updateGlobalStatus(`🔍 Re-check chal raha hai (${typeLbl} · ${modeLbl})...`, "ready");
  addLog(`🔍 Re-check shuru (${typeLbl} · ${modeLbl}) — ${items.length} prompts se verify ho raha hai.`, "ready");
  startRecheckPolling();
  if (download) flushDownloadFolderSync();
  const res = await sendToBridge({
    type: "NLM_COMMAND",
    mode: "recheck_existing",
    prompts: items,
    filterTypes,
    download,
    downloadFolder: getDownloadFolderName(),
    focusTab: true
  }, COMMAND_TIMEOUT_MS);
  const okStart = !!(res && (res.success || res.ok));
  if (!okStart) {
    finalizeRecheck(res, "command");
  } else if (!res.started && !res.running && res.data && ["done", "stopped", "quota", "no-prompts"].indexOf(res.data.status) >= 0) {
    finalizeRecheck(res, "command");
  }
};

async function resumeRecheckAfterReload() {
  const rc = nlmState.recheck;
  if (!rc || rc.status !== "renaming") return;
  addLog("♻️ Dashboard reload hua — Re-check ka status dobara check kar rahe hain...", "ready");
  const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_status", focusTab: false }, 15000);
  const d = res && res.data;
  if (d && d.status && (!d.mode || d.mode === "recheck_existing")) {
    if (d.counts) rc.counts = d.counts;
    if (Array.isArray(d.items)) { rc.items = d.items; syncDownloadedFromAiItems(d.items); }
    const stillRunning = !!(d.running !== false && d.autoAiRunning !== false && (d.status === "renaming" || d.autoAiRunning === true));
    if (stillRunning) {
      rc.status = d.status;
      persistState({ recheck: rc });
      renderRecheckPanel();
      renderAiAutoPanel();
      recheckRunning = true;
      recheckSettled = false;
      recheckStopPending = false;
      startRecheckPolling();
    } else {
      rc.enabled = false;
      rc.status = (d.status === "renaming") ? "stopped" : d.status;
      recheckRunning = false;
      recheckSettled = true;
      recheckStopPending = false;
      stopRecheckPolling();
      persistState({ recheck: rc });
      renderRecheckPanel();
      renderAiAutoPanel();
      addLog("🔍 Re-check ka aakhri status: " + rc.status + ".", "ready");
    }
  } else {
    rc.enabled = false;
    rc.status = "unknown";
    recheckRunning = false;
    recheckSettled = true;
    recheckStopPending = false;
    stopRecheckPolling();
    persistState({ recheck: rc });
    renderRecheckPanel();
    renderAiAutoPanel();
    addLog("⚠️ Re-check ka status NotebookLM se nahi mila — dubara chala sakte hain.", "error");
  }
}

window.startAiAutoFlow = async function (opts) {
  const auto = !!(opts && opts.auto === true);
  if (aiAutoRunning || aiExistingRunning || downloadOnlyRunning || recheckRunning || batchRunning) { if (!auto) updateGlobalStatus("⏳ Pehle se ek batch / AI Auto chal raha hai — khatam hone do ya Stop dabao.", "ready"); return; }
  clearAutoResumeTimer();
  aiAutoStopPending = false;
  // Pichla rename pass timeout/rok diya gaya tha? To wahi batch ka pass dobara chalao, dobara bhejo mat.
  const prev = nlmState.aiAuto;
  const retryPass = prev && prev.enabled && (prev.status === "timeout" || prev.status === "stopped") && Array.isArray(prev.sentNumbers) && prev.sentNumbers.length > 0;
  if (retryPass) {
    const items = prev.sentNumbers.map((n) => allShorts.find((s) => s.number === n)).filter(Boolean).map(buildPromptPayloadItem);
    if (!items.length) { updateGlobalStatus("⚠️ Pichle batch ke prompts dashboard mein nahi mile — naya batch bhejo.", "error"); return; }
    addLog("↻ Pichla batch (P" + prev.batchStart + "–P" + prev.batchEnd + ") dobara rename pass chala rahe hain — dobara bheja nahi jayega.", "ready");
    aiAutoRunning = true; aiAutoSettled = false; aiAutoRunAuto = auto;
    prev.status = "waiting";
    persistState({ aiAuto: prev });
    renderAiAutoPanel();
    startAiAutoPolling();
    flushDownloadFolderSync();
    const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai", prompts: items, batchStart: prev.batchStart, batchEnd: prev.batchEnd, sentNumbers: prev.sentNumbers.slice(), download: true, downloadFolder: getDownloadFolderName(), focusTab: true }, COMMAND_TIMEOUT_MS);
    const okStart = !!(res && (res.success || res.ok));
    if (!okStart) {
      finalizeAiAuto(res, "command");
    } else if (!res.started && !res.running && res.data && ["done", "stopped", "quota", "timeout", "no-send"].indexOf(res.data.status) >= 0) {
      finalizeAiAuto(res, "command");
    }
    return;
  }
  const pendingBefore = getPendingList();
  if (!pendingBefore.length) {
    if (!auto) alert("🎉 Saare prompts pehle se completed hain!\n\nNaye prompts daalein ya 'Reset Ticks' dabakar dobara shuru karein.");
    persistState({ status: "done", resumeFromPoint: null });
    renderResumeBanner();
    return;
  }
  // Agla batch apne aap chale, isliye auto-resume is run ke liye ON karo (Rocky band kar sakta hai).
  if (!nlmState.settings.autoResume) {
    nlmState.settings.autoResume = true;
    const chk = document.getElementById("opt-auto-resume"); if (chk) chk.checked = true;
    addLog("🤖 AI Auto ke liye auto-resume ON kiya — limit reset par agla batch apne aap chalega.", "ready");
  }
  const sentNumbers = [];
  nlmState.aiAuto = {
    enabled: true, batchStart: pendingBefore[0].number, batchEnd: null,
    sentNumbers: [], sentAt: Date.now(), status: "sending",
    counts: { sent: 0, checked: 0, renamed: 0, downloaded: 0, done: 0, skipped: 0, failed: 0 },
    items: [], nextResumeAt: null, quotaError: ""
  };
  aiAutoRunning = true; aiAutoSettled = false; aiAutoRunAuto = auto;
  persistState({ aiAuto: nlmState.aiAuto, settings: nlmState.settings });
  renderAiAutoPanel();
  renderAiExistingPanel();
  updateGlobalStatus("🤖 AI Auto: batch bhej rahe hain...", "ready");
  await startAutoBatch({ auto: auto, suppressAlerts: true, onOutputSent: (num) => { if (sentNumbers.indexOf(num) < 0) sentNumbers.push(num); } });
  if (aiAutoStopPending) {
    aiAutoStopPending = false;
    nlmState.aiAuto.status = "stopped";
    persistState({ aiAuto: nlmState.aiAuto });
    renderAiAutoPanel();
    aiAutoRunning = false;
    updateGlobalStatus("⏹ AI Auto rok diya gaya (bhejte waqt).", "ready");
    addLog("⏹ AI Auto rok diya gaya — rename pass nahi chala.", "ready");
    return;
  }
  if (!sentNumbers.length) {
    nlmState.aiAuto.status = "no-send";
    persistState({ aiAuto: nlmState.aiAuto });
    renderAiAutoPanel();
    aiAutoRunning = false;
    updateGlobalStatus("🤖 AI Auto: is batch mein kuch bheja nahi gaya (pehle se limit thi ya sab done) — rename pass skip.", "error");
    addLog("🤖 AI Auto: kuch bheja nahi gaya — rename pass nahi chala.", "error");
    return;
  }
  sentNumbers.sort((a, b) => a - b);
  const sentItems = sentNumbers.map((n) => allShorts.find((s) => s.number === n)).filter(Boolean).map(buildPromptPayloadItem);
  nlmState.aiAuto.sentNumbers = sentNumbers.slice();
  nlmState.aiAuto.batchEnd = sentNumbers[sentNumbers.length - 1];
  nlmState.aiAuto.status = "waiting";
  nlmState.aiAuto.counts.sent = sentNumbers.length;
  persistState({ aiAuto: nlmState.aiAuto });
  renderAiAutoPanel();
  addLog("⏳ Batch bheja ja chuka (P" + nlmState.aiAuto.batchStart + "–P" + nlmState.aiAuto.batchEnd + ") — ab ~30 min wait + auto rename/download shuru...", "ready");
  startAiAutoPolling();
  flushDownloadFolderSync();
  const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai", prompts: sentItems, batchStart: nlmState.aiAuto.batchStart, batchEnd: nlmState.aiAuto.batchEnd, sentNumbers: sentNumbers.slice(), download: true, downloadFolder: getDownloadFolderName(), focusTab: true }, COMMAND_TIMEOUT_MS);
  const okStart = !!(res && (res.success || res.ok));
  if (!okStart) {
    finalizeAiAuto(res, "command");
  } else if (!res.started && !res.running && res.data && ["done", "stopped", "quota", "timeout", "no-send"].indexOf(res.data.status) >= 0) {
    finalizeAiAuto(res, "command");
  }
};

window.stopAiAutoFlow = async function () {
  const rc = nlmState.recheck;
  if (recheckRunning || (rc && rc.status === "renaming")) {
    if (recheckStopPending || !recheckRunning) {
      recheckStopPending = false;
      recheckSettled = false;
      finalizeRecheck({ success: false, data: { status: "stopped", counts: rc?.counts } }, "force-stop");
      return;
    }
    recheckStopPending = true;
    if (rc) { rc.enabled = false; persistState({ recheck: rc }); }
    addLog("⏹ Re-check rokne ka signal bheja — chal raha item khatam hote hi ruk jayega.", "ready");
    updateGlobalStatus("⏹ Re-check rok rahe hain...", "ready");
    renderRecheckPanel();
    const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_stop", focusTab: false }, 10000).catch((e) => ({ success: false, error: e?.message || "stop failed" }));
    const d = (res && res.data) || res || {};
    const notRunning = !res || !(res.success || res.ok) || (d.running === false && d.autoAiRunning !== true);
    if (notRunning && !recheckSettled) {
      recheckStopPending = false;
      finalizeRecheck({ success: false, data: { status: "stopped", counts: d.counts || rc?.counts } }, "stop");
    }
    return;
  }
  const dl = nlmState.downloadOnly;
  if (downloadOnlyRunning || (dl && dl.status === "downloading")) {
    if (downloadOnlyStopPending || !downloadOnlyRunning) {
      downloadOnlyStopPending = false;
      downloadOnlySettled = false;
      finalizeDownloadOnly({ success: false, data: { status: "stopped", counts: dl?.counts } }, "force-stop");
      return;
    }
    downloadOnlyStopPending = true;
    if (dl) { dl.enabled = false; persistState({ downloadOnly: dl }); }
    addLog("⏹ Sirf Sab Download rokne ka signal bheja — chal raha download khatam hote hi ruk jayega.", "ready");
    updateGlobalStatus("⏹ Sirf Sab Download rok rahe hain...", "ready");
    renderDownloadOnlyPanel();
    const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_stop", focusTab: false }, 10000).catch((e) => ({ success: false, error: e?.message || "stop failed" }));
    const d = (res && res.data) || res || {};
    const notRunning = !res || !(res.success || res.ok) || (d.running === false && d.autoAiRunning !== true);
    if (notRunning && !downloadOnlySettled) {
      downloadOnlyStopPending = false;
      finalizeDownloadOnly({ success: false, data: { status: "stopped", counts: d.counts || dl?.counts } }, "stop");
    }
    return;
  }
  // v7.10.1: bane hue items wala pass chal raha ho to usi ko roko (shared auto_ai_stop signal).
  const ex = nlmState.aiExisting;
  if (aiExistingRunning || (ex && ex.status === "renaming")) {
    if (aiExistingStopPending || !aiExistingRunning) {
      aiExistingStopPending = false;
      aiExistingSettled = false;
      finalizeAiExisting({ success: false, data: { status: "stopped", counts: ex?.counts } }, "force-stop");
      return;
    }
    aiExistingStopPending = true;
    if (ex) { ex.enabled = false; persistState({ aiExisting: ex }); }
    addLog("⏹ Bane hue items wala pass rokne ka signal bheja — chal raha item khatam hote hi ruk jayega.", "ready");
    updateGlobalStatus("⏹ Bane hue items wala pass rok rahe hain...", "ready");
    renderAiExistingPanel();
    const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_stop", focusTab: false }, 10000).catch((e) => ({ success: false, error: e?.message || "stop failed" }));
    const d = (res && res.data) || res || {};
    const notRunning = !res || !(res.success || res.ok) || (d.running === false && d.autoAiRunning !== true);
    if (notRunning && !aiExistingSettled) {
      aiExistingStopPending = false;
      finalizeAiExisting({ success: false, data: { status: "stopped", counts: d.counts || ex?.counts } }, "stop");
    }
    return;
  }
  const a = nlmState.aiAuto;
  if (!aiAutoRunning && !(a && ["waiting", "renaming", "sending"].indexOf(a.status) >= 0)) {
    updateGlobalStatus("AI Auto abhi chal nahi raha.", "ready");
    return;
  }
  if ((aiAutoStopPending && !batchRunning) || (!aiAutoRunning && a && ["waiting", "renaming", "sending"].indexOf(a.status) >= 0)) {
    aiAutoStopPending = false;
    aiAutoSettled = false;
    finalizeAiAuto({ success: false, data: { status: "stopped", counts: a?.counts } }, "force-stop");
    return;
  }
  aiAutoStopPending = true;   // bhejte waqt Stop: pass shuru hi mat karo
  if (batchRunning) stopAutoBatch();
  if (a) { a.enabled = false; persistState({ aiAuto: a }); }
  addLog("⏹ AI Auto rokne ka signal bheja — chal raha pass agle checkpoint par ruk jayega.", "ready");
  updateGlobalStatus("⏹ AI Auto rok rahe hain...", "ready");
  renderAiAutoPanel();
  const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_stop", focusTab: false }, 10000).catch((e) => ({ success: false, error: e?.message || "stop failed" }));
  const d = (res && res.data) || res || {};
  const notRunning = !res || !(res.success || res.ok) || (d.running === false && d.autoAiRunning !== true);
  if (!batchRunning && notRunning && !aiAutoSettled) {
    aiAutoStopPending = false;
    finalizeAiAuto({ success: false, data: { status: "stopped", counts: d.counts || a?.counts } }, "stop");
  }
};

// Dashboard reload hua jab AI Auto chal raha tha: content script se status dobara lo,
// chal raha ho to polling wapas shuru karo (dobara bhejo mat).
async function resumeAiAutoAfterReload() {
  const a = nlmState.aiAuto;
  if (!a || (a.status !== "waiting" && a.status !== "renaming" && a.status !== "sending")) return;
  addLog("♻️ Dashboard reload hua — AI Auto ka status dobara check kar rahe hain...", "ready");
  const res = await sendToBridge({ type: "NLM_COMMAND", mode: "auto_ai_status", focusTab: false }, 15000);
  const d = res && res.data;
  if (d && d.status) {
    if (d.counts) a.counts = d.counts;
    if (Array.isArray(d.items)) { a.items = d.items; syncDownloadedFromAiItems(d.items); }
    const stillRunning = !!(d.running !== false && d.autoAiRunning !== false && (d.status === "waiting" || d.status === "renaming" || d.autoAiRunning === true));
    if (stillRunning) {
      a.status = d.status;
      persistState({ aiAuto: a });
      renderAiAutoPanel();
      renderAiExistingPanel();
      aiAutoRunning = true; aiAutoSettled = false; aiAutoRunAuto = false; aiAutoStopPending = false;
      startAiAutoPolling();
    } else {
      a.enabled = false;
      a.status = (d.status === "waiting" || d.status === "renaming" || d.status === "sending") ? "stopped" : d.status;
      aiAutoRunning = false; aiAutoSettled = true; aiAutoStopPending = false;
      stopAiAutoPolling();
      persistState({ aiAuto: a });
      renderAiAutoPanel();
      renderAiExistingPanel();
      addLog("🤖 AI Auto ka aakhri status: " + a.status + ".", "ready");
    }
  } else {
    a.enabled = false;
    a.status = "unknown";
    aiAutoRunning = false; aiAutoSettled = true; aiAutoStopPending = false;
    stopAiAutoPolling();
    persistState({ aiAuto: a });
    renderAiAutoPanel();
    renderAiExistingPanel();
    addLog("⚠️ AI Auto ka status NotebookLM se nahi mila (browser/extension band hua hoga) — dubara chala sakte hain.", "error");
  }
}
function setupAutoBatchControls() {
  document.getElementById("btn-start-batch")?.addEventListener("click", () => {
    const autoRd = !!(document.getElementById("opt-auto-rename-download")?.checked || (nlmState.settings && nlmState.settings.autoRenameDownload));
    if (autoRd) startAiAutoFlow();
    else startAutoBatch();
  });
  document.getElementById("btn-stop-batch")?.addEventListener("click", () => {
    const a = nlmState.aiAuto;
    const ex = nlmState.aiExisting;
    if (aiAutoRunning || aiExistingRunning || (a && ["waiting", "renaming", "sending"].indexOf(a.status) >= 0) || (ex && ex.status === "renaming")) {
      window.stopAiAutoFlow();
    } else if (batchRunning) {
      stopAutoBatch();
    }
  });
  document.getElementById("preset-select")?.addEventListener("change", (e) => { if (e.target.value) applyOutputPreset(e.target.value); e.target.value = ""; });
  document.getElementById("btn-download-log")?.addEventListener("click", downloadRunLog);
}

function updateBatchUI(isRunning, label = "") {
  const badge = document.getElementById("batch-status-badge");
  const badgeLabel = document.getElementById("batch-status-label");
  const startText = document.getElementById("btn-batch-start-text");

  if (isRunning) {
    if (badge) badge.className = "batch-status-badge running";
    if (badgeLabel) badgeLabel.textContent = label || "Running...";
    if (startText) startText.textContent = "Auto-Batch in Progress...";
    const fold = document.getElementById("fold-batch-details");
    if (fold && !fold.open) fold.open = true;
  } else {
    if (badge) badge.className = "batch-status-badge idle";
    if (badgeLabel) badgeLabel.textContent = "Ready";
    updateBatchStartLabel();
  }
  syncBatchActionButtons();
}

const COMMAND_TIMEOUT_MS = 120000;
const MAX_ATTEMPTS_PER_PROMPT = 3;
const FINISH_WAIT_MAX_MS = 10 * 60 * 1000;


// v5.3.0 - every option group inside each Studio dialog (labels read on the live NotebookLM page, 6 Nov 2026)
const OUT_OPT_GROUPS = {
  audio:       { label: "🎧 Audio",       groups: [["Format", ["Deep dive", "Brief", "Critique", "Debate"]], ["Length (Long sirf Deep dive mein)", ["Short", "Default", "Long"]]] },
  video:       { label: "🎬 Video",       groups: [["Format", ["Cinematic", "Short", "Explainer"]]] },
  slides:      { label: "🖼️ Slides",      groups: [["Format", ["Detailed deck", "Presenter slides"]], ["Length", ["Short", "Default"]]] },
  flashcards:  { label: "🃏 Flashcards",  groups: [["Cards", ["Fewer", "Standard (default)", "More"]], ["Difficulty", ["Easy", "Medium (default)", "Hard"]], ["Images", ["Include (default)", "Text only"]]] },
  quiz:        { label: "📝 Quiz",        groups: [["Questions", ["Fewer", "Standard (default)", "More"]], ["Difficulty", ["Easy", "Medium (default)", "Hard"]]] },
  infographic: { label: "📊 Infographic", groups: [["Orientation", ["Landscape", "Portrait", "Square"]], ["Style", ["Auto-select", "Kawaii", "Clay", "Sketch note", "Anime", "Editorial", "Instructional", "Bento grid", "Bricks", "Scientific", "Professional"]], ["Detail", ["Concise", "Standard", "Detailed"]]] }
};
function savedChoicesFor(mode, num) {
  const g = OUT_OPT_GROUPS[mode]; if (!g) return [];
  const it = (typeof allShorts !== "undefined" && num != null) ? allShorts.find((s) => s.number === num) : null;
  const saved = (it && it.opts && Object.keys(it.opts).length) ? it.opts : ((loadOutOpts()[mode]) || {});
  return g.groups.map((grp) => saved[grp[0]]).filter(Boolean);
}
function optsSummary(item) {
  const t = typeOf(item); const lab = (PICK_TYPES.find((p) => p.id === t) || {}).label || t;
  const mode = t === "reports" ? "reports" : t;
  const ch = savedChoicesFor(mode, item.number);
  let extra = ch.length ? ch.join(" · ") : "default";
  if (t === "reports") extra = (REPORT_IDS.find((r) => r[0] === reportIdOf(item)) || [0, "Study guide"])[1];
  return lab + " → " + extra;
}
window.setItemOpt = function (num, gname, val) {
  const it = allShorts.find((s) => s.number === num); if (!it) return;
  if (gname.indexOf("Length") === 0 && !longOk(it.opts || {}, val)) { renderAllShortsCards(); return; }
  const lenKey = OUT_OPT_GROUPS.audio.groups[1][0];
  if (gname === "Format" && typeOf(it) === "audio" && val !== "Deep dive" && it.opts && it.opts[lenKey] === "Long") delete it.opts[lenKey];
  it.opts = it.opts || {}; if (val) it.opts[gname] = val; else delete it.opts[gname];
  saveShortsData(); renderAllShortsCards();
};

function buildCommand(topic, pointNumber, output) {
  const st = nlmState.settings || {};
  return {
    type: "NLM_COMMAND",
    mode: (OUTPUT_VARIANTS[output] ? OUTPUT_VARIANTS[output].mode : (output || "video")),   // video | audio | a Studio output id (mindmap, study_guide, ...)
    choices: (() => { const m = OUTPUT_VARIANTS[output] ? OUTPUT_VARIANTS[output].mode : (output || "video"); const c = savedChoicesFor(m, pointNumber).concat((OUTPUT_VARIANTS[output] && OUTPUT_VARIANTS[output].choices) || []); return c.length ? c : undefined; })(),
    format: "short",
    topic: topic,
    pointNumber: pointNumber,
    allowLater: !!st.allowLater,   // false = stop at the limit (default); true = old "Generate later" queueing
    focusTab: st.focusTab !== false,
    waitMs: 20000
  };
}

function isVerifiedGenerationSuccess(res) {
  return !!(res && res.success === true && res.confirmed !== false && !res.promptMismatch && !res.safetyAbort);
}

function isQuotaError(res, errStr) {
  const e = (errStr || "").toLowerCase();
  return !!(res && res.quotaExhausted) ||
    e.includes("ai usage limit reached") || e.includes("usage limit reached") ||
    e.includes("available after") || e.includes("quota khatam") ||
    e.includes("daily limit") || e.includes("limit reached");
}

// "...available after 5:30 PM" -> epoch ms of the next such local time (+2 min buffer); null if no time in text
function parseResetTimeMs(text) {
  const m = /available after\s+([0-9]{1,2})(?::([0-9]{2}))?\s*([ap])?\.?m?\.?/i.exec(text || "");
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  const ap = (m[3] || "").toLowerCase();
  if (ap === "p" && h < 12) h += 12;
  if (ap === "a" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  const d = new Date();
  d.setHours(h, min, 0, 0);
  let t = d.getTime() + 2 * 60 * 1000;
  if (t < Date.now() + 5000) t += 24 * 3600 * 1000;
  return t;
}

function fmtTime(ms) {
  try { return new Date(ms).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short" }); }
  catch (e) { return String(ms); }
}

function handleLimitHit(pointNumber, errStr, auto) {
  const resetMs = parseResetTimeMs(errStr);
  const resumeAt = resetMs || (Date.now() + 60 * 60 * 1000); // unknown reset time: probe again in 1 h
  const timeMatch = /available after\s+([0-9:]+\s*(?:[ap]\.?m\.?)?)/i.exec(errStr || "");
  persistState({
    status: "limit",
    resumeFromPoint: pointNumber,
    limitHitAt: new Date().toISOString(),
    resetText: timeMatch ? timeMatch[1].trim() : "",
    resumeAtMs: resumeAt,
    lastMessage: errStr
  });
  addLog(`🛑 Limit hit at Prompt P${pointNumber}. Resume point saved${timeMatch ? ` (NotebookLM says: available after ${timeMatch[1].trim()})` : ""}.`, "error");
  if (nlmState.settings.autoResume) scheduleAutoResume(resumeAt);
  renderResumeBanner();
}

function getPendingList() {
  let pending = allShorts.filter((s) => (currentSection === "all" || typeOf(s) === currentSection) && !completedPoints.has(s.number) && outputsOf(s).length > 0);
  const rp = nlmState.resumeFromPoint;
  if (rp !== null && rp !== undefined) {
    const idx = allShorts.findIndex((s) => s.number === rp);
    if (idx >= 0) {
      pending = pending.filter((s) => allShorts.indexOf(s) >= idx);
    }
  }
  return pending;
}

function stopBatchWith(status, message, resumePoint) {
  batchRunning = false;
  batchStopRequested = true;
  updateBatchUI(false);
  document.querySelectorAll(".short-card").forEach((c) => c.classList.remove("running"));
  persistState({ status: status, resumeFromPoint: resumePoint, lastMessage: message });
  renderResumeBanner();
}

async function waitForGenerationFinish(point) {
  // optional: poll the NotebookLM tab until nothing is generating (bounded, never blocks forever)
  const t0 = Date.now();
  let idleCount = 0;
  let announced = false;
  while (Date.now() - t0 < FINISH_WAIT_MAX_MS && !batchStopRequested) {
    const st = await sendToBridge({ type: "NLM_CHECK_STATUS" }, 12000);
    if (st && st.success && st.quotaExhausted) return;
    if (st && st.success && !st.isGenerating) {
      idleCount++;
      if (idleCount >= 2) return;
    } else {
      idleCount = 0;
    }
    if (!announced) {
      updateGlobalStatus(`⏳ Point ${point}: NotebookLM abhi generate kar raha hai - khatam hone ka wait (max 10 min)...`, "ready");
      announced = true;
    }
    await sleep(5000);
  }
  if (!batchStopRequested) addLog("⌛ Finish-wait timeout (10 min) - agla prompt bhej rahe hain.", "ready");
}

async function startAutoBatch(opts) {
  const auto = !!(opts && opts.auto === true);
  const suppressAlerts = !!(opts && opts.suppressAlerts === true);
  if (batchRunning || aiExistingRunning) return;
  clearAutoResumeTimer();

  batchRunning = true;
  batchStopRequested = false;
  updateBatchUI(true, "Checking...");

  try {
  // The dashboard was reloaded/closed while a prompt was being sent: that prompt may already be generating.
  if (nlmState.inFlightPoint !== null && nlmState.inFlightPoint !== undefined) {
    const fp = nlmState.inFlightPoint;
    if (auto) {
      addLog(`❓ P${fp} reload ke waqt bheja ja raha tha - auto-resume rok diya, manually confirm karein.`, "error");
      return;
    }
    const started = confirm(`Prompt P${fp} bhejte waqt dashboard reload/band ho gaya tha.\n\nNotebookLM Studio mein dekhiye: kya P${fp} ka video/audio shuru ho gaya?\n\nOK = Haan, shuru ho gaya (P${fp} ko Done mark karke agle se chalao)\nCancel = Nahi, P${fp} dobara bhejo`);
    if (started) {
      markOutputDone(fp, nlmState.inFlightOutput || "video");
      const idx = allShorts.findIndex((s) => s.number === fp);
      const nxt = allShorts.slice(idx + 1).find((s) => !completedPoints.has(s.number));
      const fpItem = allShorts.find((s) => s.number === fp);
      const stillTodo = fpItem ? todoOutputs(fpItem).length > 0 : false;
      persistState({ inFlightPoint: null, inFlightOutput: null, resumeFromPoint: stillTodo ? fp : (nxt ? nxt.number : null), lastDonePoint: fp });
      addLog(`✓ P${fp} user ne confirm kiya - Done mark kiya.`, "success");
    } else {
      persistState({ inFlightPoint: null, resumeFromPoint: fp });
      addLog(`↻ P${fp} dobara bheja jayega.`, "ready");
    }
  }

  const pendingShorts = getPendingList();

  if (pendingShorts.length === 0) {
    if (!auto && !suppressAlerts) alert(`🎉 Saare ${allShorts.length} prompts pehle se completed hain!\n\nNaye prompts daalein ya fir 'Reset Ticks' dabakar dubara shuru karein.`);
    persistState({ status: "done", resumeFromPoint: null });
    renderResumeBanner();
    return;
  }

  const rp = nlmState.resumeFromPoint;
  if (rp !== null && rp !== undefined && pendingShorts[0].number === rp) {
    addLog(`▶ Resume: Prompt P${rp} se dobara shuru (pehle ke prompts skip).`, "ready");
  }

  updateGlobalStatus("NotebookLM connection check kar rahe hain...", "ready");
  let statusCheck = await sendToBridge({ type: "NLM_CHECK_STATUS" }, 12000);
  if (!statusCheck || !statusCheck.success) {
    if (batchStopRequested) return;
    await sleep(500);
    statusCheck = await sendToBridge({ type: "NLM_CHECK_STATUS" }, 12000);
  }
  if (batchStopRequested) {
    updateGlobalStatus("⏹ Auto-Batch user dwara rok diya gaya.", "ready");
    return;
  }

  if (!statusCheck || !statusCheck.success) {
    const reason = statusCheck?.error || "Extension / NotebookLM tab not responding";
    updateGlobalStatus(`🛑 Connection Error: ${reason}`, "error");
    persistState({ status: nlmState.status === "limit" ? "limit" : "error", lastMessage: reason });
    if (auto) {
      addLog("Auto-resume: connection nahi mila, 10 min baad dobara koshish.", "error");
      scheduleAutoResume(Date.now() + 10 * 60 * 1000);
    } else if (!suppressAlerts) {
      alert(`Connection Error:\n\n${reason}\n\nKripya sure karein ki:\n1. NotebookLM notebook ka tab open hai.\n2. Extension active hai.`);
    }
    return;
  }
  if (statusCheck.quotaExhausted) {
    updateGlobalStatus(`🛑 Quota Khatam: ${statusCheck.error || "AI usage limit reached."}`, "error");
    handleLimitHit(pendingShorts[0].number, statusCheck.error || "AI usage limit reached.", auto);
    if (!auto && !suppressAlerts) alert(`🛑 NotebookLM AI Usage Limit Poori Tarah Khatam!\n\n${statusCheck.error || "All features will be available after reset time."}\n\nAbhi naye prompts generate nahi ho sakte.\nResume point saved: Prompt P${pendingShorts[0].number}.`);
    return;
  }

  let consecutiveErrors = 0;
  let stepNo = 0;
  const totalSteps = pendingShorts.reduce((n, s) => n + todoOutputs(s).length, 0);
  updateBatchUI(true, "Starting...");
  persistState({ status: "running", resumeFromPoint: pendingShorts[0].number, resumeAtMs: null });
  renderResumeBanner();

  updateGlobalStatus(`▶ Auto-Batch shuru ho gaya hai! Kul ${pendingShorts.length} pending prompts bache hain.`, "ready");

  for (let i = 0; i < pendingShorts.length; i++) {
    if (batchStopRequested) {
      updateGlobalStatus("⏹ Auto-Batch user dwara rok diya gaya.", "ready");
      break;
    }

    const item = pendingShorts[i];
    const card = document.getElementById(`short-card-${item.number}`);

    document.querySelectorAll(".short-card").forEach((c) => c.classList.remove("running"));
    if (card) {
      card.classList.add("running");
      card.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    persistState({ resumeFromPoint: item.number });
    updateBatchUI(true, `Point ${item.number} (${i + 1}/${pendingShorts.length})`);
    updateGlobalStatus(`[${i + 1}/${pendingShorts.length}] Point ${item.number}: "${item.title}" NotebookLM mein bhej rahe hain...`, "ready");

    const promptText = document.getElementById(`prompt-text-${item.number}`)?.value.trim() || item.prompt;
    const todo = todoOutputs(item);
    if (todo.length === 0) { markCardCompleted(item.number, true); continue; }
    let res = null;
    let failedOutput = null;

    let lastSentOutput = null;

    // one prompt can carry several Studio outputs (audio, video, mind map...): one command each, in order
    for (const outId of todo) {
      if (batchStopRequested) break;
      if (outId !== todo[0]) {
        const delaySec = 30;
        for (let s = delaySec; s > 0; s--) {
          if (batchStopRequested) break;
          updateGlobalStatus(`P${item.number}: agla output (${OUTPUT_LABEL[outId] || outId}) ${s}s mein... (30s interval)`, "ready", true);
          await sleep(1000);
        }
      }
      stepNo++;
      updateBatchUI(true, `P${item.number} · ${OUTPUT_LABEL[outId] || outId} (${stepNo}/${totalSteps})`);
      updateGlobalStatus(`[${stepNo}/${totalSteps}] P${item.number} · ${OUTPUT_LABEL[outId] || outId}: NotebookLM mein bhej rahe hain...`, "ready");

      // up to 3 attempts, but only for failures that cannot have started a generation
      res = null;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_PROMPT; attempt++) {
        commandInFlight = true;
        persistState({ inFlightPoint: item.number, inFlightOutput: outId });   // survives a page reload: tells us the command may have reached NotebookLM
        res = await sendToBridge(buildCommand(promptText, item.number, outId), COMMAND_TIMEOUT_MS);
        commandInFlight = false;
        persistState({ inFlightPoint: null, inFlightOutput: null });
        if (isVerifiedGenerationSuccess(res)) break;
        if (res && res.success && res.confirmed === false) {
          res = Object.assign({}, res, {
            success: false,
            unconfirmed: true,
            error: res.error || "Generation start confirm nahi hua — Studio mein check karein (card tick nahi kiya gaya)."
          });
          break;
        }
        const e = (res?.error || "").toLowerCase();
        const noSideEffect = e.includes("could not be opened") || e.includes("could not be clicked") || e.includes("busy:") || e.includes("not found");
        if (!noSideEffect || res?.quotaExhausted || res?.safetyAbort || res?.promptMismatch || batchStopRequested || attempt >= MAX_ATTEMPTS_PER_PROMPT) break;
        updateGlobalStatus(`⚠️ Point ${item.number}: ${res.error} - dobara koshish ${attempt + 1}/${MAX_ATTEMPTS_PER_PROMPT} (4s baad)...`, "error");
        await sleep(4000);
      }
      if (isVerifiedGenerationSuccess(res)) {
        lastSentOutput = outId;
        markOutputDone(item.number, outId);
        if (opts && typeof opts.onOutputSent === "function") { try { opts.onOutputSent(item.number, outId); } catch (e) {} }
        addLog(`✓ P${item.number} · ${OUTPUT_LABEL[outId] || outId} bhej diya`, "success");
        continue;
      }
      failedOutput = outId;
      break;
    }

    // Stop pressed between two outputs of one prompt: the prompt stays pending with its remaining outputs
    if (isVerifiedGenerationSuccess(res) && todoOutputs(item).length > 0) {
      if (card) card.classList.remove("running");
      persistState({ resumeFromPoint: item.number, lastMessage: `P${item.number}: baaki outputs pending` });
      renderResumeBanner();
      break;
    }

    // The command already ran - if it succeeded & confirmed, tick it even if Stop was pressed meanwhile.
    if (isVerifiedGenerationSuccess(res)) {
      consecutiveErrors = 0;
      markCardCompleted(item.number, true);
      if (card) card.classList.remove("running");
      const next = pendingShorts[i + 1];
      persistState({ lastDonePoint: item.number, resumeFromPoint: next ? next.number : null, lastMessage: `P${item.number} sent` });
      renderResumeBanner();

      const isQueuedLater = res.action === "later";
      const statusAction = isQueuedLater
        ? `⏳ Point ${item.number}: 'Generate later' daba kar queue kiya!`
        : `✓ Point ${item.number}: Successfully Generate ho gaya!`;

      if (batchStopRequested) {
        updateGlobalStatus("⏹ Auto-Batch user dwara rok diya gaya.", "ready");
        break;
      }

      if (nlmState.settings.waitFinish && i < pendingShorts.length - 1) {
        updateGlobalStatus(statusAction, "ready");
        await waitForGenerationFinish(item.number);
      }

      if (i < pendingShorts.length - 1 && !batchStopRequested) {
        const delaySec = 30;
        for (let s = delaySec; s > 0; s--) {
          if (batchStopRequested) break;
          updateGlobalStatus(`${statusAction} Agla prompt ${s}s mein aayega... (30s process interval)`, "ready", true);
          await sleep(1000);
        }
      } else {
        updateGlobalStatus(statusAction, "success");
      }
      continue;
    }

    if (batchStopRequested) {
      if (card) card.classList.remove("running");
      break;
    }

    // ----- failure paths: the current prompt is NOT ticked, resume pointer stays on it -----
    if (card) card.classList.remove("running");
    const errStr = res?.error || "NotebookLM response failed";

    if (isQuotaError(res, errStr)) {
      if (failedOutput) addLog(`↪ Resume: P${item.number} · ${OUTPUT_LABEL[failedOutput] || failedOutput} se; baaki outputs baad mein`, "ready");
      batchRunning = false;
      batchStopRequested = true;
      updateBatchUI(false);
      document.querySelectorAll(".short-card").forEach((c) => c.classList.remove("running"));
      updateGlobalStatus(`🛑 Quota Khatam: ${errStr}. Batch rok diya gaya. Resume point: Prompt P${item.number}.`, "error");
      handleLimitHit(item.number, errStr, auto);
      if (!auto && !suppressAlerts) alert(`🛑 NotebookLM AI Usage Limit Poori Tarah Khatam!\n\n${errStr}\n\nBatch yahin RUK GAYA HAI.\nResume point saved: Prompt P${item.number} (agli baar yahin se shuru hoga).`);
      break;
    }

    if (res?.timedOut) {
      stopBatchWith("unknown", errStr, item.number);
      updateGlobalStatus(`🛑 Point ${item.number}: ${errStr}`, "error");
      if (!auto && !suppressAlerts) alert(`🛑 NotebookLM se jawab nahi aaya (Prompt P${item.number}).\n\nPehle NotebookLM Studio mein dekh lein ki ye prompt start hua ya nahi.\n- Start ho gaya: us card ko ✓ Done karein, phir Resume dabayein.\n- Nahi hua: seedha Resume dabayein.`);
      break;
    }

    if (errStr.toLowerCase().includes("not open") || errStr.toLowerCase().includes("receiving end does not exist")) {
      stopBatchWith("error", errStr, item.number);
      updateGlobalStatus(`🛑 NotebookLM tab nahi mil raha hai! Kripya notebook open karein.`, "error");
      if (!auto && !suppressAlerts) alert(`🛑 NotebookLM Tab nahi mil raha hai!\n\nKripya apne browser mein NotebookLM notebook ka tab open karein aur dobara try karein.\nResume point saved: Prompt P${item.number}.`);
      break;
    }

    const isSafetyAbort =
      !!(res?.safetyAbort || res?.promptMismatch) ||
      errStr.toLowerCase().includes("safety lock") ||
      errStr.toLowerCase().includes("prompt safety") ||
      errStr.toLowerCase().includes("prompt mismatch") ||
      errStr.toLowerCase().includes("verification failed") ||
      errStr.toLowerCase().includes("stale dialog") ||
      errStr.toLowerCase().includes("did not match") ||
      errStr.toLowerCase().includes("format select nahi ho saka");

    if (isSafetyAbort) {
      stopBatchWith("error", errStr, item.number);
      updateGlobalStatus(`🛑 Safety Abort (P${item.number}): ${errStr}. Batch ROK diya gaya hai.`, "error");
      if (!auto && !suppressAlerts) alert(`🛑 Safety Lock Activated (Prompt P${item.number})!\n\n${errStr}\n\nBatch ko yahan ROK diya gaya hai taaki galat format, galat text, ya khali video na bane.`);
      break;
    }

    // Never silently skip a failed/unconfirmed prompt and advance resumeFromPoint past it.
    stopBatchWith("error", errStr, item.number);
    updateGlobalStatus(`🛑 Point ${item.number} fail hua: ${errStr}. Batch yahin rok diya gaya hai (prompt skip nahi hoga).`, "error");
    if (!auto && !suppressAlerts) alert(`🛑 Batch Stopped at Prompt P${item.number}!\n\n${errStr}\n\nIs prompt ko skip nahi kiya gaya hai. Studio mein check karke Resume dabayein.`);
    break;
  }

  const wasStopped = batchStopRequested;
  const remaining = allShorts.filter((s) => !completedPoints.has(s.number) && outputsOf(s).length > 0);
  if (remaining.length === 0 && allShorts.length > 0) {
    persistState({ status: "done", resumeFromPoint: null, resumeAtMs: null, lastMessage: "All prompts done" });
    renderResumeBanner();
    updateGlobalStatus(`🎉 Mubarak ho! Saare ${allShorts.length} Prompts successfully generate ho chuke hain!`, "success");
    if (!auto && !suppressAlerts) alert(`🎉 Mubarak ho! Saare ${allShorts.length} Prompts successfully generate ho chuke hain!`);
  } else if (wasStopped && nlmState.status === "running") {
    // plain user Stop: preserve current resumeFromPoint if still pending, else first remaining
    const curRp = nlmState.resumeFromPoint;
    const keepRp = (curRp !== null && curRp !== undefined && remaining.some((s) => s.number === curRp))
      ? curRp
      : (remaining[0] ? remaining[0].number : null);
    persistState({ status: "stopped", resumeFromPoint: keepRp });
    renderResumeBanner();
  }
  } finally {
    batchRunning = false;
    batchStopRequested = false;
    updateBatchUI(false);
    document.querySelectorAll(".short-card").forEach((c) => c.classList.remove("running"));
  }
}

// ---------- resume point / settings / log / banner ----------
window.setResumePoint = function (num) {
  persistState({ resumeFromPoint: num, status: nlmState.status === "running" ? "running" : "stopped" });
  addLog(`⏭ Resume point set: Auto-Batch ab Prompt P${num} se shuru hoga.`, "ready");
  renderResumeBanner();
};

function clearResumePoint() {
  persistState({ resumeFromPoint: null, status: "idle", resumeAtMs: null, limitHitAt: null, resetText: "" });
  clearAutoResumeTimer();
  try { sendToBridge({ type: "NLM_ALARM_CLEAR" }, 4000); } catch (e) {}
  addLog("Resume point clear kiya - ab pehle pending prompt se shuru hoga.", "ready");
  renderResumeBanner();
}

function clearAutoResumeTimer() {
  if (autoResumeTimer) { clearTimeout(autoResumeTimer); autoResumeTimer = null; }
}

function scheduleAutoResume(atMs) {
  clearAutoResumeTimer();
  const delay = Math.max(1000, atMs - Date.now());
  // page timer (works while this tab stays open) ...
  autoResumeTimer = setTimeout(onAutoResumeWake, Math.min(delay, 2147000000));
  // ... plus an extension alarm that survives sleeping/throttled tabs
  sendToBridge({ type: "NLM_ALARM_SET", when: atMs }, 5000);
  persistState({ resumeAtMs: atMs });
  addLog(`⏰ Auto-resume scheduled: ${fmtTime(atMs)}`, "ready");
  renderResumeBanner();
}

let lastWakeAt = 0;
function onAutoResumeWake() {
  if (Date.now() - lastWakeAt < 15000) return; // timer + alarm both fire: run once
  lastWakeAt = Date.now();
  clearAutoResumeTimer();
  if (!nlmState.settings.autoResume || batchRunning || aiAutoRunning || aiExistingRunning) return;
  if (nlmState.status !== "limit" && nlmState.status !== "error") return;
  addLog("⏰ Auto-resume: limit reset time aa gaya - batch dobara shuru.", "ready");
  // v7.10.0: autoRenameDownload ON hai (ya AI Auto active tha) to agla batch bhi AI flow se chalega,
  // nahi to purana Auto-Batch hi chalega.
  if ((nlmState.settings && nlmState.settings.autoRenameDownload) || (nlmState.aiAuto && nlmState.aiAuto.enabled)) { startAiAutoFlow({ auto: true }); return; }
  startAutoBatch({ auto: true });
}

function addLog(text, level) {
  const entry = { t: new Date().toISOString(), level: level || "ready", text: String(text) };
  const last = nlmState.log[nlmState.log.length - 1];
  if (last && last.text === entry.text) return;
  nlmState.log.push(entry);
  if (nlmState.log.length > 200) nlmState.log = nlmState.log.slice(-200);
  renderLog();
  logQueue.push(entry);
  if (!logFlushTimer) {
    logFlushTimer = setTimeout(() => {
      logFlushTimer = null;
      const lines = logQueue;
      logQueue = [];
      if (lines.length) sendToBridge({ type: "NLM_STATE_PATCH", patch: {}, log: lines }, 5000);
    }, 1500);
  }
}

function renderLog() {
  const box = document.getElementById("status-log");
  if (!box) return;
  const lines = nlmState.log.slice(-80);
  box.innerHTML = lines.map((e) => {
    let tm = "";
    try { tm = new Date(e.t).toLocaleTimeString(); } catch (err) {}
    return `<div class="log-line log-${escapeHtml(e.level)}"><span class="log-time">${escapeHtml(tm)}</span> ${escapeHtml(e.text)}</div>`;
  }).join("");
  box.scrollTop = box.scrollHeight;
}

function persistState(patch) {
  Object.assign(nlmState, patch);
  nlmState.updatedAt = Date.now();
  try {
    const { log, ...rest } = nlmState;
    localStorage.setItem("vt_resume_state", JSON.stringify(rest));
  } catch (e) {}
  const toSend = {};
  Object.keys(patch).forEach((k) => { toSend[k] = patch[k] === undefined ? null : patch[k]; });
  if (patch.settings) toSend.settings = nlmState.settings;
  sendToBridge({ type: "NLM_STATE_PATCH", patch: toSend }, 5000);
  updateBatchStartLabel();
}

function scheduleBackup() {
  if (backupTimer) clearTimeout(backupTimer);
  backupTimer = setTimeout(() => {
    backupTimer = null;
    sendToBridge({
      type: "NLM_STATE_PATCH",
      patch: {},
      backup: { shorts: allShorts, completed: Array.from(completedPoints), downloaded: Array.from(downloadedPoints), savedAt: Date.now() }
    }, 8000);
  }, 3000);
}

function updateBatchStartLabel() {
  if (batchRunning) return;
  const startText = document.getElementById("btn-batch-start-text");
  if (!startText) return;
  const rp = nlmState.resumeFromPoint;
  startText.textContent = (rp !== null && rp !== undefined)
    ? `▶ Resume from Prompt P${rp}`
    : "Start Auto-Batch (Ek-ek karke generate karo)";
}

function renderResumeBanner() {
  const banner = document.getElementById("resume-banner");
  const text = document.getElementById("resume-text");
  if (!banner || !text) { updateBatchStartLabel(); return; }
  const rp = nlmState.resumeFromPoint;
  const st = nlmState.status;
  if ((rp === null || rp === undefined) && st !== "done") {
    banner.style.display = "none";
    updateBatchStartLabel();
    return;
  }
  banner.style.display = "flex";
  banner.className = `resume-banner resume-${st}`;
  let msg = "";
  if (st === "done") {
    msg = "🎉 Saare prompts complete. Koi resume point nahi.";
  } else {
    const item = allShorts.find((s) => s.number === rp);
    const title = item ? ` - ${item.title}` : "";
    const labels = {
      limit: "🛑 Daily limit hit",
      stopped: "⏹ Batch rukwaya gaya",
      error: "⚠️ Error ki wajah se ruka",
      unknown: "❓ Aakhri prompt ka result pakka nahi",
      running: "▶ Chal raha hai",
      idle: "📍 Resume point set"
    };
    msg = `${labels[st] || "📍"}  →  Next / Resume from Prompt P${rp}${title}`;
    if (nlmState.lastDonePoint != null) msg += `  (last sent: P${nlmState.lastDonePoint})`;
    if (st === "limit") {
      if (nlmState.resetText) msg += `  • NotebookLM: available after ${nlmState.resetText}`;
      if (nlmState.settings.autoResume && nlmState.resumeAtMs) msg += `  • auto-resume ${fmtTime(nlmState.resumeAtMs)}`;
    }
  }
  text.textContent = msg;
  updateBatchStartLabel();
}

async function initResumeState() {
  // settings checkboxes
  const bindings = [
    ["opt-allow-later", "allowLater"],
    ["opt-focus-tab", "focusTab"],
    ["opt-auto-resume", "autoResume"],
    ["opt-wait-finish", "waitFinish"],
    ["opt-auto-rename-download", "autoRenameDownload"]
  ];
  bindings.forEach(([id, key]) => {
    document.getElementById(id)?.addEventListener("change", (e) => {
      const settings = Object.assign({}, nlmState.settings, { [key]: e.target.checked });
      persistState({ settings });
      if (key === "autoRenameDownload") renderAiAutoPanel();
      if (key === "autoResume") {
        if (e.target.checked && nlmState.status === "limit") {
          scheduleAutoResume(nlmState.resumeAtMs && nlmState.resumeAtMs > Date.now() ? nlmState.resumeAtMs : Date.now() + 60 * 1000);
        } else if (!e.target.checked) {
          clearAutoResumeTimer();
          sendToBridge({ type: "NLM_ALARM_CLEAR" }, 4000);
        }
      }
    });
  });
  document.getElementById("btn-resume-now")?.addEventListener("click", () => {
    const autoRd = !!(document.getElementById("opt-auto-rename-download")?.checked || (nlmState.settings && nlmState.settings.autoRenameDownload) || (nlmState.aiAuto && nlmState.aiAuto.enabled));
    if (autoRd) startAiAutoFlow();
    else startAutoBatch();
  });
  document.getElementById("btn-clear-resume")?.addEventListener("click", clearResumePoint);
  document.getElementById("btn-clear-log")?.addEventListener("click", () => {
    nlmState.log = [];
    renderLog();
    sendToBridge({ type: "NLM_STATE_PATCH", patch: { log: [] } }, 4000);
  });

  // wake-ups sent by the extension's alarm
  document.addEventListener("NLM_BRIDGE_WAKE", onAutoResumeWake);
  window.addEventListener("message", (evt) => {
    if (evt && evt.data && evt.data.type === "NLM_WAKE") onAutoResumeWake();
  });

  // load saved state: extension storage is the source of truth, localStorage is the fallback
  let local = null;
  try { local = JSON.parse(localStorage.getItem("vt_resume_state") || "null"); } catch (e) {}
  let remote = null;
  let backup = null;
  for (let attempt = 0; attempt < 3 && !remote && !backup; attempt++) {
    const r = await sendToBridge({ type: "NLM_STATE_GET" }, 4000);
    if (r && r.success) { remote = r.state; backup = r.backup; break; }
    await sleep(700);
  }
  const best = [local, remote].filter(Boolean).sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0))[0];
  if (best) {
    const savedStatus = best.status === "running" ? "stopped" : best.status; // a page reload interrupts any batch
    Object.assign(nlmState, best, {
      status: savedStatus,
      settings: Object.assign({}, nlmState.settings, best.settings || {})
    });
    nlmState.log = (remote && Array.isArray(remote.log)) ? remote.log.slice(-200) : [];
    if (Array.isArray(best.downloadedPoints) && localStorage.getItem("vt_downloaded_points") === null) {
      downloadedPoints = new Set(best.downloadedPoints);
      saveDownloadedState();
      renderAllShortsCards();
    }
  }
  if (nlmState.inFlightPoint !== null && nlmState.inFlightPoint !== undefined) {
    persistState({ status: "unknown", resumeFromPoint: nlmState.inFlightPoint });
    addLog(`❓ Dashboard reload hua jab P${nlmState.inFlightPoint} NotebookLM ko bheja ja raha tha - pakka nahi ki shuru hua ya nahi. Studio mein check karein; Resume dabane par poocha jayega.`, "error");
  } else if (nlmState.status === "stopped" && (best && best.status === "running")) {
    persistState({ status: "stopped" });
    addLog("♻️ Dashboard reload hua - batch ruka tha. Resume point se dobara shuru kar sakte hain.", "ready");
  }

  // first run on a new origin/port or cleared browser data: restore prompts from the extension's copy
  if (freshInstall && backup && Array.isArray(backup.shorts) && backup.shorts.length > 0 && allShorts.length === 0) {
    allShorts = dedupeShortNumbers(backup.shorts);
    completedPoints = new Set(backup.completed || []);
    downloadedPoints = new Set(backup.downloaded || []);
    saveShortsData();
    saveCompletedState();
    saveDownloadedState();
    renderAllShortsCards();
    addLog(`♻️ ${allShorts.length} prompts extension ke backup se wapas laaye gaye.`, "success");
  }

  // reflect settings in the UI
  const set = nlmState.settings;
  const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };
  setChk("opt-allow-later", set.allowLater);
  setChk("opt-focus-tab", set.focusTab !== false);
  setChk("opt-auto-resume", set.autoResume);
  setChk("opt-wait-finish", set.waitFinish);
  setChk("opt-auto-rename-download", set.autoRenameDownload);
  const dlInpEl = document.getElementById("dl-folder-name");
  if (dlInpEl) {
    if (!dlInpEl.value && typeof set.downloadFolder === "string" && set.downloadFolder.trim()) {
      dlInpEl.value = set.downloadFolder;
      try { localStorage.setItem("nlm_download_folder", set.downloadFolder); } catch (e) {}
      updateDownloadFolderPreview();
    }
    sendToBridge({ type: "NLM_DOWNLOAD_SET_FOLDER", folder: getDownloadFolderName() }, 3000).catch(() => {});
  }

  renderLog();
  renderResumeBanner();
  if (nlmState.aiAuto && Array.isArray(nlmState.aiAuto.items)) syncDownloadedFromAiItems(nlmState.aiAuto.items);
  if (nlmState.aiExisting && Array.isArray(nlmState.aiExisting.items)) syncDownloadedFromAiItems(nlmState.aiExisting.items);
  if (nlmState.recheck && Array.isArray(nlmState.recheck.items)) syncDownloadedFromAiItems(nlmState.recheck.items);
  addLog("Dashboard ready.", "ready");
  renderAiAutoPanel();
  renderAiExistingPanel();
  renderDownloadOnlyPanel();
  renderRecheckPanel();
  resumeAiAutoAfterReload();
  resumeAiExistingAfterReload();
  resumeDownloadOnlyAfterReload();
  resumeRecheckAfterReload();

  // pending auto-resume after a reload / browser restart
  if (set.autoResume && nlmState.status === "limit" && nlmState.resumeAtMs) {
    if (nlmState.resumeAtMs <= Date.now()) setTimeout(onAutoResumeWake, 4000);
    else scheduleAutoResume(nlmState.resumeAtMs);
  }
}

function stopAutoBatch() {
  if (!batchRunning) return;
  batchStopRequested = true;
  updateGlobalStatus("⏹ Auto-Batch rokne ka request bhej diya gaya hai...", "ready");
}


window.moveItem = function (num, dir) {
  const t = allShorts.find((s) => s.number === num); if (!t) return;
  const sec = typeOf(t); const idxs = allShorts.map((s, i) => [s, i]).filter(([s]) => currentSection === "all" || typeOf(s) === sec);
  const pos = idxs.findIndex(([s]) => s.number === num); const to = pos + dir;
  if (to < 0 || to >= idxs.length) return;
  const a = idxs[pos][1], b = idxs[to][1];
  const tmp = allShorts[a]; allShorts[a] = allShorts[b]; allShorts[b] = tmp;
  saveShortsData(); renderAllShortsCards();
};
// section-only backup / restore
window.exportSection = function () {
  const list = allShorts.filter((s) => currentSection === "all" || typeOf(s) === currentSection);
  if (!list.length) { alert("Is section mein koi prompt nahi hai."); return; }
  const data = { exportDate: new Date().toISOString(), section: currentSection, totalPrompts: list.length, completedPoints: list.filter((s) => completedPoints.has(s.number)).map((s) => s.number), shorts: list };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = `notebooklm_${currentSection}_backup_${Date.now()}.json`; a.click(); URL.revokeObjectURL(url);
  updateGlobalStatus(`✓ ${currentSection} section ka backup download ho gaya (${list.length} prompts)`, "success");
};
window.importSectionFile = function (file) {
  if (!file) return; const r = new FileReader();
  r.onload = (e) => { try {
    const d = JSON.parse(e.target.result); const arr = Array.isArray(d) ? d : d.shorts; if (!Array.isArray(arr)) throw new Error("prompts nahi mile");
    let maxN = allShorts.reduce((a, s) => Math.max(a, s.number), 0);
    arr.forEach((p) => { const old = p.number; maxN += 1; p.label = p.label || old; p.number = maxN; });
    allShorts = allShorts.concat(arr); saveShortsData(); renderAllShortsCards();
    updateGlobalStatus(`✓ ${arr.length} prompts wapas jod diye (purane safe)`, "success");
  } catch (err) { alert("Backup file padhne mein error: " + err.message); } };
  r.readAsText(file);
};
// live progress strip for the current section
function renderBatchStrip() {
  const el = document.getElementById("batch-strip"); if (!el) return;
  const list = allShorts.filter((s) => currentSection === "all" || typeOf(s) === currentSection);
  const done = list.filter((s) => completedPoints.has(s.number)).length;
  const total = list.length; const pct = total ? Math.round(done * 100 / total) : 0;
  const run = document.querySelector(".short-card.running");
  const cur = run ? `Abhi chal raha hai: ${run.querySelector(".short-card-title")?.textContent || ""}` : (batchRunning ? "Chal raha hai..." : "");
  el.style.display = total ? "flex" : "none";
  el.innerHTML = `<div class="bs-top"><b>${currentSection === "all" ? "Sab" : (PICK_TYPES.find((p) => p.id === currentSection) || {}).label}</b> <span>${done} / ${total} ho gaye · ${total - done} bache</span> <em>${cur}</em></div><div class="bs-bar"><i style="width:${pct}%"></i></div>`;
}
setInterval(() => { try { renderBatchStrip(); } catch (e) {} }, 1500);
