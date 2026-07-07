// ----------------------------------------------------------------------------
//  Calendar reminders for discovered bids — no OAuth needed. We generate:
//   · a Google Calendar deep link (opens prefilled event)
//   · an Outlook web deep link (works for outlook.com and Microsoft 365)
//   · an .ics file download (opens Apple Calendar on iOS/macOS, and any
//     desktop calendar app — the universal fallback)
// ----------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, "0");
const ymd = (dateStr) => String(dateStr).slice(0, 10).replace(/-/g, "");
const nextDay = (dateStr) => {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
};

// All-day reminder event for a bid.
export function reminderEvent(row, remindDate) {
  const due = row.due_date ? ` (response due ${row.due_date})` : "";
  return {
    title: `Bid: ${row.title}${due}`,
    date: remindDate, // YYYY-MM-DD
    details: [
      row.agency && `Agency: ${row.agency}`,
      (row.raw?.solicitationNumber || row.source_id) && `Solicitation #: ${row.raw?.solicitationNumber || row.source_id}`,
      row.due_date && `Response due: ${row.due_date}`,
      row.url && `Notice: ${row.url}`,
      "— set from WinningBid",
    ].filter(Boolean).join("\n"),
    location: [row.municipality, row.state].filter(Boolean).join(", "),
  };
}

export function googleCalUrl(ev) {
  const p = new URLSearchParams({
    action: "TEMPLATE",
    text: ev.title,
    dates: `${ymd(ev.date)}/${nextDay(ev.date)}`, // all-day
    details: ev.details,
    location: ev.location || "",
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

export function outlookCalUrl(ev) {
  const p = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: ev.title,
    startdt: String(ev.date).slice(0, 10),
    enddt: String(ev.date).slice(0, 10),
    allday: "true",
    body: ev.details,
    location: ev.location || "",
  });
  return `https://outlook.live.com/calendar/0/deeplink/compose?${p}`;
}

// .ics download — iOS Safari hands this to Apple Calendar; desktop apps too.
export function downloadIcs(ev) {
  const escICS = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  const stamp = new Date().toISOString().replace(/[-:.]/g, "").slice(0, 15) + "Z";
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//WinningBid//bid-reminder//EN",
    "BEGIN:VEVENT",
    `UID:${stamp}-${Math.random().toString(36).slice(2)}@winningbid`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${ymd(ev.date)}`,
    `DTEND;VALUE=DATE:${nextDay(ev.date)}`,
    `SUMMARY:${escICS(ev.title)}`,
    `DESCRIPTION:${escICS(ev.details)}`,
    ev.location ? `LOCATION:${escICS(ev.location)}` : null,
    "BEGIN:VALARM", "TRIGGER:PT9H", "ACTION:DISPLAY", `DESCRIPTION:${escICS(ev.title)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean).join("\r\n");
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "bid-reminder.ics";
  document.body.appendChild(a); a.click();
  document.body.removeChild(a); URL.revokeObjectURL(url);
}

// sensible default: 3 days before the due date (or tomorrow if none/past)
export function defaultRemindDate(dueDate) {
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  let d = tomorrow;
  if (dueDate) {
    const cand = new Date(dueDate + "T00:00:00"); cand.setDate(cand.getDate() - 3);
    if (cand > tomorrow) d = cand;
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
