using System;
using System.Linq;
using KulcsRendszer.DataContext.Entities;

namespace KulcsRendszer.Services.Services {
    internal static class UserNotificationHelper {
        public static void Add(User user, string message) {
            user.Notifications.Add(new NotificationItem {
                Message = message,
                CreatedAt = DateTime.UtcNow
            });

            if (user.Notifications.Count > 30) {
                var oldest = user.Notifications
                    .OrderBy(notification => notification.CreatedAt)
                    .First();
                user.Notifications.Remove(oldest);
            }
        }
    }
}
