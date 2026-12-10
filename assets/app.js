/* PPM Notes player. Components render (data, strings) into DOM; state lives on <html> data-* attributes,
   the URL hash (#u3s2b4) and localStorage (settings only). */
(function () {
  "use strict";
  const DATA = window.PPM_DATA, S = window.PPM_STRINGS, AUDIO = window.PPM_AUDIO || {};
  const root = document.documentElement;
  const THEMES = ["ink", "paper", "slate"], SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2], GAP_MS = 280;

  /* ---------- flat playlist ---------- */
  const flat = [];
  DATA.units.forEach((u, ui) => u.sections.forEach((s, si) => s.blocks.forEach((b, bi) =>
    flat.push({ u, s, b, ui, si, bi }))));
  const indexOf = id => { const i = flat.findIndex(x => x.b.id === id);
    if (i >= 0) return i;
    const sec = flat.findIndex(x => x.s.id === String(id).replace(/b\d+$/, ""));
    return Math.max(0, sec); };
  const sectionStart = i => i - flat[i].bi;
  const sectionCount = DATA.units.reduce((n, u) => n + u.sections.length, 0);

  /* ---------- helpers ---------- */
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
      else if (k === "html") e.innerHTML = v;
      else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
    }
    kids.flat().forEach(c => c != null && e.append(c));
    return e;
  };
  const icon = name => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("class", "icon"); s.setAttribute("aria-hidden", "true");
    const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#i-" + name);
    s.append(u); return s; };
  const store = { get: k => { try { return localStorage.getItem("ppm." + k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem("ppm." + k, v); } catch (e) { /* private mode */ } } };

  /* ---------- components ---------- */
  function BlockView(b) {
    const box = el("div", { class: "blk " + b.type, "data-id": b.id });
    if (b.type === "title") box.append(el("h2", { html: b.html }));
    else if (b.type === "h") box.append(el("h4", { html: b.html }));
    else if (b.type === "p") box.append(el("p", { html: b.html }));
    else if (b.type === "ul" || b.type === "ol") {
      const list = el(b.type, b.type === "ol" ? { class: "steps" } : {});
      b.items.forEach((t, i) => { const li = el("li", { html: t }); li.style.setProperty("--i", i); list.append(li); });
      box.append(list);
    } else if (b.type === "table") {
      const t = el("table", {}, el("thead", {}, el("tr", {}, b.head.map(h => el("th", { html: h })))));
      const body = el("tbody");
      b.rows.forEach((r, i) => { const tr = el("tr", {}, r.map(c => el("td", { html: c }))); tr.style.setProperty("--i", i); body.append(tr); });
      t.append(body); box.append(el("div", { class: "tbl" }, t));
    }
    return box;
  }

  function Toc(onPick) {
    const nav = el("nav", { class: "toc", "aria-label": S["nav.contents"] });
    DATA.units.forEach(u => {
      nav.append(el("h3", {}, `${S["nav.unit"]} ${u.n}: ${u.title}`));
      u.sections.forEach(s => nav.append(el("a", { href: "#" + s.id, "data-sec": s.id,
        on: { click: e => { e.preventDefault(); onPick(s.id); } } }, s.title)));
    });
    return nav;
  }

  function NotesView(actions) {
    const wrap = el("article", { class: "notes notes-only" });
    wrap.append(el("p", { class: "legend" }, S["tag.tb"]));
    DATA.units.forEach(u => {
      wrap.append(el("h2", { class: "unit-h", id: "unit" + u.n }, `${S["nav.unit"]} ${u.n}: ${u.title}`));
      u.sections.forEach(s => {
        const [first, ...rest] = s.blocks;
        const head = el("div", { class: "sec-h" }, BlockView(first),
          el("button", { class: "btn icon-only", "aria-label": S["ctl.readAloud"], title: S["ctl.readAloud"],
            on: { click: () => actions.readAloud(s.id) } }, icon("speak")),
          el("button", { class: "btn icon-only", "aria-label": S["ctl.toVideo"], title: S["ctl.toVideo"],
            on: { click: () => actions.watch(s.id) } }, icon("video")));
        wrap.append(el("section", { id: s.id, "aria-label": s.title }, head, rest.map(BlockView)));
      });
    });
    return wrap;
  }

  function Settings(apply) {
    const sel = (key, opts, label) => {
      const s = el("select", { class: "select", "aria-label": label,
        on: { change: e => apply(key, e.target.value) } },
        opts.map(([v, t]) => el("option", { value: v }, t)));
      s.dataset.key = key; return el("label", {}, label, s);
    };
    const scheme = el("input", { type: "checkbox", "aria-label": S["set.scheme"],
      on: { change: e => apply("scheme", e.target.checked ? "dark" : "light") } });
    scheme.dataset.key = "scheme";
    return el("details", { class: "settings" },
      el("summary", { class: "btn icon-only", "aria-label": S["set.title"], title: S["set.title"], role: "button" }, icon("gear")),
      el("div", { class: "panel" },
        sel("theme", THEMES.map(t => [t, S["theme." + t]]), S["set.theme"]),
        el("label", {}, S["set.scheme"], scheme),
        sel("voice", [["male", S["voice.male"]], ["female", S["voice.female"]]], S["set.voice"]),
        sel("speed", SPEEDS.map(v => [String(v), v + "x"]), S["set.speed"]),
        el("div", { class: "keys" }, S["keys"])));
  }

  /* ---------- player ---------- */
  const audio = new Audio();
  audio.preload = "auto";
  if ("preservesPitch" in audio) audio.preservesPitch = true;
  let pos = 0, playing = false, timer = null;

  const settings = {
    theme: store.get("theme") || "ink",
    scheme: store.get("scheme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    voice: store.get("voice") || "male",
    speed: store.get("speed") || "1",
  };

  function clipFor(id) {
    const entry = (AUDIO[settings.voice] || {})[id];
    return entry ? { src: `audio/${settings.voice}/${entry[0]}`, dur: entry[1] } : null;
  }

  function stopAudio() { clearTimeout(timer); audio.pause(); }

  function playCurrent() {
    stopAudio();
    if (!playing) return;
    const clip = clipFor(flat[pos].b.id);
    const step = clip ? clip.dur / Number(settings.speed) : flat[pos].b.say.split(" ").length / 2.6 / Number(settings.speed);
    const n = (flat[pos].b.items || flat[pos].b.rows || []).length;
    document.querySelectorAll(`.blk[data-id="${flat[pos].b.id}"]`).forEach(e => e.style.setProperty("--step", n ? (step * 0.75 / n).toFixed(2) + "s" : "0s"));
    if (clip) {
      audio.src = clip.src;
      audio.playbackRate = Number(settings.speed);
      audio.play().catch(() => setPlaying(false));
    } else timer = setTimeout(advance, step * 1000);
  }

  function advance() {
    if (pos < flat.length - 1) { timer = setTimeout(() => go(pos + 1, true), GAP_MS); }
    else setPlaying(false);
  }
  audio.addEventListener("ended", advance);

  function setPlaying(on) {
    playing = on;
    root.dataset.playing = String(on);
    ui.playBtn.replaceChildren(icon(on ? "pause" : "play"));
    ui.playBtn.setAttribute("aria-label", S[on ? "ctl.pause" : "ctl.play"]);
    if (on) playCurrent(); else stopAudio();
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = on ? "playing" : "paused";
  }

  function go(i, keepPlaying) {
    pos = Math.min(flat.length - 1, Math.max(0, i));
    render();
    history.replaceState(null, "", location.search + "#" + flat[pos].b.id);
    if (playing || keepPlaying) { playing = true; playCurrent(); }
  }

  /* ---------- rendering ---------- */
  const ui = {};
  let stageSec = null;

  function renderStage() {
    const cur = flat[pos];
    if (stageSec !== cur.s.id) {
      stageSec = cur.s.id;
      ui.stage.replaceChildren(el("div", { class: "crumb" }, `${S["nav.unit"]} ${cur.u.n} · ${cur.u.title}`),
        ...cur.s.blocks.map(BlockView));
      ui.view.scrollTop = 0;
    }
    ui.stage.querySelectorAll(".blk").forEach((e, i) => {
      e.dataset.state = i < cur.bi ? "past" : i === cur.bi ? "now" : "future";
    });
    const now = ui.stage.querySelector('.blk[data-state="now"]');
    if (now && root.dataset.mode === "video") now.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function renderNotesMark() {
    ui.notes.querySelectorAll('.blk[data-state="now"]').forEach(e => e.removeAttribute("data-state"));
    if (!playing && root.dataset.mode === "notes") return;
    const e = ui.notes.querySelector(`.blk[data-id="${flat[pos].b.id}"]`);
    if (e) { e.dataset.state = "now"; if (root.dataset.mode === "notes" && playing) e.scrollIntoView({ block: "center", behavior: "smooth" }); }
  }

  function renderControls() {
    const cur = flat[pos], start = sectionStart(pos);
    ui.progress.replaceChildren(...cur.s.blocks.map((b, i) => el("button", {
      "data-state": i < cur.bi ? "done" : i === cur.bi ? "now" : "todo",
      "aria-label": `${S["pos.part"]} ${i + 1}`, on: { click: () => go(start + i) } })));
    const secNo = DATA.units.slice(0, cur.ui).reduce((n, u) => n + u.sections.length, 0) + cur.si + 1;
    ui.pos.textContent = `${S["pos.section"]} ${secNo}/${sectionCount} · ${S["pos.part"]} ${cur.bi + 1}/${cur.s.blocks.length}`;
    ui.toc.querySelectorAll("a").forEach(a => a.setAttribute("aria-current", String(a.dataset.sec === cur.s.id)));
    ui.unitSel.value = String(cur.u.n);
    if ("mediaSession" in navigator && window.MediaMetadata)
      navigator.mediaSession.metadata = new MediaMetadata({ title: cur.s.title, artist: S["app.title"], album: `${S["nav.unit"]} ${cur.u.n}: ${cur.u.title}` });
  }

  function render() { renderStage(); renderNotesMark(); renderControls(); }

  function setMode(mode) {
    root.dataset.mode = mode;
    history.replaceState(null, "", (mode === "notes" ? "?notes" : location.pathname) + location.hash);
    ui.modeBtns.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    if (mode === "notes") document.getElementById(flat[pos].s.id)?.scrollIntoView({ block: "start", behavior: "instant" });
    render();
  }

  function applySetting(key, value) {
    settings[key] = value; store.set(key, value);
    if (key === "theme" || key === "scheme") root.dataset[key] = value;
    if (key === "speed") audio.playbackRate = Number(value);
    if (key === "voice" && playing) playCurrent();
    syncSettings();
  }
  function syncSettings() {
    root.dataset.theme = settings.theme; root.dataset.scheme = settings.scheme;
    document.querySelectorAll(".panel [data-key]").forEach(c => {
      if (c.type === "checkbox") c.checked = settings.scheme === "dark"; else c.value = settings[c.dataset.key];
    });
  }

  const nextSection = d => {
    const start = sectionStart(pos);
    if (d < 0) return go(flat[pos].bi > 0 ? start : sectionStart(Math.max(0, start - 1)));
    const end = start + flat[pos].s.blocks.length;
    if (end < flat.length) go(end);
  };
  const closeToc = () => root.removeAttribute("data-toc");

  /* ---------- build ---------- */
  function mount() {
    ui.modeBtns = ["video", "notes"].map(m => el("button", { class: "btn", "data-mode": m, "aria-pressed": "false",
      on: { click: () => setMode(m) } }, icon(m), el("span", {}, S["mode." + m])));
    ui.unitSel = el("select", { class: "select unit-sel", "aria-label": S["nav.unit"],
      on: { change: e => { go(indexOf(`u${e.target.value}s1b1`)); if (root.dataset.mode === "notes") setMode("notes"); } } },
      DATA.units.map(u => el("option", { value: u.n }, `${S["nav.unit"]} ${u.n}: ${u.title}`)));
    ui.toc = Toc(id => { closeToc(); go(indexOf(id + "b1")); if (root.dataset.mode === "notes") setMode("notes"); });
    ui.stage = el("div", { class: "stage" });
    ui.notes = NotesView({
      readAloud: id => { go(indexOf(id + "b1")); setPlaying(true); },
      watch: id => { setMode("video"); go(indexOf(id + "b1")); setPlaying(true); },
    });
    ui.view = el("div", { class: "view" }, el("div", { class: "video-only", "aria-live": "polite" }, ui.stage), ui.notes);
    ui.playBtn = el("button", { class: "btn primary", "aria-label": S["ctl.play"], on: { click: () => setPlaying(!playing) } }, icon("play"));
    ui.progress = el("div", { class: "progress", role: "group", "aria-label": S["pos.part"] });
    ui.pos = el("div", { class: "pos" });
    const ctl = (name, label, fn) => el("button", { class: "btn icon-only", "aria-label": label, title: label, on: { click: fn } }, icon(name));

    document.getElementById("app").replaceWith(el("div", { class: "app" },
      el("header", { class: "bar" },
        ctl("list", S["nav.contents"], () => root.dataset.toc === "open" ? closeToc() : root.dataset.toc = "open"),
        el("div", { class: "brand" }, S["app.title"], el("small", {}, S["app.subtitle"])),
        ui.unitSel, el("div", { class: "seg" }, ui.modeBtns), el("div", { class: "spacer" }), Settings(applySetting)),
      el("div", { class: "main" }, ui.toc, ui.view),
      el("footer", { class: "controls" },
        ctl("prev", S["ctl.prevSection"], () => nextSection(-1)),
        ctl("back", S["ctl.prevBlock"], () => go(pos - 1)),
        ui.playBtn,
        ctl("fwd", S["ctl.nextBlock"], () => go(pos + 1)),
        ctl("next", S["ctl.nextSection"], () => nextSection(1)),
        ui.progress, ui.pos,
        el("span", { class: "video-only" }, ctl("notes", S["ctl.toNotes"], () => setMode("notes"))),
        el("span", { class: "notes-only" }, ctl("video", S["ctl.toVideo"], () => setMode("video"))))));
    document.querySelector(".toc-btn, .bar > .btn")?.classList.add("toc-btn");
    ui.view.addEventListener("click", e => { if (!e.target.closest(".toc")) closeToc(); });

    document.addEventListener("keydown", e => {
      if (e.target.closest("select, input, textarea")) return;
      if (e.key === " ") { e.preventDefault(); setPlaying(!playing); }
      else if (e.key === "ArrowRight") { e.preventDefault(); e.shiftKey ? nextSection(1) : go(pos + 1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); e.shiftKey ? nextSection(-1) : go(pos - 1); }
      else if (e.key === "n" || e.key === "N") setMode("notes");
      else if (e.key === "v" || e.key === "V") setMode("video");
    });
    if ("mediaSession" in navigator) {
      const ms = navigator.mediaSession;
      ms.setActionHandler("play", () => setPlaying(true));
      ms.setActionHandler("pause", () => setPlaying(false));
      ms.setActionHandler("nexttrack", () => go(pos + 1));
      ms.setActionHandler("previoustrack", () => go(pos - 1));
    }
    window.addEventListener("hashchange", () => { const id = location.hash.slice(1); if (id && id !== flat[pos].b.id) go(indexOf(id)); });
  }

  mount();
  syncSettings();
  const start = location.hash.slice(1);
  pos = start ? indexOf(start.includes("b") ? start : start + "b1") : 0;
  setMode(location.search.includes("notes") ? "notes" : "video");
  setPlaying(false);
  window.addEventListener("load", () => { if (root.dataset.mode === "notes")
    document.getElementById(flat[pos].s.id)?.scrollIntoView({ block: "start", behavior: "instant" }); });
})();
