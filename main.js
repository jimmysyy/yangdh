"use strict";

// dataLoaded 即"自导航开始"的毫秒数（旧代码减 epoch 毫秒，页脚显示负数）
const PERF = {
  dataLoaded: null,
};
// 存储读写一律走这里：隐私模式 / 配额满 / 被浏览器禁用时只降级，不让整页崩掉
function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    return null;
  }
}
function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    return false;
  }
}
function parseArray(raw) {
  try {
    const value = JSON.parse(raw || "[]");
    return Array.isArray(value) ? value : [];
  } catch (e) {
    return [];
  }
}
function getVerifiedCats() {
  return parseArray(storageGet("nav-verified-cats"));
}
function readTheme() {
  const t = storageGet("nav-theme");
  return t === "dark" || t === "light" || t === "auto" ? t : "auto";
}
const S = {
  data: null,
  theme: readTheme(),
  searchQ: "",
  activeCat: "all",
  sidebarOpen: false,
  linkIndex: null,
};
const $ = (id) => document.getElementById(id);
const $$ = (sel) => [...document.querySelectorAll(sel)];
function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function escRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/** 新站角标的有效天数：30 天内显示 NEW */
const NEW_DAYS = 30;
function isNew(link) {
  if (!link || !link.addedAt) return false;
  const t = Date.parse(link.addedAt);
  if (Number.isNaN(t)) return false;
  const days = (Date.now() - t) / 86400000;
  return days >= 0 && days <= NEW_DAYS;
}
/** 链接编号，顺序须与 build.js 的 buildGateData() 一致（中转页靠它取准名称） */
function indexLinks() {
  const map = new Map();
  let k = 0;
  (S.data.categories || []).forEach((cat) => {
    (cat.links || []).forEach((link) => {
      if (!/^https?:\/\//i.test(String(link.url || ""))) return;
      map.set(link, k);
      k++;
    });
  });
  S.linkIndex = map;
}
/** 需要走中转页的链接；go.html 会再按白名单校验一次 */
function gateHref(url, k) {
  const q = `u=${encodeURIComponent(url)}` + (k == null ? "" : `&k=${k}`);
  return `./go.html?${q}`;
}
function linkHref(link) {
  if (link.interstitial !== true || String(link.url).startsWith("#")) {
    return link.url;
  }
  let k = link.gi;
  if (k == null && S.linkIndex) k = S.linkIndex.get(link);
  return gateHref(link.url, k);
}
/** 新站角标（没有就不输出，保持 DOM 干净） */
function newBadge(link) {
  return isNew(link) ? ' <span class="card-new">NEW</span>' : "";
}
function hi(text, q) {
  return esc(text).replace(
    new RegExp(`(${escRe(q)})`, "gi"),
    "<mark>$1</mark>",
  );
}
function loadData() {
  // 数据已内嵌，运行时不再请求
  if (!window.NAV_DATA) {
    console.error("[Navigator] 未找到 window.NAV_DATA");
    showError();
    return;
  }
  S.data = window.NAV_DATA;
  PERF.dataLoaded = performance.now();
  try {
    initSite();
    showLoadTime();
  } catch (err) {
    console.error("[Navigator] 初始化失败:", err);
    showError();
  }
}
function showError() {
  const cont = $("catContainer");
  if (!cont) return;
  cont.innerHTML =
    ` <div class="search-empty"> <div class="search-empty-icon">⚠️</div> <h3>数据加载失败</h3> <p>导航数据需在构建时内嵌，请执行 <code>node tools/update-data.js</code>。</p> </div>`;
}
function initSite() {
  const { site, categories } = S.data;
  // 不覆盖 <title>（静态标题关键词更全）
  $("heroTitle").innerHTML = `欢迎来到 <span>${esc(site.title)}</span>`;
  $("heroSub").textContent = site.subtitle;
  $("logoIcon").textContent = site.logo;
  $("logoText").textContent = site.title;
  const logoLink = document.querySelector(".navbar-logo");
  if (logoLink) logoLink.setAttribute("aria-label", `${site.title} 首页`);
  const footerInfo = $("footerInfo");
  if (site.footer) {
    footerInfo.innerHTML = site.footer;
  } else {
    footerInfo.innerHTML = `由 <strong>${esc(site.title)}</strong> 强力驱动`;
  }
  indexLinks();
  buildSidebar(categories);
  buildCategories(categories);
  applyCatFromUrl(categories);
  renderAnnounce();
  checkNotifications();
}
function buildSidebar(cats) {
  const nav = $("sidebarNav");
  const total = cats.reduce((n, c) => n + c.links.length, 0);
  const verifiedCats = getVerifiedCats();
  nav.innerHTML = "";
  [
    { id: "all", name: "全部", icon: "🏠", count: total },
    ...cats.map((c) => ({
      id: c.id,
      name: c.name,
      icon: c.icon,
      count: c.links.length,
      password: c.password,
    })),
  ].forEach((item, i) => {
    const btn = document.createElement("button");
    const isActive = i === 0;
    btn.type = "button";
    btn.className = "sidebar-item" + (isActive ? " active" : "");
    btn.dataset.id = item.id;
    btn.setAttribute("aria-current", isActive ? "true" : "false");
    const isVerified = item.password
      ? verifiedCats.includes(item.id)
      : true;
    const lockIcon = item.password && !isVerified ? " 🔒" : "";
    btn.innerHTML = ` <span class="sidebar-item-icon">${item.icon}</span> <span>${esc(item.name)}${lockIcon}</span> <span class="sidebar-item-count">${item.count}</span>`;
    btn.addEventListener("click", () => {
      selectCat(item.id);
      closeSidebar();
    });
    nav.appendChild(btn);
  });
}
function selectCat(id, opts) {
  const instant = !!(opts && opts.instant);
  if (id !== "all") {
    const cat = S.data.categories.find((c) => c.id === id);
    if (cat && cat.password) {
      if (!getVerifiedCats().includes(id)) {
        openPasswordModal(id);
        return;
      }
    }
  }
  const apply = () => {
    S.activeCat = id;
    clearSearch();
    $$(".sidebar-item").forEach((el) => {
      const active = el.dataset.id === id;
      el.classList.toggle("active", active);
      el.setAttribute("aria-current", active ? "true" : "false");
    });
    $$(".cat-section").forEach((el) => {
      el.style.display = id === "all" || el.dataset.id === id ? "" : "none";
    });
    if (!instant) syncCatToUrl(id);
    // 快照期间必须即时滚动
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  // 支持时做淡出/滑入；不支持或要求减少动效则原样即时切换
  if (!instant && !prefersReducedMotion() && document.startViewTransition) {
    try {
      document.startViewTransition(apply);
      return;
    } catch (e) {
      /* 降级到下面的普通路径 */
    }
  }
  apply();
  if (!instant && !prefersReducedMotion()) {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

function prefersReducedMotion() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 只增删 cat，其它参数保留 */
function syncCatToUrl(id) {
  const params = new URLSearchParams(location.search);
  if (id === "all") params.delete("cat");
  else params.set("cat", id);
  const qs = params.toString();
  try {
    history.replaceState(null, "", location.pathname + (qs ? "?" + qs : ""));
  } catch (e) {
    /* file:// 下可能抛错 */
  }
}

/** 读取 ?cat=；无效值只清该参数 */
function applyCatFromUrl(cats) {
  const wanted = new URLSearchParams(location.search).get("cat");
  const valid = wanted && cats.some((c) => c.id === wanted);
  if (wanted && !valid) syncCatToUrl("all");
  selectCat(valid ? wanted : "all", { instant: true });
}
function showLoadTime() {
  const loadEl = $("loadTime");
  if (!loadEl || PERF.dataLoaded == null) return;
  // dataLoaded 已是"自导航开始"的毫秒数
  const totalTime = Math.max(0, Math.round(PERF.dataLoaded));
  const minutes = Math.floor(totalTime / 60000);
  const seconds = Math.floor((totalTime % 60000) / 1000);
  const ms = totalTime % 1000;
  let timeStr = "";
  if (minutes > 0) {
    timeStr = `${minutes}m ${seconds}s`;
  } else if (seconds > 0) {
    timeStr = `${seconds}s ${ms}ms`;
  } else {
    timeStr = `${ms}ms`;
  }
  let speed = "";
  if (totalTime < 800) speed = "super-fast";
  else if (totalTime < 1500) speed = "fast";
  else if (totalTime < 2500) speed = "normal";
  else if (totalTime < 4000) speed = "slow";
  else speed = "very-slow";
  loadEl.className = `load-time ${speed}`;
  loadEl.innerHTML = `⚡ ${timeStr}`;
}
/** 入场动画只给前几张卡片，避免 100+ 元素同时动画 */
const ANIM_LIMIT = 8;

function buildCategories(cats) {
  $$(".skeleton-grid").forEach((el) => el.remove());
  const cont = $("catContainer");
  const verifiedCats = getVerifiedCats();
  cats.forEach((cat, ci) => {
    const needsPassword = cat.password;
    const isVerified = verifiedCats.includes(cat.id);
    const isLocked = needsPassword && !isVerified;
    const sec = document.createElement("section");
    sec.className = "cat-section";
    sec.dataset.id = cat.id;
    // 卡片、推荐框、图标底色都靠这个变量取色
    if (cat.color) sec.style.setProperty("--cat", cat.color);
    if (ci < ANIM_LIMIT) sec.style.animationDelay = `${ci * 0.07}s`;
    else sec.style.animation = "none";
    sec.innerHTML = ` <div class="cat-header"> <div class="cat-icon-wrap" style="background:${cat.color}22;">${cat.icon}</div> <h2 class="cat-name">${esc(cat.name)}</h2> <span class="cat-count">${isLocked ? "🔒 已加密" : cat.links.length + " 个链接"}</span> </div> <div class="links-grid" id="g-${cat.id}"></div>`;
    const grid = sec.querySelector(`#g-${cat.id}`);
    if (isLocked) {
      const lockedCard = document.createElement("div");
      lockedCard.className = "link-card password-locked-card";
      lockedCard.innerHTML = ` <div style="text-align: center;padding: 20px;"> <div style="font-size: 48px;margin-bottom: 10px;">🔐</div> <div class="card-name" style="margin-bottom: 8px;">此分类已加密</div> <div class="card-desc" style="margin-bottom: 12px;font-size: 13px;">需要密码才能查看此分类的内容</div> <button class="btn btn-primary" style="width: 100%;padding: 8px;cursor:pointer;font-size:13px;">输入密码</button> </div>`;
      lockedCard.querySelector(".btn").addEventListener("click", () => {
        openPasswordModal(cat.id);
      });
      grid.appendChild(lockedCard);
    } else {
      cat.links.forEach((link, li) => {
        const a = document.createElement("a");
        a.className =
          "link-card" + (link.featured === true ? " is-featured" : "");
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        if (li < ANIM_LIMIT) a.style.animationDelay = `${li * 0.04}s`;
        else a.style.animation = "none";
        a.innerHTML = ` <span class="card-emoji">${link.icon}</span> <div class="card-name">${esc(link.name)}${newBadge(link)}</div> <div class="card-desc">${esc(link.desc)}</div> <div class="card-arrow">前往访问 →</div>`;
        if (link.url === "#history") {
          a.href = "#";
          a.addEventListener("click", (e) => {
            e.preventDefault();
            openHistoryModal();
          });
        } else if (link.showModal) {
          a.href = "#";
          a.addEventListener("click", (e) => {
            e.preventDefault();
            openModal(link.name, link.url);
          });
        } else {
          a.href = linkHref(link);
        }
        grid.appendChild(a);
      });
    }
    cont.appendChild(sec);
  });
}
let searchTimer = null;
function handleSearch(q) {
  S.searchQ = q.trim().toLowerCase();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(
    () => (S.searchQ ? doSearch(S.searchQ) : clearSearch()),
    150,
  );
}
function doSearch(q) {
  const results = [];
  const verifiedCats = getVerifiedCats();
  S.data.categories.forEach((cat) => {
    const isLocked = cat.password && !verifiedCats.includes(cat.id);
    if (isLocked) return;
    cat.links.forEach((link) => {
      if (`${link.name}${link.desc}${cat.name}`.toLowerCase().includes(q))
        results.push({
          ...link,
          catName: cat.name,
          catColor: cat.color,
          gi: S.linkIndex ? S.linkIndex.get(link) : undefined,
        });
    });
  });
  $("catContainer").style.display = "none";
  const el = $("searchResults");
  el.classList.add("on");
  if (!results.length) {
    el.innerHTML = ` <p class="result-count">搜索 "<strong>${esc(q)}</strong>"</p> <div class="search-empty"> <div class="search-empty-icon">🔍</div> <h3>未找到结果</h3><p>试试其他关键词吧～</p> </div>`;
    return;
  }
  el.innerHTML = ` <p class="result-count">找到 <strong>${results.length}</strong> 个与 "<strong>${esc(q)}</strong>" 相关的结果</p> <div id="searchGrid" class="links-grid"> ${results
    .map(
      (r, i) =>
        ` <a class="link-card search-result-card${
          r.featured === true ? " is-featured" : ""
        }" data-index="${i}" style="--cat:${esc(r.catColor || "")};${
          i < ANIM_LIMIT ? `animation-delay:${i * 0.03}s` : "animation:none"
        }"> <span class="card-emoji">${r.icon}</span> <div class="card-name">${hi(r.name, q)}${newBadge(r)}</div> <div class="card-desc">${hi(r.desc, q)}</div> <div class="card-arrow" style="color:${r.catColor}">${esc(r.catName)}→</div> </a>`,
    )
    .join("")}</div>`;
  $$(".search-result-card").forEach((el) => {
    const result = results[parseInt(el.getAttribute("data-index"), 10)];
    if (result.showModal) {
      el.href = "#";
      el.addEventListener("click", (e) => {
        e.preventDefault();
        openModal(result.name, result.url);
      });
    } else {
      // 保持原生 <a>：Ctrl/⌘+点击、中键仍然可用
      el.href = linkHref(result);
      el.target = "_blank";
      el.rel = "noopener noreferrer";
    }
  });
}
function clearSearch() {
  S.searchQ = "";
  const inp = $("searchInput");
  if (inp) inp.value = "";
  $("searchClear").classList.remove("on");
  const sr = $("searchResults");
  sr.classList.remove("on");
  sr.innerHTML = "";
  $("catContainer").style.display = "block";
}
function applyTheme(t, persist) {
  S.theme = t;
  if (persist) storageSet("nav-theme", t);
  t === "auto"
    ? document.documentElement.removeAttribute("data-theme")
    : document.documentElement.setAttribute("data-theme", t);
  const dark =
    t === "dark" ||
    (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  $("themeToggle").textContent = dark ? "☀️" : "🌙";
}
function toggleTheme() {
  const dark =
    S.theme === "dark" ||
    (S.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  applyTheme(dark ? "light" : "dark", true);
}
function openSidebar() {
  S.sidebarOpen = true;
  $("sidebar").classList.add("on");
  $("overlay").classList.add("on");
  $("hamburger").classList.add("on");
  $("hamburger").setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
}
function closeSidebar() {
  S.sidebarOpen = false;
  $("sidebar").classList.remove("on");
  $("overlay").classList.remove("on");
  $("hamburger").classList.remove("on");
  $("hamburger").setAttribute("aria-expanded", "false");
  document.body.style.overflow = "";
}
// 弹窗打开时记住触发元素，关闭后把焦点还回去
let dialogReturnFocus = null;
function rememberDialogFocus() {
  if (dialogReturnFocus == null) dialogReturnFocus = document.activeElement;
}
function restoreDialogFocus() {
  const el = dialogReturnFocus;
  dialogReturnFocus = null;
  if (el && typeof el.focus === "function") {
    try {
      el.focus();
    } catch (e) {
      /* 元素可能已经被移除 */
    }
  }
}
function focusDialogClose(id) {
  const el = $(id);
  if (el) el.focus();
}
function openModal(linkName, linkUrl) {
  if (S.sidebarOpen) closeSidebar();
  rememberDialogFocus();
  const config = S.data.wechatConfig || {};
  $("modalTitle").textContent = config.title || "订阅公众号";
  $("modalDesc").textContent = config.description || "关注我们的公众号";
  const qrContainer = $("modalQRCode");
  if (config.qrCode) {
    qrContainer.innerHTML = `<img src="${esc(config.qrCode)}" alt="公众号二维码">`;
  } else {
    qrContainer.innerHTML = "<p>暂无二维码</p>";
  }
  const infoContainer = $("modalInfo");
  infoContainer.innerHTML = "";
  if (config.wechatId) {
    infoContainer.innerHTML += `<p><strong>微信号：</strong> ${esc(config.wechatId)}</p>`;
  }
  if (config.extra) {
    infoContainer.innerHTML += `<p>${esc(config.extra)}</p>`;
  }
  $("modalGo").onclick = () => {
    if (linkUrl) {
      window.open(linkUrl, "_blank", "noopener");
    }
    closeModal();
  };
  $("modalOverlay").classList.add("show");
  $("modal").classList.add("show");
  document.body.style.overflow = "hidden";
  focusDialogClose("modalClose");
}
function closeModal() {
  $("modalOverlay").classList.remove("show");
  $("modal").classList.remove("show");
  document.body.style.overflow = "";
  restoreDialogFocus();
}
function getSeenNotifs() {
  return parseArray(storageGet("nav-seen-notifs"));
}
function markAllNotifsSeen() {
  const notifs = S.data.notifications || [];
  const ids = notifs.map((n) => n.id);
  if (storageSet("nav-seen-notifs", JSON.stringify(ids))) {
    updateNotifBadge();
  }
}
function getUnseenCount() {
  const notifs = S.data.notifications || [];
  const seen = getSeenNotifs();
  return notifs.filter((n) => !seen.includes(n.id)).length;
}
function updateNotifBadge() {
  const count = getUnseenCount();
  const badge = $("notifBadge");
  const icon = $("notifIcon");
  const bell = $("notifBell");
  if (count > 0) {
    if (badge) {
      badge.textContent = count > 99 ? "99+" : count;
      badge.style.display = "flex";
    }
    if (icon) icon.textContent = "🔔";
    if (bell) bell.setAttribute("aria-label", `网站更新通知，${count} 条未读`);
  } else {
    if (badge) badge.style.display = "none";
    if (icon) icon.textContent = "🔕";
    if (bell) bell.setAttribute("aria-label", "网站更新通知，无未读");
  }
}
function openNotifModal() {
  if (S.sidebarOpen) closeSidebar();
  const notifs = S.data.notifications || [];
  if (!notifs.length) return;
  rememberDialogFocus();
  const body = $("notifModalBody");
  body.innerHTML = `<ul class="notif-list">${notifs
    .map((n) => {
      const isAdd = n.type === "add";
      return `<li class="notif-item"><div class="notif-icon ${isAdd ? "add" : "remove"}">${isAdd ? "➕" : "➖"}</div><div class="notif-info"><h4>${esc(n.title)}</h4><p>${esc(n.content)}</p><span class="notif-date">${esc(n.date)}</span></div></li>`;
    })
    .join("")}</ul>`;
  $("notifOverlay").classList.add("show");
  $("notifModal").classList.add("show");
  document.body.style.overflow = "hidden";
  focusDialogClose("notifModalClose");
}
function closeNotifModal() {
  markAllNotifsSeen();
  $("notifOverlay").classList.remove("show");
  $("notifModal").classList.remove("show");
  document.body.style.overflow = "";
  restoreDialogFocus();
}
let historyTimelineBuilt = false;
function openHistoryModal() {
  if (S.sidebarOpen) closeSidebar();
  rememberDialogFocus();
  // 历史面板骨架已内嵌，不再运行时 fetch
  $("historyOverlay").classList.add("show");
  $("historyModal").classList.add("show");
  document.body.style.overflow = "hidden";
  focusDialogClose("historyModalClose");
  if (!historyTimelineBuilt) buildHistoryTimeline();
}
function buildHistoryTimeline() {
  const timelineData = window.HISTORY_DATA || [];
  if (!timelineData.length) return;
  let addCount = 0, removeCount = 0, catCount = 0;
  timelineData.forEach(function(e) {
    if (e.type === "category") catCount++;
    (e.changes || []).forEach(function(c) {
      if (c.type === "add") addCount += c.items.length;
      else if (c.type === "remove") removeCount += c.items.length;
    });
  });
  var sa = document.getElementById("statAdd");
  var sr = document.getElementById("statRemove");
  var sc = document.getElementById("statCat");
  if (sa) sa.textContent = addCount;
  if (sr) sr.textContent = removeCount;
  if (sc) sc.textContent = catCount;
  var timelineEl = document.querySelector(".timeline");
  if (!timelineEl) return;
  timelineData.forEach(function(event, i) {
    var item = document.createElement("div");
    item.className = "tl-item";
    item.style.animationDelay = (i * 0.06) + "s";
    var typeLabel = event.type === "category" ? "分类调整" : "网址更新";
    var typeIcon = event.type === "category" ? "📂" : "🔄";
    var changesHtml = (event.changes || []).map(function(c) {
      var cls = c.type === "add" ? "chg-add" : c.type === "remove" ? "chg-remove" : c.type === "move" ? "chg-move" : "chg-tag";
      var text = c.type === "add" ? "新增" : c.type === "remove" ? "移除" : c.type === "move" ? "移动" : "调整";
      var icon = c.type === "add" ? "➕" : c.type === "remove" ? "➖" : c.type === "move" ? "📦" : "🏷️";
      return "<div class=\"chg-group\"><span class=\"chg-tag " + cls + "\">" + icon + " " + text + "</span><span class=\"chg-cat\">" + esc(c.cat) + "</span><span class=\"chg-items\">" + esc(c.items.join("、")) + "</span></div>";
    }).join("");
    item.innerHTML = "<div class=\"tl-dot" + (event.type === "category" ? " tl-dot-cat" : "") + "\"></div><div class=\"tl-card\"><div class=\"tl-card-header\"><span class=\"tl-type-badge\">" + typeIcon + " " + typeLabel + "</span><span class=\"tl-date\">" + esc(event.date) + "</span></div><h3 class=\"tl-title\">" + esc(event.title) + "</h3><p class=\"tl-detail\">" + esc(event.detail) + "</p><div class=\"tl-changes\">" + changesHtml + "</div></div>";
    timelineEl.appendChild(item);
  });
  historyTimelineBuilt = true;
}
function closeHistoryModal() {
  $("historyOverlay").classList.remove("show");
  $("historyModal").classList.remove("show");
  document.body.style.overflow = "";
  restoreDialogFocus();
}
function renderAnnounce() {
  const bar = $("announceBar");
  if (!bar) return;
  // 公告条内容由 tools/build.js 在构建时静态写入 index.html（零 CLS）。
  // 这里只负责绑定关闭与「查看全部」，不再重复一套渲染逻辑。
  if (!bar.querySelector(".announce-body")) {
    bar.style.display = "none";
    return;
  }
  const close = bar.querySelector(".announce-close");
  if (close) {
    close.addEventListener("click", () => {
      try {
        sessionStorage.setItem("nav-announce-off", "1");
      } catch (e) {
        /* 隐私模式下 sessionStorage 可能不可用 */
      }
      document.documentElement.setAttribute("data-announce", "off");
    });
  }
  const more = bar.querySelector(".announce-more");
  if (more) {
    more.addEventListener("click", (e) => {
      e.preventDefault();
      openHistoryModal();
    });
  }
}
function checkNotifications() {
  const notifs = S.data.notifications || [];
  if (!notifs.length) return;
  // 只更新红点，不再自动弹窗（避免遮挡首屏、拖累 LCP/CLS）
  updateNotifBadge();
}
let S_pendingPasswordCatId = null;
function openPasswordModal(catId) {
  if (S.sidebarOpen) closeSidebar();
  rememberDialogFocus();
  S_pendingPasswordCatId = catId;
  const config = S.data.passwordConfig || {};
  const cat = S.data.categories.find((c) => c.id === catId);
  // textContent 无需 esc()，否则会二次转义
  $("passwordModalTitle").textContent = `🔐 ${cat.name || "分类"}`;
  $("passwordModalDesc").textContent =
    config.description || "此分类需要密码验证后才能查看";
  $("passwordHint").textContent = config.hint || "关注公众号获取密码";
  $("passwordInput").value = "";
  $("passwordInput").type = "password";
  $("passwordToggle").textContent = "👁️";
  const existingError = $("passwordErrorMsg");
  if (existingError) existingError.remove();
  $("passwordModalOverlay").classList.add("show");
  $("passwordModal").classList.add("show");
  document.body.style.overflow = "hidden";
  setTimeout(() => $("passwordInput").focus(), 100);
}
function closePasswordModal() {
  $("passwordModalOverlay").classList.remove("show");
  $("passwordModal").classList.remove("show");
  document.body.style.overflow = "";
  // 从 ?cat=<加密分类> 深链进来但没解锁就关闭时，把 URL 恢复到与实际视图一致的“全部”
  if (S_pendingPasswordCatId) {
    const params = new URLSearchParams(location.search);
    if (params.get("cat") === S_pendingPasswordCatId) syncCatToUrl("all");
  }
  S_pendingPasswordCatId = null;
  restoreDialogFocus();
}
function verifyPassword() {
  const inputPassword = $("passwordInput").value.trim();
  if (!inputPassword) {
    showPasswordError("请输入密码");
    return;
  }
  const cat = S.data.categories.find((c) => c.id === S_pendingPasswordCatId);
  if (cat && cat.password === inputPassword) {
    const verifiedCats = getVerifiedCats();
    if (!verifiedCats.includes(S_pendingPasswordCatId)) {
      verifiedCats.push(S_pendingPasswordCatId);
      if (!storageSet("nav-verified-cats", JSON.stringify(verifiedCats))) {
        showPasswordError("浏览器存储不可用，暂时无法保存解锁状态");
        return;
      }
    }
    showPasswordSuccess("验证成功，正在加载...");
    setTimeout(() => {
      location.reload();
    }, 500);
  } else {
    showPasswordError("密码错误，请重试");
  }
}
function showPasswordError(msg) {
  let errorEl = $("passwordErrorMsg");
  if (!errorEl) {
    errorEl = document.createElement("p");
    errorEl.id = "passwordErrorMsg";
    errorEl.className = "password-error";
    $("passwordHint").parentNode.insertBefore(
      errorEl,
      $("passwordHint").nextSibling,
    );
  }
  errorEl.textContent = msg;
}
function showPasswordSuccess(msg) {
  let successEl = $("passwordSuccessMsg");
  if (!successEl) {
    successEl = document.createElement("p");
    successEl.id = "passwordSuccessMsg";
    successEl.className = "password-success";
    $("passwordHint").parentNode.insertBefore(
      successEl,
      $("passwordHint").nextSibling,
    );
  }
  successEl.textContent = msg;
  successEl.style.color = "#34c759";
  successEl.style.fontWeight = "600";
}
function togglePasswordVisibility() {
  const input = $("passwordInput");
  const toggle = $("passwordToggle");
  if (input.type === "password") {
    input.type = "text";
    toggle.textContent = "🙈";
  } else {
    input.type = "password";
    toggle.textContent = "👁️";
  }
}
function safeOn(el, event, handler) {
  if (el) el.addEventListener(event, handler);
}
function isOpen(id) {
  const el = $(id);
  return !!el && el.classList.contains("show");
}
function bindEvents() {
  safeOn($("themeToggle"), "click", toggleTheme);
  safeOn($("hamburger"), "click", () =>
    S.sidebarOpen ? closeSidebar() : openSidebar(),
  );
  safeOn($("overlay"), "click", closeSidebar);
  const inp = $("searchInput");
  if (inp) {
    inp.addEventListener("input", (e) => {
      $("searchClear").classList.toggle("on", e.target.value.length > 0);
      handleSearch(e.target.value);
    });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        clearSearch();
        inp.blur();
      }
    });
  }
  safeOn($("searchClear"), "click", () => {
    clearSearch();
    if (inp) inp.focus();
  });
  const topBtn = $("scrollTop");
  if (topBtn) {
    topBtn.addEventListener("click", () =>
      window.scrollTo({ top: 0, behavior: "smooth" }),
    );
  }
  window.addEventListener(
    "scroll",
    () => topBtn && topBtn.classList.toggle("on", window.scrollY > 280),
    { passive: true },
  );
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (S.theme === "auto") applyTheme("auto");
  });
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "k") {
      e.preventDefault();
      if (inp) inp.focus();
    }
  });
  safeOn($("modalClose"), "click", closeModal);
  safeOn($("modalSkip"), "click", closeModal);
  safeOn($("modalOverlay"), "click", closeModal);
  safeOn($("footerHistory"), "click", openHistoryModal);
  safeOn($("notifBell"), "click", openNotifModal);
  safeOn($("notifOverlay"), "click", closeNotifModal);
  safeOn($("notifModalClose"), "click", closeNotifModal);
  safeOn($("notifModalConfirm"), "click", closeNotifModal);
  safeOn($("historyOverlay"), "click", closeHistoryModal);
  safeOn($("historyModalClose"), "click", closeHistoryModal);
  safeOn($("passwordModalClose"), "click", closePasswordModal);
  safeOn($("passwordModalOverlay"), "click", closePasswordModal);
  safeOn($("passwordToggle"), "click", togglePasswordVisibility);
  safeOn($("passwordSubmit"), "click", verifyPassword);
  safeOn($("passwordShowWechat"), "click", () => {
    closePasswordModal();
    openModal("", "");
  });
  safeOn($("passwordInput"), "keydown", (e) => {
    if (e.key === "Enter") verifyPassword();
  });

  // Esc：只关当前打开的那个
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (isOpen("passwordModal")) return closePasswordModal();
    if (isOpen("notifModal")) return closeNotifModal();
    if (isOpen("historyModal")) return closeHistoryModal();
    if (isOpen("modal")) return closeModal();
    if (S.sidebarOpen) return closeSidebar();
  });

  // Tab 焦点陷阱：弹窗打开时，焦点不要跑到背后的页面上
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const modal = $$(".modal.show")[0];
    if (!modal) return;
    const focusables = [
      ...modal.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((el) => !el.getClientRects || el.getClientRects().length);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!modal.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
      return;
    }
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  // 前进/后退时与地址栏 ?cat= 保持同步
  window.addEventListener("popstate", () => {
    const wanted = new URLSearchParams(location.search).get("cat");
    const ok =
      wanted && S.data && S.data.categories.some((c) => c.id === wanted);
    selectCat(ok ? wanted : "all", { instant: true });
  });
}
document.addEventListener("DOMContentLoaded", () => {
  applyTheme(S.theme);
  bindEvents();
  loadData();
});
