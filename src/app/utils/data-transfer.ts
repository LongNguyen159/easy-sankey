import {BudgetEnvelope,ExpenseCategoryDetails,isCashOutflow,UserDefinedLink} from '../components/models';
import {envelopes as validateEnvelopes,canonical,entries as validateEntries,sourceData} from '../../../features/backup/import-export';

type JsonObject=Record<string,unknown>;
function readTransfer(text:string,type:'full'|'month'):JsonObject {
 const payload:unknown=JSON.parse(text);
 if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('Invalid transfer data.');
 const data=payload as JsonObject;
 if(data['app']!=='easy-sankey'||![1,2].includes(data['version'] as number)||data['type']!==type)throw new Error('Unsupported data transfer format.');
 return data;
}
export function readBackup(text:string):JsonObject {
 return sourceData(readTransfer(text,'full')['data']);
}
export interface MonthTransfer {entries:UserDefinedLink[];categories:ExpenseCategoryDetails[];envelopes?:BudgetEnvelope[];sourceMonth?:string;}
export function exportMonth(entries:UserDefinedLink[],categories:readonly ExpenseCategoryDetails[],envelopes:BudgetEnvelope[]=[],sourceMonth?:string):string {
 const sources=new Set(entries.map(entry=>entry.source));
 return JSON.stringify({app:'easy-sankey',version:1,type:'month',sourceMonth,entries,envelopes,categories:categories.filter(category=>sources.has(category.value))});
}
export function readMonth(text:string):MonthTransfer {
 const payload=readTransfer(text,'month');
 const sourceMonth=payload['sourceMonth'];
 if(sourceMonth!==undefined&&(typeof sourceMonth!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(sourceMonth)))throw new Error('Invalid source month.');
 const entries=payload['entries'];const categories=payload['categories'];
 if(!Array.isArray(entries)||!entries.length||!Array.isArray(categories))throw new Error('Invalid month data.');
 validateEntries(entries,{allowDuplicateNames:true});canonical('expenseCategories',categories);
 const envelopes=payload['envelopes']??[];validateEnvelopes(envelopes);
 const ids=new Set((envelopes as BudgetEnvelope[]).map(item=>item.id));
 if(entries.some(item=>item.envelopeId&&!ids.has(item.envelopeId)))throw new Error('Missing envelope in copied month.');
 return {entries:entries as UserDefinedLink[],categories:categories as ExpenseCategoryDetails[],envelopes:envelopes as BudgetEnvelope[],sourceMonth};
}

export function normalizeEntryName(name: string): string {
 return name.trim().toLowerCase();
}

/** Follow only entry-to-entry links. Names in unresolved groups have no unique parent yet. */
export function hasEntryHierarchyCycle(
 entries: readonly UserDefinedLink[], isCategory: (source: string) => boolean,
): boolean {
 const parents = new Map<string, string | undefined>();
 const seen = new Set<string>();
 for (const entry of entries) {
  const name = normalizeEntryName(entry.target);
  const source = entry.source;
  parents.set(name, !seen.has(name) && isCashOutflow(entry.type) && source && !isCategory(source)
   ? normalizeEntryName(source) : undefined);
  seen.add(name);
 }
 const checked = new Set<string>();
 for (const target of parents.keys()) {
  const path = new Set<string>();
  for (let node: string | undefined = target; node && !checked.has(node); node = parents.get(node)) {
   if (path.has(node)) return true;
   path.add(node);
  }
  for (const node of path) checked.add(node);
 }
 return false;
}

export interface DraftParentReference {
    source: string;
    parentId: string;
}

export function resolveDraftDuplicates(
    draft: readonly UserDefinedLink[],
    saved: readonly UserDefinedLink[],
    survivor: UserDefinedLink,
    redirectedParents: ReadonlyMap<string, DraftParentReference>,
    isCategory: (source: string) => boolean,
) {
    const name = normalizeEntryName(survivor.target);
    const conflictIds = new Set(draft.filter(entry => normalizeEntryName(entry.target) === name).map(entry => entry.id));
    const savedById = new Map(saved.map(entry => [entry.id, entry]));
    const savedParents = new Map(saved.map(entry => [normalizeEntryName(entry.target), entry.id]));
    const currentNames = new Set(draft.map(entry => normalizeEntryName(entry.target)));
    const entries = new Map<string, UserDefinedLink>();
    const parentReferences = new Map<string, DraftParentReference>();

    for (const row of draft) {
        if (conflictIds.has(row.id) && row.id !== survivor.id) continue;
        const entry = row.id === survivor.id ? survivor : row;
        const source = entry.source;
        entries.set(entry.id, entry);
        if (!isCashOutflow(entry.type) || !source || isCategory(source)) continue;

        const sourceName = normalizeEntryName(source);
        const redirected = redirectedParents.get(entry.id);
        const rememberedParent = redirected?.source === source ? redirected : undefined;
        const savedParentId = savedParents.get(sourceName);
        const followsSavedParent = source === savedById.get(entry.id)?.source || !currentNames.has(sourceName);
        const parentId = rememberedParent?.parentId ?? (followsSavedParent ? savedParentId : undefined);

        if (parentId ? conflictIds.has(parentId) : sourceName === name) {
            entries.set(entry.id, { ...entry, source: survivor.target });
            parentReferences.set(entry.id, { source: survivor.target, parentId: survivor.id });
        } else if (rememberedParent) {
            parentReferences.set(entry.id, rememberedParent);
        }
    }

    if (hasEntryHierarchyCycle([...entries.values()], isCategory)) return;
    return { entries, parentReferences };
}

export function samePersistedEntries(before: UserDefinedLink[], after: UserDefinedLink[]): boolean {
 return before.length === after.length && before.every((entry, index) => {
  const next = after[index];
  return entry.id === next.id && entry.target === next.target && entry.type === next.type
   && entry.value === next.value && (entry.source || null) === (next.source || null)
   && (entry.envelopeId ?? null) === (next.envelopeId ?? null)
   && (entry.isFixCost ?? null) === (next.isFixCost ?? null)
   && (entry.demo ?? null) === (next.demo ?? null)
   && (entry.lastEditedAt ?? null) === (next.lastEditedAt ?? null);
 });
}
