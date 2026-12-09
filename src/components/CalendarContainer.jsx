import React, { useState, useEffect } from "react";
// Design tokens first, so component styles can override the primitives
import "../styles/theme.css";
import GroupSelector from "./GroupSelector";
import CalendarExportModal from "./CalendarExportModal";
import FreeRoomsModal from "./FreeRoomsModal";
import UpdateNotifier from "./UpdateNotifier";
import {
  fetchTimeTable,
  transformApiDataToEvents,
  getUserGroups,
  getSavedGroups,
  saveSelectedGroups,
  getEnabledGroups,
  saveEnabledGroups,
  getSavedView,
  saveView,
  fetchEventsInChunks,
} from "../api";
import {
  startOfWeek,
  endOfWeek,
  startOfDay,
  endOfDay,
  startOfMonth,
  endOfMonth,
} from "date-fns";
import { fr } from "date-fns/locale";
import BaseCalendarLayout from "../views/BaseCalendarLayout";
import WeekView from "../views/WeekView";
import DayView from "../views/DayView";
import MonthView from "../views/MonthView";
import {
  getCustomEvents,
  saveCustomEvent,
  deleteCustomEvent,
} from "../utils/customEvents";
import "./CalendarContainer.css";

const CalendarContainer = () => {
  const [view, setView] = useState(getSavedView());
  const [events, setEvents] = useState([]);
  const [customEvents, setCustomEvents] = useState(() => getCustomEvents());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedGroups, setSelectedGroups] = useState(getSavedGroups() || []);
  const [enabledGroups, setEnabledGroups] = useState(
    getEnabledGroups() || getSavedGroups() || [],
  );
  const [selectedRooms, setSelectedRooms] = useState([]);
  const [selectedTeachers, setSelectedTeachers] = useState([]);
  const [selectionMode, setSelectionMode] = useState("groups");
  const [eventSearchQuery, setEventSearchQuery] = useState("");
  const [isCalendarExportOpen, setIsCalendarExportOpen] = useState(false);
  const [isFreeRoomsOpen, setIsFreeRoomsOpen] = useState(false);
  const [isErrorDismissed, setIsErrorDismissed] = useState(false);
  const [theme, setTheme] = useState(() => {
    const savedTheme = localStorage.getItem("better-zeus-theme");
    if (savedTheme === "light" || savedTheme === "dark") {
      return savedTheme;
    }
    return window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  });
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(
    () => localStorage.getItem("better-zeus-sidebar-collapsed") === "true",
  );

  const handleToggleSidebar = () => {
    // Sous 980px la sidebar est un tiroir ; au-dessus on la replie
    if (window.matchMedia("(max-width: 980px)").matches) {
      setIsSidebarOpen((prev) => !prev);
    } else {
      setIsSidebarCollapsed((prev) => !prev);
    }
  };

  const getHighestHierarchyGroup = () => {
    const groups = getUserGroups();
    const formattedGroups = groups.map((group) => ({
      id: group.id || group.value?.id,
      name: group.name || group.value?.name || "Groupe sans nom",
      path: group.path || "",
    }));

    const candidates = formattedGroups.filter(
      (group) => group.id && group.name !== "0",
    );

    if (candidates.length === 0) {
      return null;
    }

    const getHierarchyDepth = (groupPath) => {
      if (!groupPath || typeof groupPath !== "string") return 0;
      return groupPath.split("/").filter(Boolean).length;
    };

    return [...candidates].sort((a, b) => {
      const depthDiff = getHierarchyDepth(a.path) - getHierarchyDepth(b.path);
      if (depthDiff !== 0) {
        return depthDiff;
      }
      return String(a.name).localeCompare(String(b.name), "fr");
    })[0];
  };

  const rootGroup = getHighestHierarchyGroup();
  const activeGroups = React.useMemo(() => {
    return (selectionMode === "rooms" || selectionMode === "teachers") &&
      rootGroup
      ? [rootGroup.id]
      : enabledGroups;
  }, [selectionMode, enabledGroups, rootGroup?.id]);

  useEffect(() => {
    localStorage.setItem("better-zeus-theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(
      "better-zeus-sidebar-collapsed",
      String(isSidebarCollapsed),
    );
  }, [isSidebarCollapsed]);

  // Fetch events from API
  const loadEvents = async (startDate, endDate, groups) => {
    try {
      setLoading(true);
      setError(null);
      setIsErrorDismissed(false);

      // If no groups selected, clear events
      if (!groups || groups.length === 0) {
        setEvents([]);
        setLoading(false);
        return;
      }

      const apiData = await fetchEventsInChunks(groups, startDate, endDate);
      const transformedEvents = transformApiDataToEvents(apiData);
      setEvents(transformedEvents);
    } catch (err) {
      console.error("Error loading events:", err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Load events when selectedGroups or currentDate changes
  useEffect(() => {
    let startDate, endDate;
    if (view === "month") {
      startDate = startOfWeek(startOfMonth(currentDate), {
        locale: fr,
        weekStartsOn: 1,
      });
      endDate = endOfWeek(endOfMonth(currentDate), {
        locale: fr,
        weekStartsOn: 1,
      });
    } else if (view === "week") {
      startDate = startOfWeek(currentDate, { locale: fr, weekStartsOn: 1 });
      endDate = endOfWeek(currentDate, { locale: fr, weekStartsOn: 1 });
    } else {
      startDate = startOfDay(currentDate);
      endDate = endOfDay(currentDate);
    }
    loadEvents(startDate, endDate, activeGroups);
  }, [activeGroups, selectionMode]);

  const handleViewChange = (newView) => {
    setView(newView);
    saveView(newView);

    // Recalculate date range based on the new view
    let startDate, endDate;
    if (newView === "month") {
      startDate = startOfWeek(startOfMonth(currentDate), {
        locale: fr,
        weekStartsOn: 1,
      });
      endDate = endOfWeek(endOfMonth(currentDate), {
        locale: fr,
        weekStartsOn: 1,
      });
    } else if (newView === "week") {
      startDate = startOfWeek(currentDate, { locale: fr, weekStartsOn: 1 });
      endDate = endOfWeek(currentDate, { locale: fr, weekStartsOn: 1 });
    } else {
      startDate = startOfDay(currentDate);
      endDate = endOfDay(currentDate);
    }

    // Reload events with the new date range
    loadEvents(startDate, endDate, activeGroups);
  };

  const handleDateChange = (newDate, startDate, endDate) => {
    setCurrentDate(newDate);
    loadEvents(startDate, endDate, activeGroups);
  };

  const handleGroupsChange = (newSelectedGroups) => {
    // Determine if any new groups were added to enable them by default
    const addedGroups = newSelectedGroups.filter(
      (id) => !selectedGroups.includes(id),
    );

    let newEnabledGroups = enabledGroups.filter((id) =>
      newSelectedGroups.includes(id),
    );

    if (addedGroups.length > 0) {
      newEnabledGroups = [...newEnabledGroups, ...addedGroups];
    }

    setSelectedGroups(newSelectedGroups);
    setEnabledGroups(newEnabledGroups);

    // Save to localStorage
    saveSelectedGroups(newSelectedGroups);
    saveEnabledGroups(newEnabledGroups);
  };

  const handleToggleGroupEnabled = (groupId) => {
    const isEnabled = enabledGroups.includes(groupId);
    const newEnabledGroups = isEnabled
      ? enabledGroups.filter((id) => id !== groupId)
      : [...enabledGroups, groupId];

    setEnabledGroups(newEnabledGroups);
    saveEnabledGroups(newEnabledGroups);
  };

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  const selectedGroupsForExport = getUserGroups()
    .map((group) => ({
      id: group.id || group.value?.id,
      name: group.name || group.value?.name || "Groupe sans nom",
      path: group.path || "",
    }))
    .filter((group) => selectedGroups.includes(group.id));

  const handleSelectionModeChange = (newMode) => {
    setSelectionMode(newMode);
    // Clear events to prevent flickering when switching modes
    setEvents([]);
  };

  // Bascule sur le mode « Salles » avec la salle du cours présélectionnée
  const handleOpenRoomSchedule = (roomName) => {
    if (!roomName) return;
    if (selectionMode !== "rooms") {
      handleSelectionModeChange("rooms");
    }
    setSelectedRooms([roomName]);
    setEventSearchQuery("");
  };

  const handleOpenFreeRoomSchedule = (roomName) => {
    setIsFreeRoomsOpen(false);
    handleOpenRoomSchedule(roomName);
  };

  const allCombinedEvents = React.useMemo(() => {
    return [...events, ...customEvents];
  }, [events, customEvents]);

  const availableRooms = Array.from(
    new Set(
      allCombinedEvents
        .flatMap((event) => event.rooms || [])
        .map((room) => room?.name)
        .filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b, "fr"));

  const availableTeachers = React.useMemo(() => {
    return Array.from(
      new Set(
        allCombinedEvents
          .flatMap((event) => {
            if (Array.isArray(event.teachers) && event.teachers.length > 0) {
              return event.teachers;
            }
            if (typeof event.teacher === "string" && event.teacher.trim()) {
              return event.teacher
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean);
            }
            return [];
          })
          .filter(Boolean),
      ),
    ).sort((a, b) => a.localeCompare(b, "fr"));
  }, [allCombinedEvents]);

  const filteredEvents = allCombinedEvents.filter((event) => {
    const roomFilterEnabled = selectionMode === "rooms";
    const hasSelectedRoom = selectedRooms.length > 0;

    if (roomFilterEnabled && !hasSelectedRoom) {
      return false;
    }

    const roomMatch =
      !roomFilterEnabled ||
      event.rooms?.some((room) => selectedRooms.includes(room.name));

    if (!roomMatch) {
      return false;
    }

    const teacherFilterEnabled = selectionMode === "teachers";
    const hasSelectedTeacher = selectedTeachers.length > 0;

    if (teacherFilterEnabled && !hasSelectedTeacher) {
      return false;
    }

    const eventTeachers =
      Array.isArray(event.teachers) && event.teachers.length > 0
        ? event.teachers
        : typeof event.teacher === "string" && event.teacher.trim()
          ? event.teacher.split(",").map((t) => t.trim())
          : [];

    const teacherMatch =
      !teacherFilterEnabled ||
      eventTeachers.some((teacher) => selectedTeachers.includes(teacher));

    if (!teacherMatch) {
      return false;
    }

    if (!eventSearchQuery.trim()) {
      return true;
    }

    const query = eventSearchQuery.trim().toLowerCase();
    const searchableFields = [
      event.title,
      event.location,
      event.teacher,
      event.type,
      ...(event.groups || []),
      ...(event.rooms || []).map((room) => room?.name || ""),
      ...eventTeachers,
    ];

    return searchableFields.some((value) =>
      String(value || "")
        .toLowerCase()
        .includes(query),
    );
  });

  const [createModalState, setCreateModalState] = useState({
    isOpen: false,
    date: null,
    startTime: null,
    endTime: null,
  });

  const handleOpenCreateModal = ({ date, startTime, endTime } = {}) => {
    setCreateModalState({
      isOpen: true,
      date: date || currentDate,
      startTime: startTime || null,
      endTime: endTime || null,
    });
  };

  const handleCloseCreateModal = () => {
    setCreateModalState((prev) => ({ ...prev, isOpen: false }));
  };

  const handleCreateCustomEvent = (eventData) => {
    saveCustomEvent(eventData);
    setCustomEvents(getCustomEvents());
  };

  const handleDeleteCustomEvent = (eventId) => {
    deleteCustomEvent(eventId);
    setCustomEvents(getCustomEvents());
  };

  return (
    <div
      className={`calendar-container bz-theme ${isSidebarOpen ? "sidebar-open" : ""} ${isSidebarCollapsed ? "sidebar-collapsed" : ""}`}
      data-theme={theme}
    >
      <div
        className={`sidebar-backdrop ${isSidebarOpen ? "visible" : ""}`}
        onClick={() => setIsSidebarOpen(false)}
      />

      <aside className={`sidebar-shell ${isSidebarOpen ? "open" : ""}`}>
        <GroupSelector
          selectionMode={selectionMode}
          selectedGroups={selectedGroups}
          enabledGroups={enabledGroups}
          onToggleGroupEnabled={handleToggleGroupEnabled}
          onGroupsChange={handleGroupsChange}
          availableRooms={availableRooms}
          selectedRooms={selectedRooms}
          onRoomsChange={setSelectedRooms}
          availableTeachers={availableTeachers}
          selectedTeachers={selectedTeachers}
          onTeachersChange={setSelectedTeachers}
          onSelectionModeChange={handleSelectionModeChange}
          onOpenFreeRooms={() => setIsFreeRoomsOpen(true)}
        />
      </aside>

      <div className="calendar-main">
        {view === "month" ? (
          <MonthView
            events={filteredEvents}
            exportEvents={filteredEvents}
            onViewChange={handleViewChange}
            onDateChange={handleDateChange}
            currentDate={currentDate}
            setCurrentDate={setCurrentDate}
            loading={loading}
            onToggleTheme={handleToggleTheme}
            theme={theme}
            eventSearchQuery={eventSearchQuery}
            onEventSearchQueryChange={setEventSearchQuery}
            onToggleSidebar={handleToggleSidebar}
            onOpenCalendarExport={() => setIsCalendarExportOpen(true)}
            onCreateEvent={handleCreateCustomEvent}
            onDeleteEvent={handleDeleteCustomEvent}
            onOpenRoomSchedule={handleOpenRoomSchedule}
            onOpenFreeRooms={() => setIsFreeRoomsOpen(true)}
            onOpenCreateModal={handleOpenCreateModal}
            createModalState={createModalState}
            onCloseCreateModal={handleCloseCreateModal}
          />
        ) : view === "week" ? (
          <WeekView
            events={filteredEvents}
            exportEvents={filteredEvents}
            onViewChange={handleViewChange}
            onDateChange={handleDateChange}
            currentDate={currentDate}
            setCurrentDate={setCurrentDate}
            loading={loading}
            onToggleTheme={handleToggleTheme}
            theme={theme}
            eventSearchQuery={eventSearchQuery}
            onEventSearchQueryChange={setEventSearchQuery}
            onToggleSidebar={handleToggleSidebar}
            onOpenCalendarExport={() => setIsCalendarExportOpen(true)}
            onCreateEvent={handleCreateCustomEvent}
            onDeleteEvent={handleDeleteCustomEvent}
            onOpenRoomSchedule={handleOpenRoomSchedule}
            onOpenFreeRooms={() => setIsFreeRoomsOpen(true)}
            onOpenCreateModal={handleOpenCreateModal}
            createModalState={createModalState}
            onCloseCreateModal={handleCloseCreateModal}
          />
        ) : (
          <DayView
            events={filteredEvents}
            exportEvents={filteredEvents}
            onViewChange={handleViewChange}
            onDateChange={handleDateChange}
            currentDate={currentDate}
            setCurrentDate={setCurrentDate}
            loading={loading}
            onToggleTheme={handleToggleTheme}
            theme={theme}
            eventSearchQuery={eventSearchQuery}
            onEventSearchQueryChange={setEventSearchQuery}
            onToggleSidebar={handleToggleSidebar}
            onOpenCalendarExport={() => setIsCalendarExportOpen(true)}
            onCreateEvent={handleCreateCustomEvent}
            onDeleteEvent={handleDeleteCustomEvent}
            onOpenRoomSchedule={handleOpenRoomSchedule}
            onOpenFreeRooms={() => setIsFreeRoomsOpen(true)}
            onOpenCreateModal={handleOpenCreateModal}
            createModalState={createModalState}
            onCloseCreateModal={handleCloseCreateModal}
          />
        )}

        {error && !isErrorDismissed && (
          <div className="calendar-error-banner" role="alert">
            <span className="calendar-error-dot" aria-hidden="true" />
            <p>
              {error.includes("401")
                ? "Votre session a expiré. Actualisez la page pour vous reconnecter."
                : `Impossible de charger le planning (${error}).`}
            </p>
            {error.includes("401") ? (
              <button
                type="button"
                className="bz-button bz-button-plain"
                onClick={() => window.location.reload()}
              >
                Actualiser
              </button>
            ) : (
              <button
                type="button"
                className="bz-button bz-button-plain"
                onClick={() => setIsErrorDismissed(true)}
              >
                Masquer
              </button>
            )}
          </div>
        )}
      </div>
      {isCalendarExportOpen && (
        <CalendarExportModal
          selectedGroups={selectedGroupsForExport}
          onClose={() => setIsCalendarExportOpen(false)}
        />
      )}
      {isFreeRoomsOpen && (
        <FreeRoomsModal
          rootGroupId={rootGroup?.id}
          userGroupIds={enabledGroups}
          onClose={() => setIsFreeRoomsOpen(false)}
          onOpenRoomSchedule={handleOpenFreeRoomSchedule}
        />
      )}
      <UpdateNotifier theme={theme} />
    </div>
  );
};

export default CalendarContainer;
