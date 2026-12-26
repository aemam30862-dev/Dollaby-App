interface DolabyLogoProps {
  inverted?: boolean;
  compact?: boolean;
}

export function DolabyLogo({ inverted = false, compact = false }: DolabyLogoProps) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        viewBox="0 0 36 36"
        className="h-9 w-9 shrink-0"
        aria-hidden="true"
      >
        <rect
          x="1"
          y="1"
          width="34"
          height="34"
          rx="9"
          fill={inverted ? '#FFFFFF' : '#0F2540'}
        />
        <path
          d="M18 9.2c-1.5 0-2.6.9-2.6 2.1 0 1 .7 1.7 1.7 2 .4.1.9.5.9 1v.8"
          fill="none"
          stroke={inverted ? '#0F2540' : '#FFFFFF'}
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <path
          d="M18 15.1L8.8 22.3c-.9.7-.4 2.2.8 2.2h16.8c1.2 0 1.7-1.5.8-2.2L18 15.1z"
          fill="none"
          stroke={inverted ? '#0F2540' : '#FFFFFF'}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M11 27.6h14"
          stroke="#0D9488"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>

      {!compact && (
        <div className="flex flex-col leading-none">
          <span
            className={`text-lg font-bold tracking-tight ${
              inverted ? 'text-white' : 'text-[#0F2540]'
            }`}
          >
            دولابي
          </span>
          <span
            className={`font-mono text-[10px] font-medium tracking-[0.18em] mt-0.5 ${
              inverted ? 'text-teal-300' : 'text-[#0D9488]'
            }`}
          >
            DOLABY
          </span>
        </div>
      )}
    </div>
  );
}
