(function () {
  "use strict";

  // ── 0. 基础校验与工具函数 ───────────────────────────────
  if (typeof OUR_DATA === "undefined") {
    document.body.insertAdjacentHTML(
      "afterbegin",
      '<div style="max-width:640px;margin:28px auto;padding:16px 20px;background:#F9D8D2;color:#8A3B2E;border-radius:10px;text-align:center">' +
        "内容加载失败：未找到 data.js，请确认文件与 index.html 在同一目录。" +
        "</div>"
    );
    return;
  }

  var DATA = OUR_DATA;
  var SB = typeof SUPABASE_CONFIG !== "undefined" ? SUPABASE_CONFIG : { url: "", anonKey: "" };
  var HAS_CLOUD = Boolean(SB.url && SB.url.trim() && SB.anonKey && SB.anonKey.trim());

  var KEYS = {
    unlock: "love_journal_unlock_v2",
    author: "love_journal_author_v2",
    messages: "love_journal_messages_v2",
    ledger: "love_journal_ledger_v2",
    wishes: "love_journal_wishes_v2",
    coupons: "love_journal_coupons_v2",
    capsules: "love_journal_capsules_unlocked_v2",
  };

  var CN_NUM = ["〇", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
  var CN_MONTH = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"];
  var WEEK = ["日", "一", "二", "三", "四", "五", "六"];

  function $(id) { return document.getElementById(id); }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function pad2(n) { return n < 10 ? "0" + n : String(n); }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function cnDay(n) {
    if (n <= 10) return CN_NUM[n];
    if (n < 20) return "十" + (n % 10 ? CN_NUM[n % 10] : "");
    if (n === 20) return "二十";
    if (n < 30) return "二十" + CN_NUM[n % 10];
    if (n === 30) return "三十";
    return "三十" + CN_NUM[n % 10];
  }

  function formatMoney(num) {
    var v = Number(num) || 0;
    return v.toLocaleString("zh-CN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  function formatTimeShort(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 10);
    return (
      d.getFullYear() + "." + pad2(d.getMonth() + 1) + "." + pad2(d.getDate()) +
      " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes())
    );
  }

  function parseYMD(str) {
    var p = String(str).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }

  function makeId(prefix) {
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  }

  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  var toastTimer = null;
  function showToast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("is-show"); }, 2400);
  }

  // ── 1. 应用状态 ─────────────────────────────────────────
  var state = {
    secret: "",
    cloudReady: false,
    cloudError: "",
    activeTab: "home",
    timelineCat: "全部",
    travelFilter: "all",
    wishFilter: "全部",
    ledgerType: "saving",
    ledgerMonth: "all",
    activeAuthor: localStorage.getItem(KEYS.author) || (DATA.names[0] || "小方"),
    msgColor: "yellow",
    gachaPoolId: (DATA.gachaPools && DATA.gachaPools[0] && DATA.gachaPools[0].id) || "food",
    messages: [],
    ledger: [],
    wishes: [],
    coupons: [],
    unlockedCapsules: loadJSON(KEYS.capsules, {}),
    expandedGalleries: {},
    lightboxPhotos: [],
    lightboxIndex: 0,
  };

  // ── 2. Supabase RPC 封装（零外部 SDK 依赖，兼容 Legacy anon JWT 与新版 sb_publishable key） ─
  function callRpc(fnName, params) {
    var base = SB.url.replace(/\/+$/, "");
    var key = SB.anonKey.trim();
    var headers = {
      apikey: key,
      "Content-Type": "application/json",
    };
    if (key.indexOf("sb_") !== 0) {
      headers.Authorization = "Bearer " + key;
    }
    return fetch(base + "/rest/v1/rpc/" + fnName, {
      method: "POST",
      headers: headers,
      body: JSON.stringify(params || {}),
    }).then(function (res) {
      return res.text().then(function (txt) {
        var json = null;
        try { json = txt ? JSON.parse(txt) : null; } catch (e) {}
        if (!res.ok) {
          var errMsg = (json && (json.message || json.hint || json.error)) || ("HTTP " + res.status);
          throw new Error(errMsg);
        }
        return json;
      });
    });
  }

  function updateSyncBadge() {
    var pill = $("syncBadge");
    var txt = $("syncBadgeText");
    pill.classList.remove("is-cloud", "is-error");
    if (HAS_CLOUD && state.cloudReady) {
      pill.classList.add("is-cloud");
      txt.textContent = "☁️ 云端已同步";
    } else if (HAS_CLOUD && state.cloudError) {
      pill.classList.add("is-error");
      txt.textContent = "⚠️ 云端未连通";
    } else {
      txt.textContent = "📒 本地手账模式";
    }
  }

  function mergeById(defaults, overrides) {
    var map = {};
    var out = [];
    (defaults || []).forEach(function (item) {
      var copy = Object.assign({}, item);
      map[copy.id] = copy;
      out.push(copy);
    });
    (overrides || []).forEach(function (item) {
      if (map[item.id]) {
        Object.assign(map[item.id], item);
      } else {
        var copy = Object.assign({}, item);
        map[copy.id] = copy;
        out.push(copy);
      }
    });
    return out;
  }

  function normalizeWishFromCloud(row) {
    return {
      id: row.id,
      title: row.title,
      category: row.category || "生活",
      done: Boolean(row.done),
      doneDate: row.done_date || row.doneDate || "",
      note: row.note || "",
    };
  }

  function loadLocalData() {
    state.messages = loadJSON(KEYS.messages, null) || (DATA.initialMessages || []).slice();
    state.ledger = loadJSON(KEYS.ledger, null) || (DATA.initialLedger || []).slice();
    state.wishes = loadJSON(KEYS.wishes, null) || (DATA.wishes || []).map(function (w) { return Object.assign({}, w); });
    state.coupons = loadJSON(KEYS.coupons, null) || (DATA.coupons || []).map(function (c) { return Object.assign({}, c); });
  }

  function syncFromCloud(showSuccessToast) {
    if (!HAS_CLOUD) {
      loadLocalData();
      updateSyncBadge();
      renderDynamicSections();
      return Promise.resolve();
    }
    var secret = state.secret || DATA.passcode || "0107";
    return callRpc("love_fetch_all", { p_secret: secret })
      .then(function (res) {
        state.cloudReady = true;
        state.cloudError = "";
        state.messages = (res && res.messages) || [];
        state.ledger = (res && res.ledger) || [];
        var cloudWishes = ((res && res.wishes) || []).map(normalizeWishFromCloud);
        var cloudCoupons = (res && res.coupons) || [];
        state.wishes = mergeById(DATA.wishes, cloudWishes);
        state.coupons = mergeById(DATA.coupons, cloudCoupons);
        updateSyncBadge();
        renderDynamicSections();
        if (showSuccessToast) showToast("已从云端拉取最新内容 ☁️");
      })
      .catch(function (err) {
        state.cloudReady = false;
        state.cloudError = err.message || "连接失败";
        loadLocalData();
        updateSyncBadge();
        renderDynamicSections();
        if (showSuccessToast) showToast("云端连接失败：" + state.cloudError);
      });
  }

  // ── 3. 封面暗号锁 ───────────────────────────────────────
  function initLock() {
    var now = new Date();
    $("lockDate").textContent =
      CN_MONTH[now.getMonth()] + "月" + cnDay(now.getDate()) + "日 · 星期" + WEEK[now.getDay()];
    $("lockNames").textContent = DATA.names[0] + " ♥ " + DATA.names[1];
    $("lockHint").textContent = DATA.passcodeHint || "输入我们的专属暗号，翻开手账本";

    var needLock = Boolean(DATA.passcode && String(DATA.passcode).trim());
    if (!needLock) {
      unlockApp("");
      return;
    }

    $("lockNowBtn").hidden = false;
    var saved = loadJSON(KEYS.unlock, null);
    if (saved && saved.code === String(DATA.passcode) && saved.exp > Date.now()) {
      unlockApp(saved.code);
      return;
    }

    $("lockOverlay").hidden = false;
    $("appShell").hidden = true;
    setTimeout(function () { $("lockInput").focus(); }, 100);

    $("lockForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var val = $("lockInput").value.trim();
      if (val === String(DATA.passcode)) {
        saveJSON(KEYS.unlock, { code: val, exp: Date.now() + 30 * 864e5 });
        $("lockError").textContent = "";
        $("lockInput").value = "";
        unlockApp(val);
      } else {
        $("lockError").textContent = "暗号不太对哦，再想想我们的小纪念日～";
        $("lockInput").select();
      }
    });

    $("lockNowBtn").addEventListener("click", function () {
      localStorage.removeItem(KEYS.unlock);
      $("appShell").hidden = true;
      $("lockOverlay").hidden = false;
      $("lockInput").value = "";
      $("lockError").textContent = "";
      setTimeout(function () { $("lockInput").focus(); }, 60);
    });
  }

  var appInitialized = false;
  function unlockApp(code) {
    state.secret = code;
    $("lockOverlay").hidden = true;
    $("appShell").hidden = false;
    if (!appInitialized) {
      appInitialized = true;
      initAppOnce();
    }
    syncFromCloud(false);
  }

  // ── 4. 主界面初始化 ─────────────────────────────────────
  function initAppOnce() {
    $("brandText").textContent = "我们的小站";
    $("footerNames").textContent = DATA.names[0] + " ♥ " + DATA.names[1];

    bindTabs();
    renderHero();
    renderTimelineSection();
    renderTravelSection();
    bindWishControls();
    bindLedgerControls();
    bindMessageControls();
    renderCapsules();
    initGacha();
    bindCouponControls();
    bindLightbox();
    bindDialog();
    bindSyncBadgeModal();
  }

  function renderDynamicSections() {
    renderWishes();
    renderSavingsGoals();
    renderLedgerHistory();
    renderMessages();
    renderCoupons();
  }

  // ── 5. 分册导航 ─────────────────────────────────────────
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".tab-btn").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.dataset.tab === tabName);
    });
    document.querySelectorAll(".tab-panel").forEach(function (panel) {
      panel.classList.toggle("is-active", panel.id === "panel-" + tabName);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function bindTabs() {
    $("tabNav").addEventListener("click", function (e) {
      var btn = e.target.closest(".tab-btn");
      if (!btn) return;
      switchTab(btn.dataset.tab);
    });
    document.querySelectorAll("[data-jump]").forEach(function (el) {
      el.addEventListener("click", function () { switchTab(el.dataset.jump); });
    });
  }

  // ── 6. 分册 1：首页与拍立得时间轴 ───────────────────────
  function renderHero() {
    var now = new Date();
    var y = now.getFullYear(), m = now.getMonth(), day = now.getDate();
    var today = new Date(y, m, day);

    $("todayLine").textContent =
      CN_MONTH[m] + "月" + cnDay(day) + "日 星期" + WEEK[now.getDay()];

    var p = DATA.startDate.split("-");
    var start = new Date(+p[0], +p[1] - 1, +p[2]);
    var days = Math.round((today - start) / 864e5) + 1;

    $("sinceLine").textContent =
      "自 " + p[0] + " 年 " + (+p[1]) + " 月 " + (+p[2]) + " 日 · 每天一页";
    $("mottoLine").textContent = DATA.motto;

    var numEl = $("dayNumber");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      numEl.textContent = days;
    } else {
      var dur = 1200, t0 = performance.now();
      (function tick(t) {
        var prog = Math.min((t - t0) / dur, 1);
        var eased = 1 - Math.pow(1 - prog, 3);
        numEl.textContent = Math.round(days * eased);
        if (prog < 1) requestAnimationFrame(tick);
      })(t0);
    }

    var best = null;
    (DATA.anniversaries || []).forEach(function (a) {
      var md = a.date.split("-");
      var target = new Date(y, +md[0] - 1, +md[1]);
      if (target.getTime() < today.getTime()) target = new Date(y + 1, +md[0] - 1, +md[1]);
      var n = Math.round((target - today) / 864e5);
      if (!best || n < best.n) best = { n: n, a: a };
    });
    var annivEl = $("annivLine");
    if (best) {
      annivEl.textContent =
        best.n === 0
          ? "今天是「" + best.a.name + "」，纪念日快乐！"
          : "距离「" + best.a.name + "」还有 " + best.n + " 天";
      annivEl.classList.toggle("is-today", best.n === 0);
    }
  }

  function renderTimelineSection() {
    var cats = ["全部"];
    (DATA.milestones || []).forEach(function (it) {
      if (it.category && cats.indexOf(it.category) === -1) cats.push(it.category);
    });
    var bar = $("timelineFilter");
    bar.innerHTML = cats
      .map(function (c) {
        return (
          '<button type="button" class="filter-pill ' +
          (state.timelineCat === c ? "is-active" : "") +
          '" data-cat="' + esc(c) + '">' + esc(c) + "</button>"
        );
      })
      .join("");
    bar.onclick = function (e) {
      var btn = e.target.closest(".filter-pill");
      if (!btn) return;
      state.timelineCat = btn.dataset.cat;
      renderTimelineSection();
    };

    var items = (DATA.milestones || []).filter(function (it) {
      return state.timelineCat === "全部" || it.category === state.timelineCat;
    });

    var ol = $("timeline");
    if (!items.length) {
      ol.innerHTML = '<li class="empty-tip">这个分类还没有记录哦，去 data.js 里添一笔吧～</li>';
      return;
    }

    ol.innerHTML = items
      .map(function (it, idx) {
        var dt = it.date.replace(/-/g, ".").split(".");
        var stamp = esc(dt[0]) + "<br>" + esc(dt[1] + "." + dt[2]);
        var meta = [];
        if (it.category) meta.push('<span class="meta-tag">' + esc(it.category) + "</span>");
        if (it.location) meta.push("<span>📍 " + esc(it.location) + "</span>");

        var photosHtml = renderPolaroidBlock(it.photos, "ms-" + idx);

        return (
          '<li class="card">' +
          '<span class="tape" aria-hidden="true"></span>' +
          '<span class="stamp">' + stamp + "</span>" +
          "<h3>" + esc(it.title) + "</h3>" +
          (meta.length ? '<div class="card-meta">' + meta.join("") + "</div>" : "") +
          (it.note ? "<p>" + esc(it.note) + "</p>" : "") +
          photosHtml +
          "</li>"
        );
      })
      .join("");

    ol.onclick = function (e) {
      var expandBtn = e.target.closest("[data-expand-gallery]");
      if (expandBtn) {
        var key = expandBtn.dataset.expandGallery;
        state.expandedGalleries[key] = !state.expandedGalleries[key];
        renderTimelineSection();
        return;
      }
      var openAllBtn = e.target.closest("[data-open-all-group]");
      if (openAllBtn) {
        var msIdxAll = Number(openAllBtn.dataset.openAllGroup.replace("ms-", ""));
        if (items[msIdxAll] && items[msIdxAll].photos) {
          openLightbox(items[msIdxAll].photos, 0);
        }
        return;
      }
      var fig = e.target.closest(".polaroid");
      if (!fig) return;
      var group = fig.dataset.lbGroup;
      var msIdx = Number(group.replace("ms-", ""));
      var pIdx = Number(fig.dataset.lbIdx) || 0;
      if (items[msIdx] && items[msIdx].photos) {
        openLightbox(items[msIdx].photos, pIdx);
      }
    };
  }

  function renderPolaroidBlock(photos, groupKey) {
    if (!photos || !photos.length) return "";
    var expanded = Boolean(state.expandedGalleries[groupKey]);
    var limit = 3;
    var visible = expanded ? photos : photos.slice(0, limit);
    var extra = photos.length - limit;

    var cards = visible
      .map(function (ph, pIdx) {
        return (
          '<figure class="polaroid" data-lb-group="' + esc(groupKey) + '" data-lb-idx="' + pIdx + '">' +
          '<img src="' + esc(ph.src) + '" alt="' + esc(ph.caption || "") + '" loading="lazy">' +
          (ph.caption ? "<figcaption>" + esc(ph.caption) + "</figcaption>" : "") +
          "</figure>"
        );
      })
      .join("");

    var moreBar = "";
    if (extra > 0) {
      moreBar =
        '<div class="polaroid-more-bar">' +
        "<span>🎞️ 共收录 " + photos.length + " 张照片</span>" +
        '<div class="polaroid-more-actions">' +
        '<button type="button" class="btn-soft" data-open-all-group="' + esc(groupKey) + '">灯箱看全套</button>' +
        '<button type="button" class="btn-ghost" data-expand-gallery="' + esc(groupKey) + '">' +
        (expanded ? "收起多余照片" : "展开全部 " + photos.length + " 张") +
        "</button></div></div>";
    }
    return '<div class="polaroid-row">' + cards + "</div>" + moreBar;
  }

  // ── 7. 分册 2：足迹地图与复古车票 ───────────────────────
  function renderTravelSection() {
    var trips = DATA.trips || [];
    var visited = trips.filter(function (t) { return t.status === "visited"; });
    var wishlist = trips.filter(function (t) { return t.status !== "visited"; });
    var visitedProvs = {};
    var wishProvs = {};
    var overseasVisited = [];
    visited.forEach(function (t) {
      if (t.overseas) overseasVisited.push(t);
      else visitedProvs[t.province] = true;
    });
    wishlist.forEach(function (t) {
      if (!t.overseas && !visitedProvs[t.province]) wishProvs[t.province] = true;
    });

    var provCount = Object.keys(visitedProvs).length;
    var countryLabel = overseasVisited.length ? provCount + " 省 · " + (new Set(overseasVisited.map(function (t) { return t.province; })).size) + " 国" : String(provCount);

    $("travelStats").innerHTML =
      '<div class="stat-card"><div class="stat-val">' + esc(countryLabel) +
      '</div><div class="stat-lbl">已点亮版图</div></div>' +
      '<div class="stat-card"><div class="stat-val">' + visited.length +
      '</div><div class="stat-lbl">一起去过的城</div></div>' +
      '<div class="stat-card"><div class="stat-val">' + wishlist.length +
      '</div><div class="stat-lbl">下一站想去</div></div>';

    renderChinaMap(visitedProvs, wishProvs, trips, overseasVisited);
    renderTravelFilterAndTickets(trips);
  }

  function renderChinaMap(visitedProvs, wishProvs, trips, overseasVisited) {
    var wrap = $("chinaMapWrap");
    if (typeof CHINA_MAP_DATA === "undefined") {
      wrap.innerHTML = '<div class="empty-tip">地图数据加载中…</div>';
      return;
    }

    var provPaths = CHINA_MAP_DATA.provinces
      .map(function (p) {
        var cls = "map-prov";
        if (visitedProvs[p.name]) cls += " is-visited";
        else if (wishProvs[p.name]) cls += " is-wishlist";
        return '<path class="' + cls + '" data-prov="' + esc(p.name) + '" d="' + p.d + '"><title>' + esc(p.fullName) + "</title></path>";
      })
      .join("");

    // 南海诸岛标准插图框
    var inset = CHINA_MAP_DATA.southSeaInset;
    var bx = inset.box[0], by = inset.box[1], bw = inset.box[2], bh = inset.box[3];
    var insetHtml =
      '<g class="map-inset">' +
      '<rect class="map-inset-box" x="' + bx + '" y="' + by + '" width="' + bw + '" height="' + bh + '" rx="4"/>' +
      (inset.land || []).map(function (d) { return '<path class="map-inset-land" d="' + d + '"/>'; }).join("") +
      (inset.paths || []).map(function (d) { return '<path class="map-inset-dash" d="' + d + '"/>'; }).join("") +
      '<text x="' + (bx + bw / 2) + '" y="' + (by + bh - 6) + '" text-anchor="middle" font-size="9.5" fill="#7C6B5D">南海诸岛</text>' +
      "</g>";

    // 城市图钉（只绘制国内坐标，邻近城市错开标注方向）
    var labelOffsets = {
      "东山岛": [6, 18],
      "厦门": [20, 2],
      "武夷山": [-20, -8],
      "烟台": [4, 18],
      "大连": [14, -9],
      "北京": [-16, -9],
      "天津": [-18, 12],
      "秦皇岛": [22, -6],
      "上海": [18, 4],
      "南京": [-16, -9],
      "黄山": [-18, 14],
      "宜昌": [-18, 14],
      "武汉": [16, 14],
      "丽江": [0, -10],
      "大理": [-8, 18],
      "理塘": [-16, -8],
      "深圳": [0, 18],
    };
    var domesticTrips = trips.filter(function (t) { return !t.overseas; });
    var pinsHtml = domesticTrips
      .map(function (t) {
        var pt = CHINA_MAP_DATA.project(t.lng, t.lat);
        var x = pt[0], y = pt[1];
        var isVisited = t.status === "visited";
        var color = isVisited ? "#A5654F" : "#4E6B7C";
        var off = labelOffsets[t.city] || [0, -10];
        var lx = +(x + off[0]).toFixed(1);
        var ly = +(y + off[1]).toFixed(1);
        return (
          '<g class="map-pin" data-trip-id="' + esc(t.id) + '">' +
          (isVisited ? '<circle class="map-pin-pulse" cx="' + x + '" cy="' + y + '" r="5.5"/>' : "") +
          '<circle cx="' + x + '" cy="' + y + '" r="' + (isVisited ? 4.8 : 4.2) + '" fill="' + (isVisited ? color : "#FFFDF6") +
          '" stroke="' + color + '" stroke-width="2"/>' +
          '<text class="map-pin-label" x="' + lx + '" y="' + ly + '" text-anchor="middle" style="font-size:12px">' + esc(t.city) + "</text>" +
          "</g>"
        );
      })
      .join("");

    var overseasHtml = "";
    if (overseasVisited && overseasVisited.length) {
      overseasHtml =
        '<div class="overseas-bar">' +
        "<span>✈️ 跨国足迹印章：</span>" +
        overseasVisited
          .map(function (t) {
            return (
              '<button type="button" class="passport-stamp" data-trip-id="' + esc(t.id) + '">' +
              esc((t.flag || "🌍") + " " + t.province + " · " + t.city) +
              "</button>"
            );
          })
          .join("") +
        "</div>";
    }

    wrap.innerHTML =
      '<svg viewBox="' + CHINA_MAP_DATA.viewBox + '" role="img" aria-label="我们的旅行足迹地图">' +
      "<g>" + provPaths + "</g>" +
      insetHtml +
      "<g>" + pinsHtml + "</g>" +
      "</svg>" +
      overseasHtml;

    wrap.onclick = function (e) {
      var pin = e.target.closest("[data-trip-id]");
      if (pin) {
        focusTripTicket(pin.dataset.tripId);
        return;
      }
      var prov = e.target.closest(".map-prov");
      if (prov) {
        var found = domesticTrips.find(function (t) { return t.province === prov.dataset.prov; });
        if (found) focusTripTicket(found.id);
      }
    };
  }

  function focusTripTicket(tripId) {
    if (state.travelFilter !== "all") {
      state.travelFilter = "all";
      renderTravelFilterAndTickets(DATA.trips || []);
    }
    var card = document.querySelector('[data-ticket-id="' + tripId + '"]');
    if (!card) return;
    document.querySelectorAll(".ticket.is-highlight").forEach(function (el) {
      el.classList.remove("is-highlight");
    });
    card.classList.add("is-highlight");
    card.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function renderTravelFilterAndTickets(trips) {
    var filters = [
      { key: "all", label: "全部足迹 (" + trips.length + ")" },
      { key: "visited", label: "已点亮" },
      { key: "wishlist", label: "下一站想去" },
    ];
    var bar = $("travelFilter");
    bar.innerHTML = filters
      .map(function (f) {
        return (
          '<button type="button" class="filter-pill ' +
          (state.travelFilter === f.key ? "is-active" : "") +
          '" data-tf="' + f.key + '">' + esc(f.label) + "</button>"
        );
      })
      .join("");
    bar.onclick = function (e) {
      var btn = e.target.closest(".filter-pill");
      if (!btn) return;
      state.travelFilter = btn.dataset.tf;
      renderTravelFilterAndTickets(trips);
    };

    var list = trips.filter(function (t) {
      if (state.travelFilter === "all") return true;
      return state.travelFilter === "visited" ? t.status === "visited" : t.status !== "visited";
    });

    var wrap = $("ticketList");
    wrap.innerHTML = list
      .map(function (t) {
        var isVisited = t.status === "visited";
        var photosHtml = renderPolaroidBlock(t.photos, "trip-" + t.id);

        return (
          '<article class="ticket" data-ticket-id="' + esc(t.id) + '">' +
          '<div class="ticket-top">' +
          '<span class="ticket-no">🎫 ' + esc(t.ticketNo || "TICKET") + " · " + esc(t.date) + "</span>" +
          '<span class="ticket-badge ' + (isVisited ? "visited" : "wishlist") + '">' +
          (isVisited ? "已点亮 · " + esc(t.days || "") : "心愿站 · " + esc(t.days || "")) +
          "</span></div>" +
          '<div class="ticket-city">' + esc(t.city) + "<span>" + esc(t.province) + "</span></div>" +
          '<div class="ticket-title">' + esc(t.title) + "</div>" +
          '<p class="ticket-note">' + esc(t.note) + "</p>" +
          (t.tags && t.tags.length
            ? '<div class="ticket-tags">' +
              t.tags.map(function (tg) { return '<span class="ticket-tag">#' + esc(tg) + "</span>"; }).join("") +
              "</div>"
            : "") +
          photosHtml +
          "</article>"
        );
      })
      .join("");

    wrap.onclick = function (e) {
      var expandBtn = e.target.closest("[data-expand-gallery]");
      if (expandBtn) {
        var key = expandBtn.dataset.expandGallery;
        state.expandedGalleries[key] = !state.expandedGalleries[key];
        renderTravelFilterAndTickets(trips);
        return;
      }
      var openAllBtn = e.target.closest("[data-open-all-group]");
      if (openAllBtn) {
        var tidAll = openAllBtn.dataset.openAllGroup.replace("trip-", "");
        var tripAll = trips.find(function (t) { return t.id === tidAll; });
        if (tripAll && tripAll.photos) openLightbox(tripAll.photos, 0);
        return;
      }
      var fig = e.target.closest(".polaroid");
      if (!fig) return;
      var tid = (fig.dataset.lbGroup || "").replace("trip-", "");
      var trip = trips.find(function (t) { return t.id === tid; });
      if (trip && trip.photos) openLightbox(trip.photos, Number(fig.dataset.lbIdx) || 0);
    };
  }

  // ── 8. 分册 3：心愿清单（支持手机新增与盖章打卡） ───────
  function bindWishControls() {
    $("toggleAddWishBtn").addEventListener("click", function () {
      var form = $("addWishForm");
      form.hidden = !form.hidden;
      if (!form.hidden) $("wishTitleInput").focus();
    });
    $("cancelAddWishBtn").addEventListener("click", function () {
      $("addWishForm").hidden = true;
    });
    $("addWishForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var title = $("wishTitleInput").value.trim();
      if (!title) return;
      var wish = {
        id: makeId("w"),
        title: title,
        category: $("wishCategoryInput").value,
        done: false,
        doneDate: "",
        note: $("wishNoteInput").value.trim(),
      };
      persistWish(wish, function () {
        $("wishTitleInput").value = "";
        $("wishNoteInput").value = "";
        $("addWishForm").hidden = true;
        showToast("已写进我们的心愿清单 ✨");
      });
    });
  }

  function persistWish(wish, onSuccess) {
    var idx = state.wishes.findIndex(function (w) { return w.id === wish.id; });
    if (idx >= 0) state.wishes[idx] = wish;
    else state.wishes.unshift(wish);

    if (HAS_CLOUD && state.cloudReady) {
      callRpc("love_upsert_wish", {
        p_secret: state.secret || DATA.passcode || "0107",
        p_id: wish.id,
        p_title: wish.title,
        p_category: wish.category,
        p_done: wish.done,
        p_done_date: wish.doneDate || "",
        p_note: wish.note || "",
      })
        .then(function () {
          renderWishes();
          if (onSuccess) onSuccess();
        })
        .catch(function (err) {
          showToast("云端保存失败：" + err.message);
        });
    } else {
      saveJSON(KEYS.wishes, state.wishes);
      renderWishes();
      if (onSuccess) onSuccess();
    }
  }

  function removeWish(id) {
    state.wishes = state.wishes.filter(function (w) { return w.id !== id; });
    if (HAS_CLOUD && state.cloudReady) {
      callRpc("love_delete_wish", { p_secret: state.secret || DATA.passcode || "0107", p_id: id })
        .then(function () {
          renderWishes();
          showToast("已移除这条心愿");
        })
        .catch(function (err) { showToast("删除失败：" + err.message); });
    } else {
      saveJSON(KEYS.wishes, state.wishes);
      renderWishes();
      showToast("已移除这条心愿");
    }
  }

  function renderWishes() {
    var all = state.wishes || [];
    var doneCount = all.filter(function (w) { return w.done; }).length;
    var pct = all.length ? Math.round((doneCount / all.length) * 100) : 0;

    $("wishProgressCard").innerHTML =
      '<div class="progress-head">' +
      "<span>已一起点亮的心愿</span>" +
      '<span class="progress-num">' + doneCount + " / " + all.length + "（" + pct + "%）</span>" +
      "</div>" +
      '<div class="progress-bar"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
      '<p class="progress-sub">' +
      (doneCount === all.length && all.length > 0
        ? "哇，所有心愿都达成啦！快再写下新的期待吧～"
        : "还有 " + (all.length - doneCount) + " 个小期待，留给未来的我们慢慢实现。") +
      "</p>";

    var filters = ["全部", "待解锁", "已达成", "旅行", "小家", "美食", "约会", "生活"];
    var bar = $("wishFilter");
    bar.innerHTML = filters
      .map(function (f) {
        return (
          '<button type="button" class="filter-pill ' +
          (state.wishFilter === f ? "is-active" : "") +
          '" data-wf="' + esc(f) + '">' + esc(f) + "</button>"
        );
      })
      .join("");
    bar.onclick = function (e) {
      var btn = e.target.closest(".filter-pill");
      if (!btn) return;
      state.wishFilter = btn.dataset.wf;
      renderWishes();
    };

    var shown = all.filter(function (w) {
      if (state.wishFilter === "全部") return true;
      if (state.wishFilter === "待解锁") return !w.done;
      if (state.wishFilter === "已达成") return w.done;
      return w.category === state.wishFilter;
    });

    var ul = $("wishList");
    if (!shown.length) {
      ul.innerHTML = '<li class="empty-tip">这个分类下暂时没有心愿，点右上角「＋ 写新心愿」添一个吧！</li>';
      return;
    }

    ul.innerHTML = shown
      .map(function (w) {
        var rightHtml = w.done
          ? '<button type="button" class="done-seal" data-wish-toggle="' + esc(w.id) + '" title="点击可修改或取消打卡">' +
            "已达成<span>" + esc((w.doneDate || "").slice(2).replace(/-/g, ".")) + "</span></button>"
          : '<button type="button" class="btn-soft" data-wish-toggle="' + esc(w.id) + '">盖章完成</button>';

        return (
          '<li class="wish-item ' + (w.done ? "is-done" : "") + '">' +
          '<div class="wish-main">' +
          '<div class="wish-title-row">' +
          '<span class="wish-title">' + (w.done ? "☑ " : "☐ ") + esc(w.title) + "</span>" +
          '<span class="wish-cat">' + esc(w.category || "生活") + "</span>" +
          "</div>" +
          (w.note ? '<p class="wish-note">' + esc(w.note) + "</p>" : "") +
          "</div>" +
          '<div class="wish-actions">' + rightHtml +
          '<button type="button" class="del-btn" data-wish-del="' + esc(w.id) + '" title="删除">✕</button>' +
          "</div></li>"
        );
      })
      .join("");

    ul.onclick = function (e) {
      var tog = e.target.closest("[data-wish-toggle]");
      if (tog) {
        var w = state.wishes.find(function (item) { return item.id === tog.dataset.wishToggle; });
        if (!w) return;
        openWishStampDialog(w);
        return;
      }
      var del = e.target.closest("[data-wish-del]");
      if (del) {
        if (confirm("确定删除这条心愿吗？")) removeWish(del.dataset.wishDel);
      }
    };
  }

  function openWishStampDialog(wish) {
    if (!wish.done) {
      openDialog(
        "为心愿盖上达成印章 ✨",
        '<p style="margin-bottom:10px;color:var(--ink-soft)">「' + esc(wish.title) + '」</p>' +
          '<form id="stampWishForm">' +
          '<div class="form-row"><label class="field-label">达成日期</label>' +
          '<input type="date" id="swDate" class="field-input" value="' + todayStr() + '" required></div>' +
          '<div class="form-row"><label class="field-label">写一句达成纪念小记</label>' +
          '<input type="text" id="swNote" class="field-input" value="' + esc(wish.note || "") + '" placeholder="例如：终于一起去看了海！" maxlength="100"></div>' +
          '<div class="form-actions"><button type="submit" class="btn-primary">啪！盖章达成</button></div>' +
          "</form>"
      );
      $("stampWishForm").onsubmit = function (e) {
        e.preventDefault();
        var updated = Object.assign({}, wish, {
          done: true,
          doneDate: $("swDate").value || todayStr(),
          note: $("swNote").value.trim(),
        });
        persistWish(updated, function () {
          closeDialog();
          showToast("恭喜！又一起完成了一件心愿 🎉");
        });
      };
    } else {
      openDialog(
        "已达成的心愿",
        '<p style="margin-bottom:14px">「' + esc(wish.title) + "」已于 <strong>" + esc(wish.doneDate || "某天") + "</strong> 盖章达成。</p>" +
          '<div class="form-actions">' +
          '<button type="button" class="btn-ghost" id="undoWishBtn">撤回为待解锁</button>' +
          '<button type="button" class="btn-primary" id="keepWishBtn">保持已达成</button>' +
          "</div>"
      );
      $("keepWishBtn").onclick = closeDialog;
      $("undoWishBtn").onclick = function () {
        var updated = Object.assign({}, wish, { done: false, doneDate: "" });
        persistWish(updated, function () {
          closeDialog();
          showToast("已恢复为待解锁");
        });
      };
    }
  }

  // ── 9. 分册 4：梦想小金库与手机随时记账 ─────────────────
  function renderWhoButtons(containerId) {
    var box = $(containerId);
    box.innerHTML = (DATA.names || ["小方", "阿威"])
      .map(function (name) {
        return (
          '<button type="button" class="who-btn ' +
          (state.activeAuthor === name ? "is-active" : "") +
          '" data-who="' + esc(name) + '">' + esc(name) + "</button>"
        );
      })
      .join("");
    box.onclick = function (e) {
      var btn = e.target.closest(".who-btn");
      if (!btn) return;
      state.activeAuthor = btn.dataset.who;
      try { localStorage.setItem(KEYS.author, state.activeAuthor); } catch (err) {}
      renderWhoButtons("ledgerWhoToggle");
      renderWhoButtons("msgWhoToggle");
    };
  }

  function bindLedgerControls() {
    var goalSel = $("ledgerGoal");
    goalSel.innerHTML = (DATA.savingsGoals || [])
      .map(function (g) {
        return '<option value="' + esc(g.id) + '">' + esc((g.icon || "") + " " + g.name) + "</option>";
      })
      .join("");

    $("ledgerDate").value = todayStr();
    renderWhoButtons("ledgerWhoToggle");

    $("ledgerTypeSeg").addEventListener("click", function (e) {
      var btn = e.target.closest(".seg-btn");
      if (!btn) return;
      state.ledgerType = btn.dataset.type;
      $("ledgerTypeSeg").querySelectorAll(".seg-btn").forEach(function (b) {
        b.classList.toggle("is-active", b === btn);
      });
      var isSaving = state.ledgerType === "saving";
      $("ledgerGoalWrap").hidden = !isSaving;
      $("ledgerCategoryWrap").hidden = isSaving;
      if (state.ledgerType === "income") {
        $("ledgerCategory").value = "共同奖金";
      } else if (state.ledgerType === "expense") {
        $("ledgerCategory").value = "约会美食";
      }
    });

    $("ledgerMonthFilter").addEventListener("change", function () {
      state.ledgerMonth = this.value;
      renderLedgerHistory();
    });

    $("ledgerForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var amt = parseFloat($("ledgerAmount").value);
      if (!amt || amt <= 0) {
        showToast("请输入大于 0 的金额哦");
        return;
      }
      var isSaving = state.ledgerType === "saving";
      var goalId = isSaving ? $("ledgerGoal").value : "";
      var goalObj = (DATA.savingsGoals || []).find(function (g) { return g.id === goalId; });
      var category = isSaving ? (goalObj ? goalObj.name : "存钱罐") : $("ledgerCategory").value;
      var entry = {
        id: makeId("lg"),
        entry_type: state.ledgerType,
        goal_id: goalId,
        amount: Math.round(amt * 100) / 100,
        category: category,
        author: state.activeAuthor,
        note: $("ledgerNote").value.trim(),
        entry_date: $("ledgerDate").value || todayStr(),
        created_at: new Date().toISOString(),
      };

      var btn = $("ledgerSubmitBtn");
      btn.disabled = true;

      if (HAS_CLOUD && state.cloudReady) {
        callRpc("love_add_ledger", {
          p_secret: state.secret || DATA.passcode || "0107",
          p_entry_type: entry.entry_type,
          p_goal_id: entry.goal_id,
          p_amount: entry.amount,
          p_category: entry.category,
          p_author: entry.author,
          p_note: entry.note,
          p_entry_date: entry.entry_date,
        })
          .then(function (saved) {
            state.ledger.unshift(saved || entry);
            onLedgerAdded(entry);
          })
          .catch(function (err) {
            showToast("云端记账失败：" + err.message);
          })
          .finally(function () { btn.disabled = false; });
      } else {
        state.ledger.unshift(entry);
        saveJSON(KEYS.ledger, state.ledger);
        btn.disabled = false;
        onLedgerAdded(entry);
      }
    });
  }

  function onLedgerAdded(entry) {
    $("ledgerAmount").value = "";
    $("ledgerNote").value = "";
    renderSavingsGoals();
    renderLedgerHistory();
    showToast(
      entry.entry_type === "saving"
        ? "已存入「" + entry.category + "」¥" + formatMoney(entry.amount) + " 🐷"
        : "已记入小账本 ¥" + formatMoney(entry.amount) + " 📒"
    );
  }

  function deleteLedgerEntry(id) {
    if (HAS_CLOUD && state.cloudReady) {
      callRpc("love_delete_ledger", { p_secret: state.secret || DATA.passcode || "0107", p_id: id })
        .then(function () {
          state.ledger = state.ledger.filter(function (it) { return String(it.id) !== String(id); });
          renderSavingsGoals();
          renderLedgerHistory();
          showToast("已删除这条账单");
        })
        .catch(function (err) { showToast("删除失败：" + err.message); });
    } else {
      state.ledger = state.ledger.filter(function (it) { return String(it.id) !== String(id); });
      saveJSON(KEYS.ledger, state.ledger);
      renderSavingsGoals();
      renderLedgerHistory();
      showToast("已删除这条账单");
    }
  }

  function renderSavingsGoals() {
    var sums = {};
    (state.ledger || []).forEach(function (it) {
      if (it.entry_type === "saving" && it.goal_id) {
        sums[it.goal_id] = (sums[it.goal_id] || 0) + (Number(it.amount) || 0);
      }
    });

    $("savingsGoalsGrid").innerHTML = (DATA.savingsGoals || [])
      .map(function (g) {
        var current = (Number(g.baseAmount) || 0) + (sums[g.id] || 0);
        var pct = g.target ? Math.min(100, Math.round((current / g.target) * 100)) : 0;
        return (
          '<article class="goal-card">' +
          '<div class="goal-top">' +
          '<span class="goal-name">' + esc((g.icon || "🐷") + " " + g.name) + "</span>" +
          '<span class="goal-pct">' + pct + "%</span>" +
          "</div>" +
          '<div class="goal-money">¥' + formatMoney(current) + " <span>/ ¥" + formatMoney(g.target) + "</span></div>" +
          '<div class="progress-bar"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
          (g.note ? '<p class="goal-note">' + esc(g.note) + "</p>" : "") +
          "</article>"
        );
      })
      .join("");
  }

  function renderLedgerHistory() {
    var all = (state.ledger || []).slice().sort(function (a, b) {
      return String(b.entry_date || "").localeCompare(String(a.entry_date || ""));
    });

    var months = [];
    all.forEach(function (it) {
      var m = String(it.entry_date || "").slice(0, 7);
      if (m && months.indexOf(m) === -1) months.push(m);
    });
    var curMonth = todayStr().slice(0, 7);
    if (months.indexOf(curMonth) === -1) months.unshift(curMonth);

    var sel = $("ledgerMonthFilter");
    sel.innerHTML =
      '<option value="all">全部月份</option>' +
      months.map(function (m) { return '<option value="' + esc(m) + '">' + esc(m) + "</option>"; }).join("");
    if (state.ledgerMonth !== "all" && months.indexOf(state.ledgerMonth) === -1) {
      state.ledgerMonth = "all";
    }
    sel.value = state.ledgerMonth;

    var shown = all.filter(function (it) {
      return state.ledgerMonth === "all" || String(it.entry_date || "").slice(0, 7) === state.ledgerMonth;
    });

    var sumSave = 0, sumExp = 0, sumInc = 0;
    shown.forEach(function (it) {
      var a = Number(it.amount) || 0;
      if (it.entry_type === "saving") sumSave += a;
      else if (it.entry_type === "expense") sumExp += a;
      else sumInc += a;
    });

    var prefix = state.ledgerMonth === "all" ? "累计" : "当月";
    $("ledgerSummary").innerHTML =
      '<div class="stat-card"><div class="stat-val" style="color:var(--sage)">¥' + formatMoney(sumSave) +
      '</div><div class="stat-lbl">' + prefix + "存入小金库</div></div>" +
      '<div class="stat-card"><div class="stat-val">¥' + formatMoney(sumExp) +
      '</div><div class="stat-lbl">' + prefix + "日常支出</div></div>" +
      '<div class="stat-card"><div class="stat-val" style="color:var(--mist)">¥' + formatMoney(sumInc) +
      '</div><div class="stat-lbl">' + prefix + "共同收入</div></div>";

    var ul = $("ledgerList");
    if (!shown.length) {
      ul.innerHTML = '<li class="empty-tip">还没有记账流水，在上面随手记下第一笔吧 ✏️</li>';
      return;
    }

    ul.innerHTML = shown
      .map(function (it) {
        var sign = it.entry_type === "expense" ? "-" : "+";
        var badge = it.entry_type === "saving" ? "🐷 存钱" : it.entry_type === "income" ? "✨ 收入" : "🍜 支出";
        return (
          '<li class="ledger-item">' +
          '<div class="ledger-left">' +
          '<div class="ledger-title"><span>' + esc(it.category || badge) + '</span><span class="wish-cat">' + esc(it.author) + "</span></div>" +
          '<div class="ledger-sub">' + esc(it.entry_date) + (it.note ? " · " + esc(it.note) : "") + "</div>" +
          "</div>" +
          '<div class="ledger-right">' +
          '<span class="ledger-amt ' + esc(it.entry_type) + '">' + sign + "¥" + formatMoney(it.amount) + "</span>" +
          '<button type="button" class="del-btn" data-ledger-del="' + esc(it.id) + '" title="删除">✕</button>' +
          "</div></li>"
        );
      })
      .join("");

    ul.onclick = function (e) {
      var del = e.target.closest("[data-ledger-del]");
      if (del && confirm("确定删除这条记账记录吗？")) {
        deleteLedgerEntry(del.dataset.ledgerDel);
      }
    };
  }

  // ── 10. 分册 5A：悄悄话留言板（手机随时提交） ───────────
  function bindMessageControls() {
    renderWhoButtons("msgWhoToggle");

    $("msgColorPicker").addEventListener("click", function (e) {
      var sw = e.target.closest(".swatch");
      if (!sw) return;
      state.msgColor = sw.dataset.color;
      $("msgColorPicker").querySelectorAll(".swatch").forEach(function (s) {
        s.classList.toggle("is-active", s === sw);
      });
    });

    $("msgInput").addEventListener("input", function () {
      $("msgCharCount").textContent = this.value.length + " / 280";
    });

    $("msgForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var text = $("msgInput").value.trim();
      if (!text) return;

      var msg = {
        id: makeId("msg"),
        author: state.activeAuthor,
        content: text,
        note_color: state.msgColor,
        created_at: new Date().toISOString(),
      };
      var btn = $("msgSubmitBtn");
      btn.disabled = true;

      if (HAS_CLOUD && state.cloudReady) {
        callRpc("love_add_message", {
          p_secret: state.secret || DATA.passcode || "0107",
          p_author: msg.author,
          p_content: msg.content,
          p_color: msg.note_color,
        })
          .then(function (saved) {
            state.messages.unshift(saved || msg);
            onMessageAdded();
          })
          .catch(function (err) {
            showToast("云端留言失败：" + err.message);
          })
          .finally(function () { btn.disabled = false; });
      } else {
        state.messages.unshift(msg);
        saveJSON(KEYS.messages, state.messages);
        btn.disabled = false;
        onMessageAdded();
      }
    });
  }

  function onMessageAdded() {
    $("msgInput").value = "";
    $("msgCharCount").textContent = "0 / 280";
    renderMessages();
    showToast("已贴上一张悄悄话便利贴 💌");
  }

  function deleteMessage(id) {
    if (HAS_CLOUD && state.cloudReady) {
      callRpc("love_delete_message", { p_secret: state.secret || DATA.passcode || "0107", p_id: id })
        .then(function () {
          state.messages = state.messages.filter(function (m) { return String(m.id) !== String(id); });
          renderMessages();
          showToast("已撕下这张便利贴");
        })
        .catch(function (err) { showToast("删除失败：" + err.message); });
    } else {
      state.messages = state.messages.filter(function (m) { return String(m.id) !== String(id); });
      saveJSON(KEYS.messages, state.messages);
      renderMessages();
      showToast("已撕下这张便利贴");
    }
  }

  function renderMessages() {
    var wall = $("notesWall");
    var list = state.messages || [];
    if (!list.length) {
      wall.innerHTML = '<div class="empty-tip" style="grid-column:1/-1">留言墙还是空的，写下第一句悄悄话贴上去吧 💌</div>';
      return;
    }

    wall.innerHTML = list
      .map(function (m) {
        var c = m.note_color || "yellow";
        return (
          '<article class="note-card c-' + esc(c) + '">' +
          '<span class="tape" aria-hidden="true"></span>' +
          '<p class="note-text">' + esc(m.content) + "</p>" +
          '<div class="note-foot">' +
          "<span>— " + esc(m.author) + " · " + esc(formatTimeShort(m.created_at)) + "</span>" +
          '<button type="button" class="del-btn" data-msg-del="' + esc(m.id) + '" title="撕下">✕</button>' +
          "</div></article>"
        );
      })
      .join("");

    wall.onclick = function (e) {
      var del = e.target.closest("[data-msg-del]");
      if (del && confirm("确定撕下这张悄悄话便利贴吗？")) {
        deleteMessage(del.dataset.msgDel);
      }
    };
  }

  // ── 11. 分册 5B：时间胶囊 / 密语信箱 ────────────────────
  function renderCapsules() {
    var wrap = $("capsuleList");
    var today = parseYMD(todayStr());

    wrap.innerHTML = (DATA.capsules || [])
      .map(function (cap) {
        var dateReady = cap.unlockDate ? parseYMD(cap.unlockDate).getTime() <= today.getTime() : false;
        var manuallyOpen = Boolean(state.unlockedCapsules[cap.id]);
        var isOpen = dateReady || manuallyOpen;

        var statusLine = "";
        if (isOpen) {
          statusLine = "已启封 · " + esc(cap.from) + " 写给 " + esc(cap.to) + "（封存于 " + esc(cap.sealedDate) + "）";
        } else if (cap.unlockDate) {
          var diff = Math.ceil((parseYMD(cap.unlockDate) - today) / 864e5);
          statusLine = "🔒 封存中 · 距离 " + esc(cap.unlockDate) + " 自动解锁还有 " + diff + " 天";
        } else if (cap.secretCode) {
          statusLine = "🔐 密语封存 · 点击右侧火漆印章输入暗号启封";
        }

        return (
          '<article class="capsule-card">' +
          '<div class="capsule-head">' +
          "<div>" +
          '<div class="capsule-title">✉️ ' + esc(cap.title) + "</div>" +
          '<div class="capsule-meta">' + statusLine + "</div>" +
          "</div>" +
          '<button type="button" class="wax-seal ' + (isOpen ? "is-open" : "") + '" data-cap-id="' + esc(cap.id) + '">' +
          (isOpen ? "已启封" : cap.secretCode ? "输暗号" : "封存中") +
          "</button>" +
          "</div>" +
          (isOpen ? '<div class="capsule-letter">' + esc(cap.letter) + "</div>" : "") +
          "</article>"
        );
      })
      .join("");

    wrap.onclick = function (e) {
      var btn = e.target.closest("[data-cap-id]");
      if (!btn) return;
      var cap = (DATA.capsules || []).find(function (c) { return c.id === btn.dataset.capId; });
      if (!cap) return;

      var dateReady = cap.unlockDate ? parseYMD(cap.unlockDate).getTime() <= today.getTime() : false;
      if (dateReady || state.unlockedCapsules[cap.id]) {
        showToast("这封时间胶囊已经启封啦 ✉️");
        return;
      }
      if (cap.secretCode) {
        openDialog(
          "启封密语信箱 🔐",
          '<p style="margin-bottom:10px;color:var(--ink-soft)">' +
            esc(cap.secretHint || "输入这封信的专属暗号") +
            "</p>" +
            '<form id="capUnlockForm">' +
            '<div class="form-row"><input type="text" id="capCodeInput" class="field-input" placeholder="输入暗号…" required></div>' +
            '<p id="capErr" style="color:#B44E3F;font-size:.86rem;min-height:20px;margin-bottom:8px"></p>' +
            '<div class="form-actions"><button type="submit" class="btn-primary">拆开火漆信封</button></div>' +
            "</form>"
        );
        setTimeout(function () { var inp = $("capCodeInput"); if (inp) inp.focus(); }, 60);
        $("capUnlockForm").onsubmit = function (ev) {
          ev.preventDefault();
          if ($("capCodeInput").value.trim() === String(cap.secretCode)) {
            state.unlockedCapsules[cap.id] = true;
            saveJSON(KEYS.capsules, state.unlockedCapsules);
            closeDialog();
            renderCapsules();
            showToast("火漆启封成功 💌");
          } else {
            $("capErr").textContent = "暗号不对哦，再试试～";
          }
        };
      } else {
        showToast("耐心等等，到 " + cap.unlockDate + " 那天就会自动开启哦 ⏳");
      }
    };
  }

  // ── 12. 分册 5C：手账抽签筒 ─────────────────────────────
  function initGacha() {
    var pools = DATA.gachaPools || [];
    if (!pools.length) return;

    function renderGachaTabs() {
      $("gachaTabs").innerHTML = pools
        .map(function (p) {
          return (
            '<button type="button" class="filter-pill ' +
            (state.gachaPoolId === p.id ? "is-active" : "") +
            '" data-gp="' + esc(p.id) + '">' + esc((p.icon || "") + " " + p.name) + "</button>"
          );
        })
        .join("");

      var cur = pools.find(function (p) { return p.id === state.gachaPoolId; }) || pools[0];
      $("gachaPoolView").innerHTML = (cur.items || [])
        .map(function (it) { return '<span class="pool-chip">' + esc(it) + "</span>"; })
        .join("");
    }

    renderGachaTabs();

    $("gachaTabs").addEventListener("click", function (e) {
      var btn = e.target.closest(".filter-pill");
      if (!btn) return;
      state.gachaPoolId = btn.dataset.gp;
      renderGachaTabs();
      $("gachaResult").innerHTML = '<p class="gacha-placeholder">签筒已切换，摇一支试试 ✨</p>';
    });

    $("togglePoolBtn").addEventListener("click", function () {
      var box = $("gachaPoolView");
      box.hidden = !box.hidden;
      this.textContent = box.hidden ? "看看签筒里有什么" : "收起签筒清单";
    });

    $("drawGachaBtn").addEventListener("click", function () {
      var cur = pools.find(function (p) { return p.id === state.gachaPoolId; }) || pools[0];
      if (!cur || !cur.items || !cur.items.length) return;
      var tube = $("gachaTube");
      tube.classList.remove("is-shaking");
      void tube.offsetWidth;
      tube.classList.add("is-shaking");

      var btn = this;
      btn.disabled = true;
      $("gachaResult").innerHTML = '<p class="gacha-placeholder">正在摇签筒…</p>';

      setTimeout(function () {
        var picked = cur.items[Math.floor(Math.random() * cur.items.length)];
        $("gachaResult").innerHTML =
          '<span class="gacha-picked-tag">✦ ' + esc(cur.name) + " · 上上签 ✦</span>" +
          '<span class="gacha-picked-text">' + esc(picked) + "</span>";
        btn.disabled = false;
      }, 620);
    });
  }

  // ── 13. 分册 5D：专属兑换券 ─────────────────────────────
  function bindCouponControls() {
    $("toggleAddCouponBtn").addEventListener("click", function () {
      var form = $("addCouponForm");
      form.hidden = !form.hidden;
      if (!form.hidden) $("couponTitleInput").focus();
    });
    $("cancelAddCouponBtn").addEventListener("click", function () {
      $("addCouponForm").hidden = true;
    });
    $("addCouponForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var title = $("couponTitleInput").value.trim();
      if (!title) return;
      var coupon = {
        id: makeId("cp"),
        title: title,
        desc_text: $("couponDescInput").value.trim() || "随时出示，立即兑现～",
        owner: $("couponOwnerInput").value,
        used: false,
        used_at: "",
        used_by: "",
      };
      persistCoupon(coupon, function () {
        $("couponTitleInput").value = "";
        $("couponDescInput").value = "";
        $("addCouponForm").hidden = true;
        showToast("已签发一张专属兑换券 🎟️");
      });
    });
  }

  function persistCoupon(coupon, onSuccess) {
    var idx = state.coupons.findIndex(function (c) { return c.id === coupon.id; });
    if (idx >= 0) state.coupons[idx] = coupon;
    else state.coupons.unshift(coupon);

    if (HAS_CLOUD && state.cloudReady) {
      callRpc("love_upsert_coupon", {
        p_secret: state.secret || DATA.passcode || "0107",
        p_id: coupon.id,
        p_title: coupon.title,
        p_desc_text: coupon.desc_text || "",
        p_owner: coupon.owner || "双方通用",
        p_used: Boolean(coupon.used),
        p_used_at: coupon.used_at || "",
        p_used_by: coupon.used_by || "",
      })
        .then(function () {
          renderCoupons();
          if (onSuccess) onSuccess();
        })
        .catch(function (err) { showToast("云端更新失败：" + err.message); });
    } else {
      saveJSON(KEYS.coupons, state.coupons);
      renderCoupons();
      if (onSuccess) onSuccess();
    }
  }

  function renderCoupons() {
    var grid = $("couponGrid");
    grid.innerHTML = (state.coupons || [])
      .map(function (c) {
        return (
          '<article class="coupon-card ' + (c.used ? "is-used" : "") + '">' +
          '<div class="coupon-stub">' + esc(c.owner || "专属券") + "</div>" +
          '<div class="coupon-body">' +
          '<div class="coupon-title">' + esc(c.title) + "</div>" +
          '<p class="coupon-desc">' + esc(c.desc_text || "") + "</p>" +
          '<div class="coupon-foot">' +
          (c.used
            ? '<button type="button" class="btn-ghost" data-cp-reset="' + esc(c.id) + '">重新激活</button>'
            : '<button type="button" class="btn-soft" data-cp-use="' + esc(c.id) + '">立即兑换</button>') +
          '<span style="font-size:.76rem;color:var(--ink-soft)">' +
          (c.used ? esc(c.used_by || "") + " 兑于 " + esc(c.used_at || "") : "长期有效") +
          "</span></div></div>" +
          (c.used ? '<span class="coupon-used-stamp">已兑换</span>' : "") +
          "</article>"
        );
      })
      .join("");

    grid.onclick = function (e) {
      var useBtn = e.target.closest("[data-cp-use]");
      if (useBtn) {
        var c = state.coupons.find(function (item) { return item.id === useBtn.dataset.cpUse; });
        if (!c) return;
        if (!confirm("确定以「" + state.activeAuthor + "」的身份使用「" + c.title + "」吗？")) return;
        var updated = Object.assign({}, c, {
          used: true,
          used_at: todayStr().slice(5),
          used_by: state.activeAuthor,
        });
        persistCoupon(updated, function () { showToast("啪！已盖章兑换「" + c.title + "」🎉"); });
        return;
      }
      var resetBtn = e.target.closest("[data-cp-reset]");
      if (resetBtn) {
        var c2 = state.coupons.find(function (item) { return item.id === resetBtn.dataset.cpReset; });
        if (!c2) return;
        var updated2 = Object.assign({}, c2, { used: false, used_at: "", used_by: "" });
        persistCoupon(updated2, function () { showToast("兑换券已重新激活 ✨"); });
      }
    };
  }

  // ── 14. 照片灯箱 & 通用弹窗 & 同步备份弹窗 ──────────────
  function bindLightbox() {
    $("lightboxClose").onclick = closeLightbox;
    $("lightboxModal").onclick = function (e) {
      if (e.target === this) closeLightbox();
    };
    $("lightboxPrev").onclick = function () {
      state.lightboxIndex = (state.lightboxIndex - 1 + state.lightboxPhotos.length) % state.lightboxPhotos.length;
      renderLightbox();
    };
    $("lightboxNext").onclick = function () {
      state.lightboxIndex = (state.lightboxIndex + 1) % state.lightboxPhotos.length;
      renderLightbox();
    };
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        closeLightbox();
        closeDialog();
      }
    });
  }

  function openLightbox(photos, idx) {
    state.lightboxPhotos = photos || [];
    state.lightboxIndex = idx || 0;
    renderLightbox();
    $("lightboxModal").hidden = false;
  }

  function renderLightbox() {
    var ph = state.lightboxPhotos[state.lightboxIndex];
    if (!ph) return;
    $("lightboxImg").src = ph.src;
    $("lightboxImg").alt = ph.caption || "";
    $("lightboxCaption").textContent = ph.caption || "";
    var multi = state.lightboxPhotos.length > 1;
    $("lightboxNav").hidden = !multi;
    if (multi) {
      $("lightboxCounter").textContent = (state.lightboxIndex + 1) + " / " + state.lightboxPhotos.length;
    }
  }

  function closeLightbox() { $("lightboxModal").hidden = true; }

  function bindDialog() {
    $("dialogClose").onclick = closeDialog;
    $("dialogModal").onclick = function (e) {
      if (e.target === this) closeDialog();
    };
  }

  function openDialog(title, html) {
    $("dialogTitle").textContent = title;
    $("dialogBody").innerHTML = html;
    $("dialogModal").hidden = false;
  }

  function closeDialog() { $("dialogModal").hidden = true; }

  function bindSyncBadgeModal() {
    $("syncBadge").addEventListener("click", function () {
      var modeText =
        HAS_CLOUD && state.cloudReady
          ? '<p style="margin-bottom:12px;color:var(--sage)"><strong>☁️ 云端双人实时同步已开启</strong><br>你和阿威在手机上提交的留言、记账、心愿打卡与兑换券状态会自动互通。</p>'
          : HAS_CLOUD && state.cloudError
          ? '<p style="margin-bottom:12px;color:#B44E3F"><strong>⚠️ 云端连接异常</strong><br>错误信息：' + esc(state.cloudError) + "<br>当前已自动切回本地缓存模式，避免数据丢失。</p>"
          : '<p style="margin-bottom:12px;color:var(--ink-soft)"><strong>📒 当前为本机手账模式</strong><br>留言、记账、心愿与兑换券暂存在当前浏览器中。<br>按项目目录里的 <code>SUPABASE部署指南.md</code> 填好 2 行配置后，即可开启两部手机实时云同步。</p>';

      var html =
        modeText +
        '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:14px">' +
        (HAS_CLOUD ? '<button type="button" class="btn-primary" id="btnRefreshCloud">立即刷新云端数据</button>' : "") +
        '<button type="button" class="btn-soft" id="btnExportBackup">导出 JSON 备份</button>' +
        '<label class="btn-ghost" style="cursor:pointer;display:inline-flex;align-items:center">导入备份恢复<input type="file" id="importBackupFile" accept=".json" hidden></label>' +
        "</div>";

      openDialog("同步状态与数据备份", html);

      var refBtn = $("btnRefreshCloud");
      if (refBtn) {
        refBtn.onclick = function () {
          closeDialog();
          syncFromCloud(true);
        };
      }
      $("btnExportBackup").onclick = function () {
        var payload = {
          exportedAt: new Date().toISOString(),
          messages: state.messages,
          ledger: state.ledger,
          wishes: state.wishes,
          coupons: state.coupons,
        };
        var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "love-journal-backup-" + todayStr() + ".json";
        a.click();
        showToast("已下载手账备份文件 📦");
      };
      $("importBackupFile").onchange = function () {
        var file = this.files && this.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var parsed = JSON.parse(reader.result);
            if (Array.isArray(parsed.messages)) { state.messages = parsed.messages; saveJSON(KEYS.messages, state.messages); }
            if (Array.isArray(parsed.ledger)) { state.ledger = parsed.ledger; saveJSON(KEYS.ledger, state.ledger); }
            if (Array.isArray(parsed.wishes)) { state.wishes = parsed.wishes; saveJSON(KEYS.wishes, state.wishes); }
            if (Array.isArray(parsed.coupons)) { state.coupons = parsed.coupons; saveJSON(KEYS.coupons, state.coupons); }
            renderDynamicSections();
            closeDialog();
            showToast("备份恢复成功 ✨");
          } catch (err) {
            showToast("备份文件格式不对哦");
          }
        };
        reader.readAsText(file);
      };
    });
  }

  // 启动！
  initLock();
})();
