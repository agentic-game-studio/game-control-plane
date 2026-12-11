/**
 * Converts an array to a dictionary (object) with the keys set to the value of
 * the key attribute.
 */
export function arrayToDictionary<T extends {id: string}>(array: T[]): Record<string, T>
export function arrayToDictionary<T, K extends keyof T>(array: T[], key: K): Record<string, T>
export function arrayToDictionary<T extends object>(array: T[], key?: keyof T): Record<string, T> {
  return Object.fromEntries(array.map(item => [key === undefined ? Reflect.get(item, 'id') : item[key], item]))
}

/**
 * Does the opposite of arrayToDictionary
 */
export function dictionaryToArray<T>(dictionary: {[key: string]: T}): T[] {
  return Object.keys(dictionary).map((key) => dictionary[key])
}
