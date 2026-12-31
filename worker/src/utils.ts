export const DEFAULT_DASHBOARD_LAYOUT = [
  { id: 'year_progress', label: 'Year Progress', visible: true, order: 0 },
  { id: 'today_focus', label: "Today's Focus", visible: true, order: 1 },
  { id: 'targets_overview', label: 'Targets Overview', visible: true, order: 2 },
  { id: 'financial_overview', label: 'Financial Overview', visible: true, order: 3 },
  { id: 'upcoming_events', label: 'Upcoming Events', visible: true, order: 4 },
  { id: 'quick_thoughts', label: 'Quick Thoughts', visible: true, order: 5 },
  { id: 'activity_heatmap', label: 'Activity Heatmap', visible: true, order: 6 },
];

export const DEFAULT_NOTIFICATION_PREFS = {
  pendingTransactions: true,
  targetDeadlines: true,
  habitReminders: true,
  opportunityDeadlines: true,
  budgetWarnings: true,
  dailyReflection: true,
  weeklyReview: true,
  quietHoursStart: '23:00',
  quietHoursEnd: '07:00',
};

export const DEFAULT_2027_TIMELINE = [
  { title: 'LFX Mentorship — Spring 2027', organization: 'Linux Foundation', category: 'LFX Mentorship', application_deadline: '2027-02-09', event_start_date: '2027-03-01', official_url: 'https://mentorship.lfx.linuxfoundation.org/', status: 'interested', is_tentative: 1, notes: 'Typical spring term applications close in early February.' },
  { title: 'Outreachy — May 2027 Cohort', organization: 'Software Freedom Conservancy', category: 'Outreachy', application_deadline: '2027-02-06', event_start_date: '2027-05-24', official_url: 'https://www.outreachy.org/', status: 'interested', is_tentative: 1, notes: 'Initial application typically opens in January.' },
  { title: 'Google Summer of Code 2027 — Organizations Announced', organization: 'Google Open Source', category: 'Google Summer of Code', application_deadline: '2027-02-27', event_start_date: '2027-02-27', official_url: 'https://summerofcode.withgoogle.com/', status: 'preparing', is_tentative: 1, notes: 'Shortlist organizations and start contributing.' },
  { title: 'Google Summer of Code 2027 — Proposal Deadline', organization: 'Google Open Source', category: 'Google Summer of Code', application_deadline: '2027-04-06', event_start_date: '2027-03-16', official_url: 'https://summerofcode.withgoogle.com/', status: 'preparing', is_tentative: 1, notes: 'Submit final proposal draft early for mentor feedback.' },
  { title: 'LFX Mentorship — Summer 2027', organization: 'Linux Foundation', category: 'LFX Mentorship', application_deadline: '2027-05-11', event_start_date: '2027-06-01', official_url: 'https://mentorship.lfx.linuxfoundation.org/', status: 'interested', is_tentative: 1, notes: 'Summer term typically runs June–August.' },
  { title: 'MLH Fellowship — Summer 2027', organization: 'Major League Hacking', category: 'Major League Hacking', application_deadline: '2027-04-30', event_start_date: '2027-06-02', official_url: 'https://fellowship.mlh.io/', status: 'interested', is_tentative: 1, notes: 'Rolling admissions — apply early.' },
  { title: 'LFX Mentorship — Fall 2027', organization: 'Linux Foundation', category: 'LFX Mentorship', application_deadline: '2027-08-10', event_start_date: '2027-09-01', official_url: 'https://mentorship.lfx.linuxfoundation.org/', status: 'interested', is_tentative: 1, notes: 'Fall term typically runs September–November.' },
  { title: 'Smart India Hackathon 2027 — Idea Submission', organization: 'Ministry of Education Innovation Cell', category: 'Smart India Hackathon', application_deadline: '2027-09-15', event_start_date: '2027-12-01', official_url: 'https://www.sih.gov.in/', status: 'interested', is_tentative: 1, notes: 'College internal hackathons usually happen August–September.' },
  { title: 'Outreachy — Dec 2027 Cohort', organization: 'Software Freedom Conservancy', category: 'Outreachy', application_deadline: '2027-08-29', event_start_date: '2027-12-06', official_url: 'https://www.outreachy.org/', status: 'interested', is_tentative: 1, notes: 'Winter cohort initial application usually opens in August.' },
  { title: 'Hacktoberfest 2027', organization: 'DigitalOcean', category: 'Open-source programs', application_deadline: '2027-10-31', event_start_date: '2027-10-01', official_url: 'https://hacktoberfest.com/', status: 'interested', is_tentative: 1, notes: 'Annual October open-source contribution month.' },
];

export function nowIso(): string {
  return new Date().toISOString();
}

export function getLocalDateStr(date = new Date(), timeZone = 'Asia/Kolkata'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`;
}

export function getYearProgress(targetYear: number, timeZone = 'Asia/Kolkata') {
  const isLeap = (targetYear % 4 === 0 && targetYear % 100 !== 0) || targetYear % 400 === 0;
  const totalDays = isLeap ? 366 : 365;
  const todayIso = getLocalDateStr(new Date(), timeZone);
  const [y, m, d] = todayIso.split('-').map(Number);

  if (y < targetYear) return { year: targetYear, totalDays, daysElapsed: 0, daysRemaining: totalDays, percentage: 0, todayIso };
  if (y > targetYear) return { year: targetYear, totalDays, daysElapsed: totalDays, daysRemaining: 0, percentage: 100, todayIso };

  const elapsed = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(targetYear, 0, 1)) / 86_400_000) + 1;
  const daysElapsed = Math.max(0, Math.min(elapsed, totalDays));
  return {
    year: targetYear,
    totalDays,
    daysElapsed,
    daysRemaining: totalDays - daysElapsed,
    percentage: Math.round((daysElapsed / totalDays) * 1000) / 10,
    todayIso,
  };
}

export function getDaysRemaining(deadline: string | null, timeZone = 'Asia/Kolkata'): number | null {
  if (!deadline) return null;
  const todayIso = getLocalDateStr(new Date(), timeZone);
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const [dy, dm, dd] = deadline.slice(0, 10).split('-').map(Number);
  if ([ty, tm, td, dy, dm, dd].some(Number.isNaN)) return null;
  return Math.round((Date.UTC(dy, dm - 1, dd) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
}

export function getUrgency(days: number | null) {
  if (days === null) return 'none';
  if (days <= 3) return 'critical';
  if (days <= 14) return 'soon';
  if (days <= 45) return 'upcoming';
  return 'later';
}

export function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}
