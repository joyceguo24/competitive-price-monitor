/**
 * The version of the normalizer's rules and dictionaries. Stored with every
 * product's attribute record. Bump it whenever a rule, an alias, a brand, a
 * line or a model prefix changes: a product normalized by an older version is
 * then normalized again, from its stored title and specification table.
 *
 * 3: Energizer MAX Plus is a line of its own; it was read as MAX.
 * 4: "Unbranded" in the brand field is no brand; it was kept as a brand of
 *    that name, which made the product another brand's than every named one.
 */
export const NORMALIZER_VERSION = 4
