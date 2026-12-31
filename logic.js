"use strict";
/*
 * Assessment rules, identical to the JailCheck app. This file never touches the page or the network,
 * so it can be tested on its own. The syntax stays simple on purpose: older iPhones run old Safari versions.
 */
var Logic = (function () {
  const GUIDE_BASE = "https://ios.cfw.guide";
  const MODEL = /^(iPhone|iPad|iPod)\d+,\d+$/;

  // ---------- Reading data. AppleDB uses text or a list for the same field, depending on the entry.

  function text(value) { return typeof value === "string" ? value : null; }

  function list(value) {
    if (Array.isArray(value)) return value.filter(function (item) { return typeof item === "string"; });
    return typeof value === "string" && value !== "" ? [value] : [];
  }

  function objects(value) {
    return Array.isArray(value) ? value.filter(function (item) { return item && typeof item === "object" && !Array.isArray(item); }) : [];
  }

  // ---------- Links. The only place where text becomes a link.

  function webURL(value) {
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (!/^https:\/\/[^\/\\]/i.test(trimmed)) return null;
    let url;
    try { url = new URL(trimmed); } catch (error) { return null; }
    if (url.protocol !== "https:" || url.hostname.indexOf(".") < 0 || url.username || url.password || url.port) return null;
    return url;
  }

  function guideURL(value) {
    if (typeof value !== "string" || value === "") return null;
    return webURL(value[0] === "/" && value[1] !== "/" ? GUIDE_BASE + value : value);
  }

  /** Evidence may only come from Apple or straight from a developer's repository. */
  function primarySourceURL(value) {
    const url = webURL(value);
    return url && (url.hostname === "github.com" || url.hostname === "apple.com" || /\.apple\.com$/.test(url.hostname)) ? url : null;
  }

  function owner(url) {
    const parts = url.pathname.split("/").slice(1, 3);
    return parts.length === 2 && parts[0] && parts[1] ? parts.join("/") : null;
  }

  /** A raw file, but only from the same repository as the project. */
  function repositoryFileURL(value, repository) {
    const url = webURL(value), project = webURL(repository);
    if (!url || url.hostname !== "raw.githubusercontent.com" || !project || project.hostname !== "github.com") return null;
    return owner(project) && owner(url) === owner(project) ? url : null;
  }

  function appleSupportURL(value) {
    const url = webURL(value);
    return url && url.hostname === "support.apple.com" ? url : null;
  }

  // ---------- Versions and chips

  /** "27.0" and "27.0.0" are equal, a beta comes before the final version with the same number. */
  function version(value, isPrerelease) {
    const number = /^[0-9.]*/.exec(value || "")[0];
    const parts = number.split(".").filter(Boolean).map(Number);
    if (!parts.length) return null;
    while (parts.length > 1 && parts[parts.length - 1] === 0) parts.pop();
    return { parts: parts, major: parts[0], pre: Boolean(isPrerelease) || /beta/i.test(value) };
  }

  function compare(a, b) {
    for (let i = 0; i < Math.max(a.parts.length, b.parts.length); i++) {
      const difference = (a.parts[i] || 0) - (b.parts[i] || 0);
      if (difference) return difference < 0 ? -1 : 1;
    }
    return a.pre === b.pre ? 0 : a.pre ? -1 : 1;
  }

  function isWithin(value, low, high) {
    return Boolean(low && high) && compare(value, low) >= 0 && compare(value, high) <= 0;
  }

  function chip(name) {
    const match = /\b([AM])(\d+)/.exec(name || "");
    return match ? { series: match[1], generation: Number(match[2]) } : null;
  }

  function chipMatches(range, item) {
    if (range.aMin == null && range.mMin == null) return true;
    const low = item.series === "A" ? range.aMin : range.mMin, high = item.series === "A" ? range.aMax : range.mMax;
    return low != null && item.generation >= low && (high == null || item.generation <= high);
  }

  // ---------- Devices and firmwares

  function device(raw) {
    if (!raw || typeof raw.name !== "string") return null;
    const ids = list(raw.identifier), name = raw.name, suffix = / \((US|Global)\)$/.exec(name);
    if (!ids.length) return null;
    return {
      name: name, ids: ids, id: ids[0], key: text(raw.key) || ids[0],
      displayName: suffix ? name.slice(0, suffix.index) : name,
      region: suffix ? suffix[1] : null,
      chip: list(raw.soc).join(" / ") || null,
      released: list(raw.released), isInternal: raw.internal === true,
      family: { "iPhone": "iPhone", "iPad": "iPad", "iPad Pro": "iPad", "iPad Air": "iPad", "iPad mini": "iPad", "iPod touch": "iPod touch" }[raw.type] || null
    };
  }

  const collator = typeof Intl === "object" ? new Intl.Collator("en", { numeric: true, sensitivity: "base" }) : null;
  function compareNames(a, b) { return collator ? collator.compare(a, b) : a < b ? -1 : a > b ? 1 : 0; }

  /** Released iPhones, iPads and iPods, newest first. */
  function selectableDevices(devices) {
    return devices.filter(function (item) { return item.family && !item.isInternal && item.released.length; })
      .sort(function (a, b) {
        const l = a.released[0], r = b.released[0];
        return l === r ? compareNames(a.name, b.name) : l > r ? -1 : 1;
      });
  }

  /** Reads one full AppleDB entry. Simulator and SDK entries never run on a real device. */
  function firmware(raw) {
    if (!raw || typeof raw.version !== "string" || typeof raw.build !== "string") return null;
    const os = text(raw.osStr) || "iOS";
    if (["iOS", "iPadOS", "iPhone OS", "iPhone Software"].indexOf(os) < 0 || /Simulator|SDK/.test(raw.version)) return null;
    const key = text(raw.key);
    return {
      key: key ? key.slice(key.indexOf(";") + 1) : raw.build, os: os, version: raw.version, build: raw.build, released: text(raw.released) || "",
      beta: raw.beta === true, rc: raw.rc === true, isInternal: raw.internal === true, devices: list(raw.deviceMap)
    };
  }

  /** Expands the compact list in data/firmwares.json. */
  function unpackFirmwares(file) {
    const sets = file.sets.map(function (set) { return set.map(function (index) { return file.devices[index]; }); });
    return file.items.map(function (item) {
      return {
        key: item[0], os: item[1], version: item[2], build: item[3], released: item[4],
        beta: Boolean(item[5] & 1), rc: Boolean(item[5] & 2), isInternal: Boolean(item[5] & 4), devices: sets[item[6]]
      };
    });
  }

  function isPublicRelease(item) { return !item.beta && !item.rc && !item.isInternal && item.released !== ""; }

  function firmwaresFor(firmwares, id, includePrereleases) {
    return firmwares.filter(function (item) {
      return item.devices.indexOf(id) >= 0 && !item.isInternal && (includePrereleases || isPublicRelease(item));
    }).sort(function (a, b) {
      const l = version(a.version, a.beta), r = version(b.version, b.beta), order = l && r ? compare(r, l) : 0;
      if (order) return order;
      if (a.released !== b.released) return a.released > b.released ? -1 : 1;
      return a.build === b.build ? 0 : a.build > b.build ? -1 : 1;
    });
  }

  function query(item, fw) {
    return {
      device: item.id, deviceName: item.displayName, chip: item.chip, os: fw.os, version: fw.version, build: fw.build,
      isPrerelease: fw.beta, osVersion: version(fw.version, fw.beta)
    };
  }

  // ---------- Jailbreak tools from AppleDB

  function tool(raw) {
    if (!raw || typeof raw.name !== "string") return null;
    const info = raw.info && typeof raw.info === "object" ? raw.info : {}, website = info.website && typeof info.website === "object" ? info.website : null;
    return {
      name: raw.name, alias: list(raw.alias), priority: typeof raw.priority === "number" ? raw.priority : null,
      website: website ? text(website.url) : null,
      guides: objects(info.guide).map(function (guide) {
        return { title: text(guide.name) || text(guide.text) || "", url: text(guide.url), devices: list(guide.devices), firmwares: list(guide.firmwares) };
      }),
      latest: text(info.latestVer), type: text(info.type), notes: text(info.notes), firmwares: list(info.firmwares),
      compatibility: objects(raw.compatibility).map(function (block) { return { devices: list(block.devices), firmwares: list(block.firmwares) }; })
    };
  }

  /** Reads the whole list. Unreadable entries must never look like "no jailbreak", so a damaged list is rejected. */
  function tools(raw) {
    if (!Array.isArray(raw) || raw.length < 50) throw new Error("unexpected jailbreak list");
    const result = raw.map(tool);
    if (result.some(function (item) { return !item; })) throw new Error("unreadable jailbreak entry");
    return result;
  }

  /**
   * AppleDB's own order: by priority, tools without one keep their place. The result of such a comparison
   * depends on the sorting method, so it is written out here instead of using the browser's sort.
   */
  function byPriority(items) {
    const result = items.slice();
    let start = 2, item;
    function before(a, b) { return a.priority != null && b.priority != null && a.priority < b.priority; }
    if (result.length < 2) return result;
    if (before(result[1], result[0])) {
      while (start < result.length && before(result[start], result[start - 1])) start += 1;
      result.splice.apply(result, [0, start].concat(result.slice(0, start).reverse()));
    } else {
      while (start < result.length && !before(result[start], result[start - 1])) start += 1;
    }
    for (let index = start; index < result.length; index++) {
      let low = 0, high = index;
      item = result.splice(index, 1)[0];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (before(item, result[middle])) high = middle; else low = middle + 1;
      }
      result.splice(low, 0, item);
    }
    return result;
  }

  /**
   * Matching tools for one firmware, or null if AppleDB does not know the combination.
   * Test builds can carry the number of the final version. They have their own key, e.g. "18A373-GM".
   */
  function compatible(jailbreaks, firmwares, id, fw) {
    const isKnown = firmwares.some(function (item) { return item.key === fw.build && item.devices.indexOf(id) >= 0; });
    const found = jailbreaks.filter(function (item) {
      return item.compatibility.some(function (block) {
        return block.devices.indexOf(id) >= 0 && (block.firmwares.indexOf(fw.build) >= 0 || block.firmwares.indexOf(fw.key) >= 0);
      });
    });
    return found.length || isKnown ? byPriority(found) : null;
  }

  function kind(type) {
    const name = (type || "").toLowerCase();
    // The order matters: "semi-untethered" also contains "untethered" and "tethered".
    return ["semi-untethered", "semi-tethered", "untethered", "tethered"].filter(function (item) { return name.indexOf(item) >= 0; })[0] || "unspecified";
  }

  function isRestricted(guide) { return guide.devices.length > 0 || guide.firmwares.length > 0; }

  function linkedGuides(item) { return item.guides.filter(function (guide) { return guideURL(guide.url); }); }

  /** Guides for one combination, explicitly assigned ones first. */
  function guidesFor(item, id, build) {
    const usable = linkedGuides(item).filter(function (guide) {
      return (!guide.devices.length || guide.devices.indexOf(id) >= 0) && (!guide.firmwares.length || guide.firmwares.indexOf(build) >= 0);
    });
    return usable.filter(isRestricted).concat(usable.filter(function (guide) { return !isRestricted(guide); }));
  }

  function versionRange(item) {
    const first = item.firmwares[0], last = item.firmwares[item.firmwares.length - 1];
    return !first ? null : first === last ? first : first + " – " + last;
  }

  // ---------- Curated status file

  /** Stricter than for AppleDB: a damaged own file is rejected as a whole. */
  function statusFile(file) {
    function need(condition) { if (!condition) throw new Error("invalid status file"); }
    function localized(value) { return value && typeof value.de === "string" && typeof value.en === "string"; }
    function strings(value) { return Array.isArray(value) && value.every(function (item) { return typeof item === "string"; }); }
    function targets(value) { return value == null || (Array.isArray(value) && value.every(function (item) { return text(item.device) && text(item.build); })); }
    need(file && file.schemaVersion === 1 && text(file.updated) && Array.isArray(file.entries));
    need(file.trustedHosts == null || strings(file.trustedHosts));
    need(file.deadLinks == null || strings(file.deadLinks));
    need(!file.wiki || (text(file.wiki.name) && text(file.wiki.url) && Array.isArray(file.wiki.versions)));
    (file.toolNotes || []).forEach(function (note) {
      need(text(note.name) && (note.kind === "exploitOnly" || note.kind === "partial") && localized(note.text));
    });
    (file.tweakTools || []).forEach(function (item) {
      const ranges = item.ranges || [];
      need(text(item.id) && text(item.name) && text(item.developer) && text(item.date) && localized(item.text) && primarySourceURL(item.url));
      need(item.matrixURL == null || repositoryFileURL(item.matrixURL, item.url));
      need(targets(item.targets) && (item.targets || []).every(function (target) { return ["confirmed", "untested", "experimental"].indexOf(target.level) >= 0; }));
      need(ranges.every(function (range) { return version(range.minVersion) && version(range.maxVersion); }));
      need((item.targets || []).length || ranges.length);
    });
    file.entries.forEach(function (entry) {
      need(text(entry.title) && text(entry.date) && localized(entry.text) && version(entry.minVersion) && version(entry.maxVersion));
      need(Array.isArray(entry.sources) && entry.sources.length && targets(entry.supported) && (entry.devices == null || strings(entry.devices)));
      need(entry.sources.every(function (source) { return text(source.id) && localized(source.title) && primarySourceURL(source.url); }));
      need(entry.tableURL == null || repositoryFileURL(entry.tableURL, entry.sources[0].url));
      const ids = entry.sources.map(function (source) { return source.id; });
      (entry.layers || []).forEach(function (layer) {
        need(text(layer.name) && localized(layer.role) && localized(layer.text) && layer.chips && (layer.unsupportedText == null || localized(layer.unsupportedText)));
        need(["documented", "partial", "unverified"].indexOf(layer.state) >= 0);
        need(strings(layer.sources) && layer.sources.length && layer.sources.every(function (id) { return ids.indexOf(id) >= 0; }));
      });
    });
    return file;
  }

  function note(status, name) {
    return (status.toolNotes || []).filter(function (item) { return item.name.toLowerCase() === name.toLowerCase(); })[0] || null;
  }

  function isExploitOnly(status, name) { const found = note(status, name); return Boolean(found) && found.kind === "exploitOnly"; }
  function isPartial(status, name) { const found = note(status, name); return Boolean(found) && found.kind === "partial"; }

  function isTrusted(status, url) {
    return url.hostname === "ios.cfw.guide" || (status.trustedHosts || ["github.com"]).indexOf(url.hostname) >= 0;
  }

  function website(status, item) {
    const url = webURL(item.website);
    return url && isTrusted(status, url) ? url : null;
  }

  function usableGuides(status, guides) {
    return guides.filter(function (guide) {
      const url = guideURL(guide.url);
      return url && isTrusted(status, url) && (status.deadLinks || []).indexOf(guide.url) < 0;
    });
  }

  function hasTarget(targets, id, build) {
    return (targets || []).filter(function (target) { return target.device === id && target.build === build; })[0] || null;
  }

  function entriesFor(status, request) {
    if (!request.osVersion) return [];
    return status.entries.filter(function (entry) {
      return (!entry.devices || !entry.devices.length || entry.devices.indexOf(request.device) >= 0)
        && isWithin(request.osVersion, version(entry.minVersion), version(entry.maxVersion));
    });
  }

  /** Protection layers this chip has according to Apple. null means the chip is unknown. */
  function assessments(entry, request) {
    const own = chip(request.chip);
    if (!entry.layers || !own) return null;
    const supported = hasTarget(entry.supported, request.device, request.build);
    return entry.layers.filter(function (layer) { return chipMatches(layer.chips, own); }).map(function (layer) {
      return !supported && layer.unsupportedText
        ? { layer: layer, state: "unverified", text: layer.unsupportedText }
        : { layer: layer, state: layer.state, text: layer.text };
    });
  }

  function wikiPage(status, value) {
    const wiki = status.wiki, major = Number(/^\d*/.exec(value)[0] || NaN);
    return wiki && wiki.versions.indexOf(major) >= 0 ? webURL(wiki.url + major + ".x") : null;
  }

  // ---------- Tweak tools. They never count as a jailbreak.

  function tweakLevel(item, request) {
    const target = hasTarget(item.targets, request.device, request.build);
    if (target) return target.level;
    // Ranges only apply to final versions and known chips.
    if (item.iPhoneOnly === true && request.device.indexOf("iPhone") !== 0) return null;
    const own = chip(request.chip);
    if (!item.ranges || request.isPrerelease || !request.osVersion || !own) return null;
    const newest = own.series === "A" ? item.maxA : item.maxM;
    if (newest == null || own.generation > newest) return null;
    return item.ranges.some(function (range) {
      return isWithin(request.osVersion, version(range.minVersion), version(range.maxVersion));
    }) ? "untested" : null;
  }

  function tweakOptions(status, request) {
    return (status.tweakTools || []).map(function (item) { return { tool: item, level: tweakLevel(item, request) }; })
      .filter(function (option) { return option.level; });
  }

  /** Reads the tables in SUPPORT-MATRIX.md. null if the format no longer fits. */
  function parseMatrix(content) {
    let build = null;
    const targets = [];
    content.split(/\r\n|\r|\n/).forEach(function (line) {
      if (line[0] === "#") {
        const match = /\(`([0-9A-Za-z]+)`\)/.exec(line);
        build = match ? match[1] : null;
        return;
      }
      if (!build || line[0] !== "|") return;
      const cells = line.split("|").filter(Boolean).map(function (cell) { return cell.trim(); });
      if (cells.length !== 6 || !MODEL.test(cells[1])) return;
      const level = cells[3] === "Supported" ? (cells[5].indexOf("yes") === 0 ? "confirmed" : "untested") : cells[3] === "Experimental" ? "experimental" : null;
      if (level) targets.push({ device: cells[1], build: build, level: level });
    });
    return targets.length >= 20 ? targets : null;
  }

  /** Reads a device table from a README, e.g. "- `24A446`: iPad14,5; iPhone13,1/3/4". */
  function parseExploitTable(content) {
    const targets = [];
    let builds = [];
    content.split(/\r\n|\n/).forEach(function (line) {
      const head = /^- ((?:`\d+[A-Z]\d+[a-z]?`(?:, | and |, and )?)+):/.exec(line);
      let rest = line;
      if (head) {
        builds = head[1].match(/`\w+`/g).map(function (item) { return item.slice(1, -1); });
        rest = line.slice(head[0].length);
      } else if (line.indexOf("  ") !== 0) {
        builds = [];
      }
      if (!builds.length) return;
      (rest.match(/(?:iPhone|iPad)\d+,\d+(?:\/\d+)*/g) || []).forEach(function (match) {
        const parts = match.split(",");
        parts[1].split("/").forEach(function (number) {
          builds.forEach(function (item) { targets.push({ device: parts[0] + "," + number, build: item }); });
        });
      });
    });
    // Too few matches mean that the format has changed.
    return targets.length >= 20 ? targets : null;
  }

  /** Applies freshly read tables. Confirmations stay as long as the developer still lists the combination. */
  function withTables(status, tables) {
    const copy = Object.assign({}, status);
    copy.tweakTools = (status.tweakTools || []).map(function (item) {
      const fresh = tables["tweaks_" + item.id];
      if (!item.matrixURL || !fresh || fresh.day < item.date) return item;
      return Object.assign({}, item, {
        date: fresh.day,
        targets: fresh.targets.map(function (target) {
          const old = hasTarget(item.targets, target.device, target.build);
          return target.level === "untested" && old && old.level === "confirmed" ? Object.assign({}, target, { level: "confirmed" }) : target;
        })
      });
    });
    copy.entries = status.entries.map(function (entry) {
      const fresh = tables["table_" + entry.title];
      return entry.tableURL && fresh && fresh.day >= entry.date ? Object.assign({}, entry, { supported: fresh.targets }) : entry;
    });
    return copy;
  }

  // ---------- Assessment

  /** `found` is the list of matching tools, or null if there is no reliable answer (`reason` says why). */
  function evaluate(found, reason, request, status) {
    const options = tweakOptions(status, request), entries = entriesFor(status, request);
    const result = { kind: "unknown", reason: reason, tools: [], options: options, usable: [], entries: entries };
    // An error says nothing about the device.
    if (!found) return result;
    const hits = found.filter(function (item) { return !isExploitOnly(status, item.name); });
    result.tools = hits;
    result.reason = null;
    if (hits.some(function (item) { return !isPartial(status, item.name); })) { result.kind = "jailbreakable"; return result; }
    result.usable = options.filter(function (option) { return option.level !== "experimental"; });
    if (hits.length || result.usable.length) { result.kind = "tweaks"; return result; }
    // Without a readable version a matching entry could be missed.
    if (!request.osVersion) { result.reason = "unidentified"; return result; }
    result.kind = entries.length || options.length ? "inDevelopment" : "notJailbreakable";
    return result;
  }

  // ---------- Vulnerabilities fixed by Apple

  /** Which kernel issue a CVE text describes. null means: not relevant here. */
  function classify(content) {
    const value = content.toLowerCase();
    function has(phrase) { return value.indexOf(phrase) >= 0; }
    if (has("bypass")) {
      if (has("pointer authentication")) return "pac";
      if (has("page table monitor") || has("trusted execution monitor") || /\b(sptm|txm)\b/.test(value)) return "sptm";
      if (has("page protection layer") || /\bppl\b/.test(value)) return "ppl";
      if (has("memory integrity") || has("memory tag")) return "mie";
      if (has("kernel") && (has("protection") || has("mitigation"))) return "kernelProtection";
    }
    return ["corrupt kernel memory", "write kernel memory", "kernel memory corruption", "code with kernel privileges"].some(has) ? "kernel" : null;
  }

  /** Reads an NVD answer for one iOS version. null if the database has nothing about it yet. */
  function parseCVEs(answer, wanted, url) {
    const own = version(wanted), fixes = [];
    let count = 0;
    objects(answer && answer.vulnerabilities).forEach(function (item) {
      const cve = item.cve || {}, english = objects(cve.descriptions).filter(function (entry) { return entry.lang === "en"; })[0];
      if (cve.sourceIdentifier !== "product-security@apple.com" || !english || !/^CVE-\d{4}-\d+$/.test(cve.id)) return;
      const named = (english.value.match(/\biOS \d+(?:\.\d+)*/g) || []).some(function (match) { return compare(version(match.slice(4)), own) === 0; });
      if (!named || english.value.indexOf("is fixed in") < 0) return;
      count += 1;
      const type = classify(english.value);
      if (type) fixes.push({ cve: cve.id, kind: type });
    });
    return count ? { version: wanted, url: url || "", fixes: fixes } : null;
  }

  /** Updates of the same major version that appeared after the checked version, oldest first. */
  function later(advisories, own) {
    return advisories.filter(function (item) {
      const other = version(item.version);
      return other && other.major === own.major && compare(other, own) > 0;
    }).sort(function (a, b) { return compare(version(a.version), version(b.version)); });
  }

  function concerns(type, layer) {
    switch (type) {
      case "pac": return layer === "PAC";
      case "sptm": return layer.indexOf("SPTM") === 0;
      case "ppl": return layer === "PPL";
      case "mie": return layer === "MIE";
      case "kernelProtection": return layer.indexOf("SPTM") === 0 || layer === "PPL";
      default: return layer === "Kernel";
    }
  }

  // ---------- What is new since the last visit

  function availability(found, request, status, advisories) {
    const hits = found ? found.map(function (item) { return item.name; }).filter(function (name) { return !isExploitOnly(status, name); }) : null;
    const state = {
      device: request.device, build: request.build, tweaks: {}, layers: null, fixes: null,
      jailbreaks: hits && hits.filter(function (name) { return !isPartial(status, name); }),
      partial: hits && hits.filter(function (name) { return isPartial(status, name); })
    };
    tweakOptions(status, request).forEach(function (option) {
      if (option.level !== "experimental" && !state.tweaks[option.tool.name]) state.tweaks[option.tool.name] = option.level;
    });
    if (!request.osVersion) return state;
    state.layers = {};
    entriesFor(status, request).forEach(function (entry) {
      (assessments(entry, request) || []).forEach(function (item) { if (!state.layers[item.layer.name]) state.layers[item.layer.name] = item.state; });
    });
    // Without data for this major version there is nothing to compare with yet.
    if (!advisories.some(function (item) { return version(item.version).major === request.osVersion.major; })) return state;
    state.fixes = {};
    later(advisories, request.osVersion).forEach(function (item) {
      // Bypasses of protection layers first, they matter most for a jailbreak.
      const sorted = item.fixes.filter(function (fix) { return fix.kind !== "kernel"; }).concat(item.fixes.filter(function (fix) { return fix.kind === "kernel"; }));
      if (sorted.length) state.fixes[item.version] = sorted.map(function (fix) { return fix.cve; });
    });
    return state;
  }

  /** A failed request erases nothing, otherwise the same news would appear again later. */
  function keepingUnknown(state, old) {
    if (!old || old.device !== state.device || old.build !== state.build || state.jailbreaks) return state;
    return Object.assign({}, state, { jailbreaks: old.jailbreaks, partial: old.partial });
  }

  /** Without something to compare with, for example after an iOS update, there is no news. */
  function news(state, old) {
    if (!old || old.device !== state.device || old.build !== state.build) return [];
    const result = [];
    function added(type, now, before) {
      if (before) (now || []).forEach(function (name) { if (before.indexOf(name) < 0) result.push({ type: type, name: name }); });
    }
    added("jailbreak", state.jailbreaks, old.jailbreaks);
    added("partial", state.partial, old.partial);
    Object.keys(state.tweaks).sort().forEach(function (name) {
      const before = (old.tweaks || {})[name];
      if (!before) result.push({ type: "tweaks", name: name });
      else if (before === "untested" && state.tweaks[name] === "confirmed") result.push({ type: "confirmed", name: name });
    });
    if (old.layers) Object.keys(state.layers || {}).sort().forEach(function (name) {
      if (old.layers[name] && old.layers[name] !== state.layers[name]) result.push({ type: "layer", name: name });
    });
    if (old.fixes) Object.keys(state.fixes || {}).sort().forEach(function (key) {
      if (!old.fixes[key]) result.push({ type: "fixes", name: key, cves: state.fixes[key] });
    });
    return result;
  }

  return {
    MODEL: MODEL, text: text, list: list, webURL: webURL, guideURL: guideURL, primarySourceURL: primarySourceURL, repositoryFileURL: repositoryFileURL,
    appleSupportURL: appleSupportURL, version: version, compare: compare, chip: chip, device: device, compareNames: compareNames,
    selectableDevices: selectableDevices, firmware: firmware, unpackFirmwares: unpackFirmwares, isPublicRelease: isPublicRelease, firmwaresFor: firmwaresFor,
    query: query, tools: tools, compatible: compatible, kind: kind, isRestricted: isRestricted, linkedGuides: linkedGuides, guidesFor: guidesFor,
    versionRange: versionRange, statusFile: statusFile, note: note, isExploitOnly: isExploitOnly, isPartial: isPartial, website: website,
    usableGuides: usableGuides, hasTarget: hasTarget, entriesFor: entriesFor, assessments: assessments, wikiPage: wikiPage, tweakOptions: tweakOptions,
    parseMatrix: parseMatrix, parseExploitTable: parseExploitTable, withTables: withTables, evaluate: evaluate, classify: classify, parseCVEs: parseCVEs,
    later: later, concerns: concerns, availability: availability, keepingUnknown: keepingUnknown, news: news
  };
})();
