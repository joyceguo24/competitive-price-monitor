import { z } from 'zod'
import { categoryParamSchema } from '../_categories/category-param'

/**
 * The Pipeline page keeps its category in the address (`/?category=trash-bags`),
 * so each category's runs can be bookmarked. Everything in an address is
 * untrusted: a value that does not validate is ignored, never passed on.
 */

const schema = z.object({ category: categoryParamSchema })

export type RawSearchParams = Readonly<Record<string, string | string[] | undefined>>

/** `category` left out means the default category. */
export type PipelineView = Readonly<{ category?: string }>

export function parsePipelineView(raw: RawSearchParams): PipelineView {
  const parsed = schema.parse(raw)
  return parsed.category === undefined ? {} : { category: parsed.category }
}

/** The address of the Pipeline page for a category: the default one is the page's own address. */
export function pipelineHref(category: string | undefined): string {
  return category === undefined ? '/' : `/?${new URLSearchParams({ category }).toString()}`
}
