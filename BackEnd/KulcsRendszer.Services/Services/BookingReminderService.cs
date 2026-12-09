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
        private readonly IEmailService _emailService;

        public BookingReminderService(
            KulcsRendszerDbContext context,
            IEmailService emailService) {
            _context = context;
            _emailService = emailService;
        }

        public async Task<int> SendDueRemindersAsync(
            DateTime now,
            CancellationToken cancellationToken) {
            var reminderDeadline = now.AddMinutes(15);
            var bookings = await _context.Bookings
                .Include(booking => booking.User)
                    .ThenInclude(user => user.Notifications)
                .Where(booking =>
                    booking.Status == BookingStatuses.Active &&
                    booking.StartTime > now &&
                    booking.StartTime <= reminderDeadline &&
                    !booking.KeyMovements.Any())
                .OrderBy(booking => booking.StartTime)
                .ToListAsync(cancellationToken);

            var remindersSent = 0;
            foreach (var booking in bookings) {
                var reminderKey = $"A foglalásod (#{booking.Id}) 15 perc múlva kezdődik:";
                var alreadySent = booking.User?.Notifications.Any(
                    notification => notification.Message.StartsWith(
                        reminderKey,
                        StringComparison.Ordinal)) ?? false;

                if (alreadySent) {
                    continue;
                }

                var message = $"{reminderKey} {booking.RoomId}, " +
                    $"{booking.StartTime:yyyy.MM.dd HH:mm}. Ideje elindulni a kulcsért.";

                UserNotificationHelper.Add(
                    booking.User,
                    message);

                await _emailService.SendAsync(
                    booking.User.Email,
                    booking.User.Name,
                    $"Foglalás emlékeztető (#{booking.Id})",
                    message,
                    cancellationToken);

                remindersSent++;
            }

            if (remindersSent > 0) {
                await _context.SaveChangesAsync(cancellationToken);
            }

            return remindersSent;
        }
    }
}
