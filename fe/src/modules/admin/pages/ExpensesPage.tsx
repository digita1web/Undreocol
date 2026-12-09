import { useEffect, useEffectEvent, useState, type FormEvent } from 'react'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { StatCard } from '../../../components/StatCard'
import { TableCard } from '../../../components/TableCard'
import { financeRepository, type CreateExpensePayload, type Expense, type FinanceCashAccount, type UpdateExpensePayload } from '../../../app/services/financeRepository'
import { formatMoney, todayInColombia } from '../../../utils/locale'

export function ExpensesPage({ notify }: { notify: (message: string) => void }) {
  const [accounts, setAccounts] = useState<FinanceCashAccount[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null)
  const [query, setQuery] = useState('')
  const [monthFilter, setMonthFilter] = useState(() => new Date().toISOString().slice(0, 7))

  const thisMonthPosted = expenses.filter((expense) => expense.status === 'posted' && expense.expense_date.startsWith(monthFilter))
  const totalThisMonth = thisMonthPosted.reduce((total, expense) => total + expense.amount, 0)
  const totalByAccount = (accountId: number) => thisMonthPosted.filter((expense) => expense.cash_account_id === accountId).reduce((total, expense) => total + expense.amount, 0)
  const visibleExpenses = expenses
    .filter((expense) => !monthFilter || expense.expense_date.startsWith(monthFilter))
    .filter((expense) => !query || `${expense.description} ${expense.category}`.toLowerCase().includes(query.toLowerCase()))

  const loadInitialExpenses = useEffectEvent(refetch)
  useEffect(() => { void loadInitialExpenses() }, [])

  async function refetch() {
    try {
      const [nextAccounts, nextExpenses] = await Promise.all([
        financeRepository.listCashAccounts(),
        financeRepository.listExpenses(),
      ])
      setAccounts(nextAccounts)
      setExpenses(nextExpenses)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudieron cargar los gastos.')
    }
  }

  return (
    <>
      <PageHeader
        action={<button className="primary" onClick={() => setIsModalOpen(true)}><Icon name="plus" />Registrar gasto</button>}
        subtitle="Registre y administre los gastos de operación del acueducto."
        title="Gastos"
      />
      <section className="stat-grid three">
        <StatCard stat={{ label: 'Gastos del mes', tone: 'blue', value: formatMoney(totalThisMonth) }} />
        {accounts.map((account) => (
          <StatCard key={account.id} stat={{ label: `Gastos de ${account.name}`, tone: 'orange', value: formatMoney(totalByAccount(account.id)) }} />
        ))}
      </section>
      <section className="filter-bar compact-filter">
        <label className="search-field full-search">
          <Icon name="search" />
          <input onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por descripción o categoría..." value={query} />
        </label>
        <input className="input-select compact-select" onChange={(event) => setMonthFilter(event.target.value)} type="month" value={monthFilter} />
      </section>
      <TableCard footer={`Mostrando ${visibleExpenses.length} de ${expenses.length} registros`} title="Historial de gastos">
        <thead>
          <tr><th>Fecha</th><th>Categoría</th><th>Caja de origen</th><th>Descripción</th><th>Total</th><th>Soporte</th><th>Visibilidad</th><th>Acciones</th></tr>
        </thead>
        <tbody>
          {visibleExpenses.map((expense) => (
            <tr key={expense.id}>
              <td>{expense.expense_date}</td>
              <td>{expense.category}</td>
              <td>{accounts.find((account) => account.id === expense.cash_account_id)?.name ?? '-'}</td>
              <td>{expense.description}</td>
              <td>{formatMoney(expense.amount)}</td>
              <td>{expense.proof_preview ? <a className="table-link" href={expense.proof_preview} rel="noreferrer" target="_blank">Ver soporte</a> : <span className="muted">Sin soporte</span>}</td>
              <td><Badge status={expense.is_public ? 'Publik' : 'Khusus Admin'} /></td>
              <td className="action-cell-center">
                <button className="ghost small" onClick={() => setEditingExpense(expense)}><Icon name="edit" />Editar</button>
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>
      {isModalOpen && (
        <ExpenseModal
          accounts={accounts}
          onClose={() => setIsModalOpen(false)}
          onSave={async (payload) => {
            try {
              // Un solo paso en el servidor: si el saldo no alcanza, no queda un borrador suelto.
              const expense = await financeRepository.createExpense({ ...payload, register_now: true })
              if (expense.status === 'draft') await financeRepository.postExpense(expense.id)   // modo demostración
              await refetch()
              setIsModalOpen(false)
              notify('Gasto guardado; el saldo y el resumen se actualizaron.')
            } catch (error) {
              notify(error instanceof Error ? error.message : 'No se pudo guardar el gasto.')
            }
          }}
        />
      )}
      {editingExpense && (
        <EditExpenseModal
          expense={editingExpense}
          onClose={() => setEditingExpense(null)}
          onSave={async (payload) => {
            try {
              await financeRepository.updateExpense(editingExpense.id, payload)
              await refetch()
              setEditingExpense(null)
              notify('Gasto actualizado.')
            } catch (error) {
              notify(error instanceof Error ? error.message : 'No se pudo actualizar el gasto.')
            }
          }}
        />
      )}
    </>
  )
}

type ExpenseFormPayload = CreateExpensePayload

function ExpenseModal({
  accounts,
  onClose,
  onSave,
}: {
  accounts: FinanceCashAccount[]
  onClose: () => void
  onSave: (payload: ExpenseFormPayload) => void | Promise<void>
}) {
  const [expenseDate, setExpenseDate] = useState(() => todayInColombia())
  const [category, setCategory] = useState('Mantenimiento')
  const [description, setDescription] = useState('')
  const [cashAccountId, setCashAccountId] = useState(accounts[0]?.id ?? 1)
  const [amount, setAmount] = useState('0')
  const [proof, setProof] = useState<{ file: File; name: string; preview: string } | null>(null)
  const [proofError, setProofError] = useState('')
  const [isPublic, setIsPublic] = useState(false)
  const availableBalance = accounts.find((account) => account.id === cashAccountId)?.balance ?? 0

  function submitExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave({
      amount: Number(amount || 0),
      cash_account_id: cashAccountId,
      category,
      description,
      expense_date: expenseDate,
      payment_method: 'cash',
      proof_name: proof?.name,
      proof_preview: proof?.preview,
      proof_file: proof?.file,
      is_public: isPublic,
    })
  }

  function updateProof(file?: File) {
    setProofError('')
    if (!file) {
      setProof(null)
      return
    }
    if (!file.type.startsWith('image/')) {
      setProofError('El soporte debe ser JPG, JPEG o PNG.')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setProofError('El soporte puede pesar máximo 2 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => setProof({ file, name: file.name, preview: typeof reader.result === 'string' ? reader.result : '' })
    reader.readAsDataURL(file)
  }

  return (
    <div className="modal-backdrop">
      <form className="modal compact-modal" onSubmit={submitExpense}>
        <div className="modal-head">
          <div>
            <h2>Registrar gasto</h2>
            <p>Al guardar, el gasto se registra en la caja elegida y baja su saldo. Si se equivoca, anúlelo: queda la reversión en el historial.</p>
          </div>
          <button className="icon-btn" onClick={onClose} type="button"><Icon name="close" /></button>
        </div>
        <div className="modal-grid">
          <label>Fecha<input max={todayInColombia()} onChange={(event) => setExpenseDate(event.target.value)} required type="date" value={expenseDate} /></label>
          <label>Descripción<textarea onChange={(event) => setDescription(event.target.value)} required value={description} /></label>
          <label>
            Caja de origen
            <select className="input-select" onChange={(event) => setCashAccountId(Number(event.target.value))} value={cashAccountId}>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
            <span className="helper">Saldo disponible: {formatMoney(availableBalance)}</span>
          </label>
          <label>Categoría<input onChange={(event) => setCategory(event.target.value)} required value={category} /></label>
          <label>Valor<input min="0" onChange={(event) => setAmount(event.target.value)} required type="number" value={amount} /></label>
          <label>
            Soporte
            <input accept="image/png,image/jpeg" onChange={(event) => updateProof(event.target.files?.[0])} type="file" />
            <small>Opcional, máximo 2 MB. Solo lo ve la administración.</small>
            {proof && <span className="file-status">{proof.name}</span>}
            {proofError && <span className="field-error">{proofError}</span>}
          </label>
          <label className="checkbox-row">
            <input checked={isPublic} onChange={(event) => setIsPublic(event.target.checked)} type="checkbox" />
            <span>
              Mostrar en la página pública de transparencia
              <small>Si no lo marca, el gasto solo lo ve la administración.</small>
            </span>
          </label>
        </div>
        <div className="modal-foot">
          <div className="mini-summary">
            <span>Saldo actual {formatMoney(availableBalance)}</span>
            <span>Gasto -{formatMoney(Number(amount || 0))}</span>
            <b>Saldo después del gasto {formatMoney(availableBalance - Number(amount || 0))}</b>
          </div>
          <button className="ghost" onClick={onClose} type="button">Cancelar</button>
          <button className="primary" type="submit">Guardar gasto</button>
        </div>
      </form>
    </div>
  )
}

function EditExpenseModal({
  expense,
  onClose,
  onSave,
}: {
  expense: Expense
  onClose: () => void
  onSave: (payload: UpdateExpensePayload) => void | Promise<void>
}) {
  const [expenseDate, setExpenseDate] = useState(expense.expense_date)
  const [category, setCategory] = useState(expense.category)
  const [description, setDescription] = useState(expense.description)
  const [amount, setAmount] = useState(String(expense.amount))
  const [proof, setProof] = useState<{ file: File; name: string; preview: string } | null>(null)
  const [proofError, setProofError] = useState('')
  const [isPublic, setIsPublic] = useState(expense.is_public)
  const [isSaving, setIsSaving] = useState(false)

  async function submitExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSaving(true)
    try {
      await onSave({
        amount: Number(amount || 0),
        category,
        description,
        expense_date: expenseDate,
        is_public: isPublic,
        proof_file: proof?.file,
        proof_name: proof?.name,
        proof_preview: proof?.preview,
      })
    } finally {
      setIsSaving(false)
    }
  }

  function updateProof(file?: File) {
    setProofError('')
    if (!file) {
      setProof(null)
      return
    }
    if (!file.type.startsWith('image/')) {
      setProofError('El soporte debe ser JPG, JPEG o PNG.')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setProofError('El soporte puede pesar máximo 2 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => setProof({ file, name: file.name, preview: typeof reader.result === 'string' ? reader.result : '' })
    reader.readAsDataURL(file)
  }

  return (
    <div className="modal-backdrop">
      <form className="modal compact-modal" onSubmit={submitExpense}>
        <div className="modal-head">
          <div>
            <h2>Editar gasto</h2>
            <p>Corrija valor, categoría u otros datos. Si cambia el valor, el saldo de caja se ajusta solo.</p>
          </div>
          <button className="icon-btn" onClick={onClose} type="button"><Icon name="close" /></button>
        </div>
        <div className="modal-grid">
          <label>Fecha<input onChange={(event) => setExpenseDate(event.target.value)} required type="date" value={expenseDate} /></label>
          <label>Descripción<textarea onChange={(event) => setDescription(event.target.value)} required value={description} /></label>
          <label>Categoría<input onChange={(event) => setCategory(event.target.value)} required value={category} /></label>
          <label>Valor<input min="0" onChange={(event) => setAmount(event.target.value)} required type="number" value={amount} /></label>
          <label>
            Soporte
            <input accept="image/png,image/jpeg" onChange={(event) => updateProof(event.target.files?.[0])} type="file" />
            <small>{expense.proof_preview ? 'Ya hay un soporte. Suba otro archivo para reemplazarlo.' : 'Opcional, máximo 2 MB.'}</small>
            {proof && <span className="file-status">{proof.name}</span>}
            {proofError && <span className="field-error">{proofError}</span>}
          </label>
          <label className="checkbox-row">
            <input checked={isPublic} onChange={(event) => setIsPublic(event.target.checked)} type="checkbox" />
            <span>
              Mostrar en la página pública de transparencia
              <small>Si no lo marca, el gasto solo lo ve la administración.</small>
            </span>
          </label>
        </div>
        <div className="modal-foot">
          <button className="ghost" onClick={onClose} type="button">Cancelar</button>
          <button className="primary" disabled={isSaving} type="submit">{isSaving ? 'Guardando...' : 'Guardar cambios'}</button>
        </div>
      </form>
    </div>
  )
}

