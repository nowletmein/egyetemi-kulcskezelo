using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using KulcsRendszer.DataContext.Context;
using KulcsRendszer.DataContext.Enums;
using Microsoft.EntityFrameworkCore;

namespace KulcsRendszer.Services.Services {
    public interface IBookingReminderService {
        Task<int> SendDueRemindersAsync(
            DateTime now,
            CancellationToken cancellationToken);
    }

    public class BookingReminderService : IBookingReminderService {
        private readonly KulcsRendszerDbContext _context;

        public BookingReminderService(KulcsRendszerDbContext context) {
            _context = context;
        }

        public async Task<int> SendDueRemindersAsync(
            DateTime now,
            CancellationToken cancellationToken) {
            var reminderWindowStart = now.AddMinutes(14);
            var reminderDeadline = now.AddMinutes(15);
            var bookings = await _context.Bookings
                .Include(booking => booking.User)
                .Where(booking =>
                    booking.Status == BookingStatuses.Active &&
                    booking.StartTime > reminderWindowStart &&
                    booking.StartTime <= reminderDeadline &&
                    !booking.KeyMovements.Any())
                .OrderBy(booking => booking.StartTime)
                .ToListAsync(cancellationToken);

            var remindersSent = 0;
            foreach (var booking in bookings) {
                var reminderKey = $"A foglalásod (#{booking.Id}) 15 perc múlva kezdődik:";
                if (booking.User.Notifications.Any(notification =>
                    notification.Message.StartsWith(
                        reminderKey,
                        StringComparison.Ordinal))) {
                    continue;
                }

                UserNotificationHelper.Add(
                    booking.User,
                    $"{reminderKey} {booking.RoomId}, " +
                    $"{booking.StartTime:yyyy.MM.dd HH:mm}. Ideje elindulni a kulcsért.");
                remindersSent++;
            }

            if (remindersSent > 0) {
                await _context.SaveChangesAsync(cancellationToken);
            }

            return remindersSent;
        }
    }
}
