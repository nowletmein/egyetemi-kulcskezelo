using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using KulcsRendszer.DataContext.Context;
using KulcsRendszer.DataContext.Dtos;
using KulcsRendszer.DataContext.Entities;
using KulcsRendszer.DataContext.Enums;
using KulcsRendszer.Services.Exceptions;
using Microsoft.EntityFrameworkCore;

namespace KulcsRendszer.Services.Services {
    public interface IReportService {
        Task<RoomUtilizationReportDto> GetRoomUtilizationAsync(
            DateTime from,
            DateTime to,
            CancellationToken cancellationToken);

        Task<TrafficReportDto> GetTrafficAsync(
            DateTime from,
            DateTime to,
            string groupBy,
            CancellationToken cancellationToken,
            string? roomId = null,
            int? keyId = null);

        Task<IReadOnlyList<ReportKeyOptionDto>> GetKeyOptionsAsync(
            CancellationToken cancellationToken);
    }

    public class ReportService : IReportService {
        public const int OpeningHoursPerDay = 12;
        public const string GroupByDay = "day";
        public const string GroupByWeek = "week";

        private readonly KulcsRendszerDbContext _context;

        public ReportService(KulcsRendszerDbContext context) {
            _context = context;
        }

        public async Task<RoomUtilizationReportDto> GetRoomUtilizationAsync(
            DateTime from,
            DateTime to,
            CancellationToken cancellationToken) {
            ValidatePeriod(from, to);

            var rooms = await _context.ClassRooms
                .AsNoTracking()
                .OrderBy(room => room.Name)
                .Select(room => new { room.Id, room.Name })
                .ToListAsync(cancellationToken);

            var bookings = await _context.Bookings
                .AsNoTracking()
                .Where(booking => booking.StartTime < to && booking.EndTime > from)
                .Select(booking => new {
                    booking.RoomId,
                    booking.StartTime,
                    booking.EndTime,
                    booking.Status,
                })
                .ToListAsync(cancellationToken);

            double availableHours = (to - from).TotalDays * OpeningHoursPerDay;

            var roomReports = rooms.Select(room => {
                var roomBookings = bookings.Where(booking => booking.RoomId == room.Id).ToList();
                var usedBookings = roomBookings
                    .Where(booking => booking.Status != BookingStatuses.NoShow)
                    .ToList();

                double bookedHours = usedBookings.Sum(booking => {
                    var start = booking.StartTime > from ? booking.StartTime : from;
                    var end = booking.EndTime < to ? booking.EndTime : to;
                    return (end - start).TotalHours;
                });

                return new RoomUtilizationDto {
                    RoomId = room.Id,
                    RoomName = room.Name,
                    BookingCount = usedBookings.Count,
                    NoShowCount = roomBookings.Count - usedBookings.Count,
                    BookedHours = Math.Round(bookedHours, 1),
                    UtilizationPercent = Math.Round(
                        Math.Min(100, bookedHours / availableHours * 100),
                        1),
                };
            }).ToList();

            return new RoomUtilizationReportDto {
                From = from,
                To = to,
                OpeningHoursPerDay = OpeningHoursPerDay,
                Rooms = roomReports,
            };
        }

        public async Task<TrafficReportDto> GetTrafficAsync(
            DateTime from,
            DateTime to,
            string groupBy,
            CancellationToken cancellationToken,
            string? roomId = null,
            int? keyId = null) {
            ValidatePeriod(from, to);

            int periodDays = groupBy switch {
                GroupByDay => 1,
                GroupByWeek => 7,
                _ => throw new ArgumentException("Grouping must be 'day' or 'week'."),
            };

            var roomIds = await GetFilteredRoomIdsAsync(roomId, keyId, cancellationToken);

            var bookingQuery = _context.Bookings
                .AsNoTracking()
                .Where(booking => booking.StartTime >= from && booking.StartTime < to);
            if (roomIds != null) {
                bookingQuery = bookingQuery.Where(booking => roomIds.Contains(booking.RoomId));
            }
            var bookings = await bookingQuery
                .Select(booking => new { booking.StartTime, booking.Status })
                .ToListAsync(cancellationToken);

            var movementQuery = _context.KeyMovements
                .AsNoTracking()
                .Where(movement => movement.Timestamp >= from && movement.Timestamp < to);
            if (keyId.HasValue) {
                movementQuery = movementQuery.Where(movement => movement.KeyId == keyId.Value);
            }
            if (!string.IsNullOrWhiteSpace(roomId)) {
                movementQuery = movementQuery.Where(movement =>
                    movement.Booking != null
                        ? movement.Booking.RoomId == roomId
                        : movement.Key.RoomId == roomId);
            }
            var keyPickups = await movementQuery
                .Select(movement => movement.Timestamp)
                .ToListAsync(cancellationToken);

            int periodCount = (int)Math.Ceiling((to - from).TotalDays / periodDays);
            var periods = Enumerable.Range(0, periodCount)
                .Select(index => new TrafficPeriodDto {
                    PeriodStart = from.AddDays(index * periodDays),
                })
                .ToList();

            int GetPeriodIndex(DateTime time) =>
                Math.Min(periodCount - 1, (int)((time - from).TotalDays / periodDays));

            foreach (var booking in bookings) {
                var period = periods[GetPeriodIndex(booking.StartTime)];
                if (booking.Status == BookingStatuses.NoShow) {
                    period.NoShowCount++;
                }
                else {
                    period.BookingCount++;
                }
            }

            foreach (var pickupTime in keyPickups) {
                periods[GetPeriodIndex(pickupTime)].KeyPickupCount++;
            }

            return new TrafficReportDto {
                From = from,
                To = to,
                GroupBy = groupBy,
                Periods = periods,
            };
        }

        public async Task<IReadOnlyList<ReportKeyOptionDto>> GetKeyOptionsAsync(
            CancellationToken cancellationToken) {
            var keys = await _context.Keys
                .AsNoTracking()
                .OrderBy(key => key.Id)
                .ToListAsync(cancellationToken);

            return keys
                .Select(key => new ReportKeyOptionDto {
                    Id = key.Id,
                    IsMasterKey = key is MasterKey,
                    Label = key is MasterKey masterKey
                        ? masterKey.MasterKeyName
                        : $"#{key.Id} – {key.RoomId ?? "terem nélkül"}",
                })
                .ToList();
        }

        private async Task<List<string>?> GetFilteredRoomIdsAsync(
            string? roomId,
            int? keyId,
            CancellationToken cancellationToken) {
            List<string>? roomIds = null;

            if (keyId.HasValue) {
                var key = await _context.Keys
                    .AsNoTracking()
                    .Include(item => (item as MasterKey)!.AccessibleRooms)
                    .FirstOrDefaultAsync(item => item.Id == keyId.Value, cancellationToken);
                if (key == null) {
                    throw new KeysNotFoundException($"Key not found with id: {keyId.Value}");
                }

                roomIds = key is MasterKey masterKey
                    ? masterKey.AccessibleRooms.Select(room => room.Id).ToList()
                    : key.RoomId == null ? new List<string>() : new List<string> { key.RoomId };
            }

            if (!string.IsNullOrWhiteSpace(roomId)) {
                bool roomExists = await _context.ClassRooms
                    .AnyAsync(room => room.Id == roomId, cancellationToken);
                if (!roomExists) {
                    throw new ClassRoomNotFoundException($"Room not found with id: {roomId}");
                }

                roomIds = roomIds == null
                    ? new List<string> { roomId }
                    : roomIds.Where(id => id == roomId).ToList();
            }

            return roomIds;
        }

        private static void ValidatePeriod(DateTime from, DateTime to) {
            if (to <= from) {
                throw new ArgumentException("The end of the period must be later than its start.");
            }
        }
    }
}
