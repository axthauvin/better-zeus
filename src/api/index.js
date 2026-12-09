const API_BASE_URL =
  "https://zeus.ionis-it.com/api/reservation/filter/displayable";

const CALENDAR_EXPORT_PROFILE_URL =
  "https://zeus.ionis-it.com/api/User/UserProfile";

function getAuth() {
  const token = localStorage.getItem("ZEUS-AUTH");
  if (!token) {
    throw new Error("No auth token found");
  }

  // Decode the token to get the user ID
  const authenticated = JSON.parse(token);
  if (!authenticated || !authenticated.isAuthenticated) {
    throw new Error("User is not authenticated");
  }

  return authenticated.token;
}

function decodeJwtPayload(jwt) {
  const parts = String(jwt || "").split(".");

  if (parts.length < 2) {
    throw new Error("Invalid ZEUS auth token format");
  }

  const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
  const paddedPayload = payload.padEnd(
    payload.length + ((4 - (payload.length % 4)) % 4),
    "=",
  );

  const decoded = window.atob(paddedPayload);
  return JSON.parse(decoded);
}

function getZeusLoginFromAuth() {
  const token = localStorage.getItem("ZEUS-AUTH");
  if (!token) {
    throw new Error("No auth token found");
  }

  const authenticated = JSON.parse(token);
  if (!authenticated || !authenticated.isAuthenticated) {
    throw new Error("User is not authenticated");
  }

  if (authenticated.login) {
    return authenticated.login;
  }

  const jwt = authenticated.token;
  if (!jwt) {
    throw new Error("No JWT token available");
  }

  const payload = decodeJwtPayload(jwt);
  const login = payload.login || payload.preferred_username || payload.sub;

  if (!login) {
    throw new Error("Unable to extract user login from ZEUS token");
  }

  return login;
}

export async function fetchTimeTable(
  groupsId = [],
  startDate = new Date(),
  endDate = new Date(new Date().setDate(startDate.getDate() + 7)),
) {
  if (groupsId.length === 0) {
    console.warn("No groups provided, fetching timetable for all groups");
    return [];
  }

  try {
    const authToken = getAuth();

    if (!authToken) {
      throw new Error("No auth token available");
    }

    // Make parallel requests for each group
    const requests = groupsId.map((groupId) => {
      const params = new URLSearchParams({
        groups: groupId,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
      });

      return fetch(`${API_BASE_URL}?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });
    });

    const responses = await Promise.all(requests);

    const allData = await Promise.all(
      responses.map((response) => {
        if (!response.ok) {
          throw new Error(`API error: ${response.status}`);
        }
        return response.json();
      }),
    );

    return allData.flat();
  } catch (error) {
    console.error("Error fetching timetable:", error);

    throw error;
  }
}

/**
 * Fetches events in chunks of maximum 25 days to bypass API limitations.
 * @param {string[]} groupsId Array of group IDs
 * @param {Date} startDate Starting date
 * @param {Date} endDate Ending date
 * @returns {Promise<any[]>} Flattened list of events
 */
export async function fetchEventsInChunks(groupsId, startDate, endDate) {
  const allEvents = [];
  let currentStart = new Date(startDate);
  // Reset time to start of day for strict chunking
  currentStart.setHours(0, 0, 0, 0);

  while (currentStart < endDate) {
    let currentEnd = new Date(currentStart);

    // Find the next Sunday for the currentEnd
    const dayOfWeek = currentEnd.getDay();
    // 0 is Sunday, 1 is Monday... If not Sunday, add days to reach Sunday
    const daysUntilSunday = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;

    currentEnd.setDate(currentEnd.getDate() + daysUntilSunday);
    currentEnd.setHours(23, 59, 59, 999);

    if (currentEnd > endDate) {
      currentEnd = new Date(endDate);
    }

    const chunkEvents = await fetchTimeTable(
      groupsId,
      currentStart,
      currentEnd,
    );
    allEvents.push(...chunkEvents);

    // Move to next chunk (starts on the following Monday at midnight)
    currentStart = new Date(currentEnd);
    currentStart.setDate(currentStart.getDate() + 1);
    currentStart.setHours(0, 0, 0, 0);
  }

  return allEvents;
}

export async function fetchReservationDetails(reservationId) {
  if (!reservationId) {
    throw new Error("No reservationId provided");
  }

  try {
    const authToken = getAuth();
    if (!authToken) {
      throw new Error("No auth token available");
    }

    const response = await fetch(
      `https://zeus.ionis-it.com/api/reservation/${reservationId}/details`,
      {
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      },
    );

    if (!response.ok) {
      throw new Error(`API error: ${response.status}`);
    }

    return await response.json();
  } catch (error) {
    console.error("Error fetching reservation details:", error);
    throw error;
  }
}

async function fetchZeusJson(path) {
  const authToken = getAuth();
  const response = await fetch(`https://zeus.ionis-it.com${path}`, {
    headers: {
      Authorization: `Bearer ${authToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(`API error: ${response.status}`);
  }

  return response.json();
}

/**
 * Every room known to Zeus: { id, name, capacity, idRoomType, idLocation,
 * isVisible }.
 */
export function fetchRooms() {
  return fetchZeusJson("/api/room");
}

/**
 * Campus / building tree: { id, idParent, name, path } ("kb.voltaire"…).
 */
export function fetchLocations() {
  return fetchZeusJson("/api/location");
}

export async function fetchCalendarExportToken() {
  const login = getZeusLoginFromAuth();

  const authToken = getAuth();
  if (!authToken) {
    throw new Error("No auth token available");
  }

  const response = await fetch(CALENDAR_EXPORT_PROFILE_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${authToken}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/plain, */*",
      "Accept-Encoding": "gzip, deflate, br, zstd",
    },
    body: `"${login}"`,
  });

  if (!response.ok) {
    throw new Error(`API error: ${response.status}`);
  }

  const profile = await response.json();
  if (!profile?.token) {
    throw new Error("No export token returned by UserProfile");
  }

  return profile.token;
}

export function buildCalendarExportLink(groupId, token) {
  return `https://zeus.ionis-it.com/api/group/${groupId}/ics/${token}`;
}

function getColorForEventType(type) {
  const typeColors = {
    "CourseType.Lecture": "#AF52DE",
    "CourseType.Practice": "#007AFF",
    "CourseType.Conference": "#30B0C7",
    "CourseType.Workshop": "#34C759",
    "CourseType.TD": "#FF2D55",
    "CourseType.Permanence": "#FF9500",
    "CourseType.Exam": "#FF3B30",
    "CourseType.FollowUp": "#5856D6",
  };

  return typeColors[type] || "#AF52DE";
}

// Transform API data to calendar events
export function transformApiDataToEvents(apiData) {
  if (!apiData || !Array.isArray(apiData)) return [];

  return apiData.map((item, index) => {
    const teachersList =
      item.teachers && item.teachers.length > 0
        ? item.teachers
            .map((t) =>
              typeof t === "string"
                ? t
                : t.firstname && t.name
                  ? `${t.firstname} ${t.name}`
                  : t.name || t.firstname || "",
            )
            .map((name) => name.trim())
            .filter(Boolean)
        : item.teacher
          ? (Array.isArray(item.teacher) ? item.teacher : item.teacher.split(","))
              .map((t) => t.trim())
              .filter(Boolean)
          : [];

    return {
      id: item.idReservation || item.id || index,
      title: item.name || item.title || "Sans titre",
      start: new Date(item.startDate || item.start),
      end: new Date(item.endDate || item.end),
      color: getColorForEventType(item.typeName),
      description: item.description || "",
      location: item.rooms ? item.rooms.map((r) => r.name).join(", ") : "",
      teacher: teachersList.join(", "),
      teachers: teachersList,
      type: item.typeName || "",
      groups: item.groups ? item.groups.map((g) => g.name) : [],
      rooms: item.rooms || [],
      isOnline: item.isOnline || false,
    };
  });
}

// Generate random color for events
function getRandomColor() {
  const colors = [
    "#7C3AED",
    "#3B82F6",
    "#F97316",
    "#8B5CF6",
    "#6366F1",
    "#10B981",
    "#EF4444",
  ];
  return colors[Math.floor(Math.random() * colors.length)];
}

// Get user groups from localStorage or default
export function getUserGroups() {
  try {
    const groupsData = localStorage.getItem("ZEUS-groupHierarchy");

    if (!groupsData) throw new Error("No group data");

    // The idea is to gather all objects in value
    // each object will have a value group, and an id : id is group id
    // go fetch all the tree

    let groups = JSON.parse(groupsData);
    let allGroups = [];

    function traverse(group, path = "") {
      allGroups.push({ ...group, path });
      if (group.children && Array.isArray(group.children)) {
        group.children.forEach((child) =>
          traverse(
            child,
            group.name !== "0"
              ? path
                ? `${path}/${group.name}`
                : String(group.name)
              : path,
          ),
        );
      }
    }

    // Don't pass forEach's index as the initial path
    groups.values.forEach((group) => traverse(group));

    return allGroups;
  } catch (error) {
    console.error("Error getting user groups:", error);
  }

  // Return empty array if no groups found
  return [];
}

export function getGroup(groupId) {
  const groups = getUserGroups();
  return groups.find((group) => group.id === groupId);
}

export function getGroupName(groupId) {
  const group = getGroup(groupId);
  return group ? group.name : "Unknown Group";
}

function getGroupsFromRealZeus() {
  const savedGroup = localStorage.getItem("ZEUS-PREFERRED");
  const parsedGroup = JSON.parse(savedGroup);

  if (parsedGroup && parsedGroup.id) {
    saveSelectedGroups([parsedGroup.id]);
    return [parsedGroup.id];
  }

  return null;
}

export function getSavedGroups() {
  const savedGroup = localStorage.getItem("better-zeus-saved-group");
  if (!savedGroup) {
    // Try to get groups from real Zeus if not found in our storage
    // Will convert the saved group to our format and save it in our storage for future use
    const zeusGroups = getGroupsFromRealZeus();
    if (zeusGroups) {
      return zeusGroups;
    }
  }

  return JSON.parse(savedGroup);
}

export function saveSelectedGroups(groups) {
  localStorage.setItem("better-zeus-saved-group", JSON.stringify(groups));
}

export function getSavedView() {
  const savedView = localStorage.getItem("better-zeus-calendar-view");
  return savedView || "week";
}

export function saveView(view) {
  localStorage.setItem("better-zeus-calendar-view", view);
}

export function getEnabledGroups() {
  const enabledGroups = localStorage.getItem("better-zeus-enabled-groups");
  return enabledGroups ? JSON.parse(enabledGroups) : null;
}

export function saveEnabledGroups(groups) {
  localStorage.setItem("better-zeus-enabled-groups", JSON.stringify(groups));
}

export function logout() {
  localStorage.removeItem("ZEUS-AUTH");
  window.location.reload();
}
