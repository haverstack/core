/**
 * A filter field naming one value or many — `typeId`, `baseId`, `appId`,
 * `createdBy.*` — read as the list it names, the one way every reader of a
 * filter takes either spelling.
 */
export const filterValues = <T extends string>(value: T | readonly T[]): readonly T[] =>
  typeof value === 'string' ? [value] : value;
