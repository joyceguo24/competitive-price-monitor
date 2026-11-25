/**
 * The version of the normalizer's rules and dictionaries. Stored with every
 * product's attribute record. Bump it whenever a rule, an alias, a brand, a
 * line or a model prefix changes: a product normalized by an older version is
 * then normalized again, from its stored title and specification table.
 */
export const NORMALIZER_VERSION = 2
