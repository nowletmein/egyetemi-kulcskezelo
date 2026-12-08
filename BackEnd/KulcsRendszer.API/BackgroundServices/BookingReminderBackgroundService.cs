using KulcsRendszer.Services.Services;

namespace KulcsRendszer.API.BackgroundServices {
    public class BookingReminderBackgroundService : BackgroundService {
        private readonly IServiceScopeFactory _scopeFactory;
        private readonly ILogger<BookingReminderBackgroundService> _logger;

        public BookingReminderBackgroundService(
            IServiceScopeFactory scopeFactory,
            ILogger<BookingReminderBackgroundService> logger) {
            _scopeFactory = scopeFactory;
            _logger = logger;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken) {
            using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));

            do {
                try {
                    using var scope = _scopeFactory.CreateScope();
                    var reminderService = scope.ServiceProvider
                        .GetRequiredService<IBookingReminderService>();

                    var count = await reminderService.SendDueRemindersAsync(
                        DateTime.Now,
                        stoppingToken);

                    if (count > 0) {
                        _logger.LogInformation(
                            "{Count} booking reminder(s) sent.",
                            count);
                    }
                }
                catch (Exception ex) when (ex is not OperationCanceledException) {
                    _logger.LogError(ex, "Booking reminder check failed.");
                }
            } while (await timer.WaitForNextTickAsync(stoppingToken));
        }
    }
}
