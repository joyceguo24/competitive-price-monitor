import Link from 'next/link'
import type { MatchList } from '@/db/queries/match-list'
import { MATCH_TYPE_LABELS, statusText } from '../matches/labels'
import { matchesHref } from '../matches/search-params'

type ProductMatchesProps = Readonly<{ productId: number; matches: MatchList }>

/** The pairs an open product is part of, each linking to its evidence on the Matches page. */
export function ProductMatches({ productId, matches }: ProductMatchesProps) {
  if (matches.matching === 0) return <p className="text-sm text-muted-foreground">This product has not been paired with a product of the other retailer.</p>
  return (
    <div className="flex flex-col gap-1">
      <table className="w-full text-left text-sm">
        <caption className="mb-1 text-left text-muted-foreground">
          Matches{matches.rows.length < matches.matching ? `, the first ${matches.rows.length} of ${matches.matching}` : ''}
        </caption>
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-1 pr-4 font-normal">Paired with</th>
            <th className="py-1 pr-4 font-normal">Retailer</th>
            <th className="py-1 pr-4 font-normal">Kind of match</th>
            <th className="py-1 font-normal">State</th>
          </tr>
        </thead>
        <tbody>
          {matches.rows.map((match) => {
            const other = match.source.productId === productId ? match.target : match.source
            return (
              <tr key={match.id} className="border-t">
                <td className="py-1.5 pr-4">
                  <Link href={matchesHref({ view: 'all', matchId: match.id })} className="underline-offset-4 hover:underline">
                    {other.title}
                  </Link>
                </td>
                <td className="py-1.5 pr-4">{other.retailerName}</td>
                <td className="py-1.5 pr-4">{MATCH_TYPE_LABELS[match.matchType]}</td>
                <td className="py-1.5">
                  {statusText(match)}
                  {match.needsRecheck ? ', to look at again' : ''}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="text-sm">
        <Link href={matchesHref({ view: 'all', productId })} className="underline underline-offset-4">
          See these on the Matches page
        </Link>
      </p>
    </div>
  )
}
