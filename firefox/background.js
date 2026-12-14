// Background script for NotebookLM Studio Hub
// Works seamlessly across Google Chrome, Microsoft Edge, Opera, Brave, and Mozilla Firefox
// Bridges commands from Web Dashboard to open NotebookLM tabs
// v4.6.0: persistent resume state (chrome.storage.local), alarms for auto-resume,
//         NotebookLM tab is focused while a command runs, service worker keep-alive.

const isFirefoxBrowser = typeof browser !== "undefined" && !!browser.runtime;
const extApi = isFirefoxBrowser ? browser : chrome;

async function queryTabs(queryInfo) {
  if (isFirefoxBrowser && browser.tabs && browser.tabs.query) {
    try {
      return (await browser.tabs.query(queryInfo)) || [];
    } catch (e) {
      return [];
    }
  }
  if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.query) {
    return new Promise((resolve) => {
      try {
        chrome.tabs.query(queryInfo, (res) => {
          if (chrome.runtime.lastError) {
            resolve([]);
          } else {
            resolve(res || []);
          }
        });
      } catch (e) {
        resolve([]);
      }
    });
  }
  return [];
}

async function getFocusedWindowId() {
  try {
    if (isFirefoxBrowser && browser.windows && browser.windows.getLastFocused) {
      const w = await browser.windows.getLastFocused();
      return (w && w.id != null) ? w.id : null;
    }
    if (typeof chrome !== "undefined" && chrome.windows && chrome.windows.getLastFocused) {
      return await new Promise((resolve) => {
        try {
          chrome.windows.getLastFocused((w) => {
            resolve(chrome.runtime.lastError || !w ? null : w.id);
          });
        } catch (e) {
          resolve(null);
        }
      });
    }
  } catch (e) {}
  return null;
}

function pickBestTab(tabs, focusedWindowId) {
  if (!tabs || tabs.length === 0) return null;
  const byRecency = (a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0);
  if (focusedWindowId != null) {
    const focusedActive = tabs.find((t) => t.active && t.windowId === focusedWindowId);
    if (focusedActive) return focusedActive;
    const inFocused = tabs.filter((t) => t.windowId === focusedWindowId).sort(byRecency);
    if (inFocused.length > 0) return inFocused[0];
  }
  const activeTabs = tabs.filter((t) => t.active).sort(byRecency);
  if (activeTabs.length > 0) return activeTabs[0];
  return [...tabs].sort(byRecency)[0];
}

function isNotebookLMUrl(rawUrl) {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const host = u.hostname.toLowerCase();
    const path = u.pathname.toLowerCase();
    if (host === "notebooklm.google.com" || host === "notebook.google.com" || host === "notebooklm.google") {
      return true;
    }
    if ((host.endsWith(".google.com") || host.endsWith(".google")) && /^\/([^/]+\/)?notebook(\/|$)/.test(path)) {
      return true;
    }
  } catch (e) {}
  return false;
}

async function findNotebookLMTab() {
  const patterns = [
    "*://notebooklm.google.com/*",
    "*://notebook.google.com/*",
    "*://notebooklm.google/*",
    "*://*.google.com/notebook/*",
    "*://*.google.com/*/notebook/*",
    "*://*.google/notebook/*"
  ];
  const focusedWindowId = await getFocusedWindowId();

  // Strategy 1: Query by specific URL match pattern
  const matchedTabs = await queryTabs({ url: patterns });
  if (matchedTabs.length > 0) {
    return pickBestTab(matchedTabs, focusedWindowId);
  }

  // Strategy 2: Query all tabs across all windows with strict host check
  const allTabs = await queryTabs({});
  const filtered = allTabs.filter((t) => isNotebookLMUrl(t.url));

  return pickBestTab(filtered, focusedWindowId);
}

// Auto-reinject content script if receiving end does not exist
async function ensureContentScriptInjected(tabId) {
  try {
    const scriptingApi = (typeof browser !== "undefined" && browser.scripting)
      ? browser.scripting
      : (typeof chrome !== "undefined" ? chrome.scripting : null);

    if (scriptingApi && scriptingApi.executeScript) {
      await scriptingApi.executeScript({
        target: { tabId: tabId },
        files: ["content.js"]
      });
      if (scriptingApi.insertCSS) {
        try {
          await scriptingApi.insertCSS({
            target: { tabId: tabId },
            files: ["content.css"]
          });
        } catch (e) {}
      }
      await new Promise((r) => setTimeout(r, 350));
      return true;
    }
  } catch (e) {
    console.warn("Could not inject content script:", e);
  }
  return false;
}

async function sendTabMessage(tabId, payload) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (isFirefoxBrowser && browser.tabs && browser.tabs.sendMessage) {
      try {
        const res = await browser.tabs.sendMessage(tabId, payload);
        return res || { success: false, error: "No response from NotebookLM content script." };
      } catch (e) {
        const msg = (e && e.message) ? e.message : String(e);
        if (msg.includes("Receiving end does not exist") && attempt === 1) {
          const injected = await ensureContentScriptInjected(tabId);
          if (!injected) {
            return { success: false, error: "Could not inject content script into NotebookLM tab." };
          }
          continue;
        }
        return { success: false, error: msg };
      }
    }

    if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.sendMessage) {
      const res = await new Promise((resolve) => {
        try {
          chrome.tabs.sendMessage(tabId, payload, (response) => {
            if (chrome.runtime.lastError) {
              resolve({ success: false, error: chrome.runtime.lastError.message });
            } else {
              resolve(response || { success: false, error: "No response from NotebookLM content script." });
            }
          });
        } catch (err) {
          resolve({ success: false, error: err.message });
        }
      });

      if (res && res.error && res.error.includes("Receiving end does not exist") && attempt === 1) {
        const injected = await ensureContentScriptInjected(tabId);
        if (!injected) {
          return { success: false, error: "Could not inject content script into NotebookLM tab." };
        }
        continue;
      }
      return res;
    }
  }

  return { success: false, error: "Tabs API not available" };
}

// ---------- v4.5.0: helpers (focus tab, keep service worker alive, persistent state) ----------
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

async function activateTab(tab) {
  // Background tabs are throttled by the browser (timers slow down, dialogs may not animate),
  // so NotebookLM must be the visible tab while a command runs.
  try {
    if (tab.windowId != null && extApi.windows && extApi.windows.update) {
      await extApi.windows.update(tab.windowId, { focused: true });
    }
  } catch (e) {}
  try { await extApi.tabs.update(tab.id, { active: true }); } catch (e) {}
  await sleepMs(500);
}

async function waitTabComplete(tabId, maxMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    try {
      const t = await extApi.tabs.get(tabId);
      if (t && t.status === "complete") return true;
    } catch (e) { return false; }
    await sleepMs(400);
  }
  return false;
}

function startKeepAlive() {
  // MV3 service workers are stopped after ~30 s without extension API calls.
  return setInterval(() => {
    try {
      const p = extApi.runtime.getPlatformInfo && extApi.runtime.getPlatformInfo();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  }, 20000);
}

const STATE_KEY = "nlm_state";
const BACKUP_KEY = "nlm_backup";
const MOVE_QUEUE_KEY = "nlm_pending_moves";
const PENDING_DOWNLOADS_KEY = "nlm_pending_downloads";
const ACTIVE_FOLDER_KEY = "nlm_active_dl_folder";
const ALARM_NAME = "nlm-resume";
const PENDING_DOWNLOAD_TTL_MS = 180000;
let stateQueue = Promise.resolve();
let moveQueue = Promise.resolve();
let pendingDlQueue = Promise.resolve();
const pendingDownloads = [];
const requeuedDownloadUrls = new Set();
const pendingFullMoveIds = new Map();
const WIN_RESERVED_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

function sanitizePathSegment(str) {
  let s = String(str || "")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .trim()
    .slice(0, 80);
  if (WIN_RESERVED_RE.test(s)) s = `${s}_`;
  return s;
}

function sanitizeRelativeFolder(str) {
  const parts = String(str || "").split(/[/\\]+/);
  const clean = [];
  for (const raw of parts) {
    const t = raw.trim();
    if (!t || t === "." || t === "..") continue;
    const seg = sanitizePathSegment(t);
    if (seg) clean.push(seg);
  }
  return clean.join("/");
}

function sanitizeFileName(str) {
  let s = String(str || "NotebookLM_Output")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .trim()
    .slice(0, 120);
  if (!s) return "NotebookLM_Output";
  if (WIN_RESERVED_RE.test(s)) s = `${s}_`;
  return s;
}

function inferExtension(item) {
  const fn = (item && item.filename) ? String(item.filename) : "";
  const m = fn.match(/(\.[a-z0-9]{2,5})$/i);
  if (m) return m[1];
  const mime = ((item && item.mime) || "").toLowerCase();
  if (mime.includes("mp4")) return ".mp4";
  if (mime.includes("webm")) return ".webm";
  if (mime.includes("wav")) return ".wav";
  if (mime.includes("mpeg") || mime.includes("mp3")) return ".mp3";
  if (mime.includes("m4a") || mime.includes("aac")) return ".m4a";
  if (mime.includes("ogg")) return ".ogg";
  if (mime.includes("png")) return ".png";
  if (mime.includes("pdf")) return ".pdf";
  if (mime.startsWith("video/")) return ".mp4";
  if (mime.startsWith("audio/")) return ".mp3";
  try {
    if (item && item.url) {
      const p = new URL(item.url).pathname || "";
      const um = p.match(/(\.(?:mp4|webm|wav|mp3|m4a|aac|ogg|png|pdf))$/i);
      if (um) return um[1].toLowerCase();
    }
  } catch (e) {}
  return "";
}

function pruneExpiredDownloads(list) {
  const arr = list || pendingDownloads;
  const now = Date.now();
  while (arr.length > 0 && (now - arr[0].setAt >= PENDING_DOWNLOAD_TTL_MS)) {
    arr.shift();
  }
}

function persistPendingDownloadsSnapshot() {
  const snapshot = pendingDownloads.slice(-20);
  pendingDlQueue = pendingDlQueue.then(() => storageSetRaw({ [PENDING_DOWNLOADS_KEY]: snapshot })).catch(() => {});
  return pendingDlQueue;
}

async function consumeNextPendingDownload() {
  pruneExpiredDownloads(pendingDownloads);
  if (pendingDownloads.length > 0) {
    const pd = pendingDownloads.shift();
    persistPendingDownloadsSnapshot();
    return pd;
  }
  const stored = await storageGetRaw([PENDING_DOWNLOADS_KEY]);
  const arr = (stored.data && Array.isArray(stored.data[PENDING_DOWNLOADS_KEY]))
    ? stored.data[PENDING_DOWNLOADS_KEY].slice()
    : [];
  pruneExpiredDownloads(arr);
  if (arr.length === 0) return null;
  const pd = arr.shift();
  await storageSetRaw({ [PENDING_DOWNLOADS_KEY]: arr }).catch(() => {});
  return pd;
}

function isNotebookLMDownload(item) {
  if (!item) return false;
  const url = (item.url ? String(item.url) : "").toLowerCase();
  const finalUrl = (item.finalUrl ? String(item.finalUrl) : "").toLowerCase();
  const ref = (item.referrer ? String(item.referrer) : "").toLowerCase();
  const urls = [url, finalUrl].filter(Boolean);
  for (const u of urls) {
    if (u.startsWith("blob:https://notebooklm.google") || u.startsWith("blob:https://notebook.google")) return true;
    if (/^blob:https:\/\/[^/]*\.google(?:\.[a-z.]+)?\//.test(u)) return true;
    if (u.includes("notebooklm.google") || u.includes("notebook.google") ||
        u.includes("googleusercontent.com") || u.includes("googleapis.com") ||
        u.includes("gvt1.com") || u.includes("ggpht.com")) {
      return true;
    }
  }
  if (ref.includes("notebooklm.google") || ref.includes("notebook.google") || /\.google(?:\.[a-z.]+)?\//.test(ref)) return true;
  if (url.startsWith("data:")) return true;
  return false;
}

async function downloadsSearch(query) {
  const dl = extApi && extApi.downloads;
  if (!dl || !dl.search) return [];
  if (isFirefoxBrowser) {
    try {
      return (await browser.downloads.search(query)) || [];
    } catch (e) {
      return [];
    }
  }
  return new Promise((resolve) => {
    try {
      dl.search(query, (res) => {
        resolve(chrome.runtime.lastError ? [] : (res || []));
      });
    } catch (e) {
      resolve([]);
    }
  });
}

let _lastServerPort = null;
async function _probePort(port, path, options, timeoutMs) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const fetchOpts = Object.assign({}, options || {}, controller ? { signal: controller.signal } : {});
    const resp = await fetch(`http://127.0.0.1:${port}${path}`, fetchOpts);
    const data = await resp.json().catch(() => null);
    if (data && typeof data === "object" && "ok" in data) {
      _lastServerPort = port;
      return { reached: true, ok: resp.ok && !!data.ok, status: resp.status, data };
    }
  } catch (e) {
    // Port not listening or timed out
  } finally {
    if (timer) clearTimeout(timer);
  }
  return null;
}

async function fetchLocalServer(path, options, timeoutMs) {
  if (_lastServerPort != null) {
    const hit = await _probePort(_lastServerPort, path, options, timeoutMs);
    if (hit) return hit;
  }
  const ports = [8000, 8001, 8002, 8003, 8004, 8005, 8006, 8007, 8008, 8009].filter((p) => p !== _lastServerPort);
  if (path === "/api/ping") {
    const results = await Promise.all(ports.map((p) => _probePort(p, path, options, timeoutMs)));
    const found = results.find(Boolean);
    if (found) return found;
  } else {
    for (const p of ports) {
      const hit = await _probePort(p, path, options, timeoutMs);
      if (hit) return hit;
    }
  }
  return { reached: false, ok: false, error: "Local server (server.py) not reachable on ports 8000-8009" };
}

function savePendingMove(downloadId, moveSpec) {
  if (downloadId == null || !moveSpec) return Promise.resolve();
  const spec = typeof moveSpec === "string" ? { destDir: moveSpec } : Object.assign({}, moveSpec);
  if (!spec.destDir && !spec.relFolder) return Promise.resolve();
  const key = String(downloadId);
  pendingFullMoveIds.set(downloadId, spec);
  moveQueue = moveQueue.then(async () => {
    const stored = await storageGetRaw([MOVE_QUEUE_KEY]);
    const map = (stored.data && stored.data[MOVE_QUEUE_KEY] && typeof stored.data[MOVE_QUEUE_KEY] === "object")
      ? Object.assign({}, stored.data[MOVE_QUEUE_KEY])
      : {};
    map[key] = Object.assign({}, spec, { setAt: Date.now() });
    // Prune stale entries older than 24h
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const k of Object.keys(map)) {
      if (!map[k] || (map[k].setAt && map[k].setAt < cutoff)) delete map[k];
    }
    await storageSetRaw({ [MOVE_QUEUE_KEY]: map });
  }).catch(() => {});
  return moveQueue;
}

function popPendingMove(downloadId) {
  const memSpec = pendingFullMoveIds.get(downloadId);
  pendingFullMoveIds.delete(downloadId);
  const key = String(downloadId);
  let resolvedSpec = memSpec || null;
  moveQueue = moveQueue.then(async () => {
    const stored = await storageGetRaw([MOVE_QUEUE_KEY]);
    const map = (stored.data && stored.data[MOVE_QUEUE_KEY] && typeof stored.data[MOVE_QUEUE_KEY] === "object")
      ? Object.assign({}, stored.data[MOVE_QUEUE_KEY])
      : {};
    if (map[key]) {
      if (!resolvedSpec && (map[key].destDir || map[key].relFolder)) resolvedSpec = map[key];
      delete map[key];
      await storageSetRaw({ [MOVE_QUEUE_KEY]: map });
    }
  }).catch(() => {});
  return moveQueue.then(() => resolvedSpec);
}

function applySuggestedFilename(dl, item, pd, suggest) {
  if (pd.fullPath && item.id != null) savePendingMove(item.id, pd.fullPath);
  const ext = inferExtension(item);
  const target = (pd.folder ? `${pd.folder}/` : "") + `${pd.filename}${ext}`;
  try {
    suggest({ filename: target, conflictAction: "uniquify" });
    return;
  } catch (e) {}
  try {
    suggest({ filename: `${pd.filename}${ext}`, conflictAction: "uniquify" });
    return;
  } catch (e) {}
  try { suggest(); } catch (e) {}
}

async function executePendingMove(downloadId, moveSpec) {
  if (!moveSpec) return;
  const payload = typeof moveSpec === "string" ? { destDir: moveSpec } : moveSpec;
  const destLabel = payload.destDir || payload.relFolder || "folder";
  try {
    const items = await downloadsSearch({ id: downloadId });
    const src = items && items[0] && items[0].filename;
    if (!src) {
      await patchState(null, [{ t: new Date().toISOString(), level: "error", text: `Move download failed: could not resolve downloaded file path for id ${downloadId}` }]);
      return;
    }
    const res = await fetchLocalServer("/api/move-download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ src, destDir: payload.destDir || "", relFolder: payload.relFolder || "", newName: payload.newName || "" })
    }, 15000);
    if (!res.ok) {
      const errMsg = (res.data && res.data.error) || res.error || `HTTP ${res.status || "error"}`;
      console.warn("Move download failed:", errMsg);
      await patchState(null, [{ t: new Date().toISOString(), level: "error", text: `Move download failed (${src} -> ${destLabel}): ${errMsg}` }]);
    }
  } catch (e) {
    const errMsg = (e && e.message) || String(e);
    console.warn("Move download error:", errMsg);
    await patchState(null, [{ t: new Date().toISOString(), level: "error", text: `Move download error: ${errMsg}` }]);
  }
}

async function cleanupOriginalDownload(dl, itemId) {
  if (itemId == null) return;
  let wasComplete = false;
  try {
    const found = await downloadsSearch({ id: itemId });
    wasComplete = !!(found && found[0] && found[0].state === "complete");
  } catch (e) {}
  if (!wasComplete) {
    try { await dl.cancel(itemId); } catch (e) {}
  } else if (dl.removeFile) {
    try { await dl.removeFile(itemId); } catch (e) {}
  }
  try { await dl.erase({ id: itemId }); } catch (e) {}
}

function decodeFetchedBlobBytes(fetched) {
  if (fetched && typeof fetched.base64 === "string" && fetched.base64.length > 0) {
    const bin = atob(fetched.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  if (fetched && fetched.buffer) {
    return new Uint8Array(fetched.buffer);
  }
  return null;
}

try {
  const dl = extApi && extApi.downloads;
  if (dl && dl.onDeterminingFilename) {
    dl.onDeterminingFilename.addListener((item, suggest) => {
      pruneExpiredDownloads(pendingDownloads);
      if (pendingDownloads.length > 0) {
        if (isNotebookLMDownload(item)) {
          const pd = pendingDownloads.shift();
          persistPendingDownloadsSnapshot();
          applySuggestedFilename(dl, item, pd, suggest);
          return;
        }
        try { suggest(); } catch (e) {}
        return;
      }
      if (!isNotebookLMDownload(item)) {
        try { suggest(); } catch (e) {}
        return;
      }
      // Service worker may have restarted after nlmDownload.prepare: check persisted queue asynchronously.
      consumeNextPendingDownload().then((pd) => {
        if (pd) {
          applySuggestedFilename(dl, item, pd, suggest);
        } else {
          try { suggest(); } catch (e) {}
        }
      }).catch(() => {
        try { suggest(); } catch (e) {}
      });
      return true;
    });
  } else if (dl && dl.onCreated) {
    dl.onCreated.addListener(async (item) => {
      if (!item || !item.url) return;
      if (requeuedDownloadUrls.has(item.url)) {
        requeuedDownloadUrls.delete(item.url);
        return;
      }
      if (!isNotebookLMDownload(item)) return;
      const pd = await consumeNextPendingDownload();
      if (!pd) return;
      const moveSpec = {
        destDir: pd.fullPath || "",
        relFolder: pd.fullPath ? "" : (pd.folder || "NotebookLM_Outputs"),
        newName: pd.filename || ""
      };
      const ping = await fetchLocalServer("/api/ping", { method: "GET" }, 250);
      if (ping.ok && item.id != null) {
        await savePendingMove(item.id, moveSpec);
        const cur = await downloadsSearch({ id: item.id });
        if (cur && cur[0] && cur[0].state === "complete") {
          const immediateSpec = await popPendingMove(item.id);
          await executePendingMove(item.id, immediateSpec || moveSpec);
          return;
        }
        patchState(null, [{ t: new Date().toISOString(), level: "info", text: `📁 Download queued for move -> ${moveSpec.destDir || ("Downloads/" + moveSpec.relFolder)}/${pd.filename}` }]).catch(() => {});
        return;
      }
      if (item.url.startsWith("blob:") || item.url.startsWith("data:")) {
        try {
          const nlmTab = await findNotebookLMTab();
          if (nlmTab && nlmTab.id != null) {
            const fetched = await sendTabMessage(nlmTab.id, { type: "NLM_FETCH_BLOB", url: item.url });
            const blobBytes = decodeFetchedBlobBytes(fetched);
            if (fetched && fetched.ok && blobBytes) {
              const blob = new Blob([blobBytes], { type: fetched.mime || item.mime || "application/octet-stream" });
              const objUrl = URL.createObjectURL(blob);
              const ext = inferExtension({ filename: item.filename, mime: fetched.mime || item.mime });
              const target = (pd.folder ? `${pd.folder}/` : "") + `${pd.filename}${ext}`;
              requeuedDownloadUrls.add(objUrl);
              setTimeout(() => {
                requeuedDownloadUrls.delete(objUrl);
                try { URL.revokeObjectURL(objUrl); } catch (e) {}
              }, 60000);
              const newId = await dl.download({ url: objUrl, filename: target, conflictAction: "uniquify" });
              await cleanupOriginalDownload(dl, item.id);
              if (pd.fullPath && newId != null) await savePendingMove(newId, pd.fullPath);
              patchState(null, [{ t: new Date().toISOString(), level: "info", text: `📁 Download saved -> Downloads/${target}` }]).catch(() => {});
              return;
            }
          }
        } catch (e) {
          patchState(null, [{ t: new Date().toISOString(), level: "warn", text: `⚠️ Blob folder routing failed (${(e && e.message) || e}); file may save to Downloads/.` }]).catch(() => {});
        }
        return;
      }
      let enrichedItem = item;
      if (!inferExtension(item) && item.id != null) {
        for (let attempt = 0; attempt < 5; attempt++) {
          await sleepMs(150);
          const found = await downloadsSearch({ id: item.id });
          if (found && found[0]) {
            enrichedItem = found[0];
            if (inferExtension(enrichedItem)) break;
          }
        }
      }
      const ext = inferExtension(enrichedItem);
      const target = (pd.folder ? `${pd.folder}/` : "") + `${pd.filename}${ext}`;
      try {
        requeuedDownloadUrls.add(item.url);
        setTimeout(() => requeuedDownloadUrls.delete(item.url), 15000);
        const newId = await dl.download({ url: item.url, filename: target, conflictAction: "uniquify" });
        await cleanupOriginalDownload(dl, item.id);
        if (pd.fullPath && newId != null) await savePendingMove(newId, pd.fullPath);
        patchState(null, [{ t: new Date().toISOString(), level: "info", text: `📁 Download saved -> Downloads/${target}` }]).catch(() => {});
      } catch (e) {
        requeuedDownloadUrls.delete(item.url);
        patchState(null, [{ t: new Date().toISOString(), level: "warn", text: `⚠️ Folder download error: ${(e && e.message) || e}` }]).catch(() => {});
      }
    });
  }
  if (dl && dl.onChanged) {
    dl.onChanged.addListener(async (delta) => {
      if (!delta || !delta.state || delta.state.current !== "complete") return;
      const moveSpec = await popPendingMove(delta.id);
      if (!moveSpec) return;
      await executePendingMove(delta.id, moveSpec);
    });
  }
} catch (e) {}

async function storageGetRaw(keys) {
  if (isFirefoxBrowser && browser.storage && browser.storage.local) {
    try {
      const res = await browser.storage.local.get(keys);
      return { ok: true, data: res || {} };
    } catch (e) {
      return { ok: false, data: {}, error: (e && e.message) || String(e) };
    }
  }
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, data: {}, error: chrome.runtime.lastError.message });
          } else {
            resolve({ ok: true, data: res || {} });
          }
        });
      } catch (e) {
        resolve({ ok: false, data: {}, error: (e && e.message) || String(e) });
      }
    });
  }
  return { ok: false, data: {}, error: "Storage API unavailable" };
}

async function storageSetRaw(obj) {
  if (isFirefoxBrowser && browser.storage && browser.storage.local) {
    try {
      await browser.storage.local.set(obj);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  }
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set(obj, () => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve({ ok: true });
          }
        });
      } catch (e) {
        resolve({ ok: false, error: (e && e.message) || String(e) });
      }
    });
  }
  return { ok: false, error: "Storage API unavailable" };
}

function patchState(patch, logLines, backup) {
  // serialised so two quick patches never overwrite each other
  stateQueue = stateQueue.then(async () => {
    const stored = await storageGetRaw([STATE_KEY]);
    if (!stored.ok) {
      throw new Error(stored.error || "Failed to read extension storage");
    }
    const state = stored.data[STATE_KEY] || { status: "idle", log: [] };
    if (patch && typeof patch === "object") {
      for (const k of Object.keys(patch)) {
        if (patch[k] === null) delete state[k];
        else state[k] = patch[k];
      }
    }
    if (Array.isArray(logLines) && logLines.length) {
      state.log = (state.log || []).concat(logLines).slice(-200);
    }
    state.updatedAt = Date.now();
    const out = { [STATE_KEY]: state };
    if (backup && typeof backup === "object") out[BACKUP_KEY] = backup;
    const saved = await storageSetRaw(out);
    if (!saved.ok) {
      throw new Error(saved.error || "Failed to write extension storage");
    }
    return state;
  });
  // Keep stateQueue alive for subsequent callers while returning the rejection to the current caller
  const current = stateQueue;
  stateQueue = stateQueue.catch(() => {});
  return current;
}

async function getStateAndBackup() {
  const stored = await storageGetRaw([STATE_KEY, BACKUP_KEY]);
  if (!stored.ok) {
    throw new Error(stored.error || "Failed to read extension storage");
  }
  return { state: stored.data[STATE_KEY] || null, backup: stored.data[BACKUP_KEY] || null };
}

async function handleStateAction(message) {
  try {
    if (message.action === "nlmState.get") {
      const r = await getStateAndBackup();
      return { success: true, state: r.state, backup: r.backup };
    }
    if (message.action === "nlmState.patch") {
      const state = await patchState(message.patch, message.log, message.backup);
      return { success: true, state: state };
    }
    if (message.action === "nlmAlarm.set") {
      const when = Number(message.when);
      if (!when || when < Date.now() + 1000) {
        return { success: false, error: "Alarm time must be in the future" };
      }
      extApi.alarms.create(ALARM_NAME, { when: when });
      await patchState({ resumeAlarmAt: when });
      return { success: true, when: when };
    }
    if (message.action === "nlmAlarm.clear") {
      try { extApi.alarms.clear(ALARM_NAME); } catch (e) {}
      await patchState({ resumeAlarmAt: null });
      return { success: true };
    }
    if (message.action === "nlmDownload.setFolder") {
      const rawFolder = String(message.folder || "").trim();
      await storageSetRaw({ [ACTIVE_FOLDER_KEY]: { folder: rawFolder, updatedAt: Date.now() } });
      return { success: true, folder: rawFolder };
    }
    if (message.action === "nlmDownload.clearPending") {
      pendingDownloads.length = 0;
      await storageSetRaw({ [PENDING_DOWNLOADS_KEY]: [] });
      return { success: true };
    }
    if (message.action === "nlmDownload.prepare") {
      let rawFolder = String(message.folder || "").trim();
      if (message.preferLatestFolder || !rawFolder) {
        const stored = await storageGetRaw([ACTIVE_FOLDER_KEY, STATE_KEY]);
        const active = stored.data && stored.data[ACTIVE_FOLDER_KEY];
        if (active && typeof active.folder === "string") {
          rawFolder = active.folder.trim();
        } else {
          const st = stored.data && stored.data[STATE_KEY];
          const savedFolder = st && st.settings && typeof st.settings.downloadFolder === "string" ? st.settings.downloadFolder.trim() : "";
          if (savedFolder) rawFolder = savedFolder;
        }
      }
      if (/^[a-zA-Z]:[\\/]/.test(rawFolder) && rawFolder.length > 3) {
        rawFolder = rawFolder.replace(/[\\/]+$/, "");
      }
      const isFullWinPath = /^[a-zA-Z]:[\\/]/.test(rawFolder);
      const folder = isFullWinPath ? "NotebookLM_MoveQueue" : (sanitizeRelativeFolder(rawFolder) || "NotebookLM_Outputs");
      const filename = sanitizeFileName(message.filename || "NotebookLM_Output");
      pruneExpiredDownloads(pendingDownloads);
      const entry = { folder, filename, fullPath: isFullWinPath ? rawFolder : "", setAt: Date.now() };
      pendingDownloads.push(entry);
      await persistPendingDownloadsSnapshot();
      return { success: true, folder, filename, fullPath: entry.fullPath };
    }
    if (message.action === "nlmDownload.pickFolder") {
      const keepAlive = startKeepAlive();
      try {
        const res = await fetchLocalServer("/api/pick-folder", { method: "GET" }, 125000);
        if (!res.reached) {
          return { success: false, error: "Folder picker kholne ke liye PC par launch_dashboard.bat (server.py) chalayein." };
        }
        return {
          success: res.ok,
          path: (res.data && res.data.path) || "",
          error: (res.data && res.data.error) || ""
        };
      } finally {
        clearInterval(keepAlive);
      }
    }
  } catch (e) {
    return { success: false, error: (e && e.message) || String(e) };
  }
  return { success: false, error: "Unknown state action" };
}

async function sendWakeMessageToTab(tabId, reason) {
  if (isFirefoxBrowser && browser.tabs && browser.tabs.sendMessage) {
    try {
      await browser.tabs.sendMessage(tabId, { type: "NLM_WAKE", reason: reason });
      return true;
    } catch (e) {
      return false;
    }
  }
  if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.sendMessage) {
    return new Promise((resolve) => {
      try {
        chrome.tabs.sendMessage(tabId, { type: "NLM_WAKE", reason: reason }, () => {
          resolve(!(chrome.runtime && chrome.runtime.lastError));
        });
      } catch (e) {
        resolve(false);
      }
    });
  }
  return false;
}

async function wakeDashboards(reason) {
  const tabs = await queryTabs({ url: ["http://localhost/*", "http://127.0.0.1/*", "https://*.github.io/*"] });
  let sent = 0;
  for (const t of tabs) {
    // direct send (never sendTabMessage: that would re-inject content.js into the dashboard tab)
    if (await sendWakeMessageToTab(t.id, reason)) sent++;
  }
  await patchState({ lastWakeAt: Date.now(), lastWakeDashboards: sent }, [
    { t: new Date().toISOString(), level: sent ? "info" : "warn",
      text: sent ? "⏰ Alarm fired - dashboard ko resume ke liye jagaya." : "⏰ Alarm fired lekin dashboard tab (localhost) khula nahi mila. Dashboard kholo, resume point saved hai." }
  ]).catch(() => {});
}

try {
  if (extApi.alarms && extApi.alarms.onAlarm) {
    extApi.alarms.onAlarm.addListener((alarm) => {
      if (alarm && alarm.name === ALARM_NAME) {
        patchState({ resumeAlarmAt: null }).catch(() => {}).then(() => wakeDashboards("alarm"));
      }
    });
  }
  if (extApi.runtime && extApi.runtime.onStartup) {
    extApi.runtime.onStartup.addListener(async () => {
      // alarms may be lost on browser restart: re-arm from saved state
      try {
        const r = await getStateAndBackup();
        const at = r.state && r.state.resumeAlarmAt;
        if (at && at > Date.now() + 1000) extApi.alarms.create(ALARM_NAME, { when: at });
      } catch (e) {}
    });
  }
} catch (e) {}

let activeFocusCommands = 0;

function handleForwardMessage(payload, sendResponse, sender) {
  return new Promise((resolve) => {
    findNotebookLMTab().then(async (nlmTab) => {
      if (nlmTab && nlmTab.id) {
        const isCommand = payload && payload.type === "NLM_COMMAND";
        const shouldFocus = isCommand && payload.focusTab !== false;
        const dash = sender && sender.tab ? sender.tab : null;
        let keepAlive = null;
        if (isCommand) {
          keepAlive = startKeepAlive();
          if (nlmTab.status === "loading") await waitTabComplete(nlmTab.id, 10000);
          if (shouldFocus) {
            activeFocusCommands++;
            await activateTab(nlmTab);
          }
        }
        let resp;
        try {
          resp = await sendTabMessage(nlmTab.id, payload);
        } finally {
          if (keepAlive) clearInterval(keepAlive);
          if (shouldFocus) {
            activeFocusCommands = Math.max(0, activeFocusCommands - 1);
            if (activeFocusCommands === 0 && dash && dash.id != null) {
              // give the user their dashboard back only when no other focused command is in flight
              await sleepMs(300);
              if (activeFocusCommands === 0) await activateTab(dash);
            }
          }
        }
        {
          const result = resp || { success: false, error: "No response from NotebookLM content script." };
          try { sendResponse(result); } catch (e) {}
          resolve(result);
        }
      } else {
        const notFound = {
          success: false,
          error: "NotebookLM tab is not open! Please open your notebook in another tab."
        };
        try { sendResponse(notFound); } catch (e) {}
        resolve(notFound);
      }
    }).catch((err) => {
      const errRes = { success: false, error: (err && err.message) || String(err) };
      try { sendResponse(errRes); } catch (e) {}
      resolve(errRes);
    });
  });
}

if (extApi && extApi.runtime && extApi.runtime.onMessage) {
  extApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message && message.action === "forwardToNotebookLM") {
      const promise = handleForwardMessage(message.payload, sendResponse, sender);
      if (isFirefoxBrowser) {
        return promise;
      }
      return true;
    }
    if (message && typeof message.action === "string" && (message.action.indexOf("nlmState.") === 0 || message.action.indexOf("nlmAlarm.") === 0 || message.action.indexOf("nlmDownload.") === 0)) {
      const p = handleStateAction(message).then((r) => { try { sendResponse(r); } catch (e) {} return r; });
      if (isFirefoxBrowser) return p;
      return true;
    }
  });
}
