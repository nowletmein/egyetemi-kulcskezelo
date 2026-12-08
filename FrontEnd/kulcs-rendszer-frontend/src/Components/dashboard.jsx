import { useEffect, useState } from "react";
import { jsonOptions, request } from "../api.js";
import ErrorToast from "./errorToast.jsx";

function matchesSearch(values, search) {
  const query = search.trim().toLocaleLowerCase("hu");
  return (
    !query ||
    values
      .filter((value) => value !== null && value !== undefined)
      .some((value) => String(value).toLocaleLowerCase("hu").includes(query))
  );
}

function getFloorDisplayName(floor) {
  if (!Number.isInteger(floor?.number)) return "Ismeretlen emelet";
  return floor.number === 0 ? "Földszint" : `${floor.number}. emelet`;
}

export default function Dashboard({ user, onSelectRoom }) {
  const [buildings, setBuildings] = useState([]);
  const [floors, setFloors] = useState([]);

  const [selectedBuildingId, setSelectedBuildingId] = useState(null);
  const [selectedFloorId, setSelectedFloorId] = useState(null);
  const [buildingSearch, setBuildingSearch] = useState("");
  const [roomSearch, setRoomSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [allRooms, setAllRooms] = useState([]);
  const [allRoomsLoading, setAllRoomsLoading] = useState(true);
  const [allRoomsError, setAllRoomsError] = useState("");
  const [error, setError] = useState(null);
  const [ticketRoomId, setTicketRoomId] = useState("");
  const [ticketDescription, setTicketDescription] = useState("");
  const [ticketNotice, setTicketNotice] = useState("");
  const [ticketError, setTicketError] = useState("");
  const [tickets, setTickets] = useState([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [ticketRefreshKey, setTicketRefreshKey] = useState(0);
  const [savingTicket, setSavingTicket] = useState(false);
  const [roomsLoadResult, setRoomsLoadResult] = useState({
    floorId: null,
    rooms: [],
    error: "",
  });
  const canBook =
    user && (!user.roles?.length || user.roles.includes("Oktato"));

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const [buildingsData, floorsData] = await Promise.all([
          request("/Building/getall"),
          request("/Floor/getall"),
        ]);

        setBuildings(buildingsData);
        setFloors(floorsData);

        if (buildingsData.length > 0) {
          const firstBuildingId = buildingsData[0].id;
          setSelectedBuildingId(firstBuildingId);

          const buildingFloors = floorsData.filter(
            (f) => f.buildingId === firstBuildingId,
          );
          if (buildingFloors.length > 0) {
            setSelectedFloorId(buildingFloors[0].id);
          }
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  useEffect(() => {
    if (!selectedFloorId) return undefined;

    let isMounted = true;

    const fetchRooms = async () => {
      try {
        setRoomsLoading(true);
        const roomsData = await request(`/Floor/${selectedFloorId}/rooms`);
        if (isMounted) {
          setRoomsLoadResult({
            floorId: selectedFloorId,
            rooms: roomsData,
            error: "",
          });
        }
      } catch (err) {
        console.error(err);
        if (isMounted) {
          setRoomsLoadResult({
            floorId: selectedFloorId,
            rooms: [],
            error: `A termek betöltése nem sikerült: ${err.message}`,
          });
        }
      } finally {
        if (isMounted) setRoomsLoading(false);
      }
    };

    fetchRooms();

    return () => {
      isMounted = false;
    };
  }, [selectedFloorId]);

  useEffect(() => {
    let active = true;
    request("/Room/getall")
      .then((result) => {
        if (!Array.isArray(result)) {
          throw new Error("A teremlista API-válasza érvénytelen formátumú.");
        }
        if (active) setAllRooms(result);
      })
      .catch((loadError) => {
        if (active) {
          setAllRoomsError(
            `Az összes terem betöltése nem sikerült: ${loadError.message}`,
          );
        }
      })
      .finally(() => {
        if (active) setAllRoomsLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!canBook) return undefined;

    let active = true;
    const loadTickets = async () => {
      setTicketsLoading(true);
      setTicketError("");
      try {
        const result = await request("/issuetickets/mine");
        if (!Array.isArray(result)) {
          throw new Error("A hibajegyek API-válasza érvénytelen formátumú.");
        }
        if (active) setTickets(result);
      } catch (loadError) {
        if (active) {
          setTickets([]);
          setTicketError(
            `A saját hibajegyek betöltése nem sikerült: ${loadError.message}`,
          );
        }
      } finally {
        if (active) setTicketsLoading(false);
      }
    };

    loadTickets();
    return () => {
      active = false;
    };
  }, [canBook, ticketRefreshKey]);

  const submitIssueTicket = async (event) => {
    event.preventDefault();
    setTicketError("");
    setTicketNotice("");

    const description = ticketDescription.trim();
    if (!description) {
      setTicketError("A hibajegy leírása nem lehet üres.");
      return;
    }

    setSavingTicket(true);
    try {
      await request(
        "/issuetickets",
        jsonOptions("POST", {
          roomId: ticketRoomId,
          keyId: null,
          description,
        }),
      );
      setTicketRoomId("");
      setTicketDescription("");
      setTicketNotice("A hibajegy rögzítve.");
      setTicketRefreshKey((current) => current + 1);
    } catch (submitError) {
      setTicketError(
        `A hibajegy rögzítése nem sikerült: ${submitError.message}`,
      );
    } finally {
      setSavingTicket(false);
    }
  };

  const handleBuildingChange = (buildingId) => {
    setSelectedBuildingId(buildingId);
    const availableFloors = floors.filter((f) => f.buildingId === buildingId);
    if (availableFloors.length > 0) {
      setSelectedFloorId(availableFloors[0].id);
    } else {
      setSelectedFloorId(null);
    }
  };

  const getBuildingDisplayName = (b) => {
    if (!b) return "-";

    const code = b.code || b.buildingCode || b.shortName;
    const name = b.name || b.buildingName || b.title;

    if (code && name) {
      if (name.startsWith(code)) {
        return name;
      }
      return `${code} - ${name}`;
    }

    return name || code || `Épület #${b.id}`;
  };

  if (loading) {
    return (
      <div className="dashboard-container">
        <p>Adatok betöltése...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="dashboard-container">
        <ErrorToast message={error} onDismiss={() => setError(null)} />
      </div>
    );
  }

  const selectedBuilding = buildings.find((b) => b.id === selectedBuildingId);
  const availableFloors = floors.filter(
    (f) => f.buildingId === selectedBuildingId,
  );
  const selectedFloor = floors.find((f) => f.id === selectedFloorId);
  const matchingBuildings = buildings.filter((building) =>
    matchesSearch(
      [
        getBuildingDisplayName(building),
        building.id,
        building.description,
        building.desc,
      ],
      buildingSearch,
    ),
  );

  const currentRooms =
    roomsLoadResult.floorId === selectedFloorId ? roomsLoadResult.rooms : [];
  const roomsError =
    roomsLoadResult.floorId === selectedFloorId ? roomsLoadResult.error : "";
  const isRoomSearch = Boolean(roomSearch.trim());
  const visibleRooms = isRoomSearch ? allRooms : currentRooms;
  const visibleRoomsLoading = isRoomSearch ? allRoomsLoading : roomsLoading;
  const visibleRoomsError = isRoomSearch ? allRoomsError : roomsError;
  const matchingRooms = visibleRooms.filter((room) => {
    const roomFloor = floors.find((floor) => floor.id === room.floorId);
    const roomBuilding = buildings.find(
      (building) => building.id === roomFloor?.buildingId,
    );

    return matchesSearch(
      [
        room.name,
        room.id,
        room.capacity,
        `${room.capacity} férőhely`,
        room.equipment,
        room.building,
        getBuildingDisplayName(roomBuilding),
        room.floorId,
        getFloorDisplayName(roomFloor),
      ],
      roomSearch,
    );
  });

  return (
    <div className="dashboard-container">
      <ErrorToast
        message={visibleRoomsError}
        onDismiss={() =>
          isRoomSearch
            ? setAllRoomsError("")
            : setRoomsLoadResult((current) => ({ ...current, error: "" }))
        }
      />
      <section className="step-section">
        <div className="step-header">
          <h3>Épület kiválasztása</h3>
        </div>
        <label className="admin-search-field dashboard-search-field">
          Épület keresése név vagy kód alapján
          <input
            type="search"
            value={buildingSearch}
            onChange={(event) => setBuildingSearch(event.target.value)}
            placeholder="Épület neve vagy kódja"
          />
        </label>
        {buildingSearch.trim() && (
          <p className="admin-count dashboard-search-count" role="status">
            {matchingBuildings.length} / {buildings.length} épület
          </p>
        )}
        <div className="cards-grid buildings-grid">
          {matchingBuildings.map((b) => (
            <div
              key={b.id}
              className={`clickable-card building-card ${
                selectedBuildingId === b.id ? "selected" : ""
              }`}
              onClick={() => handleBuildingChange(b.id)}
            >
              <h4>{getBuildingDisplayName(b)}</h4>
              <p className="card-desc">{b.description || b.desc || ""}</p>
            </div>
          ))}
        </div>
        {matchingBuildings.length === 0 && (
          <p>
            {buildings.length === 0
              ? "Nincs megjeleníthető épület."
              : "Nincs a keresésnek megfelelő épület."}
          </p>
        )}
      </section>

      <section className="step-section">
        <div className="step-header">
          <h3>Emelet kiválasztása</h3>
        </div>
        <div className="floor-buttons-group">
          {availableFloors.length === 0 ? (
            <p>Ehhez az épülethez nem található emelet.</p>
          ) : (
            availableFloors.map((floor) => (
              <button
                key={floor.id}
                className={`floor-btn ${
                  selectedFloorId === floor.id ? "active" : ""
                }`}
                onClick={() => setSelectedFloorId(floor.id)}
              >
                {getFloorDisplayName(floor)}
              </button>
            ))
          )}
        </div>
      </section>

      <section className="step-section">
        <div className="step-header">
          <h3>
            {isRoomSearch
              ? "Teremkeresés"
              : `Termek (${getBuildingDisplayName(selectedBuilding)}, ${
                  selectedFloor
                    ? getFloorDisplayName(selectedFloor)
                    : "nincs emelet"
                })`}
          </h3>
        </div>
        <label className="admin-search-field dashboard-search-field">
          Keresés termek között név, azonosító, férőhely, felszereltség vagy
          épület alapján
          <input
            type="search"
            value={roomSearch}
            onChange={(event) => setRoomSearch(event.target.value)}
            placeholder="Pl. 30 férőhely vagy projektor"
          />
        </label>
        {isRoomSearch && !allRoomsLoading && (
          <p className="admin-count dashboard-search-count" role="status">
            {matchingRooms.length} / {allRooms.length} terem
          </p>
        )}

        {visibleRoomsLoading ? (
          <p>Termek betöltése...</p>
        ) : visibleRoomsError ? null : matchingRooms.length === 0 ? (
          <p>
            {isRoomSearch
              ? "Nincs a keresésnek megfelelő terem."
              : "Ezen az emeleten nincs terem."}
          </p>
        ) : (
          <div className="cards-grid rooms-grid">
            {matchingRooms.map((room) => {
              const roomFloor = floors.find(
                (floor) => floor.id === room.floorId,
              );
              const roomBuilding = buildings.find(
                (building) => building.id === roomFloor?.buildingId,
              );
              const buildingName =
                room.building || getBuildingDisplayName(roomBuilding);
              const floorName = getFloorDisplayName(roomFloor);

              return (
                <div key={room.id} className="room-card">
                  <div className="room-header">
                    <h4 className="room-title">{room.name}</h4>
                    {isRoomSearch && (
                      <p className="card-desc">
                        {buildingName} · {floorName}
                      </p>
                    )}
                  </div>
                  <div className="room-details">
                    <div className="detail-item">
                      <span className="detail-label">Kapacitás</span>
                      <span className="detail-value">{room.capacity}</span>
                    </div>
                    <div className="detail-item">
                      <span className="detail-label">Felszereltség</span>
                      <span className="detail-value">
                        {room.equipment || "Nincs megadva"}
                      </span>
                    </div>
                  </div>
                  {canBook && (
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() =>
                        onSelectRoom?.({
                          ...room,
                          buildingName,
                          floorName,
                        })
                      }
                    >
                      Terem foglalása
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {canBook && (
        <section className="admin-panel instructor-issue-tickets">
          <div className="admin-panel-heading">
            <div>
              <p className="admin-eyebrow">HIBABEJELENTÉS</p>
              <h2>Hibajegyeim</h2>
            </div>
            <span className="admin-count">
              {ticketsLoading
                ? "Betöltés..."
                : `${tickets.length} saját hibajegy`}
            </span>
          </div>

          {ticketError && (
            <p className="admin-alert admin-inline-error" role="alert">
              {ticketError}
            </p>
          )}
          {allRoomsError && (
            <p className="admin-alert admin-inline-error" role="alert">
              A hibajegyhez szükséges teremlista nem tölthető be:{" "}
              {allRoomsError}
            </p>
          )}
          {!allRoomsLoading && !allRoomsError && allRooms.length === 0 && (
            <p className="admin-empty">Nincs választható terem.</p>
          )}

          <form className="admin-form" onSubmit={submitIssueTicket}>
            <h3>Új hibajegy</h3>
            <label>
              Érintett terem
              <select
                required
                value={ticketRoomId}
                onChange={(event) => setTicketRoomId(event.target.value)}
                disabled={
                  savingTicket ||
                  allRoomsLoading ||
                  !allRooms.length ||
                  Boolean(allRoomsError)
                }
              >
                <option value="">Válassz termet</option>
                {allRooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name} — {room.building}
                  </option>
                ))}
              </select>
            </label>
            <label>
              A hiba leírása
              <textarea
                required
                maxLength={500}
                rows={4}
                value={ticketDescription}
                onChange={(event) => setTicketDescription(event.target.value)}
                placeholder="Írd le a teremmel vagy az eszközökkel kapcsolatos hibát"
                disabled={savingTicket}
              />
            </label>
            {ticketNotice && (
              <p className="admin-alert admin-alert-success" role="status">
                {ticketNotice}
              </p>
            )}
            <div className="admin-form-actions">
              <button
                type="submit"
                className="admin-button admin-button-primary"
                disabled={
                  savingTicket ||
                  allRoomsLoading ||
                  !allRooms.length ||
                  Boolean(allRoomsError)
                }
              >
                {savingTicket ? "Küldés..." : "Hibajegy beküldése"}
              </button>
            </div>
          </form>

          {ticketsLoading ? (
            <p className="admin-empty">A hibajegyek betöltése folyamatban...</p>
          ) : ticketError ? null : tickets.length === 0 ? (
            <p className="admin-empty">Még nem adtál le hibajegyet.</p>
          ) : (
            <div className="booking-list">
              {tickets.map((ticket) => (
                <article className="booking-item" key={ticket.id}>
                  <div className="booking-item-heading">
                    <h3>
                      {allRooms.find((room) => room.id === ticket.roomId)
                        ?.name || `Terem ${ticket.roomId}`}{" "}
                      <small>#{ticket.id}</small>
                    </h3>
                    <span>
                      {ticket.status === "Open" ? "Nyitott" : ticket.status}
                    </span>
                  </div>
                  <dl>
                    <div>
                      <dt>Leírás</dt>
                      <dd>{ticket.description}</dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
