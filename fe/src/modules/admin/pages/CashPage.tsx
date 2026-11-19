import { useEffect, useEffectEvent, useState, type FormEvent } from 'react'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { StatCard } from '../../../components/StatCard'
import { TableCard } from '../../../components/TableCard'
import { financeRepository, type CashTransaction, type CreateCashIncomePayload, type FinanceCashAccount } from '../../../app/services/financeRepository'
import { formatDateTime, formatMoney } from '../../../utils/locale'

export function CashPage({ notify }: { notify: (message: string) => void }) {
  const [accounts, setAccounts] = useState<FinanceCashAccount[]>([])
  const [activeAccountId, setActiveAccountId] = useState(1)
  const [transactions, setTransactions] = useState<CashTransaction[]>([])
  const [isTransferOpen, setIsTransferOpen] = useState(false)
  const [isIncomeOpen, setIsIncomeOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [monthFilter, setMonthFilter] = useState(() => new Date().toISOString().slice(0, 7))

  const activeAccount = accounts.find((account) => account.id === activeAccountId) ?? accounts[0]
  const accountTransactions = transactions
    .filter((transaction) => transaction.account_id === activeAccountId && transaction.status === 'posted')
    .filter((transaction) => !monthFilter || transaction.occurred_at.startsWith(monthFilter))
    .filter((transaction) => !query || transaction.description.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())

  const currentBalance = activeAccount?.balance ?? 0
  const openingBalance = activeAccount?.opening_balance ?? 0
  const income = accountTransactions.filter((transaction) => transaction.type === 'income').reduce((total, transaction) => total + transaction.amount, 0)
  const expense = accountTransactions.filter((transaction) => transaction.type === 'expense').reduce((total, transaction) => total + transaction.amount, 0)

  const loadInitialCash = useEffectEvent(refetch)
  useEffect(() => { void loadInitialCash() }, [])

  async function refetch() {
    try {
      const [nextAccounts, nextTransactions] = await Promise.all([
        financeRepository.listCashAccounts(),
        financeRepository.listCashTransactions(),
      ])
      setAccounts(nextAccounts)
      setTransactions(nextTransactions)
      if (!nextAccounts.some((account) => account.id === activeAccountId) && nextAccounts[0]) setActiveAccountId(nextAccounts[0].id)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudieron cargar las cajas.')
    }
  }

  return (
    <>
      <PageHeader
        action={(
          <div className="button-group">
            <button className="ghost" onClick={() => setIsIncomeOpen(true)}>Registrar ingreso</button>
            <button className="primary" onClick={() => setIsTransferOpen(true)}>Trasladar dinero</button>
          </div>
        )}
        title="Caja"
      />
      <div className="tabs">
        {accounts.map((account) => (
          <button className={account.id === activeAccountId ? 'active' : ''} key={account.id} onClick={() => setActiveAccountId(account.id)}>
            {account.name}
          </button>
        ))}
      </div>
      <section className="filter-bar compact-filter">
        <label className="search-field full-search">
          <Icon name="search" />
          <input onChange={(event) => setQuery(event.target.value)} placeholder="Buscar en la descripción..." value={query} />
        </label>
        <input className="input-select compact-select" onChange={(event) => setMonthFilter(event.target.value)} type="month" value={monthFilter} />
      </section>
      <section className="stat-grid four cash-compact-cards">
        <StatCard stat={{ label: 'Saldo inicial', value: formatMoney(openingBalance), tone: 'blue' }} />
        <StatCard stat={{ label: 'Total ingresos', value: `+ ${formatMoney(income)}`, tone: 'blue' }} />
        <StatCard stat={{ label: 'Total gastos', value: `- ${formatMoney(expense)}`, tone: 'red' }} />
        <StatCard stat={{ label: 'Saldo actual', value: formatMoney(currentBalance), tone: 'blue' }} />
      </section>
      <TableCard footer={`Mostrando ${accountTransactions.length > 0 ? 1 : 0}-${accountTransactions.length} de ${accountTransactions.length} movimientos`} title={`Movimientos de ${activeAccount?.name ?? ''}`}>
        <thead>
          <tr><th>Fecha</th><th>Tipo</th><th>Descripción</th><th>Valor</th></tr>
        </thead>
        <tbody>
          {accountTransactions.length === 0 && (
            <tr>
              <td className="empty-table-cell" colSpan={4}>Esta caja todavía no tiene movimientos.</td>
            </tr>
          )}
          {accountTransactions.map((transaction) => (
            <tr key={transaction.id}>
              <td>{formatDateTime(transaction.occurred_at)}</td>
              <td>{typeLabel(transaction.type)}</td>
              <td>{transaction.description}</td>
              <td className={`cash-amount ${transaction.type}`}>
                {transaction.type === 'expense' ? '- ' : transaction.type === 'transfer' ? '' : '+ '}
                {formatMoney(transaction.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>
      {isTransferOpen && (
        <TransferModal
          accounts={accounts}
          activeAccountId={activeAccountId}
          onClose={() => setIsTransferOpen(false)}
          onSave={async (amount, fromId, toId) => {
            try {
              await financeRepository.createCashTransfer(fromId, toId, amount, 'Traslado entre cajas')
              await refetch()
              notify('Traslado registrado.')
              setIsTransferOpen(false)
            } catch (error) {
              notify(error instanceof Error ? error.message : 'No se pudo trasladar el dinero.')
            }
          }}
        />
      )}
      {isIncomeOpen && (
        <IncomeModal
          accounts={accounts}
          activeAccountId={activeAccountId}
          openingBalanceAccountIds={Array.from(new Set(transactions.filter((transaction) => transaction.type === 'adjustment' && transaction.status === 'posted').map((transaction) => transaction.account_id)))}
          onClose={() => setIsIncomeOpen(false)}
          onSave={async (payload) => {
            try {
              await financeRepository.createCashIncome(payload)
              await refetch()
              notify('Ingreso registrado en la caja.')
              setIsIncomeOpen(false)
            } catch (error) {
              notify(error instanceof Error ? error.message : 'No se pudo registrar el ingreso.')
            }
          }}
        />
      )}
    </>
  )
}

function typeLabel(type: CashTransaction['type']) {
  if (type === 'income') return 'Ingreso'
  if (type === 'expense') return 'Gasto'
  if (type === 'adjustment') return 'Ajuste'
  return 'Traslado'
}

function TransferModal({
  accounts,
  activeAccountId,
  onClose,
  onSave,
}: {
  accounts: Array<{ id: number; name: string }>
  activeAccountId: number
  onClose: () => void
  onSave: (amount: number, fromId: number, toId: number) => void
}) {
  const [fromId, setFromId] = useState(activeAccountId)
  const [amount, setAmount] = useState('500000')
  const toAccount = accounts.find((account) => account.id !== fromId) ?? accounts[0]

  useEffect(() => {
    if (accounts.length > 0 && !accounts.some((account) => account.id === fromId)) {
      setFromId(activeAccountId)
    }
  }, [accounts, activeAccountId, fromId])

  function submitTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!toAccount) return
    onSave(Number(amount), fromId, toAccount.id)
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="modal payment-modal" onSubmit={submitTransfer}>
        <div className="modal-head">
          <div>
            <h2>Trasladar dinero</h2>
            <p>Registre un traslado entre cajas sin crear un ingreso nuevo.</p>
          </div>
          <button className="icon-btn" onClick={onClose} type="button"><Icon name="close" /></button>
        </div>
        <div className="modal-grid one-column">
          <label>
            Desde
            <select className="input-select" onChange={(event) => setFromId(Number(event.target.value))} value={fromId}>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
          </label>
          <label>Hacia<input disabled value={toAccount?.name ?? ''} /></label>
          <label>Valor<input min="1" onChange={(event) => setAmount(event.target.value)} required type="number" value={amount} /></label>
          <div className="total-box">
            <span>Total trasladado</span>
            <strong>{formatMoney(Number(amount || 0))}</strong>
          </div>
        </div>
        <div className="modal-foot">
          <button className="ghost" onClick={onClose} type="button">Cancelar</button>
          <button className="primary" type="submit">Guardar traslado</button>
        </div>
      </form>
    </div>
  )
}

function IncomeModal({
  accounts,
  activeAccountId,
  openingBalanceAccountIds,
  onClose,
  onSave,
}: {
  accounts: Array<{ id: number; name: string }>
  activeAccountId: number
  openingBalanceAccountIds: number[]
  onClose: () => void
  onSave: (payload: CreateCashIncomePayload) => void | Promise<void>
}) {
  const [accountId, setAccountId] = useState(activeAccountId)
  const [amount, setAmount] = useState('1000000')
  const [occurredAt, setOccurredAt] = useState(() => new Date().toISOString().slice(0, 10))
  const [description, setDescription] = useState('Saldo inicial de operación del mes')
  const [isOpeningBalance, setIsOpeningBalance] = useState(false)
  const hasOpeningBalance = openingBalanceAccountIds.includes(accountId)

  useEffect(() => {
    if (accounts.length > 0 && !accounts.some((account) => account.id === accountId)) {
      setAccountId(activeAccountId)
    }
  }, [accounts, activeAccountId, accountId])

  function submitIncome(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave({
      account_id: accountId,
      amount: Number(amount || 0),
      description,
      occurred_at: `${occurredAt}T08:00:00`,
      is_opening_balance: isOpeningBalance,
    })
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="modal payment-modal cash-income-modal" onSubmit={submitIncome}>
        <div className="modal-head">
          <div>
            <h2>Registrar ingreso</h2>
            <p>Úselo para saldo inicial, aportes, préstamos u otros ingresos manuales.</p>
          </div>
          <button className="icon-btn" onClick={onClose} type="button"><Icon name="close" /></button>
        </div>
        <div className="modal-grid one-column">
          <label>
            Ingresa a
            <select className="input-select" onChange={(event) => { setAccountId(Number(event.target.value)); setIsOpeningBalance(false) }} value={accountId}>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
          </label>
          <label>Fecha del ingreso<input onChange={(event) => setOccurredAt(event.target.value)} required type="date" value={occurredAt} /></label>
          <label>Descripción<textarea onChange={(event) => setDescription(event.target.value)} required rows={3} value={description} /></label>
          <label>Valor<input min="1" onChange={(event) => setAmount(event.target.value)} required type="number" value={amount} /></label>
          <label className="checkbox-row opening-balance-check">
            <input checked={isOpeningBalance} disabled={hasOpeningBalance} onChange={(event) => setIsOpeningBalance(event.target.checked)} type="checkbox" />
            <span>
              Definir como saldo inicial (una sola vez por caja)
              {hasOpeningBalance && <small>El saldo inicial de esta caja ya fue definido.</small>}
            </span>
          </label>
          <div className="total-box">
            <span>Total ingresos</span>
            <strong>{formatMoney(Number(amount || 0))}</strong>
          </div>
        </div>
        <div className="modal-foot">
          <button className="ghost" onClick={onClose} type="button">Cancelar</button>
          <button className="primary" type="submit">Guardar ingreso</button>
        </div>
      </form>
    </div>
  )
}


