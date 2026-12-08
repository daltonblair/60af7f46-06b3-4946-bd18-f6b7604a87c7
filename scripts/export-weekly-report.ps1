param(
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$OutputDirectory = 'D:\Fehling\CSV Reports'
$PageSize = 500
$ServiceTimeZone = [TimeZoneInfo]::FindSystemTimeZoneById('Eastern Standard Time')
$InvariantCulture = [System.Globalization.CultureInfo]::InvariantCulture

function Get-EnvironmentValues {
  param([string]$Path)

  $values = @{}
  foreach ($line in Get-Content -LiteralPath $Path -Encoding UTF8) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
      $key = $Matches[1]
      if ($key -ne 'VITE_SUPABASE_URL' -and $key -ne 'SUPABASE_SERVICE_ROLE_KEY') {
        continue
      }
      $value = $Matches[2].Trim()
      if ($value.Length -ge 2 -and
        (($value.StartsWith('"') -and $value.EndsWith('"')) -or
          ($value.StartsWith("'") -and $value.EndsWith("'")))) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      $values[$key] = $value
    }
  }
  return $values
}

function Get-SupabaseRows {
  param(
    [string]$Table,
    [string]$Columns,
    [string]$Filter = ''
  )

  $rows = New-Object 'System.Collections.Generic.List[object]'
  for ($offset = 0; ; $offset += $PageSize) {
    $uri = $script:SupabaseUrl + '/rest/v1/' + $Table + '?select=' + $Columns +
      '&limit=' + $PageSize + '&offset=' + $offset + $Filter
    try {
      $page = Invoke-RestMethod -Method Get -Uri $uri -Headers $script:SupabaseHeaders -TimeoutSec 60
    } catch {
      throw "Supabase read failed for ${Table} at $uri`: $($_.Exception.Message)"
    }
    $pageRows = @($page)
    if ($pageRows.Count -eq 1 -and $null -eq $pageRows[0]) {
      $pageRows = @()
    }
    foreach ($row in $pageRows) {
      $rows.Add($row)
    }
    if ($pageRows.Count -lt $PageSize) {
      return ,$rows.ToArray()
    }
  }
}

function Get-ServiceDate {
  param([DateTimeOffset]$Instant)
  return [TimeZoneInfo]::ConvertTime($Instant, $script:ServiceTimeZone).ToString('yyyy-MM-dd', $script:InvariantCulture)
}

function Get-ServiceMidnightUtc {
  param([string]$ServiceDate)
  $localDate = [DateTime]::ParseExact($ServiceDate, 'yyyy-MM-dd', $script:InvariantCulture)
  $unspecified = [DateTime]::SpecifyKind($localDate, [DateTimeKind]::Unspecified)
  return [TimeZoneInfo]::ConvertTimeToUtc($unspecified, $script:ServiceTimeZone)
}

function Add-ServiceDays {
  param(
    [string]$ServiceDate,
    [int]$Days
  )
  return ([DateTime]::ParseExact($ServiceDate, 'yyyy-MM-dd', $script:InvariantCulture)).AddDays($Days).ToString('yyyy-MM-dd', $script:InvariantCulture)
}

function Convert-ToDateTimeOffset {
  param([string]$Value)
  if ([string]::IsNullOrWhiteSpace($Value)) {
    return $null
  }
  return [DateTimeOffset]::Parse($Value, $script:InvariantCulture, [System.Globalization.DateTimeStyles]::AssumeUniversal)
}

function Format-AuroraTime {
  param([AllowNull()][object]$Instant)
  if ($null -eq $Instant) {
    return ''
  }
  return [TimeZoneInfo]::ConvertTime([DateTimeOffset]$Instant, $script:ServiceTimeZone).ToString('yyyy-MM-dd HH:mm', $script:InvariantCulture)
}

function Format-DurationMinutes {
  param([AllowNull()][object]$Milliseconds)
  if ($null -eq $Milliseconds) {
    return ''
  }
  return [Math]::Round([double]$Milliseconds / 60000, 2, [MidpointRounding]::AwayFromZero)
}

function Format-DurationHours {
  param([AllowNull()][object]$Milliseconds)
  if ($null -eq $Milliseconds) {
    return ''
  }
  return [Math]::Round([double]$Milliseconds / 3600000, 4, [MidpointRounding]::AwayFromZero)
}

function ConvertTo-CsvCell {
  param([AllowNull()][object]$Value)
  if ($null -eq $Value) {
    $text = ''
  } elseif ($Value -is [IFormattable] -and $Value -isnot [string]) {
    $text = $Value.ToString($null, $script:InvariantCulture)
  } else {
    $text = [string]$Value
  }
  if ($text -match '^\s*[=+\-@]') {
    $text = "'$text"
  }
  return '"' + $text.Replace('"', '""') + '"'
}

function Add-ReportRow {
  param(
    [System.Collections.Generic.List[object]]$Rows,
    [string]$ServiceDate,
    [string]$Employee,
    [string]$JobSite,
    [object[]]$Values
  )
  $Rows.Add([pscustomobject]@{
    ServiceDate = $ServiceDate
    Employee = $Employee
    JobSite = $JobSite
    Values = $Values
  })
}

try {
  $projectRoot = Split-Path -Parent $PSScriptRoot
  $environment = Get-EnvironmentValues -Path (Join-Path $projectRoot '.env')
  $supabaseUrl = $environment['VITE_SUPABASE_URL']
  $serviceRoleKey = $environment['SUPABASE_SERVICE_ROLE_KEY']
  if ([string]::IsNullOrWhiteSpace($supabaseUrl) -or [string]::IsNullOrWhiteSpace($serviceRoleKey)) {
    throw 'VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured in the project .env file.'
  }

  $script:SupabaseUrl = $supabaseUrl.TrimEnd('/')
  $script:SupabaseHeaders = @{
    apikey = $serviceRoleKey
    Authorization = "Bearer $serviceRoleKey"
    Accept = 'application/json'
  }

  $now = [DateTimeOffset]::UtcNow
  $serviceToday = Get-ServiceDate -Instant $now
  $today = [DateTime]::ParseExact($serviceToday, 'yyyy-MM-dd', $InvariantCulture)
  $currentWeekStart = $today.AddDays(-[int]$today.DayOfWeek)
  $weekStartDate = $currentWeekStart.AddDays(-7).ToString('yyyy-MM-dd', $InvariantCulture)
  $weekEndDate = $currentWeekStart.AddDays(-1).ToString('yyyy-MM-dd', $InvariantCulture)
  $weekStartUtc = Get-ServiceMidnightUtc -ServiceDate $weekStartDate
  $weekEndUtc = Get-ServiceMidnightUtc -ServiceDate $currentWeekStart.ToString('yyyy-MM-dd', $InvariantCulture)
  $weekStartIso = ([DateTimeOffset]$weekStartUtc).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ", $InvariantCulture)
  $weekEndIso = ([DateTimeOffset]$weekEndUtc).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ", $InvariantCulture)

  $timeFilter = '&clocked_in_at=lte.' + [Uri]::EscapeDataString($weekEndIso) +
    '&or=' + [Uri]::EscapeDataString("(clocked_out_at.is.null,clocked_out_at.gte.$weekStartIso)") +
    '&order=clocked_in_at.asc'
  $historyFilter = "&job_date=gte.$weekStartDate&job_date=lte.$weekEndDate&order=plowed_at.asc"

  $locationRows = Get-SupabaseRows -Table 'plow_locations' -Columns 'id,name,address&order=id'
  $historyRows = Get-SupabaseRows -Table 'plow_job_history' -Columns 'id,location_id,location_name,address,driver_id,driver_name,plow_started_at,plowed_at,job_date' -Filter $historyFilter
  $timeEntryRows = Get-SupabaseRows -Table 'driver_time_entries' -Columns 'id,driver_id,driver_name,clocked_in_at,clocked_out_at,activity_codes,location_id,location_name,vehicle,vehicle_other,review_confirmed_at,review_service_date' -Filter $timeFilter

  $locationsById = @{}
  foreach ($location in $locationRows) {
    $locationsById[$location.id] = $location
  }
  $rows = New-Object 'System.Collections.Generic.List[object]'

  foreach ($entry in $timeEntryRows) {
    $clockedInAt = Convert-ToDateTimeOffset -Value $entry.clocked_in_at
    if ($null -eq $clockedInAt) {
      continue
    }
    $recordedEnd = if ($entry.clocked_out_at) {
      Convert-ToDateTimeOffset -Value $entry.clocked_out_at
    } else {
      $now
    }
    if ($null -eq $recordedEnd -or $recordedEnd -le $clockedInAt) {
      continue
    }

    $segmentStart = if ($clockedInAt -gt ([DateTimeOffset]$weekStartUtc)) { $clockedInAt } else { [DateTimeOffset]$weekStartUtc }
    $segmentEnd = if ($recordedEnd -lt ([DateTimeOffset]$weekEndUtc)) { $recordedEnd } else { [DateTimeOffset]$weekEndUtc }
    if ($segmentEnd -gt $now) {
      $segmentEnd = $now
    }
    $location = if ($entry.location_id -and $locationsById.ContainsKey($entry.location_id)) { $locationsById[$entry.location_id] } else { $null }

    while ($segmentStart -lt $segmentEnd) {
      $serviceDate = Get-ServiceDate -Instant $segmentStart
      $dayEndDate = Add-ServiceDays -ServiceDate $serviceDate -Days 1
      $dayEnd = [DateTimeOffset](Get-ServiceMidnightUtc -ServiceDate $dayEndDate)
      $nextSegmentEnd = if ($segmentEnd -lt $dayEnd) { $segmentEnd } else { $dayEnd }
      $segmentMilliseconds = ($nextSegmentEnd - $segmentStart).TotalMilliseconds
      $siteName = if ($entry.location_name) { $entry.location_name } elseif ($location) { $location.name } else { 'Travel / no assigned site' }
      $activities = foreach ($activity in $entry.activity_codes) {
        switch ($activity) {
          'traveling_to_site' { 'Traveling to site' }
          'plowing' { 'Plowing' }
          'salting' { 'Salting' }
        }
      }
      $vehicle = switch ($entry.vehicle) {
        'skid_steer' { 'Skid Steer' }
        'white_truck' { 'White Truck' }
        'dump_truck' { 'Dump Truck' }
        'other' { if ($entry.vehicle_other) { $entry.vehicle_other.Trim() } else { 'Other' } }
        default { '' }
      }
      $reviewTime = ''
      $reviewDate = ''
      if ($entry.review_service_date -eq $serviceDate -and $entry.review_confirmed_at) {
        $reviewTime = Format-AuroraTime -Instant (Convert-ToDateTimeOffset -Value $entry.review_confirmed_at)
        $reviewDate = $entry.review_service_date
      }
      $values = @(
        $weekStartDate, $weekEndDate, $serviceDate, 'Employee time', $siteName,
        $(if ($entry.location_id) { $entry.location_id } else { '' }),
        $(if ($location) { $location.address } else { '' }),
        $entry.driver_name, ($activities -join ', '), $vehicle,
        (Format-AuroraTime -Instant $clockedInAt),
        $(if ($entry.clocked_out_at) { Format-AuroraTime -Instant (Convert-ToDateTimeOffset -Value $entry.clocked_out_at) } else { '' }),
        (Format-AuroraTime -Instant $segmentStart),
        (Format-AuroraTime -Instant $nextSegmentEnd),
        (Format-DurationMinutes -Milliseconds $segmentMilliseconds),
        (Format-DurationHours -Milliseconds $segmentMilliseconds),
        '', '', '', '',
        $(if ($entry.clocked_out_at) { 'Clocked out' } else { 'Clocked in' }),
        $reviewTime, $reviewDate, $entry.id
      )
      Add-ReportRow -Rows $rows -ServiceDate $serviceDate -Employee $entry.driver_name -JobSite $siteName -Values $values
      $segmentStart = $nextSegmentEnd
    }
  }

  foreach ($job in $historyRows) {
    $startedAt = Convert-ToDateTimeOffset -Value $job.plow_started_at
    $completedAt = Convert-ToDateTimeOffset -Value $job.plowed_at
    $jobMilliseconds = $null
    if ($null -ne $startedAt -and $null -ne $completedAt -and $completedAt -ge $startedAt) {
      $jobMilliseconds = ($completedAt - $startedAt).TotalMilliseconds
    }
    $values = @(
      $weekStartDate, $weekEndDate, $job.job_date, 'Completed plow job',
      $job.location_name, $job.location_id, $job.address, $job.driver_name, 'Plowing', '',
      '', '', '', '', '', '',
      (Format-AuroraTime -Instant $startedAt),
      (Format-AuroraTime -Instant $completedAt),
      (Format-DurationMinutes -Milliseconds $jobMilliseconds),
      (Format-DurationHours -Milliseconds $jobMilliseconds),
      'Completed', '', '', $job.id
    )
    Add-ReportRow -Rows $rows -ServiceDate $job.job_date -Employee $job.driver_name -JobSite $job.location_name -Values $values
  }

  $columns = @(
    'Week Start', 'Week End', 'Service Date', 'Record Type', 'Job Site', 'Job Site ID',
    'Address', 'Employee', 'Activity / Service', 'Equipment', 'Clock In (Aurora)',
    'Clock Out (Aurora)', 'Report Segment Start (Aurora)', 'Report Segment End (Aurora)',
    'Employee Minutes', 'Employee Hours', 'Job Started At (Aurora)',
    'Job Completed At (Aurora)', 'Job Minutes', 'Job Hours', 'Status',
    'Day Review Confirmed At (Aurora)', 'Review Service Date', 'Record ID'
  )
  $csvLines = New-Object 'System.Collections.Generic.List[string]'
  $headerCells = foreach ($column in $columns) { ConvertTo-CsvCell -Value $column }
  $csvLines.Add($headerCells -join ',')
  foreach ($row in ($rows | Sort-Object ServiceDate, Employee, JobSite)) {
    $cells = foreach ($value in $row.Values) { ConvertTo-CsvCell -Value $value }
    $csvLines.Add($cells -join ',')
  }
  $content = [string]::Join("`r`n", $csvLines) + "`r`n"
  $fileName = "Fehling_Weekly_Report_$weekEndDate.csv"
  $filePath = Join-Path $OutputDirectory $fileName

  if ($DryRun) {
    Write-Output "Verified report data for $weekStartDate through $weekEndDate ($($rows.Count) report rows): $filePath"
    exit 0
  }

  New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
  try {
    $stream = [System.IO.File]::Open($filePath, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::Read)
  } catch {
    if (Test-Path -LiteralPath $filePath) {
      Write-Output "Report already exists; left unchanged: $filePath"
      exit 0
    }
    throw
  }
  try {
    $writer = [System.IO.StreamWriter]::new($stream, [System.Text.UTF8Encoding]::new($true))
    $writer.Write($content)
  } finally {
    if ($null -ne $writer) {
      $writer.Dispose()
    } else {
      $stream.Dispose()
    }
  }
  Write-Output "Saved weekly Excel-compatible CSV: $filePath"
} catch {
  Write-Error "Weekly report export failed: $($_.Exception.Message)"
  exit 1
}
