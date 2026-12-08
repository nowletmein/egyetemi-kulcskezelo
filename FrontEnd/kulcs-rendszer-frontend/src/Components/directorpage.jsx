import { useCallback, useEffect, useState } from "react";
import { request } from "../api.js";
import ErrorToast from "./errorToast.jsx";

const AUDIT_LOG_PAGE_SIZE = 50;
const AUDIT_LOG_EXPORT_PAGE_SIZE = 100;
const REPORT_PAGE_SIZE = 20;

function getLocalDateBoundaryUtc(date, dayOffset = 0) {
  const boundary = new Date(`${date}T00:00:00`);
  boundary.setDate(boundary.getDate() + dayOffset);
  return boundary.toISOString();
}

function toDateTimeLocalValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function toUtcTimestamp(dateTime) {
  return new Date(dateTime).toISOString();
}

const WEEK_OPTION_COUNT = 12;

function toDateInputValue(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(dateValue, days) {
  const date = new Date(`${dateValue}T00:00:00`);
  date.setDate(date.getDate() + days);
  return toDateInputValue(date);
}

function getRecentWeekStarts() {
  const monday = new Date();
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return Array.from({ length: WEEK_OPTION_COUNT }, (_, index) =>
    addDays(toDateInputValue(monday), -7 * index),
  );
}

function formatReportDate(value, options = { dateStyle: "medium" }) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Ismeretlen dátum"
    : new Intl.DateTimeFormat("hu-HU", options).format(date);
}

function formatWeekLabel(weekStart) {
  const start = new Date(`${weekStart}T00:00:00`);
  const end = new Date(`${addDays(weekStart, 6)}T00:00:00`);
  return `${formatReportDate(start)} – ${formatReportDate(end)}`;
}

const TRAFFIC_CHART_SERIES = [
  {
    key: "bookingCount",
    label: "Foglalások",
    className: "report-chart-bar--bookings",
  },
  {
    key: "noShowCount",
    label: "Meg nem jelent",
    className: "report-chart-bar--no-shows",
  },
  {
    key: "keyPickupCount",
    label: "Kulcskiadások",
    className: "report-chart-bar--pickups",
  },
];

function ReportViewToggle({ view, onChange, label }) {
  return (
    <div className="report-view-toggle" role="group" aria-label={label}>
      <button
        type="button"
        className="admin-button"
        aria-pressed={view === "table"}
        onClick={() => onChange("table")}
      >
        Táblázat
      </button>
      <button
        type="button"
        className="admin-button"
        aria-pressed={view === "chart"}
        onClick={() => onChange("chart")}
      >
        Grafikon
      </button>
    </div>
  );
}

function ReportAggregationToggle({ value, onChange, label }) {
  return (
    <div className="report-view-toggle" role="group" aria-label={label}>
      <button
        type="button"
        className="admin-button"
        aria-pressed={value === "daily"}
        onClick={() => onChange("daily")}
      >
        Napi bontás
      </button>
      <button
        type="button"
        className="admin-button"
        aria-pressed={value === "weekly"}
        onClick={() => onChange("weekly")}
      >
        Heti összesítés
      </button>
    </div>
  );
}

function TrafficChart({ periods, label }) {
  const maxValue = Math.max(
    1,
    ...periods.flatMap((period) =>
      TRAFFIC_CHART_SERIES.map((series) =>
        Math.max(0, Number(period[series.key]) || 0),
      ),
    ),
  );

  return (
    <div className="report-chart" role="group" aria-label={label}>
      <div className="report-chart-legend" aria-label="Jelmagyarázat">
        {TRAFFIC_CHART_SERIES.map((series) => (
          <span key={series.key}>
            <i
              className={`report-chart-dot ${series.className}`}
              aria-hidden="true"
            />
            {series.label}
          </span>
        ))}
      </div>
      {periods.map((period, index) => (
        <article
          className={`report-chart-period${period.isTotal ? " report-chart-period--total" : ""}${period.isSummary ? " report-chart-period--summary" : ""}`}
          key={period.periodStart ?? `period-${index}`}
        >
          <h3>
            {period.label ??
              formatReportDate(period.periodStart, {
                dateStyle: "medium",
                timeStyle:
                  typeof period.periodStart === "string" &&
                  period.periodStart.includes("T")
                    ? "short"
                    : undefined,
              })}
          </h3>
          <div className="report-chart-series-list">
            {TRAFFIC_CHART_SERIES.map((series) => {
              const value = Math.max(0, Number(period[series.key]) || 0);
              return (
                <div className="report-chart-series" key={series.key}>
                  <span>{series.label}</span>
                  <div className="report-chart-track" aria-hidden="true">
                    <span
                      className={`report-chart-bar ${series.className}`}
                      style={{ width: `${(value / maxValue) * 100}%` }}
                    />
                  </div>
                  <strong>{value}</strong>
                </div>
              );
            })}
          </div>
        </article>
      ))}
    </div>
  );
}

function UtilizationChart({ rooms }) {
  return (
    <div
      className="report-chart utilization-chart"
      role="list"
      aria-label="Teremkihasználtsági grafikon"
    >
      {rooms.map((room) => {
        const utilization = Math.max(0, Number(room.utilizationPercent) || 0);
        return (
          <div
            className="utilization-chart-row"
            role="listitem"
            key={room.roomId}
          >
            <div className="utilization-chart-heading">
              <strong>{room.roomName}</strong>
              <small>{room.roomId}</small>
              <b>{utilization}%</b>
            </div>
            <div
              className="report-chart-track"
              role="img"
              aria-label={`${room.roomName}: ${utilization}% kihasználtság`}
            >
              <span
                className="report-chart-bar report-chart-bar--utilization"
                style={{ width: `${Math.min(100, utilization)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

async function loadTraffic(fromDate, dayCount) {
  const query = new URLSearchParams({
    from: getLocalDateBoundaryUtc(fromDate),
    to: getLocalDateBoundaryUtc(fromDate, dayCount),
    groupBy: "day",
  });
  const result = await request(`/reports/traffic?${query}`);
  if (!result || !Array.isArray(result.periods)) {
    throw new Error("A forgalmi kimutatás API-válasza érvénytelen formátumú.");
  }
  return result.periods;
}

function formatDifference(value, compareValue) {
  const difference = value - compareValue;
  return difference > 0 ? `+${difference}` : String(difference);
}

function sumTraffic(periods) {
  return periods.reduce(
    (total, period) => ({
      bookingCount: total.bookingCount + period.bookingCount,
      noShowCount: total.noShowCount + period.noShowCount,
      keyPickupCount: total.keyPickupCount + period.keyPickupCount,
    }),
    { bookingCount: 0, noShowCount: 0, keyPickupCount: 0 },
  );
}

function aggregateTrafficByWeek(periods) {
  return Array.from({ length: Math.ceil(periods.length / 7) }, (_, index) => {
    const weekPeriods = periods.slice(index * 7, index * 7 + 7);
    const firstPeriod = weekPeriods[0];
    const lastPeriod = weekPeriods[weekPeriods.length - 1];
    return {
      ...sumTraffic(weekPeriods),
      periodStart: `week-${index + 1}-${firstPeriod.periodStart}`,
      label: `${index + 1}. hét (${formatReportDate(firstPeriod.periodStart)} – ${formatReportDate(lastPeriod.periodStart)})`,
      isSummary: true,
    };
  });
}

function exportCsv(filename, headers, rows) {
  const escapeValue = (value) => {
    let text = value === null || value === undefined ? "" : String(value);
    if (typeof value === "string" && /^[\t\r ]*[=+\-@]/.test(text)) {
      text = `'${text}`;
    }
    return `"${text.replace(/"/g, '""')}"`;
  };
  const content = `\uFEFF${[headers, ...rows]
    .map((row) => row.map(escapeValue).join(";"))
    .join("\r\n")}`;
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function formatAuditTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Ismeretlen időpont"
    : new Intl.DateTimeFormat("hu-HU", {
        dateStyle: "medium",
        timeStyle: "medium",
      }).format(date);
}

const AUDIT_CSV_HEADERS = [
  "Időpont",
  "Felhasználó",
  "Azonosító",
  "Szerepkör",
  "HTTP művelet",
  "Útvonal",
  "Státusz",
  "Kliensadat",
  "Időtartam (ms)",
];

function toAuditCsvRow(entry) {
  return [
    entry.occurredAtUtc,
    entry.userName,
    entry.userId,
    entry.roles,
    entry.method,
    entry.path,
    entry.statusCode,
    entry.userAgent,
    entry.durationMilliseconds,
  ];
}

function createAuditLogQuery(filters, page, pageSize, toUtcExclusiveOverride) {
  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });

  if (filters.fromDateTime) {
    query.set("fromUtc", toUtcTimestamp(filters.fromDateTime));
  }
  if (filters.toDateTime) {
    query.set("toUtcExclusive", toUtcTimestamp(filters.toDateTime));
  }
  if (filters.userId) query.set("userId", filters.userId);
  if (filters.method) query.set("method", filters.method);
  if (filters.statusCode) query.set("statusCode", filters.statusCode);
  if (toUtcExclusiveOverride) {
    query.set("toUtcExclusive", toUtcExclusiveOverride);
  }

  return query;
}

function validateAuditLogPage(result) {
  if (
    !result ||
    !Array.isArray(result.items) ||
    !Number.isInteger(result.totalCount) ||
    result.totalCount < 0
  ) {
    throw new Error("Az auditnapló API-válasza érvénytelen formátumú.");
  }
  return result;
}

async function loadAllAuditLogEntries(filters, onProgress) {
  const exportStartedAt = new Date();
  const requestedTo = filters.toDateTime ? new Date(filters.toDateTime) : null;
  const exportTo =
    requestedTo && requestedTo < exportStartedAt
      ? requestedTo
      : exportStartedAt;
  const toUtcExclusive = exportTo.toISOString();
  const firstQuery = createAuditLogQuery(
    filters,
    1,
    AUDIT_LOG_EXPORT_PAGE_SIZE,
    toUtcExclusive,
  );
  const firstPage = validateAuditLogPage(
    await request(`/audit-log?${firstQuery}`),
  );
  const entries = [...firstPage.items];
  const totalCount = firstPage.totalCount;
  const pageCount = Math.ceil(totalCount / AUDIT_LOG_EXPORT_PAGE_SIZE);
  onProgress(entries.length, totalCount);

  for (let page = 2; page <= pageCount; page += 1) {
    const query = createAuditLogQuery(
      filters,
      page,
      AUDIT_LOG_EXPORT_PAGE_SIZE,
      toUtcExclusive,
    );
    const result = validateAuditLogPage(await request(`/audit-log?${query}`));
    if (result.totalCount !== totalCount) {
      throw new Error(
        "A napló exportálás közben megváltozott. Próbáld újra az exportot.",
      );
    }
    entries.push(...result.items);
    onProgress(entries.length, totalCount);
  }

  if (entries.length !== totalCount) {
    throw new Error(
      "Nem sikerült a napló minden sorát lekérni. Próbáld újra az exportot.",
    );
  }

  return entries;
}

export default function DirectorPage() {
  const [summary, setSummary] = useState({
    buildings: 0,
    floors: 0,
    rooms: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshCount, setRefreshCount] = useState(0);
  const [auditFilters, setAuditFilters] = useState({
    fromDateTime: "",
    toDateTime: "",
    userId: "",
    method: "",
    statusCode: "",
  });
  const [appliedAuditFilters, setAppliedAuditFilters] = useState(auditFilters);
  const [auditPage, setAuditPage] = useState(1);
  const [auditRefreshCount, setAuditRefreshCount] = useState(0);
  const [auditLog, setAuditLog] = useState({
    items: [],
    totalCount: 0,
    page: 1,
    pageSize: AUDIT_LOG_PAGE_SIZE,
  });
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditError, setAuditError] = useState("");
  const [auditExportLoading, setAuditExportLoading] = useState(false);
  const [auditExportProgress, setAuditExportProgress] = useState("");
  const [auditExportError, setAuditExportError] = useState("");
  const [auditUsers, setAuditUsers] = useState([]);
  const [trafficRangeFilters, setTrafficRangeFilters] = useState(() => {
    const to = new Date();
    const from = new Date(to);
    from.setDate(from.getDate() - 6);
    from.setHours(0, 0, 0, 0);
    return {
      fromDateTime: toDateTimeLocalValue(from),
      toDateTime: toDateTimeLocalValue(to),
    };
  });
  const [appliedTrafficRangeFilters, setAppliedTrafficRangeFilters] =
    useState(trafficRangeFilters);
  const [trafficRange, setTrafficRange] = useState(null);
  const [trafficRangeLoading, setTrafficRangeLoading] = useState(false);
  const [trafficRangeError, setTrafficRangeError] = useState("");
  const [trafficRangePage, setTrafficRangePage] = useState(1);
  const [utilizationPage, setUtilizationPage] = useState(1);
  const [weekOptions] = useState(getRecentWeekStarts);
  const [dailyDate, setDailyDate] = useState(() =>
    toDateInputValue(new Date()),
  );
  const [daily, setDaily] = useState(null);
  const [compareDate, setCompareDate] = useState("");
  const [compareDaily, setCompareDaily] = useState(null);
  const [dailyError, setDailyError] = useState("");
  const [dailyView, setDailyView] = useState("table");
  const [weekStart, setWeekStart] = useState(weekOptions[0]);
  const [weekly, setWeekly] = useState(null);
  const [weeklyError, setWeeklyError] = useState("");
  const [weeklyView, setWeeklyView] = useState("table");
  const [weeklyGranularity, setWeeklyGranularity] = useState("daily");
  const [trafficRangeView, setTrafficRangeView] = useState("table");
  const [trafficRangeGranularity, setTrafficRangeGranularity] =
    useState("daily");
  const [utilizationView, setUtilizationView] = useState("table");
  const [utilizationFilters, setUtilizationFilters] = useState(() => {
    const to = new Date();
    const from = new Date(to);
    from.setDate(from.getDate() - 29);
    from.setHours(0, 0, 0, 0);
    return {
      fromDateTime: toDateTimeLocalValue(from),
      toDateTime: toDateTimeLocalValue(to),
    };
  });
  const [appliedUtilizationFilters, setAppliedUtilizationFilters] =
    useState(utilizationFilters);
  const [utilization, setUtilization] = useState(null);
  const [utilizationLoading, setUtilizationLoading] = useState(true);
  const [utilizationError, setUtilizationError] = useState("");
  const [utilizationSearch, setUtilizationSearch] = useState("");

  const loadSummary = useCallback(async () => {
    const [buildingsResult, floorsResult, roomsResult] =
      await Promise.allSettled([
        request("/Building/getall"),
        request("/Floor/getall"),
        request("/Room/getall"),
      ]);

    const errors = [];
    const nextSummary = {};
    for (const [label, result, key] of [
      ["épületek", buildingsResult, "buildings"],
      ["emeletek", floorsResult, "floors"],
      ["termek", roomsResult, "rooms"],
    ]) {
      if (result.status === "fulfilled" && Array.isArray(result.value)) {
        nextSummary[key] = result.value.length;
      } else {
        nextSummary[key] = 0;
        errors.push(
          result.status === "rejected"
            ? `A(z) ${label} betöltése nem sikerült: ${result.reason.message}`
            : `A(z) ${label} API-válasza érvénytelen formátumú.`,
        );
      }
    }

    return { summary: nextSummary, error: errors.join(" ") };
  }, []);

  useEffect(() => {
    let cancelled = false;

    loadSummary().then(({ summary: nextSummary, error: nextError }) => {
      if (cancelled) return;

      setSummary(nextSummary);
      setError(nextError);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [loadSummary, refreshCount]);

  useEffect(() => {
    let cancelled = false;
    const query = createAuditLogQuery(
      appliedAuditFilters,
      auditPage,
      AUDIT_LOG_PAGE_SIZE,
    );

    request(`/audit-log?${query}`)
      .then((result) => {
        const page = validateAuditLogPage(result);
        if (!cancelled) setAuditLog(page);
      })
      .catch((requestError) => {
        if (cancelled) return;
        setAuditLog({
          items: [],
          totalCount: 0,
          page: auditPage,
          pageSize: AUDIT_LOG_PAGE_SIZE,
        });
        setAuditError(
          `Az auditnapló betöltése nem sikerült: ${requestError.message}`,
        );
      })
      .finally(() => {
        if (!cancelled) setAuditLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [appliedAuditFilters, auditPage, auditRefreshCount]);

  useEffect(() => {
    let cancelled = false;

    request("/audit-log/users")
      .then((result) => {
        if (!cancelled && Array.isArray(result)) setAuditUsers(result);
      })
      .catch(() => {
        if (!cancelled) setAuditUsers([]);
      });

    return () => {
      cancelled = true;
    };
  }, [auditRefreshCount]);

  useEffect(() => {
    if (!dailyDate) return undefined;
    let cancelled = false;

    Promise.all([
      loadTraffic(dailyDate, 1),
      compareDate ? loadTraffic(compareDate, 1) : null,
    ])
      .then(([periods, comparePeriods]) => {
        if (cancelled) return;
        setDaily(sumTraffic(periods));
        setCompareDaily(comparePeriods ? sumTraffic(comparePeriods) : null);
        setDailyError("");
      })
      .catch((requestError) => {
        if (cancelled) return;
        setDaily(null);
        setCompareDaily(null);
        setDailyError(
          `A napi kimutatás betöltése nem sikerült: ${requestError.message}`,
        );
      });

    return () => {
      cancelled = true;
    };
  }, [dailyDate, compareDate]);

  useEffect(() => {
    let cancelled = false;

    loadTraffic(weekStart, 7)
      .then((periods) => {
        if (cancelled) return;
        setWeekly(periods);
        setWeeklyError("");
      })
      .catch((requestError) => {
        if (cancelled) return;
        setWeekly(null);
        setWeeklyError(
          `A heti kimutatás betöltése nem sikerült: ${requestError.message}`,
        );
      });

    return () => {
      cancelled = true;
    };
  }, [weekStart]);

  useEffect(() => {
    let cancelled = false;

    const loadTrafficRange = async () => {
      setTrafficRangeLoading(true);
      setTrafficRangeError("");
      try {
        const from = new Date(appliedTrafficRangeFilters.fromDateTime);
        const to = new Date(appliedTrafficRangeFilters.toDateTime);
        if (
          Number.isNaN(from.getTime()) ||
          Number.isNaN(to.getTime()) ||
          from >= to
        ) {
          throw new Error(
            "A kezdő időpontnak korábbinak kell lennie a záró időpontnál.",
          );
        }

        const query = new URLSearchParams({
          from: from.toISOString(),
          to: to.toISOString(),
          groupBy: "day",
        });
        const result = await request(`/reports/traffic?${query}`);
        if (!result || !Array.isArray(result.periods)) {
          throw new Error("A forgalmi riport válasza érvénytelen formátumú.");
        }
        if (!cancelled) setTrafficRange(result.periods);
      } catch (requestError) {
        if (!cancelled) {
          setTrafficRange(null);
          setTrafficRangeError(
            `Az időszakos forgalmi riport betöltése nem sikerült: ${requestError.message}`,
          );
        }
      } finally {
        if (!cancelled) setTrafficRangeLoading(false);
      }
    };

    loadTrafficRange();
    return () => {
      cancelled = true;
    };
  }, [appliedTrafficRangeFilters]);

  useEffect(() => {
    let cancelled = false;
    const query = new URLSearchParams({
      from: toUtcTimestamp(appliedUtilizationFilters.fromDateTime),
      to: toUtcTimestamp(appliedUtilizationFilters.toDateTime),
    });

    request(`/reports/utilization?${query}`)
      .then((result) => {
        if (!result || !Array.isArray(result.rooms)) {
          throw new Error("A riport API-válasza érvénytelen formátumú.");
        }
        if (!cancelled) setUtilization(result);
      })
      .catch((requestError) => {
        if (cancelled) return;
        setUtilization(null);
        setUtilizationError(
          `A kihasználtsági riport betöltése nem sikerült: ${requestError.message}`,
        );
      })
      .finally(() => {
        if (!cancelled) setUtilizationLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [appliedUtilizationFilters]);

  const weeklyTotal = weekly ? sumTraffic(weekly) : null;
  const weeklyTotalChartPeriods = weekly
    ? [
        {
          ...weeklyTotal,
          periodStart: "weekly-total",
          label: "Heti összesen",
          isTotal: true,
        },
      ]
    : [];
  const dailyChartPeriods = [
    ...(daily ? [{ ...daily, periodStart: `${dailyDate}T00:00:00` }] : []),
    ...(compareDaily
      ? [{ ...compareDaily, periodStart: `${compareDate}T00:00:00` }]
      : []),
  ];
  const normalizedSearch = utilizationSearch.trim().toLocaleLowerCase("hu");
  const visibleRooms = (utilization?.rooms ?? []).filter(
    (room) =>
      !normalizedSearch ||
      room.roomName.toLocaleLowerCase("hu").includes(normalizedSearch) ||
      room.roomId.toLocaleLowerCase("hu").includes(normalizedSearch),
  );
  const utilizationPageCount = Math.max(
    1,
    Math.ceil(visibleRooms.length / REPORT_PAGE_SIZE),
  );
  const pagedUtilizationRooms = visibleRooms.slice(
    (utilizationPage - 1) * REPORT_PAGE_SIZE,
    utilizationPage * REPORT_PAGE_SIZE,
  );
  const trafficRangePeriods = trafficRange ?? [];
  const aggregatedTrafficRangePeriods =
    aggregateTrafficByWeek(trafficRangePeriods);
  const displayedTrafficRangePeriods =
    trafficRangeView === "chart" && trafficRangeGranularity === "weekly"
      ? aggregatedTrafficRangePeriods
      : trafficRangePeriods;
  const trafficRangePageCount = Math.max(
    1,
    Math.ceil(displayedTrafficRangePeriods.length / REPORT_PAGE_SIZE),
  );
  const pagedTrafficRange = displayedTrafficRangePeriods.slice(
    (trafficRangePage - 1) * REPORT_PAGE_SIZE,
    trafficRangePage * REPORT_PAGE_SIZE,
  );

  const exportFullAuditLog = async () => {
    setAuditExportLoading(true);
    setAuditExportError("");
    setAuditExportProgress("A teljes napló összegyűjtése...");

    try {
      const entries = await loadAllAuditLogEntries(
        appliedAuditFilters,
        (loadedCount, totalCount) => {
          setAuditExportProgress(
            `Összegyűjtött események: ${loadedCount.toLocaleString("hu-HU")} / ${totalCount.toLocaleString("hu-HU")}`,
          );
        },
      );
      exportCsv(
        `auditnaplo-teljes-${new Date().toISOString().slice(0, 10)}.csv`,
        AUDIT_CSV_HEADERS,
        entries.map(toAuditCsvRow),
      );
    } catch (requestError) {
      setAuditExportError(
        `A teljes napló exportja nem sikerült: ${requestError.message}`,
      );
    } finally {
      setAuditExportLoading(false);
      setAuditExportProgress("");
    }
  };

  const refreshSummary = () => {
    setLoading(true);
    setError("");
    setRefreshCount((count) => count + 1);
  };

  return (
    <main className="admin-page director-page">
      <ErrorToast message={error} onDismiss={() => setError("")} />
      <header className="admin-heading">
        <div>
          <p className="admin-eyebrow">VEZETŐI ÁTTEKINTÉS</p>
          <h1>Üzemeltetési igazgató</h1>
          <p className="admin-intro">
            Épületek és termek áttekintése, riportok és auditinformációk.
          </p>
        </div>
        <button
          type="button"
          className="admin-button"
          onClick={refreshSummary}
          disabled={loading}
        >
          {loading ? "Betöltés..." : "Adatok frissítése"}
        </button>
      </header>

      <section className="director-metrics" aria-label="Létesítményadatok">
        {[
          ["Épületek", summary.buildings],
          ["Emeletek", summary.floors],
          ["Termek", summary.rooms],
        ].map(([label, count]) => (
          <article className="admin-panel director-metric" key={label}>
            <p className="admin-eyebrow">{label.toLocaleUpperCase("hu")}</p>
            <strong>{loading ? "—" : count}</strong>
            <span>nyilvántartott elem</span>
          </article>
        ))}
      </section>

      <section className="admin-panel director-report">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">FORGALMI KIMUTATÁS</p>
            <h2>Napi forgalom</h2>
          </div>
          <div className="director-report-pickers">
            <label className="director-report-picker">
              Nap
              <input
                type="date"
                value={dailyDate}
                max={toDateInputValue(new Date())}
                onChange={(event) => setDailyDate(event.target.value)}
              />
            </label>
            <label className="director-report-picker">
              Összehasonlítás ezzel a nappal
              <input
                type="date"
                value={compareDate}
                max={toDateInputValue(new Date())}
                onChange={(event) => setCompareDate(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="admin-button"
              onClick={() =>
                exportCsv(
                  `forgalom-napi-${dailyDate}.csv`,
                  [
                    "Dátum",
                    "Foglalások",
                    "Meg nem jelent",
                    "Kulcskiadások",
                    "Összehasonlított nap",
                    "Összehasonlított foglalások",
                    "Összehasonlított meg nem jelent",
                    "Összehasonlított kulcskiadások",
                  ],
                  [
                    [
                      dailyDate,
                      daily.bookingCount,
                      daily.noShowCount,
                      daily.keyPickupCount,
                      compareDate,
                      compareDaily?.bookingCount,
                      compareDaily?.noShowCount,
                      compareDaily?.keyPickupCount,
                    ],
                  ],
                )
              }
              disabled={!daily}
            >
              CSV export
            </button>
          </div>
        </div>
        <p className="director-report-help">
          A kiválasztott naptári nap összesítése. Válassz másik napot, vagy add
          meg az összehasonlítás napját.
        </p>
        {dailyError && (
          <p className="audit-log-error" role="alert">
            {dailyError}
          </p>
        )}
        <ReportViewToggle
          view={dailyView}
          onChange={setDailyView}
          label="Napi forgalom nézete"
        />
        {dailyView === "chart" ? (
          dailyChartPeriods.length ? (
            <TrafficChart
              periods={dailyChartPeriods}
              label="Napi forgalmi grafikon"
            />
          ) : (
            <p className="admin-empty">A grafikon betöltése folyamatban van.</p>
          )
        ) : (
          <div className="director-metrics" aria-live="polite">
            {[
              ["Foglalások", "bookingCount", "director-metric--bookings"],
              ["Meg nem jelent", "noShowCount", "director-metric--no-shows"],
              ["Kulcskiadások", "keyPickupCount", "director-metric--pickups"],
            ].map(([label, field, colorClass]) => (
              <article
                className={`admin-panel director-metric ${colorClass}`}
                key={label}
              >
                <p className="admin-eyebrow">{label.toLocaleUpperCase("hu")}</p>
                <strong>{daily?.[field] ?? "—"}</strong>
                <span>
                  {dailyDate
                    ? formatReportDate(`${dailyDate}T00:00:00`, {
                        dateStyle: "full",
                      })
                    : "Válassz napot"}
                </span>
                {daily && compareDaily && (
                  <span className="director-compare">
                    {formatReportDate(`${compareDate}T00:00:00`)}:{" "}
                    {compareDaily[field]}, eltérés:{" "}
                    {formatDifference(daily[field], compareDaily[field])}
                  </span>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="admin-panel director-report">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">FORGALMI KIMUTATÁS</p>
            <h2>Heti forgalom</h2>
          </div>
          <div className="director-report-pickers">
            <label className="director-report-picker">
              Hét
              <select
                value={weekStart}
                onChange={(event) => setWeekStart(event.target.value)}
              >
                {weekOptions.map((option) => (
                  <option key={option} value={option}>
                    {formatWeekLabel(option)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="admin-button"
              onClick={() =>
                exportCsv(
                  `forgalom-heti-${weekStart}.csv`,
                  ["Nap", "Foglalások", "Meg nem jelent", "Kulcskiadások"],
                  [
                    ...weekly.map((period) => [
                      period.periodStart,
                      period.bookingCount,
                      period.noShowCount,
                      period.keyPickupCount,
                    ]),
                    [
                      "Heti összesen",
                      weeklyTotal.bookingCount,
                      weeklyTotal.noShowCount,
                      weeklyTotal.keyPickupCount,
                    ],
                  ],
                )
              }
              disabled={!weekly}
            >
              CSV export
            </button>
          </div>
        </div>
        <p className="director-report-help">
          A táblázat a hét napjait mutatja külön sorokban. A grafikonon
          válthatsz a napi bontás és a heti összesítés között.
        </p>
        {weeklyError && (
          <p className="audit-log-error" role="alert">
            {weeklyError}
          </p>
        )}
        <ReportViewToggle
          view={weeklyView}
          onChange={setWeeklyView}
          label="Heti forgalom nézete"
        />
        {!weekly ? (
          <p className="admin-empty">Heti kimutatás betöltése...</p>
        ) : weeklyView === "chart" ? (
          <>
            <ReportAggregationToggle
              value={weeklyGranularity}
              onChange={setWeeklyGranularity}
              label="Heti forgalom bontása"
            />
            <TrafficChart
              periods={
                weeklyGranularity === "weekly"
                  ? weeklyTotalChartPeriods
                  : weekly
              }
              label={
                weeklyGranularity === "weekly"
                  ? "Heti forgalom összesítése"
                  : "Heti forgalom napi bontása"
              }
            />
          </>
        ) : (
          <div className="audit-log-table-wrap" aria-live="polite">
            <table className="audit-log-table">
              <thead>
                <tr>
                  <th scope="col">Nap</th>
                  <th scope="col">Foglalások</th>
                  <th scope="col">Meg nem jelent</th>
                  <th scope="col">Kulcskiadások</th>
                </tr>
              </thead>
              <tbody>
                {weekly.map((period) => (
                  <tr key={period.periodStart}>
                    <td>
                      {formatReportDate(period.periodStart, {
                        weekday: "long",
                        month: "short",
                        day: "numeric",
                      })}
                    </td>
                    <td>{period.bookingCount}</td>
                    <td>{period.noShowCount}</td>
                    <td>{period.keyPickupCount}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Heti összesen</th>
                  <th>{weeklyTotal.bookingCount}</th>
                  <th>{weeklyTotal.noShowCount}</th>
                  <th>{weeklyTotal.keyPickupCount}</th>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="admin-panel director-report">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">FORGALMI KIMUTATÁS</p>
            <h2>Forgalom tetszőleges időszakra</h2>
          </div>
          <button
            type="button"
            className="admin-button"
            onClick={() =>
              exportCsv(
                `forgalom-idoszak-${appliedTrafficRangeFilters.fromDateTime.replace(/[^0-9]/g, "")}.csv`,
                [
                  "Időszak kezdete",
                  "Foglalások",
                  "Meg nem jelent",
                  "Kulcskiadások",
                ],
                trafficRangePeriods.map((period) => [
                  period.periodStart,
                  period.bookingCount,
                  period.noShowCount,
                  period.keyPickupCount,
                ]),
              )
            }
            disabled={!trafficRange?.length}
          >
            CSV export
          </button>
        </div>
        <p className="director-report-help">
          Add meg a kezdő és záró időpontot. A záró időpont már nem része a
          vizsgált időszaknak. A grafikonon a napi bontás mellett heti
          összesítést is választhatsz.
        </p>
        <form
          className="audit-log-filters"
          onSubmit={(event) => {
            event.preventDefault();
            const from = new Date(trafficRangeFilters.fromDateTime);
            const to = new Date(trafficRangeFilters.toDateTime);
            if (
              Number.isNaN(from.getTime()) ||
              Number.isNaN(to.getTime()) ||
              from >= to
            ) {
              setTrafficRangeError(
                "Adj meg érvényes időszakot: a kezdő időpont legyen korábbi a záró időpontnál.",
              );
              return;
            }
            setTrafficRangeLoading(true);
            setTrafficRangeError("");
            setTrafficRangePage(1);
            setAppliedTrafficRangeFilters(trafficRangeFilters);
          }}
        >
          <label>
            Kezdő időpont
            <input
              type="datetime-local"
              required
              value={trafficRangeFilters.fromDateTime}
              onChange={(event) =>
                setTrafficRangeFilters((filters) => ({
                  ...filters,
                  fromDateTime: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Záró időpont
            <input
              type="datetime-local"
              required
              min={trafficRangeFilters.fromDateTime || undefined}
              value={trafficRangeFilters.toDateTime}
              onChange={(event) =>
                setTrafficRangeFilters((filters) => ({
                  ...filters,
                  toDateTime: event.target.value,
                }))
              }
            />
          </label>
          <button type="submit" className="admin-button admin-button-primary">
            Időszak frissítése
          </button>
        </form>
        {trafficRangeError && (
          <p className="audit-log-error" role="alert">
            {trafficRangeError}
          </p>
        )}
        <ReportViewToggle
          view={trafficRangeView}
          onChange={(view) => {
            setTrafficRangeView(view);
            setTrafficRangePage(1);
          }}
          label="Időszakos forgalom nézete"
        />
        {trafficRangeLoading ? (
          <p className="admin-empty">Időszakos kimutatás betöltése...</p>
        ) : !trafficRange ? (
          <p className="admin-empty">Az időszakos kimutatás nem érhető el.</p>
        ) : trafficRange.length === 0 ? (
          <p className="admin-empty">Nincs adat a kiválasztott időszakra.</p>
        ) : trafficRangeView === "chart" ? (
          <>
            <ReportAggregationToggle
              value={trafficRangeGranularity}
              onChange={(granularity) => {
                setTrafficRangeGranularity(granularity);
                setTrafficRangePage(1);
              }}
              label="Időszakos forgalom bontása"
            />
            <TrafficChart
              periods={pagedTrafficRange}
              label={
                trafficRangeGranularity === "weekly"
                  ? "Időszakos forgalom heti összesítése"
                  : "Időszakos forgalom napi bontása"
              }
            />
          </>
        ) : (
          <div className="audit-log-table-wrap" aria-live="polite">
            <table className="audit-log-table">
              <thead>
                <tr>
                  <th scope="col">Nap / időszak kezdete</th>
                  <th scope="col">Foglalások</th>
                  <th scope="col">Meg nem jelent</th>
                  <th scope="col">Kulcskiadások</th>
                </tr>
              </thead>
              <tbody>
                {pagedTrafficRange.map((period) => (
                  <tr key={period.periodStart}>
                    <td>
                      {formatReportDate(period.periodStart, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </td>
                    <td>{period.bookingCount}</td>
                    <td>{period.noShowCount}</td>
                    <td>{period.keyPickupCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {displayedTrafficRangePeriods.length > REPORT_PAGE_SIZE && (
          <div className="audit-log-pagination report-pagination">
            <span className="admin-count">
              {displayedTrafficRangePeriods.length}{" "}
              {trafficRangeView === "chart" &&
              trafficRangeGranularity === "weekly"
                ? "hét"
                : "nap"}{" "}
              · {trafficRangePage} / {trafficRangePageCount}
            </span>
            <div>
              <button
                type="button"
                className="admin-button"
                onClick={() =>
                  setTrafficRangePage((page) => Math.max(1, page - 1))
                }
                disabled={trafficRangePage <= 1}
              >
                Előző
              </button>
              <button
                type="button"
                className="admin-button"
                onClick={() =>
                  setTrafficRangePage((page) =>
                    Math.min(trafficRangePageCount, page + 1),
                  )
                }
                disabled={trafficRangePage >= trafficRangePageCount}
              >
                Következő
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="admin-panel director-report">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">STATISZTIKA</p>
            <h2>Teremkihasználtság</h2>
          </div>
          <button
            type="button"
            className="admin-button"
            onClick={() =>
              exportCsv(
                `teremkihasznaltsag-${appliedUtilizationFilters.fromDateTime.replace(/[^0-9]/g, "")}.csv`,
                [
                  "Terem",
                  "Teremazonosító",
                  "Foglalások",
                  "Meg nem jelent",
                  "Foglalt órák",
                  "Kihasználtság százalék",
                  "Időszak kezdete",
                  "Időszak vége",
                ],
                visibleRooms.map((room) => [
                  room.roomName,
                  room.roomId,
                  room.bookingCount,
                  room.noShowCount,
                  room.bookedHours,
                  room.utilizationPercent,
                  utilization.from,
                  utilization.to,
                ]),
              )
            }
            disabled={!visibleRooms.length || utilizationLoading}
          >
            CSV export
          </button>
        </div>
        <p className="director-report-help">
          Az időszak kezdetét és végét is pontos időponttal adhatod meg. A
          kihasználtság a megadott időtartamra vonatkozik.
        </p>
        <form
          className="audit-log-filters"
          onSubmit={(event) => {
            event.preventDefault();
            const from = new Date(utilizationFilters.fromDateTime);
            const to = new Date(utilizationFilters.toDateTime);
            if (
              Number.isNaN(from.getTime()) ||
              Number.isNaN(to.getTime()) ||
              from >= to
            ) {
              setUtilizationError(
                "Adj meg érvényes időszakot: a kezdő időpont legyen korábbi a záró időpontnál.",
              );
              return;
            }
            setUtilizationLoading(true);
            setUtilizationError("");
            setUtilizationPage(1);
            setAppliedUtilizationFilters(utilizationFilters);
          }}
        >
          <label>
            Kezdő időpont
            <input
              type="datetime-local"
              required
              value={utilizationFilters.fromDateTime}
              onChange={(event) =>
                setUtilizationFilters((filters) => ({
                  ...filters,
                  fromDateTime: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Záró időpont
            <input
              type="datetime-local"
              required
              min={utilizationFilters.fromDateTime || undefined}
              value={utilizationFilters.toDateTime}
              onChange={(event) =>
                setUtilizationFilters((filters) => ({
                  ...filters,
                  toDateTime: event.target.value,
                }))
              }
            />
          </label>
          <button type="submit" className="admin-button admin-button-primary">
            Statisztika frissítése
          </button>
          <label>
            Keresés teremre
            <input
              type="search"
              placeholder="Terem neve vagy azonosítója"
              value={utilizationSearch}
              onChange={(event) => {
                setUtilizationSearch(event.target.value);
                setUtilizationPage(1);
              }}
            />
          </label>
        </form>
        {utilizationError && (
          <p className="audit-log-error" role="alert">
            {utilizationError}
          </p>
        )}
        <ReportViewToggle
          view={utilizationView}
          onChange={setUtilizationView}
          label="Teremkihasználtság nézete"
        />
        {utilizationLoading ? (
          <p className="admin-empty">Statisztika betöltése...</p>
        ) : visibleRooms.length === 0 ? (
          <p className="admin-empty">Nincs megjeleníthető terem.</p>
        ) : utilizationView === "chart" ? (
          <UtilizationChart rooms={pagedUtilizationRooms} />
        ) : (
          <div className="audit-log-table-wrap" aria-live="polite">
            <table className="audit-log-table utilization-table">
              <thead>
                <tr>
                  <th scope="col">Terem</th>
                  <th scope="col">Foglalások</th>
                  <th scope="col">Meg nem jelent</th>
                  <th scope="col">Foglalt órák</th>
                  <th scope="col">Kihasználtság</th>
                </tr>
              </thead>
              <tbody>
                {pagedUtilizationRooms.map((room) => (
                  <tr key={room.roomId}>
                    <td>
                      <strong className="utilization-room-name">
                        {room.roomName}
                      </strong>
                      {room.roomId !== room.roomName && (
                        <small className="audit-log-secondary">
                          {room.roomId}
                        </small>
                      )}
                    </td>
                    <td>{room.bookingCount}</td>
                    <td>{room.noShowCount}</td>
                    <td>{room.bookedHours} óra</td>
                    <td>
                      <strong>{room.utilizationPercent}%</strong>
                      <div
                        className="utilization-progress"
                        role="img"
                        aria-label={`${room.utilizationPercent}% kihasználtság`}
                      >
                        <span
                          style={{
                            width: `${Math.min(100, Math.max(0, room.utilizationPercent))}%`,
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {visibleRooms.length > REPORT_PAGE_SIZE && (
          <div className="audit-log-pagination report-pagination">
            <span className="admin-count">
              {visibleRooms.length} terem · {utilizationPage} /{" "}
              {utilizationPageCount}
            </span>
            <div>
              <button
                type="button"
                className="admin-button"
                onClick={() =>
                  setUtilizationPage((page) => Math.max(1, page - 1))
                }
                disabled={utilizationPage <= 1}
              >
                Előző
              </button>
              <button
                type="button"
                className="admin-button"
                onClick={() =>
                  setUtilizationPage((page) =>
                    Math.min(utilizationPageCount, page + 1),
                  )
                }
                disabled={utilizationPage >= utilizationPageCount}
              >
                Következő
              </button>
            </div>
          </div>
        )}
        {utilization && (
          <p className="admin-count utilization-summary">
            Időszak:{" "}
            {formatReportDate(utilization.from, {
              dateStyle: "medium",
              timeStyle: "short",
            })}{" "}
            –{" "}
            {formatReportDate(utilization.to, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
            . A kihasználtság napi {utilization.openingHoursPerDay}{" "}
            nyitvatartási órához viszonyít; a meg nem jelent foglalások nem
            számítanak bele.
          </p>
        )}
      </section>

      <section className="admin-panel director-report">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">BIZTONSÁG ÉS MEGFELELŐSÉG</p>
            <h2>Auditnapló</h2>
          </div>
          <div className="director-report-pickers">
            <button
              type="button"
              className="admin-button"
              onClick={() =>
                exportCsv(
                  `auditnaplo-oldal-${auditLog.page}.csv`,
                  AUDIT_CSV_HEADERS,
                  auditLog.items.map(toAuditCsvRow),
                )
              }
              disabled={
                auditLoading || auditExportLoading || !auditLog.items.length
              }
            >
              Aktuális oldal CSV
            </button>
            <button
              type="button"
              className="admin-button"
              onClick={exportFullAuditLog}
              disabled={
                auditLoading || auditExportLoading || !auditLog.totalCount
              }
            >
              {auditExportLoading ? "Exportálás..." : "Teljes napló CSV"}
            </button>
            <button
              type="button"
              className="admin-button"
              onClick={() => {
                setAuditLoading(true);
                setAuditError("");
                setAuditRefreshCount((count) => count + 1);
              }}
              disabled={auditLoading || auditExportLoading}
            >
              {auditLoading ? "Betöltés..." : "Napló frissítése"}
            </button>
          </div>
        </div>
        <form
          className="audit-log-filters"
          onSubmit={(event) => {
            event.preventDefault();
            const from = auditFilters.fromDateTime
              ? new Date(auditFilters.fromDateTime)
              : null;
            const to = auditFilters.toDateTime
              ? new Date(auditFilters.toDateTime)
              : null;
            if (
              (from && Number.isNaN(from.getTime())) ||
              (to && Number.isNaN(to.getTime())) ||
              (from && to && from >= to)
            ) {
              setAuditError(
                "A kezdő időpontnak korábbinak kell lennie a záró időpontnál.",
              );
              return;
            }
            setAuditLoading(true);
            setAuditError("");
            setAuditPage(1);
            setAppliedAuditFilters(auditFilters);
            setAuditRefreshCount((count) => count + 1);
          }}
        >
          <label>
            Kezdő időpont
            <input
              type="datetime-local"
              value={auditFilters.fromDateTime}
              onChange={(event) =>
                setAuditFilters((filters) => ({
                  ...filters,
                  fromDateTime: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Záró időpont
            <input
              type="datetime-local"
              min={auditFilters.fromDateTime || undefined}
              value={auditFilters.toDateTime}
              onChange={(event) =>
                setAuditFilters((filters) => ({
                  ...filters,
                  toDateTime: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Felhasználó
            <select
              value={auditFilters.userId}
              onChange={(event) =>
                setAuditFilters((filters) => ({
                  ...filters,
                  userId: event.target.value,
                }))
              }
            >
              <option value="">Mindenki</option>
              {auditUsers.map((auditUser) => (
                <option key={auditUser.userId} value={auditUser.userId}>
                  {auditUser.userName || `#${auditUser.userId}`}
                </option>
              ))}
            </select>
          </label>
          <label>
            Művelet
            <select
              value={auditFilters.method}
              onChange={(event) =>
                setAuditFilters((filters) => ({
                  ...filters,
                  method: event.target.value,
                }))
              }
            >
              <option value="">Mindegyik</option>
              {["GET", "POST", "PUT", "PATCH", "DELETE"].map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </select>
          </label>
          <label>
            HTTP státusz
            <select
              value={auditFilters.statusCode}
              onChange={(event) =>
                setAuditFilters((filters) => ({
                  ...filters,
                  statusCode: event.target.value,
                }))
              }
            >
              <option value="">Mindegyik</option>
              {[200, 201, 204, 400, 401, 403, 404, 409, 500].map(
                (statusCode) => (
                  <option key={statusCode} value={statusCode}>
                    {statusCode}
                  </option>
                ),
              )}
            </select>
          </label>
          <button type="submit" className="admin-button admin-button-primary">
            Szűrés
          </button>
        </form>

        <p className="director-report-help">
          Az időpontok helyi idő szerint értendők; a záró időpontot már nem
          tartalmazza a szűrés. A teljes napló exportja az alkalmazott szűrők
          minden találatát tartalmazza, nem csak az aktuális oldalt.
        </p>
        {auditError && (
          <p className="audit-log-error" role="alert">
            {auditError}
          </p>
        )}
        {auditExportError && (
          <p className="audit-log-error" role="alert">
            {auditExportError}
          </p>
        )}
        {auditExportLoading && auditExportProgress && (
          <p className="admin-count" role="status">
            {auditExportProgress}
          </p>
        )}

        <div className="audit-log-table-wrap" aria-live="polite">
          {auditLoading ? (
            <p className="admin-empty">Auditnapló betöltése...</p>
          ) : auditLog.items.length === 0 ? (
            <p className="admin-empty">Nincs megjeleníthető esemény.</p>
          ) : (
            <table className="audit-log-table">
              <thead>
                <tr>
                  <th scope="col">Időpont</th>
                  <th scope="col">Felhasználó</th>
                  <th scope="col">Művelet</th>
                  <th scope="col">Eredmény</th>
                  <th scope="col">Kliensadat</th>
                  <th scope="col">Időtartam</th>
                </tr>
              </thead>
              <tbody>
                {auditLog.items.map((entry) => (
                  <tr key={entry.eventId}>
                    <td>{formatAuditTimestamp(entry.occurredAtUtc)}</td>
                    <td>
                      <strong>{entry.userName || "Névtelen / rendszer"}</strong>
                      {entry.userId && (
                        <small className="audit-log-secondary">
                          Azonosító: {entry.userId}
                        </small>
                      )}
                      {entry.roles && (
                        <small className="audit-log-secondary">
                          Szerepkör: {entry.roles}
                        </small>
                      )}
                    </td>
                    <td>
                      <span className="audit-log-method">{entry.method}</span>
                      <code className="audit-log-path">{entry.path}</code>
                    </td>
                    <td>
                      <span
                        className={`audit-log-status${entry.statusCode >= 400 ? " audit-log-status-failure" : ""}`}
                      >
                        {entry.statusCode}
                      </span>
                    </td>
                    <td>
                      {entry.userAgent ? (
                        <small className="audit-log-secondary">
                          {entry.userAgent}
                        </small>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{entry.durationMilliseconds} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="audit-log-pagination">
          <span className="admin-count">
            {auditLog.totalCount} esemény · {auditLog.page} /{" "}
            {Math.max(1, Math.ceil(auditLog.totalCount / auditLog.pageSize))}
          </span>
          <div>
            <button
              type="button"
              className="admin-button"
              onClick={() => {
                setAuditLoading(true);
                setAuditError("");
                setAuditPage((page) => Math.max(1, page - 1));
              }}
              disabled={auditLoading || auditPage <= 1}
            >
              Előző
            </button>
            <button
              type="button"
              className="admin-button"
              onClick={() => {
                setAuditLoading(true);
                setAuditError("");
                setAuditPage((page) => page + 1);
              }}
              disabled={
                auditLoading ||
                auditPage >=
                  Math.max(
                    1,
                    Math.ceil(auditLog.totalCount / auditLog.pageSize),
                  )
              }
            >
              Következő
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
