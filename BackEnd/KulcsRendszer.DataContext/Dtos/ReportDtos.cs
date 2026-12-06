using System;
using System.Collections.Generic;

namespace KulcsRendszer.DataContext.Dtos {
    public class RoomUtilizationReportDto {
        public DateTime From { get; set; }
        public DateTime To { get; set; }
        public int OpeningHoursPerDay { get; set; }
        public List<RoomUtilizationDto> Rooms { get; set; } = new();
    }

    public class RoomUtilizationDto {
        public string RoomId { get; set; } = "";
        public string RoomName { get; set; } = "";
        public int BookingCount { get; set; }
        public int NoShowCount { get; set; }
        public double BookedHours { get; set; }
        public double UtilizationPercent { get; set; }
    }

    public class TrafficReportDto {
        public DateTime From { get; set; }
        public DateTime To { get; set; }
        public string GroupBy { get; set; } = "";
        public List<TrafficPeriodDto> Periods { get; set; } = new();
    }

    public class ReportKeyOptionDto {
        public int Id { get; set; }
        public string Label { get; set; } = "";
        public bool IsMasterKey { get; set; }
    }

    public class TrafficPeriodDto {
        public DateTime PeriodStart { get; set; }
        public int BookingCount { get; set; }
        public int NoShowCount { get; set; }
        public int KeyPickupCount { get; set; }
    }
}
