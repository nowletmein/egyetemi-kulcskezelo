using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using KulcsRendszer.DataContext.Dtos;
using KulcsRendszer.Services.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace KulcsRendszer.API.Controllers {
    [ApiController]
    [Route("api/reports")]
    [Authorize(Roles = "Igazgato")]
    public class ReportController : ControllerBase {
        private readonly IReportService _reportService;

        public ReportController(IReportService reportService) {
            _reportService = reportService;
        }

        [HttpGet("utilization")]
        [ProducesResponseType(typeof(RoomUtilizationReportDto), StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public async Task<ActionResult<RoomUtilizationReportDto>> GetUtilization(
            [FromQuery] DateTime from,
            [FromQuery] DateTime to,
            CancellationToken cancellationToken) {
            var report = await _reportService.GetRoomUtilizationAsync(from, to, cancellationToken);
            return Ok(report);
        }

        [HttpGet("traffic")]
        [ProducesResponseType(typeof(TrafficReportDto), StatusCodes.Status200OK)]
        [ProducesResponseType(StatusCodes.Status400BadRequest)]
        public async Task<ActionResult<TrafficReportDto>> GetTraffic(
            [FromQuery] DateTime from,
            [FromQuery] DateTime to,
            [FromQuery] string groupBy,
            [FromQuery] string? roomId,
            [FromQuery] int? keyId,
            CancellationToken cancellationToken) {
            var report = await _reportService.GetTrafficAsync(
                from,
                to,
                groupBy,
                cancellationToken,
                roomId,
                keyId);
            return Ok(report);
        }

        [HttpGet("keys")]
        [ProducesResponseType(typeof(IReadOnlyList<ReportKeyOptionDto>), StatusCodes.Status200OK)]
        public async Task<ActionResult<IReadOnlyList<ReportKeyOptionDto>>> GetKeyOptions(
            CancellationToken cancellationToken) {
            var keys = await _reportService.GetKeyOptionsAsync(cancellationToken);
            return Ok(keys);
        }
    }
}
