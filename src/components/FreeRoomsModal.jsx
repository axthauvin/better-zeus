import React, { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, DoorOpen, MapPin, Search, X } from "lucide-react";
import {
  fetchEventsInChunks,
  fetchLocations,
  fetchRooms,
  fetchTimeTable,
  transformApiDataToEvents,
} from "../api";
import { useCurrentTime } from "../hooks/useCurrentTime";
import {
  buildCatalogFromEvents,
  buildRoomCatalog,
  campusLabel,
  findFreeRooms,
  formatFloor,
  formatFloorDelta,
  formatFreeDuration,
  formatRoomKind,
  formatRoomPlace,
  groupByCampus,
  guessCurrentRoom,
  searchRooms,
} from "../utils/freeRooms";
import "./EventModal.css";
import "./FreeRoomsModal.css";

const CURRENT_ROOM_KEY = "better-zeus-current-room";
// Fallback only: how far back we look for rooms when /api/room is unavailable
const DISCOVERY_DAYS = 14;
const SHORT_FREE_MINUTES = 30;

const formatTime = (date) =>
  date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

async function loadRoomCatalog() {
  try {
    const [rooms, locations] = await Promise.all([
      fetchRooms(),
      fetchLocations().catch(() => []),
    ]);
    const catalog = buildRoomCatalog(rooms, locations);
    return catalog.length > 0 ? catalog : null;
  } catch (error) {
    console.warn("Room list unavailable, falling back to timetables:", error);
    return null;
  }
}

const FreeRoomsModal = ({
  rootGroupId,
  userGroupIds = [],
  onClose,
  onOpenRoomSchedule,
}) => {
  const now = useCurrentTime();
  const [rooms, setRooms] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [currentRoom, setCurrentRoom] = useState(
    () => localStorage.getItem(CURRENT_ROOM_KEY) || "",
  );
  // Why the field is pre-filled: { kind: "ongoing" | "last", event } from
  // the user's timetable, "saved" (last manual pick) or null (typed)
  const [roomSource, setRoomSource] = useState(() =>
    localStorage.getItem(CURRENT_ROOM_KEY) ? { kind: "saved" } : null,
  );
  const [query, setQuery] = useState(
    () => localStorage.getItem(CURRENT_ROOM_KEY) || "",
  );
  const [isSearching, setIsSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const searchInputRef = useRef(null);

  useEffect(() => {
    let isActive = true;

    const load = async () => {
      setLoading(true);
      setError("");

      const scopeGroups = rootGroupId ? [rootGroupId] : userGroupIds;
      if (scopeGroups.length === 0) {
        setLoading(false);
        return;
      }

      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const endOfToday = new Date();
      endOfToday.setHours(23, 59, 59, 999);

      try {
        const [catalog, todayData, userData] = await Promise.all([
          loadRoomCatalog(),
          // Today's bookings tell which rooms are taken
          fetchTimeTable(scopeGroups, startOfToday, endOfToday),
          // The user's own classes tell which room they are probably in
          userGroupIds.length > 0
            ? fetchTimeTable(userGroupIds, startOfToday, endOfToday).catch(
                () => [],
              )
            : Promise.resolve([]),
        ]);

        let roomCatalog = catalog;
        if (!roomCatalog) {
          const discoveryStart = new Date(startOfToday);
          discoveryStart.setDate(discoveryStart.getDate() - DISCOVERY_DAYS);
          const history = await fetchEventsInChunks(
            scopeGroups,
            discoveryStart,
            endOfToday,
          );
          roomCatalog = buildCatalogFromEvents(
            transformApiDataToEvents(history),
          );
        }
        if (!isActive) return;

        setRooms(roomCatalog);
        setEvents(transformApiDataToEvents(todayData));

        const guessed = guessCurrentRoom(
          transformApiDataToEvents(userData),
          new Date(),
        );
        if (guessed) {
          setCurrentRoom(guessed.room);
          setQuery(guessed.room);
          setRoomSource({
            kind: guessed.ongoing ? "ongoing" : "last",
            event: guessed.event,
          });
        }
      } catch (err) {
        if (isActive) {
          setError(err?.message || "Impossible de charger les salles.");
        }
      } finally {
        if (isActive) setLoading(false);
      }
    };

    load();
    return () => {
      isActive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootGroupId, userGroupIds.join(",")]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const roomByName = useMemo(
    () => new Map(rooms.map((room) => [room.name, room])),
    [rooms],
  );
  const roomNames = useMemo(() => rooms.map((room) => room.name), [rooms]);

  const selectedRoom = roomByName.has(currentRoom) ? currentRoom : null;
  const reference = selectedRoom ? roomByName.get(selectedRoom) : null;
  const referenceCampus = campusLabel(reference?.campus);

  const freeRooms = useMemo(
    () =>
      findFreeRooms({
        rooms,
        events,
        now,
        currentRoom: selectedRoom,
      }),
    [rooms, events, now, selectedRoom],
  );

  const hasClassesToday = useMemo(() => {
    const today = now.toDateString();
    return events.some((event) => event.start.toDateString() === today);
  }, [events, now]);

  const sameBuildingRooms = freeRooms.filter((room) => room.sameBuilding);
  const sameCampusRooms = freeRooms.filter(
    (room) => room.sameCampus && !room.sameBuilding,
  );
  const otherCampuses = groupByCampus(
    freeRooms.filter((room) => !room.sameCampus),
  );

  const suggestions = useMemo(
    () => searchRooms(roomNames, query),
    [roomNames, query],
  );
  const showSuggestions = isSearching && !loading && suggestions.length > 0;

  const pickRoom = (name) => {
    setCurrentRoom(name);
    setQuery(name);
    setRoomSource(null);
    setIsSearching(false);
    localStorage.setItem(CURRENT_ROOM_KEY, name);
  };

  const clearRoom = () => {
    setCurrentRoom("");
    setQuery("");
    setRoomSource(null);
    localStorage.removeItem(CURRENT_ROOM_KEY);
    searchInputRef.current?.focus();
  };

  const handleQueryChange = (event) => {
    const value = event.target.value;
    setQuery(value);
    setIsSearching(true);
    setActiveIndex(0);
    // Typing the exact name selects the room right away
    const exact = roomNames.find(
      (name) => name.toLowerCase() === value.trim().toLowerCase(),
    );
    setCurrentRoom(exact || "");
    setRoomSource(null);
  };

  const handleQueryKeyDown = (event) => {
    if (event.key === "ArrowDown" && suggestions.length > 0) {
      event.preventDefault();
      setIsSearching(true);
      setActiveIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp" && suggestions.length > 0) {
      event.preventDefault();
      setActiveIndex(
        (index) => (index - 1 + suggestions.length) % suggestions.length,
      );
    } else if (event.key === "Enter" && showSuggestions) {
      event.preventDefault();
      pickRoom(suggestions[activeIndex] || suggestions[0]);
    } else if (event.key === "Escape" && isSearching) {
      // Close the suggestions, not the whole sheet
      event.preventDefault();
      event.stopPropagation();
      setIsSearching(false);
    }
  };

  const renderRoomSource = () => {
    if (!selectedRoom || !roomSource) return null;
    const { kind, event } = roomSource;

    if (kind === "saved") {
      return "Dernière salle que vous avez choisie.";
    }

    const title = event?.title ? `« ${event.title} »` : "votre cours";
    if (kind === "ongoing") {
      return `D'après votre emploi du temps : salle de ${title}, en cours (${formatTime(event.start)} – ${formatTime(event.end)}).`;
    }
    return `D'après votre emploi du temps : salle de votre dernier cours, ${title}, terminé à ${formatTime(event.end)}.`;
  };

  const handleOverlayClick = (event) => {
    if (event.target === event.currentTarget) onClose();
  };

  const renderRoom = (room) => {
    const isShort =
      room.freeMinutes != null && room.freeMinutes < SHORT_FREE_MINUTES;
    // Sections already name the campus, so cards only say where inside it
    const locationLabel = room.sameBuilding
      ? ["Même bâtiment", formatFloorDelta(room.floorDelta)]
          .filter(Boolean)
          .join(" · ")
      : formatRoomPlace(room, { withCampus: false });
    const kind = formatRoomKind(room);

    return (
      <li className="free-room-card" key={room.name}>
        <div className="free-room-main">
          <p className="free-room-name">
            {room.name}
            {kind && <span className="free-room-kind">{kind}</span>}
          </p>
          <p className={`free-room-availability ${isShort ? "short" : ""}`}>
            <span className="free-room-dot" aria-hidden="true" />
            {room.freeUntil ? (
              <>
                Libre {formatFreeDuration(room.freeMinutes)}
                <span className="free-room-muted">
                  {" "}
                  · jusqu'à {formatTime(room.freeUntil)}
                </span>
              </>
            ) : (
              "Libre jusqu'à la fin de la journée"
            )}
          </p>
          {locationLabel && (
            <p className="free-room-location">
              <MapPin size={12} strokeWidth={2} />
              {locationLabel}
            </p>
          )}
        </div>
        {onOpenRoomSchedule && (
          <button
            type="button"
            className="event-room-schedule-button free-room-schedule"
            onClick={() => onOpenRoomSchedule(room.name)}
            title={`Voir le planning de ${room.name}`}
          >
            <CalendarDays size={13} strokeWidth={2} />
            Planning
          </button>
        )}
      </li>
    );
  };

  const renderSection = (key, title, list, emptyText) => (
    <section className="free-rooms-section" key={key}>
      {title && <h3 className="bz-group-title">{title}</h3>}
      {list.length > 0 ? (
        <ul className="free-rooms-list">{list.map(renderRoom)}</ul>
      ) : (
        <p className="free-rooms-note">{emptyText}</p>
      )}
    </section>
  );

  const renderCampusSections = (groups, prefix = "Campus") =>
    groups.map(({ campus, rooms: list }) =>
      renderSection(
        campus || "other",
        campus ? `${prefix} ${campusLabel(campus)}` : "Autres salles",
        list,
      ),
    );

  const closedNote = !hasClassesToday && (
    <p className="free-rooms-note">
      Aucun cours n'est prévu aujourd'hui : vérifiez que le campus est ouvert.
    </p>
  );

  const renderResults = () => {
    if (loading) {
      return (
        <div className="free-rooms-state">
          <span className="bz-spinner" />
          <p>Recherche des salles libres…</p>
        </div>
      );
    }

    if (error) {
      return (
        <div className="free-rooms-state free-rooms-error">
          <p>{error}</p>
        </div>
      );
    }

    if (rooms.length === 0) {
      return (
        <div className="free-rooms-state">
          <p>Aucune salle connue pour le moment.</p>
        </div>
      );
    }

    if (freeRooms.length === 0) {
      return (
        <div className="free-rooms-state">
          <p>Toutes les salles sont occupées en ce moment.</p>
        </div>
      );
    }

    // Unknown position: everything, campus by campus (KB, VJ first)
    if (!reference?.campus) {
      return (
        <>
          {closedNote}
          {renderCampusSections(groupByCampus(freeRooms))}
        </>
      );
    }

    const buildingTitle = [
      `Bâtiment ${reference.building}`,
      referenceCampus !== reference.building
        ? `campus ${referenceCampus}`
        : null,
      reference.floor != null
        ? `vous êtes au ${formatFloor(reference.floor).toLowerCase()}`
        : null,
    ]
      .filter(Boolean)
      .join(" · ");

    return (
      <>
        {closedNote}
        {reference.building &&
          renderSection(
            "building",
            buildingTitle,
            sameBuildingRooms,
            "Aucune salle libre dans ce bâtiment.",
          )}
        {sameCampusRooms.length > 0 &&
          renderSection(
            "campus",
            reference.building
              ? `Ailleurs sur le campus ${referenceCampus}`
              : `Campus ${referenceCampus}`,
            sameCampusRooms,
          )}
        {renderCampusSections(otherCampuses, "À proximité · campus")}
      </>
    );
  };

  return (
    <div className="bz-overlay event-modal-overlay" onClick={handleOverlayClick}>
      <div
        className="bz-sheet event-modal free-rooms-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="free-rooms-title"
      >
        <div className="event-modal-header">
          <div className="event-modal-title-section">
            <div className="event-modal-kind">
              <DoorOpen size={14} strokeWidth={2} />
              Maintenant · {formatTime(now)}
            </div>
            <h2 className="event-modal-title" id="free-rooms-title">
              Trouver une salle libre
            </h2>
          </div>
          <button
            className="bz-close-button"
            onClick={onClose}
            aria-label="Fermer"
            type="button"
          >
            <X size={14} strokeWidth={2.5} />
          </button>
        </div>

        <div className="free-rooms-controls">
          <label className="free-rooms-label" htmlFor="free-rooms-search">
            Je suis en salle
          </label>
          <div className="bz-search free-rooms-search">
            <Search size={14} strokeWidth={2} />
            <input
              ref={searchInputRef}
              id="free-rooms-search"
              type="text"
              placeholder={
                loading
                  ? "Chargement des salles…"
                  : "Rechercher ma salle (ex. KB604, A102)"
              }
              value={query}
              onChange={handleQueryChange}
              onKeyDown={handleQueryKeyDown}
              onFocus={() => setIsSearching(true)}
              onBlur={() => setIsSearching(false)}
              disabled={loading || rooms.length === 0}
              autoComplete="off"
              role="combobox"
              aria-expanded={showSuggestions}
              aria-controls="free-rooms-suggestions"
              aria-activedescendant={
                showSuggestions ? `free-room-option-${activeIndex}` : undefined
              }
            />
            {query && (
              <button
                type="button"
                className="bz-search-clear"
                onClick={clearRoom}
                aria-label="Effacer la salle"
              >
                <X size={10} strokeWidth={3} />
              </button>
            )}
          </div>

          {showSuggestions && (
            <ul
              className="free-rooms-suggestions bz-scroll"
              id="free-rooms-suggestions"
              role="listbox"
            >
              {suggestions.map((name, index) => {
                const room = roomByName.get(name);
                const campus = campusLabel(room?.campus);
                const detail = room
                  ? [
                      campus !== room.building ? campus : null,
                      room.building
                        ? campus !== room.building
                          ? `Bât. ${room.building}`
                          : room.building
                        : null,
                      formatFloor(room.floor),
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "";
                return (
                  <li
                    key={name}
                    id={`free-room-option-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    className={`free-rooms-suggestion ${index === activeIndex ? "active" : ""}`}
                    // mousedown so the input does not blur first
                    onMouseDown={(event) => {
                      event.preventDefault();
                      pickRoom(name);
                    }}
                    onMouseEnter={() => setActiveIndex(index)}
                  >
                    <span>{name}</span>
                    {detail && (
                      <span className="free-rooms-suggestion-detail">
                        {detail}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {!showSuggestions && renderRoomSource() && (
            <p className="free-rooms-source">{renderRoomSource()}</p>
          )}
          {!showSuggestions && !loading && query.trim() && !selectedRoom && (
            <p className="free-rooms-source">
              Choisissez une salle dans la liste pour trier par proximité.
            </p>
          )}
        </div>

        <div className="event-modal-body bz-scroll">{renderResults()}</div>
      </div>
    </div>
  );
};

export default FreeRoomsModal;
