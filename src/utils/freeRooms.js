/**
 * Free room finder — pure helpers (no React, no network).
 *
 * Rooms come from Zeus' /api/room (name, capacity, idRoomType, idLocation)
 * and /api/location (a tree: "kb" → "kb.voltaire", "kb.pasteur"…). When
 * those are not available, the campus and building are guessed from the
 * room name alone.
 *
 * - KB campus: "KB…" rooms and the "SM … - KB101" machine rooms are in the
 *   KB building (Voltaire); "301 (KB3)" is in Pasteur, "Paritalie - 4ème Ada"
 *   in Paritalie.
 * - Ivry campus: "(IVRY) D101" → building D. Zeus files it under
 *   kb.voltaire, but it is a separate campus.
 * - VJ campus: single-letter buildings ("A101" → building A, "C04" → C).
 * - The digits in front of a room number are the floor: "KB604" → 6th,
 *   "A01" → ground floor, "SM 14 - KB101" → 1st.
 */

export const ROOM_TYPES = {
  CLASSROOM: 1,
  LECTURE_HALL: 2,
  COMPUTER_ROOM: 3,
  OTHER: 5, // cafeteria, hall, courtyard, offices…
};

// Only rooms you can actually sit and work in
const BOOKABLE_TYPES = new Set([
  ROOM_TYPES.CLASSROOM,
  ROOM_TYPES.LECTURE_HALL,
  ROOM_TYPES.COMPUTER_ROOM,
]);

const CAMPUS_LABELS = {
  kb: "KB",
  villejuif: "VJ",
  ivry: "Ivry",
  defense: "La Défense",
};

// Campuses close enough to walk to
const CAMPUS_REGIONS = {
  kb: "paris",
  villejuif: "paris",
  ivry: "paris",
  defense: "paris",
};

// Listed first when the user's campus is unknown
const CAMPUS_ORDER = ["kb", "villejuif", "ivry", "defense"];

// Rooms that are not physical places you can walk into
const VIRTUAL_ROOM_PATTERN =
  /distanciel|en ligne|online|teams|zoom|visio|remote|à distance/i;

export function isVirtualRoom(name) {
  return VIRTUAL_ROOM_PATTERN.test(String(name || ""));
}

const capitalize = (value) =>
  value ? value.charAt(0).toUpperCase() + value.slice(1) : value;

export function campusLabel(campus) {
  if (!campus) return null;
  return CAMPUS_LABELS[campus] || capitalize(campus);
}

export function campusOrder(a, b) {
  const ia = CAMPUS_ORDER.indexOf(a);
  const ib = CAMPUS_ORDER.indexOf(b);
  if (ia !== ib) {
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  }
  return String(a || "~").localeCompare(String(b || "~"), "fr");
}

/** "604" → 6, "1204" → 12, "01" → 0 */
function floorFromNumber(digits) {
  if (!digits) return null;
  return digits.length >= 3
    ? parseInt(digits.slice(0, -2), 10)
    : parseInt(digits[0], 10);
}

const KB_ROOM = /\bKB(\d{3,4})\b/;
const IVRY_ROOM = /^\(IVRY\)\s*([A-Z])(\d{3})\b/i;
const VJ_ROOM = /^([A-Z])(\d{2,4})(?![\d.])/;
const VJ_BUILDING_IN_NAME = /\bb[âa]t(?:iment)?\.?\s*([A-Z])\b/i;

function inferCampus(name) {
  if (KB_ROOM.test(name) || /^(SM\b|Paritalie\b)/i.test(name)) {
    return "kb";
  }
  if (/\(KB\d\)/.test(name)) return "kb";
  if (VJ_ROOM.test(name) || VJ_BUILDING_IN_NAME.test(name)) return "villejuif";
  return null;
}

function parseKbRoom(name, locationPath) {
  if (locationPath === "kb.pasteur" || /\(KB3\)/.test(name)) {
    return {
      building: "Pasteur",
      floor: floorFromNumber(name.match(/^(\d{3})\b/)?.[1]),
    };
  }
  if (locationPath === "kb.paritalie" || /^Paritalie\b/i.test(name)) {
    const ordinal = name.match(/\b(\d+)\s*(?:er|ère|ème|e)\b/i);
    const floor = /\bRDC\b/i.test(name)
      ? 0
      : ordinal
        ? parseInt(ordinal[1], 10)
        : null;
    return { building: "Paritalie", floor };
  }
  return { building: "KB", floor: floorFromNumber(name.match(KB_ROOM)?.[1]) };
}

function parseVjRoom(name) {
  const room = name.match(VJ_ROOM);
  if (room) return { building: room[1], floor: floorFromNumber(room[2]) };

  const building = name.match(VJ_BUILDING_IN_NAME)?.[1]?.toUpperCase() || null;
  // "Salle machine 302" → 3rd floor, building unknown
  const floor = floorFromNumber(name.match(/\b(\d{3})\s*$/)?.[1]);
  return { building, floor };
}

/**
 * @param {string} name
 * @param {{ path: string, name: string }|null} location from /api/location
 * @returns {{ name: string, campus: string|null, building: string|null,
 *   floor: number|null }}
 */
export function parseRoomName(name, location = null) {
  // Keep the exact name: it is the key that matches the timetable rooms
  const exactName = String(name || "");
  const raw = exactName.trim();
  const path = location?.path || null;
  const result = { name: exactName, campus: null, building: null, floor: null };

  // Ivry comes first: Zeus files it under kb.voltaire
  if (/^\(IVRY\)/i.test(raw)) {
    const room = raw.match(IVRY_ROOM);
    return {
      ...result,
      campus: "ivry",
      building: room ? room[1].toUpperCase() : null,
      floor: room ? floorFromNumber(room[2]) : null,
    };
  }

  const campus = path ? path.split(".")[0] : inferCampus(raw);
  result.campus = campus;

  if (campus === "kb") return { ...result, ...parseKbRoom(raw, path) };
  if (campus === "villejuif") return { ...result, ...parseVjRoom(raw) };

  // Elsewhere: the sub-location is the building ("toulouse.bayard")
  if (path && path.includes(".")) {
    return { ...result, building: capitalize(location.name) };
  }
  return result;
}

/**
 * Turns /api/room + /api/location into room descriptors, keeping only the
 * visible rooms where you can work.
 */
export function buildRoomCatalog(apiRooms = [], apiLocations = []) {
  const locations = new Map(
    apiLocations.map((location) => [location.id, location]),
  );

  return apiRooms
    .filter(
      (room) =>
        room?.name &&
        room.isVisible !== false &&
        BOOKABLE_TYPES.has(room.idRoomType) &&
        !/^\d$/.test(room.name.trim()),
    )
    .map((room) => ({
      ...parseRoomName(room.name, locations.get(room.idLocation) || null),
      id: room.id,
      capacity: room.capacity || null,
      type: room.idRoomType,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true }));
}

const roomNamesOf = (event) =>
  (event?.rooms || []).map((room) => room?.name).filter(Boolean);

/**
 * Fallback catalog when /api/room is not reachable: every physical room seen
 * in a list of events.
 */
export function buildCatalogFromEvents(events = []) {
  const names = new Set();
  events.forEach((event) => {
    roomNamesOf(event).forEach((name) => {
      if (!isVirtualRoom(name)) names.add(name);
    });
  });
  return Array.from(names)
    .sort((a, b) => a.localeCompare(b, "fr", { numeric: true }))
    .map((name) => ({ ...parseRoomName(name), capacity: null, type: null }));
}

/**
 * Where is a room compared to the current one.
 * @returns {{ sameBuilding: boolean, sameCampus: boolean, nearby: boolean,
 *   floorDelta: number|null }}
 */
export function describeRoomDistance(room, reference) {
  const sameCampus =
    !!reference?.campus && !!room.campus && room.campus === reference.campus;
  const sameBuilding =
    sameCampus &&
    !!reference.building &&
    !!room.building &&
    room.building === reference.building;
  const region = reference?.campus
    ? CAMPUS_REGIONS[reference.campus] || reference.campus
    : null;
  const nearby =
    sameCampus ||
    (!!region && (CAMPUS_REGIONS[room.campus] || room.campus) === region);
  const floorDelta =
    sameBuilding && room.floor != null && reference.floor != null
      ? room.floor - reference.floor
      : null;
  return { sameBuilding, sameCampus, nearby, floorDelta };
}

/**
 * Rooms that are free at `now`, ranked: same building first (closest floor
 * first), then the rest of the same campus, then the other campuses; the
 * ones that stay free the longest come first within each tier.
 *
 * When the current room is known, campuses out of walking distance (another
 * city) are left out.
 *
 * @param {object} params
 * @param {object[]} params.rooms catalog from buildRoomCatalog
 * @param {object[]} params.events events with { start, end, rooms: [{ name }] }
 * @param {Date} params.now
 * @param {string|null} params.currentRoom the room the user is in
 * @returns {object[]} the catalog entries plus { freeUntil: Date|null,
 *   freeMinutes: number|null, sameBuilding, sameCampus, nearby, floorDelta }.
 *   freeUntil is null when nothing else is booked today.
 */
export function findFreeRooms({ rooms, events, now, currentRoom = null }) {
  const nowTime = now.getTime();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const endOfTodayTime = endOfToday.getTime();

  const busyNow = new Set();
  const nextStart = new Map();

  events.forEach((event) => {
    const start = new Date(event.start).getTime();
    const end = new Date(event.end).getTime();
    if (Number.isNaN(start) || Number.isNaN(end)) return;

    roomNamesOf(event).forEach((name) => {
      if (start <= nowTime && end > nowTime) {
        busyNow.add(name);
      } else if (start > nowTime && start <= endOfTodayTime) {
        const known = nextStart.get(name);
        if (known == null || start < known) nextStart.set(name, start);
      }
    });
  });

  const reference = currentRoom
    ? rooms.find((room) => room.name === currentRoom) ||
      parseRoomName(currentRoom)
    : null;

  const free = rooms
    .filter((room) => room.name !== currentRoom && !busyNow.has(room.name))
    .map((room) => {
      const next = nextStart.get(room.name);
      return {
        ...room,
        freeUntil: next != null ? new Date(next) : null,
        freeMinutes: next != null ? Math.round((next - nowTime) / 60000) : null,
        ...describeRoomDistance(room, reference),
      };
    })
    .filter((room) => !reference?.campus || room.nearby);

  const freeScore = (room) =>
    room.freeMinutes == null ? Number.POSITIVE_INFINITY : room.freeMinutes;

  return free.sort((a, b) => {
    if (a.sameBuilding !== b.sameBuilding) return a.sameBuilding ? -1 : 1;
    if (a.sameCampus !== b.sameCampus) return a.sameCampus ? -1 : 1;

    if (a.sameBuilding) {
      const aDist = a.floorDelta == null ? Infinity : Math.abs(a.floorDelta);
      const bDist = b.floorDelta == null ? Infinity : Math.abs(b.floorDelta);
      if (aDist !== bDist) return aDist - bDist;
    }

    const freeDiff = freeScore(b) - freeScore(a);
    if (freeDiff !== 0 && !Number.isNaN(freeDiff)) return freeDiff;

    return a.name.localeCompare(b.name, "fr", { numeric: true });
  });
}

/**
 * Splits free rooms by campus, in display order (KB, VJ, … then the rest).
 * @returns {Array<{ campus: string|null, rooms: object[] }>}
 */
export function groupByCampus(rooms = []) {
  const groups = new Map();
  rooms.forEach((room) => {
    if (!groups.has(room.campus)) groups.set(room.campus, []);
    groups.get(room.campus).push(room);
  });
  return Array.from(groups.entries())
    .sort(([a], [b]) => campusOrder(a, b))
    .map(([campus, list]) => ({ campus, rooms: list }));
}

/**
 * The room the user is probably in: the one of their ongoing class, or else
 * of the class that ended last today.
 * @returns {{ room: string, event: object, ongoing: boolean } | null}
 */
export function guessCurrentRoom(events = [], now = new Date()) {
  const nowTime = now.getTime();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  let best = null;
  let bestScore = -Infinity;

  events.forEach((event) => {
    const start = new Date(event.start).getTime();
    const end = new Date(event.end).getTime();
    if (start < startOfToday.getTime() || start > nowTime) return;

    const room = roomNamesOf(event).find((name) => !isVirtualRoom(name));
    if (!room) return;

    const ongoing = end > nowTime;
    // Ongoing classes win, then the most recently ended one
    const score = ongoing ? Infinity : end;
    if (score > bestScore) {
      best = { room, event, ongoing };
      bestScore = score;
    }
  });

  return best;
}

const normalizeForSearch = (value) =>
  String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[\s\-_.:/()]+/g, "");

/**
 * Rooms matching a free-text query ("kb6", "kb 604", "amphi"…), the ones
 * starting with the query first.
 */
export function searchRooms(roomNames = [], query = "", limit = 8) {
  const needle = normalizeForSearch(query);
  if (!needle) return roomNames.slice(0, limit);

  const starts = [];
  const contains = [];
  roomNames.forEach((name) => {
    const haystack = normalizeForSearch(name);
    if (haystack.startsWith(needle)) starts.push(name);
    else if (haystack.includes(needle)) contains.push(name);
  });
  return [...starts, ...contains].slice(0, limit);
}

export function formatFreeDuration(minutes) {
  if (minutes == null) return "jusqu'à la fin de la journée";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, "0")}`;
}

export function formatFloorDelta(floorDelta) {
  if (floorDelta == null) return null;
  if (floorDelta === 0) return "Même étage";
  const count = Math.abs(floorDelta);
  const floors = count > 1 ? "étages" : "étage";
  return floorDelta > 0
    ? `${count} ${floors} au-dessus`
    : `${count} ${floors} en dessous`;
}

export function formatFloor(floor) {
  if (floor == null) return null;
  return floor === 0 ? "Rez-de-chaussée" : floor === 1 ? "1er étage" : `${floor}e étage`;
}

/** "Campus VJ · Bâtiment A · 1er étage" (campus omitted when it is the building) */
export function formatRoomPlace(room, { withCampus = true } = {}) {
  const parts = [];
  const campus = campusLabel(room.campus);
  if (withCampus && campus && campus !== room.building) {
    parts.push(`Campus ${campus}`);
  }
  if (room.building) parts.push(`Bâtiment ${room.building}`);
  const floor = formatFloor(room.floor);
  if (floor) parts.push(floor);
  return parts.join(" · ");
}

export function formatRoomKind(room) {
  const kind =
    room.type === ROOM_TYPES.LECTURE_HALL
      ? "Amphi"
      : room.type === ROOM_TYPES.COMPUTER_ROOM
        ? "Salle machine"
        : null;
  const seats = room.capacity ? `${room.capacity} places` : null;
  return [kind, seats].filter(Boolean).join(" · ");
}
