import { Camera } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Avatar } from '../components/Avatar';
import { confirmAction } from '../lib/confirm';
import { Segmented } from '../components/motion';
import { DeepPanel } from '../components/parts';
import { Alert, Button, Field, Input, Textarea } from '../components/ui';
import { api, setToken } from '../lib/api';
import { ROLE_LABEL, useAuth } from '../lib/auth';
import { setTheme, useTheme } from '../lib/theme';
import { useMyPhoto } from '../lib/usePhoto';

export default function ProfilePage() {
  const { user, refresh } = useAuth();
  const { choice } = useTheme();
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
    if (!(await confirmAction({ title: 'Remove your photo?', action: 'Remove', danger: true }))) return;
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
      const changed = await api.post<{ token: string }>('/auth/change-password', {
        current_password: data.get('current_password'),
        new_password: data.get('new_password'),
      });
      setToken(changed.token);
      setMessage('Password changed. Other devices are signed out.');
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

  const details = (
    [
      ['Roll number', user.institutional_id],
      ['Registration number', user.registration_number],
      ['Department', user.department_name],
      ['Programme', user.programme_name],
      ['Batch', user.batch_name],
      ['Section', user.section_name],
      ['Semester', user.semester_number],
    ] as Array<[string, string | number | null | undefined]>
  ).filter(([, value]) => value);

  return (
    <div className="mx-auto max-w-5xl">
      <DeepPanel className="aurora">
        <div className="flex flex-wrap items-center gap-6">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={photoBusy} aria-label={savedPhoto ? 'Change photo' : 'Add a photo'} className="group relative rounded-full">
            {savedPhoto ? <img src={savedPhoto} alt="" className="h-28 w-28 rounded-full object-cover ring-4 ring-white/20" /> : <Avatar name={user.full_name} className="h-28 w-28 text-3xl! ring-4 ring-white/20" />}
            <span className="absolute bottom-0 right-0 grid h-10 w-10 place-items-center rounded-full bg-white text-[#1b2a78] shadow-lift transition group-hover:scale-110" aria-hidden>
              <Camera size={18} />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{user.full_name}</h1>
            <p className="mt-1 break-words text-on-deep">
              {ROLE_LABEL[user.role]}, {user.email}
            </p>
            {user.has_photo ? (
              <button type="button" onClick={() => void removePhoto()} disabled={photoBusy} className="mt-2 min-h-9 text-sm text-on-deep underline-offset-4 hover:text-white hover:underline">
                Remove photo
              </button>
            ) : (
              <p className="mt-2 text-sm text-on-deep-soft">Add a PNG, JPEG or WebP photo, up to 2 MB.</p>
            )}
          </div>
        </div>
        <dl className="mt-7 grid grid-cols-2 gap-x-8 gap-y-4 border-t border-white/15 pt-6 sm:grid-cols-3 lg:grid-cols-4">
          {details.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-on-deep-soft">{label}</dt>
              <dd className="mt-0.5 break-words text-sm font-medium">{value}</dd>
            </div>
          ))}
        </dl>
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
      </DeepPanel>
      <div className="mt-4 space-y-2">
        {photoError ? <Alert>{photoError}</Alert> : null}
        {photoMessage ? <Alert tone="green">{photoMessage}</Alert> : null}
      </div>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[1.5fr_1fr]">
        <section className="sheet p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Contact details</h2>
              <p className="text-xs text-muted">The office corrects anything shown above.</p>
            </div>
            {editing ? null : (
              <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
          </div>
            <form onSubmit={saveContact} className="mt-4 space-y-4">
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
        </section>

        <div className="space-y-5">
        <section className="sheet p-6">
          <h2 className="font-semibold">Appearance</h2>
          <p className="mb-4 text-xs text-muted">Saved on this device. Printed pages are always light.</p>
          <Segmented
            id="theme"
            label="Theme"
            value={choice}
            onChange={setTheme}
            options={[
              { id: 'light', label: 'Light' },
              { id: 'dark', label: 'Dark' },
              { id: 'device', label: 'Same as device' },
            ]}
          />
        </section>
        <section className="sheet p-6">
          <h2 className="font-semibold">Password</h2>
          <p className="text-xs text-muted">Changing it signs you out on other devices.</p>
          <form onSubmit={changePassword} className="mt-4 space-y-4">
            {error ? <Alert>{error}</Alert> : null}
            {message ? <Alert tone="green">{message}</Alert> : null}
            <Field label="Current password">
              <Input type="password" name="current_password" required autoComplete="current-password" />
            </Field>
            <Field label="New password" hint="At least 8 characters.">
              <Input type="password" name="new_password" minLength={8} required autoComplete="new-password" />
            </Field>
            <Button type="submit" loading={busy}>
              Change password
            </Button>
          </form>
        </section>
        </div>
      </div>
    </div>
  );
}
