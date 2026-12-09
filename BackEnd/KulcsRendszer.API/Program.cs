using System.Text;
using System.Text.Json.Serialization;
using KulcsRendszer.API.BackgroundServices;
using KulcsRendszer.API.Middleware;
using KulcsRendszer.API.Services;
using KulcsRendszer.DataContext.Context;
using KulcsRendszer.Services.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.IdentityModel.Tokens;

namespace KulcsRendszer.API {
    public class Program {

        public static async Task Main(string[] args) {
            var builder = WebApplication.CreateBuilder(args);
            builder.Services.AddCors(options => {
                options.AddPolicy("ReactPolicy", policy => {
                    policy.WithOrigins("http://localhost:3000")
                          .AllowAnyHeader()
                          .AllowAnyMethod();
                });
            });
            builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(options => {
                options.TokenValidationParameters = new TokenValidationParameters {
                    ValidateIssuer = true,
                    ValidateAudience = true,
                    ValidateLifetime = true,
                    ValidateIssuerSigningKey = true,
                    ValidIssuer = "http://localhost:5000",
                    ValidAudience = "http://localhost:3000",
                    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes("MySuperSecretKeyThatIsAtLeast32CharactersLong!!ADDSFHsfgsdgksgkaowaefagnamfaklfaijg")),
                    RoleClaimType = System.Security.Claims.ClaimTypes.Role,
                    NameClaimType = System.Security.Claims.ClaimTypes.Name,
                    ClockSkew = TimeSpan.Zero
                };
                options.Events = new JwtBearerEvents {
                    OnAuthenticationFailed = context => {
                        Console.WriteLine("Authentication failed: " + context.Exception.Message);
                        return Task.CompletedTask;
                    }
                };
            });

            builder.Services.AddControllers();
            builder.Services.AddSingleton<AuditLogService>();
            builder.Services.AddSingleton<IAuditLogService>(serviceProvider =>
                serviceProvider.GetRequiredService<AuditLogService>());
            builder.Services.AddHostedService(serviceProvider =>
                serviceProvider.GetRequiredService<AuditLogService>());
            builder.Services.AddEndpointsApiExplorer();
            builder.Services.AddSwaggerGen(c => {
                c.AddSecurityDefinition("Bearer", new Microsoft.OpenApi.Models.OpenApiSecurityScheme {
                    Description = "JWT Authorization header using the Bearer scheme.",
                    Name = "Authorization",
                    In = Microsoft.OpenApi.Models.ParameterLocation.Header,
                    Type = Microsoft.OpenApi.Models.SecuritySchemeType.Http,
                    Scheme = "bearer"
                });

                c.AddSecurityRequirement(new Microsoft.OpenApi.Models.OpenApiSecurityRequirement {
                    {
                        new Microsoft.OpenApi.Models.OpenApiSecurityScheme {
                            Reference = new Microsoft.OpenApi.Models.OpenApiReference {
                                Type = Microsoft.OpenApi.Models.ReferenceType.SecurityScheme,
                                Id = "Bearer"
                            }
                        },
                        new string[] {}
                    }
                });
            });

            builder.Services.AddScoped<IUserService, UserService>();
            builder.Services.AddScoped<IRoomService, RoomService>();
            builder.Services.AddScoped<IBookingService, BookingService>();
            builder.Services.AddScoped<IBuildingService, BuildingService>();
            builder.Services.AddScoped<IFloorService, FloorService>();
            builder.Services.AddScoped<IKeyService, KeyService>();
            builder.Services.AddScoped<INoShowService, NoShowService>();
            builder.Services.AddScoped<IBookingReminderService, BookingReminderService>();
            builder.Services.AddScoped<IIssueTicketService, IssueTicketService>();
            builder.Services.AddScoped<IMaintenanceService, MaintenanceService>();
            builder.Services.AddScoped<IReportService, ReportService>();
            builder.Services.AddHostedService<NoShowBackgroundService>();
            builder.Services.AddHostedService<BookingReminderBackgroundService>();
            builder.Services.AddHostedService<UnreturnedKeyMonitor>();
            builder.Services.Configure<SmtpSettings>(builder.Configuration.GetSection("SmtpSettings"));
            builder.Services.AddScoped<IEmailService, SmtpEmailService>();

            builder.Services.AddDbContext<KulcsRendszerDbContext>(options =>
                options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection") ?? "Server=database,1433;Database=KulcsRendszerDb;User Id=sa;Password=YourPassword123!;TrustServerCertificate=true",
                sqlOptions => sqlOptions.EnableRetryOnFailure(
                    maxRetryCount: 10,
                    maxRetryDelay: TimeSpan.FromSeconds(5),
                    errorNumbersToAdd: null)));

            builder.Services.AddHealthChecks()
            .AddDbContextCheck<KulcsRendszerDbContext>();

            builder.Services.AddControllers()
            .AddJsonOptions(options => {
                options.JsonSerializerOptions.ReferenceHandler = ReferenceHandler.IgnoreCycles;
            });
            var app = builder.Build();

            if (app.Environment.IsDevelopment()) {
                app.UseSwagger();
                app.UseSwaggerUI();
            }

            app.UseCors("ReactPolicy");

            app.UseMiddleware<ApiExceptionHandlingMiddleware>();

            app.UseAuthentication();
            app.UseMiddleware<AuditLogMiddleware>();
            app.UseAuthorization();

            app.MapControllers();
            app.MapHealthChecks("/api/health");
            app.MapGet("/", () => "A váz sikeresen elindult!");

            const int maxMigrationAttempts = 5;
            var migrationSucceeded = false;

            for (var attempt = 1; attempt <= maxMigrationAttempts; attempt++) {
                try {
                    using var scope = app.Services.CreateScope();
                    var dbContext = scope.ServiceProvider.GetRequiredService<KulcsRendszerDbContext>();
                    await dbContext.Database.MigrateAsync();
                    migrationSucceeded = true;
                    break;
                }
                catch (Exception ex) {
                    Console.WriteLine($"Adatbázis migráció hiba ({attempt}/{maxMigrationAttempts}): {ex.Message}");
                    if (attempt == maxMigrationAttempts) {
                        throw;
                    }
                    await Task.Delay(TimeSpan.FromSeconds(5));
                }
            }

            if (migrationSucceeded && app.Environment.IsDevelopment()) {
                using var scope = app.Services.CreateScope();
                await DbInitializer.SeedAsync(scope.ServiceProvider, builder.Configuration);
            }

            app.Run();
        }
    }
}
