"use strict";
/*
 * Own drawings: symbols on a 24 by 24 grid and the back of a device. Symbols from Apple must not be used on websites.
 * They only decorate: the same information is always there as text too.
 */
const Icons = (function () {
  const LOCK = "M6.5 11h11a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-7A1.5 1.5 0 0 1 6.5 11z";
  const PHONE = "M8.5 2.5h7A1.5 1.5 0 0 1 17 4v16a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 20V4a1.5 1.5 0 0 1 1.5-1.5z";
  const CIRCLE = "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z";
  const PATHS = {
    phone: PHONE + "M11 18.5h2",
    tablet: "M6 3h12a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 18 21H6a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 6 3zM11 18h2",
    chip: "M8 6.5h8A1.5 1.5 0 0 1 17.5 8v8a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 16V8A1.5 1.5 0 0 1 8 6.5zM9.5 3v3.5M14.5 3v3.5M9.5 17.5V21M14.5 17.5V21M3 9.5h3.5M3 14.5h3.5M17.5 9.5H21M17.5 14.5H21",
    tag: "M4 5.5A1.5 1.5 0 0 1 5.5 4h6L20 12.5 12.5 20 4 11.5zM8.3 8.3v.01",
    // Results
    unlock: LOCK + "M8 11V7.5a4 4 0 0 1 7.7-1.5",
    lock: LOCK + "M8 11V7.5a4 4 0 0 1 8 0V11",
    brush: "M9.8 13.2l8.8-8.8a1.42 1.42 0 0 1 2 2l-8.8 8.8zM9.8 13.2c-2.7-.4-4.5 1-4.7 3.5-.1 1.4-.8 2.3-2.1 2.9 3.5 1.9 8.9 1.2 8.8-4.4",
    hammer: "M5 4.5h9.5c2.6 0 4.2 1.6 4.7 4.8-1.5-1.3-2.8-1.8-4.7-1.8V10H5zM8.7 10v9a1.5 1.5 0 0 0 3 0v-9",
    question: "M8.5 8.8a3.5 3.5 0 1 1 5.2 3.1c-1.1.6-1.7 1.4-1.7 2.6M12 18.4v.01",
    // Evidence
    check: CIRCLE + "M8 12.3l2.8 2.8L16 9.5",
    partial: CIRCLE,
    unverified: CIRCLE + "M9.6 9.6a2.4 2.4 0 1 1 3.6 2.1c-.8.5-1.2 1-1.2 1.9M12 16.7v.01",
    flask: "M10 3v6L4.8 18a2 2 0 0 0 1.7 3h11a2 2 0 0 0 1.7-3L14 9V3M8.5 3h7M7.3 14.5h9.4",
    // Everything else
    search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3l5.2 5.2",
    tools: "M20.3 7.3a5 5 0 0 1-6.8 5.9l-6.4 6.4a1.84 1.84 0 0 1-2.6-2.6l6.4-6.4a5 5 0 0 1 5.9-6.8l-2.9 2.9.6 2.8 2.8.6z",
    info: CIRCLE + "M12 11.2v5M12 7.8v.01",
    clock: CIRCLE + "M12 7.2V12l3.2 2",
    globe: CIRCLE + "M3.3 12h17.4M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z",
    refresh: "M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9M19.5 4v5h-5",
    edit: "M4 20l1.2-4.4L16.3 4.5a1.9 1.9 0 0 1 2.7 0l.5.5a1.9 1.9 0 0 1 0 2.7L8.4 18.8zM14.2 6.6l3.2 3.2",
    book: "M12 6.5C10.2 5.2 7.7 4.5 4 4.5v13.8c3.7 0 6.2.7 8 2 1.8-1.3 4.3-2 8-2V4.5c-3.7 0-6.2.7-8 2zM12 6.5v13.8",
    link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
    code: "M8.5 7l-5 5 5 5M15.5 7l5 5-5 5",
    list: "M9 6h11M9 12h11M9 18h11M4.5 6v.01M4.5 12v.01M4.5 18v.01",
    warning: "M12 4L2.8 19.8h18.4zM12 10v4.3M12 17v.01",
    shield: "M12 3l7.5 2.7v5.6c0 4.5-2.9 7.7-7.5 9.7-4.6-2-7.5-5.2-7.5-9.7V5.7z",
    bell: "M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.7 1.5H4.8zM10 20.8a2.2 2.2 0 0 0 4 0",
    database: "M12 3c4.1 0 7.5 1.2 7.5 2.8S16.1 8.6 12 8.6 4.5 7.3 4.5 5.8 7.9 3 12 3zM4.5 5.8v12.4C4.5 19.8 7.9 21 12 21s7.5-1.2 7.5-2.8V5.8M4.5 12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8",
    card: "M4.5 5.5h15A1.5 1.5 0 0 1 21 7v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17V7a1.5 1.5 0 0 1 1.5-1.5zM3 10h18M6.5 14.8h3",
    sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4",
    download: "M12 4v11.5M7.5 11l4.5 4.5 4.5-4.5M4.5 20h15",
    trash: "M4 6.5h16M9 6.5V4h6v2.5M6 6.5l1 14h10l1-14M10 10.5v6M14 10.5v6",
    bookmark: "M7 3.5h10a1 1 0 0 1 1 1V21l-6-4.5L6 21V4.5a1 1 0 0 1 1-1z",
    back: "M19.5 12H5M11 6l-6 6 6 6",
    older: "M14.5 5.5L8 12l6.5 6.5",
    newer: "M9.5 5.5L16 12l-6.5 6.5"
  };
  /** Areas that are filled in addition to the outline. */
  const FILLED = { partial: "M12 3a9 9 0 0 0 0 18z" };

  /**
   * Cameras on a back that is 290 wide. Plate: x, y, width, height, corner. Lenses and flash: x, y, radius.
   * Only the arrangement is shown, that is how people recognise their device.
   */
  const CAMERAS = {
    none: {},
    one: { lenses: [[48, 48, 16]], flash: [86, 48, 6] },
    twoAcross: { plate: [22, 25, 94, 46, 23], lenses: [[46, 48, 16], [92, 48, 16]], flash: [136, 48, 7] },
    twoDown: { plate: [25, 24, 46, 112, 23], lenses: [[48, 48, 16], [48, 112, 16]], flash: [48, 80, 5] },
    square: { plate: [18, 18, 116, 116, 32], lenses: [[50, 48, 21], [50, 104, 21]], flash: [104, 76, 8] },
    diagonal: { plate: [18, 18, 116, 116, 32], lenses: [[50, 50, 22], [102, 102, 22]], flash: [104, 48, 7] },
    three: { plate: [16, 16, 130, 130, 36], lenses: [[52, 52, 23], [52, 110, 23], [108, 81, 23]], flash: [110, 38, 7], sensor: [110, 124, 7] },
    pill: { plate: [22, 20, 56, 126, 28], lenses: [[50, 50, 21], [50, 116, 21]], flash: [102, 50, 8] },
    barOne: { plate: [12, 14, 266, 70, 35], lenses: [[50, 49, 23]], flash: [242, 49, 8] },
    barTwo: { plate: [12, 14, 266, 70, 35], lenses: [[50, 49, 23], [108, 49, 23]], flash: [242, 49, 8] },
    barThree: { plate: [12, 14, 266, 124, 40], lenses: [[52, 50, 22], [52, 104, 22], [106, 77, 22]], flash: [242, 46, 8], sensor: [242, 108, 8] }
  };

  function cameraFor(name) {
    if (/^iPad/.test(name)) return name === "iPad" ? "none" : /Pro 11-inch.*\((2nd|3rd|4th)|Pro 12\.9-inch.*\((4th|5th|6th)|Pro .*\(M\d/.test(name) ? "square" : "one";
    if (/^iPod/.test(name)) return /\((1st|2nd|3rd)/.test(name) ? "none" : "one";
    if (/Duo/.test(name)) return "barTwo";
    if (/Air/.test(name)) return "barOne";
    if (/1[1-6] Pro/.test(name)) return "three";
    if (/Pro/.test(name)) return "barThree";
    if (/1[12]( mini)?$/.test(name)) return "square";
    if (/1[345]( mini| Plus)?$/.test(name)) return "diagonal";
    if (/1[67]( Plus)?$/.test(name)) return "pill";
    if (/ X( |S|$)/.test(name)) return "twoDown";
    return /[78] Plus/.test(name) ? "twoAcross" : "one";
  }

  const SPACE = "http://www.w3.org/2000/svg";

  function shape(tag, attributes, children) {
    const node = document.createElementNS(SPACE, tag);
    Object.keys(attributes).forEach(function (name) { node.setAttribute(name, attributes[name]); });
    (children || []).forEach(function (child) { node.appendChild(child); });
    return node;
  }

  function icon(name) {
    return shape("svg", { "class": "icon", viewBox: "0 0 24 24", "aria-hidden": "true" },
      [shape("path", { d: PATHS[name] })].concat(FILLED[name] ? [shape("path", { d: FILLED[name], fill: "currentColor" })] : []));
  }

  function circle(spot, style) { return shape("circle", { "class": style, cx: spot[0], cy: spot[1], r: spot[2] }); }
  function plate(area, style) { return shape("rect", { "class": style, x: area[0], y: area[1], width: area[2], height: area[3], rx: area[4] }); }

  /** A padlock whose shackle can open. The right leg is long and disappears behind the body. */
  function padlock() {
    return shape("g", { "class": "lock" }, [
      shape("path", { "class": "shackle", d: "M7.8 12V7.7a4.2 4.2 0 0 1 8.4 0V15" }),
      shape("rect", { x: 4.2, y: 10.6, width: 15.6, height: 11, rx: 2.6 }),
      shape("path", { "class": "hole", d: "M12 14.7v2.8" })
    ]);
  }

  /** The lock alone, for the name of the site. */
  function logo() { return shape("svg", { "class": "logo", viewBox: "2 1 20 22", "aria-hidden": "true" }, [padlock()]); }

  /** Back of a device in the colour of the result, with the symbol of the result in the middle. */
  function device() {
    const shadow = shape("rect", { "class": "shadow" }), shell = shape("rect", { "class": "shell" }), rim = shape("rect", { "class": "rim" }), camera = shape("g", {}), lock = padlock(), mark = shape("path", { "class": "mark" });
    const sign = shape("svg", { width: 120, height: 120, viewBox: "0 0 24 24", overflow: "visible" }, [lock, mark]), print = shape("g", {});
    const node = shape("svg", { "aria-hidden": "true" }, [shadow, shell, rim, camera, sign, print]);

    function area(rect, x, y, width, height, corner) {
      rect.setAttribute("x", x); rect.setAttribute("y", y); rect.setAttribute("width", width); rect.setAttribute("height", height); rect.setAttribute("rx", corner);
    }

    /** `tone` is the colour class from style.css, `symbol` one of the names above, `lines` are printed below it. */
    function set(name, tone, symbol, lines) {
      const isTablet = /^iPad/.test(name), width = isTablet ? 430 : 290, corner = isTablet ? 30 : /iPhone( 3G| 3GS| 4| 4S| 5| 5s| SE \(1st|$)( |$|\()/.test(name) ? 36 : 54, parts = CAMERAS[cameraFor(name)];
      node.setAttribute("class", "back " + (isTablet ? "tablet " : "") + tone);
      node.setAttribute("viewBox", "-6 -6 " + (width + 34) + " 620");
      area(shadow, 18, 18, width, 600, corner);
      area(shell, 0, 0, width, 600, corner);
      area(rim, 4, 4, width - 8, 592, corner - 4);
      camera.textContent = print.textContent = "";
      if (parts.plate) camera.appendChild(plate(parts.plate, "plate"));
      (parts.lenses || []).forEach(function (spot) {
        camera.appendChild(circle(spot, "lens"));
        camera.appendChild(circle([spot[0], spot[1], spot[2] * .52], "glass"));
        camera.appendChild(circle([spot[0] - spot[2] * .2, spot[1] - spot[2] * .22, spot[2] * .16], "glint"));
      });
      if (parts.flash) camera.appendChild(circle(parts.flash, "flash"));
      if (parts.sensor) camera.appendChild(circle(parts.sensor, "lens"));
      const hasLock = symbol === "lock" || symbol === "unlock";
      lock.setAttribute("class", "lock" + (symbol === "unlock" ? " open" : ""));
      lock.setAttribute("display", hasLock ? "inline" : "none");
      mark.setAttribute("display", hasLock ? "none" : "inline");
      if (!hasLock) mark.setAttribute("d", PATHS[symbol]);
      sign.setAttribute("x", width / 2 - 60);
      sign.setAttribute("y", 172);
      lines.forEach(function (line, index) {
        const text = shape("text", { x: width / 2, y: 336 + 35 * index, "text-anchor": "middle" });
        text.textContent = line;
        print.appendChild(text);
      });
    }

    return { node: node, set: set };
  }

  return { icon: icon, logo: logo, device: device, names: Object.keys(PATHS) };
})();
