"use strict";
/*
 * Language and appearance. Loaded first, so the page never flashes in the wrong colours.
 * German is the key, just like in the app. A missing translation shows the German text.
 */
var Texts = (function () {
  const PLURALS = {
    "%lld Lücken": { de: ["%lld Lücke", "%lld Lücken"], en: ["%lld fix", "%lld fixes"] },
    "%lld Einträge": { de: ["%lld Eintrag", "%lld Einträge"], en: ["%lld entry", "%lld entries"] },
    "%lld Geräte": { de: ["%lld Gerät", "%lld Geräte"], en: ["%lld device", "%lld devices"] },
    "%lld Builds": { de: ["%lld Build", "%lld Builds"], en: ["%lld build", "%lld builds"] }
  };

  const EN = {
    "%@ führt Jailbreaks je Gerät und Version. Das Wiki wird von einer Community gepflegt und zählt hier nicht als Beleg.": "%@ lists jailbreaks by device and version. The wiki is maintained by a community and does not count as evidence here.",
    "%@ führt jetzt %@ als unterstützt. Es ist kein vollständiger Jailbreak.": "%@ now lists %@ as supported. It is not a full jailbreak.",
    "Abfrage bei AppleDB": "Querying AppleDB",
    "Ablauf und Risiken": "Steps and risks",
    "Aktuelle Version: %@": "Latest version: %@",
    "Alle Angaben sind ohne Gewähr. Sie stammen aus AppleDB, der NVD und der eigenen Statusdatei und können veraltet oder falsch sein.": "All information is provided without warranty. It comes from AppleDB, the NVD and JailCheck’s own status file and may be outdated or wrong.",
    "Alle bekannten Jailbreaks und wofür sie gemacht sind. Der Balken zeigt die unterstützten iOS-Versionen.": "All known jailbreaks and what they are made for. The bar shows the supported iOS versions.",
    "Alle Firmwares brauchst du nur, wenn eine neue Beta fehlt. Neue veröffentlichte Versionen kommen von selbst dazu.": "You only need all firmwares if a new beta is missing. New public versions are added automatically.",
    "Alle Firmwares laden (3,4 MB)": "Load all firmwares (3.4 MB)",
    "Alle Tools": "All tools",
    "Alle": "All",
    "Alles aktualisieren": "Update everything",
    "Anderes Gerät": "Different device",
    "Angaben des Entwicklers %@, nicht unabhängig geprüft. Stand: %@": "Claims by the developer %@, not independently verified. As of: %@",
    "Anleitung befolgen": "Follow the guide",
    "Anleitung: %@": "Guide: %@",
    "Apple hat Lücken geschlossen": "Apple fixed vulnerabilities",
    "AppleDB antwortet gerade mit einem Fehler (%@). Versuche es später erneut.": "AppleDB is returning an error (%@). Try again later.",
    "AppleDB ist gerade nicht erreichbar. Prüfe deine Internetverbindung und versuche es erneut.": "AppleDB can’t be reached right now. Check your internet connection and try again.",
    "AppleDB kennt diese Kombination aus Gerät und Build nicht. Über einen Jailbreak sagt das nichts aus.": "AppleDB doesn’t know this combination of device and build. That says nothing about a jailbreak.",
    "AppleDB nennt eine Website. Sie ist nicht erreichbar oder nicht als sicher geprüft und wird deshalb nicht verlinkt.": "AppleDB lists a website. It is unreachable or has not been verified as safe, so it is not linked.",
    "AppleDB nennt für dieses Tool keine Website.": "AppleDB lists no website for this tool.",
    "AppleDB nennt jetzt %@ für %@. Es ist kein vollständiger Jailbreak.": "AppleDB now lists %@ for %@. It is not a full jailbreak.",
    "AppleDB nennt jetzt %@ für %@.": "AppleDB now lists %@ for %@.",
    "AppleDB nennt keinen eindeutigen Typ. Die offizielle Quelle hilft weiter.": "AppleDB gives no clear type. Check the official source.",
    "AppleDB nennt noch keinen Jailbreak, aber es gibt eine Entwicklung, die deine Version betrifft.": "AppleDB lists no jailbreak yet, but there is a development that affects your version.",
    "AppleDB nicht erreichbar, gespeichertes Ergebnis": "AppleDB unavailable, showing saved result",
    "AppleDB verlinkt hierfür keine Anleitung.": "AppleDB links no guide for this.",
    "Auswahl, Einstellungen und geladene Listen in diesem Browser löschen?": "Delete the selection, settings and loaded lists in this browser?",
    "Auswahl, Einstellungen und geladene Listen liegen nur in diesem Browser. Du kannst sie unter „Info“ jederzeit löschen.": "Your selection, settings and loaded lists are kept only in this browser. You can delete them under “Info” at any time.",
    "Automatisch": "Automatic",
    "Backup machen": "Make a backup",
    "Banking-Apps: Manche Apps starten danach nicht mehr oder sperren Funktionen.": "Banking apps: Some apps may stop launching or block features.",
    "Bei Apple ansehen": "View at Apple",
    "Beim Öffnen gleicht die Seite Jailbreaks, Bewertungen, Gerätetabellen, neue Versionen und CVE-Nummern automatisch ab.": "When you open the site, it automatically syncs jailbreaks, assessments, device tables, new versions and CVE numbers.",
    "Belege: %@": "Evidence: %@",
    "Belegt": "Documented",
    "Betas und unveröffentlichte Builds": "Betas and unreleased builds",
    "CVE-Nummern": "CVE numbers",
    "Darstellung": "Appearance and language",
    "Das kann sich ändern. Schau später noch einmal vorbei.": "This can change. Check back later.",
    "Daten": "Data",
    "Datenquellen": "Data sources",
    "Datenschutz": "Privacy",
    "Datenverlust: Geht etwas schief, musst du das Gerät eventuell wiederherstellen.": "Data loss: If something goes wrong, you may have to restore the device.",
    "Dein Gerät und dein Build werden nicht gesendet. Dein Browser lädt vollständige Listen und vergleicht sie selbst.": "Your device and build are not sent. Your browser loads complete lists and compares them itself.",
    "Deine Auswahl bleibt in diesem Browser und wird nirgendwohin gesendet.": "Your selection stays in this browser and isn’t sent anywhere.",
    "Der Chip ist nicht bekannt. Die Schutzschichten lassen sich deshalb nicht zuordnen.": "The chip isn’t known, so its protection layers can’t be determined.",
    "Der Jailbreak bleibt auch nach einem Neustart aktiv.": "The jailbreak stays active after a restart.",
    "Derzeit kein öffentlicher Jailbreak bekannt": "No public jailbreak is currently known",
    "Die Antwort war nicht lesbar. Versuche es später erneut.": "The response couldn’t be read. Try again later.",
    "Die Daten der Seite konnten nicht geladen werden.": "The site’s data couldn’t be loaded.",
    "Die Daten stammen aus AppleDB und stehen unter der MIT-Lizenz. Der Lizenztext liegt nur auf Englisch vor.": "The data comes from AppleDB and is available under the MIT License.",
    "Die Einschätzung zu %@ hat sich geändert für %@.": "The assessment of %@ has changed for %@.",
    "Die genauen Schritte für %@ stehen in der offiziellen Anleitung.": "The official guide has the exact steps for %@.",
    "Die Schwachstellendatenbank NVD bekommt Suchanfragen mit Nummern neuer iOS-Versionen. Daraus ist höchstens erkennbar, welche Hauptversion du prüfst, zum Beispiel iOS 27.": "The vulnerability database NVD receives searches with the numbers of new iOS versions. At most, this reveals which major version you are checking, for example iOS 27.",
    "Die Seite liegt bei GitHub Pages. Listen kommen außerdem von api.appledb.dev, raw.githubusercontent.com und services.nvd.nist.gov. Diese Server sehen wie bei jedem Aufruf deine IP-Adresse. GitHub speichert sie aus Sicherheitsgründen.": "The site is hosted on GitHub Pages. Lists also come from api.appledb.dev, raw.githubusercontent.com and services.nvd.nist.gov. As with any request, these servers see your IP address. GitHub stores it for security purposes.",
    "Die Website ist nur unverschlüsselt (HTTP) erreichbar und wird deshalb nicht verlinkt.": "The website is only available without encryption (HTTP), so it isn’t linked.",
    "Dieses Gerät mit diesem Build fehlt in der Gerätetabelle der Entwickler.": "This device with this build is missing from the developers’ device table.",
    "Dieses Gerät mit diesem Build steht in der Gerätetabelle der Entwickler.": "This device with this build is in the developers’ device table.",
    "Dunkel": "Dark",
    "Eigene Bewertungen": "Own assessments",
    "Ein Jailbreak geschieht auf eigenes Risiko. Er kann Daten kosten, die Sicherheit schwächen und Garantie- oder Supportansprüche beeinflussen.": "You jailbreak at your own risk. It can cost you data, weaken security and affect warranty or support claims.",
    "Entscheidend ist der genaue Build. Du findest ihn unter Einstellungen > Allgemein > Info, wenn du auf die Versionsnummer tippst.": "The exact build matters. Find it in Settings > General > About by tapping the version number.",
    "Ergebnis öffnen": "Open result",
    "Erneut prüfen": "Check again",
    "Erneut versuchen": "Try again",
    "Erscheinungsbild": "Appearance",
    "Fahr über die Balken oder tippe auf eine Stelle.": "Move over the bars or tap anywhere on them.",
    "Fehler in den Daten sind möglich.": "The data may contain errors.",
    "Für diese Kombination verlinkt AppleDB keine Anleitung.": "AppleDB links no guide for this combination.",
    "Für einen Jailbreak reicht Kernel-Zugriff allein nicht. Hier steht, was für diesen Chip belegt ist.": "Kernel access alone isn’t enough for a jailbreak. This shows what is documented for this chip.",
    "Für genau dieses Gerät und diesen Build ist ein öffentliches Tool bekannt.": "A public tool is known for exactly this device and build.",
    "Für genau dieses Gerät und diesen Build ist nur ein Teil-Jailbreak bekannt, kein vollständiger.": "Only a partial jailbreak is known for exactly this device and build, not a full one.",
    "Für genau dieses Gerät und diesen Build sind %lld öffentliche Tools bekannt.": "%lld public tools are known for exactly this device and build.",
    "Für neuere Versionen als %@ nennt Apple bisher keine Kernel-Lücken.": "Apple has not listed any kernel vulnerabilities for versions newer than %@ so far.",
    "Gegenlesen": "Cross-Check",
    "Gerät oder Build lassen sich nicht sicher bestimmen. Wähle beides manuell aus.": "The device or build can’t be determined reliably. Select both manually.",
    "Gerät suchen": "Search devices",
    "Geräte": "Devices",
    "Gespeicherte Daten löschen": "Delete saved data",
    "Haftungsausschluss": "Disclaimer",
    "Hell": "Light",
    "Hinweis von AppleDB (englisch)": "Note from AppleDB",
    "Hinweise": "Notes",
    "Impressum": "Legal notice",
    "In Entwicklung": "In development",
    "In iOS %@ geschlossene Kernel-Lücken: %lld, darunter %@": "Kernel vulnerabilities fixed in iOS %@: %lld, including %@",
    "In iOS %@ von Apple geschlossen: %@": "Fixed by Apple in iOS %@: %@",
    "In iOS %@ von Apple geschlossen: %@. Es geht um Kernel-Speicherschutz, diese Schicht nennt Apple dabei nicht.": "Fixed by Apple in iOS %@: %@. This concerns kernel memory protections; Apple does not name this layer.",
    "In iOS %@ von Apple geschlossene Kernel-Lücken: %lld. Liste unten.": "Kernel vulnerabilities fixed by Apple in iOS %@: %lld. See the list below.",
    "iOS %@ bis %@": "iOS %1$@ to %2$@",
    "iPhone, iPad und iOS sind Marken ihrer jeweiligen Inhaber.": "iPhone, iPad and iOS are trademarks of their respective owners.",
    "Jailbreak verfügbar": "Jailbreak available",
    "Jailbreakbar": "Jailbreakable",
    "JailCheck hat kein Konto, kein Tracking und keine Werbung und setzt keine Cookies.": "JailCheck has no account, no tracking and no ads, and sets no cookies.",
    "JailCheck informiert nur, enthält keine Exploits und steht in keiner Verbindung zu Apple.": "JailCheck only provides information, contains no exploits and is not affiliated with Apple.",
    "JailCheck informiert nur. Die Seite enthält keine Exploits, führt keinen Jailbreak aus und lädt keine IPAs.": "JailCheck only provides information. The site contains no exploits, runs no jailbreak and downloads no IPAs.",
    "Jede Gruppe gilt für sich. Ob dein Gerät mit deinem Build passt, zeigt „Prüfen“.": "Each group stands on its own. Use “Check” to see whether your device and build match.",
    "Jedes Gerät prüfen": "Check any device",
    "Jedes Gerät, jede Version": "Every device, every version",
    "Kannst du dein iPhone jailbreaken?": "Can you jailbreak your iPhone?",
    "Kein Jailbreak": "Not a jailbreak",
    "Kein vollständiger Jailbreak. Einzelne Tweaks laufen aber über einen Kernel-Exploit. Tester haben das für dieses Modell und diese Version bestätigt.": "Not a full jailbreak, but individual tweaks work through a kernel exploit. Testers have confirmed this for this model and version.",
    "Kein vollständiger Jailbreak. Für einzelne Tweaks führt ein Entwickler diese Kombination als unterstützt. Bestätigt ist sie nicht.": "Not a full jailbreak. A developer lists this combination as supported for individual tweaks. It is not confirmed.",
    "Keine Treffer": "No results",
    "Keine Verbindung": "No connection",
    "Kernel-Lücken, die Apple erst nach %@ geschlossen hat. Ob es dafür einen öffentlichen Exploit gibt, sagt das nicht.": "Kernel vulnerabilities that Apple fixed only after %@. This does not tell you whether a public exploit exists.",
    "Kompatibilität prüfen": "Check compatibility",
    "Laut Entwickler unterstützt, nicht bestätigt": "Supported according to the developer, not confirmed",
    "Lizenz von AppleDB": "AppleDB license",
    "Mein Gerät hat %@": "My device has %@",
    "Mein Gerät zuletzt geprüft": "My device last checked",
    "Mein Gerät": "My device",
    "Modell außerhalb der USA": "Model outside the US",
    "Nach einem Neustart ist der Jailbreak inaktiv. Du aktivierst ihn direkt am Gerät wieder, ohne Computer.": "The jailbreak is inactive after a restart. You reactivate it on the device itself, without a computer.",
    "Nach einem Neustart läuft das Gerät normal, aber ohne Jailbreak. Zum Aktivieren brauchst du einen Computer.": "After a restart the device works normally, but without the jailbreak. You need a computer to reactivate it.",
    "Nach jedem Neustart brauchst du einen Computer, damit das Gerät wieder vollständig startet.": "After every restart you need a computer for the device to boot fully.",
    "Name des Tools": "Name of the tool",
    "Name, Modellkennung oder Chip": "Name, model identifier or chip",
    "Neu seit deinem letzten Besuch": "New since your last visit",
    "Neuer Stand bei Schutzschichten": "Protection layers updated",
    "Neuere Version": "Newer version",
    "Neueste zuerst": "Newest first",
    "Neuigkeiten": "News",
    "Nicht alle Quellen waren erreichbar oder lesbar. Dort gilt der letzte Stand.": "Not all sources could be reached or read. The last known data is used there.",
    "Nicht bekannt": "Not known",
    "Nicht jailbreakbar": "Not jailbreakable",
    "Nicht jede Anleitung ist auf Geräte eingegrenzt. Prüfe dort zuerst, ob sie für deine Version gilt.": "Not every guide is limited to specific devices. First check there whether it applies to your version.",
    "Nicht überprüfbar": "Not verifiable",
    "Nur Apple und die Repositories der Entwickler. Entwicklerangaben sind nicht unabhängig geprüft.": "Only Apple and the developers’ own repositories. Developer claims are not independently verified.",
    "Nur experimentell": "Experimental only",
    "Nutze nur die hier verlinkten Adressen, keine Suchtreffer oder Videos.": "Use only the addresses linked here, not search results or videos.",
    "Offizielle Links": "Official links",
    "Offizielle Seite öffnen": "Open the official site",
    "Offizielle Website": "Official website",
    "Projekt auf GitHub": "Project on GitHub",
    "Prüfen": "Check",
    "Quelle: Apples Angaben in der US-Schwachstellendatenbank NVD. Stand: %@": "Source: Apple’s descriptions in the US National Vulnerability Database (NVD). As of: %@",
    "Quellen": "Sources",
    "Risiken": "Risks",
    "Safari löscht gespeicherte Daten nach etwa einer Woche ohne Besuch. Tipp: Setze ein Lesezeichen auf dieses Ergebnis, dann bleibt deine Auswahl erhalten:": "Safari deletes saved data after about a week without a visit. Tip: bookmark this result to keep your selection:",
    "Safari wurde seit deiner Auswahl aktualisiert (%@, vorher %@), vermutlich durch ein iOS-Update. Prüfe, ob deine Version noch stimmt.": "Safari has been updated since you made your selection (%@, previously %@), probably by an iOS update. Check whether your version is still correct.",
    "Schreibzugriff auf den Kernel": "Write access to the kernel",
    "Schutzschichten": "Protection layers",
    "Seite im Wiki öffnen": "Open wiki page",
    "Seiten, die für diese Version trotzdem einen Jailbreak versprechen, sind meist Betrug.": "Sites that still promise a jailbreak for this version are usually scams.",
    "Sichere dein Gerät vollständig in iCloud oder auf einem Computer.": "Back up your whole device to iCloud or a computer.",
    "Sicherheit: Ein Jailbreak schwächt Schutzfunktionen von iOS.": "Security: A jailbreak weakens iOS protections.",
    "So geht’s": "How it works",
    "Sortierung": "Order",
    "Sprache": "Language",
    "Stand: %@": "As of %@",
    "Stimmt noch": "Still correct",
    "Such dein Gerät und stell deine Version ein. Das Ergebnis siehst du sofort, und beim nächsten Besuch prüft die Seite von selbst.": "Find your device and set your version. You see the result right away, and on your next visit the site checks by itself.",
    "Teil-Jailbreak verfügbar": "Partial jailbreak available",
    "Teil-Jailbreak": "Partial jailbreak",
    "Teilweise belegt": "Partly documented",
    "Tester haben %@ bestätigt für %@. Es ist kein vollständiger Jailbreak.": "Testers have confirmed %@ for %@. It is not a full jailbreak.",
    "Tool suchen": "Search tools",
    "Tweaks bestätigt": "Tweaks confirmed",
    "Tweaks evtl. möglich": "Tweaks may work",
    "Tweaks möglich": "Tweaks possible",
    "Tweaks ohne Jailbreak": "Tweaks without a jailbreak",
    "Tweaks verfügbar": "Tweaks available",
    "Typ nicht angegeben": "Type not specified",
    "Typ": "Type",
    "Umgehung nicht vollständig belegt: %@": "Bypass not fully documented: %@",
    "Umgehung von Kernel-Speicherschutz, Schicht nicht genannt": "Bypass of kernel memory protections, layer not named",
    "Umgehung von MIE": "Bypass of MIE",
    "Umgehung von PAC": "Bypass of PAC",
    "Umgehung von PPL": "Bypass of PPL",
    "Umgehung von SPTM oder TXM": "Bypass of SPTM or TXM",
    "Unabhängig von AppleDB ist Folgendes bekannt:": "Independently of AppleDB, the following is known:",
    "Unbekannt": "Unknown",
    "Unter „Mein Gerät“ siehst du, was seit deinem letzten Besuch neu ist: Jailbreaks, Tweak-Werkzeuge, Änderungen bei Schutzschichten und geschlossene Kernel-Lücken. Mitteilungen im Hintergrund kann diese Webseite nicht senden.": "“My device” shows what is new since your last visit: jailbreaks, tweak tools, changes to protection layers and fixed kernel vulnerabilities. This website can’t send notifications in the background.",
    "Unterstützte Kombinationen": "Supported combinations",
    "Updates: Ein iOS-Update entfernt den Jailbreak, und ein Zurück ist meist nicht möglich.": "Updates: An iOS update removes the jailbreak, and going back is usually not possible.",
    "US-Modell": "US model",
    "Vergleiche Modell und Build genau. Schon eine andere Build-Nummer kann nicht unterstützt sein.": "Compare model and build carefully. Even a different build number may not be supported.",
    "Verlinkte Seiten gehören ihren jeweiligen Betreibern. JailCheck steht in keiner Verbindung zu Apple, AppleDB oder den genannten Projekten.": "Linked sites belong to their respective operators. JailCheck is not affiliated with Apple, AppleDB or the projects mentioned.",
    "Vermutlich deine Version": "Probably your version",
    "Versionen": "Versions",
    "Versionen: %@": "Versions: %@",
    "Von Apple geschlossen": "Fixed by Apple",
    "Von Testern bestätigt": "Confirmed by testers",
    "Vorsicht vor Seiten, die Geld, Umfragen oder Profile für einen Jailbreak verlangen.": "Beware of sites that ask for money, surveys or profiles in exchange for a jailbreak.",
    "Weitere Builds": "Other builds",
    "Wird geladen …": "Loading…",
    "Wird geprüft …": "Checking…",
    "Zu iOS %@ liegen in der Datenbank noch keine Angaben vor.": "The database has no information about iOS %@ yet.",
    "Zuletzt abgeglichen": "Last synced",
    "Zuletzt aktualisiert: %@": "Last updated: %@",
    "Zum Beispiel vor einem Kauf: Such ein Modell und zieh den Regler über die Versionen.": "Before you buy one, for example: find a model and drag the slider across the versions.",
    "Ältere Version": "Older version",
    "Ändern": "Change"
  };

  const dark = window.matchMedia("(prefers-color-scheme: dark)");

  function read(key, allowed) {
    try {
      const value = JSON.parse(localStorage.getItem("jailcheck." + key));
      return allowed.indexOf(value) >= 0 ? value : "system";
    } catch (error) {
      return "system";
    }
  }

  function save(key, value) { try { localStorage.setItem("jailcheck." + key, JSON.stringify(value)); } catch (error) { /* lasts until the page is closed */ } }

  let theme = read("theme", ["light", "dark"]), choice = read("language", ["de", "en"]);

  function language() { return choice !== "system" ? choice : /^de\b/i.test(navigator.language || "") ? "de" : "en"; }

  function apply() {
    const isDark = theme === "dark" || (theme === "system" && dark.matches);
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
    document.documentElement.lang = language();
    if (document.body) tint();
  }

  /** Older Safari versions and Android colour the bar of the browser with this entry, like the top of the page. */
  function tint() { document.querySelector("meta[name=theme-color]").content = getComputedStyle(document.body).getPropertyValue("--head").trim(); }

  /** Placeholders are the same as in the app: %@ and %lld in order, or %1$@ with a position. */
  function t(key) {
    const values = Array.prototype.slice.call(arguments, 1), plural = PLURALS[key];
    let next = 0;
    const text = plural ? plural[language()][values[0] === 1 ? 0 : 1] : language() === "de" ? key : EN[key] || key;
    return text.replace(/%(?:(\d)\$)?(?:@|lld)/g, function (match, position) { return String(values[position ? position - 1 : next++]); });
  }

  apply();
  // Older Safari versions only know addListener.
  if (dark.addEventListener) dark.addEventListener("change", apply); else dark.addListener(apply);

  return {
    t: t, language: language, tint: tint,
    choice: function () { return choice; }, setLanguage: function (value) { choice = value; save("language", value); apply(); },
    theme: function () { return theme; }, setTheme: function (value) { theme = value; save("theme", value); apply(); }
  };
})();
