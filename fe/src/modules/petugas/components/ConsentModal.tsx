import { useRef, useState, type FormEvent } from 'react'
import { applyConsentsToCustomers, discardConsent, enqueueConsent, listConsents, syncNow } from '../../../app/offline/syncEngine'
import type { ConsentMethod } from '../../../app/offline/offlineDb'
import { Icon } from '../../../components/Icon'
import { normalizeColombianPhone } from '../../../utils/locale'
import type { FieldCustomer } from '../data/petugasData'
import { CONSENT_TEXT_VERSION, consentText } from '../data/consentText'
import { SignaturePad, type SignaturePadHandle } from './SignaturePad'

type Props = {
  customer: FieldCustomer
  onClose: () => void
  onSaved: (customer: FieldCustomer, notice: string) => void
  organizationName?: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/**
 * Autorización de datos personales (Ley 1581): el lector lee el texto en voz alta,
 * el suscriptor firma con el dedo (o autoriza de palabra con un testigo) y se guarda
 * el celular o correo. Todo queda primero en el celular; se envía cuando hay señal.
 */
export function ConsentModal({ customer, onClose, onSaved, organizationName }: Props) {
  const [phone, setPhone] = useState(customer.contactPhone ?? '')
  const [email, setEmail] = useState(customer.contactEmail ?? '')
  const [method, setMethod] = useState<ConsentMethod>('signature')
  const [witness, setWitness] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [hasInk, setHasInk] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const padRef = useRef<SignaturePadHandle>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const cleanPhone = phone.trim() ? normalizeColombianPhone(phone) : null
    const cleanEmail = email.trim().toLowerCase()
    if (phone.trim() && !cleanPhone) return setError('El celular debe tener 10 dígitos y empezar por 3.')
    if (cleanEmail && !EMAIL_PATTERN.test(cleanEmail)) return setError('El correo no es válido.')
    if (!cleanPhone && !cleanEmail) return setError('Escriba un celular o un correo.')
    if (!accepted) return setError('Confirme que el suscriptor escuchó el texto y acepta.')
    if (method === 'verbal' && !witness.trim()) return setError('Escriba el nombre del testigo.')

    setSaving(true)
    try {
      const signature = method === 'signature' ? await padRef.current?.toBlob() ?? null : null
      if (method === 'signature' && !signature) {
        setSaving(false)
        return setError('Falta la firma del suscriptor.')
      }
      const queued = await enqueueConsent({
        customer,
        email: cleanEmail || null,
        method,
        phone: cleanPhone,
        signature,
        textVersion: CONSENT_TEXT_VERSION,
        witnessName: witness.trim() || null,
      })
      const summary = await syncNow().catch(() => null)
      const confirmed = summary?.customers.find((item) => item.backendId === customer.backendId && item.contactConsentAt)
      const stillQueued = (await listConsents().catch(() => [])).find((item) => item.clientUuid === queued.clientUuid)

      if (stillQueued?.message && !summary?.offline) {
        // El servidor la rechazó y el suscriptor está presente: se corrige ahora, no se deja atascada.
        await discardConsent(queued.clientUuid)
        setSaving(false)
        return setError(stillQueued.message)
      }
      const saved = confirmed ?? applyConsentsToCustomers([customer], stillQueued ? [stillQueued] : [queued])[0]
      onSaved(saved, confirmed ? 'Autorización guardada.' : 'Autorización guardada en el celular. Se enviará a la oficina cuando haya señal.')
    } catch (failure) {
      setSaving(false)
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar la autorización.')
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form aria-labelledby="consent-title" aria-modal="true" className="modal consent-modal" onSubmit={submit} role="dialog">
        <div className="modal-head">
          <div>
            <h2 id="consent-title">Autorización de datos</h2>
            <p className="muted">Lea este texto en voz alta al suscriptor.</p>
          </div>
          <button aria-label="Cerrar" className="ghost" onClick={onClose} type="button"><Icon name="close" /></button>
        </div>

        <div className="consent-body">
          <blockquote className="consent-text">
            {consentText(customer.name, organizationName).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </blockquote>

          <label>
            Celular (WhatsApp)
            <input autoComplete="off" inputMode="tel" onChange={(event) => setPhone(event.target.value)} placeholder="300 123 4567" type="tel" value={phone} />
          </label>
          <label>
            Correo (opcional)
            <input autoComplete="off" inputMode="email" onChange={(event) => setEmail(event.target.value)} placeholder="usuario@correo.com" type="email" value={email} />
          </label>

          <fieldset className="consent-method">
            <legend>¿Cómo autoriza?</legend>
            <label className="consent-radio"><input checked={method === 'signature'} onChange={() => setMethod('signature')} type="radio" />Firma en pantalla</label>
            <label className="consent-radio"><input checked={method === 'verbal'} onChange={() => setMethod('verbal')} type="radio" />De palabra, con testigo</label>
          </fieldset>

          {method === 'signature' ? (
            <SignaturePad onChange={setHasInk} ref={padRef} />
          ) : (
            <label>
              Nombre del testigo
              <input onChange={(event) => setWitness(event.target.value)} placeholder="Nombre completo" value={witness} />
            </label>
          )}

          <label className="consent-radio">
            <input checked={accepted} onChange={(event) => setAccepted(event.target.checked)} type="checkbox" />
            El suscriptor escuchó el texto y acepta.
          </label>
          {error && <p className="field-error" role="alert">{error}</p>}
        </div>

        <div className="modal-foot">
          <button className="ghost" onClick={onClose} type="button">Cancelar</button>
          <button className="primary" disabled={saving || (method === 'signature' && !hasInk)} type="submit">{saving ? 'Guardando…' : 'Autorizo y guardar'}</button>
        </div>
      </form>
    </div>
  )
}
