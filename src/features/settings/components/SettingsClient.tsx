'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { updateOfficeSettings, wipeEverything } from '@/features/settings/actions/settings';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Form,
  FormField,
  FormFieldDescription,
  FormInput,
  FormLabel,
} from '@/components/ui/form';
import type { EffectiveOfficeSettings } from '@/lib/settings';

export function SettingsClient({
  settings,
  businessTz,
  kioskToken,
  isSuperAdmin,
}: {
  settings: EffectiveOfficeSettings;
  businessTz: string;
  kioskToken: string;
  isSuperAdmin: boolean;
}) {
  const router = useRouter();
  const [latitude, setLatitude] = useState(
    settings.latitude !== null ? String(settings.latitude) : ''
  );
  const [longitude, setLongitude] = useState(
    settings.longitude !== null ? String(settings.longitude) : ''
  );
  const [geoStatus, setGeoStatus] = useState('');
  const [copiedKiosk, setCopiedKiosk] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const [wiping, setWiping] = useState(false);
  const [wipeError, setWipeError] = useState('');

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setGeoStatus('Geolocation is not supported in this browser.');
      return;
    }

    setGeoStatus('Acquiring GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setGeoStatus(`Captured (±${Math.round(pos.coords.accuracy)}m accuracy)`);
      },
      (err) => {
        setGeoStatus(`Error: ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleCopyKiosk = async () => {
    const path = `/check-in/kiosk?token=${encodeURIComponent(kioskToken)}`;
    await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
    setCopiedKiosk(true);
    setTimeout(() => setCopiedKiosk(false), 1500);
  };

  const handleSaveSettings = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setSaveFeedback(null);

    const fd = new FormData(e.currentTarget);
    const { error } = await updateOfficeSettings(fd);
    setSaving(false);

    if (error) {
      setSaveFeedback({ text: error.message, isError: true });
      return;
    }

    setSaveFeedback({ text: 'Office settings saved successfully.', isError: false });
    router.refresh();
  };

  const handleWipeEverything = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setWiping(true);
    setWipeError('');

    const fd = new FormData(e.currentTarget);
    const { error } = await wipeEverything(fd);
    if (error) {
      setWipeError(error.message);
      setWiping(false);
      return;
    }

    router.push('/setup');
    router.refresh();
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 p-5 items-start">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Office Geofence, Audio &amp; Attendance Policy</CardTitle>
          <CardDescription>
            Configure the physical office boundary, optional Wi-Fi IP allowlist, and kiosk audio
            feedback.
          </CardDescription>
        </CardHeader>

        {saveFeedback && (
          <div
            className={
              saveFeedback.isError
                ? 'mx-6 mb-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600'
                : 'mx-6 mb-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700'
            }
          >
            {saveFeedback.text}
          </div>
        )}

        <CardContent>
          <Form id="officeSettingsForm" onSubmit={handleSaveSettings}>
            <FormField>
              <FormLabel htmlFor="officeName">Office Name</FormLabel>
              <FormInput
                id="officeName"
                name="officeName"
                type="text"
                defaultValue={settings.officeName}
                required
              />
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField>
                <FormLabel htmlFor="latitude">Office Latitude</FormLabel>
                <FormInput
                  id="latitude"
                  name="latitude"
                  type="number"
                  step="any"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  placeholder="-6.9175"
                  required
                />
              </FormField>

              <FormField>
                <FormLabel htmlFor="longitude">Office Longitude</FormLabel>
                <FormInput
                  id="longitude"
                  name="longitude"
                  type="number"
                  step="any"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  placeholder="107.6191"
                  required
                />
              </FormField>
            </div>

            <div className="flex items-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleUseCurrentLocation}
              >
                Use My Current Browser Location
              </Button>
              {geoStatus && <span className="ml-3 text-xs text-muted-foreground">{geoStatus}</span>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <FormField>
                <FormLabel htmlFor="radiusMeters">Allowed Radius (meters)</FormLabel>
                <FormInput
                  id="radiusMeters"
                  name="radiusMeters"
                  type="number"
                  min={10}
                  max={10000}
                  defaultValue={settings.radiusMeters}
                  required
                />
              </FormField>

              <FormField>
                <FormLabel htmlFor="maxGPSAccuracyMeters">Max GPS Accuracy (meters)</FormLabel>
                <FormInput
                  id="maxGPSAccuracyMeters"
                  name="maxGPSAccuracyMeters"
                  type="number"
                  min={10}
                  max={5000}
                  defaultValue={settings.maxGPSAccuracyMeters}
                  required
                />
              </FormField>
            </div>

            <FormField>
              <FormLabel htmlFor="allowedIpCidrs">Office IP / CIDR Allowlist (Optional)</FormLabel>
              <FormInput
                id="allowedIpCidrs"
                name="allowedIpCidrs"
                type="text"
                defaultValue={settings.allowedIpCidrs}
                placeholder="203.0.113.10, 198.51.100.0/24"
              />
              <FormFieldDescription>
                Comma-separated public office router IPs or CIDRs. Useful as an indoor Wi-Fi fallback
                when GPS is weak.
              </FormFieldDescription>
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField>
                <FormLabel htmlFor="audioMode">Audio Feedback Mode</FormLabel>
                <select
                  id="audioMode"
                  name="audioMode"
                  defaultValue={settings.audioMode}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="CHIMES_ONLY">Chimes Only (Web Audio)</option>
                  <option value="CHIMES_AND_VOICE">Chimes + Spoken Voice (TTS)</option>
                  <option value="CUSTOM_AUDIO_FILES">Custom Audio Files (/public/audio)</option>
                  <option value="SILENT_VISUAL_ONLY">Silent (Visual Banners Only)</option>
                </select>
              </FormField>

              <FormField>
                <FormLabel htmlFor="earlyClockoutPolicy">Early Clock-Out Policy</FormLabel>
                <select
                  id="earlyClockoutPolicy"
                  name="earlyClockoutPolicy"
                  defaultValue={settings.earlyClockoutPolicy}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="ALLOW_AND_FLAG">Allow &amp; Flag for Review</option>
                  <option value="REQUIRE_ADMIN">Require Admin Override</option>
                </select>
              </FormField>
            </div>

            <FormField>
              <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer pt-1">
                <input
                  id="geofenceEnabled"
                  name="geofenceEnabled"
                  type="checkbox"
                  value="true"
                  defaultChecked={settings.geofenceEnabled}
                  className="size-4 rounded border-input"
                />
                <span>Enable mandatory office geofencing for non-exempt employees</span>
              </label>
            </FormField>
          </Form>
        </CardContent>

        <CardFooter>
          <Button type="submit" form="officeSettingsForm" disabled={saving}>
            {saving ? 'Saving...' : 'Save Settings'}
          </Button>
        </CardFooter>
      </Card>

      <Card className="xl:col-span-1">
        <CardHeader>
          <CardTitle>Shared Kiosk Scanner</CardTitle>
          <CardDescription>
            Open this URL on a wall-mounted tablet or lobby laptop for 1:N employee check-in.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4 text-sm">
          <div className="rounded-lg bg-muted p-3">
            <div className="text-xs text-muted-foreground">Business Timezone</div>
            <div className="font-medium text-foreground mt-0.5">{businessTz}</div>
          </div>

          {kioskToken ? (
            <div className="space-y-2">
              <div className="text-xs text-muted-foreground">Kiosk URL</div>
              <div className="rounded-lg border border-border bg-background p-2.5 text-xs text-foreground break-all">
                /check-in/kiosk?token={kioskToken}
              </div>
              <div className="flex gap-2">
                <a
                  href={`/check-in/kiosk?token=${encodeURIComponent(kioskToken)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  Open Kiosk Mode
                </a>
                <Button type="button" variant="outline" size="sm" onClick={handleCopyKiosk}>
                  {copiedKiosk ? 'Copied!' : 'Copy Kiosk URL'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <code>KIOSK_ACCESS_TOKEN</code> is not set in <code>.env</code> yet. Set it to enable
              shared kiosk check-in.
            </div>
          )}
        </CardContent>
      </Card>

      {isSuperAdmin && (
        <Card className="xl:col-span-3 border-red-300">
          <CardHeader>
            <CardTitle className="text-red-700">Danger Zone — Factory Reset</CardTitle>
            <CardDescription>
              Permanently deletes all attendance logs, shifts, employees, encrypted face embeddings,
              settings, and admin accounts, returning the app to the initial <code>/setup</code>{' '}
              screen.
            </CardDescription>
          </CardHeader>

          {wipeError && (
            <div className="mx-6 mb-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">
              {wipeError}
            </div>
          )}

          <CardContent>
            <form
              onSubmit={handleWipeEverything}
              className="flex flex-col sm:flex-row sm:items-end gap-3"
            >
              <div className="flex-1 max-w-sm">
                <label
                  htmlFor="wipeConfirmation"
                  className="block text-xs font-medium text-foreground mb-1"
                >
                  Type <code className="font-bold text-red-600">WIPE EVERYTHING</code> to confirm
                </label>
                <input
                  id="wipeConfirmation"
                  name="confirmation"
                  type="text"
                  required
                  autoComplete="off"
                  placeholder="WIPE EVERYTHING"
                  className="h-10 w-full rounded-md border border-red-300 bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              <Button type="submit" variant="destructive" disabled={wiping}>
                {wiping ? 'Wiping...' : 'Wipe Everything'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

