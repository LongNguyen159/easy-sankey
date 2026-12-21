import { MatRipple } from '@angular/material/core';
import { add, bignumber } from 'mathjs';
import { EntrySwipeRowComponent } from '../entry-swipe-row/entry-swipe-row.component';
import { EntryDeletionService } from '../../services/entry-deletion.service';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { SyncStatusService } from '../../services/sync-status.service';
import { webRuntime } from '../../data/web-runtime';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { EnvelopeDialogComponent } from '../dialogs/envelope-dialog/envelope-dialog.component';
import {SettingsService} from '../../services/settings.service';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Clipboard } from '@angular/cdk/clipboard';
import { CdkMenuModule } from '@angular/cdk/menu';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { afterNextRender, Component, computed, DestroyRef, DOCUMENT, ElementRef, inject, Injector, input, output, signal, OnDestroy, OnInit, QueryList, TemplateRef, ViewChild, ViewChildren, viewChild, ViewEncapsulation, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {MatButtonModule} from '@angular/material/button';
import { DataService } from '../../services/data.service';
import { MonthlyData, SingleMonthData } from '../models';
import { DateChanges, EntryType, isCashOutflow, ExpenseCategoryDetails, UserDefinedLink } from '../models';
import { AbstractControl, FormArray, FormBuilder, FormControl, FormGroup, FormsModule, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { CommonModule, getNumberOfCurrencyDigits } from '@angular/common';
import { CurrencyService } from '../../services/currency.service';
import {MatInputModule} from '@angular/material/input';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatSelectModule} from '@angular/material/select';
import {MatIconModule} from '@angular/material/icon';
import { catchError, debounceTime, firstValueFrom, fromEvent, map, of, startWith, Subject, switchMap, takeUntil, timer } from 'rxjs';
import { CategoryService } from '../../services/category.service';
import { MatAutocompleteModule, MatAutocompleteTrigger} from '@angular/material/autocomplete';
import { CategorySelectComponent } from '../category-select/category-select.component';
import { BasePageComponent } from '../../base-components/base-page/base-page.component';
import { ColorService } from '../../services/color.service';
import { UiService } from '../../services/ui.service';
import { MonthPickerComponent } from "../month-picker/month-picker.component";
import { addImplicitPlusSigns, formatDateToYYYYMM, formatYYYYMMtoDate, processStringAmountToNumber } from '../../utils/utils';
import { MatCardModule } from '@angular/material/card';
import { ErrorCardComponent } from "../error-card/error-card.component";
import { Router } from '@angular/router';
import { trigger, state, style, transition, animate } from '@angular/animations';
import { MatDividerModule } from '@angular/material/divider';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { v4 as uuidv4 } from 'uuid';
import { LogsService } from '../../services/logs.service';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RoutePath } from '../models';
import { DraftParentReference, exportMonth, MonthTransfer, normalizeEntryName, readMonth, resolveDraftDuplicates } from '../../utils/data-transfer';
import { DATABASE_CLIENT } from '../../data/database';

/** Prevent user to define a certain node name that coincides with our system generated node name. */
function restrictedNodeNamesValidator(restrictedNames: string[]): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const forbidden = restrictedNames.includes(control.value);
    return forbidden ? { restrictedNodeName: { value: control.value } } : null;
  };
}


/** Custom Validator to ensure the field is not empty or only spaces */
function nonEmptyValidator(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = control.value?.trim();
    return value ? null : { emptyOrWhitespace: { value: control.value } };
  };
}

type EntryView = 'costType' | 'category' | 'budget';

interface EntryGroup {
  id: string;
  label: string;
  rows: FormGroup[];
  category?: ExpenseCategoryDetails;
}

enum ErrorType {
  DuplicatedName = 'duplicatedName',
  EmptyType = 'emptyType',
  EmptyName = 'emptyName',
  InvalidValue = 'invalidValue',
  RowInvalid = 'rowInvalid'
}
const expandedEntryPanel = { height: '*', opacity: 1 };
const collapsedEntryPanel = { height: '0px', opacity: 0 };
const expandEntryPanelTiming = '250ms ease-out';

@Component({
    selector: 'app-input-list',
    imports: [MatRipple, EntrySwipeRowComponent, MatCheckboxModule, MatButtonModule, CdkDrag, CdkDragHandle, CdkDropList, CdkScrollable,
        ReactiveFormsModule,
        CommonModule,
        MatInputModule,
        MatFormFieldModule,
        MatSelectModule,
        MatIconModule,
        MatAutocompleteModule,
        CategorySelectComponent,
        MonthPickerComponent,
        MatCardModule, ErrorCardComponent, MatDividerModule,
        MatMenuModule, CdkMenuModule, MatDialogModule,
        FormsModule,
        MatTooltipModule
    ],
    templateUrl: './input-list.component.html',
    styleUrl: './input-list.component.scss',
    host: { class: 'block h-full' },
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager,
    animations: [
        trigger('fadeHeaderAction', [
            transition(':enter', [style({ opacity: 0 }), animate('180ms ease-out', style({ opacity: 1 }))]),
            transition(':leave', [animate('150ms ease-out', style({ opacity: 0 }))]),
        ]),
        trigger('expandEntryGroup', [
            transition(':enter', [
                style({ ...collapsedEntryPanel, overflow: 'clip', transformOrigin: 'top center', transform: 'scale(0.97)' }),
                animate('300ms ease-out', style({
                    ...expandedEntryPanel,
                    transform: 'scale(1)',
                })),
            ]),
            transition(':leave', [
                style({ ...expandedEntryPanel, overflow: 'clip', transformOrigin: 'top center', transform: 'scale(1)' }),
                animate('180ms cubic-bezier(0.2, 0.35, 0.5, 1)', style({
                    ...collapsedEntryPanel,
                    transform: 'scale(0.97)',
                })),
            ]),
        ]),
        trigger('expandCollapse', [
            state('expanded', style({ ...expandedEntryPanel, transform: 'scale(1)' })),
            state('collapsed', style({ ...collapsedEntryPanel, transform: 'scale(0.95)' })),
            transition('expanded <=> collapsed', [
                animate(expandEntryPanelTiming)
            ]),
        ]),
    ]
})

/** 
 * Notes for this component:
 * - This component is used to manage the input fields for the user-defined links.
 * 
 * Every time form changes: value changes, a row is removed, a row is pasted, we should call `updateSavedFormValuesOnFormChanges()` to notify that the current month
 * changes its value from initial state. This way, we can process the previous month before switching to a new month.
 * 
 * Switching months just repopulate the from with new data, and update the saved form values to the new form values. All within one lifecycle (Form is not destroyed or reinitialised).
 * 
 * 
 * - Use `_createLinkGroup()` to create a new form group for each link; Params 'links' in the function is optional for predefined links. If no links are provided, an empty form will be created.
 * 
 */

export class InputListComponent extends BasePageComponent implements OnInit, OnDestroy {
  readonly entryClipboardMenu = viewChild<TemplateRef<unknown>>('entryClipboardMenu');
  readonly initialEntryId = input<string>();
  readonly chartRevealRequested = output<string>();
  private readonly duplicateDialog = viewChild<TemplateRef<unknown>>('duplicateDialog');
  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('inputValue');
  protected readonly preferences = inject(SettingsService);
  protected readonly mobile = inject(MobileLayoutService).active;
  protected readonly currencyService = inject(CurrencyService);

  dataService = inject(DataService)
  uiService = inject(UiService)
  colorService = inject(ColorService);
  private readonly document = inject(DOCUMENT);
  protected readonly revealedEntry = signal<{ id: string; month: string } | null>(null);
  protected readonly revealingInitialEntry = signal(false);
  protected readonly revealedEntryStyle = computed(() => {
    const darkMode = this.colorService.isDarkMode();
    const tint = darkMode ? '24%' : '16%';
    return {
      '--app-swipe-row-tint': tint,
      backgroundColor: `color-mix(in srgb, var(--mat-sys-primary) ${tint}, transparent)`,
    };
  });

  logService = inject(LogsService)

  router = inject(Router)

  @ViewChildren('entryName') private entryNames!: QueryList<ElementRef<HTMLInputElement>>;

  private readonly database = inject(DATABASE_CLIENT);
  private readonly entryNameQuery = new Subject<{ input: HTMLInputElement; month: string; prefix: string } | null>();
  protected readonly entryNameMatches = toSignal(this.entryNameQuery.pipe(
    switchMap(query => {
      if (!query) return of(null);
      const { input, month, prefix } = query;
      return timer(180).pipe(
        switchMap(() => input === input.ownerDocument.activeElement && month === this.dataMonth
          ? this.database.api.entries.suggestNames({ month, prefix })
          : of([])),
        map(suggestions => input === input.ownerDocument.activeElement ? { input, month, suggestions } : null),
        catchError(() => of(null)),
        startWith(null),
      );
    }),
  ));

  private readonly injector = inject(Injector);
  protected readonly changeDetector = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly clipboard = inject(Clipboard);
  private readonly announcer = inject(LiveAnnouncer);
  protected readonly newEntries = new Set<FormGroup>();
  protected readonly enteringEntries = new WeakSet<FormGroup>();
  protected readonly entryDeletion = inject(EntryDeletionService);
  private readonly removingEntries = new WeakSet<FormGroup>();
  protected readonly editMode = signal(false);
  protected readonly bulkBusy = signal(false);
  protected readonly selectedEntryIds = new Set<string>();
  private readonly collapsedCategories = new Set<string>();
  private readonly collapsedBudgets = new Set<string>();
  protected entryView = this.preferences.read('entryView') ?? 'costType';

  protected get groupedEntries(): boolean {
    return this.entryView === 'category' || this.entryView === 'budget';
  }

  protected get collapsedGroups(): Set<string> {
    return this.entryView === 'budget' ? this.collapsedBudgets : this.collapsedCategories;
  }


  demoLinks: UserDefinedLink[] = this.dataService.demoLinks;

  linkForm: FormGroup; // FormGroup to manage input fields
  initialFormState: UserDefinedLink[] = []; // Initial form state to compare with new data

  linkTypes: EntryType[] = [EntryType.Income, EntryType.Expense, EntryType.Investment, EntryType.Tax]; // Types of links
  protected readonly isCashOutflow = isCashOutflow;
  entryTypes = EntryType; // Enum for entry types

  protected categoryService = inject(CategoryService);
  protected categoryControl(row: AbstractControl): FormControl<string> {
    return row.get('source') as FormControl<string>;
  }

  taxNodeExists = false; // Flag to check if a tax node exists

  updateFromService = false; // Flag to control value changes

  /** Expand or collapse the fix costs/variable cost section in template. */
  isFixCostsExpanded: boolean = false;
  isVariableCostsExpanded: boolean = true;

  dataMonth: string = '' // Month to process, in YYYY-MM format
  readonly singleMonthData = signal<SingleMonthData | null>(null);
  protected readonly budgetMenuOptions = computed(() => {
    const month = this.singleMonthData();
    const budgets = month?.envelopes ?? [];
    const recurring = budgets.filter(budget => budget.isGlobal);
    const local = budgets.filter(budget => !budget.isGlobal);
    const adjusted = new Set(recurring.length && month
      ? this.dataService.globalEnvelopes()
        .filter(budget => budget.monthlyOverrides?.[month.month] !== undefined)
        .map(budget => budget.id)
      : []);
    return {
      month: month?.month ? formatYYYYMMtoDate(month.month) : null,
      adjusted,
      sections: [
        {label: 'Recurring', budgets: recurring},
        {label: 'This month only', budgets: local},
      ].filter(section => section.budgets.length),
    };
  });
  allMonthsData: MonthlyData // Data for all months

  /** Save the current input values every time user changes the input.
   * Currently only assigned by valueChanges, and after user switches to new month, it assigns new value.
   */
  savedFormValues: UserDefinedLink[] = []

  /** Flag to track changes in the form. If true, means form has changes.
   * Use this flag to determine if we need to save the form values before switching to another month,
   * or process the form values before doing something.
   */
  hasChanges: boolean = false;
  readonly web = webRuntime;
  private readonly entrySaveStatus = signal<'' | 'Saved'>('');
  protected readonly syncStatus = inject(SyncStatusService);
  readonly editorStatus = computed(() => this.syncStatus.editorStatus(this.entrySaveStatus()));
  
  /** Flag to check for duplicate names. True if detected duplicates */
  hasDuplicates: boolean = false;
  private duplicateRows = new Map<string, FormGroup[]>();
  // Keep the new parent ID when another resolution happens before the draft is saved.
  private redirectedParents = new Map<string, DraftParentReference>();
  errorMessage: string = 'Duplicated names are not allowed! Please check your input.'

  errorMessages: { type: string, message: string }[] = [];


  hasInValidRows: boolean = false;

  /** boolean flag to indicate if user is searching for something. Set to false when input is empty. True when user is typing on search bar. */
  isSearching: boolean = false;

  //#region Logs
  isLogShown: boolean = false;
  readonly isLogShownKey = 'isLogShown'
  activeRowId: string = ''
  //#endregion

  /** Fixed links array. This hold the fix costs stored in local storage */
  fixedLinks: UserDefinedLink[] = []

  /** Search value for filtering the input fields. */
  filterQuery: string = '';

  /** We use this array to store the filtered entries. It contains link's IDs (UUID).
   * If we filter directly linkArray.controls, it would not work because the form is tracked by index.
   * 
   * So when we filter out and repopulate the form, it'll be duplicated because index is not unique.
   * 
   * We will only show the entires within this array in the template, so make sure to populate this array correctly:
   * - When adding new links, push the new link's ID into this array.
   * - When removing links, remove the link's ID from this array.
   * 
   * - When filtering, we will filter this array.
   */
  protected readonly filteredLinkIds = new Set<string>();


  constructor(private fb: FormBuilder) {
    super();
    this.linkForm = this.fb.group({
      links: this.fb.array([])
    });
  }

  private unregisterEditor?:()=>unknown;
  ngOnInit(): void {
    fromEvent(this.document, 'click', { capture: true }).pipe(
      takeUntil(this.componentDestroyed$),
    ).subscribe(() => {
      if (this.revealedEntry()) this.revealedEntry.set(null);
    });
    this.unregisterEditor=this.dataService.registerEditor(() => this.flushPendingEdits(), () => !this.hasChanges && !this.linkForm.dirty);
    /** Retrieve fixed costs from local storage */
    this.fixedLinks = this.dataService.retrieveFixCostsLinks()

    if (this.dataService.isDemo()) {
      this.isFixCostsExpanded = true
    }

    this.dataService.getAllMonthsData().pipe(takeUntil(this.componentDestroyed$)).subscribe(allMonthsData => {
      this.allMonthsData = allMonthsData
    })

    /** On response from service, update forms to reflect correct amount if children expenses
     * exceed their parent.
     */
    let entryToReveal = this.initialEntryId();
    this.dataService.getSingleMonthData().pipe(takeUntil(this.componentDestroyed$)).subscribe(data => {
      this.fixedLinks = this.dataService.retrieveFixCostsLinks();
      if (this.dataMonth !== data.month) { this.selectedEntryIds.clear(); this.editMode.set(false); }
      this.dataMonth = data.month
      this.taxNodeExists = this._hasTaxNode(data.rawInput);

      /** Populate links with predefined data */
      const draft = this.web()?.draft<UserDefinedLink>(data.month);
      this.populateInputFields(data);
      this.entrySaveStatus.set(data.lastUpdated && data.lastUpdated !== '-' ? 'Saved' : '');
      if (draft) {
        this.populateInputFields({ ...data, rawInput: draft }, false);
        this.updateSavedFormValuesOnFormChanges();
      } else {
        this.savedFormValues = this.linkArray.getRawValue() as UserDefinedLink[];
        this.hasChanges = false;
        this.linkForm.markAsPristine();
      }
      // IPC completion can happen outside Angular's event handlers. Publish only
      // after rebuilding the form so its rows and month metadata render together.
      this.singleMonthData.set(data);
      if (entryToReveal && data.month) {
        this.revealEntry(entryToReveal);
        entryToReveal = undefined;
      }
    });

    
    /** Listen to changes in value. If changes, save the current form value immediately. */
    this.linkForm.valueChanges.pipe(takeUntil(this.componentDestroyed$)).subscribe(() => {
      this.updateSavedFormValuesOnFormChanges()
    })
  }

  private hasEntryChanges(entries: UserDefinedLink[]): boolean {
    const content = (rows: UserDefinedLink[]) => JSON.stringify(rows.map(({lastEditedAt, value, ...entry}) => ({
      ...entry,
      // Text inputs emit strings even when the amount is restored exactly.
      value: typeof value === 'string' && /^\s*(?:\d+(?:\.\d*)?|\.\d+)\s*$/.test(value) ? Number(value) : value,
    })));
    return content(entries) !== content(this.initialFormState);
  }

  protected updateSavedFormValuesOnFormChanges() {
    this.hasDuplicates = this._checkDuplicateName();
    this.savedFormValues = this.linkArray.getRawValue() as UserDefinedLink[];
    const wasChanged = this.hasChanges;
    this.hasChanges = this.hasEntryChanges(this.savedFormValues);
    if (this.hasChanges) {
      if (this.dataMonth) this.web()?.storeDraft(this.dataMonth, this.linkArray.value);
      this.entrySaveStatus.set('');
      return;
    }
    this.linkArray.controls.forEach((row, index) => {
      row.get('lastEditedAt')?.setValue(this.initialFormState[index]?.lastEditedAt, { emitEvent: false });
    });
    this.savedFormValues = this.linkArray.getRawValue() as UserDefinedLink[];
    this.linkForm.markAsPristine();
    if (this.dataMonth) this.web()?.revertDraft(this.dataMonth);
    if (wasChanged && this.dataMonth) this.dataService.clearRevertedMonthDraft(this.dataMonth);
    this.entrySaveStatus.set(this.singleMonthData()?.lastUpdated &&
      this.singleMonthData()?.lastUpdated !== '-' ? 'Saved' : '');
  }

  //#region Form Initialisation
  /** Function to create form input.
   * @param link Optional parameter to populate the form with existing data
   * if no `link` param is provided, an empty form with default values '' will be created.
   */
  protected toggleEditMode(): void {
    this.editMode.update(value => !value);
    this.selectedEntryIds.clear();
  }

  private finishEditing(): void {
    this.editMode.set(false);
    this.selectedEntryIds.clear();
  }

  protected toggleEntrySelection(id: string, checked: boolean): void {
    if (checked) this.selectedEntryIds.add(id); else this.selectedEntryIds.delete(id);
  }

  protected get selectableRows(): FormGroup[] {
    return this.visibleEntries();
  }
  protected get allSelected(): boolean {
    return this.selectableRows.length > 0 && this.selectableRows.every(row => this.selectedEntryIds.has(row.get('id')?.value));
  }
  protected get someSelected(): boolean {
    return this.selectableRows.some(row => this.selectedEntryIds.has(row.get('id')?.value)) && !this.allSelected;
  }
  protected selectAll(checked: boolean): void {
    this.selectableRows.forEach(row => this.toggleEntrySelection(row.get('id')?.value, checked));
  }
  protected get selectedExpenseCount(): number {
    return this.linkArray.controls.filter(row => this.selectedEntryIds.has(row.get('id')?.value)
      && isCashOutflow(row.get('type')?.value)).length;
  }
  protected get selectedAssignedExpenseCount(): number {
    return this.linkArray.controls.filter(row => this.selectedEntryIds.has(row.get('id')?.value)
      && isCashOutflow(row.get('type')?.value) && row.get('envelopeId')?.value).length;
  }

  protected async createEnvelopeForSelection(row?: FormGroup): Promise<void> {
    if (this.bulkBusy() || (row ? !isCashOutflow(row.get('type')?.value) : !this.selectedExpenseCount)) return;
    this.bulkBusy.set(true);
    try {
      if (!await this.flushPendingEdits()) return;
      const data = this.singleMonthData();
      if (!data?.month) return;
      const ids = row ? [row.get('id')?.value] : [...this.selectedEntryIds];
      const result = await firstValueFrom(this.dialog.open(EnvelopeDialogComponent, {
        data: {...data, createEnvelope: true}, width: '44rem', maxWidth: '95dvw',
      }).afterClosed());
      if (this.destroyRef.destroyed || data.month !== this.dataMonth) return;
      this.bulkBusy.set(false);
      if (result?.envelopeId) {
        if (!row) ids.forEach(id => this.selectedEntryIds.add(id));
        await this.assignSelectedEnvelope(result.envelopeId, row);
      } else if (!row) this.finishEditing();
    } catch { this.uiService.showSnackBar('Could not create the budget. Try again.'); }
    finally { this.bulkBusy.set(false); }
  }

  protected envelopeName(id: string | null): string {
    return this.singleMonthData()?.envelopes?.find(envelope => envelope.id === id)?.name ?? '';
  }
  protected async assignSelectedEnvelope(envelopeId: string | null, row?: FormGroup): Promise<void> {
    if (this.bulkBusy() || (row ? !isCashOutflow(row.get('type')?.value) : !this.selectedExpenseCount)) return;
    if (envelopeId && !this.singleMonthData()?.envelopes?.some(envelope => envelope.id === envelopeId)) return;
    const ids = row ? new Set([row.get('id')?.value]) : new Set(this.selectedEntryIds);
    this.bulkBusy.set(true);
    try {
      if (!await this.flushPendingEdits()) return;
      const entries = (this.linkArray.getRawValue() as UserDefinedLink[]).map(entry =>
        isCashOutflow(entry.type) && ids.has(entry.id)
          ? {...entry, envelopeId, lastEditedAt: Date.now()} : entry);
      await this.dataService.saveMonthDraft(entries, this.dataMonth);
      if (!row) this.finishEditing();
    } catch { this.uiService.showSnackBar('Could not update the selected expenses. Try again.'); }
    finally { this.bulkBusy.set(false); }
  }
  protected async deleteSelectedEntries(): Promise<void> {
    if (this.bulkBusy() || !this.selectedEntryIds.size) return;
    this.bulkBusy.set(true);
    try {
      const count = this.selectedEntryIds.size;
      const confirmed = await firstValueFrom(this.uiService.openConfirmDialog({
        title: `Delete ${count} ${count === 1 ? 'entry' : 'entries'}?`,
        message: `Are you sure you want to delete ${count} selected ${count === 1 ? 'entry' : 'entries'}? This cannot be undone.`,
        cancelLabel: 'Cancel',
        confirmLabel: 'Delete',
        confirmColor: 'warn',
      }, '28rem', 'auto'));
      if (confirmed !== true) return;
      if (!await this.flushPendingEdits()) return;
      const entries = this.linkArray.getRawValue() as UserDefinedLink[];
      const byName = new Map(entries.map(entry => [entry.target, entry]));
      const remaining = entries.filter(entry => !this.selectedEntryIds.has(entry.id)).map(entry => {
        let source = entry.source;
        while (source && byName.has(source) && this.selectedEntryIds.has(byName.get(source)!.id)) source = byName.get(source)!.source;
        return {...entry, source};
      });
      await this.dataService.saveMonthDraft(remaining, this.dataMonth);
      this.finishEditing();
    } catch { this.uiService.showSnackBar('Could not delete the selected entries. Try again.'); }
    finally { this.bulkBusy.set(false); }
  }

  protected async manageEnvelopes(): Promise<void> {
    if (!await this.flushPendingEdits()) return;
    this.finishEditing();
    this.dialog.closeAll();
    await this.router.navigate([RoutePath.BudgetsPage]);
  }

  protected async manageMonthlyEnvelopes(): Promise<void> {
    if (!await this.flushPendingEdits()) return;
    const data = this.singleMonthData();
    if (!data?.month) return;
    this.finishEditing();
    this.dialog.open(EnvelopeDialogComponent, {data, width: '44rem', maxWidth: '95dvw'});
  }

  protected _createLinkGroup(link?: UserDefinedLink, initialType: EntryType | '' = ''): FormGroup {
    const linkGroup = this.fb.group({
      id: [link && link.id ? link.id : uuidv4(), Validators.required], // Generate a unique UUID if link.id is missing.
      type: [link?.type ?? initialType, Validators.required],
      target: [link ? link.target : '', [
        Validators.required,

        /** Non empty node names */
        nonEmptyValidator(),

        /** Not allowed node names: */
        restrictedNodeNamesValidator(this.dataService.nonAllowedNames)
      ]],
      value: [link ? link.value : 0, [Validators.required, Validators.min(0)]],
      envelopeId: [link?.envelopeId ?? null],
      source: [link?.source === '-- None --' ? '' : link?.source ?? ''],
      isFixCost: [link ? link.isFixCost : false],
      lastEditedAt: [link ? link.lastEditedAt ?? null : Date.now()]
    });

    /** Add into IDs array when a new link is created. */
    this.filteredLinkIds.add(linkGroup.get('id')?.value || '');

    // Disable the source field if type is 'income'
    if (linkGroup.get('type')?.value == EntryType.Income || linkGroup.get('type')?.value == EntryType.Tax) {
      linkGroup.get('source')?.disable({ emitEvent: false });
    }

    /** Subscribe to Name changes */
    linkGroup.get('target')?.valueChanges.pipe(takeUntil(this.componentDestroyed$), debounceTime(200)).subscribe(value => {
      if (value) {
        /** Handle error on every target value changes (user types something in target field).
         * Check for Cycle: If source = target.
         * Check for Non-allowed names: If target is a non-allowed name (defined in dataService).
         */
        this.checkForCycle(value, linkGroup.get('source')?.value, linkGroup, this.linkArray.value);
        this.checkForNonAllowedNames(value, linkGroup)
        if (!linkGroup.get('type')?.value) {
          this.addErrorMessage(ErrorType.EmptyType, 'Type is empty. Please select a type.')
        } else {
          this.removeErrorMessage(ErrorType.EmptyType)
        }

        this.changeDetector.markForCheck();
      }
    })


    /** Subscribe to Type changes.
     * If type = income or tax, disable source (category) field.
     */
    linkGroup.get('type')?.valueChanges.pipe(takeUntil(this.componentDestroyed$)).subscribe(value => {
      if (value == EntryType.Income || value == EntryType.Tax) {
        linkGroup.get('source')?.disable({ emitEvent: false }); // Disable source if type = income or tax
        linkGroup.get('source')?.setValue('', { emitEvent: false }); // Clear source field
        linkGroup.get('envelopeId')?.setValue(null, { emitEvent: false });
      } else {
        linkGroup.get('source')?.enable({ emitEvent: false });  // Enable source otherwise
      }
      if (value) {
        this.removeErrorMessage(ErrorType.EmptyType)
      }
    });


    /** Subscribe to changes in source (category) field. Default an untyped entry to Expense when a category is chosen. */
    linkGroup.get('source')?.valueChanges.pipe(takeUntil(this.componentDestroyed$)).subscribe(value => {
      const id = linkGroup.get('id')?.value;
      if (id) this.redirectedParents.delete(id);
      if (value) {
        if (!linkGroup.get('type')?.value) {
          linkGroup.get('type')?.setValue(EntryType.Expense, { emitEvent: false });
          this.removeErrorMessage(ErrorType.EmptyType);
        }
        this.checkForCycle(value, linkGroup.get('target')?.value, linkGroup, this.linkArray.value);
      }
    });
    // Track content edits only. Moving rows or rebuilding the form preserves edit times.
    const content = () => {
      const { type, target, value, source, isFixCost, envelopeId } = linkGroup.getRawValue();
      return JSON.stringify({ type, target, value, source, isFixCost, envelopeId });
    };
    let previousContent = content();
    linkGroup.valueChanges.pipe(takeUntil(this.componentDestroyed$)).subscribe(() => {
      const currentContent = content();
      if (currentContent !== previousContent) {
        previousContent = currentContent;
        linkGroup.get('lastEditedAt')?.setValue(Date.now(), { emitEvent: false });
      }
    });
    return linkGroup;
  }

  checkForNonAllowedNames(name: string, linkGroup: FormGroup) {
    const isNotAllowedName = this.dataService.nonAllowedNames.includes(name.trim())
    if (isNotAllowedName) {
      linkGroup.get('target')?.setErrors({ restrictedNodeName: true }, { emitEvent: false });
      this.uiService.showSnackBar(`'${name}' is a reserved name and cannot be used!`, 'Dismiss');
    }
  }


  /** Initialise/Populate the form with predefined data */
  populateInputFields(selectedMonthData: SingleMonthData, saved = true): void {
    /** clear the form and repopulate it with new data. */
    this.newEntries.clear();
    this.redirectedParents.clear();
    this.linkArray.clear({ emitEvent: false });
    
    const links = this.dataService.isDemo() ? this.demoLinks : selectedMonthData.rawInput;
    for (const id of this.selectedEntryIds) if (!links.some(entry => entry.id === id)) this.selectedEntryIds.delete(id);
    
    // Populate form without emitting valueChanges
    links.forEach(link => this.linkArray.push(this._createLinkGroup(link), { emitEvent: false }));

    // Check for cycles in the initial form state
    this.linkArray.controls.forEach((control) => {
      this.checkForCycle(control.get('source')?.value, control.get('target')?.value, control as FormGroup);
    })

    /** Apply the filter upon form reinitialised/repopulated with new data. */
    this.filterLinks(this.filterQuery)

    this.hasDuplicates = this._checkDuplicateName()

    if (saved) this.initialFormState = this.linkArray.getRawValue() as UserDefinedLink[];
  }


  /** Helper function to determine tax node in links */
  protected _hasTaxNode(data: UserDefinedLink[]): boolean {
    return data.some(item => item.type == EntryType.Tax)
  }

  //#endregion


  //#region Month Changes
  @ViewChild(MonthPickerComponent) private monthPicker?: MonthPickerComponent;
  private monthNavigation: Promise<void> = Promise.resolve();
  private monthRequest = 0;
  onMonthChanges(selectedMonth: DateChanges): Promise<void> {
    const request = ++this.monthRequest;
    const month = formatDateToYYYYMM(selectedMonth.currentMonth);
    const navigate = async () => {
      if (request !== this.monthRequest || this.destroyRef.destroyed) return;
      // The form belongs to dataMonth, even if the picker has already moved ahead.
      if (month !== this.dataMonth && this.hasChanges) {
        if (!this.linkForm.valid || this.hasDuplicates) {
          this.uiService.showSnackBar('Correct the current month before switching.');
          this.restoreSelectedMonth();
          return;
        }
        await this.processMonthBeforeMonthChanges(this.dataMonth, (this.web() ? this.linkArray.value : this.linkArray.getRawValue()) as UserDefinedLink[]);
        this.hasChanges = false;
      }
      if (request !== this.monthRequest || this.destroyRef.destroyed) return;
      await this.dataService.selectMonth(month);
      if (request === this.monthRequest) this.savedFormValues = this.linkArray.getRawValue() as UserDefinedLink[];
    };
    const result = this.monthNavigation.then(navigate);
    this.monthNavigation = result.catch(() => {});
    return result.catch(error => {
      if (request === this.monthRequest) this.restoreSelectedMonth();
      this.uiService.showSnackBar(`Could not switch month: ${error.message}`);
    });
  }

  private restoreSelectedMonth() {
    if (!this.dataMonth) return;
    this.dataService.selectedActiveDate = new Date(`${this.dataMonth}-01T00:00:00`);
    this.monthPicker?.selectedDate.set(this.dataService.selectedActiveDate);
  }

  /** This function is used to process the previous month (in compare to current month).
   * Triggered when user changes the month.
   * USE CASE: When user made some changes, and navigate to another month, we want to save changes and process it.
   * @param previousMonthValue The previous month value
   * @param previousFormValues The previous form values
   */
  async processMonthBeforeMonthChanges(previousMonthValue: string | undefined, previousFormValues: UserDefinedLink[]) {
    /** On first change the previousMonthValue can be undefined, in that case, do nothing. */
    if (!previousMonthValue) return;


    /** If process Input data, remember NOT to emit, because we only want to save it, if we emit,
     * the current month will be overridden from the data of previous month.
     */
    await this.dataService.saveMonthDraft(previousFormValues, previousMonthValue, { showSnackbarWhenDone: true, emitObservable: false});
  }
  //#endregion


  //#region Reactive update input
  /** Update Input, this function when triggered will send the input data to service to update the form state.
   * Only trigger this function to reactively update the form.
   * For example like summing the total children value to reflect on the parent node.
   * Else, we just submit the form on component destroy.
   * 
   * 
   * INLINE CALCULATOR feature is implemented here. This function will be triggered when user blur input field.
   */
  async updateInput(linkGroup?: AbstractControl) {
    
    
    // Used to early exit the function. If function is valid, use 'updatedFormData' below to access the form data.
    const formDataOld: UserDefinedLink[] = this.linkForm.value.links;


    /** Do not allow negative values on form */
    const negatives = formDataOld.filter(link => link.value < 0);
    if (negatives.length > 0) { 
      this.uiService.showSnackBar('Negative values are not allowed!', 'Dismiss')
      return;
    }
  
    // Early exit if there are no changes compared to the initial form state
    if (!this.hasEntryChanges(this.linkArray.getRawValue() as UserDefinedLink[])) {
      return; // No changes, don't proceed
    }


    /** Update the value on blur, get the sum string and calculate it.
     * After calculating, update the input value with the sum.
     * 
     * 
     * CASE: linkGroup is not defined, because it's from other input fields (not value field),
     * the sum will be default to 0. But that is not a problem, because then the value will 
     * be repopulated by the service anyway.
     */
    const amount: string | number = linkGroup?.get('value')?.value ?? '0';
    const sum = processStringAmountToNumber(amount === '' ? '0' : amount);

    if (sum == null) {
      this.uiService.showSnackBar('Invalid value!', 'Dismiss')
      linkGroup?.get('value')?.setErrors({ invalidValue: true }, { emitEvent: false });
      this.addErrorMessage(ErrorType.InvalidValue, 'One or more values are not valid numbers.');
      return;
    }

    
    const id: string | undefined = linkGroup?.get('id')?.value;
    if (id) {
      const historyValue = typeof amount === 'string' ? addImplicitPlusSigns(amount || '0') : amount;
      await this.logService.setLog(this.dataMonth, id, historyValue);
    }


    linkGroup?.patchValue({ value: sum, source: linkGroup.value.source ?? '' });

    /** Update form data after setting summed value. */
    const updatedFormData = formDataOld.map(item => 
      item.id === linkGroup?.value.id ? { ...linkGroup.value } : item
    );


    if (this.hasDuplicates) return;

    const valueFields = updatedFormData.map(item => item.value);
    /** check if values are valid. If they are not number, they are not valid.
     * Although they are originally type strings input, after summing up values, 
     * they should be parsed into numbers. If not, means they contain invalid characters.
     */
    if (valueFields.some(value => typeof value !== 'number' || isNaN(value))) {
      console.error('Error: One or more values are not valid numbers');
      this.linkForm.setErrors({ invalidValues: true });
      return;
      // Optionally, show an error to the user or handle it appropriately here
    }

    this.taxNodeExists = this._hasTaxNode(updatedFormData);
    
    if (!this.linkForm.valid || this.updateFromService) return; // Exit function here, don't process input if not valid.

    await this.dataService.saveMonthDraft(updatedFormData, this.dataMonth);
  }

  //#region Inline Calculator
  /** Restrict user 'amount' input. 
   * Only allow +, -, digits, and decimal points and whitespaces.
   * Do not allow alphabet and special characters.
   */
  validateKeyPress(event: KeyboardEvent): void {
    const allowedChars = /[0-9+\-.\s]/; // Allows digits, plus, minus, decimal points, and whitespace
    const key = event.key;
  
    if (!allowedChars.test(key)) {
      event.preventDefault(); // Block invalid characters
    }
  }

  validatePaste(event: ClipboardEvent): void {
    const clipboardData = event.clipboardData;
    const pastedText = clipboardData?.getData('text') || '';
  
    // Remove all characters except digits, +, -, ., and whitespace
    const sanitizedText = pastedText.replace(/[^0-9+\-.\s]/g, '');
  
    if (sanitizedText !== pastedText) {
      event.preventDefault();
      const inputField = event.target as HTMLInputElement;
      inputField.value = sanitizedText;
    }
  }
  //#endregion

  checkTaxNodeExists() {
    this.taxNodeExists = this._hasTaxNode(this.linkForm.value.links);
  }
  //#endregion


  //#region Copy & Paste Links
  protected async copyLinks(
    rows = this.linkArray.controls.filter(control => this.selectedEntryIds.has(control.get('id')?.value)),
  ): Promise<void> {
    if (!rows.length || this.bulkBusy()) return;
    await this.writeEntriesToClipboard(rows, this.dataMonth, 'copy');
  }

  private async writeEntriesToClipboard(rows: FormGroup[], month: string, action: 'copy' | 'cut'): Promise<boolean> {
    const entries = rows.map(control => control.getRawValue() as UserDefinedLink);
    if (rows.some(control => control.invalid) || this.dataService.checkDuplicateNames(entries)) {
      this.uiService.showSnackBar(`Fix invalid entries before you ${action} them.`);
      return false;
    }

    const envelopeIds = new Set(entries.map(entry => entry.envelopeId));
    const envelopes = (this.singleMonthData()?.envelopes ?? []).filter(envelope => envelopeIds.has(envelope.id));
    const text = exportMonth(entries, this.categoryService.categories(), envelopes, month);
    let savedInTab = false;
    try {
      this.dataService.storeCopiedLinks(entries);
      this.dataService.storeCopiedEnvelopes(envelopes, month);
      savedInTab = true;
    } catch {
      // The system clipboard is still available if session storage is full.
    }

    const desktop = window.electronAPI;
    try {
      if (desktop?.writeMonthClipboard) await desktop.writeMonthClipboard(text);
      else await navigator.clipboard.writeText(text);
    } catch {
      if (!this.clipboard.copy(text)) {
        if (action === 'copy') {
          this.uiService.showSnackBar(savedInTab ? 'Entries copied for this tab only.' : 'Could not copy entries.');
        }
        return false;
      }
    }
    if (action === 'copy') {
      this.uiService.showSnackBar(`${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} copied.`);
    }
    return true;
  }

  protected get cutDisabled(): boolean {
    return this.bulkBusy() || this.dataService.isDemo();
  }

  protected async cutLinks(row?: FormGroup): Promise<void> {
    if (this.cutDisabled) return;
    const ids = row ? new Set([row.get('id')?.value]) : new Set(this.selectedEntryIds);
    const month = this.dataMonth;
    const request = this.monthRequest;
    if (!ids.size || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;

    this.bulkBusy.set(true);
    try {
      await this.monthNavigation;
      if (this.destroyRef.destroyed || request !== this.monthRequest || month !== this.dataMonth) return;
      if (!await this.flushPendingEdits()) return;
      if (!this.linkForm.valid) {
        this.uiService.showSnackBar('Fix invalid entries before you cut them.');
        return;
      }
      const rows = this.linkArray.controls.filter(control => ids.has(control.get('id')?.value));
      if (rows.length !== ids.size) return;
      if (!await this.writeEntriesToClipboard(rows, month, 'cut')) {
        this.uiService.showSnackBar('Could not cut entries to the clipboard.');
        return;
      }
      if (this.destroyRef.destroyed || request !== this.monthRequest || this.hasChanges || this.linkForm.dirty) {
        this.uiService.showSnackBar('Cut cancelled because the editor changed. The entries were copied.');
        return;
      }
      const { undo } = await this.dataService.importMonth(month, { entries: [], categories: [] }, ids);
      if (month === this.dataMonth) this.finishEditing();
      this.uiService.showUndoSnackBar(`${ids.size} ${ids.size === 1 ? 'entry' : 'entries'} cut.`, async () => {
        try {
          const restored = await undo();
          this.uiService.showSnackBar(restored ? 'Cut undone.' : 'Could not undo cut because the month changed or an edit could not be saved.');
        } catch {
          this.uiService.showSnackBar('Could not undo cut.');
        }
      });
    } catch {
      this.uiService.showSnackBar('Could not cut the entries. Try again.');
    } finally {
      this.bulkBusy.set(false);
    }
  }

  async pasteLinks(dialogTemplate: TemplateRef<unknown>, replaceSelected = false): Promise<void> {
    if (this.bulkBusy()) return;
    const replacedIds = new Set(replaceSelected ? this.selectedEntryIds : []);
    const month = this.dataMonth;
    const request = this.monthRequest;
    const desktop = window.electronAPI;
    let transfer: MonthTransfer;
    try {
      const text = desktop?.readMonthClipboard ? await desktop.readMonthClipboard() : await navigator.clipboard.readText();
      transfer = readMonth(text);
    } catch {
      if (!this.destroyRef.destroyed && request === this.monthRequest && month === this.dataMonth) {
        if (this.lastMonthCopiedInTab?.length) {
          await this.pasteMonthFromTab(month, replacedIds);
        } else {
          this.dialog.open(dialogTemplate, { data: { month, replacedIds }, autoFocus: 'textarea' });
        }
      }
      return;
    }
    if (request === this.monthRequest) await this.applyMonthTransfer(transfer, month, replacedIds);
  }

  protected async pasteAndClose(
    { month, replacedIds }: { month: string; replacedIds: ReadonlySet<string> },
    dialog: { close(): void },
    text?: string,
  ): Promise<void> {
    const saved = text === undefined
      ? await this.pasteMonthFromTab(month, replacedIds)
      : await this.pasteMonthText(text, month, replacedIds);
    if (saved) dialog.close();
  }

  private async pasteMonthText(text: string, month: string, replacedIds: ReadonlySet<string>): Promise<boolean> {
    let transfer: MonthTransfer;
    try {
      transfer = readMonth(text);
    } catch {
      this.uiService.showSnackBar('Copy entries from Easy Sankey first.');
      return false;
    }
    return this.applyMonthTransfer(transfer, month, replacedIds);
  }

  protected get lastMonthCopiedInTab(): UserDefinedLink[] | null {
    return this.dataService.retrieveCopiedLinks();
  }

  protected async pasteMonthFromTab(month: string, replacedIds: ReadonlySet<string>): Promise<boolean> {
    const entries = this.lastMonthCopiedInTab;
    if (!entries?.length) return false;
    return this.applyMonthTransfer({
      entries,
      categories: [],
      envelopes: this.dataService.retrieveCopiedEnvelopes(),
      sourceMonth: this.dataService.retrieveCopiedSourceMonth(),
    }, month, replacedIds);
  }

  private async applyMonthTransfer(transfer: MonthTransfer, month: string, replacedIds: ReadonlySet<string>): Promise<boolean> {
    if (this.destroyRef.destroyed || month !== this.dataMonth || !month || this.bulkBusy()) return false;
    this.bulkBusy.set(true);
    try {
      await this.monthNavigation;
      if (this.destroyRef.destroyed || month !== this.dataMonth || !await this.flushPendingEdits()) return false;
      const destinationEntries = (this.linkArray.getRawValue() as UserDefinedLink[])
        .filter(entry => !replacedIds.size || replacedIds.has(entry.id));
      const destinationByName = new Map(destinationEntries.map(entry => [entry.target, entry]));
      const identical = transfer.entries.length === destinationEntries.length
        && new Set(transfer.entries.map(entry => entry.target)).size === transfer.entries.length
        && transfer.entries.every(entry => {
          const current = destinationByName.get(entry.target);
          return current && current.type === entry.type && current.value === entry.value
            && (current.source || '') === (entry.source || '')
            && !!current.isFixCost === !!entry.isFixCost
            && (current.envelopeId || null) === (entry.envelopeId || null);
        });

      if (replacedIds.size && identical) {
        this.uiService.showSnackBar('These entries are already identical.');
        return false;
      }

      let combinedId: string | undefined;
      const result = await this.dataService.importMonth(month, transfer, replacedIds, async (entries, hasExisting) => {
        if (this.destroyRef.destroyed || month !== this.dataMonth) return;
        const resolution = await this.chooseDuplicate(entries, { categories: transfer.categories, hasExisting, pasted: true });
        if (!resolution || month !== this.dataMonth) return;
        if (resolution.combine) combinedId = resolution.entry.id;
        return resolution.entry;
      });
      if (result.status === 'unchanged') {
        this.uiService.showSnackBar('These entries already exist');
        return true;
      }
      if (result.status === 'cancelled') return false;
      if (!this.destroyRef.destroyed && month === this.dataMonth) {
        this.selectedEntryIds.clear();
        if (combinedId) this.revealEntry(combinedId);
      }
      this.uiService.showUndoSnackBar(`Entries pasted into ${month}.`, async () => {
        try {
          const restored = await result.undo();
          this.uiService.showSnackBar(restored ? 'Paste undone.' : 'Could not undo paste because the month changed or an edit could not be saved.');
        } catch {
          this.uiService.showSnackBar('Could not undo paste.');
        }
      });
      return true;
    } catch (error) {
      const message = error instanceof Error && error.message.startsWith('The copied entries')
        ? error.message : 'Could not paste the copied entries.';
      this.uiService.showSnackBar(message);
      return false;
    } finally {
      this.bulkBusy.set(false);
    }
  }

  async pasteFixCosts() {
    if (this.bulkBusy()) return;
    this.bulkBusy.set(true);
    try {
      if (await this.dataService.applyMonthlyRecurring(this.dataMonth)) {
        this.isFixCostsExpanded = true;
      }
    } catch (error) {
      this.uiService.showSnackBar(error instanceof Error ? error.message : 'Could not apply recurring amounts', 'Dismiss');
    } finally {
      this.bulkBusy.set(false);
    }
  }
  //#endregion




  /********** Error Handling **********/

  private addErrorMessage(type: string, message: string) {
    if (!this.errorMessages.some(error => error.message === message)) {
      this.errorMessages.push({ type, message });
    }
  }

  private removeErrorMessage(type: string) {
    this.errorMessages = this.errorMessages.filter(error => error.type !== type);
  }


  //#region Cycle Detection
  private buildAdjacencyList(links: UserDefinedLink[]): Map<string, string[]> {
    const adjacencyList = new Map<string, string[]>();
  
    links.forEach(link => {
      if (link.source && link.target) {
        if (!adjacencyList.has(link.source)) {
          adjacencyList.set(link.source, []);
        }
        adjacencyList.get(link.source)?.push(link.target);
      }
    });
  
    return adjacencyList;
  }
  
  // Step 2: Find all descendants of a node using DFS
  private findDescendants(node: string, links: UserDefinedLink[]): Set<string> {
    const descendants = new Set<string>();
    const stack = [node];  // Use a stack for DFS

    const adjacencyList = this.buildAdjacencyList(links);
  
    while (stack.length > 0) {
      const currentNode = stack.pop();
      const children = adjacencyList.get(currentNode || '') || [];
  
      children.forEach(child => {
        if (!descendants.has(child)) {
          descendants.add(child);
          stack.push(child);  // Keep searching for deeper descendants
        }
      });
    }
  
    return descendants;
  }
  
  /**
   * Checks for cycles in the links based on source and target.
   * A cycle occurs when:
   *   - source equals target, or
   *   - source is found among the descendants of target.
   * 
   * @param source Source node
   * @param target Target node (optional)
   * @param linkGroup FormGroup with source and target fields (optional)
   * @param links Array of links to search for descendants (optional)
  */
  private checkForCycle(source: string, target: string | null | undefined, linkGroup?: FormGroup, links?: UserDefinedLink[]): void {
    this.dataService.hasDataCycle.set(false); // Reset cycle flag
      
    // Exit if either source or target is missing
    if (!source || !target) return;

    // Check for direct cycle (source == target)
    if (source.toLowerCase() === target.toLowerCase()) {
      this.setCycleError(true, linkGroup);
      console.log('Cycle detected: source equals target');
      return;
    }

    // Exit if no links provided for descendant check
    if (!links) return;

    // Check if source is a descendant of target
    // const descendants = this.findDescendants(target, links);

    // console.log('Descendants:', descendants);
    // const hasCycle = descendants.has(source);
    // if (hasCycle) {
    //   this.setCycleError(hasCycle, linkGroup);
    // } else {
    //   this.setCycleError(null, linkGroup)
    // }
    // console.log(hasCycle ? 'Cycle detected: source is a descendant' : 'No cycle detected');
  } 

  /**
   * Sets the cycle error state on source and target fields.
   * @param linkGroup FormGroup containing source and target fields
   * @param hasCycle Boolean indicating if a cycle was detected
   */
  private setCycleError(hasCycle: boolean | null, linkGroup?: FormGroup): void {
    this.dataService.hasDataCycle.set(hasCycle || false);
    
    if (linkGroup) {
      const cycleError = hasCycle ? { cycle: true } : null;
      linkGroup.get('source')?.setErrors(cycleError, { emitEvent: false });
      linkGroup.get('target')?.setErrors(cycleError, { emitEvent: false });
    }
  }

  //#endregion


  //#region Check Duplicates
  private _checkDuplicateName(): boolean {
    const rowsByName = new Map<string, FormGroup[]>();
    for (const row of this.linkArray.controls) {
      const name = this.normalizedEntryName(row);
      const rows = rowsByName.get(name) ?? [];
      rows.push(row);
      rowsByName.set(name, rows);
    }

    this.duplicateRows = new Map([...rowsByName].filter(([name, rows]) => name && rows.length > 1));
    this.removeErrorMessage(ErrorType.EmptyName);
    this.removeErrorMessage(ErrorType.DuplicatedName);
    if (rowsByName.has('')) this.addErrorMessage(ErrorType.EmptyName, 'Empty names are not allowed.');
    if (this.duplicateRows.size) {
      const names = [...this.duplicateRows.keys()].join('", "');
      this.addErrorMessage(ErrorType.DuplicatedName, `Resolve duplicate names: "${names}".`);
    }
    return this.duplicateRows.size > 0;
  }

  private normalizedEntryName(row: FormGroup): string {
    return normalizeEntryName(row.get('target')?.value ?? '');
  }

  protected isDuplicateEntry(row: FormGroup): boolean {
    return this.duplicateRows.has(this.normalizedEntryName(row));
  }

  protected async resolveDuplicate(row: FormGroup): Promise<void> {
    const name = this.normalizedEntryName(row);
    const rows = this.duplicateRows.get(name);
    if (!rows?.includes(row) || this.bulkBusy()) return;

    const previousEntries = this.initialFormState ?? [];
    const previousById = new Map(previousEntries.map(entry => [entry.id, entry]));
    const existing = rows.find(candidate =>
      normalizeEntryName(previousById.get(candidate.get('id')?.value)?.target ?? '') === name
    ) ?? rows.find(candidate => previousById.has(candidate.get('id')?.value))
      ?? rows[0];
    const ordered = [existing, ...rows.filter(candidate => candidate !== existing)];
    const entries = ordered.map(control => control.getRawValue() as UserDefinedLink);
    const snapshot = JSON.stringify(this.linkArray.getRawValue());
    const month = this.dataMonth;
    const resolution = await this.chooseDuplicate(entries);
    if (!resolution) return;
    const currentRows = this.duplicateRows.get(name);
    if (month !== this.dataMonth || currentRows?.length !== rows.length
      || rows.some(candidate => !currentRows.includes(candidate))
      || snapshot !== JSON.stringify(this.linkArray.getRawValue())) {
      this.uiService.showSnackBar('The duplicate entries changed. Open Resolve again.');
      return;
    }

    const { entry, combine, index } = resolution;
    const kept = ordered[index];
    const currentEntries = this.linkArray.getRawValue() as UserDefinedLink[];
    const resolved = resolveDraftDuplicates(currentEntries, previousEntries, entry, this.redirectedParents,
      source => !!this.categoryService.get(source));
    if (!resolved) {
      this.uiService.showSnackBar('This choice would create a cycle in expenses. Choose another entry.');
      return;
    }

    const sourceControl = kept.get('source');
    if (isCashOutflow(entry.type) || !entry.type) sourceControl?.enable({ emitEvent: false });
    else sourceControl?.disable({ emitEvent: false });
    kept.patchValue({ type: entry.type, value: entry.value, lastEditedAt: entry.lastEditedAt }, { emitEvent: false });
    this.redirectedParents = resolved.parentReferences;
    for (const control of this.linkArray.controls) {
      const candidate = resolved.entries.get(control.get('id')?.value);
      if (!candidate) continue;
      const field = control.get('source');
      if (field && field.value !== candidate.source) field.setValue(candidate.source, { emitEvent: false });
      for (const key of ['target', 'source']) {
        const input = control.get(key);
        if (input?.hasError('cycle')) input.updateValueAndValidity({ emitEvent: false });
      }
    }
    this.dataService.hasDataCycle.set(false);
    for (const control of ordered) {
      if (control === kept) continue;
      this.newEntries.delete(control);
      this.selectedEntryIds.delete(control.get('id')?.value);
      this.linkArray.removeAt(this.linkArray.controls.indexOf(control), { emitEvent: false });
    }
    this.filterLinks(this.filterQuery);
    this.taxNodeExists = this._hasTaxNode(this.linkArray.value);
    this.updateSavedFormValuesOnFormChanges();
    this.changeDetector.markForCheck();
    if (!this.hasDuplicates && this.linkForm.valid) await this.flushPendingEdits();
    if (combine && !this.destroyRef.destroyed && month === this.dataMonth) {
      this.revealEntry(entry.id);
    }
  }

  private async chooseDuplicate(
    entries: UserDefinedLink[],
    { categories = [], hasExisting = true, pasted = false }:
      { categories?: ExpenseCategoryDetails[]; hasExisting?: boolean; pasted?: boolean } = {},
  ) {
    const template = this.duplicateDialog();
    if (!template) return;
    const categoryLabels = new Map(categories.map(category => [category.value, category.label]));
    const parentNames = new Map(this.linkArray.controls.map(control =>
      [this.normalizedEntryName(control), control.get('target')?.value as string]));
    const options = entries.map(entry => {
      const blank = String(entry.value ?? '').trim() === '';
      const amount = blank ? null : processStringAmountToNumber(entry.value);
      const source = isCashOutflow(entry.type) ? entry.source || '' : '';
      const categoryLabel = this.categoryService.get(source)?.label ?? categoryLabels.get(source);
      const parentName = pasted ? source : parentNames.get(normalizeEntryName(source)) ?? source;
      const sourceLabel = categoryLabel ?? (parentName || 'None');
      const sourceKey = categoryLabel !== undefined ? `category:${source}` : normalizeEntryName(parentName);
      return { entry, amount, sourceKey, sourceLabel, nameOnly: !entry.type && (blank || amount === 0) };
    });
    const base = options[0];
    const columns = {
      name: options.some(({ entry }) => entry.target !== base.entry.target),
      type: options.some(({ entry }) => entry.type !== base.entry.type),
      amount: options.some(option => (option.amount ?? option.entry.value) !== (base.amount ?? base.entry.value)),
      source: options.some(option => option.sourceKey !== base.sourceKey),
      budget: options.some(({ entry }) => (entry.envelopeId ?? '') !== (base.entry.envelopeId ?? '')),
      recurring: options.some(({ entry }) => !!entry.isFixCost !== !!base.entry.isFixCost),
    };
    const sharedCore = !columns.name && !columns.amount && !columns.type && !columns.source;
    const identical = sharedCore && !columns.budget && !columns.recurring;
    const filled = options.filter(option => !option.nameOnly);
    const type = filled[0]?.entry.type;
    const canCombine = (filled.length <= 1 || type === EntryType.Expense || type === EntryType.Income)
      && filled.every(({ entry, amount }) =>
        !!entry.type && entry.type === type && amount !== null && Number.isFinite(amount) && amount >= 0);
    const sum = canCombine
      ? Number(options.reduce((total, { amount }) => add(total, bignumber(amount ?? 0)), bignumber(0)).toString())
      : NaN;
    const total = Number.isFinite(sum) ? sum : null;
    const currency = this.currencyService.getSelectedCurrency();
    const currencyDigits = getNumberOfCurrencyDigits(currency);
    const precision = [total, ...options.map(option => option.amount)].reduce<number>((max, amount) => {
      if (amount === null) return max;
      const [digits, exponent = '0'] = String(amount).split('e');
      return Math.max(max, (digits.split('.')[1]?.length ?? 0) - Number(exponent));
    }, currencyDigits);
    const choice = await firstValueFrom(this.dialog.open<unknown, unknown, number | 'combine'>(template, {
      width: identical ? undefined : '48rem',
      maxWidth: '95vw',
      data: {
        options, base, columns, total, hasExisting, pasted, sharedCore, identical,
        digits: precision > currencyDigits ? `1.${currencyDigits}-${precision}` : undefined,
        currency,
      },
      autoFocus: identical ? '[data-keep-copy]' : '[data-cancel-resolution]',
    }).afterClosed());
    if (choice == null || this.destroyRef.destroyed) return;
    const combine = choice === 'combine';
    const index = combine ? 0 : choice;
    const kept = options[index];
    if (!kept || (combine && total === null)) return;
    const entry = { ...kept.entry, value: (combine ? total : kept.amount) ?? kept.entry.value };
    if (combine) {
      entry.type = type ?? entry.type;
      entry.lastEditedAt = Date.now();
    }
    return { entry, combine, index };
  }

  //#endregion

  // checkForInvalidRows(): boolean {
  //   console.log('checking for invalid rows...')
  //   let hasInvalidRows = false;
  //   this.hasInValidRows = false;
  //   this.linkArray.controls.forEach((control, index) => {
  //     if (!control.valid) {
  //       this.uiService.showSnackBar(`Invalid input at row ${index + 1}`, 'Dismiss', 5000);
  //       hasInvalidRows = true;
  //       this.hasInValidRows = true;
  //       console.log('Invalid input at row ', index + 1);
  //     }
  //   });
  //   return hasInvalidRows;
  // }

  //#region Link Controls

  /********** Filter/Add/Remove Links **********/

  protected async setEntryView(view: EntryView): Promise<void> {
    if (this.entryView === view) return;
    this.entryView = view;
    await this.preferences.write('entryView', view);
  }

  protected async sortEntriesByRecentlyEdited(): Promise<void> {
    const editTime = (row: FormGroup): number => {
      const timestamp = row.get('lastEditedAt')?.value;
      return typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : 0;
    };
    // Stable sort keeps ties and undated entries in their existing manual order.
    const controls = [...this.linkArray.controls].sort((a, b) => editTime(b) - editTime(a));
    this.linkArray.clear({ emitEvent: false });
    this.linkArray.push(controls, { emitEvent: false });
    await this.saveEntryOrder();
    this.uiService.showSnackBar('Entries arranged by most recently edited.');
    void this.announcer.announce('Entries sorted by most recently edited. You can continue reordering them.');
  }

  protected toggleGroup(id: string): void {
    const collapsed = this.collapsedGroups;
    if (!collapsed.delete(id)) collapsed.add(id);
  }

  protected async saveEntryOrder(): Promise<void> {
    this.updateSavedFormValuesOnFormChanges();
    if (!this.linkForm.valid || this.hasDuplicates) return;
    // Persist without rebuilding the editor, preserving focus and draft row state.
    if (!this.hasChanges) return;
    const month = this.dataMonth;
    const entries = this.savedFormValues;
    const saved = await this.dataService.saveMonthDraft(this.web() ? this.linkArray.value : entries, this.dataMonth, { emitObservable: false });
    if (saved && month === this.dataMonth) {
      this.initialFormState = entries;
      this.redirectedParents.clear();
      this.updateSavedFormValuesOnFormChanges();
      if (!this.hasChanges) this.entrySaveStatus.set('Saved');
    }
  }

  protected visibleEntries(isFixCost?: boolean): FormGroup[] {
    return this.linkArray.controls.filter(row =>
      this.filteredLinkIds.has(row.get('id')?.value)
      && (isFixCost === undefined || Boolean(row.get('isFixCost')?.value) === isFixCost)
    );
  }

  protected get draftEntries(): FormGroup[] {
    return this.visibleEntries().filter(row => this.newEntries.has(row));
  }

  protected get entryGroups(): EntryGroup[] {
    const byBudget = this.entryView === 'budget';
    const definitions = byBudget
      ? (this.singleMonthData()?.envelopes ?? []).map(budget => ({ id: budget.id, label: budget.name }))
      : this.categoryService.categories().map(category => ({ id: category.value, label: category.label, category }));
    const groups = new Map<string, EntryGroup>(
      definitions.map(group => [group.id, { ...group, rows: [] }]),
    );
    const unassigned: EntryGroup = { id: '', label: byBudget ? 'No budget' : 'Uncategorized', rows: [] };

    for (const row of this.visibleEntries()) {
      if (this.newEntries.has(row)) continue;
      let id = '';
      if (isCashOutflow(row.get('type')?.value)) {
        id = byBudget
          ? row.get('envelopeId')?.value ?? ''
          : this.categoryService.get(row.get('source')?.value)?.value ?? '';
      }
      (groups.get(id) ?? unassigned).rows.push(row);
    }

    return [...groups.values(), unassigned].filter(group => group.rows.length > 0);
  }

  addLink(initialType: EntryType | '' = '', group?: EntryGroup): FormGroup {
    this.linkForm.markAsUntouched();
    const row = this._createLinkGroup(undefined, group?.id ? EntryType.Expense : initialType);
    if (group) {
      row.patchValue({
        source: group.category?.value ?? '',
        envelopeId: this.entryView === 'budget' ? group.id || null : null,
      }, { emitEvent: false });
    } else {
      this.newEntries.add(row);
    }
    const index = this.groupedEntries && !group ? this.linkArray.length : 0;
    this.enteringEntries.add(row);
    this.linkArray.insert(index, row, { emitEvent: false });
    this.filterLinks('');
    this.isVariableCostsExpanded = true;
    this.updateSavedFormValuesOnFormChanges();

    const id = row.get('id')?.value;
    afterNextRender(() => requestAnimationFrame(() => {
      if (this.destroyRef.destroyed) return;
      const name = this.entryNames.find(field => field.nativeElement.dataset['entryId'] === id)?.nativeElement;
      if (!name) return;

      // The row clips the name field during its entrance animation.
      const editorRow = name.closest<HTMLElement>('.entry-editor-row');
      const viewport = editorRow?.closest<HTMLElement>('.entry-sections-scroll');
      if (editorRow && viewport) {
        const header = editorRow.closest('section')?.querySelector<HTMLElement>(':scope > .entry-sticky-header');
        const headerClearance = header ? header.offsetHeight + parseFloat(getComputedStyle(header).marginBottom) : 0;
        const rowBounds = editorRow.getBoundingClientRect();
        const viewportBounds = viewport.getBoundingClientRect();
        const topOffset = rowBounds.top - viewportBounds.top - headerClearance;
        const bottomOffset = Math.max(rowBounds.bottom, name.getBoundingClientRect().bottom) - viewportBounds.bottom;
        if (topOffset < 0 || bottomOffset > 0) {
          viewport.scrollBy({ top: topOffset < 0 ? topOffset : Math.min(topOffset, bottomOffset), behavior: 'instant' });
        }
      }
      name.focus({ preventScroll: true });
    }), { injector: this.injector });
    return row;
  }

  protected finishEntryEntrance(row: FormGroup, event: AnimationEvent): void {
    if (event.target === event.currentTarget && event.animationName === 'entry-editor-open') {
      this.enteringEntries.delete(row);
    }
  }

  private animateEntryRemoval(name: HTMLInputElement | undefined): Animation | undefined {
    const entry = name?.closest<HTMLElement>('.entry-editor-row');
    if (!entry) return;

    const { height, paddingTop, marginBottom } = getComputedStyle(entry);
    const collapsed = { height: '0px', paddingTop: '0px', marginBottom: '0px', opacity: 0, overflow: 'clip' };
    const expanded = { height, paddingTop, marginBottom, opacity: 1, overflow: 'clip' };
    return entry.animate([expanded, collapsed], {
      duration: 120,
      easing: 'ease-out',
      fill: 'forwards',
    });
  }

  protected async dropEntries(event: CdkDragDrop<FormGroup[]>): Promise<void> {
    if (event.isPointerOverContainer) {
      const saving = this.reorderEntries(event.container.data, event.previousIndex, event.currentIndex);
      // Render the new order in the same frame that CDK removes the preview.
      this.changeDetector.detectChanges();
      await saving;
    }
  }

  protected async moveEntryWithKeyboard(event: Event, rows: FormGroup[], from: number, to: number): Promise<void> {
    event.preventDefault();
    const handle = event.currentTarget as HTMLButtonElement;
    if ((await this.reorderEntries(rows, from, to))) {
      afterNextRender(() => handle.focus(), { injector: this.injector });
    }
  }

  private async reorderEntries(rows: FormGroup[], from: number, to: number): Promise<boolean> {
    if (from === to || from < 0 || from >= rows.length || to < 0 || to >= rows.length) return false;
    const controls = [...this.linkArray.controls];
    const slots = rows.map(row => controls.indexOf(row));
    if (slots.includes(-1)) return false;

    // Keep the positions of rows outside this section or filtered out by search.
    const reordered = [...rows];
    moveItemInArray(reordered, from, to);
    slots.forEach((slot, index) => controls[slot] = reordered[index]);
    this.linkArray.clear({ emitEvent: false });
    this.linkArray.push(controls, { emitEvent: false });
    const name = reordered[to].get('target')?.value || 'New entry';
    await this.saveEntryOrder();
    void this.announcer.announce(`${name} moved to position ${to + 1} of ${rows.length}.`);
    return true;
  }

  protected async removeEntry(row: FormGroup): Promise<void> {
    const confirmed = await firstValueFrom(this.uiService.openConfirmDialog({
      title: 'Delete entry?',
      message: 'Are you sure you want to delete this entry? This cannot be undone.',
      cancelLabel: 'Cancel',
      confirmLabel: 'Delete',
      confirmColor: 'warn',
    }, '28rem', 'auto'));
    if (confirmed !== true) return;
    await this.removeLink(this.linkArray.controls.indexOf(row));
  }

  // Remove an input row
  async removeLink(index: number): Promise<void> {
    if (index < 0) return;
    const row = this.linkArray.at(index);
    if (!row || this.removingEntries.has(row)) return;
    const name = this.entryNames.find(field => field.nativeElement.dataset['entryId'] === row.get('id')?.value)?.nativeElement;
    const animation = this.animateEntryRemoval(name);
    if (animation) {
      this.removingEntries.add(row);
      try {
        await animation.finished;
      } catch {
        return;
      } finally {
        this.removingEntries.delete(row);
      }
      index = this.linkArray.controls.indexOf(row);
      if (index < 0 || this.destroyRef.destroyed) {
        animation.cancel();
        return;
      }
      afterNextRender(() => animation.cancel(), { injector: this.injector });
    }
    const link: UserDefinedLink = row.value;
    this.newEntries.delete(row);
    this.filteredLinkIds.delete(link.id);
    this.linkArray.removeAt(index, { emitEvent: false });
    this.updateSavedFormValuesOnFormChanges()
    if (this.linkForm.valid && !this.hasDuplicates) (await this.dataService.saveMonthDraft(this.linkForm.value.links, this.dataMonth));
  }
  
  //#endregion


  //#region Getters
  // Getter to easily access the FormArray
  get linkArray(): FormArray<FormGroup> {
    return this.linkForm.get('links') as FormArray<FormGroup>;
  }

  get fixCosts(): UserDefinedLink[] {
    return this.linkArray.value.filter((link: UserDefinedLink) => link.isFixCost);
  }
  
  private revealEntry(id: string): void {
    const row = this.linkArray.controls.find(control => control.get('id')?.value === id);
    if (!row) {
      this.uiService.showSnackBar('Entry no longer available');
      return;
    }

    this.filterLinks('');
    if (this.groupedEntries) {
      const group = this.entryGroups.find(item => item.rows.includes(row));
      if (group) this.collapsedGroups.delete(group.id);
    } else if (row.get('isFixCost')?.value) {
      this.isFixCostsExpanded = true;
    } else {
      this.isVariableCostsExpanded = true;
    }

    // Render the sections at full height before calculating the initial scroll position.
    this.revealingInitialEntry.set(true);
    this.revealedEntry.set({ id, month: this.dataMonth });
    this.changeDetector.markForCheck();
    afterNextRender(() => {
      this.revealingInitialEntry.set(false);
      // Wait for row layout, including the swipe wrapper on mobile, before scrolling.
      requestAnimationFrame(() => {
        if (this.destroyRef.destroyed || this.revealedEntry()?.id !== id || this.revealedEntry()?.month !== this.dataMonth) return;

        const input = this.entryNames.find(ref => ref.nativeElement.dataset['entryId'] === id)?.nativeElement;
        const editorRow = input?.closest<HTMLElement>('.entry-editor-row');
        editorRow?.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
        editorRow?.focus({ preventScroll: true });
      });
    }, { injector: this.injector });
  }

  focusSearch(): void {
    this.clearEntryNameSuggestions();
    this.searchInput()?.nativeElement.focus();
  }

  protected clearSearch(event: Event, input: HTMLInputElement): void {
    event.preventDefault();
    event.stopPropagation();
    input.value = '';
    this.filterLinks('');
  }

  /** For the search function */
  filterLinks(query: string): void {
    this.isSearching = Boolean(query?.trim());
    this.filterQuery = this.isSearching ? query : '';
    const searchTerm = this.filterQuery.toLowerCase();

    this.filteredLinkIds.clear();
    for (const row of this.linkArray.controls) {
      const target = row.get('target')?.value?.toLowerCase() ?? '';
      const source = row.get('source')?.value;
      const category = source ? this.categoryService.get(source)?.label.toLowerCase() : undefined;
      if (target.includes(searchTerm) || category?.includes(searchTerm)) {
        this.filteredLinkIds.add(row.get('id')?.value || '');
      }
    }
  }
  //#endregion

  // Submit form and emit the data (to parent component or a service)
  async onSubmit() {
    if (!this.linkForm.valid || this.hasDuplicates || !/^\d{4}-(0[1-9]|1[0-2])$/.test(this.dataMonth)) return;

    const formData: UserDefinedLink[] = this.linkForm.value.links;
    return this.dataService.saveMonthDraft(formData, this.dataMonth);
  }

  protected suggestEntryNames(input: HTMLInputElement, event: Event): void {
    if (event instanceof InputEvent && event.isComposing) return;
    const prefix = input.value.trim();
    this.entryNameQuery.next(this.dataMonth && !this.dataService.isDemo() && Array.from(prefix).length >= 2
      ? { input, month: this.dataMonth, prefix }
      : null);
  }

  protected clearEntryNameSuggestions(): void {
    this.entryNameQuery.next(null);
  }

  protected isEntryNameSuggestionDisabled(row: FormGroup, type: EntryType): boolean {
    return type === EntryType.Tax && this.taxNodeExists && row.get('type')?.value !== EntryType.Tax;
  }

  private firstEntryNameSuggestion(input: HTMLInputElement, row: FormGroup) {
    const matches = this.entryNameMatches();
    if (matches?.input !== input || matches.month !== this.dataMonth) return;
    return matches.suggestions.find(suggestion => !this.isEntryNameSuggestionDisabled(row, suggestion.type));
  }

  protected entryNameCompletion(input: HTMLInputElement, row: FormGroup): string {
    const name = this.firstEntryNameSuggestion(input, row)?.name;
    const typed = input.value;
    return typed && name?.toLowerCase().startsWith(typed.toLowerCase()) ? name.slice(typed.length) : '';
  }

  protected acceptFirstEntryNameSuggestion(event: Event, input: HTMLInputElement, row: FormGroup, trigger: MatAutocompleteTrigger): void {
    // Material can close the panel on Tab before this handler runs.
    const first = this.firstEntryNameSuggestion(input, row);
    if (!first) return;

    event.preventDefault();
    row.get('target')?.setValue(first.name);
    this.applyEntryNameSuggestion(row, first.name);
    trigger.closePanel();
  }

  protected applyEntryNameSuggestion(row: FormGroup, name: string): void {
    const suggestion = this.entryNameMatches()?.suggestions.find(item => item.name === name);
    const type = row.get('type');
    if (suggestion && type && type.value !== suggestion.type) {
      type.setValue(suggestion.type);
      this.checkTaxNodeExists();
    }
    this.clearEntryNameSuggestions();
  }

  protected dismissEntryNameSuggestions(event: Event, trigger: MatAutocompleteTrigger): void {
    this.clearEntryNameSuggestions();
    if (trigger.panelOpen) {
      event.stopPropagation();
      trigger.closePanel();
    }
  }


  navigateToFixCosts() {
    this.dataService.setNavigateFixCostState(true)
    this.router.navigate([RoutePath.FixCostsPage]);
    this.dataService.setNavigateFixCostState(false)
  }

  toggleRowLog(rowId: string): void {
    if (this.activeRowId === rowId) {
      // Toggle log visibility if the same row is clicked
      this.isLogShown = !this.isLogShown;
      if (!this.isLogShown) {
        this.activeRowId = ''; // Reset active row when hiding logs
      }
    } else {
      // Show logs for the new row
      this.activeRowId = rowId;
      this.isLogShown = true;
    }
  }

  
  async flushPendingEdits():Promise<boolean> {
    if(!this.hasChanges && !this.linkForm.dirty)return true;
    if(!this.linkForm.valid || this.hasDuplicates){this.uiService.showSnackBar('Correct the current entries before leaving.');return false;}
    try {
      const result = await this.onSubmit();
      if (!result || this.web()?.draft(this.dataMonth)) return false;
      this.hasChanges = false;
      this.linkForm.markAsPristine();
      return true;
    }
    catch {this.uiService.showSnackBar('Could not save your edits. They have been retained.');return false;}
  }
  override async ngOnDestroy(): Promise<void> {
    this.unregisterEditor?.();
    super.ngOnDestroy();
    await this.flushPendingEdits();
  }
}
