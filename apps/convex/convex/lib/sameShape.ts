/** True when two types are one shape: a `const x: SameShape<A, B> = true` fails the type check once they drift. */
export type SameShape<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
