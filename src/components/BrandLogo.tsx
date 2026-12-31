/**
 * Precision vector brand mark & full wordmark lockup matching the custom
 * curved orange wing "F" emblem (#FE6502) paired with geometric "PDF".
 */

interface BrandMarkProps {
  className?: string;
  color?: string;
}

export function BrandMark({ className = 'h-6 w-auto', color = '#FE6502' }: BrandMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 54 68"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M 52.8 0.4 C 29.2 1.6 1.5 7.4 0.3 22.6 C -0.5 33.8 11.8 50.8 26.8 67.4 C 21.9 52.4 24.4 40.2 42.6 31.3 C 34.0 28.0 23.4 29.6 17.2 34.9 C 17.7 24.6 28.6 21.3 39.2 17.3 C 47.6 13.9 51.6 8.0 52.8 0.4 Z"
        fill={color}
      />
    </svg>
  );
}

interface BrandLogoProps {
  className?: string;
  markColor?: string;
  wordColor?: string;
}

export function BrandLogo({
  className = 'h-6 w-auto',
  markColor = '#FE6502',
  wordColor = '#0A0A0A',
}: BrandLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 214 68"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Curved wing-like orange "F" emblem */}
      <path
        d="M 52.8 0.4 C 29.2 1.6 1.5 7.4 0.3 22.6 C -0.5 33.8 11.8 50.8 26.8 67.4 C 21.9 52.4 24.4 40.2 42.6 31.3 C 34.0 28.0 23.4 29.6 17.2 34.9 C 17.7 24.6 28.6 21.3 39.2 17.3 C 47.6 13.9 51.6 8.0 52.8 0.4 Z"
        fill={markColor}
      />

      {/* Geometric "P" */}
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M 67.7 9.6 H 96.9 C 101.9 9.6 105.9 13.6 105.9 18.6 V 32.0 C 105.9 37.0 101.9 41.0 96.9 41.0 H 74.3 V 56.0 C 74.3 56.9 73.6 57.6 72.7 57.6 H 67.7 C 66.8 57.6 66.1 56.9 66.1 56.0 V 11.2 C 66.1 10.3 66.8 9.6 67.7 9.6 Z M 74.3 17.8 V 32.8 H 95.3 C 96.6 32.8 97.7 31.7 97.7 30.4 V 20.2 C 97.7 18.9 96.6 17.8 95.3 17.8 H 74.3 Z"
        fill={wordColor}
      />

      {/* Open-left geometric "D" */}
      <path
        d="M 115.2 9.6 H 149.6 C 154.6 9.6 158.6 13.6 158.6 18.6 V 48.6 C 158.6 53.6 154.6 57.6 149.6 57.6 H 115.2 C 114.3 57.6 113.6 56.9 113.6 56.0 V 51.0 C 113.6 50.1 114.3 49.4 115.2 49.4 H 148.0 C 149.3 49.4 150.4 48.3 150.4 47.0 V 20.2 C 150.4 18.9 149.3 17.8 148.0 17.8 H 115.2 C 114.3 17.8 113.6 17.1 113.6 16.2 V 11.2 C 113.6 10.3 114.3 9.6 115.2 9.6 Z"
        fill={wordColor}
      />

      {/* Geometric "F" */}
      <path
        d="M 171.2 9.6 H 210.3 C 211.2 9.6 211.9 10.3 211.9 11.2 V 16.2 C 211.9 17.1 211.2 17.8 210.3 17.8 H 177.8 V 28.2 H 203.2 C 204.1 28.2 204.8 28.9 204.8 29.8 V 34.7 C 204.8 35.6 204.1 36.3 203.2 36.3 H 177.8 V 56.0 C 177.8 56.9 177.1 57.6 176.2 57.6 H 171.2 C 170.3 57.6 169.6 56.9 169.6 56.0 V 11.2 C 169.6 10.3 170.3 9.6 171.2 9.6 Z"
        fill={wordColor}
      />
    </svg>
  );
}
