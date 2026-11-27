// The course codes of a list row, comma separated. Each code keeps its space unbroken, so a narrow column wraps
// between codes and never inside one ("CSEN" above "703").
export function courseCodesText(codes) {
  return codes?.length ? codes.map((code) => code.replace(/ /g, '\u00a0')).join(', ') : '-';
}
