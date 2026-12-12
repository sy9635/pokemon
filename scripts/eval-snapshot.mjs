// 현재 분류 결과로 정확도를 계산해 data/eval-result-<이름>.json 에 저장하고, 이전 결과와 비교한다.
// 실행: npm run eval:snapshot -- v2 "이미지 재분류 후"
// (앱 서버가 켜져 있어야 함: /api/eval?result=1 사용)

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const [name, ...desc] = process.argv.slice(2);
if (!name) {
  console.error('사용법: npm run eval:snapshot -- v2 "설명"');
  process.exit(1);
}
const BASE = process.env.APP_URL || "http://localhost:8081";
const res = await fetch(`${BASE}/api/eval?result=1`);
if (!res.ok) {
  console.error(`앱 서버에서 결과를 받지 못했습니다 (${res.status}). npm run web 으로 서버를 켜 주세요.`);
  process.exit(1);
}
const { items, result } = await res.json();
const llm = Object.fromEntries(items.map((it) => [it.id, { genres: it.llm, confidence: it.confidence }]));
writeFileSync(
  `data/eval-result-${name}.json`,
  JSON.stringify({ version: `${name} (${desc.join(" ")})`, at: new Date().toISOString(), result, llm }, null, 2),
);

// 저장된 모든 버전을 표로 비교
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%`.padStart(4) : "  - ");
const files = readdirSync("data").filter((f) => /^eval-result-.+\.json$/.test(f)).sort();
console.log("버전".padEnd(28), "건수  겹침  첫장르 완전 | 확신높음(건수,겹침) 확신낮음(건수,겹침)");
for (const f of files) {
  const r = JSON.parse(readFileSync(`data/${f}`, "utf8"));
  const t = r.result.total;
  const h = r.result.high;
  const l = r.result.low;
  console.log(
    r.version.slice(0, 28).padEnd(28),
    String(t.n).padStart(4),
    pct(t.overlap, t.n),
    pct(t.first, t.n),
    pct(t.exact, t.n),
    "|",
    String(h.n).padStart(3),
    pct(h.overlap, h.n),
    "     ",
    String(l.n).padStart(3),
    pct(l.overlap, l.n),
  );
}

// 직전 버전과 비교해 맞고 틀린 게 바뀐 공연
const prev = files.filter((f) => f !== `eval-result-${name}.json`).pop();
if (prev && existsSync(`data/${prev}`)) {
  const before = JSON.parse(readFileSync(`data/${prev}`, "utf8")).llm;
  const labels = JSON.parse(readFileSync("data/eval-labels.json", "utf8"));
  const hit = (genres, id) => {
    const l = labels[id];
    if (!l || l.unsure || !l.genres.length) return null;
    return genres.some((g) => l.genres.includes(g));
  };
  console.log(`\n${prev} → ${name} 에서 결과가 바뀐 공연:`);
  for (const it of items) {
    const a = hit(before[it.id]?.genres ?? [], it.id);
    const b = hit(it.llm, it.id);
    if (a === null || a === b) continue;
    console.log(`  ${b ? "✅ 맞게 됨" : "❌ 틀리게 됨"}  ${it.title.slice(0, 32)} | 정답 ${labels[it.id].genres.join(",")} | ${before[it.id].genres.join(",")} → ${it.llm.join(",")}`);
  }
}
