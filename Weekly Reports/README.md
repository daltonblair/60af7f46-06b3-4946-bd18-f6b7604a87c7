# Weekly Reports

Use **Dispatcher View → Driver hours & time log** to select a week and download
an Excel-compatible CSV. The filename includes the Sunday-to-Saturday service
date range in Aurora time, for example:

```text
weekly-report-2026-11-29-to-2026-12-05.csv
```

Move each downloaded file into this folder and commit/push it to keep the weekly
archive in the GitHub repository. The web app downloads the report to the
browser's configured downloads location; it cannot write files into the
repository or commit them to GitHub automatically.

The CSV includes filterable columns for job site, employee, activity, equipment,
time period, employee hours, completed-job duration, status, and end-of-day
review. Employee entries that cross Aurora service dates are split into daily
segments so the reported minutes can be summed by day or week. Completed plow
jobs are listed as a separate record type.

Open the CSV in Microsoft Excel. To enable filter dropdowns on every column,
select the header and data, then choose **Insert → Table** (or press **Ctrl+T**)
and confirm that the table has headers.
