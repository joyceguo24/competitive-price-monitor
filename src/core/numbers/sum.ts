/** The total of a list of numbers: zero for an empty one. */
export const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)
