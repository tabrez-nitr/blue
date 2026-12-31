export type ThemeMode = 'dark' | 'light' | 'system';

export type DashboardWidgetId =
  | 'year_progress'
  | 'today_focus'
  | 'targets_overview'
  | 'financial_overview'
  | 'upcoming_events'
  | 'quick_thoughts'
  | 'activity_heatmap';

export interface DashboardWidgetConfig {
  id: DashboardWidgetId;
  label: string;
  visible: boolean;
  order: number;
}

export interface UserDTO {
  id: string;
  username?: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface UserSettingsDTO {
  theme: ThemeMode;
  currency: string;
  timezone: string;
  activeYear: number;
  monthlyBudgetPaise: number;
  budgetAlertThresholdPct: number;
  hideFinancialsOnLockScreen: boolean;
  showYearDotGrid: boolean;
  dashboardLayout: DashboardWidgetConfig[];
  notificationPrefs: {
    pendingTransactions: boolean;
    targetDeadlines: boolean;
    habitReminders: boolean;
    opportunityDeadlines: boolean;
    budgetWarnings: boolean;
    dailyReflection: boolean;
    weeklyReview: boolean;
    quietHoursStart: string | null;
    quietHoursEnd: string | null;
  };
}

export interface DashboardResponseDTO {
  yearProgress: {
    year: number;
    totalDays: number;
    daysElapsed: number;
    daysRemaining: number;
    percentage: number;
    todayIso: string;
  };
  priorities: Array<{
    id: string;
    date: string;
    title: string;
    completed: boolean;
    position: number;
    targetId: string | null;
    targetTitle?: string | null;
  }>;
  targets: {
    activeCount: number;
    completedCount: number;
    overallProgressPct: number;
    upcomingDeadlines: Array<{
      id: string;
      title: string;
      category: string;
      progressPct: number;
      deadline: string | null;
    }>;
  };
  finance: {
    monthLabel: string;
    monthlyExpensesPaise: number;
    monthlyIncomePaise: number;
    savingsPaise: number;
    monthlyBudgetPaise: number;
    remainingBudgetPaise: number;
    pendingCount: number;
    spendingTrend: Array<{ date: string; label: string; amountPaise: number }>;
  };
  upcomingEvents: Array<{
    id: string;
    title: string;
    organization: string | null;
    category: string;
    daysRemaining: number | null;
    urgency: 'critical' | 'soon' | 'upcoming' | 'later' | 'none';
  }>;
  recentThoughts: Array<{
    id: string;
    content: string;
    type: string;
    createdAt: string;
  }>;
  activityHeatmap: Array<{ date: string; count: number; level: 0 | 1 | 2 | 3 | 4 }>;
  unreadNotifications: number;
  syncedAt: string;
}

export const DEFAULT_DASHBOARD_LAYOUT: DashboardWidgetConfig[] = [
  { id: 'year_progress', label: 'Year Progress', visible: true, order: 0 },
  { id: 'today_focus', label: "Today's Focus", visible: true, order: 1 },
  { id: 'targets_overview', label: 'Targets Overview', visible: true, order: 2 },
  { id: 'financial_overview', label: 'Financial Overview', visible: true, order: 3 },
  { id: 'upcoming_events', label: 'Upcoming Events', visible: true, order: 4 },
  { id: 'quick_thoughts', label: 'Quick Thoughts', visible: true, order: 5 },
  { id: 'activity_heatmap', label: 'Activity Heatmap', visible: true, order: 6 },
];

export const TARGET_CATEGORIES = [
  'Career', 'Academics', 'Programming', 'Open Source',
  'Finance', 'Health and Fitness', 'Personal Development', 'Reading',
] as const;

export const EXPENSE_CATEGORIES = [
  'Food and Dining', 'Groceries', 'Transportation', 'Shopping', 'Education',
  'Entertainment', 'Subscriptions', 'Health', 'Rent', 'Utilities',
  'Investments', 'Personal', 'Other',
] as const;

export const OPPORTUNITY_CATEGORIES = [
  'Google Summer of Code', 'LFX Mentorship', 'Outreachy', 'Major League Hacking',
  'Smart India Hackathon', 'Hackathons', 'Open-source programs', 'Internships',
  'Fellowships', 'Scholarships', 'Conferences', 'Coding competitions', 'Personal events',
] as const;

export const THOUGHT_TYPES = [
  { value: 'quick_note', label: 'Quick Note' },
  { value: 'journal', label: 'Journal' },
  { value: 'idea', label: 'Idea' },
  { value: 'opinion', label: 'Opinion' },
  { value: 'learning', label: 'Learning' },
  { value: 'reflection', label: 'Reflection' },
  { value: 'gratitude', label: 'Gratitude' },
] as const;

export function formatINR(paise: number, options: { hideAmount?: boolean } = {}): string {
  if (options.hideAmount) return '₹••••';
  const rupees = paise / 100;
  const abs = Math.abs(rupees);
  const formatted = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: abs % 1 === 0 ? 0 : 2,
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
  }).format(abs);
  return paise < 0 ? `-${formatted}` : formatted;
}

export function rupeesToPaise(rupees: number | string): number {
  const num = typeof rupees === 'string' ? Number.parseFloat(rupees) : rupees;
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

export function getGreeting(date: Date = new Date(), timeZone = 'Asia/Kolkata'): string {
  const hour = Number.parseInt(
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(date),
    10
  );
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 21) return 'Good evening';
  return 'Good night';
}

export function formatDisplayDate(
  date: Date | string,
  timeZone = 'Asia/Kolkata',
  options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return String(date);
  return new Intl.DateTimeFormat('en-IN', { timeZone, ...options }).format(d);
}
