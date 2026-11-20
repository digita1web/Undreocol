import { useState } from 'react'
import { Badge } from '../../../components/Badge'
import { PageHeader } from '../../../components/PageHeader'
import type { FieldProfile } from '../data/petugasData'
import { statusLabel } from '../../../utils/locale'
import { ChangePasswordForm } from '../../../components/ChangePasswordForm'

type FieldProfilePageProps = {
  profile: FieldProfile
}

export function FieldProfilePage({ profile }: FieldProfilePageProps) {
  const [passwordChanged, setPasswordChanged] = useState(false)

  return (
    <>
      <PageHeader subtitle="La cuenta la crea y administra el administrador del acueducto." title="Mi perfil" />
      <div className="field-profile-clean read-only-profile">
        <section className="panel field-profile-summary">
          <div className="field-profile-photo">
            {profile.photo ? <img alt={profile.name} src={profile.photo} /> : <span>{profile.avatar}</span>}
          </div>
          <div>
            <h2>{profile.name}</h2>
            <p>{profile.role}</p>
            <div className="profile-chip-row">
              <Badge status={profile.status} />
              <span>{statusLabel(profile.gender)}</span>
              <span>{profile.area}</span>
            </div>
          </div>
        </section>

        <section className="panel account-panel">
          <div className="panel-title">
            <div>
              <h3>Datos de la cuenta</h3>
              <p>Si necesita cambiar nombre, celular o zona, pídaselo a la administración.</p>
            </div>
          </div>
          <dl className="profile-readonly-list">
            <div><dt>Nombre completo</dt><dd>{profile.name}</dd></div>
            <div><dt>Usuario</dt><dd>{profile.username}</dd></div>
            <div><dt>Celular</dt><dd>{profile.phone}</dd></div>
            <div><dt>Zona asignada</dt><dd>{profile.area}</dd></div>
            <div><dt>Género</dt><dd>{statusLabel(profile.gender)}</dd></div>
          </dl>
        </section>
        <section className="panel account-panel">
          <div className="panel-title">
            <div>
              <h3>Cambiar contraseña</h3>
              <p>Si la olvida, la administración puede generarle una temporal.</p>
            </div>
          </div>
          {passwordChanged && <p className="inline-note">Contraseña actualizada.</p>}
          <ChangePasswordForm onChanged={() => setPasswordChanged(true)} />
        </section>
      </div>
    </>
  )
}
