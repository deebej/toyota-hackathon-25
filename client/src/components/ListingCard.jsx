function ListingCard({ listing }) {
  let domain = '';
  try {
    domain = new URL(listing.link).hostname.replace(/^www\./, '');
  } catch {}
  const location = listing.location ? String(listing.location) : '';
  return (
    <a
      href={listing.link}
      target="_blank"
      rel="noreferrer"
      className="block bg-white border rounded-xl p-4 shadow-sm hover:shadow-md transition"
    >
      <div className="font-semibold">{listing.dealer}</div>
      <div className="text-sm text-gray-700">{listing.price || 'Price available on site'}</div>
      <div className="text-xs text-gray-600 mt-1">{domain}{location ? ` · ${location}` : ''}</div>
    </a>
  );
}

export default ListingCard;
