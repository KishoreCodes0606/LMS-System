import { useRef, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { ROLE_LABEL, useAuth } from '../lib/auth';
import { useMyPhoto } from '../lib/usePhoto';
import { initials } from '../lib/format';
import { Alert, Button, Card, CardHeader, Field, Input, PageHeader, Textarea } from '../components/ui';

export default function ProfilePage() {
  const { user, refresh } = useAuth();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState<string | null>(null);
  const [addressDraft, setAddressDraft] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactMessage, setContactMessage] = useState<string | null>(null);
  const [savingContact, setSavingContact] = useState(false);
  const [emergencyName, setEmergencyName] = useState<string | null>(null);
  const [emergencyRelation, setEmergencyRelation] = useState<string | null>(null);
  const [emergencyPhone, setEmergencyPhone] = useState<string | null>(null);

  const [photoVersion, setPhotoVersion] = useState(0);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoMessage, setPhotoMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const savedPhoto = useMyPhoto(photoVersion);

  if (!user) return null;

  async function uploadPhoto(file: File) {
    setPhotoError(null);
    setPhotoMessage(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setPhotoError('Use a PNG, JPEG or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError('The image must be 2 MB or smaller.');
      return;
    }
    const form = new FormData();
    form.append('photo', file);
    setPhotoBusy(true);
    try {
      await api.post('/users/me/photo', form);
      await refresh();
      setPhotoVersion((value) => value + 1);
      setPhotoMessage('Profile photo saved.');
    } catch (err) {
      setPhotoError((err as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    if (!window.confirm('Remove your profile photo?')) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      await api.del('/users/me/photo');
      await refresh();
      setPhotoVersion((value) => value + 1);
      setPhotoMessage('Profile photo removed.');
    } catch (err) {
      setPhotoError((err as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api.post('/auth/change-password', {
        current_password: data.get('current_password'),
        new_password: data.get('new_password'),
      });
      setMessage('Password changed.');
      form.reset();
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingContact(true);
    setContactError(null);
    setContactMessage(null);
    try {
      await api.patch('/users/me', {
        phone: phoneDraft ?? user?.phone ?? '',
        address: addressDraft ?? user?.address ?? '',
        emergency_contact_name: emergencyName ?? user?.emergency_contact_name ?? '',
        emergency_contact_relation: emergencyRelation ?? user?.emergency_contact_relation ?? '',
        emergency_contact_phone: emergencyPhone ?? user?.emergency_contact_phone ?? '',
      });
      await refresh();
      setEditing(false);
      setPhoneDraft(null);
      setAddressDraft(null);
      setEmergencyName(null);
      setEmergencyRelation(null);
      setEmergencyPhone(null);
      setContactMessage('Contact details saved.');
    } catch (err) {
      setContactError((err as Error).message);
    } finally {
      setSavingContact(false);
    }
  }

  const details: Array<[string, string]> = [
    ['Full name', user.full_name],
    ['Institutional ID', user.institutional_id],
    ['Registration number', user.registration_number ?? 'Not assigned'],
    ['Email', user.email],
    ['Role', ROLE_LABEL[user.role]],
    ['Department', user.department_name ?? '—'],
    ['Programme', user.programme_name ?? '—'],
    ['Batch', user.batch_name ?? '—'],
    ['Section', user.section_name ?? '—'],
    ['Semester', user.semester_number ? String(user.semester_number) : '—'],
  ];

  return (
    <div>
      <PageHeader
        title="Profile"
        description="Your account details, contact information and password."
      />
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Profile photo" subtitle="PNG, JPEG or WebP up to 2 MB. Only you and staff with access can see it." />
            <div className="flex flex-wrap items-center gap-4 p-5">
              {savedPhoto ? (
                <img src={savedPhoto} alt="Your profile photo" className="h-20 w-20 rounded-full object-cover ring-2 ring-slate-200" />
              ) : (
                <div className="grid h-20 w-20 place-items-center rounded-full bg-brand-100 text-lg font-semibold text-brand-700">
                  {initials(user.full_name)}
                </div>
              )}
              <div className="space-y-2">
                {photoError ? <Alert>{photoError}</Alert> : null}
                {photoMessage ? <Alert tone="green">{photoMessage}</Alert> : null}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadPhoto(file);
                    event.target.value = '';
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" loading={photoBusy} onClick={() => fileRef.current?.click()}>
                    {savedPhoto ? 'Replace photo' : 'Upload photo'}
                  </Button>
                  {user.has_photo ? (
                    <Button size="sm" variant="secondary" onClick={() => void removePhoto()} disabled={photoBusy}>
                      Remove
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Account details" subtitle="Managed by the institution. Contact the office to change these." />
            <dl className="divide-y divide-slate-100">
              {details.map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-4 px-5 py-3">
                  <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
                  <dd className="text-right text-sm font-medium text-slate-800">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card>
            <CardHeader
              title="Contact details"
              subtitle="You can change your phone number and address."
              action={
                editing ? null : (
                  <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                    Edit
                  </Button>
                )
              }
            />
            <form onSubmit={saveContact} className="space-y-3 p-5">
              {contactError ? <Alert>{contactError}</Alert> : null}
              {contactMessage ? <Alert tone="green">{contactMessage}</Alert> : null}
              <Field label="Phone number" hint="Include the country code, for example +91 98765 43210.">
                <Input
                  name="phone"
                  value={phoneDraft ?? user.phone ?? ''}
                  onChange={(event) => setPhoneDraft(event.target.value)}
                  disabled={!editing}
                  placeholder="+91 98765 43210"
                  autoComplete="tel"
                />
              </Field>
              <Field label="Address">
                <Textarea
                  name="address"
                  value={addressDraft ?? user.address ?? ''}
                  onChange={(event) => setAddressDraft(event.target.value)}
                  disabled={!editing}
                  placeholder="House, street, city, PIN"
                  maxLength={300}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Emergency contact">
                  <Input
                    value={emergencyName ?? user.emergency_contact_name ?? ''}
                    onChange={(event) => setEmergencyName(event.target.value)}
                    disabled={!editing}
                    placeholder="Full name"
                    maxLength={120}
                  />
                </Field>
                <Field label="Relationship">
                  <Input
                    value={emergencyRelation ?? user.emergency_contact_relation ?? ''}
                    onChange={(event) => setEmergencyRelation(event.target.value)}
                    disabled={!editing}
                    placeholder="Parent, guardian"
                    maxLength={60}
                  />
                </Field>
                <Field label="Contact number">
                  <Input
                    value={emergencyPhone ?? user.emergency_contact_phone ?? ''}
                    onChange={(event) => setEmergencyPhone(event.target.value)}
                    disabled={!editing}
                    placeholder="+91 98765 43210"
                    maxLength={20}
                    autoComplete="tel"
                  />
                </Field>
              </div>
              <p className="text-xs text-slate-500">
                Ask the administrator to correct your name, email, registration number or academic details. You cannot
                change those yourself.
              </p>
              {editing ? (
                <div className="flex gap-2">
                  <Button type="submit" loading={savingContact}>
                    Save changes
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setEditing(false);
                      setPhoneDraft(null);
                      setAddressDraft(null);
                      setEmergencyName(null);
                      setEmergencyRelation(null);
                      setEmergencyPhone(null);
                      setContactError(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              ) : null}
            </form>
          </Card>
        </div>

        <Card>
          <CardHeader title="Change password" subtitle="At least 8 characters. Sessions stay signed in." />
          <form onSubmit={changePassword} className="space-y-3 p-5">
            {error ? <Alert>{error}</Alert> : null}
            {message ? <Alert tone="green">{message}</Alert> : null}
            <Field label="Current password">
              <Input type="password" name="current_password" required autoComplete="current-password" />
            </Field>
            <Field label="New password">
              <Input type="password" name="new_password" minLength={8} required autoComplete="new-password" />
            </Field>
            <Button type="submit" loading={busy}>
              Update password
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
