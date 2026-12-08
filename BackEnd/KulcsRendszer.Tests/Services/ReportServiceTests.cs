using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using KulcsRendszer.DataContext.Context;
using KulcsRendszer.DataContext.Entities;
using KulcsRendszer.DataContext.Enums;
using KulcsRendszer.Services.Exceptions;
using KulcsRendszer.Services.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

public class ReportServiceTests : IAsyncLifetime {
    private static readonly DateTime From = new(2026, 12, 1, 0, 0, 0);
    private static readonly DateTime To = new(2026, 12, 2, 0, 0, 0);

    private KulcsRendszerDbContext _context = null!;
    private ReportService _service = null!;

    public async Task InitializeAsync() {
        var options = new DbContextOptionsBuilder<KulcsRendszerDbContext>()
            .UseInMemoryDatabase(databaseName: Guid.NewGuid().ToString())
            .Options;

        _context = new KulcsRendszerDbContext(options);
        _service = new ReportService(_context);

        var user = new User { Name = "Oktató", Email = "oktato@example.com" };
        _context.Users.Add(user);

        var building = new Building { BuildingCode = "A", BuildingName = "A épület" };
        _context.Buildings.Add(building);
        await _context.SaveChangesAsync();

        var floor = new Floor { Number = 1, BuildingId = building.Id };
        _context.Floors.Add(floor);
        await _context.SaveChangesAsync();

        _context.ClassRooms.AddRange(
            new ClassRoom { Id = "A101", FloorId = floor.Id, Name = "Előadó" },
            new ClassRoom { Id = "A102", FloorId = floor.Id, Name = "Labor" });

        _context.Bookings.AddRange(
            CreateBooking(user.Id, "A101", From.AddHours(8), From.AddHours(11), BookingStatuses.Active),
            CreateBooking(user.Id, "A101", From.AddHours(12), From.AddHours(15), BookingStatuses.NoShow),
            CreateBooking(user.Id, "A101", From.AddHours(-2), From.AddHours(1), BookingStatuses.Active),
            CreateBooking(user.Id, "A101", To.AddHours(1), To.AddHours(3), BookingStatuses.Active));
        await _context.SaveChangesAsync();
    }

    public async Task DisposeAsync() {
        if (_context != null) {
            await _context.DisposeAsync();
        }
    }

    private static Booking CreateBooking(
        int userId,
        string roomId,
        DateTime start,
        DateTime end,
        string status) {
        return new Booking {
            UserId = userId,
            RoomId = roomId,
            StartTime = start,
            EndTime = end,
            Status = status,
            SpecialRequest = ""
        };
    }

    [Fact]
    public async Task GetRoomUtilization_ShouldCountOnlyBookedHoursInsidePeriod() {
        var report = await _service.GetRoomUtilizationAsync(From, To, CancellationToken.None);

        var room = report.Rooms.Single(item => item.RoomId == "A101");
        Assert.Equal(2, room.BookingCount);
        Assert.Equal(4, room.BookedHours);
        Assert.Equal(33.3, room.UtilizationPercent);
    }

    [Fact]
    public async Task GetRoomUtilization_ShouldCountNoShowsSeparately() {
        var report = await _service.GetRoomUtilizationAsync(From, To, CancellationToken.None);

        var room = report.Rooms.Single(item => item.RoomId == "A101");
        Assert.Equal(1, room.NoShowCount);
    }

    [Fact]
    public async Task GetRoomUtilization_ShouldListRoomsWithoutBookings() {
        var report = await _service.GetRoomUtilizationAsync(From, To, CancellationToken.None);

        var room = report.Rooms.Single(item => item.RoomId == "A102");
        Assert.Equal(0, room.BookingCount);
        Assert.Equal(0, room.BookedHours);
        Assert.Equal(0, room.UtilizationPercent);
    }

    [Fact]
    public async Task GetRoomUtilization_ShouldThrow_WhenPeriodIsInvalid() {
        await Assert.ThrowsAsync<ArgumentException>(
            () => _service.GetRoomUtilizationAsync(To, From, CancellationToken.None));
    }

    [Fact]
    public async Task GetTraffic_ShouldGroupBookingsAndKeyPickupsByDay() {
        var user = await _context.Users.SingleAsync();
        var key = new Key { RoomId = "A101" };
        _context.Keys.Add(key);
        await _context.SaveChangesAsync();
        _context.KeyMovements.Add(new KeyMovement {
            KeyId = key.Id,
            UserId = user.Id,
            Timestamp = From.AddHours(8),
            Status = "given out",
            IdentificationMethod = "PIN"
        });
        await _context.SaveChangesAsync();

        var report = await _service.GetTrafficAsync(
            From.AddDays(-1),
            To,
            ReportService.GroupByDay,
            CancellationToken.None);

        Assert.Equal(2, report.Periods.Count);
        Assert.Equal(1, report.Periods[0].BookingCount);
        Assert.Equal(From, report.Periods[1].PeriodStart);
        Assert.Equal(1, report.Periods[1].BookingCount);
        Assert.Equal(1, report.Periods[1].NoShowCount);
        Assert.Equal(1, report.Periods[1].KeyPickupCount);
    }

    [Fact]
    public async Task GetTraffic_ShouldCreateWeeklyPeriods() {
        var report = await _service.GetTrafficAsync(
            From,
            From.AddDays(14),
            ReportService.GroupByWeek,
            CancellationToken.None);

        Assert.Equal(2, report.Periods.Count);
        Assert.Equal(From.AddDays(7), report.Periods[1].PeriodStart);
        Assert.Equal(2, report.Periods[0].BookingCount);
        Assert.Equal(1, report.Periods[0].NoShowCount);
    }

    [Fact]
    public async Task GetTraffic_ShouldThrow_WhenGroupingIsInvalid() {
        await Assert.ThrowsAsync<ArgumentException>(
            () => _service.GetTrafficAsync(From, To, "month", CancellationToken.None));
    }

    private async Task<(Key Key, MasterKey MasterKey)> AddKeysWithPickupsAsync() {
        var user = await _context.Users.SingleAsync();
        var rooms = await _context.ClassRooms.ToListAsync();
        var key = new Key { RoomId = "A102" };
        var masterKey = new MasterKey { MasterKeyName = "A épület", AccessibleRooms = rooms };
        _context.Keys.AddRange(key, masterKey);
        await _context.SaveChangesAsync();

        _context.KeyMovements.AddRange(
            new KeyMovement {
                KeyId = key.Id,
                UserId = user.Id,
                Timestamp = From.AddHours(9),
                Status = "given out",
                IdentificationMethod = "PIN"
            },
            new KeyMovement {
                KeyId = masterKey.Id,
                UserId = user.Id,
                Timestamp = From.AddHours(10),
                Status = "given out",
                IdentificationMethod = "PIN"
            });
        await _context.SaveChangesAsync();
        return (key, masterKey);
    }

    [Fact]
    public async Task GetTraffic_ShouldFilterByRoom() {
        await AddKeysWithPickupsAsync();

        var report = await _service.GetTrafficAsync(
            From,
            To,
            ReportService.GroupByDay,
            CancellationToken.None,
            roomId: "A102");

        var period = Assert.Single(report.Periods);
        Assert.Equal(0, period.BookingCount);
        Assert.Equal(1, period.KeyPickupCount);
    }

    [Fact]
    public async Task GetTraffic_ShouldFilterByKey() {
        var (key, _) = await AddKeysWithPickupsAsync();

        var report = await _service.GetTrafficAsync(
            From,
            To,
            ReportService.GroupByDay,
            CancellationToken.None,
            keyId: key.Id);

        var period = Assert.Single(report.Periods);
        Assert.Equal(0, period.BookingCount);
        Assert.Equal(1, period.KeyPickupCount);
    }

    [Fact]
    public async Task GetTraffic_ShouldCountBookingsOfMasterKeyRooms() {
        var (_, masterKey) = await AddKeysWithPickupsAsync();

        var report = await _service.GetTrafficAsync(
            From,
            To,
            ReportService.GroupByDay,
            CancellationToken.None,
            keyId: masterKey.Id);

        var period = Assert.Single(report.Periods);
        Assert.Equal(1, period.BookingCount);
        Assert.Equal(1, period.NoShowCount);
        Assert.Equal(1, period.KeyPickupCount);
    }

    [Fact]
    public async Task GetTraffic_ShouldThrow_WhenKeyDoesNotExist() {
        await Assert.ThrowsAsync<KeysNotFoundException>(
            () => _service.GetTrafficAsync(
                From,
                To,
                ReportService.GroupByDay,
                CancellationToken.None,
                keyId: 999));
    }

    [Fact]
    public async Task GetKeyOptions_ShouldLabelNormalAndMasterKeys() {
        var (key, masterKey) = await AddKeysWithPickupsAsync();

        var options = await _service.GetKeyOptionsAsync(CancellationToken.None);

        Assert.Equal($"#{key.Id} – A102", options.Single(option => option.Id == key.Id).Label);
        var masterOption = options.Single(option => option.Id == masterKey.Id);
        Assert.True(masterOption.IsMasterKey);
        Assert.Equal("A épület", masterOption.Label);
    }
}
