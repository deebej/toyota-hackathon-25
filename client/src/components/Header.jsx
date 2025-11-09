function Header({ onToggleGuide }) {
  return (
    <header className="bg-toyotaDarkGray text-toyotaWhite p-4" role="banner">
      <a href="#main" className="sr-only focus:not-sr-only bg-white text-black px-2 py-1 rounded">Skip to content</a>
      <div className="container mx-auto max-w-4xl flex items-center gap-3 justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-toyotaRed" aria-hidden="true" />
          <h1 className="text-xl font-bold">Toyota AI Concierge</h1>
        </div>
        {onToggleGuide && (
          <button onClick={onToggleGuide} className="bg-white text-black px-3 py-2 rounded-lg">
            Assistive Guide
          </button>
        )}
      </div>
    </header>
  );
}

export default Header;
