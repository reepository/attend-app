'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  ExternalLink,
  Globe,
  MapPin,
  Radar,
  Volume2,
} from 'lucide-react';
import { updateOfficeSettings, wipeEverything } from '@/features/settings/actions/settings';
import { HolidaysCard } from '@/features/settings/components/holidays-card';
import { fetchApiJson } from '@/lib/api-client';
import type { EffectiveOfficeSettings } from '@/lib/settings';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Banner, BannerDescription, BannerTitle } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';

interface SettingsApiResponse {
  settings: EffectiveOfficeSettings;
  businessTz: string;
  kioskToken: string;
  isSuperAdmin: boolean;
}

const AUDIO_MODE_LABELS: Record<EffectiveOfficeSettings['audioMode'], string> = {
  CHIMES_ONLY: 'Chimes only',
  CHIMES_AND_VOICE: 'Chimes + Voice',
  CUSTOM_AUDIO_FILES: 'Custom audio',
  SILENT_VISUAL_ONLY: 'Silent',
};

const AUDIO_MODE_OPTIONS: Record<EffectiveOfficeSettings['audioMode'], string> = {
  CHIMES_ONLY: 'Chimes Only (Web Audio)',
  CHIMES_AND_VOICE: 'Chimes + Spoken Voice (TTS)',
  CUSTOM_AUDIO_FILES: 'Custom Audio Files (/public/audio)',
  SILENT_VISUAL_ONLY: 'Silent (Visual Banners Only)',
};

const EARLY_CLOCKOUT_OPTIONS: Record<EffectiveOfficeSettings['earlyClockoutPolicy'], string> = {
  ALLOW_AND_FLAG: 'Allow & Flag for Review',
  REQUIRE_ADMIN: 'Require Admin Override',
};

const SPOOF_POLICY_OPTIONS: Record<EffectiveOfficeSettings['spoofPolicy'], string> = {
  ALLOW_AND_FLAG: 'Allow & Flag for Review',
  STRICT_BLOCK: 'Strict Block (Reject Immediately)',
};

export function SettingsClient() {
  const router = useRouter();
  const qc = useQueryClient();

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['office-settings'],
    queryFn: ({ signal }) => fetchApiJson<SettingsApiResponse>('/api/settings', undefined, signal),
  });

  const [officeName, setOfficeName] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [radiusMeters, setRadiusMeters] = useState('100');
  const [maxGPSAccuracyMeters, setMaxGPSAccuracyMeters] = useState('100');
  const [allowedIpCidrs, setAllowedIpCidrs] = useState('');
  const [audioMode, setAudioMode] = useState<EffectiveOfficeSettings['audioMode']>('CHIMES_ONLY');
  const [earlyClockoutPolicy, setEarlyClockoutPolicy] =
    useState<EffectiveOfficeSettings['earlyClockoutPolicy']>('ALLOW_AND_FLAG');
  const [spoofPolicy, setSpoofPolicy] =
    useState<EffectiveOfficeSettings['spoofPolicy']>('ALLOW_AND_FLAG');
  const [minAntispoofPercent, setMinAntispoofPercent] = useState('65');
  const [geofenceEnabled, setGeofenceEnabled] = useState(true);

  const [geoStatus, setGeoStatus] = useState('');
  const [copiedKiosk, setCopiedKiosk] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveBanner, setSaveBanner] = useState<{ text: string; isError: boolean } | null>(null);

  const [wipeOpen, setWipeOpen] = useState(false);
  const [wipeConfirmation, setWipeConfirmation] = useState('');
  const [wiping, setWiping] = useState(false);
  const [wipeError, setWipeError] = useState<string | null>(null);

  const [syncedData, setSyncedData] = useState<SettingsApiResponse | undefined>(undefined);
  if (data && data !== syncedData) {
    setSyncedData(data);
    const s = data.settings;
    setOfficeName(s.officeName);
    setLatitude(s.latitude !== null ? String(s.latitude) : '');
    setLongitude(s.longitude !== null ? String(s.longitude) : '');
    setRadiusMeters(String(s.radiusMeters));
    setMaxGPSAccuracyMeters(String(s.maxGPSAccuracyMeters));
    setAllowedIpCidrs(s.allowedIpCidrs);
    setAudioMode(s.audioMode);
    setEarlyClockoutPolicy(s.earlyClockoutPolicy);
    setSpoofPolicy(s.spoofPolicy);
    setMinAntispoofPercent(String(Math.round(s.minAntispoofScore * 100)));
    setGeofenceEnabled(s.geofenceEnabled);
  }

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
    if (!data?.kioskToken) return;
    const path = `/check-in/kiosk?token=${encodeURIComponent(data.kioskToken)}`;
    await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
    setCopiedKiosk(true);
    setTimeout(() => setCopiedKiosk(false), 1500);
  };

  const handleSaveSettings = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setSaveBanner(null);

    const fd = new FormData();
    fd.set('officeName', officeName);
    fd.set('latitude', latitude);
    fd.set('longitude', longitude);
    fd.set('radiusMeters', radiusMeters);
    fd.set('maxGPSAccuracyMeters', maxGPSAccuracyMeters);
    fd.set('allowedIpCidrs', allowedIpCidrs);
    fd.set('audioMode', audioMode);
    fd.set('earlyClockoutPolicy', earlyClockoutPolicy);
    fd.set('spoofPolicy', spoofPolicy);
    fd.set('minAntispoofPercent', minAntispoofPercent);
    if (geofenceEnabled) {
      fd.set('geofenceEnabled', 'true');
    }

    const { error: actionError } = await updateOfficeSettings(fd);
    setSaving(false);

    if (actionError) {
      setSaveBanner({ text: actionError.message, isError: true });
      return;
    }

    setSaveBanner({ text: 'Office settings saved successfully.', isError: false });
    await qc.invalidateQueries({ queryKey: ['office-settings'] });
  };

  const handleWipeEverything = async () => {
    setWiping(true);
    setWipeError(null);

    const fd = new FormData();
    fd.set('confirmation', wipeConfirmation);
    const { error: actionError } = await wipeEverything(fd);
    if (actionError) {
      setWipeError(actionError.message);
      setWiping(false);
      return;
    }

    setWipeOpen(false);
    qc.clear();
    router.push('/setup');
    router.refresh();
  };

  const summaryCards = [
    {
      label: 'Geofence',
      value: data?.settings.geofenceEnabled ? 'Enabled' : 'Disabled',
      icon: MapPin,
    },
    {
      label: 'Allowed radius',
      value: data ? `${data.settings.radiusMeters}m` : '—',
      icon: Radar,
    },
    {
      label: 'Audio mode',
      value: data ? AUDIO_MODE_LABELS[data.settings.audioMode] : '—',
      icon: Volume2,
    },
    {
      label: 'Business timezone',
      value: data?.businessTz ?? '—',
      icon: Globe,
    },
  ];

  const kioskToken = data?.kioskToken ?? '';
  const isSuperAdmin = data?.isSuperAdmin ?? false;

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.label}>
              <CardHeader>
                <CardDescription>{item.label}</CardDescription>
                {isPending ? (
                  <Skeleton className="h-8 w-28" />
                ) : (
                  <CardTitle className="truncate text-2xl font-semibold tabular-nums">
                    {item.value}
                  </CardTitle>
                )}
                <CardAction>
                  <Icon className="size-4 text-muted-foreground" />
                </CardAction>
              </CardHeader>
            </Card>
          );
        })}
      </div>

      {isError && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>Unable to load settings</AlertTitle>
          <AlertDescription>
            {error instanceof Error ? error.message : 'Failed to load office settings.'}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Office geofence, audio &amp; attendance policy</CardTitle>
            <CardDescription>
              Configure the physical office boundary, optional Wi-Fi IP allowlist, and kiosk audio
              feedback.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            {saveBanner && (
              <Banner
                variant={saveBanner.isError ? 'destructive' : 'default'}
                onClose={() => setSaveBanner(null)}
              >
                {saveBanner.isError ? (
                  <AlertCircle className="size-4" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                <BannerTitle>{saveBanner.isError ? 'Unable to save' : 'Saved'}</BannerTitle>
                <BannerDescription>{saveBanner.text}</BannerDescription>
              </Banner>
            )}

            {isPending ? (
              <div className="space-y-4">
                <Skeleton className="h-9 w-full" />
                <div className="grid grid-cols-2 gap-4">
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-9 w-full" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-9 w-full" />
                </div>
                <Skeleton className="h-9 w-full" />
              </div>
            ) : (
              <form id="officeSettingsForm" onSubmit={handleSaveSettings} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="officeName">Office name</Label>
                  <Input
                    id="officeName"
                    name="officeName"
                    type="text"
                    value={officeName}
                    onChange={(e) => setOfficeName(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="latitude">Office latitude</Label>
                      <Input
                        id="latitude"
                        name="latitude"
                        type="number"
                        step="any"
                        value={latitude}
                        onChange={(e) => setLatitude(e.target.value)}
                        placeholder="-6.9175"
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="longitude">Office longitude</Label>
                      <Input
                        id="longitude"
                        name="longitude"
                        type="number"
                        step="any"
                        value={longitude}
                        onChange={(e) => setLongitude(e.target.value)}
                        placeholder="107.6191"
                        required
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleUseCurrentLocation}
                    >
                      <Crosshair className="size-4" />
                      <span>Use current browser location</span>
                    </Button>
                    {geoStatus && (
                      <span className="text-xs text-muted-foreground">{geoStatus}</span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="radiusMeters">Allowed radius (meters)</Label>
                    <Input
                      id="radiusMeters"
                      name="radiusMeters"
                      type="number"
                      min={10}
                      max={10000}
                      value={radiusMeters}
                      onChange={(e) => setRadiusMeters(e.target.value)}
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="maxGPSAccuracyMeters">Max GPS accuracy (meters)</Label>
                    <Input
                      id="maxGPSAccuracyMeters"
                      name="maxGPSAccuracyMeters"
                      type="number"
                      min={10}
                      max={5000}
                      value={maxGPSAccuracyMeters}
                      onChange={(e) => setMaxGPSAccuracyMeters(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="allowedIpCidrs">Office IP / CIDR allowlist (optional)</Label>
                  <Input
                    id="allowedIpCidrs"
                    name="allowedIpCidrs"
                    type="text"
                    value={allowedIpCidrs}
                    onChange={(e) => setAllowedIpCidrs(e.target.value)}
                    placeholder="203.0.113.10, 198.51.100.0/24"
                  />
                  <p className="text-xs text-muted-foreground">
                    Comma-separated public office router IPs or CIDRs. Useful as an indoor Wi-Fi
                    fallback when GPS is weak.
                  </p>
                </div>

                <Separator />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="audioMode">Audio feedback mode</Label>
                    <Select
                      items={AUDIO_MODE_OPTIONS}
                      value={audioMode}
                      onValueChange={(val) => {
                        if (val) setAudioMode(val as EffectiveOfficeSettings['audioMode']);
                      }}
                    >
                      <SelectTrigger id="audioMode" className="h-9 w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {Object.entries(AUDIO_MODE_OPTIONS).map(([val, label]) => (
                            <SelectItem key={val} value={val}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="earlyClockoutPolicy">Early clock-out policy</Label>
                    <Select
                      items={EARLY_CLOCKOUT_OPTIONS}
                      value={earlyClockoutPolicy}
                      onValueChange={(val) => {
                        if (val) {
                          setEarlyClockoutPolicy(
                            val as EffectiveOfficeSettings['earlyClockoutPolicy']
                          );
                        }
                      }}
                    >
                      <SelectTrigger id="earlyClockoutPolicy" className="h-9 w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {Object.entries(EARLY_CLOCKOUT_OPTIONS).map(([val, label]) => (
                            <SelectItem key={val} value={val}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="spoofPolicy">Anti-spoofing policy</Label>
                    <Select
                      items={SPOOF_POLICY_OPTIONS}
                      value={spoofPolicy}
                      onValueChange={(val) => {
                        if (val) {
                          setSpoofPolicy(val as EffectiveOfficeSettings['spoofPolicy']);
                        }
                      }}
                    >
                      <SelectTrigger id="spoofPolicy" className="h-9 w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {Object.entries(SPOOF_POLICY_OPTIONS).map(([val, label]) => (
                            <SelectItem key={val} value={val}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      Allow &amp; Flag still blocks frozen frames and obvious spoofs (&lt;30%), while
                      flagging borderline scores for admin review in Logs.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="minAntispoofPercent">Anti-spoof threshold (%)</Label>
                    <Input
                      id="minAntispoofPercent"
                      name="minAntispoofPercent"
                      type="number"
                      min={30}
                      max={95}
                      value={minAntispoofPercent}
                      onChange={(e) => setMinAntispoofPercent(e.target.value)}
                      required
                    />
                    <p className="text-xs text-muted-foreground">
                      Punches scoring below this percentage are flagged or blocked depending on
                      policy (recommended: 60–70%).
                    </p>
                  </div>
                </div>

                <label
                  htmlFor="geofenceEnabled"
                  className="flex items-start gap-2.5 pt-1 text-sm text-foreground cursor-pointer select-none"
                >
                  <Checkbox
                    id="geofenceEnabled"
                    checked={geofenceEnabled}
                    onCheckedChange={(checked) => setGeofenceEnabled(checked === true)}
                    className="mt-0.5"
                  />
                  <span>Enable mandatory office geofencing for non-exempt employees</span>
                </label>
              </form>
            )}
          </CardContent>

          <CardFooter className="justify-end">
            <Button type="submit" form="officeSettingsForm" disabled={saving || isPending}>
              {saving ? 'Saving...' : 'Save settings'}
            </Button>
          </CardFooter>
        </Card>

        <Card className="xl:col-span-1">
          <CardHeader>
            <CardTitle>Shared kiosk scanner</CardTitle>
            <CardDescription>
              Open this URL on a wall-mounted tablet or lobby laptop for 1:N employee check-in.
            </CardDescription>
            <CardAction>
              {!isPending && (
                <Badge variant={kioskToken ? 'default' : 'outline'}>
                  {kioskToken ? 'Configured' : 'Not set'}
                </Badge>
              )}
            </CardAction>
          </CardHeader>

          <CardContent className="space-y-4 text-sm">
            {isPending ? (
              <div className="space-y-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : kioskToken ? (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Kiosk URL</Label>
                  <div className="rounded-lg border border-border bg-muted/40 p-2.5 font-mono text-xs text-foreground break-all">
                    /check-in/kiosk?token={kioskToken}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    nativeButton={false}
                    render={
                      <a
                        href={`/check-in/kiosk?token=${encodeURIComponent(kioskToken)}`}
                        target="_blank"
                        rel="noreferrer"
                      />
                    }
                  >
                    <ExternalLink className="size-4" />
                    <span>Open kiosk</span>
                  </Button>
                  <Button type="button" variant="outline" onClick={handleCopyKiosk}>
                    {copiedKiosk ? <Check className="size-4" /> : <Copy className="size-4" />}
                    <span>{copiedKiosk ? 'Copied' : 'Copy URL'}</span>
                  </Button>
                </div>
              </div>
            ) : (
              <Alert>
                <AlertTriangle />
                <AlertTitle>Kiosk token not configured</AlertTitle>
                <AlertDescription>
                  Set <code>KIOSK_ACCESS_TOKEN</code> in <code>.env</code> to enable shared kiosk
                  check-in.
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      </div>

      <HolidaysCard />

      {isSuperAdmin && (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="text-destructive">Danger zone — Factory reset</CardTitle>
            <CardDescription>
              Permanently deletes all attendance logs, shifts, employees, encrypted face embeddings,
              settings, and admin accounts, returning the app to the initial <code>/setup</code>{' '}
              screen.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {wipeError && (
              <Banner variant="destructive" onClose={() => setWipeError(null)}>
                <AlertCircle className="size-4" />
                <BannerTitle>Reset blocked</BannerTitle>
                <BannerDescription>{wipeError}</BannerDescription>
              </Banner>
            )}

            <AlertDialog
              open={wipeOpen}
              onOpenChange={(nextOpen) => {
                setWipeOpen(nextOpen);
                if (!nextOpen) {
                  setWipeConfirmation('');
                  setWipeError(null);
                }
              }}
            >
              <AlertDialogTrigger render={<Button type="button" variant="destructive" />}>
                <AlertTriangle className="size-4" />
                <span>Wipe everything</span>
              </AlertDialogTrigger>

              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Factory reset the entire system?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This permanently deletes all attendance logs, shifts, employees, encrypted face
                    embeddings, settings, and admin accounts. This action cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>

                <div className="space-y-2">
                  <Label htmlFor="wipeConfirmation">
                    Type <code className="font-semibold text-destructive">WIPE EVERYTHING</code> to
                    confirm
                  </Label>
                  <Input
                    id="wipeConfirmation"
                    type="text"
                    autoComplete="off"
                    value={wipeConfirmation}
                    onChange={(e) => setWipeConfirmation(e.target.value)}
                    placeholder="WIPE EVERYTHING"
                  />
                </div>

                <AlertDialogFooter>
                  <AlertDialogCancel disabled={wiping}>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    disabled={wiping || wipeConfirmation.trim() !== 'WIPE EVERYTHING'}
                    onClick={() => void handleWipeEverything()}
                  >
                    {wiping ? 'Wiping…' : 'Wipe everything'}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
