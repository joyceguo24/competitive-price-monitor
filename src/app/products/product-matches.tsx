import { ArrowRight } from 'lucide-react'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import type { MatchList } from '@/db/queries/match-list'
import { MATCH_TYPE_LABELS, statusText } from '../matches/labels'
import { matchesHref } from '../matches/search-params'
import { MATCH_STATUS_TONES } from '../matches/tones'

type ProductMatchesProps = Readonly<{
  productId: number
  matches: MatchList
  /** The category's slug for the links to the Matches page; undefined for the default category. */
  category: string | undefined
}>

/** The pairs an open product is part of, each linking to its evidence on the Matches page. */
export function ProductMatches({ productId, matches, category }: ProductMatchesProps) {
  if (matches.matching === 0) return <p className="text-sm text-muted-foreground">This product has not been paired with a product of the other retailer.</p>
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Matches{matches.rows.length < matches.matching ? `, the first ${matches.rows.length} of ${matches.matching}` : ''}</caption>
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Paired with</th>
              <th className="py-1.5 pr-3 font-medium">Retailer</th>
              <th className="py-1.5 pr-3 font-medium">Kind of match</th>
              <th className="py-1.5 font-medium">State</th>
            </tr>
          </thead>
          <tbody>
            {matches.rows.map((match) => {
              const other = match.source.productId === productId ? match.target : match.source
              return (
                <tr key={match.id} className="border-t border-border/70">
                  <td className="py-2 pr-3 align-top">
                    <Link href={matchesHref({ view: 'all', matchId: match.id, category })} className="font-medium text-primary underline-offset-4 hover:underline">
                      {other.title}
                    </Link>
                  </td>
                  <td className="py-2 pr-3 align-top whitespace-nowrap">{other.retailerName}</td>
                  <td className="py-2 pr-3 align-top">{MATCH_TYPE_LABELS[match.matchType]}</td>
                  <td className="py-2 align-top">
                    <Badge tone={MATCH_STATUS_TONES[match.status]} size="sm" className="whitespace-normal">
                      {statusText(match)}
                      {match.needsRecheck ? ', to look at again' : ''}
                    </Badge>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="text-sm">
        <Link href={matchesHref({ view: 'all', productId, category })} className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">
          See these on the Matches page
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </p>
    </div>
  )
}
