// Outside the components, or React Compiler leaves them alone.
window.renders = { list: 0, row: 0 };
export const count = (what) => { window.renders[what] += 1; };
export const busy = (ms) => {
  const end = performance.now() + ms;
  while (performance.now() < end);
};
