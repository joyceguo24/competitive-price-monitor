/** The text colour of a money effect: a gain, a loss, or nothing either way. The sign is always written too. */
export const effectTone = (cents: number): string => (cents > 0 ? 'text-success-text' : cents < 0 ? 'text-danger-text' : 'text-muted-foreground')
