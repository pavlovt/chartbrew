// Freezes plain objects and arrays all the way down, and stops at a part that is frozen already.
export default function freeze(value) {
  const kind = value && Object.getPrototypeOf(value);
  if ((kind === Object.prototype || Array.isArray(value)) && !Object.isFrozen(value)) {
    Object.values(Object.freeze(value)).forEach(freeze);
  }
  return value;
}
