import { LinkTabs } from '@/components/ui/link-tabs'
import { type CategoryScope, categoryParamOf } from './category-param'

type SwitcherProps = Readonly<{
  scope: CategoryScope
  /** The page's own address for a category, by its `category` parameter: undefined is the default category. */
  hrefOf: (category: string | undefined) => string
}>

/**
 * The root categories as links, under the page header: each shows the page
 * for that category from its start. Nothing is drawn for a single category,
 * which has nothing to switch to, so such a page reads as it did before there
 * were others.
 */
export function CategorySwitcher({ scope, hrefOf }: SwitcherProps) {
  if (scope.categories.length < 2) return null
  const items = scope.categories.map((category) => ({
    key: category.slug,
    href: hrefOf(categoryParamOf(scope.categories, category)),
    label: category.name,
    isCurrent: category.id === scope.current?.id,
  }))
  return (
    <div className="mb-6 flex flex-wrap items-center gap-2">
      <span aria-hidden="true" className="text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">
        Category
      </span>
      <LinkTabs label="Category" items={items} variant="pills" />
    </div>
  )
}
