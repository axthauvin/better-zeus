import React, { useState } from "react";
import {
  format,
  addDays,
  subDays,
  isSameDay,
  startOfDay,
  endOfDay,
} from "date-fns";
import { fr } from "date-fns/locale";
import BaseCalendarLayout from "./BaseCalendarLayout";
import EventCard from "../components/EventCard";
import { useCurrentTime } from "../hooks/useCurrentTime";
import {
  getEventStyle,
  getEventPosition,
  getEventLayouts,
  getCurrentTimePosition,
  getEventsForDay,
  getCalendarHours,
  shouldShowTimeIndicator,
  formatHour,
} from "../utils/calendarHelpers";
import { CALENDAR_CONFIG } from "../utils/calendarConstants";
import { capitalize } from "../utils/formatTitle";
import "../components/DayCalendar.css";

const DayView = ({
  events = [],
  exportEvents = [],
  currentDate,
  setCurrentDate,
  onDateChange,
  onViewChange,
  loading,
  eventSearchQuery,
  onEventSearchQueryChange,
  theme,
  onToggleTheme,
  onToggleSidebar,
  onOpenCalendarExport,
  onCreateEvent,
  onDeleteEvent,
  onOpenRoomSchedule,
  onOpenFreeRooms,
  onOpenCreateModal,
  createModalState,
  onCloseCreateModal,
}) => {
  const currentTime = useCurrentTime();
  const [selectedEvent, setSelectedEvent] = useState(null);
  const scrollRef = React.useRef(null);

  const handleSlotClick = (hour) => {
    const startHStr = String(hour).padStart(2, "0") + ":00";
    const endHStr = String((hour + 1) % 24).padStart(2, "0") + ":00";
    if (onOpenCreateModal) {
      onOpenCreateModal({
        date: currentDate,
        startTime: startHStr,
        endTime: endHStr,
      });
    }
  };

  // Scroll to default hour (configurable, defaults to 6am) on mount
  React.useEffect(() => {
    if (scrollRef.current) {
      const { HOUR_HEIGHT, DEFAULT_SCROLL_HOUR } = CALENDAR_CONFIG;
      const initialScrollHour =
        typeof DEFAULT_SCROLL_HOUR === "number" ? DEFAULT_SCROLL_HOUR : 6;
      scrollRef.current.scrollTop = initialScrollHour * HOUR_HEIGHT;
    }
  }, []);

  const hours = getCalendarHours();

  // Navigation handlers
  const handlePrevious = () => {
    const newDate = subDays(currentDate, 1);
    setCurrentDate(newDate);
    onDateChange(newDate, startOfDay(newDate), endOfDay(newDate));
  };

  const handleNext = () => {
    const newDate = addDays(currentDate, 1);
    setCurrentDate(newDate);
    onDateChange(newDate, startOfDay(newDate), endOfDay(newDate));
  };

  const handleDateChange = (newDate) => {
    if (newDate) {
      setCurrentDate(newDate);
      onDateChange(newDate, startOfDay(newDate), endOfDay(newDate));
    }
  };

  const handleToday = () => {
    const today = new Date();
    setCurrentDate(today);
    onDateChange(today, startOfDay(today), endOfDay(today));
  };

  // Event handlers
  const handleEventClick = (event) => {
    setSelectedEvent(event);
  };

  const handleCloseModal = () => {
    setSelectedEvent(null);
  };

  // Helper functions
  const isToday = () => isSameDay(currentDate, new Date());
  const dayEvents = getEventsForDay(events, currentDate);
  const showIndicator = shouldShowTimeIndicator(currentTime, isToday());

  // Header configuration
  const titleStrong = format(currentDate, "d MMMM", { locale: fr });
  const titleLight = format(currentDate, "yyyy");
  const headerSubtitle = capitalize(
    format(currentDate, "EEEE", { locale: fr }),
  );

  return (
    <BaseCalendarLayout
      view="day"
      onViewChange={onViewChange}
      currentDate={currentDate}
      onPrevious={handlePrevious}
      onNext={handleNext}
      onToday={handleToday}
      onDateChange={handleDateChange}
      titleStrong={titleStrong}
      titleLight={titleLight}
      subtitle={isToday() ? `${headerSubtitle} · Aujourd'hui` : headerSubtitle}
      loading={loading}
      selectedEvent={selectedEvent}
      onCloseModal={handleCloseModal}
      eventSearchQuery={eventSearchQuery}
      onEventSearchQueryChange={onEventSearchQueryChange}
      theme={theme}
      onToggleTheme={onToggleTheme}
      onToggleSidebar={onToggleSidebar}
      onOpenCalendarExport={onOpenCalendarExport}
      exportEvents={exportEvents}
      onCreateEvent={onCreateEvent}
      onDeleteEvent={onDeleteEvent}
      onOpenRoomSchedule={onOpenRoomSchedule}
      onOpenFreeRooms={onOpenFreeRooms}
      onOpenCreateModal={onOpenCreateModal}
      createModalState={createModalState}
      onCloseCreateModal={onCloseCreateModal}
      className="day-calendar"
    >
      {/* Calendar Grid */}
      <div className="day-calendar-grid-container" ref={scrollRef}>
        {/* Time column */}
        <div className="time-column">
          <div className="time-header"></div>
          {hours.map((hour) => (
            <div key={hour} className="time-slot">
              <span className="time-label">{formatHour(hour)}</span>
            </div>
          ))}
        </div>

        {/* Days columns */}
        <div className="day-grid">
          {/* Day headers */}
          <div className="day-headers" style={{ gridTemplateColumns: "none" }}>
            <div className={`day-header ${isToday() ? "today" : ""}`}>
              <span className="day-header-weekday">
                {format(currentDate, "EEEE", { locale: fr })}
              </span>
              <span className="day-header-date">
                {format(currentDate, "d")}
              </span>
            </div>
          </div>

          {/* Hour grid */}
          <div className="hour-grid-day">
            {hours.map((hour) => (
              <div
                key={hour}
                className="hour-row-day"
                onClick={() => handleSlotClick(hour)}
                title={`Nouvel événement à ${formatHour(hour)}`}
              ></div>
            ))}
          </div>

          {/* Events container */}
          <div className="events-container">
            {/* Current time indicator */}
            {showIndicator && (
              <div
                className="current-time-indicator"
                style={{
                  top: `${getCurrentTimePosition(currentTime, CALENDAR_CONFIG.HOUR_HEIGHT)}px`,
                }}
              >
                <div className="current-time-dot"></div>
                <div className="current-time-line"></div>
              </div>
            )}

            {/* Events */}
            <div className="events-container-day">
              {dayEvents.length === 0 ? (
                <div className="no-events-day">
                  <p>Aucun événement</p>
                </div>
              ) : (
                getEventLayouts(dayEvents, CALENDAR_CONFIG.HOUR_HEIGHT).map(
                  ({ event, top, height, left, width }) => {
                    const eventStyle = getEventStyle(event, theme);

                    return (
                      <EventCard
                        key={event.id}
                        event={event}
                        eventStyle={{
                          top: `${top}px`,
                          height: `${height}px`,
                          left,
                          width,
                          right: "auto",
                          position: "absolute",
                          backgroundColor: eventStyle.bg,
                          borderLeftColor: eventStyle.border,
                          color: eventStyle.text,
                        }}
                        onClick={() => handleEventClick(event)}
                      />
                    );
                  },
                )
              )}
            </div>
          </div>
        </div>
      </div>
    </BaseCalendarLayout>
  );
};

export default DayView;
