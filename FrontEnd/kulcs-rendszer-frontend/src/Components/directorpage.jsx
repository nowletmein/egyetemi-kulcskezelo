import { useCallback, useEffect, useState } from "react";
import { request } from "../api.js";
import ErrorToast from "./errorToast.jsx";

const AUDIT_LOG_PAGE_SIZE = 50;

function getLocalDateBoundaryUtc(date, dayOffset = 0) {
  const boundary = new Date(`${date}T00:00:00`);
  boundary.setDate(boundary.getDate() + dayOffset);
  return boundary.toISOString();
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

async function loadTraffic(fromDate, dayCount, filters) {
  const query = new URLSearchParams({
    from: getLocalDateBoundaryUtc(fromDate),
    to: getLocalDateBoundaryUtc(fromDate, dayCount),
    groupBy: "day",
  });
  if (filters.roomId) query.set("roomId", filters.roomId);
  if (filters.keyId) query.set("keyId", filters.keyId);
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

function formatAuditTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Ismeretlen időpont"
    : new Intl.DateTimeFormat("hu-HU", {
        dateStyle: "medium",
        timeStyle: "medium",
      }).format(date);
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
    fromDate: "",
    toDate: "",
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
  const [auditUsers, setAuditUsers] = useState([]);
  const [weekOptions] = useState(getRecentWeekStarts);
  const [trafficFilters, setTrafficFilters] = useState({
    roomId: "",
    keyId: "",
  });
  const [roomOptions, setRoomOptions] = useState([]);
  const [keyOptions, setKeyOptions] = useState([]);
  const [dailyDate, setDailyDate] = useState(() =>
    toDateInputValue(new Date()),
  );
  const [daily, setDaily] = useState(null);
  const [compareDate, setCompareDate] = useState("");
  const [compareDaily, setCompareDaily] = useState(null);
  const [dailyError, setDailyError] = useState("");
  const [weekStart, setWeekStart] = useState(weekOptions[0]);
  const [weekly, setWeekly] = useState(null);
  const [weeklyError, setWeeklyError] = useState("");
  const [utilizationFilters, setUtilizationFilters] = useState(() => {
    const today = toDateInputValue(new Date());
    return { fromDate: addDays(today, -29), toDate: today };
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
    const query = new URLSearchParams({
      page: String(auditPage),
      pageSize: String(AUDIT_LOG_PAGE_SIZE),
    });

    if (appliedAuditFilters.fromDate) {
      query.set(
        "fromUtc",
        getLocalDateBoundaryUtc(appliedAuditFilters.fromDate),
      );
    }
    if (appliedAuditFilters.toDate) {
      query.set(
        "toUtcExclusive",
        getLocalDateBoundaryUtc(appliedAuditFilters.toDate, 1),
      );
    }
    if (appliedAuditFilters.userId) {
      query.set("userId", appliedAuditFilters.userId);
    }
    if (appliedAuditFilters.method) {
      query.set("method", appliedAuditFilters.method);
    }
    if (appliedAuditFilters.statusCode) {
      query.set("statusCode", appliedAuditFilters.statusCode);
    }

    request(`/audit-log?${query}`)
      .then((result) => {
        if (
          !result ||
          !Array.isArray(result.items) ||
          !Number.isInteger(result.totalCount)
        ) {
          throw new Error("Az auditnapló API-válasza érvénytelen formátumú.");
        }
        if (!cancelled) setAuditLog(result);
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
    let cancelled = false;

    Promise.allSettled([
      request("/Room/getall"),
      request("/reports/keys"),
    ]).then(([roomsResult, keysResult]) => {
      if (cancelled) return;
      setRoomOptions(
        roomsResult.status === "fulfilled" && Array.isArray(roomsResult.value)
          ? roomsResult.value
          : [],
      );
      setKeyOptions(
        keysResult.status === "fulfilled" && Array.isArray(keysResult.value)
          ? keysResult.value
          : [],
      );
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!dailyDate) return undefined;
    let cancelled = false;

    Promise.all([
      loadTraffic(dailyDate, 1, trafficFilters),
      compareDate ? loadTraffic(compareDate, 1, trafficFilters) : null,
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
  }, [dailyDate, compareDate, trafficFilters]);

  useEffect(() => {
    let cancelled = false;

    loadTraffic(weekStart, 7, trafficFilters)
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
  }, [weekStart, trafficFilters]);

  useEffect(() => {
    let cancelled = false;
    const query = new URLSearchParams({
      from: getLocalDateBoundaryUtc(appliedUtilizationFilters.fromDate),
      to: getLocalDateBoundaryUtc(appliedUtilizationFilters.toDate, 1),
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
  const normalizedSearch = utilizationSearch.trim().toLocaleLowerCase("hu");
  const visibleRooms = (utilization?.rooms ?? []).filter(
    (room) =>
      !normalizedSearch ||
      room.roomName.toLocaleLowerCase("hu").includes(normalizedSearch) ||
      room.roomId.toLocaleLowerCase("hu").includes(normalizedSearch),
  );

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
            <h2>Szűrés teremre vagy kulcsra</h2>
          </div>
        </div>
        <div className="audit-log-filters">
          <label>
            Terem
            <select
              value={trafficFilters.roomId}
              onChange={(event) =>
                setTrafficFilters((filters) => ({
                  ...filters,
                  roomId: event.target.value,
                }))
              }
            >
              <option value="">Minden terem</option>
              {roomOptions.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name ? `${room.name} (${room.id})` : room.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            Kulcs
            <select
              value={trafficFilters.keyId}
              onChange={(event) =>
                setTrafficFilters((filters) => ({
                  ...filters,
                  keyId: event.target.value,
                }))
              }
            >
              <option value="">Minden kulcs</option>
              <optgroup label="Normál kulcsok">
                {keyOptions
                  .filter((key) => !key.isMasterKey)
                  .map((key) => (
                    <option key={key.id} value={key.id}>
                      {key.label}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Mesterkulcsok">
                {keyOptions
                  .filter((key) => key.isMasterKey)
                  .map((key) => (
                    <option key={key.id} value={key.id}>
                      {key.label}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
          <button
            type="button"
            className="admin-button"
            onClick={() => setTrafficFilters({ roomId: "", keyId: "" })}
            disabled={!trafficFilters.roomId && !trafficFilters.keyId}
          >
            Szűrés törlése
          </button>
        </div>
        <p className="admin-count">
          A szűrés a napi és a heti forgalmi kimutatásra is vonatkozik. Kulcs
          választásakor a kulcs által nyitható termek foglalásai és a kulcs
          kiadásai számítanak.
        </p>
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
          </div>
        </div>
        {dailyError && (
          <p className="audit-log-error" role="alert">
            {dailyError}
          </p>
        )}
        <div className="director-metrics" aria-live="polite">
          {[
            ["Foglalások", "bookingCount"],
            ["Meg nem jelent", "noShowCount"],
            ["Kulcskiadások", "keyPickupCount"],
          ].map(([label, field]) => (
            <article className="admin-panel director-metric" key={label}>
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
      </section>

      <section className="admin-panel director-report">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">FORGALMI KIMUTATÁS</p>
            <h2>Heti forgalom</h2>
          </div>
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
        </div>
        {weeklyError && (
          <p className="audit-log-error" role="alert">
            {weeklyError}
          </p>
        )}
        <div className="audit-log-table-wrap" aria-live="polite">
          {!weekly ? (
            <p className="admin-empty">Heti kimutatás betöltése...</p>
          ) : (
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
          )}
        </div>
      </section>

      <section className="admin-panel director-report">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">STATISZTIKA</p>
            <h2>Teremkihasználtság</h2>
          </div>
        </div>
        <form
          className="audit-log-filters"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              !utilizationFilters.fromDate ||
              !utilizationFilters.toDate ||
              utilizationFilters.toDate < utilizationFilters.fromDate
            ) {
              setUtilizationError(
                "Adj meg érvényes időszakot: a záró dátum nem lehet korábbi a kezdő dátumnál.",
              );
              return;
            }
            setUtilizationLoading(true);
            setUtilizationError("");
            setAppliedUtilizationFilters(utilizationFilters);
          }}
        >
          <label>
            Kezdő dátum
            <input
              type="date"
              value={utilizationFilters.fromDate}
              onChange={(event) =>
                setUtilizationFilters((filters) => ({
                  ...filters,
                  fromDate: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Záró dátum
            <input
              type="date"
              value={utilizationFilters.toDate}
              onChange={(event) =>
                setUtilizationFilters((filters) => ({
                  ...filters,
                  toDate: event.target.value,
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
              onChange={(event) => setUtilizationSearch(event.target.value)}
            />
          </label>
        </form>
        {utilizationError && (
          <p className="audit-log-error" role="alert">
            {utilizationError}
          </p>
        )}
        <div className="audit-log-table-wrap" aria-live="polite">
          {utilizationLoading ? (
            <p className="admin-empty">Statisztika betöltése...</p>
          ) : visibleRooms.length === 0 ? (
            <p className="admin-empty">Nincs megjeleníthető terem.</p>
          ) : (
            <table className="audit-log-table">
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
                {visibleRooms.map((room) => (
                  <tr key={room.roomId}>
                    <td>
                      {room.roomName}
                      <small className="audit-log-secondary">
                        {room.roomId}
                      </small>
                    </td>
                    <td>{room.bookingCount}</td>
                    <td>{room.noShowCount}</td>
                    <td>{room.bookedHours} óra</td>
                    <td>{room.utilizationPercent}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {utilization && (
          <p className="admin-count">
            A kihasználtság napi {utilization.openingHoursPerDay} nyitvatartási
            órához viszonyít. A meg nem jelent foglalások nem számítanak bele.
          </p>
        )}
      </section>

      <section className="admin-panel director-report">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">BIZTONSÁG ÉS MEGFELELŐSÉG</p>
            <h2>Auditnapló</h2>
          </div>
          <button
            type="button"
            className="admin-button"
            onClick={() => {
              setAuditLoading(true);
              setAuditError("");
              setAuditRefreshCount((count) => count + 1);
            }}
            disabled={auditLoading}
          >
            {auditLoading ? "Betöltés..." : "Napló frissítése"}
          </button>
        </div>
        <form
          className="audit-log-filters"
          onSubmit={(event) => {
            event.preventDefault();
            setAuditLoading(true);
            setAuditError("");
            setAuditPage(1);
            setAppliedAuditFilters(auditFilters);
            setAuditRefreshCount((count) => count + 1);
          }}
        >
          <label>
            Kezdő dátum
            <input
              type="date"
              value={auditFilters.fromDate}
              onChange={(event) =>
                setAuditFilters((filters) => ({
                  ...filters,
                  fromDate: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Záró dátum
            <input
              type="date"
              value={auditFilters.toDate}
              onChange={(event) =>
                setAuditFilters((filters) => ({
                  ...filters,
                  toDate: event.target.value,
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

        {auditError && (
          <p className="audit-log-error" role="alert">
            {auditError}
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
