export function build(rows) {
  return rows.map((row) => row.name).join("\n");
}
