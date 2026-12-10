const NON_VEG_RE = /chicken|mutton|murg|egg|anda|fish|prawn|crab|lamb|keema|pomfret|surmai|bombil|seafood|non[\s-]?veg|meat|biryani \(non/i;
export function inferIsVeg(name: string, category: string): boolean {
  return !NON_VEG_RE.test(`${name} ${category}`);
}

