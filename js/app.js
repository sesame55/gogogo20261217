"use strict";
/* 頁面互動。資料在 js/data.js（PLAN、FOOD、LOCS、CHECKLIST）。 */
{
  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  const ls = {
    get(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? d : JSON.parse(v);
      } catch (e) {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (e) {}
    },
  };
  const foodCount = FOOD.reduce((n, g) => n + g.items.length, 0);
  const scrollBehavior = () =>
    matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";

  /* ---------- 行程 ---------- */
  const vrInfo = `<div class="vrbox"><span>長度 <b>約 45 分鐘</b></span><span>年齡 <b>8 歲以上</b></span><span>線上 <b>680 元</b></span><span>現場 <b>800／750 元</b></span><span>地點 <b>二樓 VR 體驗廳</b></span><span>贈 <b>當日常設展</b></span></div>`;
  const foodLink = `<a class="more" href="#food">看 ${foodCount} 家餐廳與地圖</a>`;
  const reservations = {
    vr: {
      note: "10:15 報到・二樓 VR 體驗廳",
      label: "預購 VR",
      url: "https://chimeimuseum.fonticket.com/ticket/Online_VR",
    },
    exhibition: {
      note: "一樓特展廳・建議 13:15 抵達",
      label: "預約快速入場",
      url: "https://www.chimeimuseum.org/special-exhibition/68a68f0a422a6/692ea1a77202a",
    },
  };
  const tl = $("tl");
  const renderStop = ([time, title, description, tags, kind]) => {
    const reservation = reservations[kind];
    const extra = kind === "vr" ? vrInfo : kind === "food" ? foodLink : "";
    return `<li${reservation ? ' class="featured"' : ""}>
      <details>
        <summary>
          <div class="hd"><time datetime="${time}">${time}</time><h5>${esc(title)}</h5></div>
          <div class="tags">${tags.map((tag) => `<span class="tag">${esc(tag)}</span>`).join("")}</div>
        </summary>
        <div class="bd"><p>${esc(description)}</p>${extra}</div>
      </details>
      ${reservation ? `<div class="slot-meta"><span>${reservation.note}</span><a href="${reservation.url}" target="_blank" rel="noopener">${reservation.label} ↗</a></div>` : ""}
    </li>`;
  };
  tl.innerHTML = PLAN.map(
    ([period, stops]) => `<section class="timeline-period"><h4>${esc(period)}</h4><ol class="tl">${stops.map(renderStop).join("")}</ol></section>`,
  ).join("");
  $("foodN").textContent = foodCount;

  const allBtn = $("all"),
    dets = [...tl.querySelectorAll("details")];
  const syncAll = () => {
    const open = dets.every((d) => d.open);
    allBtn.textContent = open ? "全部收合" : "全部展開";
    allBtn.setAttribute("aria-expanded", open);
  };
  allBtn.addEventListener("click", () => {
    const open = !dets.every((d) => d.open);
    dets.forEach((d) => (d.open = open));
    syncAll();
  });
  dets.forEach((d) => d.addEventListener("toggle", syncAll));

  /* ---------- 用餐 ---------- */
  // 依出現順序替地點編號，博物館用 ★
  const pinNo = {};
  let k = 0;
  FOOD.forEach((g) => g.items.forEach((it) => (pinNo[it.loc] ??= it.loc === "museum" ? "★" : ++k)));
  const distLabel = (loc) => {
    const L = LOCS[loc];
    return loc === "museum"
      ? `<span class="dist in">館內</span>`
      : `<span class="dist">${L.approx ? "約 " : ""}${L.min} 分<small>${L.km.toFixed(1)} km</small></span>`;
  };
  const navUrl = (it) =>
    "https://www.google.com/maps/search/?api=1&query=" +
    encodeURIComponent(it.loc === "museum" ? "奇美博物館" : `${it.name} ${it.info.split("｜")[0]}`);

  $("spots").innerHTML = FOOD.map(
    (g) =>
      `<h3 class="grp" id="${g.id}" tabindex="-1">${esc(g.group)}</h3>` +
      g.items
        .map(
          (it) =>
            `<article class="spot box" data-loc="${it.loc}"><div class="spot-hd"><button type="button" class="pin" aria-label="在地圖上看 ${esc(it.name)}">${pinNo[it.loc]}</button><h4>${esc(it.name)}</h4>${distLabel(it.loc)}</div><p class="info">${esc(it.info)}</p><p>${esc(it.desc)}</p>${it.loc === "museum" ? "" : `<div class="acts"><button type="button" class="ghost sm" data-show>地圖位置</button><a class="ghost sm" href="${navUrl(it)}" target="_blank" rel="noopener">Google 導航</a>${LOCS[it.loc].approx ? `<span class="approx">地圖位置約略</span>` : ""}</div>`}</article>`,
        )
        .join(""),
  ).join("");
  document.querySelectorAll("[data-meal]").forEach((button) => {
    button.addEventListener("click", () => {
      const heading = $(button.dataset.meal);
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ behavior: scrollBehavior() });
    });
  });

  // 地圖：第一次打開用餐頁才載入 Leaflet
  let map,
    tiles,
    markers = {},
    leafletLoading;
  // Esri 灰階底圖＋地名標籤：不需金鑰，本機開檔與 GitHub Pages 都能載入
  const esri = (name) =>
    `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${name}/MapServer/tile/{z}/{y}/{x}`;
  const tileUrl = (part = "Base") => esri(`World_${isDark() ? "Dark" : "Light"}_Gray_${part}`);
  let labels;
  const loadLeaflet = () =>
    (leafletLoading ??= new Promise((ok, fail) => {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      document.head.append(css);
      const js = document.createElement("script");
      js.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
      js.onload = ok;
      js.onerror = fail;
      document.head.append(js);
    }));
  // 歸仁三家距離很近，標記稍微錯開才不會疊在一起（只影響顯示）
  const NUDGE = { jia: [30, 13], wanli: [-4, 13], heilun: [13, 32] };
  const highlight = (loc) =>
    document.querySelectorAll(".spot").forEach((el) => el.classList.toggle("hi", el.dataset.loc === loc));
  const initMap = () =>
    loadLeaflet()
      .then(() => {
        if (map) return map.invalidateSize();
        map = L.map("map", { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
        tiles = L.tileLayer(tileUrl(), {
          maxZoom: 16,
          attribution: "Tiles &copy; Esri — Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
        }).addTo(map);
        labels = L.tileLayer(tileUrl("Reference"), { maxZoom: 16 }).addTo(map);
        Object.entries(pinNo).forEach(([loc, no]) => {
          const L0 = LOCS[loc];
          const icon = L.divIcon({
            className: "",
            html: `<span class="mk${loc === "museum" ? " home" : ""}">${no}</span>`,
            iconSize: [26, 26],
            iconAnchor: NUDGE[loc] || [13, 13],
          });
          const sub = loc === "museum" ? "出發點" : `開車約 ${L0.min} 分・${L0.km.toFixed(1)} km`;
          markers[loc] = L.marker(L0.ll, { icon, title: L0.name })
            .addTo(map)
            .bindPopup(`<b>${esc(L0.name)}</b><br>${sub}${L0.approx ? "（位置約略）" : ""}`)
            .on("click", () => {
              highlight(loc);
              document.querySelector(`.spot[data-loc="${loc}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
            });
        });
        map.fitBounds(
          Object.keys(pinNo).map((l) => LOCS[l].ll),
          { padding: [24, 24] },
        );
      })
      .catch(() => {
        $("map").classList.add("off");
        $("map").textContent = "地圖載入失敗，請確認網路連線。";
      });
  $("spots").addEventListener("click", (e) => {
    const card = e.target.closest(".spot");
    if (!card || !e.target.closest(".pin,[data-show]")) return;
    const loc = card.dataset.loc;
    highlight(loc);
    $("map").scrollIntoView({ behavior: "smooth", block: "start" });
    if (map && markers[loc]) {
      map.flyTo(LOCS[loc].ll, loc === "museum" ? 15 : 14, { duration: 0.6 });
      markers[loc].openPopup();
    }
  });

  /* ---------- 深色模式 ---------- */
  const root = document.documentElement,
    mq = matchMedia("(prefers-color-scheme: dark)"),
    themeBtn = $("theme");
  const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : mq.matches);
  const syncTheme = () => {
    const d = isDark();
    root.toggleAttribute("data-dark", d);
    themeBtn.setAttribute("aria-label", d ? "切換淺色模式" : "切換深色模式");
    themeBtn.setAttribute("aria-pressed", d);
    tiles?.setUrl(tileUrl());
    labels?.setUrl(tileUrl("Reference"));
  };
  themeBtn.addEventListener("click", () => {
    root.dataset.theme = isDark() ? "light" : "dark";
    ls.set("chimei-theme", root.dataset.theme);
    syncTheme();
  });
  mq.addEventListener("change", syncTheme);
  syncTheme();

  /* ---------- 分頁 ---------- */
  const pages = ["plan", "food", "tickets", "go", "list"];
  const show = () => {
    const h = location.hash.slice(1),
      p = pages.includes(h) ? h : "plan";
    pages.forEach((x) => $(x).classList.toggle("on", x === p));
    document
      .querySelectorAll(".tabbar a")
      .forEach((a) =>
        a.getAttribute("href") === "#" + p ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"),
      );
    if (p === "food") requestAnimationFrame(initMap);
  };
  const scrollToGuide = () => $("guide").scrollIntoView({ behavior: scrollBehavior() });
  addEventListener("hashchange", () => {
    show();
    scrollToGuide();
  });
  document.querySelector(".hero-actions").addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (link && link.hash === location.hash && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      scrollToGuide();
    }
  });
  show();

  /* ---------- 門票 ---------- */
  const n = { full: 2, disc: 0, kid: 0 };
  const calc = () => {
    const perm = $("perm").checked,
      vr = $("vr").checked,
      park = $("park").checked;
    let s = n.full * 580 + n.disc * 480;
    if (vr) s += (n.full + n.disc) * 680;
    else if (perm) s += n.full * 200 + n.disc * 150;
    if (park) s += 180;
    $("sum").textContent = "NT$" + s.toLocaleString("en-US");
    $("who").textContent = n.full + n.disc + n.kid + " 人";
  };
  document.querySelectorAll(".step").forEach((st) => {
    const key = st.dataset.k,
      [minus, , plus] = st.children,
      o = st.querySelector("output");
    const set = (v) => {
      n[key] = Math.min(20, Math.max(0, v));
      o.textContent = n[key];
      calc();
    };
    minus.addEventListener("click", () => set(n[key] - 1));
    plus.addEventListener("click", () => set(n[key] + 1));
  });
  ["perm", "vr", "park"].forEach((id) => $(id).addEventListener("change", calc));
  calc();

  /* ---------- 清單 ---------- */
  const done = ls.get("chimei-chk-1217", {}) || {};
  const ul = $("chk");
  ul.innerHTML = CHECKLIST.map(
    (t, i) =>
      `<li><label><input type="checkbox" id="c${i}" ${done["c" + i] ? "checked" : ""}><span>${esc(t)}</span></label></li>`,
  ).join("");
  ul.addEventListener("change", (e) => {
    done[e.target.id] = e.target.checked;
    ls.set("chimei-chk-1217", done);
  });
}
