// =====================================================================================
//  TUTORIAL — a two-question survey (who are you, what do you want to do), then a guided
//  tour of the controls that matter for that answer.
//
//  Loaded last. It drives the real interface (through window.panelUI) and waits for real
//  events (a ZIP search, a note being placed and saved), so people learn by doing. Every
//  step can be skipped, and the tour never blocks the map: the dimmed backdrop lets clicks
//  through, so placing a note works exactly as it does without the tour.
//
//  To add a path (legal professionals, researchers, …): add an entry to ROLES with its goals,
//  and add those goals to TOURS. Nothing else changes.
// =====================================================================================
(() => {
  const $ = id => document.getElementById(id);
  const KEY = "map-tool-guide";
  const store = {
    get: () => { try { return JSON.parse(localStorage.getItem(KEY) || "null") || {}; } catch (e) { return {}; } },
    set: v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* private mode: asked again next visit */ } }
  };
  const phone = matchMedia("(max-width: 640px)");
  const finePointer = matchMedia("(pointer: fine)");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const UI = window.panelUI || { show() {}, setSheet() {}, openGroup() {} };

  // ---------- what the page is doing right now ----------
  const placing = () => document.body.classList.contains("placing");
  const formOpen = () => !!document.querySelector(".rec-form");
  const exporting = () => document.body.classList.contains("exporting");
  const popupOpen = () => !!document.querySelector(".leaflet-popup");
  const zipNow = () => { try { return ZIP.current; } catch (e) { return null; } };
  const visible = el => !!el && !el.closest("[hidden]") && el.getClientRects().length > 0;

  // Events that count as "you did it", tallied so a step can ask "did this happen since I started?"
  const counts = { add: 0, zip: 0, time: 0 };
  let base = { ...counts }, mark = { ...counts };
  const happened = k => counts[k] > base[k];            // since this step began
  const sinceMark = k => counts[k] > mark[k];           // since the step marked `mark: true` (a multi-step task)
  document.addEventListener("record:add", () => { counts.add++; tick(); });
  document.addEventListener("zip:change", e => { if (e.detail?.zip) counts.zip++; tick(); });
  document.addEventListener("time:change", () => { counts.time++; tick(); });
  // Placing ends a moment before the note form opens: check after the page has finished reacting.
  document.addEventListener("record:placing", () => setTimeout(tick, 0));

  // ---------- moving the interface for a step ----------
  const tab = id => UI.show(id, "half");                // a panel tab; on phones, open the sheet
  const sheet = s => UI.setSheet(s);                    // phones only: peek (map), half, full
  const group = id => UI.openGroup(id);                 // open one card in Layers and scroll to it

  // Place a note at the middle of the visible map: for keyboards, and for anyone who finds tapping hard.
  function placeAtCenter() {
    if (!placing() && !formOpen()) $("rec-add").click();
    const m = $("map").getBoundingClientRect(), p = $("panel").getBoundingClientRect();
    const tl = $("timeline").getBoundingClientRect();
    const left = phone.matches ? m.left : Math.max(m.left, p.right);
    const bottom = visible($("timeline")) ? Math.min(m.bottom, tl.top) : m.bottom;
    const x = (left + m.right) / 2, y = (Math.max(m.top, 56) + bottom) / 2;
    $("map").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window }));
  }

  // ---------- the tours ----------
  // A step: target (selector or function), title, body (HTML), and optionally
  //   before()  – set the interface up (switch tab, open a card, move the phone sheet)
  //   skip()    – leave the step out when it doesn't apply (e.g. no ZIP card yet); such a step
  //               continues the one before it and shares its number
  //   skipIf()  – a numbered step to pass over in the moment (the note form, if no note was placed)
  //   dim:false – no spotlight (steps where the person works on the map itself)
  //   focus     – false: leave focus where the page put it; a selector: focus that instead of the card
  //   task      – { text, done(), hold?(), lost?, auto?, doLabel?, do?() }
  //               done() true → the step is done (and the tour moves on unless auto:false);
  //               once hold() has been true, if it turns false before done(), go back to step `lost`.
  const noteSteps = who => [
    {
      target: "#rec-add", before: () => tab("tab-notes"), mark: true,
      title: who === "leader" ? "Record an account in Notes" : "Testimonies go in Notes",
      body: who === "leader"
        ? "<p>Use this when a neighbor wants to tell you what they saw, heard, smelled or lived through. Each account is pinned to the place it happened.</p>"
        : "<p>A testimony is what you saw, heard, smelled or lived through, pinned to the place it happened. It can be today or years ago.</p>",
      task: { text: "Your turn: tap <b>Add a note</b>", done: () => placing() || formOpen() || sinceMark("add"), doLabel: "Tap it for me", do: () => $("rec-add").click() }
    },
    {
      target: null, dim: false,
      // Only start placing if no note has been saved yet in this tour (going Back after saving must not).
      before: () => { if (!placing() && !formOpen() && !sinceMark("add")) $("rec-add").click(); },
      title: "Now tap the map where it happened",
      body: "<p>Zoom in with <b>+</b> and <b>−</b> (or two fingers), then tap the spot: a street, a school, a block. It doesn't have to be exact.</p>",
      task: { text: "Your turn: tap the map", done: () => formOpen() || sinceMark("add"), hold: placing, lost: 0, doLabel: "Use the middle of the map", doShort: "Use the middle", do: placeAtCenter }
    },
    {
      target: () => document.querySelector(".rec-form")?.closest(".leaflet-popup"), focus: false, compact: true,
      skipIf: () => !formOpen() && !sinceMark("add"),      // passed over if they skipped placing the note
      title: who === "leader" ? "Write down their account" : "Say what happened",
      short: who === "leader"
        ? "<p>Ask before you write down a name. Leave <b>Name</b> blank to keep them anonymous.</p>"
        : "<p>Keep <b>Testimony</b>, add a title and what happened. <b>Name</b> is optional.</p>",
      body: who === "leader"
        ? `<ul><li><b>Account</b>: their words, as close as you can.</li>
             <li><b>How do you know?</b>: did they see it, measure it, or hear it from someone?</li>
             <li><b>Name</b>: ask first. Leave it blank to keep them anonymous. A name goes into an export only if the box is ticked.</li></ul>`
        : `<ul><li><b>Type</b>: keep <i>Testimony</i>.</li>
             <li><b>Title</b>: a few words, like “Smell at night on Shelby Dr”.</li>
             <li><b>Account</b>: what happened, in your own words.</li>
             <li><b>How do you know?</b>: say if you saw it yourself or heard it from someone.</li>
             <li><b>Name</b> is optional. Leave it blank to stay anonymous.</li></ul>`,
      task: { text: "Your turn: fill it in, then tap <b>Save note</b>", done: () => sinceMark("add"), hold: formOpen, lost: 0 }
    },
    {
      target: "#rec-list", before: () => tab("tab-notes"),
      title: "Saved in this browser only",
      body: who === "leader"
        ? "<p>Notes stay in this browser on this device. They aren't sent to us or anyone else. Clearing the browser's data, or a private window, loses them, so export often and keep the files somewhere safe.</p>"
        : "<p>Your note stays in this browser on this device. It isn't sent to us or anyone else, but anyone using this browser can see it, and clearing the browser's data deletes it. To share it, or keep a copy, export it and send the file yourself.</p>"
    },
    {
      target: "#rec-export", skip: () => $("rec-export").hidden, before: () => tab("tab-notes"),
      title: who === "leader" ? "Export them together" : "Export to share it",
      body: who === "leader"
        ? "<p><b>CSV</b> opens in Excel or Google Sheets; <b>GeoJSON</b> opens in mapping tools. Each row keeps the place, date, how the person knows, and the device for any measurement. Names are included only where the box was ticked.</p>"
        : "<p><b>CSV</b> opens in Excel or Google Sheets; <b>GeoJSON</b> opens in mapping tools. Send the file to an organizer, a reporter or a lawyer you trust. Your name is in it only if you ticked the box.</p>"
    }
  ];

  const zipStep = who => ({
    target: "#zip-form", before: () => sheet("peek"), focus: "#zip-input",
    title: who === "leader" ? "Pick an area by ZIP code" : "Start with your ZIP code",
    body: who === "leader"
      ? "<p>Type a 5-digit ZIP and press <b>Show</b> to get a card for the neighborhoods in it. Neighborhood data covers Shelby County, TN and DeSoto County, MS.</p>"
      : "<p>Type your 5-digit ZIP and press <b>Show</b>. The lookup happens on this page; your ZIP isn't sent to any service.</p>",
    task: { text: who === "leader" ? "Your turn: search a ZIP, like 38109" : "Your turn: enter your ZIP", done: () => happened("zip") && !!zipNow() }
  });
  const timelineStep = (title, body, task) => ({ target: "#timeline", before: () => sheet("peek"), title, body, task });
  const mapStep = (title, body, text) => ({
    target: null, dim: false, before: () => sheet("peek"), title, body,
    task: { text, done: popupOpen }
  });
  const legalStep = {
    target: "#g-legal", before: () => group("g-legal"),
    title: "Permits and legal actions",
    body: "<p>Votes, permits, filings and rulings are pinned to the site they're about: <b>P</b> a permit or vote, <b>§</b> a lawsuit or ruling, <b>!</b> an injunction motion or ruling. What a lawsuit claims is an allegation, not a finding.</p>"
  };

  const TOURS = {
    // ----- community members -----
    testimony: {
      name: "Add a testimony", icon: "quote", label: "Add my story, or something I saw or heard",
      desc: "Pin a testimony to the place it happened.", next: "nearby",
      steps: noteSteps("member")
    },
    nearby: {
      name: "What's near me", icon: "pin", label: "See what's near where I live",
      desc: "Look up your ZIP code.", next: "testimony",
      steps: [
        zipStep("member"),
        {
          target: "#zip-card", skip: () => $("zip-card").hidden, before: () => sheet("half"),
          title: "What's around you",
          body: "<p>How far the nearest part of your ZIP is from each xAI site, the turbines on record nearby, the score for the neighborhood where most residents live (or why a year has none), and permits and legal actions within 10 miles. Where data is missing, the card says so. Nothing is filled in.</p>"
        },
        mapStep("Tap anything on the map",
          "<p>Neighborhoods, power plants, turbines and legal marks each open a box that says what it is and where the information comes from.</p>",
          "Your turn: tap something on the map"),
        timelineStep("Go back in time",
          "<p>Drag the map date, or press ▶, to compare 2019 with today. Turbine counts and legal actions change with the date.</p>")
      ]
    },
    change: {
      name: "What changed", icon: "clock", label: "See what changed after xAI arrived",
      desc: "Use the timeline, from 2019 to today.", next: "testimony",
      steps: [
        timelineStep("This is the map date",
          "<p>The map shows what was on record at this date. The band above the slider marks before and after xAI arrived.</p>",
          { text: "Try it: press ▶ or drag the handle", done: () => happened("time"), auto: false }),
        {
          target: "#g-shade", before: () => tab("tab-layers"),
          title: "Neighborhood shading",
          body: "<p>Each neighborhood is colored by its cumulative impact: health, air, noise and more, from 0 (less burdened) to 100 (more). Hatched means there isn't enough data for that year. Nothing is filled in.</p>"
        },
        {
          target: "#g-infra", before: () => group("g-infra"),
          title: "Turbines and power plants",
          body: "<p>xAI's gas turbines are orange triangles. The number at each site is the latest count on record at the map date, with its source.</p>"
        },
        legalStep
      ]
    },
    // ----- community leaders -----
    data: {
      name: "Pull data", icon: "table", label: "Pull data for my neighborhood",
      desc: "Neighborhood numbers, how they're built, and files to download.", next: "exhibit",
      steps: [
        zipStep("leader"),
        {
          target: "#zip-card", skip: () => $("zip-card").hidden, before: () => sheet("half"),
          title: "Neighborhood by neighborhood",
          body: "<p>Distances to each xAI site, the score of the neighborhood where most residents live with the range across the ZIP's neighborhoods (not an average), a before-and-after table, and nearby legal actions. It says where data is missing.</p>"
        },
        {
          target: "#g-shade", before: () => tab("tab-layers"),
          title: "Choose what colors the map",
          body: "<p><b>Cumulative impact</b> combines health, air, noise and more into one score from 0 to 100. To color the map by one measure instead, like asthma or PM2.5, open a group below and pick it under <i>Shade neighborhoods by</i>.</p>"
        },
        mapStep("Tap a neighborhood for its numbers",
          "<p>The box lists every measure behind the score for the map's year, with its value, its source, and what's missing.</p>",
          "Your turn: tap a shaded neighborhood"),
        {
          target: "#score-weights", before: () => tab("tab-method"),
          title: "See how the score is built",
          body: "<p>Health counts most. Move a slider and the map updates. Your weights go into the share link, so others see the same map. Below, each input is listed with its years and source.</p>"
        },
        {
          target: ".sg-dl", before: () => tab("tab-sources"),
          title: "Download the data",
          body: "<p>Get the decisions record, the turbine counts and the research source table as JSON files. Above, each source says what kind it is: Official, Secondary (news or reference), Community, or Derived (estimated here).</p>"
        }
      ]
    },
    exhibit: {
      name: "Make a map to share", icon: "print", label: "Make a map to print or share",
      desc: "A PDF handout for a meeting or filing, or a link.", next: "legal",
      steps: [
        {
          target: ".goto", before: () => sheet("full"),
          title: "Frame the area",
          body: "<p>Jump to <b>Memphis &amp; Southaven</b> or the <b>whole TVA area</b>, then pan and zoom. You can adjust the framing again on the print screen.</p>"
        },
        {
          target: "#g-infra", before: () => tab("tab-layers"),
          title: "Choose the layers",
          body: "<p>Each group opens to switches, and the badge counts what's on. Only layers that are switched on are printed.</p>"
        },
        timelineStep("Set the date", "<p>The map, and the PDF, show what was on record at the map date.</p>"),
        {
          target: "#export-open", before: () => sheet("full"),
          title: "Save as PDF",
          body: "<p>Opens a print screen where you add a title and a note for the page. For a legal filing, you can add a page listing every source. Private notes are never included.</p>",
          task: { text: "Try it: tap <b>Save as PDF</b>", done: exporting }
        },
        {
          target: ".export-panel", skip: () => !exporting(), focus: false, compact: true,
          title: "Caption it, then save",
          short: "<p>Add a title and press <b>Save as PDF…</b> when you're ready. <b>← Back to the map</b> returns here.</p>",
          body: "<p>Add a title and a note, and tick <b>Add a page with every source</b> if it's for a filing. Then press <b>Save as PDF…</b> and choose <b>Save as PDF</b> in the print dialog. <b>← Back to the map</b> brings you back.</p>"
        },
        {
          target: "#copy-link", before: () => { if (exporting()) $("ex-close").click(); sheet("full"); },
          title: "Or share a link",
          body: "<p><b>Share this view</b> copies a link that reopens these layers, this date and this framing. If you searched a ZIP, the ZIP is in the link.</p>"
        }
      ]
    },
    legal: {
      name: "Follow legal actions", icon: "scale", label: "Follow permits and legal actions",
      desc: "Votes, permits, lawsuits and rulings, by date.", next: "exhibit",
      steps: [
        legalStep,
        {
          target: "#xr-list-wrap", before: () => { group("g-legal"); $("xr-list-wrap").open = true; },
          title: "Every decision, in order",
          body: "<p>Tap one to fly to it on the map and read its details and source. The checkboxes above filter by level of government; all are on to start.</p>"
        },
        timelineStep("The record follows the date",
          "<p>The map shows what was on record through the map date. Slide back to see what had been filed or decided at any point.</p>"),
        {
          target: ".sg-claims", before: () => tab("tab-sources"),
          title: "Read the labels",
          body: "<p>Each item says what kind of claim it is: <b>Alleged</b> (in a court filing, not proven), <b>Permitted</b>, <b>Ruled</b>, <b>Reported</b> or <b>Estimated</b>. Check the source before you quote it.</p>"
        },
        {
          target: ".tool-actions", before: () => sheet("full"),
          title: "Bring it to a meeting",
          body: "<p><b>Save as PDF</b> makes a one-page handout, with a page of sources added if it's for a filing. <b>Share this view</b> copies a link to exactly this map.</p>"
        }
      ]
    },
    collect: {
      name: "Collect testimonies", icon: "clipboard", label: "Collect testimonies from neighbors",
      desc: "Record accounts with how each person knows, then export them.", next: "data",
      steps: noteSteps("leader")
    }
  };

  const ROLES = {
    member: {
      label: "Community member", icon: "home",
      desc: "I live, work or go to school near the xAI sites, or care about someone who does.",
      goals: ["testimony", "nearby", "change"]
    },
    leader: {
      label: "Community leader or organizer", icon: "people",
      desc: "I organize neighbors, lead a group, or speak at meetings and hearings.",
      goals: ["data", "exhibit", "legal", "collect"]
    }
  };

  const ICONS = {
    home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M15.5 14.2A5 5 0 0 1 21 19"/>',
    quote: '<path d="M20 15a2 2 0 0 1-2 2H8l-4 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/><path d="M8.5 8.5h7M8.5 12h4.5"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>',
    print: '<path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="7.5" rx="2"/><path d="M7 14h10v6.5H7z"/>',
    scale: '<path d="M12 3.5v17M7 20.5h10M5 7h14"/><path d="m5 7-2.5 6a2.5 2.5 0 0 0 5 0z"/><path d="m19 7-2.5 6a2.5 2.5 0 0 0 5 0z"/>',
    clipboard: '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3h6v1.5M8.5 10h7M8.5 14h7M8.5 18h4"/>'
  };
  const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ""}</svg>`;

  // =====================================================================================
  //  SURVEY: who are you, then what do you want to do first
  // =====================================================================================
  const dlg = document.createElement("dialog");
  dlg.className = "tour-survey";
  dlg.setAttribute("aria-labelledby", "ts-title");
  document.body.appendChild(dlg);
  let chosenRole = null;

  function optionHtml(key, o, attr) {
    return `<button class="ts-option" type="button" ${attr}="${key}">
      <span class="ts-ic">${icon(o.icon)}</span>
      <span class="ts-text"><b>${o.label}</b><span>${o.desc}</span></span>
      <svg class="ts-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>`;
  }
  function surveyRole() {
    dlg.innerHTML = `<div class="ts-inner">
      <p class="ts-eyebrow">Welcome · Question 1 of 2</p>
      <h2 class="ts-title" id="ts-title" tabindex="-1">Which describes you best?</h2>
      <p class="ts-lede">Two quick questions, and we'll show you the parts of the map that matter to you. It takes about a minute.</p>
      <div class="ts-options">${Object.entries(ROLES).map(([k, r]) => optionHtml(k, r, "data-role")).join("")}</div>
      <div class="ts-foot"><button class="ts-skip" type="button" data-skip>Skip, I'll explore on my own</button></div></div>`;
    dlg.querySelector("#ts-title").focus();
  }
  function surveyGoal(role) {
    const r = ROLES[role];
    dlg.innerHTML = `<div class="ts-inner">
      <p class="ts-eyebrow">${r.label} · Question 2 of 2</p>
      <h2 class="ts-title" id="ts-title" tabindex="-1">What would you like to do first?</h2>
      <p class="ts-lede">Pick one. You can take the other tours later from <b>Guide</b> at the top of the page.</p>
      <div class="ts-options">${r.goals.map(g => optionHtml(g, TOURS[g], "data-goal")).join("")}</div>
      <div class="ts-foot"><button class="ts-back" type="button" data-back>← Back</button><button class="ts-skip" type="button" data-skip>Skip the tour</button></div></div>`;
    chosenRole = role;
    dlg.querySelector("#ts-title").focus();
  }
  function openSurvey(role) {
    if (exporting()) return;                            // not over the PDF screen
    endTour();
    $("guide-open")?.classList.remove("is-new");
    role && ROLES[role] ? surveyGoal(role) : surveyRole();
    if (!dlg.open) dlg.showModal();
    dlg.querySelector("#ts-title")?.focus();
  }
  function closeSurvey() {
    if (dlg.open) dlg.close();
    store.set({ ...store.get(), seen: true });
  }
  dlg.addEventListener("click", e => {
    if (e.target === dlg) return closeSurvey();         // a click on the backdrop
    const r = e.target.closest("[data-role]"), g = e.target.closest("[data-goal]");
    if (r) return surveyGoal(r.dataset.role);
    if (g) {
      const role = chosenRole;
      closeSurvey();
      store.set({ ...store.get(), role, goal: g.dataset.goal });
      return startTour(g.dataset.goal);
    }
    if (e.target.closest("[data-back]")) return surveyRole();
    if (e.target.closest("[data-skip]")) { closeSurvey(); $("guide-open")?.focus(); }
  });
  dlg.addEventListener("cancel", () => store.set({ ...store.get(), seen: true }));

  // =====================================================================================
  //  TOUR: a spotlight on the real control, and a card that says what to do with it
  // =====================================================================================
  const spot = document.createElement("div");
  spot.className = "tour-spot";
  spot.hidden = true;
  const card = document.createElement("div");
  card.className = "tour-card";
  card.hidden = true;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "false");
  card.setAttribute("aria-labelledby", "tour-title");
  card.setAttribute("aria-describedby", "tour-body");
  card.innerHTML = `
    <div class="tour-top"><span class="tour-count" id="tour-count"></span>
      <button class="tour-x" type="button" data-end aria-label="End the tour">×</button></div>
    <div class="tour-bar" aria-hidden="true"><i id="tour-fill"></i></div>
    <h2 id="tour-title" tabindex="-1"></h2>
    <div class="tour-body" id="tour-body"></div>
    <p class="tour-task" id="tour-task" hidden><span class="tour-dot" aria-hidden="true"></span><span id="tour-task-text"></span></p>
    <div class="tour-actions">
      <button class="btn tour-do" type="button" id="tour-do" hidden></button>
      <span class="tour-nav">
        <button class="btn tour-back" type="button" id="tour-back">Back</button>
        <button class="btn btn-primary tour-next" type="button" id="tour-next">Next</button>
      </span>
    </div>
    <p class="sr-only" aria-live="polite" id="tour-live"></p>`;
  document.body.append(spot, card);

  let tour = null;           // { goal, steps, i, done, armed, timer }
  let raf = 0, interval = 0;

  const stepsOf = goal => [...TOURS[goal].steps, finishStep(goal)];
  function finishStep(goal) {
    const next = TOURS[TOURS[goal].next];
    return {
      target: null, finish: true, center: true,
      title: "You're set",
      body: `<ul class="tour-tips">
        <li>Hatched areas have <b>missing data</b>. Missing data is never filled in.</li>
        <li>Tap anything on the map to see what it is and where it comes from.</li>
        <li>Open the tours again any time with <b>Guide</b> at the top of the page.</li></ul>`,
      nextGoal: TOURS[goal].next, nextLabel: next ? `Next: ${next.name.toLowerCase()}` : ""
    };
  }

  function startTour(goal) {
    if (!TOURS[goal]) return;
    endTour();
    tour = { goal, steps: stepsOf(goal), i: -1 };
    document.body.classList.add("touring");
    card.hidden = false;
    go(0, 1);
    const loop = () => { position(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    interval = setInterval(() => { tick(); position(); }, 300);   // frames pause in background tabs; this doesn't
  }
  // Leaving a step whose task wasn't finished: don't leave the map waiting for a note to be placed,
  // or the next tap on the map (in this tour or the next) would open a note form.
  function dropUnfinished() {
    const s = tour?.steps[tour.i];
    if (s?.task && !tour.done && placing()) $("rec-add").click();
  }
  function endTour() {
    if (!tour) return;
    dropUnfinished();
    if (placing() && !formOpen()) $("rec-add").click();   // a finished tour never leaves the map waiting for a note
    clearTimeout(tour.timer);
    tour = null;
    cancelAnimationFrame(raf); clearInterval(interval);
    document.body.classList.remove("touring");
    card.hidden = true; spot.hidden = true;
    card.classList.remove("is-docked", "is-center");
  }

  const resolve = s => {
    const el = typeof s.target === "function" ? s.target() : s.target ? document.querySelector(s.target) : null;
    return visible(el) ? el : null;
  };

  // Move to step i (dir: +1 forward, -1 back), passing over steps that don't apply.
  function go(i, dir = 1, auto = false) {
    if (!tour) return;
    clearTimeout(tour.timer);
    const steps = tour.steps;
    while (i > 0 && i < steps.length && (steps[i].skip?.() || steps[i].skipIf?.())) i += dir;
    if (i >= steps.length) return endTour();
    if (i < 0) i = 0;
    tour.i = i;
    const s = steps[i];
    try { s.before?.(); } catch (e) { /* a step's setup failing shouldn't end the tour */ }
    base = { ...counts };
    if (s.mark) mark = { ...counts };
    tour.armed = false; tour.lostAt = 0;
    tour.done = !!s.task && !!s.task.done();
    // Already done on arrival: wait for Next, unless the tour got here on its own (someone who
    // saves a note quickly shouldn't be asked to save it again).
    if (tour.done && auto && s.task.auto !== false) tour.timer = setTimeout(() => go(tour.i + 1, 1, true), 700);
    render(s);
    // Targets in the scrolling panel: bring them into view once tabs and the sheet have moved.
    setTimeout(() => {
      const el = resolve(s);
      if (el && el.closest("#panel-body, .panel")) el.scrollIntoView({ block: el.offsetHeight > 280 ? "start" : "center", behavior: reduceMotion.matches ? "auto" : "smooth" });
    }, 260);
    // Focus: the card's heading, unless the step leaves focus on the page (a form) or names a field.
    const live = $("tour-live");
    live.textContent = "";
    if (s.focus === false || (s.focus && finePointer.matches)) {
      if (s.focus) setTimeout(() => document.querySelector(s.focus)?.focus(), 300);
      setTimeout(() => { live.textContent = `${$("tour-count").textContent}. ${s.title}. ${$("tour-body").textContent.trim()}`; }, 120);
    } else {
      setTimeout(() => $("tour-title").focus({ preventScroll: true }), 60);
      // The heading is read on focus; the step's text follows through the live region.
      setTimeout(() => { live.textContent = $("tour-body").textContent.trim(); }, 400);
    }
  }

  function render(s) {
    // Conditional steps (the ZIP card after a search, the caption screen after "Save as PDF", the
    // export buttons once a note exists) continue the step before them and share its number, so
    // the count never jumps or changes total. The closing step isn't counted either.
    const counted = x => !x.finish && !x.skip;
    const steps = tour.steps, n = steps.filter(counted).length;
    const at = Math.max(1, steps.slice(0, tour.i + 1).filter(counted).length);
    const t = TOURS[tour.goal];
    $("tour-count").textContent = s.finish ? t.name : `${t.name} · Step ${at} of ${n}`;
    $("tour-fill").style.width = `${s.finish ? 100 : (at / n) * 100}%`;
    $("tour-title").textContent = s.title;
    // Phones, on steps done on the map or in its note form: a short version (or none) so the map shows.
    const compact = s.dim === false || !!s.compact;
    $("tour-body").innerHTML = phone.matches && compact ? (s.short || "") : s.body;
    const task = $("tour-task");
    task.hidden = !s.task;
    if (s.task) {
      $("tour-task-text").innerHTML = s.task.text;
      task.classList.toggle("is-done", tour.done);
      if (tour.done) $("tour-task-text").textContent = "Done";
    }
    const doBtn = $("tour-do");
    doBtn.hidden = !(s.task?.do) || tour.done;
    if (s.task?.do) doBtn.textContent = (phone.matches && s.task.doShort) || s.task.doLabel;
    $("tour-back").hidden = tour.i === 0 || s.finish;
    const next = $("tour-next");
    if (s.finish) {
      next.textContent = "Done";
      doBtn.hidden = !s.nextGoal;
      doBtn.textContent = s.nextLabel;
    } else {
      const more = steps.slice(tour.i + 1).some(x => !x.finish && !x.skip?.() && !x.skipIf?.());
      next.textContent = more ? "Next" : "Finish";
    }
    card.classList.toggle("is-waiting", !!s.task && !tour.done);
    card.classList.toggle("is-finish", !!s.finish);
    card.classList.toggle("is-compact", compact);
  }

  // Check the current step's task: finished, or undone (the person cancelled), or still waiting.
  function tick() {
    if (!tour) return;
    const s = tour.steps[tour.i];
    if (!s?.task) return;
    const t = s.task;
    if (!tour.done && t.done()) {
      tour.done = true;
      $("tour-task").classList.add("is-done");
      $("tour-task-text").textContent = "Done";
      if (document.activeElement === $("tour-do")) $("tour-next").focus({ preventScroll: true });
      $("tour-do").hidden = true;
      $("tour-live").textContent = "Done.";
      card.classList.remove("is-waiting");
      if (t.auto !== false) tour.timer = setTimeout(() => go(tour.i + 1, 1, true), 700);
      return;
    }
    if (tour.done || !t.hold) return;
    if (t.hold()) { tour.armed = true; tour.lostAt = 0; return; }
    if (!tour.armed) return;
    // Undone (Esc while placing, Cancel on the form): step back once it has stayed undone a moment.
    if (!tour.lostAt) tour.lostAt = Date.now();
    else if (Date.now() - tour.lostAt > 400) go(t.lost ?? tour.i - 1, -1);
  }

  // ---------- where the spotlight and the card go ----------
  const NAV = () => document.querySelector(".site-nav")?.offsetHeight || 56;
  function position() {
    if (!tour) return;
    const s = tour.steps[tour.i];
    const el = resolve(s);
    const vw = innerWidth, vh = innerHeight, M = 12, top0 = NAV() + M;
    let r = null;
    if (el && s.dim !== false && !s.center) {
      const b = el.getBoundingClientRect(), pad = 6;
      r = { left: b.left - pad, top: b.top - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
      r.right = r.left + r.width; r.bottom = r.top + r.height;
      Object.assign(spot.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      spot.hidden = false;
      spot.classList.remove("is-bare");
    } else if (s.center) {
      Object.assign(spot.style, { left: `${vw / 2}px`, top: `${vh / 2}px`, width: "0px", height: "0px" });
      spot.hidden = false;
      spot.classList.add("is-bare");
    } else {
      spot.hidden = true;
    }
    // The element the card should stay clear of (a form popup has no spotlight ring but still matters).
    const avoid = el ? el.getBoundingClientRect() : null;
    const cw = card.offsetWidth, ch = card.offsetHeight;
    let x, y, mode = "float";
    if (s.center) {
      x = (vw - cw) / 2; y = Math.max(top0, (vh - ch) / 2); mode = "center";
    } else if (phone.matches || !avoid || avoid.width * avoid.height > 0.35 * vw * vh) {
      mode = "dock";
      x = phone.matches ? 10 : vw - cw - 16;
      // Phones: dock wherever the target isn't. Desktop: the map's top-right corner.
      const below = avoid && (avoid.top + avoid.height / 2) < vh / 2;
      y = phone.matches && below ? vh - ch - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tabbar-h")) || 68) - 10 : top0;
      if (phone.matches && !avoid) y = top0;
    } else {
      const clampY = v => Math.min(Math.max(v, top0), vh - ch - M);
      const clampX = v => Math.min(Math.max(v, M), vw - cw - M);
      const gap = 16;
      const opts = [
        { ok: avoid.right + gap + cw <= vw - M, x: avoid.right + gap, y: clampY(avoid.top) },
        { ok: avoid.left - gap - cw >= M, x: avoid.left - gap - cw, y: clampY(avoid.top) },
        { ok: avoid.bottom + gap + ch <= vh - M, x: clampX(avoid.left), y: avoid.bottom + gap },
        { ok: avoid.top - gap - ch >= top0, x: clampX(avoid.left), y: avoid.top - gap - ch }
      ];
      const o = opts.find(o => o.ok);
      if (o) { x = o.x; y = o.y; } else { mode = "dock"; x = vw - cw - 16; y = top0; }
    }
    card.style.left = `${Math.round(x)}px`;
    card.style.top = `${Math.round(y)}px`;
    card.classList.toggle("is-docked", mode === "dock");
    card.classList.toggle("is-center", mode === "center");
  }

  // ---------- card buttons and keys ----------
  card.addEventListener("click", e => {
    if (!tour) return;
    const s = tour.steps[tour.i];
    if (e.target.closest("[data-end]")) { endTour(); $("guide-open")?.focus(); return; }
    if (e.target.closest("#tour-back")) { dropUnfinished(); return go(tour.i - 1, -1); }
    if (e.target.closest("#tour-next")) {
      if (s.finish) { endTour(); $("guide-open")?.focus(); return; }
      dropUnfinished();
      return go(tour.i + 1, 1);
    }
    if (e.target.closest("#tour-do")) {
      if (s.finish) return startTour(s.nextGoal);
      s.task?.do?.();
      setTimeout(tick, 50);
    }
  });
  card.addEventListener("keydown", e => {
    // Esc belongs to the page while a note is being placed or a PDF is being set up.
    if (e.key === "Escape" && !placing() && !exporting()) { e.preventDefault(); endTour(); $("guide-open")?.focus(); }
  });
  addEventListener("resize", () => tour && position());

  // =====================================================================================
  //  ENTRY POINTS: the Guide button, and the first visit
  // =====================================================================================
  $("guide-open")?.addEventListener("click", () => openSurvey());
  window.mapGuide = { open: openSurvey, start: startTour, end: endTour, ROLES, TOURS };

  // First visit: ask. But someone arriving from a shared link or a printed exhibit's QR code came
  // to see a particular view, so don't put a dialog in front of it: point at the Guide button instead.
  const entry = window.MAP_ENTRY || { hash: location.hash };
  if (!store.get().seen) {
    if ((entry.hash || "").length > 1) $("guide-open")?.classList.add("is-new");
    else setTimeout(() => { if (!exporting() && !store.get().seen) openSurvey(); }, 400);
  }
})();
