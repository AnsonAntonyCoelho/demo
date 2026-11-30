const login = document.body;
const scene = document.querySelector(".desert-scene");
const clock = document.querySelector("#skyTime");
const timeZone = "Asia/Kolkata";
const minuteFormat = new Intl.DateTimeFormat(undefined, {
  timeZone, hour: "numeric", minute: "2-digit"
});
const themeTimeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});
const cycleMs = 29.530588853 * 86400000;
const referenceMoon = Date.UTC(2000, 0, 6, 18, 14);

function updateSky() {
  const now = new Date();
  const [hours, mins] = themeTimeFormat.format(now).split(":");
  const minutes = Number(hours) * 60 + Number(mins);
  const night = minutes < 300 || minutes >= 1140;
  const phase = night ? "night" : minutes < 420 ? "dawn" : minutes < 1020 ? "day" : "dusk";
  const daylight = Math.min(1, Math.max(0, (minutes - 300) / 840));
  const lunarPhase = (((now.getTime() - referenceMoon) / cycleMs) % 1 + 1) % 1;
  const phaseWidth = Math.cos(lunarPhase * 2 * Math.PI);
  login.dataset.sky = phase;
  scene.style.setProperty("--sun-x", (10 + daylight * 72) + "%");
  scene.style.setProperty("--sun-y", (40 - Math.sin(daylight * Math.PI) * 28) + "%");
  scene.dataset.waning = String(lunarPhase > .5);
  scene.dataset.moonShadow = String(phaseWidth > 0);
  scene.style.setProperty("--phase-width", Math.abs(phaseWidth) * 100 + "%");
  clock.textContent = minuteFormat.format(now);
  clock.dateTime = `${hours}:${mins}`;
}

const leafBed = document.querySelector(".login-leaves");
const colors = ["#bd5d3b", "#e7a259", "#c18349", "#a74431", "#d08a45"];
for (let i = 0; i < 100; i++ ) {
  const leaf = document.createElement("span");
  const duration = 14 + i % 7;
  leaf.style.setProperty("--leaf-x", (i * 37 + 3) % 100 + "%");
  leaf.style.setProperty("--leaf-size", (9 + i % 11) + "px");
  leaf.style.setProperty("--leaf-drift", (i % 2 ? -1 : 1) * (30 + (i * 19) % 62) + "px");
  leaf.style.setProperty("--leaf-time", duration + "s");
  leaf.style.setProperty("--leaf-delay", -(i * 2.37 % duration) + "s");
  leaf.style.setProperty("--leaf-color", colors[i % colors.length]);
  leafBed.append(leaf);
}

updateSky();
setInterval(updateSky, 15000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) updateSky();
});
