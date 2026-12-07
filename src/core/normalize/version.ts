/**
 * The version of the normalizer's rules and dictionaries. Stored with every
 * product's attribute record. Bump it whenever a rule, an alias, a brand, a
 * line or a model prefix changes: a product normalized by an older version is
 * then normalized again, from its stored title and specification table.
 *
 * 3: Energizer MAX Plus is a line of its own; it was read as MAX.
 * 4: "Unbranded" in the brand field is no brand; it was kept as a brand of
 *    that name, which made the product another brand's than every named one.
 * 5: Eveready (with its Gold and Super Heavy Duty lines), Powermax and Hy-Ko
 *    are known brands, read from a title as well as from a brand field: Fleet
 *    Farm sells them (decision 21).
 * 6: The sizes and names Fleet Farm's titles use: CR1216, the silver oxide
 *    watch cells (364, 377, 379, 389 and 392, as SR621, SR626, SR521, SR1130
 *    and SR41), DL123A (a CR123A), MN 21/23 (a 23A), and a C, D or N with a
 *    maker or a voltage before "batteries". Energizer models E96 (AAAA), E90
 *    (N) and L522 (9V lithium); Duracell Rechargeable as a NiMH line; and
 *    Moonrays, Streamlight, Heath Zenith and Hot Shot as brands.
 */
export const NORMALIZER_VERSION = 6
