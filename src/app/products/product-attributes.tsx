import { type SlotName, UNKNOWN } from '@/core/profiles/types'
import { profileOfStoredAttributes } from '@/db/json-columns'
import type { ProductDetail } from '@/db/queries/product-list'
import { labelsFor, perPackText } from '../_profiles/labels'
import { ATTRIBUTE_SOURCE_LABELS, packCountText, TIER_LABELS } from './labels'

type Attributes = NonNullable<ProductDetail['attributes']>
type Row = Readonly<{ name: string; value: string; source: string; disagreement: string }>

const sourceText = (source: Attributes['size']['source']): string => ATTRIBUTE_SOURCE_LABELS[source]
/** "Title says AAA": the lower-precedence source that was not used. */
const disagreementText = (conflict: Readonly<{ source: Attributes['size']['source'] }> | null, value: string): string =>
  conflict === null ? '' : `${sourceText(conflict.source)} says ${value}`

/** One of the three keys matching reads, named and worded by the product's profile. */
function slotRow(attributes: Attributes, name: SlotName): Row {
  const labels = labelsFor(profileOfStoredAttributes(attributes))
  const { value, source, conflict } = attributes[name]
  return {
    name: labels.slots[name],
    value: labels.value(name, value),
    source: sourceText(source),
    disagreement: disagreementText(conflict, labels.value(name, conflict?.value ?? UNKNOWN)),
  }
}

/** The facts another profile shows beside its keys: lumens, amp-hours, scent. */
function detailRows(attributes: Attributes): readonly Row[] {
  if (attributes.schema_version !== 2) return []
  const labels = labelsFor(attributes.profile)
  return Object.entries(attributes.details).map(([key, value]) => ({ name: labels.detail(key), value, source: '', disagreement: '' }))
}

function rowsOf(attributes: Attributes): readonly Row[] {
  const { pack_count: packCount, brand, product_line: line, capacity_mah: capacity } = attributes
  const labels = labelsFor(profileOfStoredAttributes(attributes))
  return [
    slotRow(attributes, 'size'),
    slotRow(attributes, 'chemistry'),
    slotRow(attributes, 'rechargeable'),
    {
      name: perPackText(labels),
      value: packCountText(packCount.value),
      source: sourceText(packCount.source),
      disagreement: disagreementText(packCount.conflict, packCountText(packCount.conflict?.value ?? null)),
    },
    { name: 'Brand', value: brand.value === null ? 'Unknown' : `${brand.value}${brand.is_known ? '' : ' (not in the brand list)'}`, source: sourceText(brand.source), disagreement: '' },
    { name: 'Product line', value: line.value ?? 'Unknown', source: sourceText(line.source), disagreement: '' },
    { name: 'Tier', value: TIER_LABELS[attributes.performance_tier], source: '', disagreement: '' },
    ...(capacity.value === null ? [] : [{ name: 'Capacity', value: `${capacity.value} mAh`, source: sourceText(capacity.source), disagreement: '' }]),
    ...detailRows(attributes),
  ]
}

function scopeText(product: ProductDetail): string {
  const { scope } = product
  if (scope === null) return ''
  const profile = profileOfStoredAttributes(product.attributes)
  const labels = labelsFor(profile)
  if (!scope.inScope) return `Not compared: ${scope.reason === null ? 'no reason recorded' : labels.scopeReason(scope.reason)}.`
  if (scope.isComplete) return 'Compared with the other retailer.'
  // A battery's sentence names the keys its completeness rule reads; another profile's names all three of its own.
  if (profile === 'batteries') return 'In scope, but it cannot be matched until its size, chemistry and pack count are all known.'
  const keys = [labels.slots.size, labels.slots.chemistry].map((name) => name.toLowerCase()).join(', ')
  return `In scope, but it cannot be matched until its ${keys}, ${labels.slots.rechargeable.toLowerCase()} and pack count are all known.`
}

/** The normalized attribute record: each value, where it was read, and any source that disagreed. */
export function ProductAttributesTable({ product }: Readonly<{ product: ProductDetail }>) {
  const { attributes } = product
  if (attributes === null) return <p className="text-sm text-muted-foreground">Not normalized yet. The next pipeline run does this.</p>
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Normalized attributes</caption>
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Attribute</th>
              <th className="py-1.5 pr-3 font-medium">Value</th>
              <th className="py-1.5 pr-3 font-medium">Read from</th>
              <th className="py-1.5 font-medium">Disagreement</th>
            </tr>
          </thead>
          <tbody>
            {rowsOf(attributes).map((row) => (
              <tr key={row.name} className={row.disagreement === '' ? 'border-t border-border/70' : 'border-t border-border/70 bg-warning-bg'}>
                <th scope="row" className="py-2 pr-3 font-normal text-muted-foreground">
                  {row.name}
                </th>
                <td className="py-2 pr-3 font-medium">{row.value}</td>
                <td className="py-2 pr-3 text-muted-foreground">{row.source}</td>
                <td className="py-2 text-warning-text">{row.disagreement}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm">
        {scopeText(product)}
        {attributes.attribute_conflict ? ' Its sources disagree, so any match involving it is reviewed by hand.' : ''}
      </p>
    </div>
  )
}
