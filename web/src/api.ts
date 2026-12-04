import type {
  BudgetPlan,
  WatchStatus,
  CategoryDetail,
  CaptureResult,
  ConnectorStatus,
  FindTimeInput,
  FindTimeResult,
  Household,
  HouseholdPerson,
  GoogleCalendarChoice,
  GoogleStatus,
  GroceryGroup,
  FinanceAccountKind,
  FinanceCategory,
  ImportSummary,
  Meal,
  MealInput,
  MealSummary,
  MoneyKind,
  MoneyMonth,
  MoneyOverview,
  MoneyStatus,
  MoneyRecap,
  RecurringCharge,
  ReviewGroup,
  Note,
  NoteInput,
  PlanDraft,
  PlanItem,
  PlanSuggestion,
  PrepPlan,
  RecipeTable,
  ImportJob,
  ImportResult,
  Recipe,
  RecipeIdea,
  RecipeInput,
  RecipeSummary,
  SearchResult,
  TodayCalendar,
  User,
  Weather,
  WeatherPlace,
} from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** The rest of the error response, e.g. canWrite on a failed import. */
    public data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    // FormData bodies set their own multipart Content-Type.
    headers:
      typeof init.body === 'string'
        ? { 'Content-Type': 'application/json', ...init.headers }
        : init.headers,
    credentials: 'same-origin',
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`, data);
  return data as T;
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const api = {
  me: () => request<User>('/api/auth/me'),
  login: (email: string, password: string) =>
    request<User>('/api/auth/login', json('POST', { email, password })),
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),

  /** Recipes in every one of `tags`. */
  listRecipes: (params: { q?: string; tags?: string[]; favorite?: boolean }) => {
    const search = new URLSearchParams();
    if (params.q) search.set('q', params.q);
    for (const t of params.tags ?? []) search.append('tag', t);
    if (params.favorite) search.set('favorite', 'true');
    const qs = search.toString();
    return request<RecipeSummary[]>(`/api/recipes${qs ? `?${qs}` : ''}`);
  },
  getRecipe: (id: string) => request<Recipe>(`/api/recipes/${id}`),
  getPrep: (id: string) => request<PrepPlan>(`/api/recipes/${id}/prep`),
  getTable: (id: string) => request<RecipeTable>(`/api/recipes/${id}/table`),
  createRecipe: (input: RecipeInput) => request<Recipe>('/api/recipes', json('POST', input)),
  updateRecipe: (id: string, input: RecipeInput) =>
    request<Recipe>(`/api/recipes/${id}`, json('PUT', input)),
  setFavorite: (id: string, favorite: boolean) =>
    request<{ favorite: boolean }>(`/api/recipes/${id}/favorite`, json('PATCH', { favorite })),
  deleteRecipe: (id: string) => request<void>(`/api/recipes/${id}`, { method: 'DELETE' }),
  /** The recipe's public link token, created the first time. */
  shareRecipe: (id: string) => request<{ shareToken: string }>(`/api/recipes/${id}/share`, { method: 'POST' }),
  unshareRecipe: (id: string) => request<void>(`/api/recipes/${id}/share`, { method: 'DELETE' }),
  shareMeal: (id: string) => request<{ shareToken: string }>(`/api/meals/${id}/share`, { method: 'POST' }),
  unshareMeal: (id: string) => request<void>(`/api/meals/${id}/share`, { method: 'DELETE' }),

  importConfig: () => request<{ aiEnabled: boolean }>('/api/import/config'),
  importUrl: (url: string) => request<ImportResult>('/api/import/url', json('POST', { url })),
  /** Claude writes the recipe for a post that names a dish without its recipe. */
  importWrite: (url: string) => request<ImportResult>('/api/import/write', json('POST', { url })),
  importText: (text: string, url?: string) =>
    request<ImportResult>('/api/import/text', json('POST', { text, url })),
  importPhotos: (photos: Blob[]) => {
    const form = new FormData();
    photos.forEach((p, i) => form.append('photo', p, `photo-${i + 1}.jpg`));
    return request<ImportResult>('/api/import/photo', { method: 'POST', body: form });
  },
  bulkImport: (text: string) =>
    request<{ queued: number; invalid: string[] }>('/api/import/bulk', json('POST', { text })),
  listImportJobs: () => request<ImportJob[]>('/api/import/jobs'),
  retryImportJob: (id: string) =>
    request<{ ok: true }>(`/api/import/jobs/${id}/retry`, { method: 'POST' }),
  clearImportJobs: () => request<{ deleted: number }>('/api/import/jobs', { method: 'DELETE' }),

  uploadImage: (file: Blob) => {
    const form = new FormData();
    form.append('photo', file, 'photo.jpg');
    return request<{ image: string }>('/api/images', { method: 'POST', body: form });
  },

  plan: () => request<PlanItem[]>('/api/plan'),
  addToPlan: (recipeId: string, scale: number) =>
    request<PlanItem>('/api/plan', json('POST', { recipeId, scale })),
  updatePlanItem: (id: string, input: { cooked?: boolean; scale?: number }) =>
    request<{ ok: true }>(`/api/plan/${id}`, json('PATCH', input)),
  removePlanItem: (id: string) => request<void>(`/api/plan/${id}`, { method: 'DELETE' }),
  clearPlan: () => request<{ ok: true }>('/api/plan', { method: 'DELETE' }),
  suggestPlan: (input: { count: number; anchorId?: string; keep?: string[]; exclude?: string[] }) =>
    request<PlanSuggestion>('/api/plan/suggest', json('POST', input)),
  inventPlan: (input: { count: number; anchorId?: string; keep?: PlanDraft[]; keepIds?: string[]; avoid?: string[] }) =>
    request<PlanSuggestion>('/api/plan/invent', json('POST', input)),
  acceptPlan: (recipeIds: string[], drafts: PlanDraft[]) =>
    request<{ added: number; recipeIds: string[] }>('/api/plan/accept', json('POST', { recipeIds, drafts })),

  removeMealFromPlan: (mealId: string) =>
    request<{ ok: true }>(`/api/plan/meal/${mealId}`, { method: 'DELETE' }),

  meals: () => request<MealSummary[]>('/api/meals'),
  meal: (id: string) => request<Meal>(`/api/meals/${id}`),
  createMeal: (input: Omit<MealInput, 'recipes'> & { recipeIds: string[] }) =>
    request<{ id: string }>('/api/meals', json('POST', input)),
  updateMeal: (id: string, input: Partial<MealInput>) =>
    request<{ id: string }>(`/api/meals/${id}`, json('PATCH', input)),
  deleteMeal: (id: string) => request<void>(`/api/meals/${id}`, { method: 'DELETE' }),
  addRecipeToMeal: (mealId: string, recipeId: string) =>
    request<{ ok: true }>(`/api/meals/${mealId}/recipes`, json('POST', { recipeId })),
  addMealToPlan: (mealId: string, factor: number) =>
    request<{ ok: true }>(`/api/meals/${mealId}/plan`, json('POST', { factor })),

  groceries: () => request<GroceryGroup[]>('/api/grocery'),
  addGroceries: (items: { text: string; recipeId?: string | null }[]) =>
    request<{ added: number }>('/api/grocery', json('POST', { items })),
  updateGrocery: (id: string, input: { checked?: boolean; text?: string }) =>
    request<{ ok: true }>(`/api/grocery/${id}`, json('PATCH', input)),
  removeGrocery: (id: string) => request<void>(`/api/grocery/${id}`, { method: 'DELETE' }),
  clearGroceries: (all = false) =>
    request<{ deleted: number }>(`/api/grocery${all ? '?all=true' : ''}`, { method: 'DELETE' }),

  captureConfig: () => request<{ aiEnabled: boolean }>('/api/capture/config'),
  capture: (text: string, photos: Blob[], now: string) => {
    const form = new FormData();
    form.append('text', text);
    form.append('now', now);
    photos.forEach((p, i) => form.append('photo', p, `photo-${i + 1}.jpg`));
    return request<CaptureResult>('/api/capture', { method: 'POST', body: form });
  },
  recipeIdeas: (text: string, offered: string[]) =>
    request<{ ideas: RecipeIdea[] }>('/api/capture/recipe-ideas', json('POST', { request: text, offered })),
  writeRecipe: (text: string, idea: RecipeIdea) =>
    request<ImportResult>('/api/capture/write-recipe', json('POST', { request: text, idea })),

  /** From the start of today, or of `date` ("YYYY-MM-DD") for that many days. */
  today: (date?: string, days?: number) => {
    const qs = new URLSearchParams({ ...(date ? { date } : {}), ...(days ? { days: String(days) } : {}) }).toString();
    return request<TodayCalendar>(`/api/today${qs ? `?${qs}` : ''}`);
  },
  search: (q: string) => request<SearchResult>(`/api/search?q=${encodeURIComponent(q)}`),
  weather: () => request<{ weather: Weather | null }>('/api/weather'),
  weatherPlace: () => request<{ place: WeatherPlace | null }>('/api/weather/place'),
  findWeatherPlaces: (q: string) =>
    request<{ places: WeatherPlace[] }>(`/api/weather/places?${new URLSearchParams({ q })}`),
  setWeatherPlace: (place: WeatherPlace | null) =>
    request<{ place: WeatherPlace | null }>('/api/weather/place', json('PUT', { place })),

  household: () => request<Household>('/api/household'),
  saveHousehold: (input: Omit<Household, 'people'> & { people: HouseholdPerson[] }) =>
    request<Household>('/api/household', json('PUT', input)),
  findTime: (input: FindTimeInput) => request<FindTimeResult>('/api/find-time', json('POST', input)),
  /** Free times to move a missed reminder to. */
  findTimeForReminder: (id: string, today: string) => request<FindTimeResult>(`/api/notes/${id}/find-time`, json('POST', { today })),
  setEventTag: (title: string, people: string[], everyone: boolean) =>
    request<{ ok: true }>('/api/event-tags', json('PUT', { title, people, everyone })),

  notes: () => request<Note[]>('/api/notes'),
  note: (id: string) => request<Note>(`/api/notes/${id}`),
  noteGroups: () => request<string[]>('/api/notes/groups'),
  renameNoteGroup: (from: string, to: string) =>
    request<{ renamed: number }>('/api/notes/groups/rename', { method: 'POST', body: JSON.stringify({ from, to }) }),
  createNote: (input: NoteInput & { uploadedImage?: string | null }) =>
    request<Note>('/api/notes', json('POST', input)),
  updateNote: (id: string, input: Partial<NoteInput> & { done?: boolean; image?: null; uploadedImage?: string }) =>
    request<Note>(`/api/notes/${id}`, json('PATCH', input)),
  deleteNote: (id: string) => request<void>(`/api/notes/${id}`, { method: 'DELETE' }),
  /** Removes past appointments from Mise; their Google Calendar events stay. */
  forgetPastAppointments: (ids: string[]) =>
    request<{ removed: number }>('/api/notes/forget-past', json('POST', { ids })),

  googleStatus: () => request<GoogleStatus>('/api/google'),
  googleCalendars: () => request<GoogleCalendarChoice[]>('/api/google/calendars'),
  setGoogleCalendar: (calendarId: string) =>
    request<GoogleStatus>('/api/google/calendar', json('PUT', { calendarId })),
  setGoogleReminders: (calendarId: string | null, color: string | null) =>
    request<GoogleStatus>('/api/google/reminders', json('PUT', { calendarId, color })),
  disconnectGoogle: () => request<GoogleStatus>('/api/google', { method: 'DELETE' }),

  moneyStatus: () => request<MoneyStatus>('/api/money'),
  connectMoney: (setupToken: string) => request<MoneyStatus>('/api/money/connect', json('POST', { setupToken })),
  syncMoney: () => request<MoneyStatus>('/api/money/sync', { method: 'POST' }),
  disconnectMoney: () => request<MoneyStatus>('/api/money', { method: 'DELETE' }),
  setAccountKind: (id: string, kind: FinanceAccountKind) =>
    request<MoneyStatus>(`/api/money/accounts/${id}`, json('PUT', { kind })),
  importHistory: (
    id: string,
    rows: { date: string; amount: number; description: string }[],
    options: { flip: boolean; dryRun: boolean },
  ) => request<ImportSummary>(`/api/money/accounts/${id}/import`, json('POST', { rows, ...options })),

  moneyTransactions: (filter: { month?: string; q?: string; kind?: MoneyKind; categoryId?: string; accountId?: string }) => {
    const params = new URLSearchParams(Object.entries(filter).filter((e): e is [string, string] => Boolean(e[1])));
    return request<MoneyMonth>(`/api/money/transactions?${params}`);
  },
  moneyOverview: (month?: string) => request<MoneyOverview>(`/api/money/overview${month ? `?month=${month}` : ''}`),
  moneyBudget: () => request<BudgetPlan>('/api/money/budget'),
  categoryDetail: (id: string, month?: string) =>
    request<CategoryDetail>(`/api/money/categories/${id}/detail${month ? `?month=${month}` : ''}`),
  /** Watches a category: a monthly target reached over `months` steps (omit for the suggested pace), or target null for no goal. */
  setWatch: (categoryId: string, target: number | null, months?: number) =>
    request<WatchStatus[]>(`/api/money/watches/${categoryId}`, json('PUT', { target, months })),
  pauseWatch: (categoryId: string, paused: boolean) =>
    request<WatchStatus[]>(`/api/money/watches/${categoryId}/pause`, json('POST', { paused })),
  stopWatch: (categoryId: string) => request<WatchStatus[]>(`/api/money/watches/${categoryId}`, { method: 'DELETE' }),
  /** true: a one-off, false: part of the habit, null: undecided. */
  setOneOff: (id: string, oneOff: boolean | null) =>
    request<{ ok: true }>(`/api/money/transactions/${id}/one-off`, json('PUT', { oneOff })),
  setBudgetSettings: (input: { income?: number | null; saving?: number; oneOffs?: number | null }) =>
    request<BudgetPlan>('/api/money/budget/settings', json('PUT', input)),
  /** amount null: back to the category's bills or usual month. */
  setCategoryBudget: (id: string, amount: number | null) =>
    request<BudgetPlan>(`/api/money/budget/categories/${id}`, json('PUT', { amount })),
  fitBudget: () => request<BudgetPlan>('/api/money/budget/fit', { method: 'POST' }),
  resetEverydayBudgets: () => request<BudgetPlan>('/api/money/budget/categories', { method: 'DELETE' }),
  setBill: (name: string, state: 'keep' | 'ignore' | null) => request<BudgetPlan>('/api/money/bills', json('PUT', { name, state })),
  addBill: (input: { name: string; categoryId: string; amount: number; day: number }) =>
    request<BudgetPlan>('/api/money/bills', json('POST', input)),
  removeBill: (name: string) => request<BudgetPlan>(`/api/money/bills/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  writeRecap: (month: string) => request<MoneyRecap>(`/api/money/recap/${month}`, { method: 'POST' }),
  moneyRecurring: () => request<{ charges: RecurringCharge[]; ignored: RecurringCharge[] }>('/api/money/recurring'),
  moneyReview: () => request<ReviewGroup[]>('/api/money/review'),
  /** How every store with this merchant's name is sorted, past and future. */
  setMerchant: (keys: string[], kind: MoneyKind, categoryId: string | null) =>
    request<{ ok: true }>('/api/money/merchants', json('PUT', { keys, kind, categoryId })),
  /** One transaction by hand; kind null hands it back to its merchant. */
  setTransaction: (id: string, kind: MoneyKind | null, categoryId: string | null) =>
    request<{ ok: true }>(`/api/money/transactions/${id}`, json('PUT', { kind, categoryId })),
  moneyCategories: () => request<FinanceCategory[]>('/api/money/categories'),
  addCategory: (name: string, fixed: boolean) =>
    request<FinanceCategory[]>('/api/money/categories', json('POST', { name, fixed })),
  updateCategory: (id: string, input: { name?: string; fixed?: boolean }) =>
    request<FinanceCategory[]>(`/api/money/categories/${id}`, json('PATCH', input)),
  deleteCategory: (id: string, moveTo?: string) =>
    request<FinanceCategory[]>(`/api/money/categories/${id}${moveTo ? `?moveTo=${encodeURIComponent(moveTo)}` : ''}`, {
      method: 'DELETE',
    }),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>('/api/auth/password', json('POST', { currentPassword, newPassword })),

  listUsers: () => request<User[]>('/api/users'),
  createUser: (input: { name: string; email: string; password: string; isAdmin: boolean }) =>
    request<User>('/api/users', json('POST', input)),
  updateUser: (
    id: string,
    input: Partial<{ name: string; email: string; password: string; isAdmin: boolean }>,
  ) => request<User>(`/api/users/${id}`, json('PATCH', input)),
  deleteUser: (id: string) => request<void>(`/api/users/${id}`, { method: 'DELETE' }),

  connectorStatus: () => request<ConnectorStatus>('/api/connector'),
  generateConnector: () =>
    request<ConnectorStatus & { url: string }>('/api/connector', { method: 'POST' }),
  disableConnector: () => request<ConnectorStatus>('/api/connector', { method: 'DELETE' }),
};

export function imageUrl(image: string | null) {
  return image ? `/images/${image}` : null;
}

export function thumbUrl(image: string | null) {
  return image ? `/images/${image.replace(/\.webp$/, '-thumb.webp')}` : null;
}
