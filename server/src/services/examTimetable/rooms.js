import { dateKey } from './examWindow.js';

// Exam rooms (Sprint 3 final exam schedule). PURE: no database. Owner: Omar Elhousseiny.

const toId = (value) => String(value?._id ?? value);

/** The seats one period has: the rooms' total capacity when rooms are set, else seatsPerPeriod (null = no limit). */
export function seatsOf(settings = {}) {
  const rooms = settings.rooms ?? [];
  if (rooms.length) return rooms.reduce((sum, room) => sum + Number(room.capacity ?? 0), 0);
  return settings.seatsPerPeriod ?? null;
}

/**
 * Gives every exam its rooms, period by period. Biggest exam first; an exam takes the smallest free room that holds
 * it, else the biggest free rooms until it is seated. Students left without a seat are counted in `unseated`.
 * @param {object[]} exams  stored exams ({ offering, date, period, studentCount, ... })
 * @param {{ name: string, capacity: number }[]} rooms
 * @returns {object[]} the same exams (same order) with `rooms: [{ name, seats }]` and `unseated`
 */
export function assignRooms(exams, rooms = []) {
  if (!rooms.length) return exams.map((exam) => ({ ...exam, rooms: [], unseated: 0 }));
  const groups = new Map();
  for (const exam of exams) {
    const key = `${dateKey(exam.date)}|${exam.period}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(exam);
  }

  const result = new Map();
  for (const group of groups.values()) {
    const free = rooms.map((room) => ({ name: room.name, capacity: Number(room.capacity) }));
    const ordered = [...group].sort(
      (a, b) => b.studentCount - a.studentCount || String(a.courseCode).localeCompare(String(b.courseCode)),
    );
    for (const exam of ordered) {
      let left = exam.studentCount;
      const taken = [];
      while (left > 0 && free.length) {
        free.sort((a, b) => a.capacity - b.capacity || a.name.localeCompare(b.name));
        let index = free.findIndex((room) => room.capacity >= left);
        if (index < 0) index = free.length - 1; // none holds the rest: take the biggest
        const [room] = free.splice(index, 1);
        const seats = Math.min(room.capacity, left);
        taken.push({ name: room.name, seats });
        left -= seats;
      }
      result.set(toId(exam._id ?? exam.offering), { rooms: taken, unseated: left });
    }
  }
  return exams.map((exam) => ({ ...exam, ...result.get(toId(exam._id ?? exam.offering)) }));
}

/** "H12 (40), H13 (20)" */
export const roomsLabel = (rooms = []) => rooms.map((room) => `${room.name} (${room.seats})`).join(', ');
