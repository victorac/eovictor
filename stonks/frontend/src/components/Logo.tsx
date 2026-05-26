export default function Logo() {
  return (
    <div className="flex items-center gap-2">
      <svg
        width="28"
        height="20"
        viewBox="0 0 28 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {/* ascending bars */}
        <rect x="0" y="13" width="5" height="7" rx="1" fill="#38bdf8" fillOpacity="0.35" />
        <rect x="7" y="8"  width="5" height="12" rx="1" fill="#38bdf8" fillOpacity="0.65" />
        <rect x="14" y="2" width="5" height="18" rx="1" fill="#38bdf8" />
        {/* arrow */}
        <polyline
          points="21,6 24.5,2 28,6"
          stroke="#34d399"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          x1="24.5" y1="2"
          x2="24.5" y2="10"
          stroke="#34d399"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </svg>
      <span className="text-sky-400 font-bold text-lg tracking-tight hidden sm:block">Stonks</span>
    </div>
  );
}
