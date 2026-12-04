export type RecipeSource = 'URL' | 'CLAUDE' | 'MANUAL';

/** A titled group of ingredients or steps. title is null for the default group. */
export interface Section {
  title: string | null;
  items: string[];
}

export interface RecipeSummary {
  id: string;
  title: string;
  image: string | null;
  source: RecipeSource;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  favorite: boolean;
  needsReview: boolean;
  createdAt: string;
  tags: string[];
}

export interface Recipe extends RecipeSummary {
  description: string | null;
  sourceUrl: string | null;
  servings: string | null;
  ingredients: Section[];
  instructions: Section[];
  notes: string | null;
  /** Set while the recipe has a public link at /s/<shareToken>. */
  shareToken: string | null;
  updatedAt: string;
}

/** Mise en place. Numbers index the recipe's ingredient lines and steps, counted across sections. */
export interface PrepPlan {
  tasks: { text: string; ingredients: number[] }[];
  bowls: { step: number; label: string; items: { ingredient: number; note: string | null }[] }[];
}

/**
 * A recipe as a tree for the tabular view. Inputs index the recipe's ingredient
 * lines (counted across sections) or earlier actions; the last action is the dish.
 */
export interface RecipeTable {
  setup: string[];
  actions: {
    label: string;
    detail: string | null;
    step: number;
    inputs: { kind: 'ingredient' | 'action'; index: number; note: string | null }[];
  }[];
}

export type RecipeInput = Omit<Recipe, 'id' | 'image' | 'needsReview' | 'shareToken' | 'createdAt' | 'updatedAt'> & {
  /** Omit to keep the current image, a URL to download a new one, or null to remove it. */
  imageUrl?: string | null;
  /** A photo already uploaded with api.uploadImage. */
  uploadedImage?: string;
};

/** A recipe extracted from a link or pasted text, not yet saved. */
export interface RecipeDraft {
  title: string;
  description: string | null;
  sourceUrl: string | null;
  imageUrl: string | null;
  servings: string | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  ingredients: Section[];
  instructions: Section[];
  notes: string | null;
  tags: string[];
  /** A photo already stored on the server (from a photo import). */
  uploadedImage?: string | null;
}

export type ImportMethod = 'jsonld' | 'microdata' | 'ai' | 'generated';

export interface ImportResult {
  draft: RecipeDraft;
  method: ImportMethod;
  duplicateOf: { id: string; title: string } | null;
  uploadedImage?: string | null;
}

export type ImportStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'DUPLICATE' | 'FAILED';

export interface ImportJob {
  id: string;
  url: string;
  status: ImportStatus;
  method: ImportMethod | null;
  error: string | null;
  recipe: { id: string; title: string } | null;
  createdAt: string;
}

export interface PlanItem {
  id: string;
  scale: number;
  createdAt: string;
  cookedAt: string | null;
  addedBy: { name: string } | null;
  meal: { id: string; name: string } | null;
  recipe: PlannedRecipe;
}

/** The recipe fields needed to plan, scale and shop for a recipe. */
export interface PlannedRecipe {
  id: string;
  title: string;
  image: string | null;
  servings: string | null;
  totalMinutes: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  ingredients: Section[];
}

export interface MealSummary {
  id: string;
  name: string;
  notes: string | null;
  servings: number | null;
  updatedAt: string;
  recipeCount: number;
  recipeTitles: string[];
  images: string[];
}

export interface Meal {
  id: string;
  name: string;
  notes: string | null;
  servings: number | null;
  /** Set while the meal has a public link at /s/<shareToken>. */
  shareToken: string | null;
  recipes: { scale: number; recipe: PlannedRecipe }[];
}

export interface MealInput {
  name: string;
  notes: string | null;
  servings: number | null;
  recipes: { recipeId: string; scale: number }[];
}

export interface GroceryItem {
  id: string;
  text: string;
  aisle: string | null;
  checked: boolean;
  createdAt: string;
  recipe: { id: string; title: string } | null;
}

/** Lines for the same item ("2 lb carrots", "3 carrots"), shown and ticked as one row. */
export interface GroceryGroup {
  key: string;
  /** The shared item name ("carrots"). */
  name: string;
  aisle: string | null;
  checked: boolean;
  /** One amount to buy across the lines, once estimated. */
  buy: string | null;
  items: GroceryItem[];
}

export type ConnectorStatus =
  | { enabled: false }
  | { enabled: true; createdAt: string; lastUsedAt: string | null };

export interface User {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  createdAt?: string;
}

export type NoteKind = 'NOTE' | 'REMINDER' | 'APPOINTMENT';

/** A note, reminder or appointment. All-day times sit at 12:00 UTC on their date. */
export interface Note {
  id: string;
  kind: NoteKind;
  title: string;
  body: string | null;
  startsAt: string | null;
  endsAt: string | null;
  allDay: boolean;
  location: string | null;
  /** Notes only: the group it's filed under ("Medical"), or null. */
  group: string | null;
  /** An RRULE when it repeats; startsAt is the first occurrence. */
  recurrence: string | null;
  image: string | null;
  /** For a repeating reminder: when the latest occurrence was ticked off. */
  doneAt: string | null;
  googleEventId: string | null;
  syncPending: boolean;
  syncError: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: { name: string } | null;
}

export interface NoteInput {
  kind: NoteKind;
  title: string;
  body: string | null;
  startsAt: string | null;
  endsAt: string | null;
  allDay: boolean;
  location: string | null;
  group: string | null;
  recurrence: string | null;
}

/** A dish Claude offers for a recipe request, before writing it out. */
export interface RecipeIdea {
  title: string;
  blurb: string;
}

/** What capture read out of the input: local dates and times, not yet saved. */
export interface NoteDraft {
  kind: NoteKind;
  title: string;
  body: string | null;
  date: string | null;
  time: string | null;
  endDate: string | null;
  endTime: string | null;
  location: string | null;
  group: string | null;
  recurrence: string | null;
  uploadedImage: string | null;
}

export type CaptureResult =
  | { kind: 'note'; note: NoteDraft; slot?: TaskSlot }
  | { kind: 'recipe'; recipe: ImportResult }
  | { kind: 'recipeIdeas'; request: string; ideas: RecipeIdea[] }
  | { kind: 'groceries'; items: string[] }
  | { kind: 'findTime'; find: FindTimeResult };

/** The family calendar for Today, from the start of today on. */
export interface TodayCalendar {
  connected: boolean;
  error: string | null;
  calendarName: string | null;
  events: {
    title: string;
    /** Timed events; all-day ones have allDayDate and allDayEnd (exclusive) instead. */
    start: string | null;
    end: string | null;
    allDayDate: string | null;
    allDayEnd: string | null;
    location: string | null;
    /** Marked "free" in Google Calendar: it doesn't take anyone's time. */
    free: boolean;
    /** Set when it's an appointment saved in this app. */
    noteId: string | null;
    /** Whose it is, read from its title (Today only; null before the household is set up). */
    owner?: EventOwner | null;
  }[];
  /** The household, for naming owners (Today only). */
  people?: { id: string; name: string; adult: boolean }[];
  /** The household person who's looking, or null if their name isn't in the household. */
  me?: string | null;
  /** The hours Today counts free time in, "07:00" to "21:00" (Today only). */
  day?: { start: string; end: string } | null;
}

/** Whose a calendar event is. No people and not everyone or unsure: it takes no one's time. */
export interface EventOwner {
  people: string[];
  everyone: boolean;
  /** Couldn't be told from the title; counts as everyone's. */
  unsure: boolean;
}

/** Search across Mise and the family calendar's history. */
export interface SearchResult {
  notes: Note[];
  /** Calendar events Mise doesn't already have (see TodayCalendar). */
  calendar: TodayCalendar['events'];
  calendarError: string | null;
  calendarConnected: boolean;
}

export interface HouseholdPerson {
  /** Missing for someone just added in Settings. */
  id?: string;
  name: string;
  aliases: string[];
  adult: boolean;
}

export interface Household {
  people: (HouseholdPerson & { id: string })[];
  /** "07:20"; null for no school. */
  schoolStart: string | null;
  schoolEnd: string | null;
  travelMinutes: number;
  hoursStart: string;
  hoursEnd: string;
  /** The hours of the day Today counts free time in. */
  dayStart: string;
  dayEnd: string;
}

/** A "find a time" request as Capture read it; sent back as-is to search again. */
export interface FindTimeInput {
  title: string;
  location: string | null;
  details: string | null;
  people: string[];
  from: string;
  to: string;
  durationMinutes: number;
  hoursStart: string | null;
  hoursEnd: string | null;
  days: string[] | null;
  /** Each way; null for the household's usual. */
  travelMinutes?: number | null;
}

/** How the app picked a task's time, for the check screen. */
export interface TaskSlot {
  /** What was looked at, or why nothing could be. */
  summary: string;
  /** The search, for "Pick another time"; null when it couldn't run. */
  input: FindTimeInput | null;
  notes: string[];
  /** With a deadline: when it's due and why this time ("By Mon, Mar 15, 2027. Contractors book up…"). */
  why: string | null;
  /** The booked time's day, for the timeline, and who's who in it. */
  day: { view: FindTimeDayView; people: FindTimeResult['people'] } | null;
}

export interface FindTimeOption {
  day: string;
  window: string;
  reasons: string[];
  missesSchool: boolean;
  /** The appointment it becomes. */
  draft: { date: string; time: string; endTime: string; body: string | null };
  dayView: FindTimeDayView;
}

/** An option's day, for the timeline. Times are minutes since midnight. */
export interface FindTimeDayView {
  /** The hours to draw. */
  from: number;
  to: number;
  /** Timed events that day. No people and not everyone: it takes no one's time. */
  events: { title: string; start: number; end: number; everyone: boolean; people: string[] }[];
  allDay: string[];
  /** Travel there, the visit, travel back, at the earliest start; lastStart is the latest start that works. */
  trip: { start: number; visitStart: number; visitEnd: number; end: number; lastStart: number };
  school: { start: number; end: number } | null;
}

/** Whose an event is, by its title. No people and not everyone (and not unsure): it takes no one's time. */
export interface EventTagInfo {
  title: string;
  people: string[];
  everyone: boolean;
  unsure: boolean;
  byHand: boolean;
}

export interface FindTimeResult {
  input: FindTimeInput;
  summary: string;
  /** Each way, as used. */
  travelMinutes: number;
  options: FindTimeOption[];
  notes: string[];
  calendar: EventTagInfo[];
  people: { id: string; name: string; adult: boolean }[];
}

export interface GoogleStatus {
  /** GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set on the server. */
  configured: boolean;
  connected: boolean;
  email: string | null;
  calendarId: string | null;
  calendarName: string | null;
  /** Where reminders go; null means with appointments. */
  remindersCalendarId: string | null;
  remindersCalendarName: string | null;
  /** Google event colorId "1"-"11", or null for the calendar's own color. */
  remindersColor: string | null;
  /** The connection stopped working and needs reconnecting. */
  error: string | null;
  connectedBy: string | null;
  pending: number;
  failed: number;
}

export type FinanceAccountKind = 'CHECKING' | 'SAVINGS' | 'CREDIT_CARD' | 'LOAN' | 'INVESTMENT' | 'OTHER';

export interface FinanceAccount {
  id: string;
  institution: string;
  name: string;
  kind: FinanceAccountKind;
  /** As the bank reports it: negative for what's owed on cards and loans. */
  balance: number;
  availableBalance: number | null;
  balanceDate: string;
  /** Investment positions SimpleFIN reports. */
  holdings: number;
  transactions: number;
  /** Of those, how many came from a CSV download. */
  imported: number;
  firstDate: string | null;
  lastDate: string | null;
}

/** Settings → Money: the SimpleFIN connection and what it brought in. */
export interface MoneyStatus {
  connected: boolean;
  /** SimpleFIN stopped accepting Mise's access; needs a new setup token. */
  error: string | null;
  /** What SimpleFIN said was wrong on the last sync, like a bank needing its sign-in redone. */
  warnings: string[];
  lastSyncAt: string | null;
  backfilledAt: string | null;
  connectedBy: string | null;
  syncing: boolean;
  accounts: FinanceAccount[];
}

/** Spending (refunds included, as plus amounts), income, a transfer between our own accounts, or saving. */
export type MoneyKind = 'SPENDING' | 'INCOME' | 'TRANSFER' | 'SAVING';

export interface FinanceCategory {
  id: string;
  name: string;
  /** A fixed cost (insurance) rather than a flexible one (groceries). */
  fixed: boolean;
  position: number;
  transactions: number;
}

export interface MoneyTransaction {
  id: string;
  /** "2026-10-14", the day of the purchase at home. */
  date: string;
  /** The merchant's name, or the bank's description if it hasn't been read yet. */
  merchant: string;
  merchantKey: string | null;
  description: string;
  account: string;
  institution: string;
  /** Negative is money out of the account. */
  amount: number;
  kind: MoneyKind | null;
  categoryId: string | null;
  category: string | null;
  pending: boolean;
  needsLook: boolean;
  byHand: boolean;
  /** A special occasion rather than a habit; null until decided. */
  oneOff: boolean | null;
  /** Matched with the same money on another of our accounts. */
  paired: boolean;
}

export interface MoneyMonth {
  month: string;
  totals: { income: number; spending: number; saving: number };
  /** Across all months. */
  needsLook: number;
  transactions: MoneyTransaction[];
}

interface MoneyTotals {
  income: number;
  /** Net of refunds. */
  spending: number;
  /** Net of money taken back out (negative when more came out than went in). */
  saving: number;
}

/** The Money tab's overview of one month. */
export interface MoneyOverview {
  month: string;
  current: boolean;
  /** Days of the month so far (all of them for a past month). */
  day: number;
  daysInMonth: number;
  totals: MoneyTotals;
  /** Averages of recent complete months, or null before there are any. oneOffs: spent on one-offs, all categories. */
  typical: (MoneyTotals & { months: string[]; oneOffs: number }) | null;
  /** Spending added up day by day. */
  pace: { actual: number[]; typical: number[] | null };
  /** spent includes this month's one-offs (oneOffs); typical is the habit, one-offs left out. */
  categories: { id: string; name: string; fixed: boolean; spent: number; oneOffs: number; typical: number | null }[];
  /** Up to 12 months ending with this one. Partial months are missing some accounts. */
  history: (MoneyTotals & { month: string; partial: boolean; current: boolean })[];
  completeFrom: string | null;
  /** This month's budget; null for past months. */
  budget: BudgetPlan | null;
  /** Claude's recap: this month's, for a past month; early in a month, last month's. */
  recap: MoneyRecap | null;
  /** Categories being brought down to a target (current month only). */
  watches: WatchStatus[];
}

export interface MoneyRecap {
  month: string;
  headline: string;
  points: string[];
  createdAt: string;
}

/** A charge that repeats about monthly: a bill, subscription or membership. */
export interface RecurringCharge {
  name: string;
  categoryId: string | null;
  amount: number;
  /** The amount before the latest price rise. */
  was: number | null;
  monthly: number;
  lastDate: string;
  months: number;
  isNew: boolean;
}

export interface IncomeSource {
  name: string;
  /** Usual deposit. */
  amount: number;
  perMonth: number;
  monthly: number;
  /** Deposits well above the usual one (bonuses) in recent months. */
  extra: number;
  lastDate: string;
}

export interface BudgetBill {
  name: string;
  categoryId: string;
  /** A month, as of the latest month it was charged. */
  amount: number;
  /** This month so far. */
  paid: number;
  /** Day of the month it usually comes. */
  day: number;
  isNew: boolean;
  /** counted: in the budget. suggested: new, waiting to be confirmed. ignored: not monthly. added: typed in. */
  state: 'counted' | 'suggested' | 'ignored' | 'added';
}

/** This month's budget: a plan that has to add up against income. */
export interface BudgetPlan {
  month: string;
  income: { expected: number; found: number; byHand: boolean; sources: IncomeSource[] };
  saving: number;
  /** Room for one-offs (celebrations, events): usual months' one-offs, or typed in. */
  oneOffs: { planned: number; usual: number | null; byHand: boolean };
  bills: BudgetBill[];
  categories: {
    id: string;
    name: string;
    fixed: boolean;
    budget: number;
    from: 'bills' | 'usual' | 'hand' | 'watch';
    usual: number | null;
    /** This month so far, habit only. */
    spent: number;
    oneOffs: number;
  }[];
  totals: { fixed: number; everyday: number; forEveryday: number; unplanned: number; budget: number };
}

/** One merchant's unsettled transactions in the needs-a-look list. */
export interface ReviewGroup {
  name: string;
  keys: string[];
  count: number;
  total: number;
  firstDate: string;
  lastDate: string;
  example: string;
  /** The AI's best guess. */
  kind: MoneyKind | null;
  categoryId: string | null;
  accounts: string[];
  ids: string[];
}

/** What importing a CSV did, or would do on a dry run. */
export interface ImportSummary {
  rows: number;
  covered: number;
  added: number;
  duplicates: number;
  signs: 'same' | 'opposite' | 'unknown';
  firstDate: string | null;
  lastDate: string | null;
}

export interface GoogleCalendarChoice {
  id: string;
  name: string;
  primary: boolean;
}

/** A place Today's weather is for (Settings → Weather). */
export interface WeatherPlace {
  name: string;
  lat: number;
  lon: number;
}

export interface Weather {
  place: string;
  high: number;
  low: number;
  /** Only when rain or snow is likely during the rest of the day. */
  wet: { kind: 'rain' | 'snow'; chance: number; when: string } | null;
}

/** A recipe Claude wrote for a plan; saved only when the plan is added to the week. */
export interface PlanDraft {
  key: string;
  title: string;
  description: string;
  servings: string;
  prepMinutes: number;
  cookMinutes: number;
  ingredients: string[];
  steps: string[];
  items: { line: number; name: string; amount: number | null; unit: string | null; kind: 'staple' | 'keeps' | 'perishable' | 'meat' }[];
  /** Saved recipes that are essentially this one. */
  similarTo: { id: string; title: string }[];
}

/** Recipes planned together because they share ingredients (see server/src/weekPlanner.ts). */
export interface PlanSuggestion {
  recipes: {
    /** Recipe id, or a draft's key. */
    key: string;
    id: string | null;
    title: string;
    image: string | null;
    totalMinutes: number | null;
    /** Ingredients it shares with the others. */
    shares: string[];
    draft: PlanDraft | null;
  }[];
  shared: {
    name: string;
    kind: 'staple' | 'keeps' | 'perishable' | 'meat';
    uses: { key: string; title: string; line: string }[];
    /** All of it together, when the amounts add up. */
    total: string | null;
  }[];
  /** Different things to buy, staples aside. */
  toBuy: number;
}

export interface OneOffCharge {
  id: string;
  date: string;
  merchant: string;
  amount: number;
}

/** One category up close (Money → a category). Amounts are charges as positive numbers. */
export interface CategoryDetail {
  category: { id: string; name: string; fixed: boolean };
  month: string;
  current: boolean;
  budget: number | null;
  /** Its usual month, habit only. */
  usual: number | null;
  usualMonths: string[];
  history: { month: string; habit: number; oneOffs: number; partial: boolean; current: boolean }[];
  stats: {
    habit: number;
    oneOffs: number;
    charges: number;
    average: number | null;
    merchants: { name: string; charges: number; total: number }[];
    /** Monday first. */
    weekdays: { total: number; charges: number }[];
  };
  maybeOneOffs: OneOffCharge[];
  oneOffs: OneOffCharge[];
  watch: WatchStatus | null;
  canWatch: boolean;
}

/** A category brought down to a target a step a month, with a weekly allowance. */
export interface WatchStatus {
  categoryId: string;
  name: string;
  /**
   * goal: stepping down to a target, with an allowance. budget: no goal, held to the
   * category's own budget. usual: no goal or budget, set against a usual week.
   */
  mode: 'goal' | 'budget' | 'usual';
  /** Null when kept an eye on without a goal. */
  target: number | null;
  /** The habit when watching started. */
  start: number;
  months: number;
  paused: boolean;
  /** 0-based. */
  step: number;
  /** This month's step (goal), its budget (budget), or its usual month (usual). */
  monthAmount: number;
  steps: { month: string; amount: number }[];
  /** Habit this month so far. */
  spent: number;
  /** This week: what it has (carry-over included; a usual week, with no goal or budget), spent, and left. */
  week: { from: string; to: string; allowance: number; spent: number; left: number };
  weeks: { from: string; to: string; allowance: number; spent: number }[];
}

