const COLORS = ['#ff9d3c', '#4fb3ff', '#7bd389', '#c58cff', '#ff6b8b', '#ffd166', '#4dd6c8', '#ff8f5a']

/** Stable color for the pattern at `index` in the song's pattern list. */
export const patternColor = (index: number) => COLORS[((index % COLORS.length) + COLORS.length) % COLORS.length]
