"use strict";
/*
 * The page itself: loads data, remembers the selection in this browser and draws all pages.
 * Text from other sources is only ever inserted as text, never as HTML.
 */
(function () {
  const APPLEDB = "https://api.appledb.dev/";
  const NVD = "https://services.nvd.nist.gov/rest/json/cves/2.0";
  const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
  const L = Logic, t = Texts.t, icon = Icons.icon;

  /** Symbol for each result. The colours with the same names are in style.css. */
  const SIGNS = { jailbreakable: "unlock", tweaks: "brush", maybe: "brush", inDevelopment: "hammer", notJailbreakable: "lock", unknown: "question", busy: "lock" };

  // ---------- Storage in this browser. It may be blocked or full, then everything lasts until the page is closed.

  const memory = {};
  const store = {
    get: function (key) {
      if (key in memory) return memory[key];
      try { return JSON.parse(localStorage.getItem("jailcheck." + key)); } catch (error) { return null; }
    },
    set: function (key, value) {
      memory[key] = value;
      try { localStorage.setItem("jailcheck." + key, JSON.stringify(value)); } catch (error) { /* stays in memory until the page is closed */ }
    },
    clear: function () {
      try { Object.keys(localStorage).filter(function (key) { return key.indexOf("jailcheck.") === 0; }).forEach(function (key) { localStorage.removeItem(key); }); } catch (error) { /* nothing stored */ }
    }
  };

  const state = {
    devices: [], byId: {}, firmwares: [], byBuild: {}, tools: [], cves: [], notes: {},
    rawStatus: null, status: null, tables: {}, imprint: "",
    dates: {}, lookup: null, isSyncing: false, syncFailed: false,
    search: "", type: "", sort: "version", family: "iPhone", news: [],
    /** Goes up whenever a list changes, so strips and charts are calculated again. */
    revision: 0
  };

  /** The page that is open, with hooks for data that arrives later. */
  const current = { path: null };

  // ---------- Loading

  function failure(reason, code) {
    const error = new Error(reason);
    error.reason = reason;
    error.code = code;
    return error;
  }

  async function request(url, seconds, asText) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = setTimeout(function () { if (controller) controller.abort(); }, seconds * 1000);
    try {
      const options = { cache: "no-cache", credentials: "omit", referrerPolicy: "no-referrer" };
      if (controller) options.signal = controller.signal;
      const response = await fetch(url, options);
      if (!response.ok) throw failure(response.status === 404 ? "notFound" : "server", response.status);
      const text = await response.text();
      if (asText) return text;
      // Not response.json(): Safari reports unreadable JSON with a different kind of error than other browsers.
      try { return JSON.parse(text); } catch (error) { throw failure("invalidResponse"); }
    } catch (error) {
      throw error.reason ? error : failure("offline");
    } finally {
      clearTimeout(timer);
    }
  }

  function now() { return new Date().toISOString(); }
  function age(date) { return date ? Date.now() - new Date(date).getTime() : Infinity; }

  /** The newer of the copy that ships with the site and the copy saved in this browser. */
  async function newest(name) {
    const bundled = await request("data/" + name + ".json", 30).catch(function () { return null; }), saved = store.get(name);
    if (!bundled && !saved) throw failure("offline");
    return !bundled || (saved && saved.fetchedAt >= bundled.fetchedAt) ? saved : bundled;
  }

  async function loadBase() {
    const files = await Promise.all([newest("devices"), newest("firmwares"), newest("jailbreaks"), newest("cves"), loadStatus()]);
    setDevices(files[0]);
    setFirmwares(files[1]);
    setTools(files[2]);
    state.cves = files[3].payload;
    state.dates.cves = files[3].fetchedAt;
    const live = store.get("cves.live") || {};
    Object.keys(live).forEach(function (key) { addAdvisory(live[key].advisory); });
    state.tables = store.get("tables") || {};
    applyTables();
    state.dates.sync = store.get("synced");
  }

  function setDevices(file) {
    state.devices = file.payload.map(L.device).filter(Boolean);
    state.dates.devices = file.fetchedAt;
    state.revision += 1;
    state.byId = {};
    state.devices.forEach(function (device) {
      device.ids.forEach(function (id) { if (!state.byId[id]) state.byId[id] = device; });
    });
  }

  function setFirmwares(file) {
    state.firmwares = L.unpackFirmwares(file);
    state.notes = file.notes;
    const seen = {}, extra = store.get("firmwares.new") || { items: [], ignored: [] };
    state.dates.firmwares = extra.date > file.fetchedAt ? extra.date : file.fetchedAt;
    state.firmwares.forEach(function (item) { seen[item.os + ";" + item.key] = true; });
    file.other.concat(extra.ignored).forEach(function (key) { seen[key] = true; });
    extra.items.forEach(function (item) {
      if (seen[item.os + ";" + item.key]) return;
      seen[item.os + ";" + item.key] = true;
      state.firmwares.push(item);
      if (item.notes) state.notes[item.version] = item.notes;
    });
    state.knownFirmwares = seen;
    state.revision += 1;
    state.byBuild = {};
    state.firmwares.forEach(function (item) { if (!state.byBuild[item.build]) state.byBuild[item.build] = item.version; });
  }

  function setTools(file) {
    state.tools = L.tools(file.payload);
    state.dates.tools = file.fetchedAt;
    state.revision += 1;
  }

  /** A mistake in status.json must not break the site. Then the last valid file is used. */
  async function loadStatus() {
    const own = await request("status.json", 10).then(L.statusFile).catch(function () { return null; });
    state.statusFailed = !own;
    if (own) {
      store.set("status", own);
      state.rawStatus = own;
      return;
    }
    const saved = store.get("status"), bundled = await request("data/status.json", 10).then(L.statusFile).catch(function () { return null; });
    if (!saved && !bundled) throw failure("offline");
    state.rawStatus = !bundled || (saved && saved.updated >= bundled.updated) ? saved : bundled;
  }

  function applyTables() {
    state.status = L.withTables(state.rawStatus, state.tables);
    state.revision += 1;
  }

  /** Asks AppleDB for the current list. The comparison with the device happens here in the browser. */
  async function refreshTools(force) {
    const last = state.lookup;
    if (!force && last && last.isLive && age(last.date) < 5 * MINUTE) return;
    try {
      const file = { fetchedAt: now(), payload: await request(APPLEDB + "jailbreak/main.json", 20) };
      try { setTools(file); } catch (error) { throw failure("invalidResponse"); }
      store.set("jailbreaks", file);
      state.lookup = { isLive: true, date: file.fetchedAt };
    } catch (error) {
      // Only connection problems fall back to the saved list, just like in the app.
      const usesSaved = error.reason === "offline" || error.reason === "server";
      state.lookup = { isLive: false, isSaved: usesSaved, date: usesSaved ? state.dates.tools : null, reason: error.reason, code: error.code };
    }
  }

  /** Reads the device tables straight from the developers' repositories. On an error the last version stays valid. */
  async function refreshTables(force) {
    const sources = [];
    (state.rawStatus.tweakTools || []).forEach(function (item) {
      if (item.matrixURL) sources.push({ key: "tweaks_" + item.id, url: L.repositoryFileURL(item.matrixURL, item.url), parse: L.parseMatrix });
    });
    state.rawStatus.entries.forEach(function (entry) {
      if (entry.tableURL) sources.push({ key: "table_" + entry.title, url: L.repositoryFileURL(entry.tableURL, entry.sources[0].url), parse: L.parseExploitTable });
    });
    const results = await Promise.all(sources.map(async function (source) {
      const known = state.tables[source.key];
      if (!force && known && age(known.date) < 10 * MINUTE) return true;
      try {
        const targets = source.parse(await request(source.url.href, 8, true));
        if (!targets) return false;
        state.tables[source.key] = { date: now(), day: now().slice(0, 10), targets: targets };
        return true;
      } catch (error) {
        return false;
      }
    }));
    store.set("tables", state.tables);
    applyTables();
    return results.every(Boolean);
  }

  async function refreshDevices(force) {
    if (!force && age(state.dates.devices) < 12 * HOUR) return true;
    try {
      const rows = await request(APPLEDB + "device/main.json", 30);
      const file = {
        fetchedAt: now(),
        payload: rows.map(function (row) {
          return { name: row.name, identifier: row.identifier, soc: row.soc, type: row.type, released: row.released, key: row.key, internal: row.internal };
        }).filter(L.device)
      };
      if (file.payload.length < 500) return false;
      store.set("devices", file);
      setDevices(file);
      return true;
    } catch (error) {
      return false;
    }
  }

  /** Adds public versions that appeared after the list was made. Betas come with the full list. */
  async function refreshFirmwares(force) {
    const saved = store.get("firmwares.new") || { items: [], ignored: [] };
    if (!force && age(saved.date) < 6 * HOUR) return true;
    try {
      const keys = await request(APPLEDB + "ios/iOS/index.json", 20);
      const missing = keys.filter(function (key) {
        return typeof key === "string" && /^(iOS|iPadOS);\d+[A-Z]\d+[a-z]?$/.test(key) && !/;\d+[A-Z]5\d{3}[a-z]$/.test(key) && !state.knownFirmwares[key];
      }).sort(function (a, b) { return L.compareNames(b.split(";")[1], a.split(";")[1]); }).slice(0, 30);
      let isComplete = true;
      while (missing.length) {
        await Promise.all(missing.splice(0, 5).map(async function (key) {
          try {
            const raw = await request(APPLEDB + "ios/" + encodeURIComponent(key) + ".json", 30), item = L.firmware(raw);
            if (!item) { saved.ignored.push(key); return; }
            const link = /support\.apple\.com\/(?:[a-z]{2}-[a-z]{2}\/)?(\w+)$/.exec(typeof raw.securityNotes === "string" ? raw.securityNotes : "");
            if (link) item.notes = "https://support.apple.com/en-us/" + link[1];
            saved.items.push(item);
          } catch (error) {
            isComplete = false;
          }
        }));
      }
      if (isComplete) saved.date = now();
      store.set("firmwares.new", saved);
      setFirmwares(await newest("firmwares"));
      return isComplete;
    } catch (error) {
      return false;
    }
  }

  /** The complete list including betas, about 3.4 MB. Only on request. */
  async function loadAllFirmwares() {
    const rows = await request(APPLEDB + "ios/iOS/main.json", 120), ids = {}, devices = [], sets = {}, file = { fetchedAt: now(), devices: devices, sets: [], items: [], other: [], notes: Object.assign({}, state.notes) };
    rows.forEach(function (row) {
      const item = L.firmware(row);
      if (!item) { if (row && row.key) file.other.push(row.key); return; }
      const members = item.devices.map(function (id) {
        if (!(id in ids)) { ids[id] = devices.length; devices.push(id); }
        return ids[id];
      }), key = members.join();
      if (!(key in sets)) { sets[key] = file.sets.length; file.sets.push(members); }
      file.items.push([item.key, item.os, item.version, item.build, item.released, (item.beta ? 1 : 0) | (item.rc ? 2 : 0) | (item.isInternal ? 4 : 0), sets[key]]);
      if (typeof row.securityNotes === "string" && L.appleSupportURL(row.securityNotes) && /^[\d.]+$/.test(item.version)) file.notes[item.version] = row.securityNotes;
    });
    if (file.items.length < 1500) throw failure("invalidResponse");
    store.set("firmwares", file);
    setFirmwares(file);
  }

  function addAdvisory(advisory) {
    if (!advisory) return;
    const value = L.version(advisory.version);
    state.cves = state.cves.filter(function (item) { return L.compare(L.version(item.version), value) !== 0; }).concat(advisory);
  }

  /** Versions newer than the checked one that came out after the CVE list was made. */
  function uncheckedVersions(query) {
    const own = query.osVersion, found = {};
    if (!own || own.major < 14) return [];
    const limit = new Date(new Date(state.dates.cves).getTime() - 14 * DAY).toISOString().slice(0, 10);
    state.firmwares.forEach(function (item) {
      if (item.os !== "iOS" || !L.isPublicRelease(item) || item.released < limit || !/^\d+(\.\d+)*$/.test(item.version)) return;
      const value = L.version(item.version);
      if (value.major === own.major && L.compare(value, own) > 0) found[item.version] = item.released;
    });
    return Object.keys(found).map(function (key) { return { version: key, released: found[key] }; });
  }

  /** Looks up new versions in the official CVE database. At most four requests, the database allows five in 30 seconds. */
  async function refreshAdvisories(query) {
    const live = store.get("cves.live") || {};
    let hasChanged = false;
    const open = uncheckedVersions(query).filter(function (item) {
      const known = live[item.version];
      return !known || (age(known.date) > DAY && new Date(known.date) - new Date(item.released) < 60 * DAY);
    }).sort(function (a, b) { return a.released < b.released ? 1 : -1; }).slice(0, 4);
    for (const item of open) {
      const phrase = item.version.indexOf(".") > 0 && !/^\d+\.0$/.test(item.version) ? "iOS " + item.version : "iOS " + parseInt(item.version, 10) + " and iPadOS " + parseInt(item.version, 10);
      try {
        const answer = await request(NVD + "?keywordSearch=" + encodeURIComponent(phrase) + "&keywordExactMatch&resultsPerPage=2000", 25);
        const advisory = L.parseCVEs(answer, item.version, state.notes[item.version]), before = state.cves.filter(function (other) { return other.version === item.version; })[0];
        if (advisory && before) advisory.fixes.forEach(function (fix) {
          const known = before.fixes.filter(function (other) { return other.cve === fix.cve; })[0];
          if (known && known.component) fix.component = known.component;
        });
        live[item.version] = { date: now(), advisory: advisory };
        if (advisory && JSON.stringify(advisory.fixes.map(function (fix) { return fix.cve; }).sort()) !== JSON.stringify(before ? before.fixes.map(function (fix) { return fix.cve; }).sort() : null)) hasChanged = true;
        addAdvisory(advisory);
      } catch (error) {
        break;
      }
    }
    if (open.length) store.set("cves.live", live);
    return hasChanged;
  }

  /** Everything an assessment needs. Calls at the same time share one request. */
  let pending = null;
  function refreshForCheck(force) {
    if (!pending) pending = Promise.all([refreshTools(force), refreshTables(force)]).then(function (results) {
      pending = null;
      return results[1] && Boolean(state.lookup && state.lookup.isLive);
    });
    return pending;
  }

  async function sync(force) {
    if (state.isSyncing) return;
    state.isSyncing = true;
    let isComplete = false;
    try {
      if (force) await loadStatus();
      const results = await Promise.all([refreshForCheck(force), refreshDevices(force), refreshFirmwares(force)]);
      isComplete = results.every(Boolean) && !state.statusFailed;
    } catch (error) {
      isComplete = false;
    }
    state.isSyncing = false;
    state.syncFailed = !isComplete;
    if (isComplete) {
      state.dates.sync = now();
      store.set("synced", state.dates.sync);
    }
  }

  // ---------- Building blocks

  function el(tag, attributes, ...children) {
    const node = document.createElement(tag);
    Object.keys(attributes || {}).forEach(function (name) {
      const value = attributes[name];
      if (value == null || value === false) return;
      if (name.indexOf("on") === 0) node.addEventListener(name.slice(2), value);
      else node.setAttribute(name, value === true ? "" : value);
    });
    return append(node, children);
  }

  function append(node, children) {
    children.forEach(function (child) {
      if (Array.isArray(child)) append(node, child);
      else if (child != null && child !== false && child !== "") node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  function clear(node) { node.textContent = ""; return node; }
  function p(text, style) { return el("p", { class: style }, text); }
  function heading(tag, symbol, ...content) { return el(tag, null, icon(symbol), content); }
  /** Heading on the left, everything else on the right. */
  function box(title, ...content) { return el("section", { class: "box" }, title, el("div", { class: "text" }, content)); }
  function warning(text) { return el("p", { class: "hint" }, icon("warning"), text); }
  function list(items) { return el("ul", null, items.map(function (item) { return el("li", null, item); })); }
  /** Each item is a symbol and its content. */
  function symbolList(items, style) { return el("ul", { class: "symbols " + (style || "") }, items.map(function (item) { return el("li", null, icon(item[0]), item[1]); })); }
  function button(symbol, title, action, style, isDisabled) { return el("button", { type: "button", class: style, onclick: action, disabled: isDisabled }, icon(symbol), title); }
  /** Without corrections, otherwise an iPhone turns "XR" into an ordinary word. */
  function searchField(attributes) { return el("input", Object.assign({ type: "search", id: "search", autocomplete: "off", autocorrect: "off", autocapitalize: "off", spellcheck: "false", enterkeyhint: "search" }, attributes)); }
  /** Positions are set one by one, because the security policy forbids style attributes. */
  function place(node, left, width) { node.style.left = left * 100 + "%"; if (width != null) node.style.width = width * 100 + "%"; return node; }
  function updated(date) { return el("p", { class: "muted" }, icon("clock"), t("Zuletzt aktualisiert: %@", stamp(date))); }

  /** Links to other sites show their domain, so it is clear where they lead before they are opened. */
  function external(title, url) {
    return [el("a", { href: url.href, target: "_blank", rel: "noopener noreferrer" }, title), el("span", { class: "muted" }, " (" + url.hostname + ")")];
  }

  /** The visitor's own region if it fits the chosen language, for example 31.12.2026 or 12/31/2026. */
  function locale() {
    const wanted = Texts.language(), all = navigator.languages || [navigator.language || wanted], region = /-([A-Z]{2})\b/.exec(all[0] || "");
    return all.filter(function (item) { return item.slice(0, 2) === wanted; })[0] || (region ? wanted + "-" + region[1] : wanted);
  }

  function format(date, options) {
    try { return date.toLocaleString(locale(), options); } catch (error) { return date.toLocaleString(Texts.language(), options); }
  }

  function stamp(date) { return date ? format(new Date(date), { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : t("Nicht bekannt"); }

  /** "2026-12-30" from the data files as a readable date. */
  function day(text) {
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? format(new Date(text + "T00:00:00Z"), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : text;
  }

  function joined(items) {
    if (items.length < 2) return items.join("");
    const last = items[items.length - 1], rest = items.slice(0, -1).join(", ");
    return Texts.language() === "de" ? rest + " und " + last : rest + (items.length > 2 ? "," : "") + " and " + last;
  }

  function local(text) { return Texts.language() === "de" ? text.de : text.en; }

  /**
   * Every word must appear somewhere, in any order: "pro 13" also finds the iPhone 13 Pro. Plain numbers must begin a number
   * in the name: "5" is not the iPhone 15, and "13" is not the iPhone 12 Pro, although that is called iPhone13,3 inside.
   */
  function matches(search, name, others) {
    function plain(text) { return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
    const title = " " + plain(name), all = plain([name].concat(others).join(" "));
    return plain(search).split(/\s+/).every(function (word) { return /^\d+$/.test(word) ? new RegExp("\\D" + word).test(title) : all.indexOf(word) >= 0; });
  }

  // ---------- Words for the results, same as in the app

  function hasConfirmed(result) { return result.usable.some(function (option) { return option.level === "confirmed"; }); }

  function statusTitle(result) {
    switch (result.kind) {
      case "jailbreakable": return t("Jailbreakbar");
      case "tweaks": return result.tools.length ? t("Teil-Jailbreak") : hasConfirmed(result) ? t("Tweaks möglich") : t("Tweaks evtl. möglich");
      case "inDevelopment": return t("In Entwicklung");
      case "notJailbreakable": return t("Nicht jailbreakbar");
      default: return t("Unbekannt");
    }
  }

  function reasonText(reason, code) {
    switch (reason) {
      case "offline": return t("AppleDB ist gerade nicht erreichbar. Prüfe deine Internetverbindung und versuche es erneut.");
      case "notFound": return t("AppleDB kennt diese Kombination aus Gerät und Build nicht. Über einen Jailbreak sagt das nichts aus.");
      case "server": return t("AppleDB antwortet gerade mit einem Fehler (%@). Versuche es später erneut.", code);
      case "invalidResponse": return t("Die Antwort war nicht lesbar. Versuche es später erneut.");
      default: return t("Gerät oder Build lassen sich nicht sicher bestimmen. Wähle beides manuell aus.");
    }
  }

  function statusSentence(result) {
    switch (result.kind) {
      case "jailbreakable":
        return result.tools.length === 1 ? t("Für genau dieses Gerät und diesen Build ist ein öffentliches Tool bekannt.")
          : t("Für genau dieses Gerät und diesen Build sind %lld öffentliche Tools bekannt.", result.tools.length);
      case "tweaks":
        return result.tools.length ? t("Für genau dieses Gerät und diesen Build ist nur ein Teil-Jailbreak bekannt, kein vollständiger.")
          : hasConfirmed(result) ? t("Kein vollständiger Jailbreak. Einzelne Tweaks laufen aber über einen Kernel-Exploit. Tester haben das für dieses Modell und diese Version bestätigt.")
            : t("Kein vollständiger Jailbreak. Für einzelne Tweaks führt ein Entwickler diese Kombination als unterstützt. Bestätigt ist sie nicht.");
      case "inDevelopment": return t("AppleDB nennt noch keinen Jailbreak, aber es gibt eine Entwicklung, die deine Version betrifft.");
      case "notJailbreakable": return t("Derzeit kein öffentlicher Jailbreak bekannt") + ".";
      default: return reasonText(result.reason, result.code);
    }
  }

  function kindTitle(kind) { return kind === "unspecified" ? t("Typ nicht angegeben") : kind[0].toUpperCase() + kind.slice(1); }

  /** A tool that only provides an exploit has no type. */
  function toolTag(tool) { return el("span", { class: "tag" }, L.isExploitOnly(state.status, tool.name) ? t("Kein Jailbreak") : kindTitle(L.kind(tool.type))); }

  function kindText(kind) {
    switch (kind) {
      case "untethered": return t("Der Jailbreak bleibt auch nach einem Neustart aktiv.");
      case "semi-untethered": return t("Nach einem Neustart ist der Jailbreak inaktiv. Du aktivierst ihn direkt am Gerät wieder, ohne Computer.");
      case "semi-tethered": return t("Nach einem Neustart läuft das Gerät normal, aber ohne Jailbreak. Zum Aktivieren brauchst du einen Computer.");
      case "tethered": return t("Nach jedem Neustart brauchst du einen Computer, damit das Gerät wieder vollständig startet.");
      default: return t("AppleDB nennt keinen eindeutigen Typ. Die offizielle Quelle hilft weiter.");
    }
  }

  function fixTitle(kind) {
    switch (kind) {
      case "pac": return t("Umgehung von PAC");
      case "sptm": return t("Umgehung von SPTM oder TXM");
      case "ppl": return t("Umgehung von PPL");
      case "mie": return t("Umgehung von MIE");
      case "kernelProtection": return t("Umgehung von Kernel-Speicherschutz, Schicht nicht genannt");
      default: return t("Schreibzugriff auf den Kernel");
    }
  }

  // ---------- Selection

  function findFirmware(id, key) {
    const own = state.firmwares.filter(function (item) { return item.devices.indexOf(id) >= 0 && (item.key === key || item.build === key); });
    return own.filter(function (item) { return item.key === key; })[0] || own[0] || null;
  }

  function resolve(selection) {
    const device = selection && state.byId[selection.device], firmware = device && findFirmware(selection.device, selection.build);
    return firmware ? { device: device, firmware: firmware, query: Object.assign(L.query(device, firmware), { device: selection.device }) } : null;
  }

  /**
   * The version Safari reports on an iPhone. Since Safari 26 the system version in it is frozen, then only Safari's own
   * number helps, which usually equals the iOS version. That is why it is only a hint and never used for an assessment.
   */
  function browserVersion() {
    const match = /^Mozilla\/5\.0 \(iPhone; CPU iPhone OS (\d+(?:_\d+)*) like Mac OS X\).* Version\/(\d+(?:\.\d+)?)\S* .*Safari\//.exec(navigator.userAgent);
    return !match ? null : parseInt(match[2], 10) >= 26 ? match[2] : match[1].replace(/_/g, ".");
  }

  /** Major and minor number, "27.3.1" becomes "27.3". */
  function release(version) { const value = L.version(version); return value ? value.parts.concat(0).slice(0, 2).join(".") : null; }

  // ---------- Results for every version

  /** Colour of a result. Tweaks that nobody has confirmed yet are paler. */
  function toneOf(result) { return result.kind === "tweaks" && !result.tools.length && !hasConfirmed(result) ? "maybe" : result.kind; }

  const outlooks = {};

  /** All versions of a device from old to new with their results, from the lists that are already loaded. */
  function outlook(id, withBetas) {
    const key = id + (withBetas ? "+" : ""), known = outlooks[key];
    if (known && known.revision === state.revision && known.language === Texts.language()) return known.items;
    const items = L.firmwaresFor(state.firmwares, id, withBetas).reverse().map(function (firmware) {
      const query = Object.assign(L.query(state.byId[id], firmware), { device: id });
      const result = L.evaluate(L.compatible(state.tools, state.firmwares, id, firmware), "notFound", query, state.status);
      return { firmware: firmware, version: query.osVersion, tone: toneOf(result), title: statusTitle(result) };
    });
    outlooks[key] = { revision: state.revision, language: Texts.language(), items: items };
    return items;
  }

  /** Neighbouring versions with the same result. */
  function runs(items) {
    const all = [];
    items.forEach(function (item) {
      const last = all[all.length - 1];
      if (last && last[0].title === item.title) last.push(item); else all.push([item]);
    });
    return all;
  }

  /** One coloured piece per run, as wide as it has versions. */
  function pieces(items) {
    return runs(items).map(function (run) {
      const piece = el("i", { class: run[0].tone });
      piece.style.flexGrow = run.length;
      return piece;
    });
  }

  /** Which result applies to which versions, for example "15.0 – 16.6.1". */
  function legend(items) {
    const found = {};
    runs(items).forEach(function (run) {
      const from = run[0].firmware.version, to = run[run.length - 1].firmware.version, entry = found[run[0].title] = found[run[0].title] || { tone: run[0].tone, texts: [] };
      entry.texts.push(from === to ? from : from + " – " + to);
    });
    return Object.keys(found).map(function (title) { return el("li", { class: found[title].tone }, el("strong", null, title), " ", el("span", null, found[title].texts.join(", "))); });
  }

  /** Works through a list in short steps, so the page stays responsive on old devices too. */
  function gradually(items, work, isWanted) {
    let index = 0;
    (function next() {
      const end = Date.now() + 14;
      while (index < items.length && Date.now() < end) work(items[index++]);
      if (index < items.length) setTimeout(function () { if (isWanted()) next(); }, 0);
    })();
  }

  // ---------- Selection of a device

  function deviceTitle(device) {
    const region = device.region === "US" ? t("US-Modell") : device.region === "Global" ? t("Modell außerhalb der USA") : null;
    return device.displayName + (region ? " (" + region + ")" : "");
  }

  /** Search field with suggestions. Each one shows the results for all its versions as a small strip. */
  function finder(title, choose) {
    const all = L.selectableDevices(state.devices), own = resolve(store.get("selection"));
    const input = searchField({ role: "combobox", placeholder: t("Name, Modellkennung oder Chip"), "aria-expanded": "false", "aria-controls": "devices", "aria-autocomplete": "list",
      oninput: open, onfocus: open, onclick: open, onkeydown: press, onblur: function () { setTimeout(function () { if (document.activeElement !== input) close(); }, 200); } });
    const options = el("ul", { id: "devices", class: "options", role: "listbox", "aria-label": t("Geräte"), hidden: true, onmousedown: function (event) { event.preventDefault(); } });
    let found = [], active = -1, round = 0;

    function open() {
      const search = input.value.trim(), strips = [], nodes = [], own_ = own && !search ? [own.device] : [], turn = ++round;
      const hits = all.filter(function (item) { return matches(search, item.name, [item.id, item.chip]); });
      found = [];
      function group(name, devices) {
        if (devices.length) nodes.push(el("li", { class: "group", role: "presentation" }, name));
        devices.forEach(function (device) {
          const strip = el("span", { class: "mini" }), index = found.push(device) - 1;
          strips.push([strip, device.id]);
          nodes.push(el("li", { id: "option" + index, role: "option", "aria-selected": "false", onclick: function () { pick(device); }, onmouseover: function () { if (active !== index) mark(index); } },
            el("span", null, el("strong", null, deviceTitle(device)), el("small", null, device.id + (device.chip ? " · " + device.chip : ""))), strip));
        });
      }
      group(t("Mein Gerät"), own_);
      ["iPhone", "iPad", "iPod touch"].forEach(function (name) { group(name, hits.filter(function (item) { return item.family === name; })); });
      append(clear(options), nodes.length ? nodes : [el("li", { class: "group", role: "presentation" }, t("Keine Treffer"))]);
      options.hidden = false;
      options.scrollTop = 0;
      input.setAttribute("aria-expanded", "true");
      active = -1;
      input.removeAttribute("aria-activedescendant");
      gradually(strips, function (item) { append(item[0], pieces(outlook(item[1]))); }, function () { return turn === round && options.isConnected; });
    }

    function close() {
      options.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      active = -1;
    }

    function pick(device) { input.value = ""; close(); input.blur(); choose(device); }

    function mark(index) {
      const old = options.querySelector("[aria-selected='true']"), node = options.querySelector("#option" + index);
      if (old) old.setAttribute("aria-selected", "false");
      active = index;
      node.setAttribute("aria-selected", "true");
      input.setAttribute("aria-activedescendant", node.id);
    }

    function press(event) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (options.hidden) open();
        if (!found.length) return;
        mark(event.key === "ArrowDown" ? (active + 1) % found.length : active <= 0 ? found.length - 1 : active - 1);
        const node = options.querySelector("#option" + active);
        if (node.offsetTop < options.scrollTop) options.scrollTop = node.offsetTop;
        if (node.offsetTop + node.offsetHeight > options.scrollTop + options.clientHeight) options.scrollTop = node.offsetTop + node.offsetHeight - options.clientHeight;
      } else if (event.key === "Enter") {
        event.preventDefault();
        const device = found[active] || (input.value.trim() && found[0]);
        if (device) pick(device);
      } else if (event.key === "Escape") {
        input.value = "";
        close();
      }
    }

    return el("div", { class: "finder" }, el("label", { for: "search" }, title), el("div", { class: "field" }, icon("search"), input), options);
  }

  // ---------- Selection of a version

  /** As a list, step by step, or by dragging along the coloured strip. */
  function versionPicker(id, start, isOwn, preview, commit) {
    const device = state.byId[id], reported = isOwn && device.family === "iPhone" ? release(browserVersion()) : null;
    const select = el("select", { id: "version", onchange: function () { show(indexOf(select.value)); commit(); } });
    const slider = el("input", { type: "range", id: "slider", min: "0", step: "1", "aria-label": t("Version"), oninput: function () { show(Number(slider.value)); }, onchange: function () { commit(); } });
    const track = el("div", { class: "track", "aria-hidden": "true" }), flag = el("span"), needle = el("div", { class: "needle", "aria-hidden": "true" }, flag), key = el("ul", { class: "key" });
    const area = el("div", { class: "slider" }, track, slider, needle), betas = el("input", { type: "checkbox", id: "betas", onchange: function () { fill(); commit(); } });
    const older = stepper("older", t("Ältere Version"), -1), newer = stepper("newer", t("Neuere Version"), 1);
    let items = [], index = -1, touch = null;
    betas.checked = Boolean(start) && !L.isPublicRelease(start);

    function stepper(symbol, title, change) { return el("button", { type: "button", class: "step", "aria-label": title, onclick: function () { show(index + change); commit(); } }, icon(symbol)); }
    function indexOf(wanted) { return items.findIndex(function (item) { return item.firmware.key === wanted; }); }
    function name(item) { return item.firmware.os + " " + item.firmware.version; }

    function show(next) {
      index = Math.max(0, Math.min(items.length - 1, next));
      const item = items[index], middle = (index + .5) / items.length;
      slider.value = index;
      slider.setAttribute("aria-valuetext", name(item) + " (" + item.firmware.build + "), " + item.title);
      select.value = item.firmware.key;
      place(needle, middle);
      flag.textContent = item.firmware.version;
      // The label moves along without ever leaving the strip.
      flag.style.transform = "translateX(" + -middle * 100 + "%)";
      older.disabled = index === 0;
      newer.disabled = index === items.length - 1;
      preview(item.firmware);
    }

    function options(label, group) {
      return group.length > 0 && el("optgroup", { label: label }, group.map(function (item) {
        return el("option", { value: item.firmware.key }, name(item) + " (" + item.firmware.build + ")" + (item.firmware.released ? " · " + day(item.firmware.released) : ""));
      }));
    }

    function fill() {
      const wanted = items[index] ? items[index].firmware : start, majors = [];
      items = outlook(id, betas.checked);
      items.forEach(function (item) {
        const major = item.version ? item.version.major : "?", last = majors[majors.length - 1];
        if (last && last.major === major) last.items.push(item); else majors.push({ major: major, items: [item] });
      });
      const likely = items.filter(function (item) { return reported && release(item.firmware.version) === reported; }).reverse();
      append(clear(track), majors.map(function (group) {
        const node = el("div", null, el("div", { class: "bars" }, pieces(group.items)), el("span", null, group.major));
        node.style.flexGrow = group.items.length;
        return node;
      }));
      append(clear(select), [options(t("Vermutlich deine Version"), likely)].concat(majors.reverse().map(function (group) {
        return options("iOS " + group.major, group.items.filter(function (item) { return likely.indexOf(item) < 0; }).reverse());
      })));
      append(clear(key), legend(items));
      slider.max = items.length - 1;
      let next = wanted ? indexOf(wanted.key) : likely.length ? items.indexOf(likely[0]) : items.length - 1;
      // A beta that is no longer in the list: the last version before it.
      if (next < 0) { const own = L.version(wanted.version, wanted.beta); next = items.filter(function (item) { return own && item.version && L.compare(item.version, own) <= 0; }).length - 1; }
      show(next);
    }

    // The whole strip can be dragged. Vertical movements keep scrolling the page.
    function spot(event) { const box = track.getBoundingClientRect(); return Math.floor((event.clientX - box.left) / box.width * items.length); }
    if (window.PointerEvent) {
      area.classList.add("draggable");
      area.addEventListener("pointerdown", function (event) {
        if (event.button) return;
        touch = { x: event.clientX, from: index, isMoving: event.pointerType === "mouse" };
        if (area.setPointerCapture) area.setPointerCapture(event.pointerId);
        if (touch.isMoving) { event.preventDefault(); slider.focus({ preventScroll: true }); show(spot(event)); }
      });
      area.addEventListener("pointermove", function (event) {
        if (!touch || (!touch.isMoving && Math.abs(event.clientX - touch.x) < 4)) return;
        touch.isMoving = true;
        show(spot(event));
      });
      area.addEventListener("pointerup", function (event) {
        if (!touch) return;
        const from = touch.from;
        touch = null;
        show(spot(event));
        if (index !== from) commit();
      });
      area.addEventListener("pointercancel", function () { if (touch) { const from = touch.from; touch = null; show(from); } });
    }

    fill();
    return { refresh: fill, node: el("section", { class: "night versions" }, el("div", { class: "wrap" }, area, key,
      el("div", { class: "choose" }, el("label", { for: "version" }, t("Version")), el("div", { class: "stepped" }, older, select, newer), el("label", { class: "check" }, betas, t("Betas und unveröffentlichte Builds"))))) };
  }

  // ---------- Result

  function toolURL(tool) { return "#/tools/" + encodeURIComponent(tool.name); }

  function noteView(tool) {
    const note = L.note(state.status, tool.name);
    return note && warning(local(note.text));
  }

  /** Notes from AppleDB contain simple Markdown. Links in them are removed, only checked links are shown. */
  function appleDBNote(tool) {
    if (!tool.notes) return null;
    return el("p", null, t("Hinweis von AppleDB (englisch)") + ": ", el("span", { lang: "en" }, tool.notes.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__|`)/g, "")));
  }

  function websiteLink(tool) {
    const url = L.website(state.status, tool);
    if (url) return external(t("Offizielle Website"), url);
    return !tool.website ? t("AppleDB nennt für dieses Tool keine Website.") : !L.webURL(tool.website) ? t("Die Website ist nur unverschlüsselt (HTTP) erreichbar und wird deshalb nicht verlinkt.")
      : t("AppleDB nennt eine Website. Sie ist nicht erreichbar oder nicht als sicher geprüft und wird deshalb nicht verlinkt.");
  }

  /** Official website and guides of a tool. */
  function toolLinks(tool, guides, noGuideText) {
    return [["globe", websiteLink(tool)]].concat(guides.length ? guides.map(function (guide) { return ["book", external(t("Anleitung: %@", guide.title), L.guideURL(guide.url))]; }) : [["book", noGuideText]]);
  }

  function toolBox(tool, query) {
    const guides = L.usableGuides(state.status, L.guidesFor(tool, query.device, query.build));
    return box(el("h3", null, tool.name, tool.latest && [" ", el("small", null, tool.latest)]), el("p", null, toolTag(tool), " ", kindText(L.kind(tool.type))), noteView(tool), appleDBNote(tool),
      symbolList(toolLinks(tool, guides, t("Für diese Kombination verlinkt AppleDB keine Anleitung.")).concat([["list", el("a", { href: toolURL(tool) }, t("Ablauf und Risiken"))]])));
  }

  function tweakBox(option) {
    const levels = { confirmed: ["jailbreakable", "check", t("Von Testern bestätigt")], untested: ["maybe", "partial", t("Laut Entwickler unterstützt, nicht bestätigt")], experimental: ["inDevelopment", "flask", t("Nur experimentell")] }, level = levels[option.level];
    return box(el("h3", null, option.tool.name), el("p", null, el("span", { class: "tag " + level[0] }, icon(level[1]), level[2]), " ", t("Tweaks ohne Jailbreak")), p(local(option.tool.text)),
      symbolList([["code", external(t("Projekt auf GitHub"), L.primarySourceURL(option.tool.url))]]),
      p(t("Angaben des Entwicklers %@, nicht unabhängig geprüft. Stand: %@", option.tool.developer, day(option.tool.date)), "muted"));
  }

  /** What Apple fixed after the checked version for one protection layer. */
  function layerFixes(name, advisories) {
    const lines = [];
    advisories.forEach(function (advisory) {
      const hits = advisory.fixes.filter(function (fix) { return L.concerns(fix.kind, name); }), ids = function (isUnnamed) {
        return hits.filter(function (fix) { return (fix.kind === "kernelProtection") === isUnnamed; }).map(function (fix) { return fix.cve; });
      }, named = ids(false), unnamed = ids(true);
      if (named.length) lines.push(name === "Kernel" ? t("In iOS %@ von Apple geschlossene Kernel-Lücken: %lld. Liste unten.", advisory.version, named.length) : t("In iOS %@ von Apple geschlossen: %@", advisory.version, joined(named)));
      if (unnamed.length) lines.push(t("In iOS %@ von Apple geschlossen: %@. Es geht um Kernel-Speicherschutz, diese Schicht nennt Apple dabei nicht.", advisory.version, joined(unnamed)));
    });
    return lines.map(function (line) { return p(line); });
  }

  /** The part before the colon, for example "Terminus". Each origin only once. */
  function evidence(entry, layer) {
    return joined(entry.sources.filter(function (source) { return layer.sources.indexOf(source.id) >= 0; }).map(function (source) { return local(source.title).split(":")[0]; })
      .filter(function (name, index, all) { return all.indexOf(name) === index; }));
  }

  function layerBox(entry, query) {
    if (!entry.layers || !entry.layers.length) return null;
    const states = { documented: ["jailbreakable", "check", t("Belegt")], partial: ["inDevelopment", "partial", t("Teilweise belegt")], unverified: ["unknown", "unverified", t("Nicht überprüfbar")] };
    const items = L.assessments(entry, query), advisories = query.osVersion ? L.later(state.cves, query.osVersion) : [];
    const open = (items || []).filter(function (item) { return item.state !== "documented"; }).map(function (item) { return item.layer.name; });
    return box(heading("h3", "shield", t("Schutzschichten")), p(t("Für einen Jailbreak reicht Kernel-Zugriff allein nicht. Hier steht, was für diesen Chip belegt ist.")),
      !items && p(t("Der Chip ist nicht bekannt. Die Schutzschichten lassen sich deshalb nicht zuordnen.")),
      open.length > 0 && warning(t("Umgehung nicht vollständig belegt: %@", joined(open))),
      (items || []).map(function (item) {
        const look = states[item.state];
        return [el("h4", null, item.layer.name + " ", el("span", { class: "tag " + look[0] }, icon(look[1]), look[2])), p(local(item.layer.role), "muted"), p(local(item.text)),
          layerFixes(item.layer.name, advisories), p(t("Belege: %@", evidence(entry, item.layer)), "muted")];
      }));
  }

  function entryBoxes(entries, query) {
    return entries.map(function (entry) {
      return [
        box(heading("h3", "code", entry.title), p(t("iOS %@ bis %@", entry.minVersion, entry.maxVersion), "muted"), p(local(entry.text)),
          entry.supported && entry.supported.length > 0 && p(L.hasTarget(entry.supported, query.device, query.build) ? t("Dieses Gerät mit diesem Build steht in der Gerätetabelle der Entwickler.")
            : t("Dieses Gerät mit diesem Build fehlt in der Gerätetabelle der Entwickler.")),
          p(t("Stand: %@", day(entry.date)), "muted")),
        layerBox(entry, query),
        box(heading("h3", "book", t("Quellen")), p(t("Nur Apple und die Repositories der Entwickler. Entwicklerangaben sind nicht unabhängig geprüft.")),
          list(entry.sources.map(function (source) { return external(local(source.title), L.primarySourceURL(source.url)); })))
      ];
    });
  }

  function advisoryBox(query) {
    const own = query.osVersion;
    if (!own || !state.cves.some(function (item) { return L.version(item.version).major === own.major; })) return null;
    const later = L.later(state.cves, own), relevant = later.filter(function (item) { return item.fixes.length; });
    const open = uncheckedVersions(query).filter(function (item) { return !later.some(function (other) { return L.compare(L.version(other.version), L.version(item.version)) === 0; }); });
    return box(heading("h3", "lock", t("Von Apple geschlossen")),
      p(relevant.length ? t("Kernel-Lücken, die Apple erst nach %@ geschlossen hat. Ob es dafür einen öffentlichen Exploit gibt, sagt das nicht.", query.version)
        : t("Für neuere Versionen als %@ nennt Apple bisher keine Kernel-Lücken.", query.version)),
      relevant.map(function (advisory) {
        const url = L.appleSupportURL(advisory.url);
        return el("details", null, el("summary", null, "iOS " + advisory.version + ": " + t("%lld Lücken", advisory.fixes.length)),
          list(advisory.fixes.map(function (fix) { return fix.cve + ": " + (fix.component ? fix.component + ", " : "") + fixTitle(fix.kind); }).concat(url ? [external(t("Bei Apple ansehen"), url)] : [])));
      }),
      open.map(function (item) { return p(t("Zu iOS %@ liegen in der Datenbank noch keine Angaben vor.", item.version)); }),
      p(t("Quelle: Apples Angaben in der US-Schwachstellendatenbank NVD. Stand: %@", stamp(advisoryDate())), "muted"));
  }

  function advisoryDate() {
    const live = store.get("cves.live") || {};
    return Object.keys(live).reduce(function (latest, key) { return live[key].date > latest ? live[key].date : latest; }, state.dates.cves);
  }

  function newsText(item, target) {
    switch (item.type) {
      case "jailbreak": return [t("Jailbreak verfügbar"), t("AppleDB nennt jetzt %@ für %@.", item.name, target)];
      case "partial": return [t("Teil-Jailbreak verfügbar"), t("AppleDB nennt jetzt %@ für %@. Es ist kein vollständiger Jailbreak.", item.name, target)];
      case "tweaks": return [t("Tweaks verfügbar"), t("%@ führt jetzt %@ als unterstützt. Es ist kein vollständiger Jailbreak.", item.name, target)];
      case "confirmed": return [t("Tweaks bestätigt"), t("Tester haben %@ bestätigt für %@. Es ist kein vollständiger Jailbreak.", item.name, target)];
      case "layer": return [t("Neuer Stand bei Schutzschichten"), t("Die Einschätzung zu %@ hat sich geändert für %@.", item.name, target)];
      default: return [t("Apple hat Lücken geschlossen"), t("In iOS %@ geschlossene Kernel-Lücken: %lld, darunter %@", item.name, item.cves.length, joined(item.cves.slice(0, 2)))];
    }
  }

  /** Compares with the last visit and remembers the new state. Repeated checks in one visit keep the news visible. */
  function collectNews(found, query) {
    const old = store.get("availability"), next = L.keepingUnknown(L.availability(found, query, state.status, state.cves), old);
    if (!old || old.device !== next.device || old.build !== next.build) state.news = [];
    state.news = state.news.concat(L.news(next, old));
    store.set("availability", next);
    if (found) store.set("watched", now());
  }

  function newsBox(query) {
    const target = query.deviceName + ", " + query.os + " " + query.version + " (" + query.build + ")";
    return state.news.length > 0 && el("section", { class: "notice" }, heading("h3", "bell", t("Neu seit deinem letzten Besuch")), list(state.news.map(function (item) {
      const text = newsText(item, target);
      return [el("strong", null, text[0] + ": "), text[1]];
    })));
  }

  /** An iOS update changes the version, but the saved selection can't notice that by itself. */
  function updateHint() {
    const saved = store.get("selection"), reported = browserVersion();
    if (!reported || !saved.browser || saved.browser === reported) return null;
    const hint = el("section", { class: "notice" }, p(t("Safari wurde seit deiner Auswahl aktualisiert (%@, vorher %@), vermutlich durch ein iOS-Update. Prüfe, ob deine Version noch stimmt.", reported, saved.browser)),
      el("p", { class: "actions" }, el("a", { class: "button", href: "#/my" }, icon("edit"), t("Ändern")), button("check", t("Stimmt noch"), function () {
        store.set("selection", Object.assign({}, saved, { browser: reported }));
        hint.remove();
      })));
    return hint;
  }

  function resultDetails(result, query, lookup) {
    const options = result.options.map(tweakBox), tools = result.tools.map(function (tool) { return toolBox(tool, query); }), entries = entryBoxes(result.entries, query);
    const wiki = L.wikiPage(state.status, query.version), parts = [];
    if (lookup.isSaved) parts.push(warning(t("AppleDB nicht erreichbar, gespeichertes Ergebnis")));
    switch (result.kind) {
      case "jailbreakable": parts.push(tools, options); break;
      case "tweaks": parts.push(tools, options, entries); break;
      case "inDevelopment": parts.push(options, entries); break;
      case "notJailbreakable":
        parts.push(p(t("Das kann sich ändern. Schau später noch einmal vorbei.")), warning(t("Seiten, die für diese Version trotzdem einen Jailbreak versprechen, sind meist Betrug.")));
        break;
      default:
        if (options.length || entries.length) parts.push(p(t("Unabhängig von AppleDB ist Folgendes bekannt:")), options, entries);
    }
    parts.push(advisoryBox(query));
    if (wiki) parts.push(box(heading("h3", "globe", t("Gegenlesen")), p(t("%@ führt Jailbreaks je Gerät und Version. Das Wiki wird von einer Community gepflegt und zählt hier nicht als Beleg.", state.status.wiki.name)),
      symbolList([["globe", external(t("Seite im Wiki öffnen"), wiki)]])));
    return parts;
  }

  function setTone(tone) {
    document.body.className = tone && tone !== "busy" ? "toned " + tone : "";
    Texts.tint();
  }

  /** Coloured area at the top of every page. */
  function hero(content, picture, style) { return el("section", { class: "hero " + (picture ? style || "" : "low") }, el("div", { class: "wrap" }, el("div", { class: "say" }, content), picture && el("div", { class: "stage" }, picture))); }

  /** Big words fill the width of their column and stay on one line, whatever their length. */
  function fit() {
    document.querySelectorAll(".fit").forEach(function (node) {
      node.style.fontSize = "";
      const room = node.clientWidth, needed = node.firstChild.offsetWidth;
      if (needed > room) node.style.fontSize = Math.floor(parseFloat(getComputedStyle(node).fontSize) * room / needed * 10) / 10 + "px";
    });
  }

  /** A device with version, result and details. `mode` is "own" for the saved device, "edit" while choosing it, or "check". */
  function explorer(mode, id, firmware) {
    const isOwn = mode === "own", drawing = Icons.device(), facts = el("ul", { class: "facts" }), status = el("div", { class: "status", role: "status" }), details = el("div", { class: "wrap" });
    const save = el("button", { type: "button", class: "primary", onclick: function () {
      store.set("selection", { device: id, build: target.firmware.key, browser: browserVersion() });
      state.news = [];
      go("#/");
    } });
    let target = null, isBusy = false;

    function judge() {
      const lookup = state.lookup || { isSaved: true }, hasList = lookup.isLive || lookup.isSaved, query = target.query;
      const found = hasList ? L.compatible(state.tools, state.firmwares, id, target.firmware) : null, result = L.evaluate(found, hasList ? "notFound" : lookup.reason, query, state.status);
      result.code = lookup.code;
      result.found = found;
      return result;
    }

    function paint(tone, title, sentence) {
      const query = target.query, version = query.os + " " + query.version;
      setTone(tone);
      drawing.set(target.device.name, tone, SIGNS[tone], [version]);
      status.className = "status " + tone;
      append(clear(status), [el("h2", { class: "fit" }, el("span", null, title)), p(sentence)]);
      if (status.isConnected) fit();
      append(clear(facts), [["tag", version + " (" + query.build + ")"], ["phone", id], ["chip", query.chip || t("Nicht bekannt")]].map(function (item) { return el("li", null, icon(item[0]), item[1]); }));
      append(clear(save), [icon("check"), t("Mein Gerät hat %@", version)]);
    }

    function preview(next) {
      target = resolve({ device: id, build: next.key });
      if (isBusy) return;
      const result = judge();
      paint(toneOf(result), statusTitle(result), statusSentence(result));
    }

    function show() {
      const result = judge(), query = target.query;
      if (isOwn) collectNews(state.lookup.isLive ? result.found : null, query);
      paint(toneOf(result), statusTitle(result), statusSentence(result));
      append(clear(details), [isOwn && newsBox(query), isOwn && updateHint(),
        el("div", { class: "fresh" }, state.lookup.date && updated(state.lookup.date), button("refresh", t("Erneut prüfen"), function () { run(true); }, "quiet")), resultDetails(result, query, state.lookup)]);
    }

    /** After a new version was chosen. The address changes too, so every result can be bookmarked or shared. */
    function commit() {
      if (isOwn) go(checkURL(target.device, target.firmware), "slider");
      if (mode !== "check") return;
      replaceAddress(checkURL(target.device, target.firmware));
      run(false);
    }

    async function run(force) {
      if (isBusy) return;
      const isFresh = !force && state.lookup && state.lookup.isLive && age(state.lookup.date) < 5 * MINUTE;
      isBusy = true;
      if (!isFresh) {
        paint("busy", t("Wird geprüft …"), t("Abfrage bei AppleDB"));
        clear(details);
        await refreshForCheck(force);
      } else await null;
      isBusy = false;
      if (!status.isConnected) return;
      picker.refresh();
      show();
      addAdvisories(false);
    }

    /** Adds CVE numbers of versions that are newer than the saved list. */
    async function addAdvisories(isNewVersion) {
      const query = target.query, hasChanged = await refreshAdvisories(query);
      if ((hasChanged || isNewVersion) && status.isConnected && !isBusy && target.query === query) show();
    }

    const picker = versionPicker(id, firmware, mode !== "check", preview, commit);
    current.refresh = picker.refresh;
    if (mode !== "edit") {
      current.newVersions = function () { addAdvisories(true); };
      current.recheck = function () { if (age(state.lookup && state.lookup.date) > 15 * MINUTE) run(false); };
      run(false);
    }
    return [
      hero([mode !== "own" && finder(mode === "edit" ? t("Anderes Gerät") : t("Gerät suchen"), function (device) { go(mode === "edit" ? "#/my/" + device.id : "#/check/" + device.id); }),
        el("h1", { tabindex: "-1", class: "device" }, deviceTitle(state.byId[id])), facts, status,
        mode !== "check" && el("p", { class: "actions" }, isOwn ? el("a", { class: "button quiet", href: "#/my" }, icon("edit"), t("Ändern")) : save)], drawing.node, "result"),
      picker.node,
      mode === "edit" ? el("div", { class: "wrap" }, symbolList([["info", t("Entscheidend ist der genaue Build. Du findest ihn unter Einstellungen > Allgemein > Info, wenn du auf die Versionsnummer tippst.")],
        ["lock", t("Deine Auswahl bleibt in diesem Browser und wird nirgendwohin gesendet.")]])) : details
    ];
  }

  // ---------- The big picture: every device and every version

  function numeric(version) { const match = /^\d+(\.\d+)*/.exec(version || ""); return match && match[0]; }

  /** One column of equal width per major version, its versions spread evenly inside. Positions go from 0 to 1. */
  function scale(family) {
    const columns = {}, spots = {};
    state.firmwares.forEach(function (item) {
      const version = numeric(item.version);
      if (!version || !L.isPublicRelease(item) || !item.devices.some(function (id) { const device = state.byId[id]; return device && (family ? device.family === family : device.family); })) return;
      const major = parseInt(version, 10);
      (columns[major] = columns[major] || {})[version] = true;
    });
    const majors = Object.keys(columns).map(Number).sort(function (a, b) { return a - b; });
    majors.forEach(function (major, column) {
      const versions = Object.keys(columns[major]).sort(function (a, b) { return L.compare(L.version(a), L.version(b)); });
      versions.forEach(function (version, index) { spots[version] = [(column + index / versions.length) / majors.length, (column + (index + 1) / versions.length) / majors.length]; });
    });
    return { majors: majors, spots: spots };
  }

  function axis(majors) { return el("div", { class: "axis", "aria-hidden": "true" }, majors.map(function (major) { return el("span", null, major); })); }

  /** Models that only differ in their radio or storage share a row, unless their results differ. */
  function plainName(name) { return name.replace(/ Wi-Fi( \+ (Cellular|3G))?/, "").replace(/ \((CDMA|GSM|GSM, 2012|China mainland|MM|VZ|TD-LTE|Mid 2012|1TB|1 or 2 TB|US|Global)\)$/, ""); }

  function overview() {
    const readout = el("p", { class: "readout" }), columns = el("div"), rows = el("div", { class: "rows" }), choices = el("div", { class: "switch", role: "group" });
    let round = 0;

    function explain(item, device) {
      append(clear(readout), item ? [el("span", { class: "dot " + item.tone }), el("strong", null, device + ", " + item.firmware.os + " " + item.firmware.version + ":"), " " + item.title] : [t("Fahr über die Balken oder tippe auf eine Stelle.")]);
    }

    function draw() {
      const turn = ++round, family = state.family, grid = scale(family), names = {}, groups = [];
      append(clear(choices), ["iPhone", "iPad", "iPod touch"].map(function (name) { return el("button", { type: "button", "aria-pressed": String(name === family), onclick: function () { state.family = name; draw(); } }, name); }));
      append(clear(columns), [axis(grid.majors)]);
      clear(rows);
      explain();
      gradually(L.selectableDevices(state.devices).filter(function (device) { return device.family === family; }), function (device) {
        const items = outlook(device.id).filter(function (item) { return grid.spots[numeric(item.firmware.version)]; }), parts = runs(items), name = plainName(device.name);
        if (!items.length) return;
        const signature = name + parts.map(function (run) { return run[0].tone + run[0].version.major + run[run.length - 1].version.major; }).join();
        if (names[signature]) return;
        names[signature] = true;
        groups.push(name);
        row(device, (groups.filter(function (other) { return other === name; }).length > 1 ? device.name : name).replace("generation", "gen."), items, parts, grid);
      }, function () { return turn === round && rows.isConnected; });
    }

    function row(device, name, items, parts, grid) {
      function start(item) { return grid.spots[numeric(item.firmware.version)][0]; }
      function end(item) { return grid.spots[numeric(item.firmware.version)][1]; }
      function under(event) {
        const box = line.getBoundingClientRect(), x = (event.clientX - box.left) / box.width;
        return x < start(items[0]) || x > end(items[items.length - 1]) ? null : items.filter(function (item) { return start(item) <= x; }).pop();
      }
      const line = el("div", { class: "line", onmousemove: function (event) { explain(under(event), name); }, onclick: function (event) { const item = under(event); go("#/check/" + device.id + (item ? "/" + encodeURIComponent(item.firmware.key) : "")); } },
        parts.map(function (run, index) { const from = start(run[0]), to = parts[index + 1] ? start(parts[index + 1][0]) : end(run[run.length - 1]); return place(el("i", { class: run[0].tone }), from, to - from); }));
      rows.appendChild(el("div", { class: "row" }, el("a", { href: "#/check/" + device.id }, name), line));
    }

    draw();
    const old = current.refresh;
    current.refresh = function () { if (old) old(); draw(); };
    return el("section", { class: "night overview" }, el("div", { class: "wrap" },
      el("div", { class: "headline" }, el("h2", null, t("Jedes Gerät, jede Version")), choices),
      el("ul", { class: "key" }, [["jailbreakable", t("Jailbreakbar")], ["tweaks", t("Tweaks möglich")], ["maybe", t("Tweaks evtl. möglich")], ["inDevelopment", t("In Entwicklung")], ["notJailbreakable", t("Nicht jailbreakbar")]]
        .map(function (item) { return el("li", { class: item[0] }, el("strong", null, item[1])); })),
      el("div", { class: "scale" }, readout, columns), rows));
  }

  // ---------- Pages

  function checkURL(device, firmware) { return "#/check/" + device.id + "/" + encodeURIComponent(firmware.key); }

  /** One real example per result, looked up in the current lists. If no device fits any more, its place stays empty. */
  const EXAMPLES = [["notJailbreakable", "iPad17,1", "iPad16,3", "iPad11,6"], ["tweaks", "iPhone17,1", "iPhone18,4", "iPhone16,1"], ["jailbreakable", "iPhone12,1", "iPhone14,5", "iPhone10,3"],
    ["maybe", "iPhone18,1", "iPhone17,3", "iPhone15,4"], ["inDevelopment", "iPad12,1", "iPad13,18", "iPad15,7"]];

  function family() {
    return el("div", { class: "family" }, EXAMPLES.map(function (example) {
      for (const id of example.slice(1)) {
        const item = state.byId[id] && outlook(id).filter(function (item) { return item.tone === example[0]; }).pop();
        if (!item) continue;
        const drawing = Icons.device(), name = plainName(state.byId[id].name), version = item.firmware.os + " " + item.firmware.version;
        drawing.set(name, item.tone, SIGNS[item.tone], [name, version]);
        return el("a", { href: checkURL({ id: id }, item.firmware), "aria-label": name + ", " + version + ": " + item.title }, drawing.node);
      }
    }));
  }

  /** The question, the search field, some devices with their results and the big picture. */
  function welcome(title, lead, choose) {
    return [el("section", { class: "hero start" }, el("div", { class: "wrap" }, el("h1", { tabindex: "-1" }, title), el("div", { class: "ask" }, finder(t("Gerät suchen"), choose), p(lead, "lead")), family())), overview()];
  }

  function myPage(id, isEditing) {
    const saved = resolve(store.get("selection")), title = t("Mein Gerät");
    if (saved && !isEditing) {
      return { title: title, content: [explorer("own", saved.query.device, saved.firmware),
        /iPhone|iPad|Macintosh/.test(navigator.userAgent) && /Safari\//.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent) && el("div", { class: "wrap" }, el("p", { class: "muted" }, icon("bookmark"),
          t("Safari löscht gespeicherte Daten nach etwa einer Woche ohne Besuch. Tipp: Setze ein Lesezeichen auf dieses Ergebnis, dann bleibt deine Auswahl erhalten:"), " ",
          el("a", { href: checkURL(saved.device, saved.firmware) }, t("Ergebnis öffnen"))))] };
    }
    const chosen = id || (saved && saved.query.device);
    if (state.byId[chosen] && outlook(chosen).length) return { title: title, content: explorer("edit", chosen, saved && saved.query.device === chosen ? saved.firmware : null) };
    return { title: title, content: welcome(t("Kannst du dein iPhone jailbreaken?"), t("Such dein Gerät und stell deine Version ein. Das Ergebnis siehst du sofort, und beim nächsten Besuch prüft die Seite von selbst."), function (device) { go("#/my/" + device.id); }) };
  }

  /** The address contains device and build, so a result can be bookmarked or shared. */
  function checkPage(id, key) {
    const resolved = id && resolve({ device: id, build: key }), isKnown = id && state.byId[id] && outlook(id).length > 0;
    function choose(device) { go("#/check/" + device.id); }
    if (resolved || (isKnown && !key)) return { title: t("Prüfen"), content: explorer("check", id, resolved ? resolved.firmware : null) };
    if (!id) return { title: t("Prüfen"), content: welcome(t("Jedes Gerät prüfen"), t("Zum Beispiel vor einem Kauf: Such ein Modell und zieh den Regler über die Versionen."), choose) };
    const drawing = Icons.device();
    drawing.set(id, "unknown", SIGNS.unknown, []);
    return { title: t("Prüfen"), tone: "unknown", content: hero([finder(t("Gerät suchen"), choose), el("div", { class: "status unknown", role: "status" }, el("h1", { tabindex: "-1", class: "fit" }, el("span", null, t("Unbekannt"))), p(reasonText("notFound")))], drawing.node, "result") };
  }

  /** Versions a tool supports, as pieces of the shared scale. Unknown builds, for example for Apple TV, are left out. */
  function coverage(tool, grid) {
    const spots = [], merged = [];
    tool.compatibility.forEach(function (block) {
      block.firmwares.forEach(function (build) { const spot = grid.spots[numeric(state.byBuild[build])]; if (spot) spots.push(spot); });
    });
    spots.sort(function (a, b) { return a[0] - b[0]; }).forEach(function (spot) {
      const last = merged[merged.length - 1];
      if (last && spot[0] <= last[1] + .004) last[1] = Math.max(last[1], spot[1]); else merged.push(spot.slice());
    });
    return merged;
  }

  function coverageLine(tool, grid) { return el("div", { class: "line", "aria-hidden": "true" }, coverage(tool, grid).map(function (spot) { return place(el("i", { class: toolTone(tool) }), spot[0], spot[1] - spot[0]); })); }

  /** Same colours as the results: a jailbreak, a partial one, or only a building block. */
  function toolTone(tool) { return L.isExploitOnly(state.status, tool.name) ? "unknown" : L.isPartial(state.status, tool.name) ? "tweaks" : "jailbreakable"; }

  function toolsPage() {
    const rows = el("ul", { class: "rows" }), count = el("p", { class: "readout", role: "status" }), filters = el("div", { class: "switch", role: "group", "aria-label": t("Typ") }), order = el("div", { class: "switch", role: "group", "aria-label": t("Sortierung") });
    const grid = scale(), search = searchField({ value: state.search, placeholder: t("Name des Tools"), oninput: update }), ends = {};
    state.tools.forEach(function (tool) { const pieces = coverage(tool, grid); ends[tool.name] = pieces.length ? pieces[pieces.length - 1][1] : 0; });
    function choices(node, items, value, action) { append(clear(node), items.map(function (item) { return el("button", { type: "button", "aria-pressed": String(item[0] === value), onclick: function () { action(item[0]); update(); } }, item[1]); })); }
    function update() {
      state.search = search.value;
      choices(filters, [["", t("Alle")], ["untethered", "Untethered"], ["semi-untethered", "Semi-untethered"], ["semi-tethered", "Semi-tethered"], ["tethered", "Tethered"]], state.type, function (value) { state.type = value; });
      choices(order, [["version", t("Neueste zuerst")], ["name", "A–Z"]], state.sort, function (value) { state.sort = value; });
      const found = state.tools.filter(function (tool) { return matches(state.search, tool.name, tool.alias) && (!state.type || (L.kind(tool.type) === state.type && !L.isExploitOnly(state.status, tool.name))); })
        .sort(function (a, b) { return (state.sort === "version" && ends[b.name] - ends[a.name]) || L.compareNames(a.name, b.name); });
      clear(count).textContent = t("%lld Einträge", found.length);
      append(clear(rows), found.map(function (tool) {
        return el("li", { class: "row" }, el("a", { href: toolURL(tool) }, tool.name), el("span", { class: "range" }, toolTag(tool), " ", L.versionRange(tool)), coverageLine(tool, grid));
      }));
    }
    update();
    return { title: "Tools", content: [
      hero([el("h1", { tabindex: "-1" }, "Tools"),
        el("div", { class: "ask" }, el("div", { class: "finder" }, el("label", { for: "search" }, t("Tool suchen")), el("div", { class: "field" }, icon("search"), search)),
          p(t("Alle bekannten Jailbreaks und wofür sie gemacht sind. Der Balken zeigt die unterstützten iOS-Versionen."), "lead")),
        el("div", { class: "headline" }, filters, order)]),
      el("section", { class: "night overview tools" }, el("div", { class: "wrap" }, el("div", { class: "scale" }, count, axis(grid.majors)), rows, updated(state.dates.tools)))] };
  }

  /** Devices and versions of one group. Unknown builds, for example for Apple TV, stay visible as build numbers. */
  function combination(block) {
    const versions = {};
    block.firmwares.forEach(function (build) {
      const version = state.byBuild[build] || "";
      (versions[version] = versions[version] || []).push(build);
    });
    const sorted = Object.keys(versions).sort(function (a, b) {
      const l = L.version(a), r = L.version(b);
      return !l ? 1 : !r ? -1 : L.compare(r, l) || (a > b ? -1 : 1);
    });
    return el("details", null, el("summary", null, t("%lld Geräte", block.devices.length) + ", " + t("%lld Builds", block.firmwares.length)),
      el("h4", null, t("Geräte")), list(block.devices.map(function (id) { return state.byId[id] && state.byId[id].name !== id ? state.byId[id].name + " (" + id + ")" : id; })),
      el("h4", null, t("Versionen")), list(sorted.map(function (version) { return (version || t("Weitere Builds")) + " (" + versions[version].join(", ") + ")"; })));
  }

  function toolPage(name) {
    const tool = state.tools.filter(function (item) { return item.name === name; })[0];
    if (!tool) return null;
    const range = L.versionRange(tool), guides = L.usableGuides(state.status, L.linkedGuides(tool)), isExploit = L.isExploitOnly(state.status, tool.name), grid = scale();
    function step(title, text) { return [el("strong", null, title), text]; }
    return { title: tool.name, content: [
      hero([el("p", { class: "path" }, el("a", { href: "#/tools" }, icon("back"), t("Alle Tools"))), el("h1", { tabindex: "-1", class: "fit" }, el("span", null, tool.name)), el("p", { class: "lead" }, toolTag(tool), " ", kindText(L.kind(tool.type))),
        el("ul", { class: "facts" }, [tool.latest && ["tag", t("Aktuelle Version: %@", tool.latest)], range && ["phone", t("Versionen: %@", range)]].filter(Boolean).map(function (item) { return el("li", null, icon(item[0]), item[1]); }))]),
      coverage(tool, grid).length > 0 && el("section", { class: "night overview single", "aria-hidden": "true" }, el("div", { class: "wrap" }, axis(grid.majors), coverageLine(tool, grid))),
      el("div", { class: "wrap" },
        (L.note(state.status, tool.name) || tool.notes) && box(heading("h2", "info", t("Hinweise")), noteView(tool), appleDBNote(tool)),
        box(heading("h2", "link", t("Offizielle Links")), symbolList(toolLinks(tool, guides, t("AppleDB verlinkt hierfür keine Anleitung."))),
          guides.some(function (guide) { return !L.isRestricted(guide); }) && p(t("Nicht jede Anleitung ist auf Geräte eingegrenzt. Prüfe dort zuerst, ob sie für deine Version gilt."), "muted")),
        !isExploit && [box(heading("h2", "list", t("So geht’s")), el("ol", { class: "steps" }, [
          step(t("Backup machen"), t("Sichere dein Gerät vollständig in iCloud oder auf einem Computer.")),
          step(t("Kompatibilität prüfen"), t("Vergleiche Modell und Build genau. Schon eine andere Build-Nummer kann nicht unterstützt sein.")),
          step(t("Offizielle Seite öffnen"), t("Nutze nur die hier verlinkten Adressen, keine Suchtreffer oder Videos.")),
          step(t("Anleitung befolgen"), t("Die genauen Schritte für %@ stehen in der offiziellen Anleitung.", tool.name))
        ].map(function (item) { return el("li", null, item); }))),
        box(heading("h2", "warning", t("Risiken")), symbolList([["shield", t("Sicherheit: Ein Jailbreak schwächt Schutzfunktionen von iOS.")], ["card", t("Banking-Apps: Manche Apps starten danach nicht mehr oder sperren Funktionen.")],
          ["database", t("Datenverlust: Geht etwas schief, musst du das Gerät eventuell wiederherstellen.")], ["refresh", t("Updates: Ein iOS-Update entfernt den Jailbreak, und ein Zurück ist meist nicht möglich.")]]),
        warning(t("Vorsicht vor Seiten, die Geld, Umfragen oder Profile für einen Jailbreak verlangen.")))],
        box(heading("h2", "phone", t("Unterstützte Kombinationen")), p(t("Jede Gruppe gilt für sich. Ob dein Gerät mit deinem Build passt, zeigt „Prüfen“.")), tool.compatibility.map(combination)))
    ] };
  }

  function choice(id, title, value, options, action) {
    return el("div", { class: "setting" }, el("span", { id: id }, title), el("div", { class: "switch", role: "group", "aria-labelledby": id }, options.map(function (option) {
      return el("button", { type: "button", value: option[0], "aria-pressed": String(option[0] === value), onclick: function () { action(option[0]); drawFrame(); render(true); } }, option[1]);
    })));
  }

  function infoPage() {
    function redraw() { if (current.path === "#/info") render(true); }
    function row(title, value) { return el("tr", null, el("th", { scope: "row" }, title), el("td", null, value)); }
    return { title: "Info", content: [
      hero([el("h1", { tabindex: "-1" }, "Info"), p(t("JailCheck informiert nur. Die Seite enthält keine Exploits, führt keinen Jailbreak aus und lädt keine IPAs."), "lead")]),
      el("div", { class: "wrap" },
        box(heading("h2", "sun", t("Darstellung")),
          choice("theme", t("Erscheinungsbild"), Texts.theme(), [["system", t("Automatisch")], ["light", t("Hell")], ["dark", t("Dunkel")]], Texts.setTheme),
          choice("language", t("Sprache"), Texts.choice(), [["system", t("Automatisch")], ["de", "Deutsch"], ["en", "English"]], Texts.setLanguage)),
        box(heading("h2", "database", t("Daten")),
          p(t("Beim Öffnen gleicht die Seite Jailbreaks, Bewertungen, Gerätetabellen, neue Versionen und CVE-Nummern automatisch ab.")),
          state.syncFailed && !state.isSyncing && warning(t("Nicht alle Quellen waren erreichbar oder lesbar. Dort gilt der letzte Stand.")),
          el("table", null, el("tbody", null, row(t("Zuletzt abgeglichen"), stamp(state.dates.sync)), row(t("Mein Gerät zuletzt geprüft"), stamp(store.get("watched"))), row(t("Geräte"), stamp(state.dates.devices)),
            row("Tools", stamp(state.dates.tools)), row("Firmwares", stamp(state.dates.firmwares)), row(t("CVE-Nummern"), stamp(advisoryDate())), row(t("Eigene Bewertungen"), day(state.rawStatus.updated)))),
          el("p", { class: "actions" },
            button("refresh", state.isSyncing ? t("Wird geladen …") : t("Alles aktualisieren"), function () { sync(true).then(redraw); redraw(); }, null, state.isSyncing),
            button("download", state.isLoadingList ? t("Wird geladen …") : t("Alle Firmwares laden (3,4 MB)"), function () {
              state.isLoadingList = true;
              state.listError = null;
              loadAllFirmwares().catch(function (error) { state.listError = reasonText(error.reason || "invalidResponse", error.code); }).then(function () { state.isLoadingList = false; redraw(); });
              redraw();
            }, "quiet", state.isLoadingList),
            button("trash", t("Gespeicherte Daten löschen"), function () {
              if (!window.confirm(t("Auswahl, Einstellungen und geladene Listen in diesem Browser löschen?"))) return;
              store.clear();
              location.hash = "#/";
              location.reload();
            }, "quiet")),
          state.listError && warning(state.listError),
          p(t("Alle Firmwares brauchst du nur, wenn eine neue Beta fehlt. Neue veröffentlichte Versionen kommen von selbst dazu."), "muted")),
        box(heading("h2", "bell", t("Neuigkeiten")),
          p(t("Unter „Mein Gerät“ siehst du, was seit deinem letzten Besuch neu ist: Jailbreaks, Tweak-Werkzeuge, Änderungen bei Schutzschichten und geschlossene Kernel-Lücken. Mitteilungen im Hintergrund kann diese Webseite nicht senden."))),
        box(heading("h2", "book", t("Datenquellen")),
          symbolList([["database", external("AppleDB", L.webURL("https://appledb.dev"))], ["shield", external("National Vulnerability Database (NVD)", L.webURL("https://nvd.nist.gov"))]]),
          el("p", { class: "muted", lang: "en" }, "This product uses data from the NVD API but is not endorsed or certified by the NVD."),
          p(t("Fehler in den Daten sind möglich."), "muted")))
    ] };
  }

  function textPage(title, paragraphs) { return { title: title, content: [hero([el("h1", { tabindex: "-1" }, title)]), el("div", { class: "wrap prose" }, paragraphs.map(function (text) { return typeof text === "string" ? p(text) : text; }))] }; }

  function legalPage(name) {
    switch (name) {
      case "privacy": return textPage(t("Datenschutz"), [
        t("JailCheck hat kein Konto, kein Tracking und keine Werbung und setzt keine Cookies."),
        t("Dein Gerät und dein Build werden nicht gesendet. Dein Browser lädt vollständige Listen und vergleicht sie selbst."),
        t("Die Seite liegt bei GitHub Pages. Listen kommen außerdem von api.appledb.dev, raw.githubusercontent.com und services.nvd.nist.gov. Diese Server sehen wie bei jedem Aufruf deine IP-Adresse. GitHub speichert sie aus Sicherheitsgründen."),
        t("Die Schwachstellendatenbank NVD bekommt Suchanfragen mit Nummern neuer iOS-Versionen. Daraus ist höchstens erkennbar, welche Hauptversion du prüfst, zum Beispiel iOS 27."),
        t("Auswahl, Einstellungen und geladene Listen liegen nur in diesem Browser. Du kannst sie unter „Info“ jederzeit löschen.")]);
      case "disclaimer": return textPage(t("Haftungsausschluss"), [
        t("Alle Angaben sind ohne Gewähr. Sie stammen aus AppleDB, der NVD und der eigenen Statusdatei und können veraltet oder falsch sein."),
        t("Ein Jailbreak geschieht auf eigenes Risiko. Er kann Daten kosten, die Sicherheit schwächen und Garantie- oder Supportansprüche beeinflussen."),
        t("Verlinkte Seiten gehören ihren jeweiligen Betreibern. JailCheck steht in keiner Verbindung zu Apple, AppleDB oder den genannten Projekten."),
        t("iPhone, iPad und iOS sind Marken ihrer jeweiligen Inhaber.")]);
      case "license": {
        const text = el("pre", { lang: "en" }, "MIT License");
        request("data/AppleDB-LICENSE.txt", 10, true).then(function (content) { text.textContent = content; }).catch(function () { /* the short name stays */ });
        return textPage(t("Lizenz von AppleDB"), [t("Die Daten stammen aus AppleDB und stehen unter der MIT-Lizenz. Der Lizenztext liegt nur auf Englisch vor."), text]);
      }
      case "imprint": return state.imprint ? textPage(t("Impressum"), state.imprint.split(/\n+/)) : null;
      default: return null;
    }
  }

  // ---------- Navigation. Addresses behind # never reach the server.

  function pageFor(path) {
    const parts = path.replace(/^#?\/?/, "").split("/").map(function (part) { try { return decodeURIComponent(part); } catch (error) { return ""; } });
    switch (parts[0]) {
      case "my": return myPage(parts[1], true);
      case "check": return checkPage(parts[1], parts[2] || "");
      case "tools": return parts[1] ? toolPage(parts[1]) || toolsPage() : toolsPage();
      case "info": return parts[1] ? legalPage(parts[1]) || infoPage() : infoPage();
      default: return myPage(null, false);
    }
  }

  /** `focus` names a field on the next page that the visitor is still using. */
  function go(path, focus) {
    current.focus = focus;
    if (current.path === path) render(); else location.hash = path;
  }

  function replaceAddress(path) {
    current.path = path;
    try { history.replaceState(history.state, "", path); } catch (error) { /* Safari allows only a limited number of changes */ }
  }

  /** Header and footer, drawn again after a change of language. */
  function drawFrame() {
    function links(id, items) { append(clear(document.getElementById(id)), items.map(function (item) { return el("a", { href: item[0] }, item[2] && icon(item[2]), item[1]); })); }
    append(clear(document.getElementById("brand")), [Icons.logo(), "JailCheck"]);
    links("nav", [["#/", t("Mein Gerät"), "phone"], ["#/check", t("Prüfen"), "search"], ["#/tools", "Tools", "tools"], ["#/info", "Info", "info"]]);
    links("legal", [["#/info/privacy", t("Datenschutz")], ["#/info/disclaimer", t("Haftungsausschluss")], ["#/info/license", t("Lizenz von AppleDB")]].concat(state.imprint ? [["#/info/imprint", t("Impressum")]] : []));
    document.getElementById("affiliation").textContent = t("JailCheck informiert nur, enthält keine Exploits und steht in keiner Verbindung zu Apple.");
    if (current.path) markSection();
  }

  function markSection() {
    const section = "#/" + (current.path.split("/")[1] || "").replace("my", "");
    document.querySelectorAll("#nav a").forEach(function (link) { if (link.getAttribute("href") === section) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current"); });
  }

  function render(keepsPosition) {
    const main = document.getElementById("main"), fields = "a[href], button, select, input", wanted = current.focus;
    const focused = keepsPosition ? Array.prototype.indexOf.call(main.querySelectorAll(fields), document.activeElement) : -1;
    current.recheck = null;
    current.refresh = null;
    current.newVersions = null;
    current.focus = null;
    setTone(null);
    const page = pageFor(current.path);
    if (page.tone) setTone(page.tone);
    append(clear(main), [page.content]);
    fit();
    document.title = page.title + " · JailCheck";
    markSection();
    if (focused >= 0) { const field = main.querySelectorAll(fields)[focused]; if (field) field.focus({ preventScroll: true }); }
    if (keepsPosition || !current.hasNavigated) return;
    const target = (wanted && document.getElementById(wanted)) || main.querySelector("h1");
    target.focus({ preventScroll: true });
    if (!wanted) window.scrollTo(0, 0);
  }

  function navigate() {
    const path = location.hash.length > 1 ? location.hash : "#/", y = history.state && history.state.y;
    if (path === current.path) return;
    current.path = path;
    render();
    current.hasNavigated = true;
    // Back to where the visitor was. Results are drawn a moment later, only then the page is long enough.
    if (y != null) setTimeout(function () { if (current.path === path) window.scrollTo(0, y); }, 0);
  }

  // ---------- Start

  async function start() {
    const main = document.getElementById("main");
    drawFrame();
    append(main, [hero([p(t("Wird geladen …"), "lead")])]);
    try {
      await loadBase();
    } catch (error) {
      append(clear(main), [hero([el("h1", null, t("Keine Verbindung")), p(t("Die Daten der Seite konnten nicht geladen werden."), "lead"), el("p", { class: "actions" }, button("refresh", t("Erneut versuchen"), function () { location.reload(); }))])]);
      return;
    }
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    navigate();
    window.addEventListener("hashchange", navigate);
    window.addEventListener("resize", fit);
    document.addEventListener("click", function (event) {
      const link = event.target.closest && event.target.closest("a[href^='#/']");
      if (link) try { history.replaceState({ y: window.pageYOffset }, ""); } catch (error) { /* too many calls */ }
    }, true);
    document.addEventListener("visibilitychange", function () { if (!document.hidden && current.recheck) current.recheck(); });
    // The slider only shows its frame to visitors who use the keyboard.
    document.addEventListener("pointerdown", function () { document.documentElement.className = "pointer"; }, true);
    document.addEventListener("keydown", function () { document.documentElement.className = ""; }, true);
    request("impressum.txt", 10, true).then(function (content) {
      state.imprint = content.split(/\r?\n/).filter(function (line) { return line[0] !== "#"; }).join("\n").trim();
      if (!state.imprint) return;
      drawFrame();
      if (current.path === "#/info/imprint") render();
    }).catch(function () { /* optional */ });
    const before = state.devices.length + state.firmwares.length, revision = state.revision;
    await sync(false);
    if (current.path === "#/info") render(true);
    if (current.refresh && state.revision !== revision) current.refresh();
    if (current.newVersions && state.devices.length + state.firmwares.length !== before) current.newVersions();
  }

  start();
})();
