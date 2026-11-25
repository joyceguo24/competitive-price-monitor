import type { ProductDetail } from '@/db/queries/product-list'
import {
  ATTRIBUTE_SOURCE_LABELS,
  CHEMISTRY_LABELS,
  packCountText,
  RECHARGEABLE_LABELS,
  SCOPE_REASON_LABELS,
  sizeText,
  TIER_LABELS,
} from './labels'

type Attributes = NonNullable<ProductDetail['attributes']>
type Row = Readonly<{ name: string; value: string; source: string; disagreement: string }>

const sourceText = (source: Attributes['size']['source']): string => ATTRIBUTE_SOURCE_LABELS[source]
/** "Title says AAA": the lower-precedence source that was not used. */
const disagreementText = (conflict: Readonly<{ source: Attributes['size']['source'] }> | null, value: string): string =>
  conflict === null ? '' : `${sourceText(conflict.source)} says ${value}`

function rowsOf(attributes: Attributes): readonly Row[] {
  const { size, chemistry, rechargeable, pack_count: packCount, brand, product_line: line, capacity_mah: capacity } = attributes
  return [
    { name: 'Size', value: sizeText(size.value), source: sourceText(size.source), disagreement: disagreementText(size.conflict, sizeText(size.conflict?.value ?? 'unknown')) },
    {
      name: 'Chemistry',
      value: CHEMISTRY_LABELS[chemistry.value],
      source: sourceText(chemistry.source),
      disagreement: disagreementText(chemistry.conflict, CHEMISTRY_LABELS[chemistry.conflict?.value ?? 'unknown']),
    },
    { name: 'Rechargeable', value: RECHARGEABLE_LABELS[rechargeable.value], source: sourceText(rechargeable.source), disagreement: '' },
    {
      name: 'Cells per pack',
      value: packCountText(packCount.value),
      source: sourceText(packCount.source),
      disagreement: disagreementText(packCount.conflict, packCountText(packCount.conflict?.value ?? null)),
    },
    { name: 'Brand', value: brand.value === null ? 'Unknown' : `${brand.value}${brand.is_known ? '' : ' (not in the brand list)'}`, source: sourceText(brand.source), disagreement: '' },
    { name: 'Product line', value: line.value ?? 'Unknown', source: sourceText(line.source), disagreement: '' },
    { name: 'Tier', value: TIER_LABELS[attributes.performance_tier], source: '', disagreement: '' },
    ...(capacity.value === null ? [] : [{ name: 'Capacity', value: `${capacity.value} mAh`, source: sourceText(capacity.source), disagreement: '' }]),
  ]
}

function scopeText(product: ProductDetail): string {
  const { scope } = product
  if (scope === null) return ''
  if (!scope.inScope) return `Not compared: ${scope.reason === null ? 'no reason recorded' : SCOPE_REASON_LABELS[scope.reason]}.`
  return scope.isComplete ? 'Compared with the other retailer.' : 'In scope, but it cannot be matched until its size, chemistry and pack count are all known.'
}

/** The normalized attribute record: each value, where it was read, and any source that disagreed. */
export function ProductAttributesTable({ product }: Readonly<{ product: ProductDetail }>) {
  const { attributes } = product
  if (attributes === null) return <p className="text-sm text-muted-foreground">Not normalized yet. The next pipeline run does this.</p>
  return (
    <div className="flex flex-col gap-1">
      <table className="w-full text-left text-sm">
        <caption className="mb-1 text-left text-muted-foreground">Normalized attributes</caption>
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-1 pr-4 font-normal">Attribute</th>
            <th className="py-1 pr-4 font-normal">Value</th>
            <th className="py-1 pr-4 font-normal">Read from</th>
            <th className="py-1 font-normal">Disagreement</th>
          </tr>
        </thead>
        <tbody>
          {rowsOf(attributes).map((row) => (
            <tr key={row.name} className="border-t">
              <th scope="row" className="py-1.5 pr-4 font-normal">
                {row.name}
              </th>
              <td className="py-1.5 pr-4">{row.value}</td>
              <td className="py-1.5 pr-4 text-muted-foreground">{row.source}</td>
              <td className="py-1.5">{row.disagreement}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm">
        {scopeText(product)}
        {attributes.attribute_conflict ? ' Its sources disagree, so any match involving it is reviewed by hand.' : ''}
      </p>
    </div>
  )
}
