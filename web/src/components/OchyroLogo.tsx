interface OchyroLogoProps {
  className?: string;
}

/**
 * Custom geometric brand mark for Ochyro (Greek: Stronghold / Fortress):
 * Concentric octagonal citadel walls with a guarded left airlock gate
 * and a solid protected inner vault core accented in burnt orange.
 */
export function OchyroLogo({ className = 'size-6' }: OchyroLogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Outer octagonal fortress wall with left airlock opening */}
      <path
        d="M4.2 12.2L10.2 4H21.8L28 10.2V21.8L21.8 28H10.2L4.2 19.8"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Inner concentric citadel ring */}
      <polygon
        points="12.6,8.5 19.4,8.5 23.5,12.6 23.5,19.4 19.4,23.5 12.6,23.5 8.5,19.4 8.5,12.6"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
        opacity="0.72"
      />
      {/* Protected inner vault core (burnt-orange precision keystone) */}
      <rect x="13.5" y="13.5" width="5" height="5" rx="1.25" className="fill-primary" />
      {/* Guarded airlock threshold tick */}
      <line
        x1="3"
        y1="16"
        x2="7.2"
        y2="16"
        className="stroke-primary"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}
