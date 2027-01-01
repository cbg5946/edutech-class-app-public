// 분석·살펴볼 학생 화면이 같이 쓰는 불러오기: 회차 전부 + 응답 + 관계 통계. STAGE12.md.
import { listRounds, loadResponses, loadFollows, getSettings } from './data.js';
import { relationStats, flagsForRound } from './model.js';

/** 돌려줌: { rounds(오래된 순, peers/care/flags/stats 포함), roster Map sid→{number}, follows, settings } */
export async function loadModel(ctx) {
  const [list, settings, follows] = await Promise.all([listRounds(ctx), getSettings(ctx), loadFollows(ctx)]);
  let rosterRows = [];
  try { rosterRows = await ctx.roster(); } catch { /* 명단 없이도 회차 속 목록으로 표시 */ }
  const roster = new Map(rosterRows.map((s) => [s.sid, { number: s.number }]));
  const rounds = await Promise.all(list.map(async (r) => {
    const d = await loadResponses(ctx, r.id);
    const sids = (r.candidates || []).map((c) => c.sid).sort();
    for (const c of r.candidates || []) if (!roster.has(c.sid)) roster.set(c.sid, { number: c.number });
    return { ...r, sids, ...d, stats: relationStats([...d.peers.values()], sids) };
  }));
  return { rounds, roster, rosterRows, follows, settings };
}

export const flagsAt = (m, index) => flagsForRound({ rounds: m.rounds, index, sids: m.rounds[index].sids, settings: m.settings });
