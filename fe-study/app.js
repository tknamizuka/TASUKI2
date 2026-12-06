/* 情報処理 過去問ノート（基本情報・応用情報）— vanilla JS, no build step.
   Data: data/index.js (window.FE_DATA), data/meta.js (window.FE_META, optional),
         data/exp/<exam>.js (window.FE_EXP[exam], loaded on demand). */
(function () {
  "use strict";

  var DATA = window.FE_DATA;
  var META = window.FE_META || { topics: [], t: {}, kw: {} };
  window.FE_EXP = window.FE_EXP || {};
  var EXAMS = DATA.exams;
  var KANA = ["ア", "イ", "ウ", "エ"];
  var FIELDS = ["テクノロジ系", "マネジメント系", "ストラテジ系"];
  // topic index ranges per field, matching the order of META.topics
  var FIELD_OF_TOPIC = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2];
  var STORE_KEY = "fe-study-v1";
  var FAM_KEY = "fe-study-fam";
  // Exam families. Every tab shows one family at a time; the switch sits at the top of each tab.
  var FAMS = {
    fe: {
      short: "基本情報", name: "基本情報技術者試験", dojo: "https://www.fe-siken.com/kakomon/",
      lead: "科目A・午前",
      pass: "基本情報の科目Aは1,000点満点中600点が合格基準です。正答率60%超を安定して出せることが目安になります。",
      credit: "出典：独立行政法人情報処理推進機構（IPA）基本情報技術者試験 平成21年度春期〜令和元年度秋期 午前問題、令和5〜8年度 科目A公開問題。問題と正解はIPA公表のもの、解説は本アプリ独自のものです。令和2〜4年度は問題が公開されていません。"
    },
    ap: {
      short: "応用情報", name: "応用情報技術者試験", dojo: "https://www.ap-siken.com/kakomon/",
      lead: "午前",
      pass: "応用情報の午前は80問中48問（60点）以上の正解が基準です。午前を通過すると午後（記述式）が採点されます。",
      credit: "出典：独立行政法人情報処理推進機構（IPA）応用情報技術者試験 平成27年度秋期〜令和7年度秋期 午前問題（直近20回分）。問題と正解はIPA公表のもの、解説は本アプリ独自のものです。午後問題は収録していません。"
    }
  };
  var FAM_ORDER = ["fe", "ap"].filter(function (f) {
    return window.FE_DATA.exams.some(function (e) { return (e.fam || "fe") === f; });
  });
  var app = document.getElementById("app");
  var tabsEl = document.getElementById("tabs");

  /* ---------- storage ---------- */
  var mem = { h: {}, b: {} }; // h[key] = [lastChoice, correct, wrong, lastTs]; b[key] = 1
  var fam = FAM_ORDER[0];
  try {
    var f0 = localStorage.getItem(FAM_KEY);
    if (FAM_ORDER.indexOf(f0) >= 0) fam = f0;
  } catch (e) { /* ignore */ }
  try {
    var raw = localStorage.getItem(STORE_KEY);
    if (raw) { var p = JSON.parse(raw); mem.h = p.h || {}; mem.b = p.b || {}; }
  } catch (e) { /* storage unavailable: progress lasts for this visit only */ }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(mem)); } catch (e) { /* ignore */ }
  }

  /* ---------- question helpers ---------- */
  // A question ref is { e: exam index, n: 0-based question index }
  function key(r) { return EXAMS[r.e].id + ":" + (r.n + 1); }
  function q(r) { return EXAMS[r.e].q[r.n]; }
  function hist(r) { return mem.h[key(r)]; }
  function lastOk(r) { var h = hist(r); return h ? h[0] === q(r)[0] : null; }
  function topicOf(r) {
    var s = META.t[EXAMS[r.e].id];
    if (!s) return -1;
    var c = s.charCodeAt(r.n) - 97;
    return c >= 0 && c < META.topics.length ? c : -1;
  }
  function kwOf(r) { var k = META.kw[EXAMS[r.e].id]; return (k && k[r.n]) || ""; }
  function allRefs() {
    var out = [];
    EXAMS.forEach(function (ex, e) { ex.q.forEach(function (_, n) { out.push({ e: e, n: n }); }); });
    return out;
  }
  function famOf(ex) { return ex.fam || "fe"; }
  var EVERY = allRefs();
  var ALL = EVERY.filter(function (r) { return famOf(EXAMS[r.e]) === fam; }); // questions of the selected family
  function setFam(f) {
    fam = f;
    ALL = EVERY.filter(function (r) { return famOf(EXAMS[r.e]) === fam; });
    try { localStorage.setItem(FAM_KEY, f); } catch (e) { /* ignore */ }
    var top = { exam: "exams", topic: "topics" }[view.name];
    if (top) go(top); else render();
  }
  function famSwitch() {
    if (FAM_ORDER.length < 2) return null;
    return h("div", { class: "seg", role: "group", "aria-label": "試験区分" }, FAM_ORDER.map(function (f) {
      return h("button", { type: "button", "aria-pressed": f === fam ? "true" : "false",
        onclick: function () { if (f !== fam) setFam(f); } }, FAMS[f].short);
    }));
  }
  function shortLabel(ex) { return ex.label.replace("年度", "").replace(" 公開問題", "公開"); }
  function tally(refs) {
    var done = 0, ok = 0;
    refs.forEach(function (r) { var v = lastOk(r); if (v !== null) { done++; if (v) ok++; } });
    return { total: refs.length, done: done, ok: ok, ng: done - ok };
  }
  function pct(a, b) { return b ? Math.round((a / b) * 100) : 0; }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function dojoUrl(ex, n) {
    var id = ex.id.replace(/^[a-z]+-/, ""), base = FAMS[famOf(ex)].dojo;
    if (ex.kind === "koukai") return { url: base + id.slice(6, 8) + "_haru/", exact: false };
    var dir = id === "2019r01a" ? "01_aki" : /tokubetsu$/.test(id) ? "23_toku"
      : id.slice(5, 7) + (id.slice(-1) === "h" ? "_haru" : "_aki"); // 令和2年度10月試験は 02_aki
    return { url: base + dir + "/q" + (n + 1) + ".html", exact: true };
  }

  /* ---------- tiny DOM helper ---------- */
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    for (var k in attrs || {}) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    (Array.isArray(kids) ? kids : kids == null ? [] : [kids]).forEach(function (c) {
      if (c == null || c === false) return;
      el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return el;
  }
  function bar(t) {
    return h("div", { class: "bar", role: "img", "aria-label": "正解 " + t.ok + "、不正解 " + t.ng + "、全 " + t.total + " 問" }, [
      h("i", { class: "ok", style: "width:" + (t.ok / t.total) * 100 + "%" }),
      h("i", { class: "ng", style: "width:" + (t.ng / t.total) * 100 + "%" })
    ]);
  }
  function btn(label, onclick, cls, sub) {
    return h("button", { class: "btn " + (cls || ""), type: "button", onclick: onclick },
      sub ? [h("span", { text: label }), h("span", { class: "sub", text: sub })] : label);
  }

  /* ---------- navigation ---------- */
  var view = { name: "home" };
  var session = null; // { title, refs, i, answers: [], back }
  var TABS = [["home", "ホーム"], ["exams", "試験回"], ["topics", "分野"], ["stats", "成績"]];

  function go(name, arg) {
    view = { name: name, arg: arg };
    render();
    window.scrollTo(0, 0);
    if (TABS.some(function (t) { return t[0] === name; })) {
      try { history.replaceState(null, "", "#" + name); } catch (e) { /* ignore */ }
    }
  }
  function render() {
    var inQuiz = view.name === "quiz" || view.name === "result";
    app.className = inQuiz ? "quiz-mode" : "";
    tabsEl.hidden = inQuiz;
    tabsEl.querySelectorAll(".tab").forEach(function (t) {
      var on = t.dataset.tab === view.name || (view.name === "exam" && t.dataset.tab === "exams") ||
        (view.name === "topic" && t.dataset.tab === "topics");
      if (on) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current");
    });
    app.textContent = "";
    ({ home: viewHome, exams: viewExams, exam: viewExam, topics: viewTopics, topic: viewTopic,
      stats: viewStats, quiz: viewQuiz, result: viewResult }[view.name] || viewHome)(view.arg);
  }
  function start(title, refs, back) {
    if (!refs.length) return;
    session = { title: title, refs: refs, i: 0, answers: [], back: back || { name: "home" } };
    go("quiz");
  }

  /* ---------- home ---------- */
  function viewHome() {
    var t = tally(ALL);
    var wrong = ALL.filter(function (r) { return lastOk(r) === false; });
    var fresh = ALL.filter(function (r) { return lastOk(r) === null; });
    var marked = ALL.filter(function (r) { return mem.b[key(r)]; });
    var mine = EXAMS.filter(function (e) { return famOf(e) === fam; });
    var hasKoukai = mine.some(function (e) { return e.kind === "koukai"; });
    var recent = hasKoukai ? mine.filter(function (e) { return e.kind === "koukai"; }) : mine.slice(0, 4);
    var recentRefs = ALL.filter(function (r) { return recent.indexOf(EXAMS[r.e]) >= 0; });

    app.appendChild(h("header", { class: "stack" }, [
      h("h1", { text: "情報処理 過去問ノート" }),
      famSwitch(),
      h("p", { class: "muted small", style: "margin:0", text: FAMS[fam].name + "：IPA公表の過去問題 " + ALL.length + " 問（" + FAMS[fam].lead + "）。1問ごとに解説つき。" })
    ]));

    app.appendChild(h("section", { class: "card stack" }, [
      h("div", { class: "summary" }, [
        h("div", { class: "stat" }, [h("b", { text: t.done + "" }), h("span", { text: "解いた問題 / " + t.total })]),
        h("div", { class: "stat" }, [h("b", { text: t.done ? pct(t.ok, t.done) + "%" : "–" }), h("span", { text: "正答率（最新の解答）" })]),
        h("div", { class: "stat" }, [h("b", { text: wrong.length + "" }), h("span", { text: "復習待ち" })])
      ]),
      bar(t)
    ]));

    app.appendChild(h("section", { class: "stack" }, [
      h("div", { class: "section-title", text: "すぐに解く" }),
      h("div", { class: "btn-grid" }, [
        btn("おまかせ10問", function () { start("おまかせ10問", shuffle(ALL).slice(0, 10)); }, "primary tall", "全範囲からランダム"),
        btn("まだ解いていない10問", function () { start("未解答から10問", shuffle(fresh).slice(0, 10)); }, "tall", "残り " + fresh.length + " 問"),
        btn("間違えた問題を復習", function () { start("復習", shuffle(wrong).slice(0, 20)); }, "tall", wrong.length ? wrong.length + " 問（最大20問ずつ）" : "いまはありません"),
        btn("あとで見直す", function () { start("あとで見直す", marked); }, "tall", marked.length ? marked.length + " 問に印" : "印をつけた問題はありません")
      ])
    ]));

    app.appendChild(h("section", { class: "stack" }, [
      h("div", { class: "section-title", text: hasKoukai ? "最新の出題傾向（公開問題）" : "最近の試験回" }),
      h("div", { class: "card stack" }, [
        h("p", { class: "small muted", style: "margin:0", text: hasKoukai
          ? "CBT方式になった令和5年度以降にIPAが公開した科目Aの問題です。いまの試験に最も近いので、まずここから。"
          : "直近4回分の午前問題です。新しい回ほどいまの出題傾向に近いので、まずここから。" }),
        bar(tally(recentRefs)),
        h("div", { class: "btn-grid" }, recent.map(function (ex) {
          return btn(ex.label.replace(" 公開問題", ""), function () { go("exam", EXAMS.indexOf(ex)); }, "", null);
        }))
      ])
    ]));

    app.appendChild(h("footer", { class: "credit" }, [
      h("p", { style: "margin:0" }, [
        FAMS[fam].credit
      ])
    ]));
  }

  /* ---------- exams ---------- */
  function examRefs(e) { return EXAMS[e].q.map(function (_, n) { return { e: e, n: n }; }); }
  function viewExams() {
    app.appendChild(h("div", { class: "stack" }, [h("h1", { text: "試験回から選ぶ" }), famSwitch()]));
    [["公開問題（科目A・各20問）", "koukai"], ["午前試験（各80問）", "am"]].forEach(function (g) {
      var list = h("div", { class: "card list" });
      EXAMS.forEach(function (ex, e) {
        if (ex.kind !== g[1] || famOf(ex) !== fam) return;
        var t = tally(examRefs(e));
        list.appendChild(h("button", { class: "item", type: "button", onclick: function () { go("exam", e); } }, [
          h("span", { class: "title", text: ex.label }),
          h("span", { class: "meta", text: t.done + "/" + t.total + (t.done ? "  " + pct(t.ok, t.done) + "%" : "") }),
          bar(t)
        ]));
      });
      if (list.firstChild) app.appendChild(h("section", { class: "stack" }, [h("div", { class: "section-title", text: g[0] }), list]));
    });
  }
  function viewExam(e) {
    var ex = EXAMS[e], refs = examRefs(e), t = tally(refs);
    var back = { name: "exam", arg: e };
    var fresh = refs.filter(function (r) { return lastOk(r) === null; });
    var wrong = refs.filter(function (r) { return lastOk(r) === false; });
    app.appendChild(h("div", { class: "stack" }, [
      h("button", { class: "btn ghost", type: "button", style: "align-self:flex-start", onclick: function () { go("exams"); } }, "← 試験回一覧"),
      h("h1", { text: ex.label }),
      h("p", { class: "muted small", style: "margin:0", text: FAMS[famOf(ex)].name + "　解答済み " + t.done + " / " + t.total + (t.done ? "　正答率 " + pct(t.ok, t.done) + "%" : "") }),
      bar(t)
    ]));
    app.appendChild(h("div", { class: "btn-grid" }, [
      btn("問1から順に", function () { start(ex.label, refs, back); }, "primary"),
      btn("未解答だけ（" + fresh.length + "）", function () { start(ex.label + " 未解答", fresh, back); }, fresh.length ? "" : "ghost"),
      btn("間違えた問題（" + wrong.length + "）", function () { start(ex.label + " 復習", wrong, back); }, wrong.length ? "" : "ghost")
    ]));
    var grid = h("div", { class: "qgrid" });
    refs.forEach(function (r, i) {
      var v = lastOk(r);
      grid.appendChild(h("button", {
        class: "qcell" + (v === true ? " ok" : v === false ? " ng" : "") + (mem.b[key(r)] ? " mk" : ""), type: "button",
        title: kwOf(r) || null, "aria-label": "問" + (i + 1) + (v === true ? " 正解" : v === false ? " 不正解" : " 未解答"),
        onclick: function () { start(ex.label, refs, back); session.i = i; render(); }
      }, i + 1 + ""));
    });
    app.appendChild(h("section", { class: "card stack" }, [
      h("div", { class: "section-title", text: "問題番号から選ぶ" }), grid,
      h("div", { class: "legend" }, [
        h("span", {}, [h("i", { class: "ok" }), "正解"]), h("span", {}, [h("i", { class: "ng" }), "不正解"]),
        h("span", {}, [h("i", { class: "mk" }), "あとで見直す"])
      ])
    ]));
    app.appendChild(h("p", { class: "note" }, [
      h("a", { href: ex.pdf, target: "_blank", rel: "noopener", text: "IPAの問題冊子（PDF）を開く" })
    ]));
  }

  /* ---------- topics ---------- */
  function topicRefs(ti) { return ALL.filter(function (r) { return topicOf(r) === ti; }); }
  function fieldRefs(f) { return ALL.filter(function (r) { return q(r)[1] === f; }); }
  function viewTopics() {
    app.appendChild(h("div", { class: "stack" }, [h("h1", { text: "分野から選ぶ" }), famSwitch()]));
    var hasTopics = META.topics.length > 0;
    FIELDS.forEach(function (name, f) {
      var refs = fieldRefs(f), t = tally(refs);
      var list = h("div", { class: "card list" });
      list.appendChild(h("button", { class: "item", type: "button", onclick: function () { go("topic", { field: f }); } }, [
        h("span", { class: "title", text: name + " すべて" }),
        h("span", { class: "meta", text: t.done + "/" + t.total + (t.done ? "  " + pct(t.ok, t.done) + "%" : "") }), bar(t)
      ]));
      if (hasTopics) META.topics.forEach(function (tn, ti) {
        if (FIELD_OF_TOPIC[ti] !== f) return;
        var rs = topicRefs(ti); if (!rs.length) return;
        var tt = tally(rs);
        list.appendChild(h("button", { class: "item", type: "button", onclick: function () { go("topic", { topic: ti }); } }, [
          h("span", { class: "title", text: tn }),
          h("span", { class: "meta", text: tt.done + "/" + tt.total + (tt.done ? "  " + pct(tt.ok, tt.done) + "%" : "") }), bar(tt)
        ]));
      });
      app.appendChild(h("section", { class: "stack" }, [h("div", { class: "section-title", text: name }), list]));
    });
  }
  function viewTopic(arg) {
    var isField = arg.field !== undefined;
    var name = isField ? FIELDS[arg.field] : META.topics[arg.topic];
    var refs = isField ? fieldRefs(arg.field) : topicRefs(arg.topic);
    var t = tally(refs), back = { name: "topic", arg: arg };
    var fresh = refs.filter(function (r) { return lastOk(r) === null; });
    var wrong = refs.filter(function (r) { return lastOk(r) === false; });
    app.appendChild(h("div", { class: "stack" }, [
      h("button", { class: "btn ghost", type: "button", style: "align-self:flex-start", onclick: function () { go("topics"); } }, "← 分野一覧"),
      h("h1", { text: name }),
      h("p", { class: "muted small", style: "margin:0", text: FAMS[fam].name + "　解答済み " + t.done + " / " + t.total + (t.done ? "　正答率 " + pct(t.ok, t.done) + "%" : "") }),
      bar(t)
    ]));
    app.appendChild(h("div", { class: "btn-grid" }, [
      btn("ランダム10問", function () { start(name, shuffle(refs).slice(0, 10), back); }, "primary"),
      btn("新しい順に20問", function () { start(name, fresh.slice(0, 20), back); }, fresh.length ? "tall" : "tall ghost", "未解答 " + fresh.length + " 問から"),
      btn("間違えた問題（" + wrong.length + "）", function () { start(name + " 復習", shuffle(wrong).slice(0, 20), back); }, wrong.length ? "" : "ghost")
    ]));
    if (!isField) {
      var list = h("div", { class: "card list" });
      refs.forEach(function (r) {
        var v = lastOk(r);
        list.appendChild(h("button", { class: "res", type: "button", onclick: function () { start(name, [r], back); } }, [
          h("span", { class: v === true ? "o" : v === false ? "x" : "muted", text: v === true ? "○" : v === false ? "×" : "・" }),
          h("span", { text: kwOf(r) || "問" + (r.n + 1) }),
          h("span", { class: "meta muted small", text: shortLabel(EXAMS[r.e]) + " 問" + (r.n + 1) })
        ]));
      });
      app.appendChild(h("section", { class: "stack" }, [h("div", { class: "section-title", text: "この分野の問題（新しい順）" }), list]));
    }
  }

  /* ---------- stats ---------- */
  var confirmReset = false;
  function viewStats() {
    var t = tally(ALL);
    app.appendChild(h("div", { class: "stack" }, [h("h1", { text: "成績" }), famSwitch()]));
    app.appendChild(h("section", { class: "card stack" }, [
      h("div", { class: "summary" }, [
        h("div", { class: "stat" }, [h("b", { text: t.done + "" }), h("span", { text: "解いた問題 / " + t.total })]),
        h("div", { class: "stat" }, [h("b", { text: t.ok + "" }), h("span", { text: "正解" })]),
        h("div", { class: "stat" }, [h("b", { text: t.done ? pct(t.ok, t.done) + "%" : "–" }), h("span", { text: "正答率" })])
      ]),
      h("p", { class: "note", style: "margin:0", text: FAMS[fam].pass })
    ]));
    var rows = [];
    FIELDS.forEach(function (name, f) { rows.push({ name: name, t: tally(fieldRefs(f)), head: true });
      META.topics.forEach(function (tn, ti) { if (FIELD_OF_TOPIC[ti] === f) { var rs = topicRefs(ti); if (rs.length) rows.push({ name: tn, t: tally(rs) }); } });
    });
    var list = h("div", { class: "card list" });
    rows.forEach(function (r) {
      list.appendChild(h("div", { class: "item" }, [
        h("span", { class: r.head ? "title" : "", text: r.name }),
        h("span", { class: "meta", text: r.t.done ? pct(r.t.ok, r.t.done) + "%  (" + r.t.ok + "/" + r.t.done + ")" : "未着手" }),
        bar(r.t)
      ]));
    });
    app.appendChild(h("section", { class: "stack" }, [h("div", { class: "section-title", text: "分野別の正答率" }), list]));

    var weak = rows.filter(function (r) { return !r.head && r.t.done >= 5; })
      .sort(function (a, b) { return a.t.ok / a.t.done - b.t.ok / b.t.done; }).slice(0, 3);
    if (weak.length) {
      app.appendChild(h("section", { class: "card stack" }, [
        h("div", { class: "section-title", text: "正答率が低い分野（5問以上解いたもの）" }),
        h("div", { class: "row" }, weak.map(function (r) {
          return btn(r.name + " " + pct(r.t.ok, r.t.done) + "%", function () { go("topic", { topic: META.topics.indexOf(r.name) }); });
        }))
      ]));
    }

    app.appendChild(h("section", { class: "stack" }, [
      h("div", { class: "section-title", text: "学習記録" }),
      h("p", { class: "note", style: "margin:0", text: "記録はこの端末のブラウザーにだけ保存されます。別の端末やブラウザーには引き継がれません。" }),
      confirmReset
        ? h("div", { class: "confirm stack" }, [
          h("div", { text: "基本情報・応用情報の両方について、解答の記録と「あとで見直す」の印をすべて消します。元に戻せません。" }),
          h("div", { class: "row" }, [
            btn("消去する", function () { mem = { h: {}, b: {} }; save(); confirmReset = false; render(); }, "danger"),
            btn("やめる", function () { confirmReset = false; render(); })
          ])
        ])
        : btn("学習記録を消去…", function () { confirmReset = true; render(); }, "ghost")
    ]));
  }

  /* ---------- quiz ---------- */
  function loadExp(id, cb) {
    if (window.FE_EXP[id]) return cb(window.FE_EXP[id]);
    var s = document.createElement("script");
    s.src = "data/exp/" + id + ".js";
    s.onload = function () { cb(window.FE_EXP[id] || null); };
    s.onerror = function () { cb(null); };
    document.head.appendChild(s);
  }
  function paper(r) {
    var ex = EXAMS[r.e], d = q(r);
    var img = h("img", {
      src: "data/img/" + ex.id + "-" + Math.floor(r.n / DATA.perSprite) + ".webp",
      alt: ex.label + " 問" + (r.n + 1) + " の問題文（画像）",
      style: "top:" + (-(d[2] / d[3]) * 100) + "%"
    });
    var crop = h("div", { class: "crop", style: "aspect-ratio:" + ex.w + "/" + d[3] }, img);
    var box = h("div", { class: "paper" + (zoomed ? " zoom" : ""), tabindex: "0", role: "button",
      "aria-label": "問題文を拡大・縮小", onclick: toggle,
      onkeydown: function (ev) { if (ev.key === "z" || ev.key === "Z") toggle(); } }, crop);
    function toggle() { zoomed = !zoomed; box.classList.toggle("zoom", zoomed); hint.textContent = zoomHint(); }
    var hint = h("div", { class: "note", text: zoomHint() });
    return h("div", { class: "stack", style: "gap:4px" }, [box, hint]);
  }
  var zoomed = false;
  function zoomHint() { return zoomed ? "問題文をタップすると元の大きさに戻ります（横にスクロールできます）" : "問題文をタップすると拡大します"; }
  function viewQuiz() {
    var s = session, r = s.refs[s.i], ex = EXAMS[r.e], d = q(r), k = key(r);
    var chosen = s.answers[s.i];
    var answered = chosen !== undefined;
    var ti = topicOf(r);

    app.appendChild(h("div", { class: "quiz-head" }, [
      h("button", { class: "icon-btn", type: "button", "aria-label": "やめて戻る", onclick: function () { s.answers.length ? go("result") : go(s.back.name, s.back.arg); } }, "×"),
      h("div", { class: "grow" }, [
        h("div", { class: "where", text: ex.label + "　問" + (r.n + 1) }),
        h("div", { class: "small muted num", text: s.title + "　" + (s.i + 1) + " / " + s.refs.length })
      ]),
      h("button", {
        class: "icon-btn", type: "button", "aria-pressed": mem.b[k] ? "true" : "false", title: "あとで見直す",
        onclick: function () { if (mem.b[k]) delete mem.b[k]; else mem.b[k] = 1; save(); render(); }
      }, mem.b[k] ? "★ 見直す" : "☆ 見直す")
    ]));
    app.appendChild(h("div", { class: "row" }, [
      FAM_ORDER.length > 1 ? h("span", { class: "chip solid", text: FAMS[famOf(ex)].short }) : null,
      h("span", { class: "chip", text: FIELDS[d[1]] }),
      ti >= 0 ? h("span", { class: "chip plain", text: META.topics[ti] }) : null,
      hist(r) ? h("span", { class: "small muted", text: "これまで ○" + hist(r)[1] + " ×" + hist(r)[2] }) : null
    ]));
    app.appendChild(paper(r));

    var marks = h("div", { class: "marks", role: "group", "aria-label": "解答" });
    KANA.forEach(function (c, i) {
      marks.appendChild(h("button", {
        class: "mark" + (answered && i === d[0] ? " correct" : answered && i === chosen ? " wrong" : ""),
        type: "button", disabled: answered, onclick: function () { answer(i); }
      }, c));
    });
    app.appendChild(marks);

    if (!answered) {
      app.appendChild(h("div", { class: "row" }, [
        h("span", { class: "grow note", text: "キーボード：1〜4 または A〜D で解答" }),
        btn("わからない（答えを見る）", function () { answer(-1); }, "ghost")
      ]));
      return;
    }
    var ok = chosen === d[0];
    var last = s.i === s.refs.length - 1;
    app.appendChild(h("div", { class: "row" }, [
      h("div", { class: "grow verdict " + (ok ? "ok" : "ng"), text: (ok ? "○ 正解" : chosen < 0 ? "正解は「" + KANA[d[0]] + "」" : "× 不正解") + (ok || chosen < 0 ? "" : "　正解は「" + KANA[d[0]] + "」") }),
      btn(last ? "結果へ" : "次へ →", next)
    ]));

    var box = h("section", { class: "card explain" }, h("div", { class: "muted small", text: "解説を読み込み中…" }));
    app.appendChild(box);
    loadExp(ex.id, function (list) {
      if (session !== s || s.refs[s.i] !== r) return;
      var x = list && list[r.n];
      box.textContent = "";
      if (x && x.p) {
        box.appendChild(h("h2", { text: x.k || "解説" }));
        box.appendChild(h("p", { class: "point", text: x.p }));
        if (x.o && x.o.length === 4) {
          box.appendChild(h("ul", { class: "opts" }, x.o.map(function (t, i) {
            return h("li", { class: i === d[0] ? "right" : "" }, [h("b", { text: KANA[i] }), h("span", { text: t })]);
          })));
        }
      } else {
        box.appendChild(h("div", { class: "muted", text: "この問題の解説は準備中です。" }));
      }
      var dj = dojoUrl(ex, r.n);
      box.appendChild(h("div", { class: "links" }, [
        h("a", { class: "btn", href: dj.url, target: "_blank", rel: "noopener", text: dj.exact ? "過去問道場でこの問題を見る" : "過去問道場でこの回を見る" }),
        h("a", { class: "btn ghost", href: ex.pdf, target: "_blank", rel: "noopener", text: "IPAの問題冊子（PDF）" })
      ]));
      box.appendChild(h("div", { class: "note", text: "解説は本アプリ独自に作成したものです。誤りに気づいたら公式の正解と過去問道場の解説もあわせて確認してください。" }));
    });

    app.appendChild(h("div", { class: "row" }, [
      s.i > 0 ? btn("← 前へ", function () { s.i--; render(); window.scrollTo(0, 0); }) : null,
      h("div", { class: "grow" }, btn(last ? "結果を見る" : "次の問題 →", next, "primary block"))
    ]));
  }
  function answer(i) {
    var s = session, r = s.refs[s.i], d = q(r), k = key(r);
    if (s.answers[s.i] !== undefined) return;
    s.answers[s.i] = i;
    var hh = mem.h[k] || [0, 0, 0, 0];
    hh[0] = i; if (i === d[0]) hh[1]++; else hh[2]++; hh[3] = Date.now();
    mem.h[k] = hh; save();
    render();
  }
  function next() {
    var s = session;
    if (s.i < s.refs.length - 1) { s.i++; render(); window.scrollTo(0, 0); } else go("result");
  }
  function viewResult() {
    var s = session, n = 0, ok = 0, wrong = [];
    s.refs.forEach(function (r, i) {
      if (s.answers[i] === undefined) return;
      n++; if (s.answers[i] === q(r)[0]) ok++; else wrong.push(r);
    });
    app.appendChild(h("div", { class: "stack" }, [
      h("h1", { text: s.title + " の結果" }),
      h("div", {}, [h("span", { class: "score", text: ok + " / " + n }), h("span", { class: "muted", text: "　正答率 " + pct(ok, n) + "%" })])
    ]));
    var list = h("div", { class: "card list" });
    s.refs.forEach(function (r, i) {
      var a = s.answers[i]; if (a === undefined) return;
      var good = a === q(r)[0];
      list.appendChild(h("button", { class: "res", type: "button", onclick: function () { s.i = i; go("quiz"); } }, [
        h("span", { class: good ? "o" : "x", text: good ? "○" : "×" }),
        h("span", { text: kwOf(r) || EXAMS[r.e].label + " 問" + (r.n + 1) }),
        h("span", { class: "meta muted small", text: kwOf(r) ? shortLabel(EXAMS[r.e]) + " 問" + (r.n + 1) : "" })
      ]));
    });
    app.appendChild(list);
    app.appendChild(h("div", { class: "btn-grid" }, [
      wrong.length ? btn("間違えた " + wrong.length + " 問をもう一度", function () { start(s.title + " 復習", wrong, s.back); }, "primary") : null,
      s.answers.filter(function (a) { return a !== undefined; }).length < s.refs.length
        ? btn("続きから再開", function () { s.i = Math.min(s.answers.length, s.refs.length - 1); go("quiz"); }) : null,
      btn("戻る", function () { go(s.back.name, s.back.arg); })
    ]));
  }

  document.addEventListener("keydown", function (ev) {
    if (view.name !== "quiz" || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    var s = session, done = s.answers[s.i] !== undefined;
    var i = "1234".indexOf(ev.key); if (i < 0) i = "abcd".indexOf(ev.key.toLowerCase());
    if (!done && i >= 0 && ev.key.length === 1) { answer(i); ev.preventDefault(); }
    else if (done && (ev.key === "Enter" || ev.key === "ArrowRight")) { next(); ev.preventDefault(); }
  });

  /* ---------- boot ---------- */
  TABS.forEach(function (t) {
    tabsEl.firstElementChild.appendChild(h("button", { class: "tab", type: "button", "data-tab": t[0], onclick: function () { go(t[0]); } }, t[1]));
  });
  var first = (location.hash || "").slice(1);
  go(TABS.some(function (t) { return t[0] === first; }) ? first : "home");
})();
