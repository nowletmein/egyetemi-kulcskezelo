using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using KulcsRendszer.DataContext.Context;
using KulcsRendszer.DataContext.Dtos;
using KulcsRendszer.DataContext.Enums;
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
            CancellationToken cancellationToken) {
            ValidatePeriod(from, to);

            int periodDays = groupBy switch {
                GroupByDay => 1,
                GroupByWeek => 7,
                _ => throw new ArgumentException("Grouping must be 'day' or 'week'."),
            };

            var bookings = await _context.Bookings
                .AsNoTracking()
                .Where(booking => booking.StartTime >= from && booking.StartTime < to)
                .Select(booking => new { booking.StartTime, booking.Status })
                .ToListAsync(cancellationToken);

            var keyPickups = await _context.KeyMovements
                .AsNoTracking()
                .Where(movement => movement.Timestamp >= from && movement.Timestamp < to)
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

        private static void ValidatePeriod(DateTime from, DateTime to) {
            if (to <= from) {
                throw new ArgumentException("The end of the period must be later than its start.");
            }
        }
    }
}
