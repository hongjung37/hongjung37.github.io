import { photos, songs } from "./data.js";

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const N = photos.length;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mixv = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/* ---------- 테마 ---------- */
const themeBtn = $("theme");
const syncTheme = () => themeBtn.setAttribute("aria-pressed", root.classList.contains("dark"));
themeBtn.addEventListener("click", () => {
  const dark = root.classList.toggle("dark");
  try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch {}
  syncTheme();
});
syncTheme();

/* ---------- 카드 ---------- */
const stage = $("stage"), world = $("world");
const [areaEl, lineEl] = $("curve").children;
const photoRise = photos.map((p) => 0.3 + (p.score - 8.7) * 1.6);
const songRise = songs.map((s) => (s.energy - 8) / 86);

const peak = Math.max(...songs.map((s) => s.energy));

const cards = photos.map((p, i) => {
  const s = songs[i];
  const el = document.createElement("button");
  el.type = "button";
  el.className = "card";
  const front = document.createElement("span");
  front.className = "face";
  const img = new Image();
  img.src = `assets/photos/${p.id}.webp`;
  img.alt = "";
  img.draggable = false;
  front.append(img);
  const back = document.createElement("span");
  back.className = "face song";
  back.lang = "ja";
  // 잔잔한 곡은 옅게, 센 곡은 짙게. 가장 센 곡은 앱처럼 붉게 표시한다.
  back.style.setProperty("--e", `${Math.round(clamp((s.energy - 10) / 80, 0, 1) * 100)}%`);
  if (s.energy === peak) back.classList.add("peak");
  const b = document.createElement("b"), a = document.createElement("span");
  b.textContent = s.title;
  a.textContent = s.artist;
  back.append(b, a);
  el.append(front, back);
  world.append(el);
  return { el, front, back, img, w: 0, h: 0, blur: -1 };
});

/* ---------- 상태 ---------- */
let mode = "photo";
let target = 5;                      // 초점을 맞출 카드
let focus = calm.matches ? 5 : 10;    // 지금 초점이 있는 자리 (소수)
let flip = 0;                        // 0 사진, 1 노래
let lean = 0, leanTo = 0;            // 포인터에 따라 시점이 조금 움직인다
let W = 0, H = 0, unit = 1, last = 0, raf = 0;
const P = 1100;

function layout() {
  W = stage.clientWidth;
  H = stage.clientHeight;
  unit = Math.min(H / 560, W / 620);
  world.style.perspective = `${P}px`;
  world.style.perspectiveOrigin = `50% ${H * 0.42}px`;
  cards.forEach((c, i) => {
    const p = photos[i];
    // 가로 사진과 세로 사진의 넓이를 비슷하게 맞춘다.
    const size = Math.sqrt(54000 / (p.w * p.h)) * unit;
    c.w = p.w * size;
    c.h = p.h * size;
    const j = 200 * unit;
    c.el.style.width = `${c.w}px`;
    c.el.style.height = `${c.h}px`;
    c.front.style.cssText = `width:${c.w}px;height:${c.h}px;margin-left:${-c.w / 2}px`;
    Object.assign(c.back.style, { width: `${j}px`, height: `${j}px`, marginLeft: `${-j / 2}px`, transform: "rotateY(180deg)" });
    c.back.children[0].style.fontSize = `${(songs[i].title.length > 9 ? 16.5 : 25) * unit}px`;
    c.back.children[1].style.fontSize = `${14 * unit}px`;
  });
  wake();
}

/** 초점에서 먼 카드부터 뒤집히지 않도록 가운데에서 바깥으로 번진다. */
const flipAt = (i) => {
  const delay = clamp(Math.abs(i - focus) * 0.07, 0, 0.5);
  return ease(clamp((flip - delay) / 0.5, 0, 1));
};
const riseAt = (i) => mixv(photoRise[i], songRise[i], flipAt(i));

/** 이웃한 두 점 사이를 넘치지 않게 잇는다 (AniTune의 곡선과 같은 단조 보간). */
function curveAt(rises, u) {
  const i = clamp(Math.floor(u), 0, N - 2), t = u - i;
  const d = (k) => rises[k + 1] - rises[k];
  const tangent = (k) => {
    if (k === 0) return d(0);
    if (k === N - 1) return d(N - 2);
    const a = d(k - 1), b = d(k);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * rises[i] + (t3 - 2 * t2 + t) * tangent(i)
    + (3 * t2 - 2 * t3) * rises[i + 1] + (t3 - t2) * tangent(i + 1);
}

function place(u, rise) {
  const d = u - focus, far = Math.sqrt(d * d + 0.12) - 0.346;
  const z = -far * 175;
  const x = d * 232 * unit + lean * (z + 160) * 0.16;
  const floor = H - 34 * unit;
  return { x, y: floor - rise * 235 * unit, z, floor, d };
}

function project(x, y, z) {
  const s = P / (P - z), oy = H * 0.42;
  return [(W / 2 + x * s).toFixed(1), (oy + (y - oy) * s).toFixed(1)];
}

function draw() {
  const rises = cards.map((_, i) => riseAt(i));
  cards.forEach((c, i) => {
    const p = place(i, rises[i]);
    const turn = clamp(-p.d * 13, -34, 34) + lean * 5 + flipAt(i) * 180;
    c.el.style.transform =
      `translate3d(${W / 2 + p.x - c.w / 2}px,${p.y - c.h}px,${p.z}px) rotateY(${turn}deg)`;
    // 렌즈처럼 초점에서 멀수록 흐려진다. 반 픽셀 단위로만 바꿔 다시 그리는 일을 줄인다.
    const blur = Math.round(clamp((Math.abs(p.d) - 0.35) * 1.1, 0, 4) * 2) / 2;
    if (blur !== c.blur) {
      c.blur = blur;
      c.img.style.filter = blur ? `blur(${blur}px)` : "";
      for (const line of c.back.children) line.style.filter = blur ? `blur(${blur * 0.6}px)` : "";
    }
  });
  const top = [], bottom = [];
  for (let u = -0.75; u <= N - 0.25; u += 0.125) {
    const p = place(u, curveAt(rises, clamp(u, 0, N - 1)));
    top.push(project(p.x, p.y, p.z).join(" "));
    bottom.push(project(p.x, p.floor, p.z).join(" "));
  }
  lineEl.setAttribute("d", `M${top.join("L")}`);
  areaEl.setAttribute("d", `M${top.join("L")}L${bottom.reverse().join("L")}Z`);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  const goal = mode === "song" ? 1 : 0;
  if (calm.matches) {
    focus = target; flip = goal; lean = 0;
  } else {
    focus += (target - focus) * (1 - Math.exp(-dt * 5.5));
    lean += (leanTo - lean) * (1 - Math.exp(-dt * 5));
    flip += clamp(goal - flip, -dt / 1.1, dt / 1.1);
  }
  draw();
  const settled = Math.abs(target - focus) < 0.001 && Math.abs(leanTo - lean) < 0.002 && flip === goal;
  raf = settled ? 0 : requestAnimationFrame(frame);
}
function wake() {
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
}

/* ---------- 설명 ---------- */
let shown = -1;
function describe(force) {
  const i = clamp(Math.round(target), 0, N - 1);
  if (i === shown && !force) return;
  shown = i;
  const p = photos[i], s = songs[i], song = mode === "song";
  $("cap-value").textContent = song ? s.energy : p.score.toFixed(1);
  $("cap-unit").textContent = song ? "추정 에너지, 100점 만점" : "AI 점수, 10점 만점";
  const title = $("cap-title");
  title.textContent = song ? s.title : p.title;
  title.lang = song ? "ja" : "ko";
  $("cap-text").textContent = song
    ? `${s.work}, ${s.vibe}. ${s.text}`
    : p.text;
  $("prev").disabled = i === 0;
  $("next").disabled = i === N - 1;
  cards.forEach((c, k) => {
    c.el.tabIndex = k === i ? 0 : -1;
    c.el.setAttribute("aria-current", k === i);
    c.el.setAttribute("aria-label", song
      ? `${songs[k].title}, 에너지 ${songs[k].energy}`
      : `${photos[k].title}, AI 점수 ${photos[k].score}`);
  });
}
function go(i, keepFocus) {
  target = clamp(i, 0, N - 1);
  describe();
  if (keepFocus) cards[target].el.focus({ preventScroll: true });
  wake();
}
function setMode(next) {
  mode = next;
  document.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === mode));
  $("mode-note").textContent = mode === "song"
    ? "AniTune이 추정한 곡의 에너지만큼 높이 섭니다. 앱에 내장된 데모 곡으로 구성했습니다."
    : "피규어 포토 그레이더의 점수가 높을수록 높이 섭니다. 점수 차이는 키워서 보여 줍니다.";
  describe(true);
  wake();
}

/* ---------- 조작 ---------- */
document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$("prev").addEventListener("click", () => go(Math.round(target) - 1));
$("next").addEventListener("click", () => go(Math.round(target) + 1));
stage.addEventListener("keydown", (e) => {
  const at = Math.round(target);
  const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: N - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  go(to, true);
});

let grab = null, moved = false;
stage.addEventListener("pointerdown", (e) => {
  if (e.button) return;
  grab = { id: e.pointerId, x: e.clientX, at: target };
  moved = false;
});
addEventListener("pointermove", (e) => {
  if (grab && e.pointerId === grab.id) {
    const dx = e.clientX - grab.x;
    if (Math.abs(dx) > 6) { moved = true; stage.classList.add("drag"); }
    if (moved) { target = clamp(grab.at - dx / (190 * unit), 0, N - 1); describe(); wake(); }
  } else if (e.pointerType === "mouse" && !calm.matches) {
    const r = stage.getBoundingClientRect();
    if (e.clientY > r.top && e.clientY < r.bottom) { leanTo = clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1); wake(); }
  }
});
const release = (e) => {
  if (!grab || e.pointerId !== grab.id) return;
  grab = null;
  stage.classList.remove("drag");
  if (moved) go(Math.round(target));
};
addEventListener("pointerup", release);
addEventListener("pointercancel", release);
cards.forEach((c, i) => c.el.addEventListener("click", () => { if (!moved) go(i); }));

new ResizeObserver(layout).observe(stage);
setMode("photo");
layout();
