import { cn } from './ui';

/** Institutional identity used across the app and generated documents. */
export const INSTITUTION_NAME = 'Bengal College of Engineering and Technology';
export const INSTITUTION_LOCATION = 'Durgapur, West Bengal';
export const INSTITUTION_SHORT = 'BCET, Durgapur';
export const APP_NAME = 'SmartLearn';

interface BCETLogoProps {
  /** Rendered height in pixels. The width follows the original aspect ratio. */
  height?: number;
  /** Optional fixed width in pixels. Leave out to keep the aspect ratio. */
  width?: number;
  className?: string;
  loading?: 'eager' | 'lazy';
}

/** The supplied official crest, stored in one place: `client/public/assets`. */
const SOURCE = '/assets/bcet-logo.png';

/** Natural size of the supplied file, used for the intrinsic image attributes. */
const INTRINSIC = { width: 220, height: 229 };

/**
 * One shared renderer for the official BCET logo. The artwork is never cropped,
 * stretched or recoloured: `object-contain` keeps the original proportions.
 */
export function BCETLogo({ height = 40, width, className, loading = 'eager' }: BCETLogoProps) {
  return (
    <img
      src={SOURCE}
      alt="BCET Official Logo"
      width={width ?? INTRINSIC.width}
      height={INTRINSIC.height}
      loading={loading}
      decoding="async"
      className={cn('block max-w-full object-contain', className)}
      style={{ height: `${height}px`, width: width ? `${width}px` : 'auto' }}
    />
  );
}
