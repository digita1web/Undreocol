export function buildPaginationSummary(page: number, pageSize: number, total: number, noun = 'registros') {
  if (total === 0) return `Mostrando 0 ${noun}`
  const start = (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, total)

  return `Mostrando ${start}-${end} de ${total} ${noun}`
}
