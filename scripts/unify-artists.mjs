// 같은 출연진의 공연은 세부 장르를 하나로 맞추는 후처리 (LLM 호출 없음)
// 예: 이무진 공연 3개가 [인디·밴드+포크] / [포크+발라드] / [인디·밴드+포크] 로 엇갈리면 다수결로 통일
// 실행: npm run unify            (data/performances.json 갱신)
//       npm run unify -- --dry   (바꿀 내용만 출력)

import { readFileSync, writeFileSync } from "node:fs";

const DATA = "data/performances.json";
const dry = process.argv.includes("--dry");
const data = JSON.parse(readFileSync(DATA, "utf8"));

// 출연진이 1~3명인 공연만 묶는다 (출연진이 많은 합동 공연은 가수가 같아도 성격이 다를 수 있어 제외)
const keyOf = (p) => (p.cast?.length >= 1 && p.cast.length <= 3 ? [...p.cast].sort().join("|") : null);
const groups = new Map();
for (const p of data.performances) {
  const k = keyOf(p);
  if (!k) continue;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(p);
}

let changedShows = 0;
let changedGroups = 0;
for (const [key, shows] of groups) {
  if (shows.length < 2) continue;
  const sets = new Set(shows.map((p) => [...p.subGenres].sort().join(",")));
  if (sets.size === 1) continue; // 이미 같음

  // 다수결: 확신 높음은 1표, 낮음은 0.5표. 전체 표의 절반 이상을 받은 장르를 많은 순으로 최대 2개
  const weight = (p) => (p.subGenreConfidence === "low" ? 0.5 : 1);
  const total = shows.reduce((s, p) => s + weight(p), 0);
  const votes = new Map();
  for (const p of shows) for (const g of p.subGenres) votes.set(g, (votes.get(g) ?? 0) + weight(p));
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  let unified = ranked.filter(([, v]) => v >= total / 2).slice(0, 2).map(([g]) => g);
  if (unified.length === 0) unified = [ranked[0][0]];
  const confidence = shows.some((p) => p.subGenreConfidence !== "low") ? "high" : "low";

  const before = shows.map((p) => p.subGenres.join("+")).join(" / ");
  let n = 0;
  for (const p of shows) {
    if ([...p.subGenres].sort().join() === [...unified].sort().join() && p.subGenreConfidence === confidence) continue;
    if (!dry) {
      p.subGenresBeforeUnify ??= p.subGenres;
      p.subGenres = unified;
      p.subGenreConfidence = confidence;
      p.subGenreSource = "artist";
    }
    n++;
  }
  if (n) {
    changedGroups++;
    changedShows += n;
    console.log(`${key}: ${before}  →  ${unified.join("+")} (${n}건)`);
  }
}

if (!dry) writeFileSync(DATA, JSON.stringify(data, null, 2));
console.log(`\n${dry ? "[미리보기] " : ""}출연진 ${changedGroups}팀, 공연 ${changedShows}건의 장르를 통일했습니다.`);
