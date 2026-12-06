import { EXAM_PENALTIES } from '../../config/examSchedule.js';

// Final exam timetabling solver (Sprint 3). PURE: no database, no clock, no Math.random. The same input and seed always
// give the same output. Owner: Omar Elhousseiny.
//
// Input
//   exams:      [{ id, size, locked?: { day, period } }]   id is a string; size = students sitting it; a locked exam is
//               placed at that slot (day = the slot's dayIndex) and never moved.
//   enrolments: [[examId, ...], ...]                        one list per student (repeats and unknown ids are ignored)
//   slots:      [{ dayIndex, period }]                      dayIndex is a CALENDAR day number (0 = first day of the
//               window), so a skipped Friday still counts as a day between Thursday and Saturday.
//   seatsPerPeriod: positive integer, or null for unlimited
//   seed:       any integer
//
// Cost (counted for every pair of exams of every student): same slot 10000 (a clash), same day 16, 1 day apart 4,
// 2 days apart 1, further 0; plus 1000 per seat over seatsPerPeriod in a slot (EXAM_PENALTIES).
//
// Phase 1: DSatur-style greedy. Phase 2: late-acceptance hill climbing over three moves (move one exam, swap two exams,
// swap the contents of two slots). The best timetable seen is returned. With too few slots the result has clashes
// (never an error): the caller reports it as not feasible.

const P = EXAM_PENALTIES;

// Seeded PRNG (mulberry32): returns a function giving floats in [0, 1).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// How two exams of one student relate: 'clash' | 'sameDay' | 'backToBack' | 'twoDaysApart' | null (far enough apart).
export function pairKind(a, b) {
  const gap = Math.abs(a.dayIndex - b.dayIndex);
  if (gap === 0) return a.period === b.period ? 'clash' : 'sameDay';
  if (gap === 1) return 'backToBack';
  if (gap === 2) return 'twoDaysApart';
  return null;
}

const KIND_COST = { clash: P.clash, sameDay: P.sameDay, backToBack: P.backToBack, twoDaysApart: P.twoDaysApart };
export const pairCost = (a, b) => KIND_COST[pairKind(a, b)] ?? 0;

const overflowOf = (load, capacity) => (capacity == null ? 0 : Math.max(0, load - capacity));

// Each student's distinct known exam ids.
function cleanEnrolments(enrolments, known) {
  return (enrolments ?? []).map((list) => [...new Set((list ?? []).map(String))].filter((id) => known.has(id)));
}

/**
 * Scores a finished assignment, counting every student's pairs.
 * @param {{ exams: {id:string,size:number}[], enrolments: string[][], assignment: Record<string,{dayIndex:number,period:number}>,
 *   seatsPerPeriod?: number|null }} input  exams missing from `assignment` are left out
 * @returns {{ clashes, sameDay, backToBack, twoDaysApart, seatOverflow, score,
 *   studentsAffected: { clashes, sameDay, backToBack, twoDaysApart } }}
 */
export function evaluate({ exams = [], enrolments = [], assignment = {}, seatsPerPeriod = null }) {
  const counts = { clash: 0, sameDay: 0, backToBack: 0, twoDaysApart: 0 };
  const affected = { clash: 0, sameDay: 0, backToBack: 0, twoDaysApart: 0 };
  const placed = new Set(Object.keys(assignment).filter((id) => assignment[id]));

  for (const list of cleanEnrolments(enrolments, placed)) {
    const seen = new Set();
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const kind = pairKind(assignment[list[i]], assignment[list[j]]);
        if (!kind) continue;
        counts[kind] += 1;
        seen.add(kind);
      }
    }
    for (const kind of seen) affected[kind] += 1;
  }

  const loads = new Map();
  for (const exam of exams) {
    const slot = assignment[String(exam.id)];
    if (!slot) continue;
    const key = `${slot.dayIndex}:${slot.period}`;
    loads.set(key, (loads.get(key) ?? 0) + (Number(exam.size) || 0));
  }
  let seatOverflow = 0;
  for (const load of loads.values()) seatOverflow += overflowOf(load, seatsPerPeriod);

  const score =
    counts.clash * P.clash +
    counts.sameDay * P.sameDay +
    counts.backToBack * P.backToBack +
    counts.twoDaysApart * P.twoDaysApart +
    seatOverflow * P.seatOverflowPerSeat;

  return {
    clashes: counts.clash,
    sameDay: counts.sameDay,
    backToBack: counts.backToBack,
    twoDaysApart: counts.twoDaysApart,
    seatOverflow,
    score,
    studentsAffected: {
      clashes: affected.clash,
      sameDay: affected.sameDay,
      backToBack: affected.backToBack,
      twoDaysApart: affected.twoDaysApart,
    },
  };
}

// Conflict graph: w(a, b) = number of students taking both a and b, as flat neighbour arrays per exam index.
function buildGraph(ids, index, enrolments) {
  const maps = ids.map(() => new Map());
  for (const list of cleanEnrolments(enrolments, index)) {
    const idx = list.map((id) => index.get(id));
    for (let i = 0; i < idx.length; i += 1) {
      for (let j = i + 1; j < idx.length; j += 1) {
        const a = idx[i];
        const b = idx[j];
        maps[a].set(b, (maps[a].get(b) ?? 0) + 1);
        maps[b].set(a, (maps[b].get(a) ?? 0) + 1);
      }
    }
  }
  const nbr = maps.map((m) => Int32Array.from([...m.keys()].sort((x, y) => x - y)));
  const wt = maps.map((m, i) => Int32Array.from([...nbr[i]].map((j) => m.get(j))));
  return { nbr, wt };
}

// The number of improvement iterations: grows with the exam count, capped so a 200-exam term stays well under 2 s.
export const iterationBudget = (examCount) => Math.min(300000, Math.max(5000, examCount * 1500));
const HISTORY_LENGTH = 50;

/**
 * Builds a timetable.
 * @returns {{ assignment: Record<string,{dayIndex:number,period:number}>, metrics: ReturnType<typeof evaluate>, iterations: number }}
 * @throws {TypeError} when there are exams but no slots (the caller checks the window first)
 */
export function solve({ exams = [], enrolments = [], slots = [], seatsPerPeriod = null, seed = 1, iterations } = {}) {
  const list = exams.map((e) => ({ ...e, id: String(e.id), size: Math.max(0, Number(e.size) || 0) }));
  const n = list.length;
  if (n === 0) return { assignment: {}, metrics: evaluate({ exams: [], enrolments: [], assignment: {} }), iterations: 0 };
  if (!slots.length) throw new TypeError('At least one exam slot is needed');

  // Slots in time order, so "earliest" is the lowest index.
  const slotList = [...slots]
    .map((s) => ({ dayIndex: Number(s.dayIndex), period: Number(s.period) }))
    .sort((a, b) => a.dayIndex - b.dayIndex || a.period - b.period);
  const S = slotList.length;
  const slotIndexOf = new Map(slotList.map((s, i) => [`${s.dayIndex}:${s.period}`, i]));
  const C = new Float64Array(S * S);
  for (let s = 0; s < S; s += 1) for (let t = 0; t < S; t += 1) C[s * S + t] = pairCost(slotList[s], slotList[t]);

  const ids = list.map((e) => e.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const size = list.map((e) => e.size);
  const { nbr, wt } = buildGraph(ids, index, enrolments);
  const degree = wt.map((w) => w.reduce((sum, x) => sum + x, 0));
  const capacity = seatsPerPeriod == null ? null : Number(seatsPerPeriod);
  const SEAT = P.seatOverflowPerSeat;

  const slotOf = new Int32Array(n).fill(-1);
  const load = new Float64Array(S);
  const locked = new Uint8Array(n);
  const lockedInSlot = new Int32Array(S);

  const place = (e, t) => {
    slotOf[e] = t;
    load[t] += size[e];
  };
  const seatDelta = (e, from, to) => {
    if (capacity == null) return 0;
    let d = overflowOf(load[to] + size[e], capacity) - overflowOf(load[to], capacity);
    if (from >= 0) d += overflowOf(load[from] - size[e], capacity) - overflowOf(load[from], capacity);
    return d * SEAT;
  };
  // Cost change of moving placed-or-unplaced exam e to slot t (neighbours not placed yet are ignored).
  const moveDelta = (e, t) => {
    const s = slotOf[e];
    if (s === t) return 0;
    let d = 0;
    const ns = nbr[e];
    const ws = wt[e];
    for (let k = 0; k < ns.length; k += 1) {
      const sn = slotOf[ns[k]];
      if (sn < 0) continue;
      d += ws[k] * (C[t * S + sn] - (s >= 0 ? C[s * S + sn] : 0));
    }
    return d + seatDelta(e, s, t);
  };
  const move = (e, t) => {
    load[slotOf[e]] -= size[e];
    place(e, t);
  };

  // Phase 1a: locked exams first, at their slot.
  list.forEach((exam, e) => {
    if (!exam.locked) return;
    const t = slotIndexOf.get(`${Number(exam.locked.day)}:${Number(exam.locked.period)}`);
    if (t === undefined) return; // not a slot of this window: treated as unlocked
    locked[e] = 1;
    lockedInSlot[t] += 1;
    place(e, t);
  });

  // Phase 1b: DSatur. Saturation = distinct slots used by placed neighbours.
  const saturation = ids.map(() => new Set());
  for (let e = 0; e < n; e += 1) {
    if (slotOf[e] < 0) continue;
    for (const nb of nbr[e]) saturation[nb].add(slotOf[e]);
  }
  for (;;) {
    let pick = -1;
    for (let e = 0; e < n; e += 1) {
      if (slotOf[e] >= 0) continue;
      if (pick < 0) {
        pick = e;
        continue;
      }
      const a = saturation[e].size - saturation[pick].size;
      const b = degree[e] - degree[pick];
      const c = size[e] - size[pick];
      if (a > 0 || (a === 0 && (b > 0 || (b === 0 && (c > 0 || (c === 0 && ids[e] < ids[pick])))))) pick = e;
    }
    if (pick < 0) break;
    let best = 0;
    let bestCost = Infinity;
    for (let t = 0; t < S; t += 1) {
      const cost = moveDelta(pick, t);
      if (cost < bestCost) {
        bestCost = cost;
        best = t;
      }
    }
    place(pick, best);
    for (const nb of nbr[pick]) saturation[nb].add(best);
  }

  // Full cost of the current state.
  const totalCost = () => {
    let cost = 0;
    for (let e = 0; e < n; e += 1) {
      const ns = nbr[e];
      for (let k = 0; k < ns.length; k += 1) if (ns[k] > e) cost += wt[e][k] * C[slotOf[e] * S + slotOf[ns[k]]];
    }
    for (let t = 0; t < S; t += 1) cost += overflowOf(load[t], capacity) * SEAT;
    return cost;
  };

  // Phase 2: late-acceptance hill climbing.
  const movable = [];
  for (let e = 0; e < n; e += 1) if (!locked[e]) movable.push(e);
  let current = totalCost();
  let bestCost = current;
  let bestSlots = slotOf.slice();
  const budget = iterations ?? iterationBudget(n);
  let done = 0;

  if (movable.length > 0 && S > 1 && current > 0) {
    const random = mulberry32(seed);
    const randInt = (k) => Math.floor(random() * k);
    const history = new Float64Array(HISTORY_LENGTH).fill(current);
    const applied = []; // [exam, fromSlot] of the moves of this iteration, to undo them

    const doMove = (e, t) => {
      const d = moveDelta(e, t);
      applied.push([e, slotOf[e]]);
      move(e, t);
      return d;
    };

    for (; done < budget; done += 1) {
      applied.length = 0;
      let delta = 0;
      const r = random();
      if (r < 0.5 || movable.length < 2) {
        const e = movable[randInt(movable.length)];
        let t = randInt(S - 1);
        if (t >= slotOf[e]) t += 1;
        delta = doMove(e, t);
      } else if (r < 0.8) {
        const a = movable[randInt(movable.length)];
        const b = movable[randInt(movable.length)];
        const sa = slotOf[a];
        const sb = slotOf[b];
        if (sa === sb) continue;
        delta = doMove(a, sb);
        delta += doMove(b, sa);
      } else {
        const s = randInt(S);
        let t = randInt(S - 1);
        if (t >= s) t += 1;
        if (lockedInSlot[s] || lockedInSlot[t]) continue;
        const inS = [];
        const inT = [];
        for (let e = 0; e < n; e += 1) {
          if (slotOf[e] === s) inS.push(e);
          else if (slotOf[e] === t) inT.push(e);
        }
        if (!inS.length && !inT.length) continue;
        for (const e of inS) delta += doMove(e, t);
        for (const e of inT) delta += doMove(e, s);
      }

      const candidate = current + delta;
      const v = done % HISTORY_LENGTH;
      if (candidate <= current || candidate <= history[v]) {
        current = candidate;
      } else {
        for (let k = applied.length - 1; k >= 0; k -= 1) move(applied[k][0], applied[k][1]);
      }
      history[v] = current;
      if (current < bestCost) {
        bestCost = current;
        bestSlots = slotOf.slice();
        if (bestCost === 0) {
          done += 1;
          break;
        }
      }
    }
  }

  const assignment = {};
  for (let e = 0; e < n; e += 1) assignment[ids[e]] = { ...slotList[bestSlots[e]] };
  const metrics = evaluate({ exams: list, enrolments, assignment, seatsPerPeriod: capacity });
  return { assignment, metrics, iterations: done };
}
