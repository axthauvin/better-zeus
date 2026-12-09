import {
  parseRoomName,
  buildRoomCatalog,
  buildCatalogFromEvents,
  findFreeRooms,
  groupByCampus,
  guessCurrentRoom,
  searchRooms,
  formatFreeDuration,
  formatFloorDelta,
  formatRoomPlace,
  formatRoomKind,
} from "./freeRooms.js";

const at = (h, m = 0) => new Date(2026, 11, 9, h, m);
const ev = (room, [sh, sm], [eh, em]) => ({
  start: at(sh, sm),
  end: at(eh, em),
  rooms: [{ name: room }],
});

// Shapes from /api/location and /api/room
const LOCATIONS = [
  { id: 1, idParent: null, name: "villejuif", path: "villejuif" },
  { id: 2, idParent: null, name: "KB", path: "kb" },
  { id: 3, idParent: null, name: "lyon", path: "lyon" },
  { id: 7, idParent: 2, name: "paritalie", path: "kb.paritalie" },
  { id: 8, idParent: 2, name: "pasteur", path: "kb.pasteur" },
  { id: 9, idParent: 2, name: "voltaire", path: "kb.voltaire" },
  { id: 10, idParent: null, name: "La défense", path: "defense" },
  { id: 16, idParent: 5, name: "Bayard", path: "toulouse.bayard" },
];

let nextId = 1;
const apiRoom = (name, idLocation, idRoomType = 1, extra = {}) => ({
  id: nextId++,
  name,
  capacity: 40,
  idRoomType,
  idLocation,
  isVisible: true,
  ...extra,
});

const API_ROOMS = [
  apiRoom("KB402", 9),
  apiRoom("KB404", 9),
  apiRoom("KB604 A", 9),
  apiRoom("KB000 (amphi 0)", 9, 2),
  apiRoom("SM 14 - KB101", 9, 3),
  apiRoom("301 (KB3)", 8),
  apiRoom("Paritalie - 4ème Ada", 7),
  apiRoom("Paritalie - RDC Marie Curie", 7, 3),
  apiRoom("A101", 1),
  apiRoom("A01", 1),
  apiRoom("A204", 1),
  apiRoom("B105", 1),
  apiRoom("C04 (Amphithéâtre)", 1, 2),
  apiRoom("Salle machine 302", 1, 3),
  apiRoom("Turing ", 10),
  apiRoom("(IVRY) D101", 9),
  apiRoom("310 - Amphi", 3, 2),
  // Filtered out
  apiRoom("Cafet BAT A", 1, 5),
  apiRoom("KB204 (coworking)", 9, 5),
  apiRoom("Paritalie - 4ème HUB", 7, 1, { isVisible: false }),
  apiRoom("0", 9, 3),
];

const CATALOG = buildRoomCatalog(API_ROOMS, LOCATIONS);
const byName = (name) => CATALOG.find((room) => room.name === name);

describe("parseRoomName (name only)", () => {
  test("reads the floor in front of KB room numbers", () => {
    expect(parseRoomName("KB604")).toEqual({
      name: "KB604",
      campus: "kb",
      building: "KB",
      floor: 6,
    });
    expect(parseRoomName("KB402").floor).toBe(4);
    expect(parseRoomName("KB501 A").floor).toBe(5);
    expect(parseRoomName("KB204-B FLE").floor).toBe(2);
    expect(parseRoomName("KB000 (amphi 0)").floor).toBe(0);
  });

  test("puts SM rooms in the KB building, on their KB floor", () => {
    expect(parseRoomName("SM 14 - KB101")).toMatchObject({
      campus: "kb",
      building: "KB",
      floor: 1,
    });
  });

  test("knows the other KB buildings", () => {
    expect(parseRoomName("301 (KB3)")).toMatchObject({
      campus: "kb",
      building: "Pasteur",
      floor: 3,
    });
    expect(parseRoomName("Paritalie - 4ème Ada")).toMatchObject({
      campus: "kb",
      building: "Paritalie",
      floor: 4,
    });
    expect(parseRoomName("Paritalie - 1er Hedy").floor).toBe(1);
    expect(parseRoomName("Paritalie - RDC Marie Curie").floor).toBe(0);
  });

  test("puts Ivry on its own campus, even when Zeus files it under KB", () => {
    expect(parseRoomName("(IVRY) D302")).toMatchObject({
      campus: "ivry",
      building: "D",
      floor: 3,
    });
    expect(
      parseRoomName("(IVRY) D101", { path: "kb.voltaire", name: "voltaire" }),
    ).toMatchObject({ campus: "ivry", building: "D", floor: 1 });
  });

  test("reads single letters as VJ buildings", () => {
    expect(parseRoomName("A101")).toEqual({
      name: "A101",
      campus: "villejuif",
      building: "A",
      floor: 1,
    });
    expect(parseRoomName("B01")).toMatchObject({ building: "B", floor: 0 });
    expect(parseRoomName("C04 (Amphithéâtre)")).toMatchObject({
      building: "C",
      floor: 0,
    });
    expect(parseRoomName("Labo Khan (Bât C)")).toMatchObject({
      campus: "villejuif",
      building: "C",
    });
  });

  test("leaves unknown names alone", () => {
    expect(parseRoomName("Amphi 4")).toEqual({
      name: "Amphi 4",
      campus: null,
      building: null,
      floor: null,
    });
  });
});

describe("buildRoomCatalog", () => {
  test("keeps visible classrooms, lecture halls and computer rooms", () => {
    const names = CATALOG.map((room) => room.name);
    expect(names).toContain("KB000 (amphi 0)");
    expect(names).toContain("SM 14 - KB101");
    expect(names).not.toContain("Cafet BAT A");
    expect(names).not.toContain("KB204 (coworking)");
    expect(names).not.toContain("Paritalie - 4ème HUB");
    expect(names).not.toContain("0");
  });

  test("uses the location tree for the campus", () => {
    expect(byName("Salle machine 302")).toMatchObject({
      campus: "villejuif",
      building: null,
      floor: 3,
      type: 3,
    });
    expect(byName("Turing ")).toMatchObject({ campus: "defense" });
    expect(byName("310 - Amphi")).toMatchObject({
      campus: "lyon",
      building: null,
    });
  });
});

describe("buildCatalogFromEvents", () => {
  test("dedupes, sorts naturally and drops virtual rooms", () => {
    const events = [
      { rooms: [{ name: "KB604" }, { name: "KB1004" }] },
      { rooms: [{ name: "KB604" }, { name: "Distanciel" }] },
      { rooms: [{ name: "KB204" }] },
    ];
    expect(buildCatalogFromEvents(events).map((r) => r.name)).toEqual([
      "KB204",
      "KB604",
      "KB1004",
    ]);
  });
});

describe("findFreeRooms", () => {
  const names = (rooms) => rooms.map((room) => room.name);

  test("excludes busy rooms and the current room", () => {
    const free = findFreeRooms({
      rooms: CATALOG,
      events: [ev("KB404", [9], [11])],
      now: at(10),
      currentRoom: "KB402",
    });
    expect(names(free)).not.toContain("KB404");
    expect(names(free)).not.toContain("KB402");
  });

  test("from KB: KB building by floor, rest of KB, then nearby campuses", () => {
    const free = findFreeRooms({
      rooms: CATALOG,
      events: [],
      now: at(10),
      currentRoom: "KB402",
    });
    expect(names(free).slice(0, 5)).toEqual([
      "KB404", // same floor
      "KB604 A", // 2 floors
      "SM 14 - KB101", // 3 floors
      "KB000 (amphi 0)", // 4 floors
      "301 (KB3)", // Pasteur: same campus
    ]);
    expect(free[4]).toMatchObject({ sameBuilding: false, sameCampus: true });
    expect(free.find((r) => r.name === "(IVRY) D101")).toMatchObject({
      sameCampus: false,
      nearby: true,
    });
    const campuses = new Set(free.map((room) => room.campus));
    expect(campuses).toEqual(new Set(["kb", "villejuif", "ivry", "defense"]));
  });

  test("from VJ: same building, then the rest of VJ, then KB", () => {
    const free = findFreeRooms({
      rooms: CATALOG,
      events: [ev("B105", [11], [12])],
      now: at(10),
      currentRoom: "A101",
    });
    expect(names(free).slice(0, 2)).toEqual(["A01", "A204"]);
    expect(free[0].floorDelta).toBe(-1);
    const rest = free.slice(2);
    const firstOther = rest.findIndex((room) => room.campus !== "villejuif");
    expect(firstOther).toBeGreaterThan(0);
    expect(
      rest.slice(firstOther).every((room) => room.campus !== "villejuif"),
    ).toBe(true);
    // Booked at 11:00, so after the VJ rooms free all day
    expect(rest[firstOther - 1].name).toBe("B105");
  });

  test("leaves out the other cities once the campus is known", () => {
    const free = findFreeRooms({
      rooms: CATALOG,
      events: [],
      now: at(10),
      currentRoom: "KB402",
    });
    expect(names(free)).not.toContain("310 - Amphi");

    const anywhere = findFreeRooms({ rooms: CATALOG, events: [], now: at(10) });
    expect(names(anywhere)).toContain("310 - Amphi");
  });

  test("matches rooms by their exact Zeus name", () => {
    const free = findFreeRooms({
      rooms: CATALOG,
      events: [ev("Turing ", [9], [11])],
      now: at(10),
    });
    expect(names(free)).not.toContain("Turing ");
  });

  test("computes how long each room stays free", () => {
    const free = findFreeRooms({
      rooms: [byName("KB402"), byName("KB404")],
      events: [
        ev("KB402", [11], [12]),
        ev("KB402", [14], [16]),
        ev("KB404", [8], [9]),
      ],
      now: at(10, 15),
    });
    const free402 = free.find((room) => room.name === "KB402");
    expect(free402.freeMinutes).toBe(45);
    expect(free402.freeUntil).toEqual(at(11));
    expect(free.find((room) => room.name === "KB404").freeUntil).toBeNull();
    // Without a current room, longest-free first
    expect(free[0].name).toBe("KB404");
  });

  test("ignores bookings on other days", () => {
    const free = findFreeRooms({
      rooms: [byName("KB404")],
      events: [
        {
          start: new Date(2026, 11, 10, 9),
          end: new Date(2026, 11, 10, 10),
          rooms: [{ name: "KB404" }],
        },
      ],
      now: at(10),
    });
    expect(free[0].freeUntil).toBeNull();
  });
});

describe("groupByCampus", () => {
  test("lists KB, then VJ, then the rest", () => {
    const free = findFreeRooms({ rooms: CATALOG, events: [], now: at(10) });
    expect(groupByCampus(free).map((group) => group.campus)).toEqual([
      "kb",
      "villejuif",
      "ivry",
      "defense",
      "lyon",
    ]);
  });
});

describe("guessCurrentRoom", () => {
  test("prefers the ongoing class, then the last one that ended", () => {
    const events = [ev("KB-404", [8], [10]), ev("KB-601", [10], [12])];
    expect(guessCurrentRoom(events, at(11))).toMatchObject({
      room: "KB-601",
      ongoing: true,
      event: events[1],
    });
    expect(guessCurrentRoom(events, at(13))).toMatchObject({
      room: "KB-601",
      ongoing: false,
    });
    expect(guessCurrentRoom([events[0]], at(13)).room).toBe("KB-404");
    expect(guessCurrentRoom(events, at(7))).toBeNull();
  });
});

describe("searchRooms", () => {
  const rooms = ["KB404", "KB604 A", "KB1004", "C04 (Amphithéâtre)", "A101"];

  test("ignores case, accents, spaces and dashes", () => {
    expect(searchRooms(rooms, "kb 604")).toEqual(["KB604 A"]);
    expect(searchRooms(rooms, "kb6")).toEqual(["KB604 A"]);
    expect(searchRooms(rooms, "amphitheatre")).toEqual(["C04 (Amphithéâtre)"]);
  });

  test("lists prefix matches before inner matches", () => {
    expect(searchRooms(rooms, "04")).toEqual([
      "KB404",
      "KB604 A",
      "KB1004",
      "C04 (Amphithéâtre)",
    ]);
    expect(searchRooms(rooms, "a1")).toEqual(["A101"]);
  });

  test("returns the first rooms for an empty query, up to the limit", () => {
    expect(searchRooms(rooms, "", 2)).toEqual(["KB404", "KB604 A"]);
  });
});

describe("formatters", () => {
  test("formatFreeDuration", () => {
    expect(formatFreeDuration(45)).toBe("45 min");
    expect(formatFreeDuration(60)).toBe("1 h");
    expect(formatFreeDuration(95)).toBe("1 h 35");
    expect(formatFreeDuration(null)).toBe("jusqu'à la fin de la journée");
  });

  test("formatFloorDelta", () => {
    expect(formatFloorDelta(0)).toBe("Même étage");
    expect(formatFloorDelta(1)).toBe("1 étage au-dessus");
    expect(formatFloorDelta(-3)).toBe("3 étages en dessous");
    expect(formatFloorDelta(null)).toBeNull();
  });

  test("formatRoomPlace", () => {
    expect(formatRoomPlace(byName("A204"))).toBe(
      "Campus VJ · Bâtiment A · 2e étage",
    );
    expect(formatRoomPlace(byName("KB402"))).toBe("Bâtiment KB · 4e étage");
    expect(formatRoomPlace(byName("301 (KB3)"), { withCampus: false })).toBe(
      "Bâtiment Pasteur · 3e étage",
    );
  });

  test("formatRoomKind", () => {
    expect(formatRoomKind(byName("KB000 (amphi 0)"))).toBe("Amphi · 40 places");
    expect(formatRoomKind(byName("SM 14 - KB101"))).toBe(
      "Salle machine · 40 places",
    );
    expect(formatRoomKind(byName("KB402"))).toBe("40 places");
  });
});
