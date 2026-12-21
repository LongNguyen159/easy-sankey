import {MatDialog} from '@angular/material/dialog';
import {WebRuntime, webRuntime} from '../data/web-runtime';
import {TestBed} from '@angular/core/testing';
import {DatePipe} from '@angular/common';
import {testDatabase} from '../testing/database';
import {DataService, DuplicateEntryError} from './data.service';
import {CategoryService} from './category.service';
import {SettingsService} from './settings.service';
import {UiService} from './ui.service';
import {EntryType, SingleMonthData, UserDefinedLink} from '../components/models';
import {formatDateToYYYYMM} from '../utils/utils';

describe('initial demo data', () => {
  it('shows demo on initial selection despite welcome preferences changing during the query', async () => {
    const fake = testDatabase();
    fake.configuration.settings = {};
    let finishQuery!: () => void;
    const pending = new Promise<void>(resolve => finishQuery = resolve);
    const range = fake.api.months.range.bind(fake.api.months);
    spyOn(fake.api.months, 'range').and.callFake(async () => {
      await pending;
      return range();
    });
    const save = spyOn(fake.api.months, 'save').and.callThrough();
    TestBed.configureTestingModule({providers: [
      ...fake.providers, DatePipe,
      {provide: UiService, useValue: {showSnackBar: () => {}, openConfirmDialog: () => {}}},
    ]});
    const data = TestBed.inject(DataService);
    let active!: SingleMonthData;
    let months: Record<string, SingleMonthData> = {};
    const single = data.getSingleMonthData().subscribe(value => active = value);
    const all = data.getAllMonthsData().subscribe(value => months = value);
    const month = formatDateToYYYYMM(new Date());
    const selection = data.selectMonth(month);
    const preferences = TestBed.inject(SettingsService);
    await preferences.write('firstTime', 'false');
    await preferences.write('appVersion', '2.0.4');
    finishQuery();
    await data.ready;
    await selection;

    expect(data.loadError()).toBeNull();
    expect(active.rawInput).toEqual(data.demoLinks);
    expect(active.totalGrossIncome).toBe(1000);
    expect(months[month].rawInput).toEqual(data.demoLinks);
    expect(data.isDemo()).toBeTrue();

    await data.selectMonth('2000-01');
    expect(active.rawInput).toEqual([]);
    expect(data.isDemo()).toBeFalse();
    await data.selectMonth(month);
    expect(active.rawInput).toEqual(data.demoLinks);
    expect(data.isDemo()).toBeTrue();
    expect(save).not.toHaveBeenCalled();
    expect(fake.months.size).toBe(0);
    single.unsubscribe(); all.unsubscribe();
  });
});

describe('web month history loading', () => {
  afterEach(() => webRuntime.set(undefined));

  it('shows the current month first and preserves edits while history loads', async () => {
    const fake = testDatabase();
    const current = formatDateToYYYYMM(new Date());
    const earlier = '2000-02';
    const oldest = '2000-01';
    const entry = { id: 'coffee', type: EntryType.Expense, target: 'Coffee', value: 5 };
    for (const month of [current, earlier, oldest]) {
      fake.months.set(month, { month, lastUpdated: '-', revision: 1, entries: [entry] });
    }
    let reportStarted!: () => void;
    let finishHistory!: () => void;
    const started = new Promise<void>(resolve => reportStarted = resolve);
    const pending = new Promise<void>(resolve => finishHistory = resolve);
    const range = fake.api.months.range.bind(fake.api.months);
    const rangeSpy = spyOn(fake.api.months, 'range').and.callFake(async filter => {
      const saved = await range();
      reportStarted();
      await pending;
      return { ...saved, value: saved.value.filter(month => month.month >= filter!.from! && month.month <= filter!.to!) };
    });
    const get = spyOn(fake.api.months, 'get').and.callThrough();
    webRuntime.set(new WebRuntime());
    TestBed.configureTestingModule({providers: [
      ...fake.providers, DatePipe,
      { provide: MatDialog, useValue: { openDialogs: [] } },
      { provide: UiService, useValue: { showSnackBar: () => {} } },
    ]});
    const data = TestBed.inject(DataService);
    let active!: SingleMonthData;
    const view = data.getSingleMonthData().subscribe(value => active = value);

    await data.ready;
    expect(active.month).toBe(current);
    expect(get).toHaveBeenCalledOnceWith(current);
    expect(rangeSpy).not.toHaveBeenCalled();

    const history = data.loadMonthHistory();
    try {
      await started;
      expect(rangeSpy).toHaveBeenCalledOnceWith({ from: oldest, to: earlier });
      await data.selectMonth(earlier);
      expect(active.month).toBe(earlier);
      await data.saveMonthDraft([{ ...entry, value: 8 }], earlier, { emitObservable: true });
    } finally { finishHistory(); }
    await history;

    expect(data.historyLoading()).toBeFalse();
    expect(data.historyLoadFailed()).toBeFalse();
    expect(data.monthlyData[oldest].rawInput).toEqual([entry]);
    expect(data.monthlyData[earlier].rawInput[0].value).toBe(8);
    expect(active.rawInput[0].value).toBe(8);
    view.unsubscribe();
  });
});

describe('envelope editing and month copying', () => {
  it('resolves copied entries with matching names and replaces only the selected destination entries', async () => {
    const fake = testDatabase();
    TestBed.configureTestingModule({providers: [...fake.providers, DatePipe,
      {provide: UiService, useValue: {showSnackBar: () => {}, openConfirmDialog: () => {}}},
    ]});
    const data = TestBed.inject(DataService);
    await data.ready;
    const month = '2026-12';
    const original = [
      {id: 'salary', type: EntryType.Income, target: 'Salary', value: 2000},
      {id: 'food', type: EntryType.Expense, target: 'Food', value: 100},
      {id: 'child', type: EntryType.Expense, target: 'Groceries', source: 'Food', value: 50},
      {id: 'suffix', type: EntryType.Expense, target: 'Food(1)', value: 50},
    ];
    await data.saveMonthDraft(original, month);
    const transfer = {categories: [], entries: [
      {id: 'copied-food', type: EntryType.Expense, target: 'food', value: 150},
      {id: 'copied-dinner', type: EntryType.Expense, target: 'Dinner', source: 'food', value: 50},
    ]};

    const keepExisting = jasmine.createSpy('resolveDuplicate').and.callFake(async entries => entries[0]);
    expect(await data.importMonth(month, transfer, new Set(), async () => undefined)).toEqual({ status: 'cancelled' });
    expect(fake.months.get(month)!.entries.map(entry => entry.id)).toEqual(original.map(entry => entry.id));

    const append = await data.importMonth(month, transfer, new Set(), keepExisting);
    expect(keepExisting.calls.mostRecent().args[0].map((entry: { target: string }) => entry.target))
      .toEqual(['Food', 'food']);
    const afterAppend = fake.months.get(month)!.entries;
    expect(afterAppend.map(entry => entry.target)).toEqual(['Salary', 'Food', 'Groceries', 'Food(1)', 'Dinner']);
    expect(afterAppend.slice(0, 4).map(entry => entry.id)).toEqual(original.map(entry => entry.id));
    expect(afterAppend[4].source).toBe('Food');
    expect(afterAppend[4].id).not.toBe('copied-dinner');

    expect(await (append.status === 'saved' && append.undo())).toBeTrue();
    expect(fake.months.get(month)!.entries.map(entry => entry.id)).toEqual(original.map(entry => entry.id));

    await data.importMonth(month, transfer, new Set(), keepExisting);
    const replace = await data.importMonth(month, transfer, new Set(['food']), keepExisting);
    const afterReplace = fake.months.get(month)!.entries;
    expect(afterReplace.map(entry => entry.target)).toEqual(['Salary', 'Groceries', 'Food(1)', 'Dinner', 'food']);
    expect(afterReplace.some(entry => entry.id === 'food')).toBeFalse();
    expect(afterReplace.find(entry => entry.id === 'child')?.source).toBeUndefined();
    expect(afterReplace.find(entry => entry.target === 'food')?.id).not.toBe('copied-food');

    await data.selectMonth('2027-01');
    expect(await (replace.status === 'saved' && replace.undo())).toBeTrue();
    const restored = fake.months.get(month)!.entries;
    expect(restored.map(entry => entry.target)).toEqual(afterAppend.map(entry => entry.target));
    expect(restored.find(entry => entry.id === 'child')?.source).toBe('Food');

    const stale = await data.importMonth(month, {
      ...transfer, entries: [...transfer.entries, { id: 'copied-snack', type: EntryType.Expense, target: 'Snack', value: 5 }],
    }, new Set(), keepExisting);
    expect(stale.status).toBe('saved');
    await data.saveMonthDraft(original, month);
    expect(await (stale.status === 'saved' && stale.undo())).toBeFalse();
    expect(fake.months.get(month)!.entries.map(entry => entry.id)).toEqual(original.map(entry => entry.id));
  });

  it('skips unchanged transfers and inserts only categories used after all choices', async () => {
    const fake = testDatabase();
    const month = '2026-12';
    const original = [
      { id: 'food', target: 'Food', type: EntryType.Expense, value: 10 },
      { id: 'drink', target: 'Drink', type: EntryType.Expense, value: 5 },
    ];
    fake.months.set(month, { month, lastUpdated: '-', entries: original, revision: 0 });
    TestBed.configureTestingModule({ providers: [...fake.providers, DatePipe,
      { provide: UiService, useValue: { showSnackBar: () => {} } },
    ] });
    const data = TestBed.inject(DataService);
    await data.ready;
    await data.selectMonth(month);
    const save = spyOn(fake.api.months, 'save').and.callThrough();
    const unused = { value: 'Unused@__system/category__', label: 'Unused' };
    const used = { value: 'Used@__system/category__', label: 'Used' };
    const copies = [
      { ...original[0], id: 'copied-food', source: unused.value },
      { ...original[1], id: 'copied-drink' },
    ];
    const keepExisting = async (entries: UserDefinedLink[]) => entries[0];
    const transfer = { entries: copies, categories: [unused] };
    const cancelSecond = jasmine.createSpy().and.callFake(async (entries: UserDefinedLink[]) => entries[0].id === 'food' ? entries[1] : undefined);
    expect(await data.importMonth(month, transfer, new Set(), cancelSecond)).toEqual({ status: 'cancelled' });
    expect(cancelSecond).toHaveBeenCalledTimes(2);
    expect(await data.importMonth(month, transfer, new Set(), keepExisting)).toEqual({ status: 'unchanged' });
    expect(save).not.toHaveBeenCalled();
    expect(fake.months.get(month)?.revision).toBe(0);
    expect(fake.configuration.categories).not.toContain(unused);

    const paste = await data.importMonth(month, {
      entries: [...copies, { ...original[0], id: 'snack', target: 'Snack', source: used.value }],
      categories: [unused, used],
    }, new Set(), keepExisting);
    expect(save).toHaveBeenCalledOnceWith(jasmine.objectContaining({ categories: [used] }));
    expect(fake.months.get(month)?.entries.map(entry => entry.target)).toEqual(['Food', 'Drink', 'Snack']);
    expect(TestBed.inject(CategoryService).get(used.value)?.label).toBe(used.label);
    expect(await (paste.status === 'saved' && paste.undo())).toBeTrue();
    expect(fake.months.get(month)?.entries).toEqual(original);
    expect(TestBed.inject(CategoryService).get(used.value)).toBeUndefined();
  });

  it('rejects keeping an unchanged copy when the destination entry was deleted during the dialog', async () => {
    const fake = testDatabase();
    const month = '2026-12';
    const food = { id: 'food', target: 'Food', type: EntryType.Expense, value: 10 };
    fake.months.set(month, { month, lastUpdated: '-', entries: [food], revision: 0 });
    TestBed.configureTestingModule({ providers: [...fake.providers, DatePipe,
      { provide: UiService, useValue: { showSnackBar: () => {} } },
    ] });
    const data = TestBed.inject(DataService);
    await data.ready;
    await data.selectMonth(month);
    const save = spyOn(fake.api.months, 'save').and.callThrough();

    const paste = data.importMonth(month, { entries: [{ ...food, id: 'copied-food' }], categories: [] }, new Set(),
      async ([existing]) => {
        fake.months.delete(month);
        return existing;
      });

    await expectAsync(paste).toBeRejectedWithError(/destination month changed/);
    expect(save).not.toHaveBeenCalled();
    expect(fake.months.has(month)).toBeFalse();
  });

  it('preserves local budgets on save and drops their assignment when copying to another month', async () => {
    const fake = testDatabase();
    TestBed.configureTestingModule({providers: [...fake.providers, DatePipe,
      {provide: UiService, useValue: {showSnackBar: () => {}, openConfirmDialog: () => {}}},
    ]});
    const data = TestBed.inject(DataService);
    await data.ready;
    await data.selectMonth('2026-11');
    await data.saveEnvelopes('2026-11', [{id:'personal',name:'Personal',budget:500}]);
    await data.saveMonthDraft([
      {id:'salary',type:'income',target:'Salary',value:1000},
      {id:'dinner',type:'expense',target:'Dinner',value:40,source:'Restaurants@__system/category__',envelopeId:'personal'},
    ] as import('../components/models').UserDefinedLink[], '2026-11');
    expect(data.monthlyData['2026-11'].remainingBalance).toBe('960');
    expect(data.monthlyData['2026-11'].surplusAfterBudgets).toBe(500);
    expect(fake.months.get('2026-11')?.envelopes?.[0].budget).toBe(500);
    const original = data.monthlyData['2026-11'];
    await data.importMonth('2026-12', {entries:original.rawInput,categories:[],envelopes:original.envelopes});
    const copy = fake.months.get('2026-12')!;
    expect(copy.envelopes).toEqual([]);
    expect(copy.entries[1].envelopeId).toBeNull();
    expect(copy.entries[1].source).toBe('Restaurants@__system/category__');
    await data.deleteLocalEnvelope('2026-11', 'personal');
    expect(data.monthlyData['2026-11'].envelopes).toEqual([]);
    expect(fake.months.get('2026-11')?.entries[1].envelopeId).toBeNull();
    expect(fake.months.get('2026-11')?.entries[1].source).toBe('Restaurants@__system/category__');
    expect(data.monthlyData['2026-11'].remainingBalance).toBe('960');
    expect(data.monthlyData['2026-11'].surplusAfterBudgets).toBeUndefined();
  });

  it('keeps an unused envelope when its month has no expense entries', async () => {
    const fake = testDatabase();
    TestBed.configureTestingModule({providers: [...fake.providers, DatePipe,
      {provide: UiService, useValue: {showSnackBar: () => {}, openConfirmDialog: () => {}}},
    ]});
    const data = TestBed.inject(DataService);
    await data.ready;
    await data.selectMonth('2026-11');
    await data.saveEnvelopes('2026-11', [{id:'unused',name:'Personal',budget:500}]);
    await data.saveMonthDraft([], '2026-11');
    await data.selectMonth('2026-12');
    await data.selectMonth('2026-11');
    expect(data.monthlyData['2026-11'].envelopes?.[0].budget).toBe(500);
    expect(fake.months.get('2026-11')?.entries).toEqual([]);
    expect(data.monthlyData['2026-11'].remainingBalance).toBe('0');
  });
});

describe('global envelope spending', () => {
  it('makes a shared allowance available every month and charts each month’s spending independently', async () => {
    const fake=testDatabase();
    TestBed.configureTestingModule({providers:[...fake.providers,DatePipe,
      {provide:UiService,useValue:{showSnackBar:()=>{},openConfirmDialog:()=>{}}}]});
    const data=TestBed.inject(DataService);await data.ready;
    const global={id:'revolut',name:'Revolut spending',budget:500,isGlobal:true};
    await data.selectMonth('2026-11');
    await data.saveEnvelopes('2026-11',[],[global],[]);
    const entries=(amount:number)=>[
      {id:'salary',type:'income',target:'Salary',value:1000},
      {id:'dinner',type:'expense',target:'Dinner',value:amount,envelopeId:'revolut'},
    ] as import('../components/models').UserDefinedLink[];
    await data.saveMonthDraft(entries(40),'2026-11');
    await data.selectMonth('2026-12');
    let active!:SingleMonthData;const subscription=data.getSingleMonthData().subscribe(value=>active=value);
    expect(active.envelopes).toEqual([global]);
    expect(active.sankeyData.nodes.find(node=>node.envelopeId)).toBeUndefined();
    await data.saveMonthDraft(entries(90),'2026-12');
    expect(active.sankeyData.nodes.find(node=>node.envelopeId)?.spent).toBe(90);
    expect(active.remainingBalance).toBe('910');
    expect(data.monthlyData['2026-11'].sankeyData.nodes.find(node=>node.envelopeId)?.spent).toBe(40);
    await data.saveMonthDraft(entries(540),'2026-11');
    const revised = {...global,limitChanges:{'2026-12':650,'2027-02':700}};
    await data.saveGlobalEnvelopes([revised],[global]);
    expect(data.monthlyData['2026-11'].envelopes?.[0].budget).toBe(500);
    expect(data.monthlyData['2026-11'].totalBudgetOverspending).toBe(40);
    expect(data.monthlyData['2026-12'].envelopes?.[0].budget).toBe(650);
    await data.saveEnvelopes('2026-11',[],[{...revised,monthlyOverrides:{'2026-11':550}}],[revised]);
    expect(data.monthlyData['2026-11'].envelopes?.[0].budget).toBe(550);
    expect(data.monthlyData['2026-11'].totalBudgetOverspending).toBeUndefined();
    expect(data.monthlyData['2026-12'].envelopes?.[0].budget).toBe(650);
    expect(data.monthlyData['2026-11'].remainingBalance).toBe('460');
    const december=data.monthlyData['2026-12'];
    await data.importMonth('2027-01',{entries:december.rawInput,categories:[],envelopes:december.envelopes});
    expect(fake.months.get('2027-01')?.entries[1].envelopeId).toBe('revolut');
    expect(fake.months.get('2027-01')?.envelopes).toEqual([]);
    expect(data.monthlyData['2027-01'].envelopes?.[0].budget).toBe(650);
    await data.selectMonth('2027-02');
    expect(active.envelopes?.[0].budget).toBe(700);
    subscription.unsubscribe();
  });
});

describe('web Drive refresh with an open editor', () => {
  afterEach(() => webRuntime.set(undefined));

  it('updates a clean Entries dialog and defers when the editor has changes', async () => {
    const fake = testDatabase();
    const dialogs = [{id: 'entries'}];
    let refresh!: () => Promise<boolean>;
    const runtime = new WebRuntime();
    spyOn(runtime, 'onRefresh').and.callFake(callback => {
      refresh = callback;
      return () => {};
    });
    webRuntime.set(runtime);
    TestBed.configureTestingModule({providers: [
      ...fake.providers, DatePipe,
      {provide: MatDialog, useValue: {openDialogs: dialogs}},
      {provide: UiService, useValue: {showSnackBar: () => {}}},
    ]});
    const data = TestBed.inject(DataService);
    await data.ready;
    const month = '2026-03';
    await data.selectMonth(month);
    const unregisterDialog = data.allowDriveRefreshInDialog('entries');
    let dirty = false;
    data.registerEditor(async () => true, () => !dirty);

    fake.months.set(month, {
      month, lastUpdated: '2026-03-01T00:00:00.000Z', revision: 1,
      entries: [{id: 'desktop', type: EntryType.Expense, target: 'From desktop', value: 5}],
    });
    let visible!: SingleMonthData;
    const subscription = data.getSingleMonthData().subscribe(value => visible = value);
    expect(await refresh()).toBeTrue();
    expect(visible.rawInput.map(entry => entry.id)).toEqual(['desktop']);

    dirty = true;
    fake.months.delete(month);
    expect(await refresh()).toBeFalse();
    expect(visible.rawInput.map(entry => entry.id)).toEqual(['desktop']);

    dirty = false;
    dialogs.push({id: 'other-editor'});
    expect(await refresh()).toBeFalse();
    dialogs.length = 0;
    unregisterDialog();
    expect(await refresh()).toBeTrue();
    subscription.unsubscribe();
  });
});

describe('compact entry saves', () => {
  it('inserts a retry once and uses the latest month when another entry was saved', async () => {
    const fake = testDatabase();
    const month = '2026-12';
    const groceries = { id: 'food', target: 'Groceries', value: 12.5, type: EntryType.Expense };
    const salary = { id: 'salary', target: 'Salary', value: 500, type: EntryType.Income };
    const lunch = { id: 'lunch', target: 'Lunch', value: 8, type: EntryType.Expense };
    const create = jasmine.createSpy().and.callFake(async ({ entry }: { entry: typeof lunch }) => {
      const current = fake.months.get(month)!;
      current.entries.push(entry);
      return { value: entry };
    });
    fake.api.entries.create = create;
    TestBed.configureTestingModule({ providers: [...fake.providers, DatePipe] });
    const data = TestBed.inject(DataService);

    await Promise.all([data.saveSingleEntry(month, groceries), data.saveSingleEntry(month, groceries)]);
    const stored = fake.months.get(month)!;
    stored.entries.push(salary); // A change written after the first save, outside this DataService.
    await data.saveSingleEntry(month, lunch);
    expect(create).toHaveBeenCalledOnceWith({ month, entry: lunch });
    expect(stored.entries).toEqual([groceries, salary, lunch]);
    expect(data.monthlyData[month].rawInput).toEqual([groceries, salary, lunch]);

    await expectAsync(data.saveSingleEntry(month, { ...lunch, id: 'duplicate', target: 'lunch' }))
      .toBeRejectedWith(jasmine.objectContaining({ existing: lunch }));
    await expectAsync(data.saveSingleEntry(month, { ...lunch, id: 'duplicate', target: 'lunch' }))
      .toBeRejectedWithError(DuplicateEntryError, 'An entry with this name already exists in this month.');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('publishes the new edit time only when a compact entry changes', async () => {
    const fake = testDatabase();
    const month = '2000-01';
    const older = { id: 'lunch', target: 'Lunch', value: 8, type: EntryType.Expense };
    const newer = { id: 'dinner', target: 'Dinner', value: 15, type: EntryType.Expense, lastEditedAt: 200 };
    await fake.api.months.save({ month, entries: [older, newer], lastUpdated: '-' });
    const update = jasmine.createSpy().and.callFake(async ({ changes }) => {
      const entries = fake.months.get(month)!.entries;
      entries[0] = { ...entries[0], ...changes };
      return { value: entries[0] };
    });
    fake.api.entries.update = update;
    TestBed.configureTestingModule({ providers: [...fake.providers, DatePipe] });
    const data = TestBed.inject(DataService);
    await data.selectMonth(month);
    let active!: SingleMonthData;
    const subscription = data.getSingleMonthData().subscribe(value => active = value);
    const clock = spyOn(Date, 'now').and.returnValue(300);

    await data.saveSingleEntry(month, older, older);
    expect(update).not.toHaveBeenCalled();

    const edited = { ...older, value: 10 };
    await data.saveSingleEntry(month, edited, older);
    clock.and.returnValue(400);
    await data.saveSingleEntry(month, edited, older);

    expect(update).toHaveBeenCalledTimes(1);
    expect(active.rawInput).toEqual([
      jasmine.objectContaining({ ...edited, lastEditedAt: 300 }),
      newer,
    ]);
    subscription.unsubscribe();
  });

  it('keeps the original revision check and reports an unconfirmed update', async () => {
    const fake = testDatabase();
    const month = '2026-11';
    const entry = { id: 'lunch', target: 'Lunch', value: 8, type: EntryType.Expense, isFixCost: true, lastEditedAt: 1 };
    await fake.api.months.save({ month, entries: [entry], lastUpdated: '-' });
    const update = jasmine.createSpy().and.resolveTo({ value: null });
    fake.api.entries.update = update;
    TestBed.configureTestingModule({ providers: [...fake.providers, DatePipe] });
    const data = TestBed.inject(DataService);
    spyOn(Date, 'now').and.returnValue(300);
    await expectAsync(data.saveSingleEntry(month, { ...entry, value: 10 }, entry))
      .toBeRejectedWithError('The entry could not be saved. Try again.');
    expect(update).toHaveBeenCalledOnceWith({
      month, id: entry.id, expected: entry,
      changes: { target: 'Lunch', value: 10, type: EntryType.Expense, source: undefined, envelopeId: undefined, lastEditedAt: 300 },
    });
    expect(data.monthlyData[month].rawInput).toEqual([entry]);
  });
});
