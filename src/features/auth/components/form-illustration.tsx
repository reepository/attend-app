import Image from 'next/image';
import logoWhite from '@/assets/logo-white.png';

const BENEFITS = [
  {
    title: 'Instant Face Verification',
    description:
      'Clock employees in under a second with contactless facial recognition—no badges, PINs, or queues.',
  },
  {
    title: 'AES-256 Encrypted Biometrics',
    description:
      'Raw photos are never stored as templates; face embeddings are encrypted at rest with AES-256-GCM.',
  },
  {
    title: 'Tamper-Proof Audit Trail',
    description:
      'Eliminate buddy-punching with confidence-scored check-ins and immutable admin activity logs.',
  },
];

export function FormIllustration() {
  return (
    <div className="rounded-2xl w-full h-full relative overflow-hidden bg-mauve-200">
      <span className="absolute top-0 left-1/2 -translate-x-1/2 w-300 h-300 rounded-full bg-mauve-400 dark:bg-mauve-800/60 blur-3xl pointer-events-none will-change-transform" />
      <span className="absolute top-40 left-1/2 -translate-x-1/2 w-300 h-300 rounded-full bg-mauve-700 dark:bg-mauve-900/80 blur-3xl pointer-events-none will-change-transform" />
      <span className="absolute top-80 left-1/2 -translate-x-1/2 w-300 h-300 rounded-full bg-mauve-800 dark:bg-mauve-950/90 blur-3xl pointer-events-none will-change-transform" />
      <span className="absolute top-100 left-1/2 -translate-x-1/2 w-300 h-300 rounded-full bg-mauve-900 dark:bg-black/90 blur-3xl pointer-events-none will-change-transform" />

      <Image preload src={logoWhite} alt="" width={40} className="absolute top-8 left-8 z-20" />

      <div className="absolute left-0 top-0 p-10 w-full h-full text-center flex flex-col items-center justify-end text-white">
        <div className="space-y-4 mb-16">
          <h1 className="text-3xl font-semibold mb-3 text-white">
            Attendance, verified in a glance.
          </h1>
          <p className="text-base max-w-lg text-white/75">
            Fast, tamper-proof biometric check-ins with encrypted face recognition and real-time
            workforce tracking—built for teams that value accuracy and privacy.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-4">
          {BENEFITS.map((benefit) => (
            <div
              key={benefit.title}
              className="p-4 text-left bg-white/40 dark:bg-white/10 dark:border dark:border-white/10 rounded-lg text-white backdrop-blur-sm"
            >
              <div className="space-y-2">
                <h4 className="text-base font-medium text-white">{benefit.title}</h4>
                <p className="text-sm text-white/80 dark:text-white/70">{benefit.description}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
