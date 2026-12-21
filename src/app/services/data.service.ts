import { MatDialog } from '@angular/material/dialog';
import { webRuntime } from '../data/web-runtime';
import { monthlyLimit } from '../utils/budget-limits';
import { calculateMonth } from '../utils/month-calculation';
import {CONFIGURATION, DATABASE_CLIENT} from '../data/database';
import {SettingsService} from './settings.service';
import {FixedCostService} from './fixed-cost.service';
import { SessionStore } from '../services/session.service';
import {StoredMonth,HistoryItem} from '../data/database';

import { DestroyRef, inject, Injectable, signal, EventEmitter } from '@angular/core';
import { BudgetEnvelope, EntryType, isCashOutflow, ExpenseCategory, SankeyData, TreeNode, UserDefinedLink } from '../components/models';
import { BehaviorSubject, firstValueFrom, Subject } from 'rxjs';
import { UiService } from './ui.service';
import { formatDateToYYYYMM, formatYYYYMMtoDate } from '../utils/utils';
import { ConfirmDialogData } from '../components/dialogs/confirm-dialog/confirm-dialog.component';
import { LogsService } from './logs.service';
import { CategoryService } from './category.service';
import { TrackingService } from './tracking.service';
import { SingleMonthData, MonthlyData } from '../components/models';
import { hasEntryHierarchyCycle, MonthTransfer, normalizeEntryName, samePersistedEntries } from '../utils/data-transfer';
import { v4 as uuid } from 'uuid';


type SavedMonthTransfer = { status: 'saved'; undo: () => Promise<boolean> };
type PasteOutcome = SavedMonthTransfer | { status: 'unchanged' } | { status: 'cancelled' };

type PasteDuplicateResolver = (entries: UserDefinedLink[], hasExisting: boolean) => Promise<UserDefinedLink | undefined>;

export class DuplicateEntryError extends Error {
    constructor(readonly existing: UserDefinedLink) {
        super('An entry with this name already exists in this month.');
    }
}

@Injectable({
  providedIn: 'root'
})

/** This service main purpose is to handle the processing of Input Data (converting raw input data into Sankey Data with source - target - value).
 * 
 * 
 * This is the central processing part of the app. It delegates persistence to the month repository and emits observables for subscribers.
 */
export class DataService {
    private inputSaveQueue:Promise<unknown>=Promise.resolve();
    private readonly preferences = inject(SettingsService);
    private readonly sessionStore = inject(SessionStore);
    private readonly database=inject(DATABASE_CLIENT);
    private readonly fixedCosts=inject(FixedCostService);

    readonly globalEnvelopes = signal<BudgetEnvelope[]>(structuredClone(inject(CONFIGURATION).globalEnvelopes ?? []));
    readonly chartEntryReveal = signal<{ month: string; id: string } | null>(null);
    readonly loading=signal(true);
    readonly loadError=signal<string|null>(null);
    readonly ready:Promise<void>;
    readonly historyLoading = signal(!!webRuntime());
    readonly historyLoadFailed = signal(false);
    private historyRequest?: Promise<void>;
    private readonly destroyRef = inject(DestroyRef);
    private selection=0;
    private sources=new Map<string,StoredMonth>();
    private editors = new Map<() => Promise<boolean>, () => boolean>();
    private readonly refreshableDialogs = new Set<string>();
    private failedDrafts=new Map<string,UserDefinedLink[]>();
    registerEditor(flush: () => Promise<boolean>, canRefresh = () => true) {
        this.editors.set(flush, canRefresh);
        return () => this.editors.delete(flush);
    }
    allowDriveRefreshInDialog(id: string) {
        this.refreshableDialogs.add(id);
        return () => this.refreshableDialogs.delete(id);
    }
    async flushEdits():Promise<boolean>{for(const flush of this.editors.keys())if(!await flush())return false;return true;}
    private UiService = inject(UiService)
    private logService = inject(LogsService)
    private categories = inject(CategoryService)
    private tracking = inject(TrackingService)

    readonly REMAINING_BALANCE_LABEL = 'Surplus'

    //#region Chart Data
    monthlyData: MonthlyData = {};
    private readonly sankeyDataInit: SankeyData = {
        nodes: [],
        links: []
    }
    private remainingBalance: string = '-';

    /** Emit this object if data has a cycle. Only keep raw input and month for user to correct it.
     * Every other value will be unset to prevent further processing.
     */
    private defaultEmptySingleMonthEntries: SingleMonthData = {
        lastUpdated: '-',
        sankeyData: this.sankeyDataInit,
        totalUsableIncome: -1,
        totalTax: -1,
        totalGrossIncome: -1,
        totalExpenses: -1,
        remainingBalance: this.remainingBalance,
        pieData: [],
        rawInput: [],
        month: '',
        treeMapData: []
    }

    demoLinks: UserDefinedLink[] = [
        { id: 'demo_1' , type: EntryType.Income, target: 'Salary demo', value: 1000, demo: true},
        { id: 'demo_2', type: EntryType.Expense, target: 'Groceries', value: 300, source: ExpenseCategory.Groceries},
        { id: 'demo_3',type: EntryType.Expense, target: 'Pet food', value: 100, source: ExpenseCategory.Groceries},
    ]

    
    /** Behaviour subjects to emit the values. */
    private processedSingleMonthEntries$ = new BehaviorSubject<SingleMonthData>(this.defaultEmptySingleMonthEntries)
    private multiMonthEntries$ = new BehaviorSubject<MonthlyData>(this.monthlyData)
    private dataSaved$ = new BehaviorSubject<boolean>(false)
    private readonly driveRefresh = new Subject<void>();
    readonly driveRefreshed$ = this.driveRefresh.asObservable();
    //#endregion



    
    //#region States
    /** Signal to check if the app is in demo mode. */
    isDemo = signal(false)

    /** Flag to show/hide advanced options in the form. This being here for state saving only.
     * Meaning components can modify this value. Turning into Signal might also be a good idea.
     */
    isAdvancedShown: boolean = true

    /** Use this to scale all income-expense bar chart to have same scale.
     * This value will be the largest value of either totalUsableIncome or totalExpenses.
     */
    incomeExpenseScaleValue = signal(0)


    /** Data cycle flag. If true, means contains data cycle in the sankey.
     * If this is the case, do not process the data.
     */
    hasDataCycle = signal(false)

    private navigateToFixCost = new EventEmitter<boolean>(false)

    selectedActiveDate: Date = new Date();
    //#endregion

    /** Immutable states */
    get nonAllowedNames(): string[] {
        return [
            'Total Income', 'Usable Income', 'Total Expenses', 'Total Tax', this.REMAINING_BALANCE_LABEL, '-- None --',
            ...this.categories.categories().map(category => category.value),
        ];
    }


    constructor() {
        this.ready=this.initializeData().catch(error => {this.loadError.set(error.message);this.UiService.showSnackBar(`Could not load data: ${error.message}`);}).finally(()=>this.loading.set(false));
        const disposePrepare = window.electronAPI?.onDrivePreparePull?.(id => {
            void this.prepareDrivePull(id).catch(() => {});
        });
        const disposeRestore = window.electronAPI?.onDriveRestored?.(id => {
            void this.refreshFromDrive().catch(() => {
                this.UiService.showSnackBar('Drive changes were saved locally but the view could not refresh.');
                return false;
            }).then(ready => window.electronAPI?.database.drive.acknowledgePull({ id, ready }))
                .catch(() => {});
        });
        const web = webRuntime();
        const dialog = web && inject(MatDialog);
        const canRefresh = () => !dialog?.openDialogs.some(ref => !this.refreshableDialogs.has(ref.id)) &&
            !this.failedDrafts.size &&
            [...this.editors.values()].every(canApply => canApply());
        const disposeWeb = web?.onRefresh(() => this.refreshFromDrive(canRefresh));
        this.destroyRef.onDestroy(() => {
            disposeWeb?.();
            disposePrepare?.();
            disposeRestore?.();
        });
    }

    private async prepareDrivePull(id: string): Promise<void> {
        let ready = false;
        try {
            await this.ready;
            ready = await this.flushEdits();
            await this.inputSaveQueue;
            ready = ready && this.failedDrafts.size === 0;
        } finally {
            await window.electronAPI?.database.drive.acknowledgePull({ id, ready }).catch(() => {});
        }
    }

    private refreshFromDrive(canApply = () => true): Promise<boolean> {
        const operation = this.inputSaveQueue.then(async () => {
            await this.ready;
            if (!canApply()) return false;
            await Promise.all([
                this.categories.reload(), this.tracking.reload(), this.fixedCosts.reload(),
                this.preferences.reload(), this.logService.reload(),
            ]);
            const monthlyData = await this.loadData();
            if (!canApply()) return false;
            this.monthlyData = monthlyData;
            this.multiMonthEntries$.next(this.monthlyData);
            const month = formatDateToYYYYMM(this.selectedActiveDate);
            ++this.selection;
            this.isDemo.set(false);
            this.processedSingleMonthEntries$.next(this.monthlyData[month] ?? this.calculateMonth([], month, '-'));
            this.dataSaved$.next(true);
            this.driveRefresh.next();
            return true;
        });
        this.inputSaveQueue = operation.catch(() => {});
        return operation;
    }

    //#region: Initialise Data
    private async initializeData(): Promise<void> {
        if (webRuntime()) {
            const month = formatDateToYYYYMM(this.selectedActiveDate);
            const current = await this.loadSingleMonth(month);
            this.processedSingleMonthEntries$.next(current ?? this.calculateMonth([], month, '-'));
            return;
        }

        // Check if it's the user's first time
        // Welcome navigation can update preferences while the first query is in flight.
        const showDemo = this.isFirstTimeUser() || this.isOldVersion();
        this.monthlyData=await this.loadData();
        if (!Object.keys(this.monthlyData).length && showDemo) {
            console.log('First time user or outdated app version. Processing demo data.');
            await this.processDemoData();
        } else {
            // Load existing data or prepare for user input
            await this.loadExistingData();
        }
    }
    
    isFirstTimeUser(): boolean {
        const firstTime = this.preferences.read('firstTime');
        return firstTime == null || firstTime === 'true' || firstTime == undefined;
    }

    isOldVersion(): boolean {
        const storedVersion = this.preferences.read('appVersion');
        if (!storedVersion) return true; // Treat as outdated if version is missing
    
        const [major, minor] = storedVersion.split('.').map(Number);
        return major < 2 || (major === 2 && minor < 0);
    }
    
    private async processDemoData(): Promise<void> {
        const todaysDate = new Date();
        await this.saveMonthDraft(this.demoLinks, formatDateToYYYYMM(todaysDate), { demo: true, emitObservable: true});
    }
    
    private async loadExistingData(): Promise<void> {
        const savedData = this.monthlyData;
        if (savedData && Object.keys(savedData).length > 0) {
            this.monthlyData = savedData;  // Load saved data
            // this.processedSingleMonthEntries$.next(this.monthlyData['2024-09']);  // Emit saved data
            this.multiMonthEntries$.next(this.monthlyData);  // Emit all months data
        } else {
            console.log('No saved data found.');
        }
        const month = formatDateToYYYYMM(this.selectedActiveDate);
        this.processedSingleMonthEntries$.next(
            this.monthlyData[month] ?? this.calculateMonth([], month, '-'),
        );
    }
    //#endregion


    
    /** TODO refactor this to utils file.
     * This function is used by charts to get the current date in the format "YYYY-MM-DD".
     * The date will be shown when user exports the chart as image.
     */
    getTodaysDate() {
        const now = new Date();
        return now.toISOString().slice(0, 10);
    }
    

    //#region: Process Input Data

    /**
     * Processes input data and emits a Subject for single month entries.
     * @param userDefinedLinks - The raw input data from the form.
     * @param month - The month for which to process data, in "YYYY-MM" format.
     * @param options - An object containing optional configuration flags:
     *   - demo: `boolean` (default: `false`) - Indicates if the data is demo data.
     *   - showSnackbarWhenDone: `boolean` (default: `false`) - Shows a snackbar notification when data processing is complete.
     *   - emitObservable: `boolean` (default: `true`) - If `true`, emits an observable with the processed data for further actions.
     *       If `false`, only saves the processed data in the database without emitting.
     */
    clearRevertedMonthDraft(month: string) {
        if (this.failedDrafts.delete(month)) this.logService.commitPending(month, this.logService.pendingFor(month));
    }

    async saveMonthDraft(userDefinedLinks: UserDefinedLink[], month: string, options: { demo?: boolean, showSnackbarWhenDone?: boolean, emitObservable?: boolean } = { demo: false, showSnackbarWhenDone: false, emitObservable: true }) {
        const entries=structuredClone(userDefinedLinks);
        const history=this.logService.pendingFor(month);
        const operation = this.inputSaveQueue.then(() => {
            if (!options.demo) webRuntime()?.assertDraftCurrent(month);
            return this.commitMonthDraft(entries, month, options, history);
        });
        this.inputSaveQueue=operation.catch(()=>{});
        return operation.then(result=>{this.failedDrafts.delete(month);return result;},error=>{this.failedDrafts.set(month,entries);throw error;});
    }

    private async commitMonthDraft(userDefinedLinks: UserDefinedLink[], month: string, options: { demo?: boolean, showSnackbarWhenDone?: boolean, emitObservable?: boolean } = { demo: false, showSnackbarWhenDone: false, emitObservable: true }, history?:Record<string,HistoryItem>) {
        /** Prevent overriding default value if not given.
         * e.g. `emitObservable` defaults to true, but if not provided by caller, it will be undefined.
         * This line below will set it to true if it's not provided.
         */
        const { demo = false, showSnackbarWhenDone = false, emitObservable = true } = options;
        const originalDraft = userDefinedLinks;
        const draftAtStart = webRuntime()?.draft(month);
        userDefinedLinks = this.categories.clearMissingSources(userDefinedLinks);

        /** Sanitise logs on process month data. This is to remove invalid logs (Items ID has been changed, or item has been deleted). */



        /** Early exit if detect negative values. */
        const negatives = userDefinedLinks.filter(link => link.value < 0);
        if (negatives.length > 0) {
            this.UiService.showSnackBar('Negative values are not allowed', 'Dismiss', 5000);
            return;
        }

        /** Check for non valid values field. */
        if ((userDefinedLinks && userDefinedLinks.length > 0) && userDefinedLinks.some(link => typeof link.value !== 'number' || isNaN(link.value))) {
            console.error('Error: One or more values are not valid numbers');
            this.UiService.showSnackBar('One or more values are not valid numbers', 'Dismiss', 5000);
            return;
        }

        if (this.checkDuplicateNames(userDefinedLinks)) {
            this.UiService.showSnackBar('Duplicate names are not allowed', 'Dismiss', 5000);
            return;
        }

        /** Check for restricted name usage */
        const restrictedNames = this.nonAllowedNames;
        const foundLinks = userDefinedLinks.filter(link => restrictedNames.includes(link.target));
        if (foundLinks.length) {
            const dialogData: ConfirmDialogData = {
                title: 'Warning: Restricted Name Usage',
                message: `Some names in your input are reserved for internal use and may cause unexpected behaviours.
                          Please rename the following entries:<br><br>
                          ${foundLinks.map(link => `- "${link.target}"`).join('<br>')}
                         `,
                confirmLabel: 'OK'
            };
            this.UiService.openConfirmDialog(dialogData)
        }

        /** Early exit if detect data cycle */
        if (this.hasDataCycle()) {
            this.UiService.showSnackBar('Data has a cycle! Check your input.', 'Dismiss', 5000);
            console.log('Data has a cycle! Emitting default entries');
            this.defaultEmptySingleMonthEntries = {
                lastUpdated: '-',
                sankeyData: this.sankeyDataInit,
                totalUsableIncome: -1,
                totalTax: -1,
                totalGrossIncome: -1,
                totalExpenses: -1,
                remainingBalance: '-',
                pieData: [],
                rawInput: userDefinedLinks,
                month: month,
                treeMapData: []
            }
            this.processedSingleMonthEntries$.next(this.defaultEmptySingleMonthEntries);
            return;
        }

        /** Demo flag: Only set to true when the app loads for the first time
         * to show our demo graph for first time users.
         */
        if (demo || JSON.stringify(userDefinedLinks) == JSON.stringify(this.demoLinks) || userDefinedLinks.some(link => link.demo)) {
            this.isDemo.set(true)
        } else {
            this.isDemo.set(false)
        }


        const savedSource=this.sources.get(month)??null;
        const savedMonth = savedSource ? this.project(savedSource) : null;
        const changed = JSON.stringify(userDefinedLinks) !== JSON.stringify(savedSource?.entries);
        const lastUpdated = changed && userDefinedLinks.length ? new Date() : savedMonth?.lastUpdated || '-';
        const data = this.calculateMonth(userDefinedLinks, month, lastUpdated, undefined, savedSource?.envelopes ?? []);
        const updatedMonths = { ...this.monthlyData, [month]: data };

        if (changed && !this.isDemo()) {
            if(userDefinedLinks.length || savedSource?.envelopes?.length) {const saved=(await this.database.command(()=>this.database.api.months.save({month,entries:userDefinedLinks,lastUpdated:lastUpdated === '-' ? '-' : new Date(lastUpdated).toISOString(),expectedRevision:savedSource?.revision??null,history:history?Object.fromEntries(Object.entries(history).filter(([id])=>userDefinedLinks.some(entry=>entry.id===id))):undefined}))).value;this.sources.set(month,saved);}
            else if(savedSource) {(await this.database.command(()=>this.database.api.months.remove({month}))).value;this.sources.delete(month);}
            const entryIds = new Set(userDefinedLinks.map(entry => entry.id));
            const removedIds = savedSource?.entries.filter(entry => !entryIds.has(entry.id)).map(entry => entry.id);
            this.logService.commitPending(month, history, removedIds);
            this.multiMonthEntries$.next(Object.fromEntries(Object.entries(updatedMonths).filter(([,value])=>value.rawInput.length || value.envelopes?.length)));
            this.dataSaved$.next(true);
        }
        if (!this.isDemo()) webRuntime()?.finishDraft(month, originalDraft, draftAtStart);
        this.monthlyData=updatedMonths;
        if (this.isDemo()) this.multiMonthEntries$.next(updatedMonths);
        if (emitObservable) this.processedSingleMonthEntries$.next(data);
        if (showSnackbarWhenDone && !this.isDemo()) {
            this.UiService.showSnackBar('Data updated successfully!', 'OK', 3000);
        }


        return data;
    }

    async readEntry(month: string, id: string): Promise<UserDefinedLink | null> {
      await this.ready;
      return this.database.api.entries.get({ month, id });
    }

    async saveSingleEntry(month: string, entry: UserDefinedLink, original?: UserDefinedLink, amountExpression?: string | number): Promise<void> {
      await this.ready;
      if (!await this.flushEdits()) throw new Error('Save or correct the other open editor before continuing.');

      const operation = this.inputSaveQueue.then(async () => {
        const saved = await this.database.command(async () => {
          const web = webRuntime();
          web?.assertDraftCurrent(month);
          if (web?.draft(month) || this.failedDrafts.has(month)) {
            throw new Error('Open Edit input for this month and resolve its pending changes before saving.');
          }

          const source = await this.database.api.months.get(month);
          const entries = source?.entries ?? [];
          const current = entries.find(item => item.id === entry.id);
          const { id, target, type, value, source: category, envelopeId, lastEditedAt } = entry;
          const hasNewTimestamp = lastEditedAt !== undefined && lastEditedAt !== original?.lastEditedAt;
          // A previous attempt can have committed before the view could refresh.
          const sameValues = current && current.target === entry.target && current.type === entry.type
            && current.value === entry.value && (current.source || '') === (entry.source || '')
            && (current.envelopeId || null) === (entry.envelopeId || null)
            && (!hasNewTimestamp || current.lastEditedAt === lastEditedAt);
          if (sameValues) return source!;
          if (original) {
            if (!current) throw new Error('This entry was deleted. Close the form and reopen the month.');
            const fields = Object.keys({ ...current, ...original }) as (keyof UserDefinedLink)[];
            if (fields.some(field => current[field] !== original[field])) throw new Error('Entry changed.');
          } else if (current) {
            throw new Error('This entry was already saved. Reopen it from the entry list.');
          }
          if (!entry.target.trim() || this.nonAllowedNames.includes(entry.target)) {
            throw new Error('Choose a name that is not reserved.');
          }
          if (!Number.isFinite(entry.value) || entry.value < 0) throw new Error('Enter a valid amount.');
          const normalizedName = target.trim().toLowerCase();
          const duplicate = entries.find(item => item.id !== id && item.target.trim().toLowerCase() === normalizedName);
          if (duplicate) throw new DuplicateEntryError(duplicate);
          if (entry.type === EntryType.Tax && entries.some(item => item.id !== id && item.type === EntryType.Tax)) {
            throw new Error('This month already has a tax entry.');
          }

          if (envelopeId && !source?.envelopes?.some(budget => budget.id === envelopeId)) {
            const globals = await this.database.api.envelopes.listGlobal();
            if (!globals.some(budget => budget.id === envelopeId && (!budget.startsIn || budget.startsIn <= month))) {
              throw new Error('Missing envelope for this month.');
            }
          }

          if (!source) {
            return (await this.database.api.months.save({
              month, entries: [entry], lastUpdated: new Date().toISOString(), expectedRevision: null,
            })).value;
          }
          const history = original && original.value !== value && amountExpression !== undefined
            ? this.amountHistory(id, amountExpression)
            : undefined;
          const result = original
            ? await this.database.api.entries.update({
              month, id, changes: {
                target, type, value, source: category, envelopeId,
                lastEditedAt: hasNewTimestamp ? lastEditedAt : Date.now(),
              }, expected: original, ...(history ? { history } : {}),
            })
            : await this.database.api.entries.create({ month, entry });
          if (!result.value) throw new Error('The entry could not be saved. Try again.');
          if (history) this.logService.invalidateEntries(month, [id]);
          const updated = await this.database.api.months.get(month);
          if (!updated) throw new Error('The saved month could not be loaded. Try again.');
          return updated;
        });

        this.sources.set(month, saved);
        const data = this.project(saved);
        this.monthlyData = { ...this.monthlyData, [month]: data };
        this.multiMonthEntries$.next(this.monthlyData);
        if (this.processedSingleMonthEntries$.value.month === month) {
          this.isDemo.set(false);
          this.processedSingleMonthEntries$.next(data);
        }
        this.dataSaved$.next(true);
      });
      this.inputSaveQueue = operation.catch(() => {});
      await operation;
    }

    async updateEntryAmount(month:string,entry:UserDefinedLink,value:number,expression:string|number):Promise<void> {
      const source=this.sources.get(month);
      if(!source)throw new Error('Month is not loaded.');
      const original=source.entries.find(item=>item.id===entry.id);
      if(!original)throw new Error('Entry does not exist.');
      const updated={...original,value,lastEditedAt:Date.now()};
      await this.database.command(()=>this.database.api.entries.update({month,id:updated.id,changes:{value,lastEditedAt:updated.lastEditedAt},expected:original,history:this.amountHistory(updated.id, expression)}));
      const saved=await this.database.api.months.get(month);
      if(!saved)throw new Error('Month does not exist.');
      this.sources.set(month,saved);
      const data=this.project(saved);this.monthlyData={...this.monthlyData,[month]:data};
      this.multiMonthEntries$.next(this.monthlyData);
      if(this.processedSingleMonthEntries$.value.month===month)this.processedSingleMonthEntries$.next(data);
      this.logService.invalidateEntries(month, [updated.id]);
      this.dataSaved$.next(true);
    }

    private amountHistory(id: string, value: string | number) {
      const timestamp = new Date().toLocaleString('en-GB', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
      return { [id]: { timestamp, value } };
    }

    private calculateMonth(entries: UserDefinedLink[], month: string, lastUpdated: Date | string,
        hasCategory = (id: string) => !!this.categories.get(id), envelopes: BudgetEnvelope[] = []): SingleMonthData {
        const locals = envelopes.filter(envelope => !envelope.isGlobal);
        const globals = this.globalBudgetsForMonth(month).map(envelope => ({
          id: envelope.id, name: envelope.name, isGlobal: true, budget: monthlyLimit(envelope, month),
        }));
        return calculateMonth(entries, month, lastUpdated, hasCategory, [...globals, ...locals]);
    }

    private globalBudgetsForMonth(month: string): BudgetEnvelope[] {
      return this.globalEnvelopes().filter(envelope => !envelope.startsIn || envelope.startsIn <= month);
    }

    async saveEnvelopes(month: string, envelopes: BudgetEnvelope[], globals?: BudgetEnvelope[], expectedGlobals?: BudgetEnvelope[]): Promise<void> {
      return this.queueEnvelopeSave(month, () => envelopes, globals, expectedGlobals);
    }

    async deleteLocalEnvelope(month: string, id: string): Promise<void> {
      return this.queueEnvelopeSave(month, (source) => {
        const envelopes = source?.envelopes ?? [];
        if (envelopes.some(envelope => envelope.id === id)) {
          return envelopes.filter(envelope => envelope.id !== id);
        }
        return undefined;
      });
    }

    private queueEnvelopeSave(month: string, getEnvelopes: (source: StoredMonth | undefined) => BudgetEnvelope[] | undefined,
        globals?: BudgetEnvelope[], expectedGlobals?: BudgetEnvelope[]): Promise<void> {
      const operation = this.inputSaveQueue.then(async () => {
        const source = this.sources.get(month);
        const envelopes = getEnvelopes(source);
        if (!envelopes) return;
        const ids = new Set([...envelopes, ...(globals ?? this.globalEnvelopes())].map(envelope => envelope.id));
        const entries = (source?.entries ?? this.monthlyData[month]?.rawInput ?? []).map(entry =>
          entry.envelopeId && !ids.has(entry.envelopeId) ? {...entry, envelopeId: null} : entry);
        const saved = (await this.database.command(() => this.database.api.months.save({
          month, entries, envelopes, globalEnvelopes: globals, expectedGlobalEnvelopes: expectedGlobals, lastUpdated: new Date().toISOString(), expectedRevision: source?.revision ?? null,
        }))).value;
        this.sources.set(month, saved);
        const activeMonth = this.processedSingleMonthEntries$.value.month;
        this.monthlyData = await this.loadData();
        this.isDemo.set(false);
        this.multiMonthEntries$.next(this.monthlyData);
        if (activeMonth) this.processedSingleMonthEntries$.next(this.monthlyData[activeMonth] ?? this.calculateMonth([], activeMonth, '-'));
        this.dataSaved$.next(true);
      });
      this.inputSaveQueue = operation.catch(() => {});
      return operation;
    }

    async saveGlobalEnvelopes(items: BudgetEnvelope[], base: BudgetEnvelope[]): Promise<void> {
      const operation = this.inputSaveQueue.then(async () => {
        await this.database.command(() => this.database.api.envelopes.replaceGlobal({items, base}));
        const activeMonth = this.processedSingleMonthEntries$.value.month;
        this.monthlyData = await this.loadData();
        this.multiMonthEntries$.next(this.monthlyData);
        if (activeMonth) this.processedSingleMonthEntries$.next(this.monthlyData[activeMonth] ?? this.calculateMonth([], activeMonth, '-'));
        this.dataSaved$.next(true);
      });
      this.inputSaveQueue = operation.catch(() => {});
      return operation;
    }

    /** Rebuild saved projections after clearing a category from its entries. */
    async removeCategory(id: string): Promise<void> {
        if (!this.categories.get(id)) return;
        const clear = (links: UserDefinedLink[]) => links.map(link => {
            if (link.source !== id) return link;
            const { source, ...uncategorized } = link;
            return uncategorized;
        });

        await this.categories.remove(id);
        await Promise.all([this.tracking.reload(),this.fixedCosts.reload(),this.preferences.reload()]);
        this.tracking.categoriesToTrack.update(ids=>ids.filter(value=>value!==id));
        this.demoLinks=clear(this.demoLinks);
        const copied=this.retrieveCopiedLinks();if(copied)this.storeCopiedLinks(clear(copied));
        this.monthlyData=await this.loadData();
        this.multiMonthEntries$.next(this.monthlyData);
        const active=this.processedSingleMonthEntries$.value;
        this.processedSingleMonthEntries$.next(this.monthlyData[active.month]??this.calculateMonth(clear(active.rawInput),active.month,active.lastUpdated));
    }

    checkDuplicateNames(links: UserDefinedLink[]): boolean {
        const values: string[] = links.map(link => link.target);
        // Track duplicates
        const seen = new Set<string>();
        const duplicateNames = values.filter((item) => {
        const normalizedItem = item.toLowerCase().trim();
        if (seen.has(normalizedItem)) {
            return true;
        }
        seen.add(normalizedItem);
        return false;
        });

        if (duplicateNames.length > 0) {
        return true
        } else {
        return false
        }
    }

    /** Update Raw input to correctly reflect the parent value as sum of their children values.
     * @param oldInput - The original input data.
     * @param changedExpenses - The array of changed expenses during calculation.
     * 
     * @returns The updated input data with parent values updated to reflect the sum of their children.
     */
    //#endregion


    private project(source:StoredMonth):SingleMonthData {return this.calculateMonth(source.entries,source.month,source.lastUpdated,undefined,source.envelopes ?? []);}

    loadMonthHistory(): Promise<void> {
        if (!this.historyLoading() && !this.historyLoadFailed()) return Promise.resolve();
        if (this.historyRequest) return this.historyRequest;
        this.historyLoading.set(true);
        this.historyLoadFailed.set(false);
        this.historyRequest = this.readMonthHistory().catch(() => {
            if (!this.destroyRef.destroyed) this.historyLoadFailed.set(true);
        }).finally(() => {
            this.historyRequest = undefined;
            if (!this.destroyRef.destroyed) this.historyLoading.set(false);
        });
        return this.historyRequest;
    }

    private async readMonthHistory(): Promise<void> {
        await this.ready;
        const sources = this.sources;
        const months = (await this.database.api.months.list())
            .filter(month => !Object.hasOwn(this.monthlyData, month)).sort().reverse();
        const batchSize = 6;
        const history: { source: StoredMonth; data: SingleMonthData }[] = [];
        for (let i = 0; i < months.length; i += batchSize) {
            // Give rendering, navigation and new edits a chance to run between batches.
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            if (this.destroyRef.destroyed) return;
            if (this.sources !== sources) return this.readMonthHistory();
            const batch = months.slice(i, i + batchSize);
            const { value } = await this.database.api.months.range({ from: batch[batch.length - 1], to: batch[0] });
            if (this.destroyRef.destroyed) return;
            if (this.sources !== sources) return this.readMonthHistory();
            for (const source of value) {
                if (!Object.hasOwn(this.monthlyData, source.month)) history.push({ source, data: this.project(source) });
            }
        }
        if (this.destroyRef.destroyed) return;
        if (this.sources !== sources) return this.readMonthHistory();
        const data = { ...this.monthlyData };
        for (const { source, data: month } of history) {
            // A month may have been opened or edited since its batch was requested.
            if (Object.hasOwn(data, source.month)) continue;
            sources.set(source.month, source);
            data[source.month] = month;
        }
        this.monthlyData = data;
        this.multiMonthEntries$.next(data);
    }

    async loadData():Promise<MonthlyData> {
      const [globals, result] = await Promise.all([this.database.api.envelopes.listGlobal(), this.database.api.months.range()]);
      this.globalEnvelopes.set(globals);
      const sources=result.value;this.sources=new Map(sources.map(source=>[source.month,source]));
      return Object.fromEntries(sources.map(source=>[source.month,this.project(source)]));
    }
    async loadSingleMonth(month:string):Promise<SingleMonthData|null> {
        const sources = this.sources;
        const cached = sources.get(month);
        const source = await this.database.api.months.get(month);
        if (this.sources !== sources || sources.get(month) !== cached) return this.monthlyData[month] ?? null;
        const data = source ? this.project(source) : null;
        if (!this.failedDrafts.has(month)) {
            if (source) sources.set(month, source);
            else sources.delete(month);
            if (webRuntime()) {
                const months = { ...this.monthlyData };
                if (data) months[month] = data;
                else delete months[month];
                this.monthlyData = months;
                this.multiMonthEntries$.next(months);
            }
        }
        return data;
    }
    /** Querying a month never saves it. Stale responses cannot replace the active selection. */
    async selectMonth(month:string):Promise<void> {
      const selection=++this.selection;
      await this.ready;
      if (webRuntime() && this.processedSingleMonthEntries$.value.month === month && !this.loadError()) return;
      const loaded=await this.loadSingleMonth(month);
      const draft=this.failedDrafts.get(month);
      const preview=this.monthlyData[month];
      const demo=preview?.rawInput.some(entry=>entry.demo)?preview:null;
      const data=draft?this.calculateMonth(draft,month,loaded?.lastUpdated??'-',undefined,loaded?.envelopes ?? []):loaded??demo??this.calculateMonth([],month,'-');
      if(selection===this.selection){
        this.selectedActiveDate = formatYYYYMMtoDate(month);
        this.isDemo.set(data.rawInput.some(entry=>!!entry.demo));
        this.processedSingleMonthEntries$.next(data);
      }
    }

    /** Delete persisted entries, then update the runtime views. */
    async removeMonth(month: string): Promise<void> {
        if (!((await this.database.command(()=>this.database.api.months.remove({month}))).value)) return;
        await this.logService.reload();
        const empty=this.calculateMonth([],month,'-');
        this.monthlyData={...await this.loadData(),[month]:empty};
        this.processedSingleMonthEntries$.next(empty);
        this.multiMonthEntries$.next(await this.loadData());
        this.dataSaved$.next(true);
    }
    //#endregion


    //#region Copy & Paste Links
    importMonth(month: string, transfer: MonthTransfer, replacedIds?: ReadonlySet<string>): Promise<SavedMonthTransfer>;
    importMonth(month: string, transfer: MonthTransfer, replacedIds: ReadonlySet<string>,
        resolveDuplicate: PasteDuplicateResolver): Promise<PasteOutcome>;
    importMonth(month: string, transfer: MonthTransfer, replacedIds: ReadonlySet<string> = new Set(),
        resolveDuplicate?: PasteDuplicateResolver): Promise<PasteOutcome> {
        const operation = this.inputSaveQueue.then(() => this.commitMonthTransfer(month, transfer, replacedIds, resolveDuplicate));
        this.inputSaveQueue = operation.catch(() => {});
        return operation;
    }

    private async commitMonthTransfer(month: string, { entries, categories, envelopes = [], sourceMonth }: MonthTransfer,
        replacedIds: ReadonlySet<string>, resolveDuplicate?: PasteDuplicateResolver): Promise<PasteOutcome> {
        const destination = this.sources.get(month);
        const normalize = normalizeEntryName;
        const currentCategories = this.categories.categories();
        const categoryIds = new Set(currentCategories.map(category => category.value));
        const existing = new Map((destination?.entries ?? []).map(entry => [normalize(entry.target), entry]));
        const remaining = (destination?.entries ?? []).filter(entry => !replacedIds.has(entry.id)).map(entry => {
            let source = entry.source;
            const visited = new Set<string>();
            while (source && !categoryIds.has(source)) {
                const parent = existing.get(normalize(source));
                if (!parent || !replacedIds.has(parent.id)) break;
                if (visited.has(parent.id)) {
                    source = undefined;
                    break;
                }
                visited.add(parent.id);
                source = parent.source;
            }
            return source === entry.source ? entry : { ...entry, source };
        });
        const clipboardCategories = new Map(categories.map(category => [category.value, category]));
        const reserved = new Set([...this.nonAllowedNames, ...categoryIds].map(normalize));
        if (entries.some(entry => reserved.has(normalize(entry.target)))) {
            throw new Error('The copied entries use a reserved name.');
        }

        const remainingNames = new Map(remaining.map(entry => [normalize(entry.target), entry.target]));
        const pastedNames = new Map<string, string>();
        const pastedSpellings = new Set(entries.map(entry => entry.target));
        for (const { target } of entries) {
            const name = normalize(target);
            if (!pastedNames.has(name)) pastedNames.set(name, target);
        }

        const sharedIds = new Set(this.globalBudgetsForMonth(month).map(envelope => envelope.id));
        const localEnvelopes = destination?.envelopes ?? [];
        const transferableBudgetIds = new Set(envelopes
            .filter(envelope => envelope.isGlobal
                ? sharedIds.has(envelope.id)
                : sourceMonth === month && localEnvelopes.some(local => local.id === envelope.id))
            .map(envelope => envelope.id));
        const pasted = entries.map(({ source, type, target, value, isFixCost, envelopeId }) => {
            let parent: string | undefined;
            if (isCashOutflow(type) && source) {
                parent = categoryIds.has(source) || clipboardCategories.has(source) || pastedSpellings.has(source)
                    ? source : pastedNames.get(normalize(source)) ?? remainingNames.get(normalize(source));
            }
            return {
                id: uuid(), type, target, value, isFixCost, source: parent,
                envelopeId: envelopeId && transferableBudgetIds.has(envelopeId) ? envelopeId : null
            };
        });
        const groups = new Map<string, UserDefinedLink[]>();
        for (const entry of [...remaining, ...pasted]) {
            const name = normalize(entry.target);
            const group = groups.get(name) ?? [];
            group.push(entry);
            groups.set(name, group);
        }
        const resolvedNames = new Map<string, string>();
        const resolved: UserDefinedLink[] = [];
        for (const [name, group] of groups) {
            if (group.length === 1) {
                resolved.push(group[0]);
                continue;
            }
            if (!resolveDuplicate) throw new Error('The copied entries match existing names.');
            const kept = await resolveDuplicate(group, remainingNames.has(name));
            if (!kept) return { status: 'cancelled' };
            resolved.push(kept);
            resolvedNames.set(name, kept.target);
        }
        const pastedIds = new Set(pasted.map(entry => entry.id));
        const links = resolved.map(entry => {
            const source = entry.source;
            const isCategory = source && (categoryIds.has(source)
                || (pastedIds.has(entry.id) && clipboardCategories.has(source)));
            const parent = source && !isCategory ? resolvedNames.get(normalize(source)) : undefined;
            return parent && parent !== source ? { ...entry, source: parent } : entry;
        });
        const usedCategoryIds = new Set(resolved.filter(entry => pastedIds.has(entry.id)).map(entry => entry.source));
        const additions = categories.filter(category => usedCategoryIds.has(category.value) && !categoryIds.has(category.value));
        const addedNames = new Set(additions.map(category => normalize(category.value)));
        if (links.some(entry => addedNames.has(normalize(entry.target)))) {
            throw new Error('The copied entries use a reserved name.');
        }
        const isCategory = (source: string) => categoryIds.has(source) || (usedCategoryIds.has(source) && clipboardCategories.has(source));
        if (hasEntryHierarchyCycle(links, isCategory)) {
            throw new Error('The copied entries would create a cycle in expenses.');
        }
        if (resolveDuplicate && !additions.length && samePersistedEntries(destination?.entries ?? [], links)) {
            const latest = await this.database.api.months.get(month);
            if (latest?.revision !== destination?.revision || !samePersistedEntries(latest?.entries ?? [], links)) {
                throw new Error('The copied entries could not be pasted because the destination month changed. Try again.');
            }
            return { status: 'unchanged' };
        }

        const lastUpdated = new Date().toISOString();
        const { value: saved } = await this.database.command(() => this.database.api.months.save({
            month, entries: links, envelopes: localEnvelopes, lastUpdated,
            expectedRevision: destination?.revision ?? null, categories: additions.length ? additions : undefined,
        }));
        this.sources.set(month, saved);

        if (saved.createdCategories?.ids.length) await this.categories.reload();
        await this.logService.reload();
        this.publishMonthTransfer(month, this.project(saved));

        const undoTransfer = async () => {
            if (!await this.flushEdits()) return false;
            const undo = this.inputSaveQueue.then(async () => {
                if (this.sources.get(month)?.revision !== saved.revision) return false;
                const entries = destination?.entries ?? [];
                const envelopes = destination?.envelopes ?? [];
                const lastUpdated = destination?.lastUpdated ?? '-';
                const restored = (await this.database.command(() => this.database.api.months.save({
                    month, entries, envelopes, lastUpdated, expectedRevision: saved.revision,
                    undoCategories: saved.createdCategories,
                }))).value;
                this.sources.set(month, restored);
                if (restored.removedCategories?.length) await this.categories.reload();
                const data = this.calculateMonth(entries, month, lastUpdated,
                    id => !!this.categories.get(id), envelopes);
                await this.logService.reload();
                this.publishMonthTransfer(month, data);
                return true;
            });
            this.inputSaveQueue = undo.catch(() => {});
            return undo;
        };
        return { status: 'saved', undo: undoTransfer };
    }

    private publishMonthTransfer(month: string, data: SingleMonthData): void {
        this.monthlyData = { ...this.monthlyData, [month]: data };
        this.multiMonthEntries$.next(this.monthlyData);
        if (this.processedSingleMonthEntries$.value.month === month) {
            this.isDemo.set(false);
            this.hasDataCycle.set(false);
            this.processedSingleMonthEntries$.next(data);
        }
        this.dataSaved$.next(true);
    }

    storeCopiedEnvelopes(envelopes: BudgetEnvelope[], sourceMonth: string) {
        this.sessionStore.write('copiedEnvelopes', envelopes);
        this.sessionStore.write('copiedSourceMonth', sourceMonth);
    }

    retrieveCopiedSourceMonth(): string | undefined {
        return this.sessionStore.read('copiedSourceMonth') ?? undefined;
    }
    retrieveCopiedEnvelopes(): BudgetEnvelope[] { return this.sessionStore.read('copiedEnvelopes') ?? []; }

    storeCopiedLinks(links: UserDefinedLink[]) {
        this.sessionStore.write('copiedLinks', links);
    }

    retrieveCopiedLinks(): UserDefinedLink[] | null {
        const data = this.sessionStore.read('copiedLinks');
        return data ? this.categories.clearMissingSources(data) : null;
    }


    async applyMonthlyRecurring(month: string): Promise<boolean> {
        await this.ready;
        if (!await this.flushEdits()) throw new Error('Save or correct the open editor before continuing.');
        await this.inputSaveQueue;

        const assertMonthReady = () => {
            const web = webRuntime();
            web?.assertDraftCurrent(month);
            if (web?.draft(month) || this.failedDrafts.has(month)) {
                throw new Error('Resolve the pending changes for this month in Edit input before continuing.');
            }
        };
        assertMonthReady();

        const source = this.sources.get(month);
        const entries = source?.entries ?? [];
        const templates = this.retrieveFixCostsLinks(month);
        const previous = entries.filter(entry => entry.isFixCost);
        const manual = entries.filter(entry => !entry.isFixCost);
        const previousByName = new Map(previous.map(entry => [entry.target, entry]));
        const recurring = templates.map(template => {
            const entry = previousByName.get(template.target);
            if (entry && entry.type === template.type && entry.value === template.value
                && (entry.source || '') === (template.source || '')
                && (entry.envelopeId || null) === (template.envelopeId || null)) return entry;

            return { ...template, id: entry?.id ?? uuid(), isFixCost: true };
        });
        if (previous.length === recurring.length && recurring.every(entry => previousByName.get(entry.target) === entry)) {
            this.UiService.showSnackBar(templates.length ? 'No changes' : 'No recurring amounts set up', 'Dismiss');
            return false;
        }

        const updated = [...manual, ...recurring];
        if (this.checkDuplicateNames(updated)) {
            throw new Error('Monthly recurring entries must have unique names in this month. Rename the duplicate entry or template and try again.');
        }

        const confirmed = await firstValueFrom(this.UiService.confirmMonthlyRecurring(
            formatYYYYMMtoDate(month), previous.length > 0, templates, previous,
            [...(source?.envelopes ?? []), ...this.globalBudgetsForMonth(month)],
        ));
        if (confirmed !== true) return false;

        const operation = this.inputSaveQueue.then(async () => {
            assertMonthReady();
            if (this.sources.get(month)?.revision !== source?.revision
                || JSON.stringify(this.retrieveFixCostsLinks(month)) !== JSON.stringify(templates)) {
                throw new Error('The month or recurring entries changed. Open the review again.');
            }

            const saved = await this.commitMonthDraft(updated, month, { emitObservable: false });
            if (!saved) return false;
            if (formatDateToYYYYMM(this.selectedActiveDate) === month) {
                this.processedSingleMonthEntries$.next(saved);
            }
            this.UiService.showSnackBar('Recurring amounts updated!', 'OK');
            return true;
        });
        this.inputSaveQueue = operation.catch(() => {});
        return operation;
    }

    retrieveFixCostsLinks(month?: string): UserDefinedLink[] {
        const budgets = month ? this.globalBudgetsForMonth(month) : this.globalEnvelopes();
        const budgetIds = new Set(budgets.map(budget => budget.id));
        const fixedLinks = this.fixedCosts.list().map(link =>
            link.envelopeId && !budgetIds.has(link.envelopeId) ? { ...link, envelopeId: null } : link);
        return this.categories.clearMissingSources(fixedLinks);
    }

    //#endregion





    //#region Dialogs

    toggleAdvanced() {
        this.isAdvancedShown = !this.isAdvancedShown;
    }

    //#endregion
    

    setNavigateFixCostState(value: boolean) {
        this.navigateToFixCost.emit(value)
    }

    getNavigateFixCostState() {
        return this.navigateToFixCost.asObservable()
    }

    //#region: Getters
    /** Get single month entries */
    getSingleMonthData() {
        return this.processedSingleMonthEntries$.asObservable()
    }


    /** Get all months entries. Key as yyyy-mm format, value are corresponding entries. */
    getAllMonthsData() {
        return this.multiMonthEntries$.asObservable()
    }

    isDataSaved() {
        return this.dataSaved$.asObservable()
    }

    //#endregion
}
